import {
    ApiConnectorType,
    getSalesforceDescribePath,
    SALESFORCE_LIMITS_PATH,
    SALESFORCE_SOBJECTS_PATH,
    TooManyRequestsError,
    type MetricQuery,
} from '@lightdash/common';
import { salesforceIntegration } from '.';
import {
    buildLiveExplores,
    compileLiveMetricQuery,
} from '../../explores/build';
import { getLiveExtension } from '../../explores/source';
import { findAccessRule } from '../../integration';
import {
    connectLiveSource,
    getRefreshedLiveState,
} from '../../liveSource.mock';
import { type LiveHttpResponse } from '../../types';
import {
    pickSalesforceDiscoveredObjects,
    SALESFORCE_MAX_DISCOVERED_OBJECTS,
} from './catalog';
import { SALESFORCE_EXPLORES } from './models';
import {
    CASE_DESCRIBE,
    INVOICE_DESCRIBE,
    LIMITS_RESPONSE,
    OPPORTUNITY_DESCRIBE,
    salesforceError,
    SOBJECTS_RESPONSE,
} from './salesforce.fixtures';

const SETTINGS = { connector: ApiConnectorType.SALESFORCE } as const;

const NOW = new Date('2026-11-30T12:00:00Z');

const response = (body: unknown, status = 200): LiveHttpResponse => ({
    status,
    headers: {},
    body,
});

/** Salesforce's answer to each path a Refresh reads; `answers` overrides one. */
const connect = (answers: Record<string, LiveHttpResponse> = {}) => {
    const defaults: Record<string, LiveHttpResponse> = {
        [getSalesforceDescribePath('Opportunity')]:
            response(OPPORTUNITY_DESCRIBE),
        [getSalesforceDescribePath('Account')]: response({
            name: 'Account',
            fields: [],
        }),
        [getSalesforceDescribePath('Lead')]: response({
            name: 'Lead',
            fields: [],
        }),
        [getSalesforceDescribePath('Contact')]: response({
            name: 'Contact',
            fields: [],
        }),
        [SALESFORCE_SOBJECTS_PATH]: response(SOBJECTS_RESPONSE),
        [SALESFORCE_LIMITS_PATH]: response(LIMITS_RESPONSE),
        [getSalesforceDescribePath('Case')]: response(CASE_DESCRIBE),
        [getSalesforceDescribePath('Invoice__c')]: response(INVOICE_DESCRIBE),
    };
    const send = vi.fn((call: { path: string }) => {
        const answer = answers[call.path] ?? defaults[call.path];
        if (!answer) throw new Error(`Unexpected call to ${call.path}`);
        return Promise.resolve(answer);
    });
    return {
        send,
        source: connectLiveSource(salesforceIntegration, SETTINGS, send),
    };
};

const discoveredNames = (metadata: unknown) =>
    getLiveExtension(
        ApiConnectorType.SALESFORCE,
        getRefreshedLiveState(metadata),
    ).explores.map(({ apiName }) => apiName);

const LOW_ON_CALLS = response({
    DailyApiRequests: { Max: 15000, Remaining: 1200 },
});

