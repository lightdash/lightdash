import {
    ApiConnectorType,
    ParameterError,
    type ExternalConnectionApiSource,
    type MetricQuery,
} from '@lightdash/common';
import { toLiveColumnKey } from './catalog/catalog';
import { buildLiveExplores, compileLiveMetricQuery } from './explores/build';
import { getLiveSourceCatalog, getLiveSourceModels } from './explores/source';
import { extendLiveModel, findAccessRule } from './integration';
import {
    HUBSPOT_DEAL_PROPERTIES,
    HUBSPOT_OWNER_PROPERTIES,
    HUBSPOT_OWNERS,
} from './integrations/hubspot/hubspot.fixtures';
import { connectLiveSource } from './liveSource.mock';
import {
    getLiveIntegration,
    isLiveIntegrationRegistered,
    parseStoredApiSource,
} from './registry';
import { isStorageFileColumn } from './storage/model';
import { type LiveHttpResponse } from './types';

/** What a Refresh stores for an integration whose declared explore has no fields of its own. */
const SAMPLE_METADATA: Partial<Record<ApiConnectorType, unknown>> = {
    [ApiConnectorType.SUPABASE]: {
        tables: {
            orders: {
                properties: { id: { type: 'integer', format: 'bigint' } },
            },
        },
    },
    [ApiConnectorType.GOOGLE_DRIVE]: {
        files: [
            {
                id: 'file-1',
                name: 'plan.xlsx',
                parentId: null,
                version: 'rev-1',
                tables: [
                    {
                        sheetId: '1',
                        sheetName: 'Budget',
                        columns: [
                            { name: 'Region', type: 'string' },
                            { name: 'Amount', type: 'number' },
                        ],
                    },
                ],
            },
        ],
        skipped: [],
    },
    [ApiConnectorType.AMAZON_S3]: {
        files: [
            {
                id: 'exports/orders.csv',
                name: 'orders.csv',
                parentId: 'exports/',
                version: 'etag-1',
                tables: [
                    {
                        sheetId: '',
                        sheetName: null,
                        columns: [
                            { name: 'Region', type: 'string' },
                            { name: 'Amount', type: 'number' },
                        ],
                    },
                ],
            },
        ],
        skipped: [],
    },
    [ApiConnectorType.MICROSOFT]: {
        files: [
            {
                id: 'item:b!drive1:01ITEM',
                name: 'forecast.xlsx',
                parentId: 'drive:b!drive1',
                version: 'ctag-1',
                tables: [
                    {
                        sheetId: '1',
                        sheetName: 'Forecast',
                        columns: [
                            { name: 'Region', type: 'string' },
                            { name: 'Forecast', type: 'number' },
                        ],
                    },
                ],
            },
        ],
        skipped: [],
    },
    [ApiConnectorType.AIRTABLE]: {
        tables: [
            {
                id: 'tblAbCdEfGhIjKlMn',
                name: 'Tickets',
                fields: [{ id: 'fld1', name: 'Name', type: 'singleLineText' }],
            },
        ],
    },
};

/** What a Refresh stores for an integration whose scan adds to its catalog. */
const CATALOG_METADATA: Partial<Record<ApiConnectorType, unknown>> = {
    [ApiConnectorType.HUBSPOT]: {
        properties: {
            deals: HUBSPOT_DEAL_PROPERTIES,
            contacts: HUBSPOT_OWNER_PROPERTIES,
        },
        owners: HUBSPOT_OWNERS,
        customObjects: [
            {
                objectTypeId: '2-123456',
                name: 'subscriptions',
                label: 'Subscriptions',
                properties: HUBSPOT_DEAL_PROPERTIES,
            },
        ],
    },
};

/**
 * Checks every integration in the registry keeps the contract the rest of
 * the backend relies on. A new integration only adds its sample settings.
 */
