import {
    DimensionType,
    FilterOperator,
    MetricType,
    TimeFrames,
} from '@lightdash/common';
import {
    ADDITIVE,
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    column,
    toLiveColumnKey,
    toLiveDefaultFields,
    toLiveDefaultModel,
    toUniqueLiveColumnKeys,
    type LiveCatalogTable,
    type LiveDefaultModel,
} from './catalog';

describe('toLiveColumnKey', () => {
    test.each([
        ['createdAt', 'created_at'],
        ['customEvent:plan', 'custom_event_plan'],
        ['Deal Stage', 'deal_stage'],
        ['dealstage:label', 'dealstage_label'],
        ['Amount__c', 'amount__c'],
        ['sessionCampaignName', 'session_campaign_name'],
        ['HTTPStatus', 'http_status'],
        ['already_snake', 'already_snake'],
        ['  padded  ', 'padded'],
    ])('%s → %s', (vendorKey, key) => {
        expect(toLiveColumnKey(vendorKey)).toBe(key);
    });
});

describe('toUniqueLiveColumnKeys', () => {
    test('suffixes a key an earlier or taken one has', () => {
        expect(
            toUniqueLiveColumnKeys(
                ['Deal Stage', 'deal_stage', 'dealStage', 'id'],
                ['id'],
            ),
        ).toEqual(['deal_stage', 'deal_stage_2', 'deal_stage_3', 'id_2']);
    });

    test('names a key with nothing left after normalizing', () => {
        expect(toUniqueLiveColumnKeys([':', '?'])).toEqual([
            'column',
            'column_2',
        ]);
    });
});

const TABLE: LiveCatalogTable = {
    name: 'report',
    apiName: 'runReport',
    maxDimensions: 9,
    maxMetrics: 10,
    dateRange: { column: 'date', defaultDays: 28 },
    incompatible: [
        {
            columns: ['clicks'],
            with: ['date_week'],
            reason: 'Clicks are daily only.',
            selectedOnly: true,
        },
    ],
    columns: [
        column({
            vendorKey: 'date',
            type: DimensionType.DATE,
            filterOperators: [FilterOperator.IN_THE_PAST],
            grain: { column: 'date', grain: TimeFrames.DAY },
        }),
        column({
            vendorKey: 'dateWeek',
            type: DimensionType.DATE,
            filterOperators: [],
            grain: { column: 'date', grain: TimeFrames.WEEK },
        }),
        column({
            vendorKey: 'clicks',
            type: DimensionType.NUMBER,
            filterOperators: [],
            regroup: { aggregation: 'additive' },
        }),
        column({
            vendorKey: 'impressions',
            type: DimensionType.NUMBER,
            filterOperators: [],
            regroup: { aggregation: 'additive' },
        }),
        column({
            vendorKey: 'ctr',
            type: DimensionType.NUMBER,
            filterOperators: [],
            regroup: {
                aggregation: 'ratio',
                numerator: 'clicks',
                denominator: 'impressions',
            },
        }),
        column({
            vendorKey: 'activeUsers',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
    ],
};

const MODEL: LiveDefaultModel = {
    name: 'search',
    table: 'report',
    label: 'Search',
    description: 'Search performance.',
    onByDefault: false,
    dimensions: [
        { name: 'day', column: 'date', label: 'Day' },
        {
            name: 'day_week',
            column: 'date_week',
            label: 'Week',
            onByDefault: false,
        },
    ],
    metrics: [
        {
            name: 'total_clicks',
            column: 'clicks',
            label: 'Clicks',
            type: MetricType.SUM,
        },
        {
            column: 'impressions',
            label: 'Impressions',
            type: MetricType.SUM,
            aiHint: 'Times shown.',
        },
        {
            column: 'ctr',
            label: 'CTR',
            type: MetricType.NUMBER,
            format: 'percent',
        },
        {
            column: 'active_users',
            label: 'Active users',
            type: MetricType.COUNT_DISTINCT,
        },
    ],
};

describe('buildLiveExploreDefinition', () => {
    test('takes presentation from the model and vendor rules from the catalog, by field name', () => {
        expect(buildLiveExploreDefinition(TABLE, MODEL)).toEqual({
            name: 'search',
            table: 'report',
            apiName: 'runReport',
            onByDefault: false,
            label: 'Search',
            description: 'Search performance.',
            maxDimensions: 9,
            maxMetrics: 10,
            dateRange: { dimension: 'day', defaultDays: 28 },
            incompatible: [
                {
                    fields: ['total_clicks'],
                    with: ['day_week'],
                    reason: 'Clicks are daily only.',
                    selectedOnly: true,
                },
            ],
            dimensions: [
                {
                    name: 'day',
                    apiName: 'date',
                    column: 'date',
                    label: 'Day',
                    type: DimensionType.DATE,
                    filterOperators: [FilterOperator.IN_THE_PAST],
                    timeInterval: { base: 'day', grain: TimeFrames.DAY },
                },
                {
                    name: 'day_week',
                    apiName: 'dateWeek',
                    column: 'date_week',
                    label: 'Week',
                    type: DimensionType.DATE,
                    filterOperators: [],
                    onByDefault: false,
                    timeInterval: { base: 'day', grain: TimeFrames.WEEK },
                },
            ],
            metrics: [
                {
                    name: 'total_clicks',
                    apiName: 'clicks',
                    column: 'clicks',
                    label: 'Clicks',
                    type: MetricType.SUM,
                    filterOperators: [],
                    aggregation: { aggregation: 'additive' },
                },
                {
                    name: 'impressions',
                    apiName: 'impressions',
                    column: 'impressions',
                    label: 'Impressions',
                    type: MetricType.SUM,
                    filterOperators: [],
                    aiHint: 'Times shown.',
                    aggregation: { aggregation: 'additive' },
                },
                {
                    name: 'ctr',
                    apiName: 'ctr',
                    column: 'ctr',
                    label: 'CTR',
                    type: MetricType.NUMBER,
                    format: 'percent',
                    filterOperators: [],
                    // The ratio's parts, by metric name
                    aggregation: {
                        aggregation: 'ratio',
                        numerator: 'total_clicks',
                        denominator: 'impressions',
                    },
                },
                {
                    name: 'active_users',
                    apiName: 'activeUsers',
                    column: 'active_users',
                    label: 'Active users',
                    type: MetricType.COUNT_DISTINCT,
                    filterOperators: [],
                },
            ],
        });
    });

    test('refuses a field over a column the table lacks', () => {
        expect(() =>
            buildLiveExploreDefinition(TABLE, {
                ...MODEL,
                dimensions: [
                    ...MODEL.dimensions,
                    { column: 'country', label: 'Country' },
                ],
            }),
        ).toThrow('no column "country"');
    });

    test('refuses a rule over a column no field reads', () => {
        expect(() =>
            buildLiveExploreDefinition(TABLE, {
                ...MODEL,
                metrics: MODEL.metrics.filter(
                    ({ column: key }) => key !== 'clicks' && key !== 'ctr',
                ),
            }),
        ).toThrow('no field reads "clicks"');
    });

    test('refuses a model over a table the catalog lacks', () => {
        expect(() =>
            buildLiveExploreDefinitions({ tables: [TABLE] }, [
                { ...MODEL, table: 'other' },
            ]),
        ).toThrow('reads table "other"');
    });

    test('refuses a ratio whose part no metric reads', () => {
        expect(() =>
            buildLiveExploreDefinition(
                { ...TABLE, incompatible: [] },
                {
                    ...MODEL,
                    metrics: MODEL.metrics.filter(
                        ({ column: key }) => key !== 'impressions',
                    ),
                },
            ),
        ).toThrow('0 fields read "impressions", expected one');
    });
});

describe('toLiveDefaultModel', () => {
    const table: LiveCatalogTable = {
        name: 'invoice',
        apiName: 'Invoice',
        label: 'Invoices',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'Status',
                label: 'Status',
                description: 'Where the invoice is.',
                type: DimensionType.STRING,
                filterOperators: [FilterOperator.EQUALS],
            }),
            column({
                vendorKey: 'amountUsd',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: ADDITIVE,
            }),
        ],
    };

    test('gives a dimension per column and a metric per value the vendor computes, as the vendor labels them', () => {
        expect(toLiveDefaultModel(table)).toStrictEqual({
            name: 'invoice',
            table: 'invoice',
            label: 'Invoices',
            description: 'Invoices',
            dimensions: [
                {
                    column: 'status',
                    label: 'Status',
                    description: 'Where the invoice is.',
                },
            ],
            metrics: [
                {
                    column: 'amount_usd',
                    label: 'Amount usd',
                    type: MetricType.NUMBER,
                },
            ],
        });
    });

    test('builds into an explore over its table', () => {
        const explore = buildLiveExploreDefinition(
            table,
            toLiveDefaultModel(table),
        );
        expect(explore.dimensions.map(({ name }) => name)).toStrictEqual([
            'status',
        ]);
        expect(explore.metrics.map(({ apiName }) => apiName)).toStrictEqual([
            'amountUsd',
        ]);
    });
});

