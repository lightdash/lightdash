import {
    ApiConnectorType,
    DimensionType,
    getItemMap,
    HYDRA_DEFAULT_SOURCE,
    ParameterError,
    UnexpectedServerError,
    type MetricQuery,
} from '@lightdash/common';
import { buildLiveExplores, compileLiveMetricQuery } from '../explores/build';
import {
    composeLiveFetches,
    toLiveFetchNode,
    type LivePipeline,
} from './pipeline';
import {
    getLiveRegroupParts,
    regroupLiveRows,
    toLiveRegroupMetrics,
} from './regroup';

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
const [EVENTS] = buildLiveExplores({
    connectionUuid: 'c2',
    sourceName: 'hydra',
    name: 'Hydra',
    apiSource: HYDRA_DEFAULT_SOURCE,
});

const ads = (name: string) => `${ADS.name}_${name}`;
const events = (name: string) => `${EVENTS.name}_${name}`;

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
                explore: EVENTS,
                metricIds: [events('event_count'), events('unique_users')],
                across: 'Date',
            });
        expect(regroup).toThrow(ParameterError);
        expect(regroup).toThrow(
            "Unique users can't be combined across Date; use a built-in grain.",
        );
    });

    it('refuses a metric the explore lacks as our error', () => {
        expect(() =>
            toLiveRegroupMetrics({
                explore: EVENTS,
                metricIds: [events('missing')],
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

describe('regroupLiveRows', () => {
    const metrics = toLiveRegroupMetrics({
        explore: ADS,
        metricIds: [ads('clicks'), ads('ctr')],
        across: 'Date',
    });

    it('sums additive metrics and recomputes ratios per group, dropping parts the query did not ask for', () => {
        expect(
            regroupLiveRows(dailyRows, {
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

    it('sorts and limits the regrouped rows', () => {
        const { rows } = regroupLiveRows(dailyRows, {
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

    it('collapses every row into one when grouped by nothing', () => {
        const { rows } = regroupLiveRows(dailyRows, {
            groupBy: [],
            bins: [],
            metrics,
            sorts: [],
            limit: 500,
        });
        expect(rows).toEqual([{ [ads('clicks')]: 45, [ads('ctr')]: 0.225 }]);
    });
});

describe('a regroup composer step', () => {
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
                compiled,
                needsEveryRow,
            }),
        ],
        compose: {
            kind: 'regroup',
            nodeId: 'composer',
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
        composeLiveFetches({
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

    it('regroups the complete fetch it reads', () => {
        expect(run(true, false).rows).toEqual([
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
            composeLiveFetches({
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
