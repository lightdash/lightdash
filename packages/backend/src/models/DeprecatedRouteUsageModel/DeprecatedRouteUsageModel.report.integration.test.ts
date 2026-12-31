import {
    DefaultSupportedDbtVersion,
    DEPRECATED_API_USAGE_NO_PROJECT,
    ProjectType,
    RequestMethod,
    type DeprecatedApiUsageFilters,
    type DeprecatedApiUsageSort,
} from '@lightdash/common';
import { randomUUID } from 'crypto';
import { Knex } from 'knex';
import { DeprecatedRouteUsageTableName } from '../../database/entities/deprecatedRouteUsage';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../testing/migratedDatabase';
import {
    DeprecatedRouteUsageModel,
    type DeprecatedApiUsageWindow,
} from './DeprecatedRouteUsageModel';
import { type DeprecatedRouteUsageIncrement } from './deprecatedRouteUsageRecorder';

const NOW = new Date('2026-12-16T12:00:00Z');
const TODAY = '2026-12-16';
const FIVE_DAYS_AGO = '2026-12-11';
// Inside the 7 days before the last 7, and inside the last 30.
const TEN_DAYS_AGO = '2026-12-06';
const SQL_QUERY = '/api/v1/projects/:projectUuid/sqlQuery';
const CHART_RESULTS = '/api/v1/saved/:chartUuid/results';

const NO_FILTERS: DeprecatedApiUsageFilters = {
    search: '',
    removalStatuses: [],
    authTypes: [],
    projects: [],
    requestMethods: [],
};
const BY_CALLS: DeprecatedApiUsageSort = { field: 'calls', desc: true };
const FIRST_PAGE = { page: 1, pageSize: 10 };