describe('toLiveDefaultFields', () => {
    const table: LiveCatalogTable = {
        name: 'deals',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'hs_object_source',
                system: true,
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'dealstage',
                label: 'Deal stage',
                options: [
                    { value: '2', label: 'Won' },
                    { value: '1', label: 'Open' },
                ],
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'record_count',
                label: 'Records',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: ADDITIVE,
            }),
        ],
    };

    test('starts a system column off and labels a column of options by value', () => {
        expect(toLiveDefaultFields(table).dimensions).toStrictEqual([
            {
                column: 'hs_object_source',
                label: 'Hs object source',
                onByDefault: false,
            },
            {
                column: 'dealstage',
                label: 'Deal stage',
                valueLabels: { '1': 'Open', '2': 'Won' },
            },
        ]);
    });

    test("adds what the integration says of a column over the column's default", () => {
        expect(
            toLiveDefaultFields(table, table.columns, (col) =>
                col.regroup
                    ? { type: MetricType.COUNT, aiHint: 'Never sum.' }
                    : { onByDefault: true },
            ),
        ).toStrictEqual({
            dimensions: [
                {
                    column: 'hs_object_source',
                    label: 'Hs object source',
                    onByDefault: true,
                },
                {
                    column: 'dealstage',
                    label: 'Deal stage',
                    valueLabels: { '1': 'Open', '2': 'Won' },
                    onByDefault: true,
                },
            ],
            metrics: [
                {
                    column: 'record_count',
                    label: 'Records',
                    aiHint: 'Never sum.',
                    type: MetricType.COUNT,
                },
            ],
        });
    });
});
