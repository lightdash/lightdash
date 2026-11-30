import {
    ApiConnectorType,
    DimensionType,
    ExploreType,
    FieldType,
    FilterOperator,
    SupportedDbtAdapter,
    toolGrepFieldsStructuredContentSchema,
    type Explore,
} from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import type { FindExploresFn } from '../types/aiAgentDependencies';
import { getGrepFields } from './grepFields';

vi.mock('@sentry/node', () => ({
    captureException: vi.fn(),
    addBreadcrumb: vi.fn(),
    getActiveSpan: vi.fn(),
}));

vi.mock('../../../../logging/logger', () => ({
    __esModule: true,
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

const dimension = (table: string, name: string, label: string) => ({
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    name,
    label,
    table,
    tableLabel: table,
    sql: `\${TABLE}.${name}`,
    hidden: false,
    compiledSql: `${table}.${name}`,
    tablesReferences: [table],
});

const explore = (
    name: string,
    fields: [string, string][],
    apiSource?: Explore['apiSource'],
): Explore => ({
    targetDatabase: SupportedDbtAdapter.POSTGRES,
    name,
    label: name,
    tags: [],
    baseTable: name,
    joinedTables: [],
    ...(apiSource ? { type: ExploreType.API_SOURCE, apiSource } : {}),
    tables: {
        [name]: {
            name,
            label: name,
            database: 'db',
            schema: 'public',
            sqlTable: name,
            dimensions: Object.fromEntries(
                fields.map(([field, label]) => [
                    field,
                    dimension(name, field, label),
                ]),
            ),
            metrics: {},
            lineageGraph: {},
        },
    } as Explore['tables'],
});

const hubspotDeals = explore(
    'hubspot_deals',
    [
        ['stage', 'Deal stage'],
        ['owner_email', 'Owner email'],
        ['close_date', 'Close date'],
    ],
    {
        connectionUuid: 'connection-uuid',
        integration: ApiConnectorType.HUBSPOT,
        baseVersion: 1,
        filterGroups: { or: false, nested: false },
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        fields: {
            hubspot_deals_stage: {
                apiName: 'dealstage',
                filterOperators: [
                    FilterOperator.EQUALS,
                    FilterOperator.NOT_EQUALS,
                ],
            },
            hubspot_deals_owner_email: {
                apiName: 'owner_email',
                filterOperators: [],
            },
            hubspot_deals_close_date: {
                apiName: 'closedate',
                filterOperators: [FilterOperator.IN_BETWEEN],
            },
        },
        incompatible: [
            {
                fields: ['hubspot_deals_owner_email'],
                with: ['hubspot_deals_close_date'],
                reason: 'Owners are read separately from deals.',
            },
            {
                fields: ['hubspot_deals_close_date'],
                with: ['hubspot_deals_amount'],
                reason: 'Not a matched field.',
            },
            {
                fields: ['hubspot_deals_stage'],
                with: ['hubspot_deals_close_date'],
                reason: 'Stage history is a separate search.',
                selectedOnly: true,
            },
        ],
    },
);

const warehouseDeals = explore('deals', [['stage', 'Deal stage']]);

const grep = async (patterns: string[]) => {
    const tool = getGrepFields({
        availableExplores: [hubspotDeals, warehouseDeals],
        findExplores: vi.fn(async () => ({
            topMatchingFields: [],
        })) as unknown as FindExploresFn,
        verifiedFieldUsage: new Map(),
    });
    return (await tool.execute!(
        { patterns, exploreName: null },
        {} as Parameters<NonNullable<typeof tool.execute>>[1],
    )) as {
        result: string;
        structuredContent: unknown;
    };
};

describe('grepFields on live data source explores', () => {
    it('gives the row cap, each matched field’s operators and the combinations that clash', async () => {
        const { result } = await grep(['stage|owner']);

        expect(result).toContain(
            'live data source (HubSpot): one query returns at most 1000 rows',
        );
        expect(result).toContain(
            "hubspot_deals_owner_email can't run with hubspot_deals_close_date: Owners are read separately from deals.",
        );
        expect(result).toContain(
            "hubspot_deals_stage can't be selected with hubspot_deals_close_date (filtering on them is fine): Stage history is a separate search.",
        );
        expect(result).not.toContain('Not a matched field.');
        expect(result).toContain(
            'hubspot_deals/hubspot_deals_stage  [dimension string] filters: equals,notEquals',
        );
        expect(result).toContain(
            'hubspot_deals/hubspot_deals_owner_email  [dimension string] filters: none',
        );
        // A warehouse explore has no live rules
        expect(result).toMatch(
            /deals\/deals_stage {2}\[dimension string\] Deal stage/,
        );
    });

    it('returns the same rules as structured content', async () => {
        const { structuredContent } = await grep(['stage']);
        const parsed =
            toolGrepFieldsStructuredContentSchema.parse(structuredContent);
        const [live, warehouse] = parsed.patterns[0].resultsByExplore.sort(
            (a, b) => (a.liveDataSource ? -1 : 1) - (b.liveDataSource ? -1 : 1),
        );
        expect(live.liveDataSource).toEqual({
            integration: 'HubSpot',
            maxRows: 1000,
            incompatible: [
                {
                    fields: ['hubspot_deals_stage'],
                    with: ['hubspot_deals_close_date'],
                    reason: 'Stage history is a separate search.',
                    selectedOnly: true,
                },
            ],
        });
        expect(live.fields[0].filterOperators).toEqual(['equals', 'notEquals']);
        expect(warehouse.liveDataSource).toBeNull();
        expect(warehouse.fields[0].filterOperators).toBeNull();
    });
});
