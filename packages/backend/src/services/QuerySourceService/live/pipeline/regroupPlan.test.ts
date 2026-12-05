import {
    ApiConnectorType,
    DimensionType,
    getApiSourceCapabilities,
    getItemMap,
    ParameterError,
    UnexpectedServerError,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { buildLiveExplores, compileLiveMetricQuery } from '../explores/build';
import { getLiveExplore } from '../explores/definition';
import { runLiveRegroup } from './localSql';
import {
    runLiveLocalStepOnFetches,
    toLiveFetchNode,
    type LivePipeline,
    type LiveRows,
} from './pipeline';
import {
    getLiveRegroupParts,
    toLiveRegroupMetrics,
    type LiveRegroup,
} from './regroupPlan';

const [ADS] = buildLiveExplores({
    connectionUuid: 'c1',
    sourceName: 'google_ads',
    name: 'Google Ads',
    apiSource: {
        connector: ApiConnectorType.GOOGLE_ADS,
        customerId: '1234567890',
        loginCustomerId: null,
    },
});

const ads = (name: string) => `${ADS.name}_${name}`;

const regroupLiveRows = (rows: LiveRows, regroup: LiveRegroup) =>
    runLiveRegroup(
        { kind: 'regroup', nodeId: 'local', reads: 'vendor', ...regroup },
        { vendor: rows },
    );

const column = (reference: string, type: DimensionType) => ({
    reference,
    type,
});

// Daily rows the vendor returned, regrouped by campaign
const dailyRows = {
    rows: [
        {
            [ads('date')]: '2026-11-01',
            [ads('campaign_name')]: 'Brand',
            [ads('clicks')]: 10,
            [ads('impressions')]: 100,
            [ads('ctr')]: 0.1,
        },
        {
            [ads('date')]: '2026-11-02',
            [ads('campaign_name')]: 'Brand',
            [ads('clicks')]: 30,
            [ads('impressions')]: 100,
            [ads('ctr')]: 0.3,
        },
        {
            [ads('date')]: '2026-11-01',
            [ads('campaign_name')]: 'Search',
            [ads('clicks')]: 5,
            [ads('impressions')]: null,
            [ads('ctr')]: null,
        },
    ],
    columns: {
        [ads('date')]: column(ads('date'), DimensionType.DATE),
        [ads('campaign_name')]: column(
            ads('campaign_name'),
            DimensionType.STRING,
        ),
        [ads('clicks')]: column(ads('clicks'), DimensionType.NUMBER),
        [ads('impressions')]: column(ads('impressions'), DimensionType.NUMBER),
        [ads('ctr')]: column(ads('ctr'), DimensionType.NUMBER),
    },
};

describe('toLiveRegroupMetrics', () => {
    it('sums additive metrics and recomputes ratios from their parts', () => {
        expect(
            toLiveRegroupMetrics({
                explore: ADS,
                metricIds: [ads('clicks'), ads('ctr'), ads('average_cpc')],
                across: 'Date',
            }),
        ).toEqual([
            { fieldId: ads('clicks'), combine: 'sum' },
            {
                fieldId: ads('ctr'),
                combine: 'ratio',
                numerator: ads('clicks'),
                denominator: ads('impressions'),
            },
            {
                fieldId: ads('average_cpc'),
                combine: 'ratio',
                numerator: ads('cost'),
                denominator: ads('clicks'),
            },
        ]);
    });

    it('refuses a non-additive metric, naming it and the regrouped field', () => {
        const regroup = () =>
            toLiveRegroupMetrics({
                explore: ADS,
                metricIds: [ads('clicks'), ads('average_cpm')],
                across: 'Date',
            });
        expect(regroup).toThrow(ParameterError);
        expect(regroup).toThrow(
            "Average CPM can't be combined across Date; use a built-in grain.",
        );
    });

    it("reads the catalog's regrouping from the field rule, not the explore's tags", () => {
        const apiSource = getLiveExplore(ADS);
        const capabilities = getApiSourceCapabilities(apiSource);
        const explore: Explore = {
            ...ADS,
            apiSource: {
                ...apiSource,
                fields: {
                    ...apiSource.fields,
                    [ads('clicks')]: {
                        ...apiSource.fields[ads('clicks')],
                        regroup: { aggregation: 'non_additive' },
                    },
                },
                capabilities: {
                    ...capabilities,
                    metrics: {
                        ...capabilities.metrics,
                        clicks: { aggregation: 'additive' },
                    },
                },
            },
        };
        expect(() =>
            toLiveRegroupMetrics({
                explore,
                metricIds: [ads('clicks')],
                across: 'Date',
            }),
        ).toThrow("Clicks can't be combined across Date");
    });

    it('regroups an explore built before field rules carried it by its tags', () => {
        const apiSource = getLiveExplore(ADS);
        const explore: Explore = {
            ...ADS,
            apiSource: {
                ...apiSource,
                fields: Object.fromEntries(
                    Object.entries(apiSource.fields).map(
                        ([fieldId, { regroup, ...rule }]) => [fieldId, rule],
                    ),
                ),
            },
        };
        expect(
            toLiveRegroupMetrics({
                explore,
                metricIds: [ads('clicks'), ads('ctr')],
                across: 'Date',
            }),
        ).toEqual([
            { fieldId: ads('clicks'), combine: 'sum' },
            {
                fieldId: ads('ctr'),
                combine: 'ratio',
                numerator: ads('clicks'),
                denominator: ads('impressions'),
            },
        ]);
    });

    it('refuses a metric the explore lacks as our error', () => {
        expect(() =>
            toLiveRegroupMetrics({
                explore: ADS,
                metricIds: [ads('missing')],
                across: 'Date',
            }),
        ).toThrow(UnexpectedServerError);
    });

    it('lists the ratio parts the fetch must read', () => {
        expect(
            getLiveRegroupParts([
                { fieldId: ads('clicks'), combine: 'sum' },
                {
                    fieldId: ads('ctr'),
                    combine: 'ratio',
                    numerator: ads('clicks'),
                    denominator: ads('impressions'),
                },
            ]),
        ).toEqual([ads('clicks'), ads('impressions')]);
    });
});

describe('runLiveRegroup', () => {
    const metrics = toLiveRegroupMetrics({
        explore: ADS,
        metricIds: [ads('clicks'), ads('ctr')],
        across: 'Date',
    });

    it('sums additive metrics and recomputes ratios per group, dropping parts the query did not ask for', async () => {
        expect(
            await regroupLiveRows(dailyRows, {
                groupBy: [ads('campaign_name')],
                bins: [],
                metrics,
                sorts: [],
                limit: 500,
            }),
        ).toEqual({
            rows: [
                {
                    [ads('campaign_name')]: 'Brand',
                    [ads('clicks')]: 40,
                    // (10 + 30) / (100 + 100), not the mean of 0.1 and 0.3
                    [ads('ctr')]: 0.2,
                },
                {
                    [ads('campaign_name')]: 'Search',
                    [ads('clicks')]: 5,
                    // No impressions to divide by
                    [ads('ctr')]: null,
                },
            ],
            columns: {
                [ads('campaign_name')]: dailyRows.columns[ads('campaign_name')],
                [ads('clicks')]: dailyRows.columns[ads('clicks')],
                [ads('ctr')]: dailyRows.columns[ads('ctr')],
            },
        });
    });

    it('sorts and limits the regrouped rows', async () => {
        const { rows } = await regroupLiveRows(dailyRows, {
            groupBy: [ads('campaign_name')],
            bins: [],
            metrics,
            sorts: [{ fieldId: ads('clicks'), descending: false }],
            limit: 1,
        });
        expect(rows).toEqual([
            {
                [ads('campaign_name')]: 'Search',
                [ads('clicks')]: 5,
                [ads('ctr')]: null,
            },
        ]);
    });

    it('collapses every row into one when grouped by nothing', async () => {
        const { rows } = await regroupLiveRows(dailyRows, {
            groupBy: [],
            bins: [],
            metrics,
            sorts: [],
            limit: 500,
        });
        expect(rows).toEqual([{ [ads('clicks')]: 45, [ads('ctr')]: 0.225 }]);
    });
});

describe('a regroup local step', () => {
    const metricQuery: MetricQuery = {
        exploreName: ADS.name,
        dimensions: [ads('date'), ads('campaign_name')],
        metrics: [ads('clicks'), ads('impressions'), ads('ctr')],
        filters: {},
        sorts: [],
        limit: 500,
        tableCalculations: [],
    };
    const compiled = compileLiveMetricQuery({
        explore: ADS,
        metricQuery,
        timezone: 'UTC',
        now: new Date('2026-11-23T12:00:00Z'),
    });
    const pipeline = (needsEveryRow: boolean): LivePipeline => ({
        fetches: [
            toLiveFetchNode({
                nodeId: 'vendor',
                title: 'Performance',
                connectionUuid: 'c1',
                integration: ApiConnectorType.GOOGLE_ADS,
                compiled,
                needsEveryRow,
            }),
        ],
        local: {
            kind: 'regroup',
            nodeId: 'local',
            reads: 'vendor',
            groupBy: [ads('campaign_name')],
            bins: [],
            metrics: toLiveRegroupMetrics({
                explore: ADS,
                metricIds: [ads('ctr')],
                across: 'Date',
            }),
            sorts: [],
            limit: 500,
        },
    });
    // The vendor's columns, keyed as the compiled request names them
    const vendorRows = dailyRows.rows.map((row) =>
        Object.fromEntries(
            Object.entries(compiled.fieldIdsByColumn).map(
                ([vendorColumn, fieldId]) => [vendorColumn, row[fieldId]],
            ),
        ),
    );
    const run = (needsEveryRow: boolean, hasMoreRows: boolean) =>
        runLiveLocalStepOnFetches({
            pipeline: pipeline(needsEveryRow),
            resultsByNodeId: {
                vendor: {
                    columns: [],
                    rows: vendorRows,
                    hasMoreRows,
                    bytesRead: null,
                },
            },
            fields: getItemMap(ADS),
            label: 'Google Ads',
            maxRows: 500,
        });

    it('regroups the complete fetch it reads', async () => {
        expect((await run(true, false)).rows).toEqual([
            { [ads('campaign_name')]: 'Brand', [ads('ctr')]: 0.2 },
            { [ads('campaign_name')]: 'Search', [ads('ctr')]: null },
        ]);
    });

    it('refuses to regroup a fetch the API cut short', () => {
        expect(() => run(true, true)).toThrow(/"Performance" was cut off/);
    });

    it('refuses a plan that regroups a fetch sorted or sliced before regrouping', () => {
        const sorted = pipeline(true);
        const [fetch] = sorted.fetches;
        expect(() =>
            runLiveLocalStepOnFetches({
                pipeline: {
                    ...sorted,
                    fetches: [
                        {
                            ...fetch,
                            compiled: {
                                ...fetch.compiled,
                                limit: fetch.compiled.requestLimit - 1,
                            },
                        },
                    ],
                },
                resultsByNodeId: {
                    vendor: {
                        columns: [],
                        rows: vendorRows,
                        hasMoreRows: false,
                        bytesRead: null,
                    },
                },
                fields: getItemMap(ADS),
                label: 'Google Ads',
                maxRows: 500,
            }),
        ).toThrow(UnexpectedServerError);
    });

    it('refuses a plan that regroups a fetch not marked as needing every row', () => {
        expect(() => run(false, false)).toThrow(UnexpectedServerError);
    });
});