describe('Salesforce discovered objects', () => {
    it('offers queryable custom objects and listed standard ones, and nothing else', () => {
        expect(
            pickSalesforceDiscoveredObjects(SOBJECTS_RESPONSE.sobjects),
        ).toEqual([
            { name: 'Case', label: 'Cases', custom: false },
            { name: 'Invoice__c', label: 'Invoices', custom: true },
        ]);
    });

    it(`offers at most ${SALESFORCE_MAX_DISCOVERED_OBJECTS} objects, standard ones first`, () => {
        const custom = Array.from({ length: 80 }, (_, index) => ({
            name: `Thing_${String(index).padStart(2, '0')}__c`,
            labelPlural: `Things ${String(index).padStart(2, '0')}`,
            custom: true,
            queryable: true,
        }));
        const picked = pickSalesforceDiscoveredObjects([
            ...custom,
            { name: 'Campaign', labelPlural: 'Campaigns', queryable: true },
        ]);
        expect(picked).toHaveLength(SALESFORCE_MAX_DISCOVERED_OBJECTS);
        expect(picked[0].name).toBe('Campaign');
        expect(picked[1].name).toBe('Thing_00__c');
    });

    it('lists the objects, checks the daily calls, then describes each one offered', async () => {
        const { source, send } = connect();

        const metadata = await source.scan();

        expect(send.mock.calls.map(([call]) => call.path).slice(4)).toEqual([
            SALESFORCE_SOBJECTS_PATH,
            SALESFORCE_LIMITS_PATH,
            getSalesforceDescribePath('Case'),
            getSalesforceDescribePath('Invoice__c'),
        ]);
        expect(discoveredNames(metadata)).toEqual(['Case', 'Invoice__c']);
    });

    it('builds an off-by-default explore per object, from its describe', async () => {
        const { source } = connect();

        const explores = await source.discover();

        expect(explores.map(({ name }) => name)).toEqual([
            ...SALESFORCE_EXPLORES.map(({ name }) => name),
            'case',
            'invoice__c',
        ]);
        const invoices = explores.find(({ name }) => name === 'invoice__c')!;
        expect(invoices).toMatchObject({
            apiName: 'Invoice__c',
            label: 'Invoices',
            onByDefault: false,
            description:
                'Invoices in Salesforce (a custom object), one row per record, with their fields.',
        });
        expect(
            invoices.dimensions.map(({ name, onByDefault }) => [
                name,
                onByDefault ?? true,
            ]),
        ).toEqual(
            expect.arrayContaining([
                ['record_id', true],
                ['name', true],
                ['status__c', true],
                ['account__c', true],
                ['account__r__name', true],
                // System fields start hidden
                ['systemmodstamp', false],
            ]),
        );
        expect(invoices.metrics.map(({ name }) => name)).toEqual(
            expect.arrayContaining(['count', 'amount__c__sum']),
        );
    });

    it('leaves the objects off until an admin turns one on', async () => {
        const { source } = connect();
        const metadata = await source.scan();
        const build = (explores = {}) =>
            buildLiveExplores({
                connectionUuid: '9b0c3f6e-0d0a-4c55-9a26-5e6d4b7c2a11',
                sourceName: 'crm',
                name: 'CRM',
                apiSource: SETTINGS,
                state: getRefreshedLiveState(metadata, { explores }),
            }).map(({ name }) => name);

        expect(build()).not.toContain('crm_invoice__c');
        expect(build({ invoice__c: { inUse: true } })).toContain(
            'crm_invoice__c',
        );
    });

    it('queries a turned-on object by its API name', async () => {
        const { source: scanner } = connect();
        const metadata = await scanner.scan();
        const invoices = buildLiveExplores({
            connectionUuid: '9b0c3f6e-0d0a-4c55-9a26-5e6d4b7c2a11',
            sourceName: 'crm',
            name: 'CRM',
            apiSource: SETTINGS,
            state: getRefreshedLiveState(metadata, {
                explores: { invoice__c: { inUse: true } },
            }),
        }).find(({ name }) => name === 'crm_invoice__c')!;
        const metricQuery: MetricQuery = {
            exploreName: invoices.name,
            dimensions: ['crm_invoice__c_status__c'],
            metrics: ['crm_invoice__c_count'],
            filters: {},
            sorts: [],
            limit: 100,
            tableCalculations: [],
        };
        const compiled = compileLiveMetricQuery({
            explore: invoices,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });
        const query = vi.fn(() =>
            Promise.resolve(
                response({
                    totalSize: 1,
                    done: true,
                    records: [{ Status__c: 'Paid', expr0: 3 }],
                }),
            ),
        );
        const source = connectLiveSource(
            salesforceIntegration,
            SETTINGS,
            query,
        );

        const { rows } = await source.run({
            query: compiled.query,
            limit: compiled.requestLimit,
        });

        expect(
            (query.mock.calls[0] as unknown as [{ query: { q: string } }])[0]
                .query.q,
        ).toMatch(/ FROM Invoice__c /);
        expect(rows).toHaveLength(1);
    });

    it('keeps the objects the last Refresh found when the org is short of daily calls', async () => {
        const stored = await connect().source.scan();
        const lowOnCalls = () =>
            connect({ [SALESFORCE_LIMITS_PATH]: LOW_ON_CALLS });

        const { source, send } = lowOnCalls();
        expect(discoveredNames(await source.scan(stored))).toEqual([
            'Case',
            'Invoice__c',
        ]);
        // No describe of the offered objects
        expect(send.mock.calls.map(([call]) => call.path)).not.toContain(
            getSalesforceDescribePath('Invoice__c'),
        );
        // None before the first Refresh that had the calls
        expect(discoveredNames(await lowOnCalls().source.scan())).toEqual([]);
    });

    it("leaves out an object the user can't describe", async () => {
        const { source } = connect({
            [getSalesforceDescribePath('Invoice__c')]: response(
                salesforceError('INSUFFICIENT_ACCESS', 'no access'),
                403,
            ),
        });

        expect(discoveredNames(await source.scan())).toEqual(['Case']);
    });

    it('fails the scan when listing the objects is throttled, so the last good scan stays', async () => {
        const { source } = connect({
            [SALESFORCE_SOBJECTS_PATH]: response(
                salesforceError('REQUEST_LIMIT_EXCEEDED', 'limit'),
                403,
            ),
        });

        await expect(source.scan()).rejects.toBeInstanceOf(
            TooManyRequestsError,
        );
    });

    it("refuses a request on an object a Refresh can't offer, before calling Salesforce", async () => {
        const send = vi.fn(() => Promise.resolve(response({})));
        const source = connectLiveSource(salesforceIntegration, SETTINGS, send);
        const request = (object: string) =>
            source.run({
                query: JSON.stringify({
                    object,
                    kind: 'records',
                    columns: [{ name: 'Id', type: 'string' }],
                    where: null,
                    having: null,
                    sorts: [],
                }),
                limit: 10,
            });

        await expect(request('User')).rejects.toThrow();
        await expect(request('Invoice__c FROM User')).rejects.toThrow();
        await expect(request('Invoice__Share')).rejects.toThrow();
        expect(send).not.toHaveBeenCalled();
    });

    it("lets a Refresh describe any object, and nothing under an object's describe", () => {
        const { rules } = salesforceIntegration.connection.access(
            SETTINGS,
            SALESFORCE_EXPLORES,
        );
        expect(
            findAccessRule(rules, {
                method: 'GET',
                path: getSalesforceDescribePath('Invoice__c'),
            }),
        ).toBeDefined();
        expect(
            findAccessRule(rules, {
                method: 'GET',
                path: SALESFORCE_SOBJECTS_PATH,
            }),
        ).toMatchObject({ exact: true });
        expect(
            findAccessRule(rules, {
                method: 'GET',
                path: `${SALESFORCE_SOBJECTS_PATH}/Invoice__c/a01000000000001`,
            }),
        ).toBeUndefined();
    });
});