const SAMPLE_SETTINGS: {
    [C in ApiConnectorType]: Extract<
        ExternalConnectionApiSource,
        { connector: C }
    >;
} = {
    [ApiConnectorType.GA4]: {
        connector: ApiConnectorType.GA4,
        propertyId: '123',
    },
    [ApiConnectorType.AMAZON_S3]: {
        connector: ApiConnectorType.AMAZON_S3,
        bucket: 'acme-finance',
        region: 'eu-west-1',
        accessKeyId: 'AKIAABCDEFGHIJKLMNOP',
        prefix: 'exports/',
        endpoint: null,
        selection: {
            items: [
                { id: 'exports/orders.csv', kind: 'file', name: 'orders.csv' },
            ],
        },
    },
    [ApiConnectorType.MICROSOFT]: {
        connector: ApiConnectorType.MICROSOFT,
        tenantId: '6c1f0bd2-1d4a-4f39-9d4e-0f9a8a3d8b11',
        selection: {
            items: [
                {
                    id: 'item:b!drive1:01ITEM',
                    kind: 'file',
                    name: 'forecast.xlsx',
                },
            ],
        },
    },
    [ApiConnectorType.GOOGLE_DRIVE]: {
        connector: ApiConnectorType.GOOGLE_DRIVE,
        selection: {
            items: [{ id: 'file-1', kind: 'file', name: 'plan.xlsx' }],
        },
    },
    [ApiConnectorType.SEARCH_CONSOLE]: {
        connector: ApiConnectorType.SEARCH_CONSOLE,
        siteUrl: 'sc-domain:example.com',
    },
    [ApiConnectorType.YOUTUBE_ANALYTICS]: {
        connector: ApiConnectorType.YOUTUBE_ANALYTICS,
        channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
    },
    [ApiConnectorType.LINKEDIN_ADS]: {
        connector: ApiConnectorType.LINKEDIN_ADS,
        adAccountId: '507404993',
    },
    [ApiConnectorType.POSTHOG]: {
        connector: ApiConnectorType.POSTHOG,
        projectId: '42',
    },
    [ApiConnectorType.META_ADS]: {
        connector: ApiConnectorType.META_ADS,
        adAccountId: '123',
    },
    [ApiConnectorType.GOOGLE_ADS]: {
        connector: ApiConnectorType.GOOGLE_ADS,
        customerId: '1234567890',
        loginCustomerId: null,
    },
    [ApiConnectorType.GITHUB]: {
        connector: ApiConnectorType.GITHUB,
        owner: 'lightdash',
        repo: 'lightdash',
    },
    [ApiConnectorType.AMPLITUDE]: {
        connector: ApiConnectorType.AMPLITUDE,
    },
    [ApiConnectorType.MIXPANEL]: {
        connector: ApiConnectorType.MIXPANEL,
        projectId: '12345',
    },
    [ApiConnectorType.SUPABASE]: {
        connector: ApiConnectorType.SUPABASE,
    },
    [ApiConnectorType.SENTRY]: {
        connector: ApiConnectorType.SENTRY,
        organizationSlug: 'acme',
        projectSlugs: ['mobile-ios'],
    },
    [ApiConnectorType.AIRTABLE]: {
        connector: ApiConnectorType.AIRTABLE,
        baseId: 'appAbCdEfGhIjKlMn',
    },
    [ApiConnectorType.STATSIG]: {
        connector: ApiConnectorType.STATSIG,
    },
    [ApiConnectorType.PYLON]: {
        connector: ApiConnectorType.PYLON,
    },
    [ApiConnectorType.ATTIO]: { connector: ApiConnectorType.ATTIO },
    [ApiConnectorType.HUBSPOT]: { connector: ApiConnectorType.HUBSPOT },
    [ApiConnectorType.SALESFORCE]: { connector: ApiConnectorType.SALESFORCE },
    [ApiConnectorType.STRIPE]: { connector: ApiConnectorType.STRIPE },
};

const SERVER_ERROR: LiveHttpResponse = {
    status: 500,
    headers: {},
    body: { error: { message: 'boom' } },
};

const connect = (settings: ExternalConnectionApiSource) => {
    const send = vi.fn().mockResolvedValue(SERVER_ERROR);
    const source = connectLiveSource(
        getLiveIntegration(settings.connector),
        settings,
        send,
    );
    return { send, source };
};

