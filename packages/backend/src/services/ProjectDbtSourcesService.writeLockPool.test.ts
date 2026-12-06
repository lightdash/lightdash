import { Ability } from '@casl/ability';
import {
    DbtProjectType,
    FeatureFlags,
    PossibleAbilities,
    SessionUser,
    type DbtProjectConfig,
} from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type RawQuery } from 'knex-mock-client';
import { fromSession } from '../auth/account/account';
import { defaultSessionUser } from '../auth/account/account.mock';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { type DbProjectDbtSource } from '../database/entities/projectDbtSources';
import { ProjectDbtSourcesModel } from '../models/ProjectDbtSourcesModel';
import { ProjectModel } from '../models/ProjectModel/ProjectModel';
import { type EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { ProjectDbtSourcesService } from './ProjectDbtSourcesService';

const projectUuid = '11111111-1111-4111-8111-111111111111';
const primarySourceUuid = '33333333-3333-4333-8333-333333333333';
const marketingSourceUuid = '44444444-4444-4444-8444-444444444444';
const CONNECTION_WAIT_LIMIT_MS = 500;

const account = fromSession(
    {
        ...defaultSessionUser,
        ability: new Ability<PossibleAbilities>([
            { subject: 'Project', action: ['view', 'update', 'manage'] },
        ]),
    } as SessionUser,
    'session-cookie',
);

const githubConnection = (repository: string): DbtProjectConfig => ({
    type: DbtProjectType.GITHUB,
    authorization_method: 'personal_access_token',
    personal_access_token: 'ghp_placeholder',
    repository,
    branch: 'main',
    project_sub_path: '/',
});

const plainTextEncryption = {
    encrypt: (value: string) => Buffer.from(value),
    decrypt: (value: Buffer) => value.toString(),
} as unknown as EncryptionUtil;

type MockConnection = Awaited<ReturnType<MockClient['acquireConnection']>>;

const simulatePostgres = (connections: number) => {
    let freeConnections = connections;
    const waitingForConnection: { give?: () => void }[] = [];
    let sourceWriteLockHolder: MockConnection | null = null;
    const waitingForSourceWriteLock: (() => void)[] = [];
    const { acquireConnection, _query: runQuery } = MockClient.prototype;

    vi.spyOn(MockClient.prototype, 'acquireConnection').mockImplementation(
        async function acquireFromPool(this: MockClient) {
            if (freeConnections > 0) {
                freeConnections -= 1;
            } else {
                await new Promise<void>((resolve, reject) => {
                    const waiter: { give?: () => void } = {};
                    waitingForConnection.push(waiter);
                    const timeout = setTimeout(() => {
                        waiter.give = undefined;
                        reject(
                            new Error(
                                'Knex: Timeout acquiring a connection. The pool is probably full.',
                            ),
                        );
                    }, CONNECTION_WAIT_LIMIT_MS);
                    waiter.give = () => {
                        clearTimeout(timeout);
                        resolve();
                    };
                });
            }
            return acquireConnection.call(this);
        },
    );
    vi.spyOn(MockClient.prototype, 'releaseConnection').mockImplementation(
        async () => {
            const next = waitingForConnection
                .splice(
                    0,
                    waitingForConnection.findIndex((waiter) => waiter.give) + 1,
                )
                .pop()?.give;
            if (next) next();
            else freeConnections += 1;
        },
    );
    vi.spyOn(MockClient.prototype, '_query').mockImplementation(
        async function queryOnConnection(
            this: MockClient,
            connection: MockConnection,
            rawQuery: RawQuery,
        ) {
            if (rawQuery.sql.startsWith('SELECT pg_advisory_xact_lock(6,')) {
                while (
                    sourceWriteLockHolder !== null &&
                    sourceWriteLockHolder !== connection
                ) {
                    // eslint-disable-next-line no-await-in-loop
                    await new Promise<void>((resolve) => {
                        waitingForSourceWriteLock.push(resolve);
                    });
                }
                sourceWriteLockHolder = connection;
            }
            const result = await runQuery.call(this, connection, rawQuery);
            if (
                sourceWriteLockHolder === connection &&
                /^(COMMIT|ROLLBACK)/.test(rawQuery.sql) &&
                connection.transactionStack.peek() === undefined
            ) {
                sourceWriteLockHolder = null;
                waitingForSourceWriteLock.splice(0).forEach((wake) => wake());
            }
            return result;
        },
    );
};

const createProject = ({
    individualDbtSourceCompile,
    connections,
    sources = [],
}: {
    individualDbtSourceCompile: boolean;
    connections: number;
    sources?: { uuid: string; name: string; precedence: number }[];
}) => {
    simulatePostgres(connections);
    const database = knex({ client: MockClient, dialect: 'pg' });
    const tracker = getTracker();
    const state: {
        dbtSourceName: string;
        sources: DbProjectDbtSource[];
    } = {
        dbtSourceName: 'dbt_project',
        sources: sources.map(({ uuid, name, precedence }) => ({
            project_dbt_source_uuid: uuid,
            project_uuid: projectUuid,
            name,
            is_primary: false,
            precedence,
            dbt_connection_type: DbtProjectType.GITHUB,
            dbt_connection: Buffer.from(
                JSON.stringify(githubConnection(`acme/${name}`)),
            ),
            warehouse_database: null,
            warehouse_schema: null,
            created_at: new Date(0),
            updated_at: new Date(0),
        })),
    };
    const readOnPooledConnection = async (reading: string) => {
        await database.raw(`select ? as pooled_read`, [reading]);
    };

    tracker.on
        .select((query) => query.sql.includes('pg_advisory_xact_lock(6,'))
        .response({ rows: [{}] });
    tracker.on
        .select((query) => query.sql.includes('pg_try_advisory_xact_lock(1,'))
        .response({ rows: [{ locked: true }] });
    tracker.on
        .select('pg_advisory_xact_lock($1, project_id)')
        .response({ rows: [{}] });
    tracker.on
        .select((query) => query.sql.includes('pooled_read'))
        .response({ rows: [{}] });
    tracker.on
        .select(
            (query) =>
                query.sql.includes('from "projects"') &&
                query.sql.includes('"dbt_source_name"'),
        )
        .response(() => [
            {
                project_uuid: projectUuid,
                dbt_source_uuid: primarySourceUuid,
                dbt_source_name: state.dbtSourceName,
            },
        ]);
    tracker.on
        .select(
            (query) =>
                query.sql.includes('from "projects"') &&
                query.sql.includes('"dbt_connection_type"'),
        )
        .response([{ dbt_connection_type: DbtProjectType.GITHUB }]);
    tracker.on
        .select(
            (query) =>
                query.sql.includes('from "project_dbt_sources"') &&
                query.sql.includes('"project_dbt_source_uuid" = '),
        )
        .response((query: RawQuery) =>
            state.sources.filter(
                (row) => row.project_dbt_source_uuid === query.bindings[0],
            ),
        );
    tracker.on
        .select((query) => query.sql.includes('from "project_dbt_sources"'))
        .response(() =>
            [...state.sources].sort((a, b) => a.precedence - b.precedence),
        );
    tracker.on
        .insert((query) => query.sql.includes('into "project_dbt_sources"'))
        .response((query: RawQuery) => {
            const [
                connection,
                connectionType,
                isPrimary,
                name,
                precedence,
                uuidOfProject,
            ] = query.bindings as [
                Buffer,
                DbtProjectType,
                boolean,
                string,
                number,
                string,
            ];
            const row: DbProjectDbtSource = {
                project_dbt_source_uuid: `source-${state.sources.length + 1}`,
                project_uuid: uuidOfProject,
                name,
                is_primary: isPrimary,
                precedence,
                dbt_connection_type: connectionType,
                dbt_connection: connection,
                warehouse_database: null,
                warehouse_schema: null,
                created_at: new Date(0),
                updated_at: new Date(0),
            };
            state.sources = [...state.sources, row];
            return [row];
        });
    tracker.on
        .update((query) => query.sql.includes('update "project_dbt_sources"'))
        .response((query: RawQuery) => {
            const uuid = query.bindings.find((binding) =>
                state.sources.some(
                    (row) => row.project_dbt_source_uuid === binding,
                ),
            );
            const row = state.sources.find(
                (source) => source.project_dbt_source_uuid === uuid,
            );
            if (row && typeof query.bindings[0] === 'string')
                [row.name] = query.bindings as [string];
            return row ? [row] : [];
        });
    tracker.on
        .update(
            (query) =>
                query.sql.includes('update "projects"') &&
                query.sql.includes('"dbt_source_name"'),
        )
        .response((query: RawQuery) => {
            [state.dbtSourceName] = query.bindings as [string];
            return [{ project_uuid: projectUuid }];
        });
    tracker.on.update(() => true).response(1);
    tracker.on.delete(() => true).response(1);
    tracker.on.insert(() => true).response([]);
    tracker.on.select(() => true).response([]);

    const projectModel = new ProjectModel({
        database,
        lightdashConfig: lightdashConfigMock,
        encryptionUtil: plainTextEncryption,
    });
    vi.spyOn(projectModel, 'getSummary').mockImplementation(async () => {
        await readOnPooledConnection('project summary');
        return {
            organizationUuid: 'org-uuid',
            projectUuid,
            name: 'Test project',
        } as Awaited<ReturnType<ProjectModel['getSummary']>>;
    });
    vi.spyOn(projectModel, 'get').mockImplementation(async () => {
        await readOnPooledConnection('project');
        return {
            projectUuid,
            organizationUuid: 'org-uuid',
            dbtConnection: githubConnection('acme/primary'),
            upstreamProjectUuid: undefined,
            warehouseConnection: undefined,
        } as unknown as Awaited<ReturnType<ProjectModel['get']>>;
    });

    const service = new ProjectDbtSourcesService({
        lightdashConfig: lightdashConfigMock,
        analytics: { track: vi.fn() } as never,
        getSchedulerClient: () => ({
            generateValidation: vi.fn(async () => 'validation-job'),
            indexCatalog: vi.fn(async () => 'catalog-job'),
        }),
        projectModel,
        projectDbtSourcesModel: new ProjectDbtSourcesModel({
            database,
            encryptionUtil: plainTextEncryption,
        }),
        githubAppInstallationsModel: {
            findInstallationId: async () => undefined,
        } as never,
        featureFlagService: {
            get: async ({ featureFlagId }) => {
                await readOnPooledConnection('feature flag');
                return {
                    id: featureFlagId,
                    enabled:
                        featureFlagId ===
                            FeatureFlags.IndividualDbtSourceCompile &&
                        individualDbtSourceCompile,
                };
            },
        },
    });

    return { state, service, tracker };
};

describe('ProjectDbtSourcesService: source writes on a small connection pool', () => {
    afterEach(() => {
        getTracker().reset();
        vi.restoreAllMocks();
    });

    describe.each([false, true])(
        'with individual dbt source compile %s',
        (individualDbtSourceCompile) => {
            it('adds a source when the pool has one connection', async () => {
                const { service, state } = createProject({
                    individualDbtSourceCompile,
                    connections: 1,
                });

                const added = await service.createProjectDbtSource(
                    account,
                    projectUuid,
                    {
                        name: 'orders',
                        dbtConnection: githubConnection('acme/orders'),
                    },
                );

                expect(added.precedence).toBe(1);
                expect(state.sources.map((source) => source.name)).toEqual([
                    'orders',
                ]);
            });

            it('adds two sources at once when the pool has two connections', async () => {
                const { service, state } = createProject({
                    individualDbtSourceCompile,
                    connections: 2,
                });

                const added = await Promise.allSettled(
                    ['orders', 'payments'].map((name) =>
                        service.createProjectDbtSource(account, projectUuid, {
                            name,
                            dbtConnection: githubConnection(`acme/${name}`),
                        }),
                    ),
                );

                expect(added.map((result) => result.status)).toEqual([
                    'fulfilled',
                    'fulfilled',
                ]);
                expect(
                    state.sources.map((source) => source.precedence).sort(),
                ).toEqual([1, 2]);
            });

            it('adds three sources at once when the pool has two connections', async () => {
                const { service, state } = createProject({
                    individualDbtSourceCompile,
                    connections: 2,
                });

                const added = await Promise.allSettled(
                    ['orders', 'payments', 'refunds'].map((name) =>
                        service.createProjectDbtSource(account, projectUuid, {
                            name,
                            dbtConnection: githubConnection(`acme/${name}`),
                        }),
                    ),
                );

                expect(added.map((result) => result.status)).toEqual([
                    'fulfilled',
                    'fulfilled',
                    'fulfilled',
                ]);
                expect(
                    state.sources.map((source) => source.precedence).sort(),
                ).toEqual([1, 2, 3]);
            });

            it('renames another source when the pool has one connection', async () => {
                const { service, state } = createProject({
                    individualDbtSourceCompile,
                    connections: 1,
                    sources: [
                        {
                            uuid: marketingSourceUuid,
                            name: 'marketing',
                            precedence: 1,
                        },
                    ],
                });

                await service.updateProjectDbtSource(
                    account,
                    projectUuid,
                    marketingSourceUuid,
                    { name: 'growth' },
                );

                expect(state.sources.map((source) => source.name)).toEqual([
                    'growth',
                ]);
            });

            it('renames the first source when the pool has one connection', async () => {
                const { service, state } = createProject({
                    individualDbtSourceCompile,
                    connections: 1,
                });

                await service.updateProjectDbtSource(
                    account,
                    projectUuid,
                    primarySourceUuid,
                    { name: 'core' },
                );

                expect(state.dbtSourceName).toBe('core');
            });

            it('removes another source when the pool has one connection', async () => {
                const { service, tracker } = createProject({
                    individualDbtSourceCompile,
                    connections: 1,
                    sources: [
                        {
                            uuid: marketingSourceUuid,
                            name: 'marketing',
                            precedence: 1,
                        },
                    ],
                });

                await service.deleteProjectDbtSource(
                    account,
                    projectUuid,
                    marketingSourceUuid,
                );

                expect(
                    tracker.history.delete.some(
                        (query) =>
                            query.sql.includes('from "project_dbt_sources"') &&
                            query.bindings.includes(marketingSourceUuid),
                    ),
                ).toBe(true);
                expect(
                    tracker.history.select.filter((query) =>
                        query.sql.includes(
                            'pg_advisory_xact_lock($1, project_id)',
                        ),
                    ),
                ).toHaveLength(individualDbtSourceCompile ? 1 : 0);
            });
        },
    );

    it('removes the first source when the pool has one connection', async () => {
        const { service, tracker } = createProject({
            individualDbtSourceCompile: true,
            connections: 1,
        });

        await service.deleteProjectDbtSource(
            account,
            projectUuid,
            primarySourceUuid,
        );

        expect(
            tracker.history.update.some(
                (query) =>
                    query.sql.includes('update "projects"') &&
                    query.sql.includes('"dbt_connection_type"'),
            ),
        ).toBe(true);
    });
});