describe('Salesforce stored describes', () => {
    it('stores the picklist values a description lists, and reads them back the same', async () => {
        const values = Array.from({ length: 30 }, (_, index) => ({
            value: `V${index}`,
            label: `V${index}`,
            active: true,
        }));
        const { source } = connect({
            [getSalesforceDescribePath('Invoice__c')]: response({
                name: 'Invoice__c',
                fields: [
                    {
                        name: 'Status__c',
                        label: 'Status',
                        type: 'picklist',
                        groupable: true,
                        filterable: true,
                        picklistValues: [
                            {
                                value: 'Retired',
                                label: 'Retired',
                                active: false,
                            },
                            ...values,
                        ],
                    },
                ],
            }),
        });
        const describeOf = (
            explores: {
                name: string;
                dimensions: { name: string; description?: string }[];
            }[],
        ) =>
            explores
                .find(({ name }) => name === 'invoice__c')!
                .dimensions.find(({ name }) => name === 'status__c')!
                .description;

        const metadata = (await source.scan()) as {
            objects: Record<
                string,
                { fields: { name: string; picklistValues: unknown[] }[] }
            >;
        };
        const stored = metadata.objects.Invoice__c.fields.find(
            ({ name }) => name === 'Status__c',
        )!;
        const extend = () =>
            getLiveExtension(
                ApiConnectorType.SALESFORCE,
                getRefreshedLiveState(metadata),
            ).explores;

        expect(stored.picklistValues).toHaveLength(25);
        expect(describeOf(extend())).toMatch(/V24 and 5 more\.$/);
        expect(describeOf(extend())).not.toContain('Retired');
        // A Refresh short of calls keeps the stored, trimmed describe as is
        const { source: lowOnCalls } = connect({
            [SALESFORCE_LIMITS_PATH]: LOW_ON_CALLS,
        });
        const kept = await lowOnCalls.scan(metadata);
        expect(
            describeOf(
                getLiveExtension(
                    ApiConnectorType.SALESFORCE,
                    getRefreshedLiveState(kept),
                ).explores,
            ),
        ).toMatch(/V24 and 5 more\.$/);
    });
});