describe.each(Object.values(SAMPLE_SETTINGS))(
    'live integration $connector',
    (settings) => {
        const integration = getLiveIntegration(settings.connector);

        test('stores its settings as they are', () => {
            expect(integration.connection.settings.parse(settings)).toEqual(
                settings,
            );
        });

        test('reads a stored source that carries the engine keys too', () => {
            expect(
                parseStoredApiSource({
                    ...settings,
                    sourceName: 'source',
                    fields: {},
                    lastScan: { fields: [], scannedAt: '2026-11-23' },
                }),
            ).toEqual(settings);
        });

        test('declares at least one explore, or discovers them, each under its own name', () => {
            const names = integration.model.explores.map(({ name }) => name);
            if (names.length === 0) {
                expect(integration.model.extend).toBeDefined();
            }
            expect(new Set(names).size).toBe(names.length);
        });

        test('builds its explores from its catalog, keyed by the vendor key', () => {
            const { catalog } = integration.model;
            expect(catalog.kind).toBe(integration.catalog.kind);
            const metadata =
                CATALOG_METADATA[settings.connector] ??
                SAMPLE_METADATA[settings.connector];
            const state = {
                scan: metadata
                    ? { at: '2026-11-06T12:00:00Z', metadata }
                    : null,
            };
            const sourceCatalog = getLiveSourceCatalog(
                settings.connector,
                state,
            );
            const tableNames = sourceCatalog.tables.map(({ name }) => name);
            expect(new Set(tableNames).size).toBe(tableNames.length);
            sourceCatalog.tables.forEach((table) => {
                const keys = table.columns.map(({ key }) => key);
                expect(new Set(keys).size).toBe(keys.length);
                // Mechanical normalization only, plus a suffix on a collision;
                // a storage table's row counter has no vendor key
                table.columns
                    .filter(isStorageFileColumn)
                    .forEach(({ key, vendorKey }) => {
                        expect(key).toMatch(
                            new RegExp(
                                `^${toLiveColumnKey(vendorKey)}(_\\d+)?$`,
                            ),
                        );
                    });
            });
            if (CATALOG_METADATA[settings.connector]) {
                expect(sourceCatalog.tables.length).toBeGreaterThan(
                    catalog.tables.length,
                );
            }
            const models = getLiveSourceModels(settings.connector, state);
            expect(models.length).toBeGreaterThan(0);
            models.forEach(({ definition }) => {
                const table = sourceCatalog.tables.find(
                    ({ name }) => name === definition.table,
                );
                expect(table).toBeDefined();
                [...definition.dimensions, ...definition.metrics].forEach(
                    (field) => {
                        expect(
                            table?.columns.find(
                                ({ key }) => key === field.column,
                            )?.vendorKey,
                        ).toBe(field.apiName);
                    },
                );
            });
        });

        test('refuses a limit that is not a positive number before calling', async () => {
            const { send, source } = connect(settings);
            await expect(
                source.run({
                    query: '',
                    limit: 0,
                }),
            ).rejects.toBeInstanceOf(ParameterError);
            expect(send).not.toHaveBeenCalled();
        });

        test('refuses an empty request before calling', async () => {
            const { send, source } = connect(settings);
            await expect(
                source.run({
                    query: '',
                    limit: 10,
                }),
            ).rejects.toBeInstanceOf(ParameterError);
            expect(send).not.toHaveBeenCalled();
        });

        test('runs what it compiles, and explains a failed call', async () => {
            const metadata = SAMPLE_METADATA[settings.connector];
            const explores =
                metadata === undefined
                    ? []
                    : (extendLiveModel(integration.model, metadata)?.explores ??
                      []);
            const state = {
                scan: metadata
                    ? { at: '2026-11-06T12:00:00Z', metadata }
                    : null,
                modelNames: {},
                fields: {},
                explores: {},
            };
            const [explore] = buildLiveExplores({
                connectionUuid: '03386598-7a51-45b2-b1f9-5ef55bd09016',
                sourceName: settings.connector,
                name: 'Source',
                apiSource: settings,
                state,
            });
            // A metric where the explore has one, else a dimension
            const [{ definition }] = getLiveSourceModels(
                settings.connector,
                state,
            );
            const [metric] = definition.metrics;
            const [dimension] = definition.dimensions;
            const metricQuery: MetricQuery = {
                exploreName: explore.name,
                dimensions: metric ? [] : [`${explore.name}_${dimension.name}`],
                metrics: metric ? [`${explore.name}_${metric.name}`] : [],
                filters: {},
                sorts: [],
                limit: 10,
                tableCalculations: [],
            };
            const compiled = compileLiveMetricQuery({
                explore,
                metricQuery,
                timezone: 'UTC',
                now: new Date('2026-11-06T12:00:00Z'),
            });

            const { send, source } = connect(settings);
            const run = source.run({
                query: compiled.query,
                limit: compiled.requestLimit,
            });
            await expect(run).rejects.toThrow();
            await expect(run).rejects.not.toBeInstanceOf(ParameterError);
            // A storage integration reads files through the storage
            // runtime, which `storage/runtime.test.ts` covers
            if (!integration.storage) {
                expect(send).toHaveBeenCalled();
            }
            // Every call it makes is one its access rules allow
            const { rules } = integration.connection.access(settings, [
                ...integration.model.explores,
                ...explores,
            ]);
            send.mock.calls.forEach(([request]) => {
                expect(findAccessRule(rules, request)).toBeDefined();
            });
        });

        test('states its access as read rules', () => {
            const { rules } = integration.connection.access(
                settings,
                integration.model.explores,
            );
            expect(rules.length).toBeGreaterThan(0);
            rules.forEach((rule) => {
                expect(rule.effect).toBe('read');
                expect(rule.path).toMatch(/^\//);
            });
        });
    },
);