describe('DeprecatedRouteUsageModel usage report (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let database: Knex;
    let model: DeprecatedRouteUsageModel;
    let organizationUuid: string;
    let organizationId: number;
    let usageKey = 0;

    const createOrganization = async () => {
        const [organization] = await database('organizations')
            .insert({ organization_name: `deprecated usage ${randomUUID()}` })
            .returning(['organization_uuid', 'organization_id']);
        return {
            uuid: organization.organization_uuid as string,
            id: organization.organization_id as number,
        };
    };

    const createUser = async (firstName: string) => {
        const email = `${randomUUID()}@example.com`;
        const [user] = await database('users')
            .insert({
                first_name: firstName,
                last_name: 'Okafor',
                is_marketing_opted_in: false,
                is_tracking_anonymized: false,
                is_setup_complete: true,
                is_active: true,
            })
            .returning(['user_uuid', 'user_id']);
        await database('emails').insert({
            user_id: user.user_id,
            email,
            is_primary: true,
        });
        return {
            uuid: user.user_uuid as string,
            id: user.user_id as number,
            email,
        };
    };

    const createProject = async (name: string, ownerOrganizationId: number) => {
        const [project] = await database('projects')
            .insert({
                name,
                organization_id: ownerOrganizationId,
                project_type: ProjectType.DEFAULT,
                dbt_connection: null,
                dbt_connection_type: null,
                copied_from_project_uuid: null,
                dbt_version: DefaultSupportedDbtVersion,
                organization_warehouse_credentials_uuid: null,
                created_by_user_uuid: null,
            })
            .returning('project_uuid');
        return project.project_uuid as string;
    };

    const createToken = async (userId: number, description: string) => {
        const [token] = await database('personal_access_tokens')
            .insert({
                token_hash: randomUUID(),
                created_by_user_id: userId,
                description,
                expires_at: null,
            })
            .returning('personal_access_token_uuid');
        return token.personal_access_token_uuid as string;
    };

    const record = async (
        overrides: Partial<DeprecatedRouteUsageIncrement> = {},
    ) => {
        usageKey += 1;
        const usageDate = overrides.usageDate ?? TODAY;
        const seenAt = new Date(`${usageDate}T10:00:00Z`);
        await model.addUsage([
            {
                organizationUuid,
                usageDate,
                usageKey: `key-${usageKey}`,
                method: 'POST',
                routePattern: SQL_QUERY,
                projectUuid: null,
                authType: 'pat',
                userUuid: null,
                personalAccessTokenUuid: null,
                serviceAccountUuid: null,
                oauthClientId: null,
                requestMethod: RequestMethod.UNKNOWN,
                credentialLabel: 'ci export',
                clientVersion: null,
                userAgent: 'python-requests/2.31',
                deprecatedOn: new Date('2025-02-17T00:00:00Z'),
                removeOn: new Date('2027-01-15T00:00:00Z'),
                replacementHint: 'Use the v2 endpoint instead.',
                callCount: 1,
                firstSeenAt: seenAt,
                lastSeenAt: seenAt,
                ...overrides,
            },
        ]);
    };

    const window = (period: 7 | 30 = 7): DeprecatedApiUsageWindow => ({
        organizationUuid,
        period,
        now: NOW,
    });

    const listCredentials = (
        filters: Partial<DeprecatedApiUsageFilters> = {},
        period: 7 | 30 = 7,
    ) =>
        model.findCredentials(
            window(period),
            { ...NO_FILTERS, ...filters },
            BY_CALLS,
            FIRST_PAGE,
        );

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 8 });
        database = migrated.database;
        model = new DeprecatedRouteUsageModel({ database });
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    beforeEach(async () => {
        await database(DeprecatedRouteUsageTableName).delete();
        const organization = await createOrganization();
        organizationUuid = organization.uuid;
        organizationId = organization.id;
    });

    describe('findCredentials', () => {
        test('adds up one credential across days, endpoints and projects', async () => {
            const tokenUuid = randomUUID();
            const token = { personalAccessTokenUuid: tokenUuid };
            await record({ ...token, callCount: 5 });
            await record({
                ...token,
                usageDate: FIVE_DAYS_AGO,
                callCount: 3,
                routePattern: CHART_RESULTS,
            });
            await record({ ...token, usageDate: TEN_DAYS_AGO, callCount: 40 });

            const { data, pagination } = await listCredentials();

            expect(pagination).toEqual({
                page: 1,
                pageSize: 10,
                totalPageCount: 1,
                totalResults: 1,
            });
            expect(data).toHaveLength(1);
            expect(data[0]).toMatchObject({
                authType: 'pat',
                label: 'ci export',
                callCount: 8,
                previousPeriodCallCount: 40,
                endpointCount: 2,
                lastSeenAt: `${TODAY}T10:00:00.000Z`,
            });
        });

        test('does not compare 30 days with days that are not kept', async () => {
            await record({ callCount: 5 });
            await record({ usageDate: TEN_DAYS_AGO, callCount: 40 });

            const { data } = await listCredentials({}, 30);

            expect(data[0]).toMatchObject({
                callCount: 45,
                previousPeriodCallCount: null,
            });
        });

        test('leaves out other organizations and days before the period', async () => {
            const other = await createOrganization();
            await record({ organizationUuid: other.uuid });
            await record({ usageDate: TEN_DAYS_AGO });

            const { data, pagination } = await listCredentials();

            expect(data).toEqual([]);
            expect(pagination?.totalResults).toBe(0);
        });

        test('pages through credentials, busiest first', async () => {
            await record({
                personalAccessTokenUuid: randomUUID(),
                credentialLabel: 'quiet',
                callCount: 1,
            });
            await record({
                personalAccessTokenUuid: randomUUID(),
                credentialLabel: 'busy',
                callCount: 9,
            });
            await record({
                personalAccessTokenUuid: randomUUID(),
                credentialLabel: 'middle',
                callCount: 4,
            });

            const page = (number: number) =>
                model.findCredentials(window(), NO_FILTERS, BY_CALLS, {
                    page: number,
                    pageSize: 2,
                });
            const first = await page(1);
            const second = await page(2);

            expect(first.data.map((row) => row.label)).toEqual([
                'busy',
                'middle',
            ]);
            expect(second.data.map((row) => row.label)).toEqual(['quiet']);
            expect(second.pagination).toEqual({
                page: 2,
                pageSize: 2,
                totalPageCount: 2,
                totalResults: 3,
            });
        });

        test('sorts by the most recent call when asked', async () => {
            await record({
                personalAccessTokenUuid: randomUUID(),
                credentialLabel: 'busy last week',
                usageDate: FIVE_DAYS_AGO,
                callCount: 9,
            });
            await record({
                personalAccessTokenUuid: randomUUID(),
                credentialLabel: 'called today',
                callCount: 1,
            });

            const { data } = await model.findCredentials(
                window(),
                NO_FILTERS,
                { field: 'lastSeen', desc: true },
                FIRST_PAGE,
            );

            expect(data.map((row) => row.label)).toEqual([
                'called today',
                'busy last week',
            ]);
        });

        test('names the owner and tells a deleted token from a live one', async () => {
            const owner = await createUser('Dana');
            const liveToken = await createToken(owner.id, 'renamed since');
            await record({
                userUuid: owner.uuid,
                personalAccessTokenUuid: liveToken,
                credentialLabel: 'live token',
                callCount: 2,
            });
            await record({
                userUuid: owner.uuid,
                personalAccessTokenUuid: randomUUID(),
                credentialLabel: 'deleted token',
                callCount: 1,
            });

            const { data } = await listCredentials();

            expect(data).toMatchObject([
                {
                    label: 'live token',
                    userName: 'Dana Okafor',
                    userEmail: owner.email,
                    credentialExists: true,
                },
                {
                    label: 'deleted token',
                    userName: 'Dana Okafor',
                    credentialExists: false,
                },
            ]);
        });

        test('keeps each kind of credential apart', async () => {
            const owner = await createUser('Dana');
            const clientId = `ops-portal-${randomUUID()}`;
            await database('oauth2_clients').insert({
                client_id: clientId,
                redirect_uris: ['https://example.com/callback'],
                client_name: 'Internal ops portal',
                organization_uuid: organizationUuid,
            });
            await record({
                authType: 'session',
                userUuid: owner.uuid,
                credentialLabel: null,
                requestMethod: RequestMethod.WEB_APP,
                callCount: 4,
            });
            await record({
                authType: 'oauth',
                userUuid: owner.uuid,
                oauthClientId: clientId,
                credentialLabel: null,
                callCount: 3,
            });
            await record({
                authType: 'jwt',
                credentialLabel: null,
                requestMethod: RequestMethod.SDK,
                clientVersion: '0.2104.0',
                callCount: 2,
            });
            await record({
                authType: 'service-account',
                serviceAccountUuid: randomUUID(),
                credentialLabel: 'airflow',
                callCount: 1,
            });

            const { data } = await listCredentials();

            expect(data).toMatchObject([
                { authType: 'session', userName: 'Dana Okafor' },
                {
                    authType: 'oauth',
                    oauthClientName: 'Internal ops portal',
                    credentialExists: true,
                },
                {
                    authType: 'jwt',
                    userName: null,
                    credentialExists: null,
                    lastClient: {
                        requestMethod: RequestMethod.SDK,
                        clientVersion: '0.2104.0',
                    },
                },
                { authType: 'service-account', label: 'airflow' },
            ]);
            expect(new Set(data.map((row) => row.credentialId)).size).toBe(4);
        });

        test('counts only the calls the filters keep', async () => {
            const finance = await createProject('Finance', organizationId);
            const token = { personalAccessTokenUuid: randomUUID() };
            await record({ ...token, projectUuid: finance, callCount: 5 });
            await record({
                ...token,
                routePattern: CHART_RESULTS,
                requestMethod: RequestMethod.CLI,
                clientVersion: '0.3300.2',
                userAgent: null,
                removeOn: new Date('2026-12-01T00:00:00Z'),
                callCount: 2,
            });

            const calls = async (filters: Partial<DeprecatedApiUsageFilters>) =>
                (await listCredentials(filters)).data.map(
                    (row) => row.callCount,
                );

            expect(await calls({ projects: [finance] })).toEqual([5]);
            expect(
                await calls({ projects: [DEPRECATED_API_USAGE_NO_PROJECT] }),
            ).toEqual([2]);
            expect(
                await calls({
                    projects: [finance, DEPRECATED_API_USAGE_NO_PROJECT],
                }),
            ).toEqual([7]);
            expect(await calls({ removalStatuses: ['overdue'] })).toEqual([2]);
            expect(await calls({ removalStatuses: ['soon'] })).toEqual([5]);
            expect(await calls({ removalStatuses: ['later'] })).toEqual([]);
            expect(
                await calls({ requestMethods: [RequestMethod.CLI] }),
            ).toEqual([2]);
            expect(await calls({ authTypes: ['oauth'] })).toEqual([]);
            expect(await calls({ search: 'finance' })).toEqual([5]);
            expect(await calls({ search: '{chartUuid}/results' })).toEqual([2]);
            expect(await calls({ search: 'ci export' })).toEqual([7]);
            expect(await calls({ search: '100%' })).toEqual([]);
        });

        test('does not name a project of another organization', async () => {
            const other = await createOrganization();
            const foreignProject = await createProject(
                'Secret plans',
                other.id,
            );
            await record({ projectUuid: foreignProject });

            expect((await listCredentials({ search: 'secret' })).data).toEqual(
                [],
            );
            const calls = await model.findCredentialCalls(
                window(),
                (await listCredentials()).data[0].credentialId,
                NO_FILTERS,
                FIRST_PAGE,
            );
            expect(calls.data[0].projectName).toBeNull();
        });
    });

    describe('findCredentialCalls', () => {
        test('lists what one credential called, with the latest removal date', async () => {
            const finance = await createProject('Finance', organizationId);
            const token = { personalAccessTokenUuid: randomUUID() };
            await record({
                ...token,
                projectUuid: finance,
                usageDate: FIVE_DAYS_AGO,
                removeOn: new Date('2026-06-01T00:00:00Z'),
                callCount: 2,
            });
            await record({ ...token, projectUuid: finance, callCount: 3 });
            await record({
                ...token,
                routePattern: CHART_RESULTS,
                replacementHint: null,
                callCount: 1,
            });
            await record({ personalAccessTokenUuid: randomUUID() });
            const [credential] = (await listCredentials()).data;

            const { data, pagination } = await model.findCredentialCalls(
                window(),
                credential.credentialId,
                NO_FILTERS,
                FIRST_PAGE,
            );

            expect(pagination?.totalResults).toBe(2);
            expect(data).toEqual([
                {
                    endpoint: {
                        method: 'POST',
                        routePattern: '/api/v1/projects/{projectUuid}/sqlQuery',
                        deprecatedOn: '2025-02-17',
                        removeOn: '2027-01-15',
                        replacementHint: 'Use the v2 endpoint instead.',
                    },
                    projectUuid: finance,
                    projectName: 'Finance',
                    client: {
                        requestMethod: RequestMethod.UNKNOWN,
                        clientVersion: null,
                        userAgent: 'python-requests/2.31',
                    },
                    callCount: 5,
                    previousPeriodCallCount: 0,
                    lastSeenAt: `${TODAY}T10:00:00.000Z`,
                },
                {
                    endpoint: {
                        method: 'POST',
                        routePattern: '/api/v1/saved/{chartUuid}/results',
                        deprecatedOn: '2025-02-17',
                        removeOn: '2027-01-15',
                        replacementHint: null,
                    },
                    projectUuid: null,
                    projectName: null,
                    client: {
                        requestMethod: RequestMethod.UNKNOWN,
                        clientVersion: null,
                        userAgent: 'python-requests/2.31',
                    },
                    callCount: 1,
                    previousPeriodCallCount: 0,
                    lastSeenAt: `${TODAY}T10:00:00.000Z`,
                },
            ]);
        });

        test('pages through the calls and applies the list filters', async () => {
            const token = { personalAccessTokenUuid: randomUUID() };
            await record({ ...token, callCount: 3 });
            await record({
                ...token,
                routePattern: CHART_RESULTS,
                callCount: 2,
            });
            const [credential] = (await listCredentials()).data;

            const secondPage = await model.findCredentialCalls(
                window(),
                credential.credentialId,
                NO_FILTERS,
                { page: 2, pageSize: 1 },
            );
            const searched = await model.findCredentialCalls(
                window(),
                credential.credentialId,
                { ...NO_FILTERS, search: 'sqlQuery' },
                FIRST_PAGE,
            );

            expect(secondPage.data.map((row) => row.callCount)).toEqual([2]);
            expect(secondPage.pagination).toMatchObject({
                totalPageCount: 2,
                totalResults: 2,
            });
            expect(searched.data.map((row) => row.callCount)).toEqual([3]);
        });
    });

    describe('getCredentialFixes', () => {
        test('groups the calls by the kind of client, busiest first', async () => {
            const token = { personalAccessTokenUuid: randomUUID() };
            await record({ ...token, callCount: 3 });
            await record({
                ...token,
                userAgent: 'curl/8.4.0',
                routePattern: CHART_RESULTS,
                callCount: 1,
            });
            await record({
                ...token,
                requestMethod: RequestMethod.CLI,
                clientVersion: '0.3300.2',
                userAgent: null,
                callCount: 10,
            });
            await record({
                ...token,
                requestMethod: RequestMethod.CLI_CI,
                clientVersion: '0.3288.0',
                userAgent: null,
                callCount: 20,
            });
            await record({ ...token, usageDate: TEN_DAYS_AGO, callCount: 99 });
            await record({ personalAccessTokenUuid: randomUUID() });
            const [credential] = (await listCredentials()).data;

            const fixes = await model.getCredentialFixes(
                window(),
                credential.credentialId,
            );

            expect(fixes).toMatchObject([
                {
                    kind: 'cli',
                    callCount: 30,
                    clients: [
                        {
                            requestMethod: RequestMethod.CLI_CI,
                            clientVersion: '0.3288.0',
                        },
                        {
                            requestMethod: RequestMethod.CLI,
                            clientVersion: '0.3300.2',
                        },
                    ],
                    endpoints: [
                        {
                            method: 'POST',
                            routePattern:
                                '/api/v1/projects/{projectUuid}/sqlQuery',
                        },
                    ],
                },
                {
                    kind: 'script',
                    callCount: 4,
                    clients: [
                        { userAgent: 'python-requests/2.31' },
                        { userAgent: 'curl/8.4.0' },
                    ],
                },
            ]);
            expect(
                fixes[1].endpoints.map((endpoint) => endpoint.routePattern),
            ).toEqual([
                '/api/v1/projects/{projectUuid}/sqlQuery',
                '/api/v1/saved/{chartUuid}/results',
            ]);
        });

        test('keeps the five busiest clients of a kind', async () => {
            const token = { personalAccessTokenUuid: randomUUID() };
            for (let calls = 1; calls <= 7; calls += 1) {
                // eslint-disable-next-line no-await-in-loop
                await record({
                    ...token,
                    userAgent: `script/${calls}`,
                    callCount: calls,
                });
            }
            const [credential] = (await listCredentials()).data;

            const [fix] = await model.getCredentialFixes(
                window(),
                credential.credentialId,
            );

            expect(fix.callCount).toBe(28);
            expect(fix.clients.map((client) => client.userAgent)).toEqual([
                'script/7',
                'script/6',
                'script/5',
                'script/4',
                'script/3',
            ]);
        });
    });

    describe('getFilterOptions', () => {
        test('counts the credentials behind each value', async () => {
            const finance = await createProject('Finance', organizationId);
            await record({
                personalAccessTokenUuid: randomUUID(),
                projectUuid: finance,
            });
            await record({
                personalAccessTokenUuid: randomUUID(),
                projectUuid: finance,
                requestMethod: RequestMethod.CLI,
            });
            await record({
                authType: 'jwt',
                requestMethod: RequestMethod.SDK,
                removeOn: new Date('2026-12-01T00:00:00Z'),
                routePattern: CHART_RESULTS,
            });
            await record({
                personalAccessTokenUuid: randomUUID(),
                usageDate: TEN_DAYS_AGO,
                requestMethod: RequestMethod.DESKTOP,
            });

            const options = await model.getFilterOptions(window());

            expect(options).toEqual({
                removalStatuses: [
                    { value: 'overdue', credentialCount: 1 },
                    { value: 'soon', credentialCount: 2 },
                ],
                authTypes: [
                    { value: 'jwt', credentialCount: 1 },
                    { value: 'pat', credentialCount: 2 },
                ],
                requestMethods: [
                    { value: RequestMethod.CLI, credentialCount: 1 },
                    { value: RequestMethod.SDK, credentialCount: 1 },
                    { value: RequestMethod.UNKNOWN, credentialCount: 1 },
                ],
                projects: [
                    {
                        projectUuid: null,
                        projectName: null,
                        credentialCount: 1,
                    },
                    {
                        projectUuid: finance,
                        projectName: 'Finance',
                        credentialCount: 2,
                    },
                ],
            });
        });
    });
});
