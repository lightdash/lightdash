import { describe, expect, it } from 'vitest';
import { DimensionType } from '../types/field';
import { ChartKind, MapChartLocation } from '../types/savedCharts';
import { US_STATE_CODES } from './areaMapCodes';
import {
    FEW_CATEGORIES_THRESHOLD,
    MANY_CATEGORIES_THRESHOLD,
    MAX_SPLIT_GROUPS,
    recommendChartTypes,
    type ChartRecommendation,
    type ChartRecommendationInput,
    type RecommendationDimension,
} from './recommendChartType';

const dimension = (
    fieldId: string,
    type: RecommendationDimension['type'],
    label = fieldId,
    name = label,
): RecommendationDimension => ({ fieldId, type, label, name });

const metric = (fieldId: string) => ({ fieldId });

const kinds = (input: ChartRecommendationInput) =>
    recommendChartTypes(input).map((recommendation) => recommendation.kind);

const first = (input: ChartRecommendationInput): ChartRecommendation => {
    const [recommendation] = recommendChartTypes(input);
    if (!recommendation) throw new Error('expected a recommendation');
    return recommendation;
};

describe('recommendChartTypes', () => {
    it('keeps the category thresholds as named heuristics', () => {
        expect(MANY_CATEGORIES_THRESHOLD).toBe(10);
        expect(FEW_CATEGORIES_THRESHOLD).toBe(6);
        expect(MAX_SPLIT_GROUPS).toBe(5);
    });

    const dateAndCategory = (groupCount: number | undefined) => ({
        dimensions: [
            dimension('orders_date', DimensionType.DATE, 'Order date'),
            dimension('orders_status', DimensionType.STRING, 'Status'),
        ],
        metrics: [metric('orders_total')],
        ...(groupCount === undefined
            ? {}
            : { distinctCounts: { orders_status: groupCount } }),
    });

    it('splits a date and a category by the category when there are 5 groups', () => {
        const ranked = recommendChartTypes(dateAndCategory(5));
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.LINE,
            ChartKind.AREA,
            ChartKind.VERTICAL_BAR,
            ChartKind.TABLE,
        ]);
        expect(ranked[0].pivotFieldIds).toEqual(['orders_status']);
    });

    it('puts a table first when a date is split by more than 5 groups', () => {
        const ranked = recommendChartTypes(dateAndCategory(6));
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.TABLE,
            ChartKind.LINE,
            ChartKind.AREA,
            ChartKind.VERTICAL_BAR,
        ]);
        expect(ranked[0].pivotFieldIds).toEqual([]);
        expect(ranked[1].pivotFieldIds).toEqual(['orders_status']);
    });

    it('keeps the line split when the group count is unknown', () => {
        const ranked = recommendChartTypes(dateAndCategory(undefined));
        expect(ranked[0].kind).toBe(ChartKind.LINE);
        expect(ranked[0].pivotFieldIds).toEqual(['orders_status']);
    });

    it('puts a treemap first when two categories are grouped by more than 5 values', () => {
        const ranked = recommendChartTypes({
            dimensions: [
                dimension('orders_status', DimensionType.STRING, 'Status'),
                dimension(
                    'orders_shipping',
                    DimensionType.STRING,
                    'Shipping method',
                ),
            ],
            metrics: [metric('orders_total')],
            distinctCounts: { orders_shipping: 6 },
        });
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.TREEMAP,
            ChartKind.TABLE,
            ChartKind.VERTICAL_BAR,
            ChartKind.SANKEY,
        ]);
        expect(ranked[2].pivotFieldIds).toEqual(['orders_shipping']);
    });

    it('returns nothing when no fields are selected', () => {
        expect(kinds({ dimensions: [], metrics: [] })).toEqual([]);
    });

    it('ranks a single metric as big value, then gauge, then table', () => {
        expect(
            kinds({
                dimensions: [],
                metrics: [metric('orders_total')],
            }),
        ).toEqual([ChartKind.BIG_NUMBER, ChartKind.GAUGE, ChartKind.TABLE]);
        expect(
            first({ dimensions: [], metrics: [metric('orders_total')] }).kind,
        ).not.toBe(ChartKind.GAUGE);
    });

    it('ranks two or more metrics as table, big value, then scatter', () => {
        const ranked = kinds({
            dimensions: [],
            metrics: [metric('orders_total'), metric('orders_count')],
        });
        expect(ranked).toEqual([
            ChartKind.TABLE,
            ChartKind.BIG_NUMBER,
            ChartKind.SCATTER,
        ]);
        expect(ranked).not.toContain(ChartKind.GAUGE);
        expect(ranked[0]).not.toBe(ChartKind.FUNNEL);
    });

    it('ranks a time dimension and metrics as line, area, bar, table', () => {
        const ranked = recommendChartTypes({
            dimensions: [dimension('orders_date', DimensionType.DATE, 'Date')],
            metrics: [metric('orders_total'), metric('orders_count')],
        });
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.LINE,
            ChartKind.AREA,
            ChartKind.VERTICAL_BAR,
            ChartKind.TABLE,
        ]);
        expect(ranked[0]).toMatchObject({
            pivotFieldIds: [],
            stacked: false,
        });
        expect(ranked[1]).toMatchObject({ stacked: false });
    });

    it('treats a timestamp like a date', () => {
        expect(
            kinds({
                dimensions: [
                    dimension(
                        'orders_at',
                        DimensionType.TIMESTAMP,
                        'Ordered at',
                    ),
                ],
                metrics: [metric('orders_total')],
            }),
        ).toEqual([
            ChartKind.LINE,
            ChartKind.AREA,
            ChartKind.VERTICAL_BAR,
            ChartKind.TABLE,
        ]);
    });

    it('pivots a time series with one category on that category', () => {
        const ranked = recommendChartTypes({
            dimensions: [
                dimension('orders_date', DimensionType.DATE, 'Date'),
                dimension('orders_status', DimensionType.STRING, 'Status'),
            ],
            metrics: [metric('orders_total'), metric('orders_count')],
        });
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.LINE,
            ChartKind.AREA,
            ChartKind.VERTICAL_BAR,
            ChartKind.TABLE,
        ]);
        expect(ranked[0]).toMatchObject({
            pivotFieldIds: ['orders_status'],
            stacked: false,
        });
        expect(ranked[1]).toMatchObject({
            pivotFieldIds: ['orders_status'],
            stacked: true,
        });
        expect(ranked[2]).toMatchObject({
            pivotFieldIds: ['orders_status'],
            stacked: true,
        });
        expect(ranked[3]).toMatchObject({ pivotFieldIds: [] });
    });

    it('pivots a time series with two categories on the first category', () => {
        const ranked = recommendChartTypes({
            dimensions: [
                dimension('orders_status', DimensionType.STRING, 'Status'),
                dimension('orders_date', DimensionType.TIMESTAMP, 'Ordered at'),
                dimension('orders_channel', DimensionType.STRING, 'Channel'),
            ],
            metrics: [metric('orders_total')],
        });
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.LINE,
            ChartKind.AREA,
            ChartKind.TABLE,
        ]);
        expect(ranked[0]).toMatchObject({
            pivotFieldIds: ['orders_status'],
            stacked: false,
        });
        expect(ranked[1]).toMatchObject({ stacked: true });
    });

    it('uses a horizontal bar when one category has many values', () => {
        const ranked = recommendChartTypes({
            dimensions: [
                dimension(
                    'products_name',
                    DimensionType.STRING,
                    'Product name',
                ),
            ],
            metrics: [metric('products_item_profit')],
            rowCount: 40,
        });
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.HORIZONTAL_BAR,
            ChartKind.VERTICAL_BAR,
            ChartKind.TREEMAP,
            ChartKind.TABLE,
        ]);
        expect(ranked.map((item) => item.kind)).not.toContain(ChartKind.PIE);
        expect(ranked[0]).toMatchObject({ stacked: false, pivotFieldIds: [] });
    });

    it('prefers a distinct count over the row-count upper bound', () => {
        expect(
            kinds({
                dimensions: [
                    dimension(
                        'products_name',
                        DimensionType.STRING,
                        'Product name',
                    ),
                ],
                metrics: [metric('products_item_profit')],
                rowCount: 40,
                distinctCounts: { products_name: 4 },
            }),
        ).toEqual([
            ChartKind.VERTICAL_BAR,
            ChartKind.PIE,
            ChartKind.TREEMAP,
            ChartKind.TABLE,
        ]);
    });

    it('uses a vertical bar, and a pie only for few categories', () => {
        expect(
            kinds({
                dimensions: [
                    dimension('orders_status', DimensionType.STRING, 'Status'),
                ],
                metrics: [metric('orders_total')],
                distinctCounts: { orders_status: FEW_CATEGORIES_THRESHOLD },
            }),
        ).toEqual([
            ChartKind.VERTICAL_BAR,
            ChartKind.PIE,
            ChartKind.TREEMAP,
            ChartKind.TABLE,
        ]);

        expect(
            kinds({
                dimensions: [
                    dimension(
                        'orders_status',
                        DimensionType.BOOLEAN,
                        'Is valid',
                    ),
                ],
                metrics: [metric('orders_total')],
                distinctCounts: { orders_status: FEW_CATEGORIES_THRESHOLD + 1 },
            }),
        ).toEqual([ChartKind.VERTICAL_BAR, ChartKind.TREEMAP, ChartKind.TABLE]);
    });

    it('does not add a pie or a horizontal bar when cardinality is unknown', () => {
        expect(
            kinds({
                dimensions: [
                    dimension('orders_status', DimensionType.STRING, 'Status'),
                ],
                metrics: [metric('orders_total')],
            }),
        ).toEqual([ChartKind.VERTICAL_BAR, ChartKind.TREEMAP, ChartKind.TABLE]);
    });

    it('treats a custom dimension as a category', () => {
        expect(
            kinds({
                dimensions: [
                    dimension('custom_region', 'custom', 'Region group'),
                ],
                metrics: [metric('orders_total')],
                rowCount: MANY_CATEGORIES_THRESHOLD + 1,
            }),
        ).toEqual([
            ChartKind.HORIZONTAL_BAR,
            ChartKind.VERTICAL_BAR,
            ChartKind.TREEMAP,
            ChartKind.TABLE,
        ]);
    });

    it('ranks one category and several metrics as a grouped bar, then table', () => {
        const ranked = recommendChartTypes({
            dimensions: [
                dimension('orders_status', DimensionType.STRING, 'Status'),
            ],
            metrics: [metric('orders_total'), metric('orders_count')],
        });
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.VERTICAL_BAR,
            ChartKind.TABLE,
        ]);
        expect(ranked[0]).toMatchObject({ stacked: false, pivotFieldIds: [] });
    });

    it('pivots two categories and one metric on the second category', () => {
        const ranked = recommendChartTypes({
            dimensions: [
                dimension('orders_status', DimensionType.STRING, 'Status'),
                dimension('orders_channel', DimensionType.STRING, 'Channel'),
            ],
            metrics: [metric('orders_total')],
        });
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.VERTICAL_BAR,
            ChartKind.TREEMAP,
            ChartKind.SANKEY,
            ChartKind.TABLE,
        ]);
        expect(ranked[0]).toMatchObject({
            pivotFieldIds: ['orders_channel'],
            stacked: false,
        });
    });

    it('ranks three or more categories and a metric as treemap, table, sankey', () => {
        expect(
            kinds({
                dimensions: [
                    dimension('orders_status', DimensionType.STRING),
                    dimension('orders_channel', DimensionType.STRING),
                    dimension('orders_region', DimensionType.BOOLEAN),
                ],
                metrics: [metric('orders_total')],
            }),
        ).toEqual([ChartKind.TREEMAP, ChartKind.TABLE, ChartKind.SANKEY]);
    });

    it('ranks one numeric dimension and one metric as scatter, table, bar', () => {
        expect(
            kinds({
                dimensions: [
                    dimension('orders_age', DimensionType.NUMBER, 'Age'),
                ],
                metrics: [metric('orders_total')],
            }),
        ).toEqual([ChartKind.SCATTER, ChartKind.TABLE, ChartKind.VERTICAL_BAR]);
    });

    it('ranks two numeric dimensions and no metrics as scatter, table, bar', () => {
        expect(
            kinds({
                dimensions: [
                    dimension('orders_age', DimensionType.NUMBER, 'Age'),
                    dimension('orders_tenure', DimensionType.NUMBER, 'Tenure'),
                ],
                metrics: [],
            }),
        ).toEqual([ChartKind.SCATTER, ChartKind.TABLE, ChartKind.VERTICAL_BAR]);
    });

    it('ranks a country code field as an area map of the world, then a bar, then a table', () => {
        const recommendation = first({
            dimensions: [
                dimension(
                    'orders_country',
                    DimensionType.STRING,
                    'Country',
                    'country',
                ),
            ],
            metrics: [metric('orders_total')],
            columnValues: { orders_country: ['USA', 'GBR', 'FRA'] },
            distinctCounts: { orders_country: 3 },
        });
        expect(recommendation).toMatchObject({
            kind: ChartKind.MAP,
            areaMap: {
                locationFieldId: 'orders_country',
                valueFieldId: 'orders_total',
                mapType: MapChartLocation.WORLD,
                geoJsonPropertyKey: 'ISO3166-1-Alpha-3',
            },
        });
        expect(
            kinds({
                dimensions: [
                    dimension(
                        'orders_country',
                        DimensionType.STRING,
                        'Country',
                        'country',
                    ),
                ],
                metrics: [metric('orders_total')],
                columnValues: { orders_country: ['USA', 'GBR', 'FRA'] },
                distinctCounts: { orders_country: 3 },
            }),
        ).toEqual([ChartKind.MAP, ChartKind.VERTICAL_BAR, ChartKind.TABLE]);
    });

    it('ranks two-letter country codes as a world area map joined on alpha-2', () => {
        const input: ChartRecommendationInput = {
            dimensions: [
                dimension(
                    'orders_country',
                    DimensionType.STRING,
                    'Country',
                    'country',
                ),
            ],
            metrics: [metric('orders_total')],
            // DE is also Delaware. The others are only countries, so this is a world map.
            columnValues: { orders_country: ['PT', 'fr', 'DE', 'jp', 'br'] },
        };
        expect(first(input)).toMatchObject({
            kind: ChartKind.MAP,
            areaMap: {
                locationFieldId: 'orders_country',
                valueFieldId: 'orders_total',
                mapType: MapChartLocation.WORLD,
                geoJsonPropertyKey: 'ISO3166-1-Alpha-2',
            },
        });
        expect(kinds(input)).toEqual([
            ChartKind.MAP,
            ChartKind.VERTICAL_BAR,
            ChartKind.TABLE,
        ]);
    });

    it('picks a US area map from state abbreviations, including a field named country', () => {
        expect(
            first({
                dimensions: [
                    dimension(
                        'orders_us_state',
                        DimensionType.STRING,
                        'US state',
                        'us_state',
                    ),
                ],
                metrics: [metric('orders_total')],
                // NY, TX and FL are state codes that are not country codes.
                columnValues: { orders_us_state: ['NY', 'TX', 'fl'] },
            }).areaMap,
        ).toMatchObject({
            mapType: MapChartLocation.USA,
            geoJsonPropertyKey: 'code',
        });
        expect(
            first({
                dimensions: [
                    dimension(
                        'orders_country',
                        DimensionType.STRING,
                        'Country',
                        'country',
                    ),
                ],
                metrics: [metric('orders_total')],
                // CA is also Canada. NY is only a state, so this is the US map.
                columnValues: { orders_country: ['CA', 'NY'] },
            }).areaMap,
        ).toMatchObject({
            mapType: MapChartLocation.USA,
            geoJsonPropertyKey: 'code',
        });
    });

    it('picks the US map for every state code, including ones that are also countries', () => {
        expect(US_STATE_CODES.size).toBe(52);
        expect(
            first({
                dimensions: [
                    dimension(
                        'orders_us_state',
                        DimensionType.STRING,
                        'US state',
                        'us_state',
                    ),
                ],
                metrics: [metric('orders_total')],
                columnValues: { orders_us_state: [...US_STATE_CODES] },
            }).areaMap,
        ).toMatchObject({
            mapType: MapChartLocation.USA,
            geoJsonPropertyKey: 'code',
        });
    });

    it('picks the US map when one code is only a state', () => {
        expect(
            first({
                dimensions: [
                    dimension(
                        'orders_us_state',
                        DimensionType.STRING,
                        'US state',
                        'us_state',
                    ),
                ],
                metrics: [metric('orders_total')],
                columnValues: { orders_us_state: ['CA', 'GA', 'NY'] },
            }).areaMap,
        ).toMatchObject({
            mapType: MapChartLocation.USA,
            geoJsonPropertyKey: 'code',
        });
    });

    it('picks a world alpha-2 map when one code is only a country', () => {
        expect(
            first({
                dimensions: [
                    dimension(
                        'orders_country',
                        DimensionType.STRING,
                        'Country',
                        'country',
                    ),
                ],
                metrics: [metric('orders_total')],
                columnValues: { orders_country: ['CA', 'DE', 'PT', 'FR'] },
            }).areaMap,
        ).toMatchObject({
            mapType: MapChartLocation.WORLD,
            geoJsonPropertyKey: 'ISO3166-1-Alpha-2',
        });
    });

    it('picks the side with more codes that fit only one map', () => {
        expect(
            first({
                dimensions: [
                    dimension(
                        'orders_us_state',
                        DimensionType.STRING,
                        'US state',
                        'us_state',
                    ),
                ],
                metrics: [metric('orders_total')],
                columnValues: { orders_us_state: ['NY', 'TX', 'PT'] },
            }).areaMap,
        ).toMatchObject({
            mapType: MapChartLocation.USA,
            geoJsonPropertyKey: 'code',
        });
        const tied = recommendChartTypes({
            dimensions: [
                dimension(
                    'orders_country',
                    DimensionType.STRING,
                    'Country',
                    'country',
                ),
            ],
            metrics: [metric('orders_total')],
            columnValues: { orders_country: ['NY', 'PT'] },
        });
        expect(tied.map((item) => item.kind)).toEqual([
            ChartKind.VERTICAL_BAR,
            ChartKind.MAP,
            ChartKind.TABLE,
        ]);
        expect(tied[0]?.areaMap).toBeNull();
    });

    it('suggests a map but does not auto-pick codes that are mostly both countries and states', () => {
        const ranked = recommendChartTypes({
            dimensions: [
                dimension(
                    'orders_country',
                    DimensionType.STRING,
                    'Country',
                    'country',
                ),
            ],
            metrics: [metric('orders_total')],
            columnValues: { orders_country: ['CA', 'DE', 'IN', 'GA', 'PA'] },
        });
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.VERTICAL_BAR,
            ChartKind.MAP,
            ChartKind.TABLE,
        ]);
        expect(ranked[0]?.areaMap).toBeNull();
        expect(ranked[1]?.areaMap).toBeNull();
    });

    it('does not recommend a map for full country names', () => {
        const ranked = kinds({
            dimensions: [
                dimension(
                    'orders_country',
                    DimensionType.STRING,
                    'Country',
                    'country_name',
                ),
            ],
            metrics: [metric('orders_total')],
            columnValues: {
                orders_country: ['United Kingdom', 'France', 'Germany'],
            },
        });
        expect(ranked).not.toContain(ChartKind.MAP);
        expect(ranked[0]).toBe(ChartKind.VERTICAL_BAR);
    });

    it('does not recommend a map when the result rows are not loaded', () => {
        expect(
            kinds({
                dimensions: [
                    dimension(
                        'orders_country',
                        DimensionType.STRING,
                        'Country',
                        'country',
                    ),
                ],
                metrics: [metric('orders_total')],
            }),
        ).not.toContain(ChartKind.MAP);
    });

    it('does not treat status, statement ids, regions or provinces as area maps', () => {
        const codes = ['USA', 'GBR', 'FRA'];
        for (const name of ['status', 'statement_id', 'region', 'province']) {
            expect(
                kinds({
                    dimensions: [
                        dimension(
                            'orders_field',
                            DimensionType.STRING,
                            name,
                            name,
                        ),
                    ],
                    metrics: [metric('orders_total')],
                    columnValues: { orders_field: codes },
                }),
            ).not.toContain(ChartKind.MAP);
        }
    });

    it('keeps the date rules when a country code is combined with a date', () => {
        const ranked = kinds({
            dimensions: [
                dimension(
                    'orders_ordered_on',
                    DimensionType.DATE,
                    'Order date',
                    'ordered_on',
                ),
                dimension(
                    'orders_country',
                    DimensionType.STRING,
                    'Country',
                    'country',
                ),
            ],
            metrics: [metric('orders_total')],
            columnValues: { orders_country: ['USA', 'GBR'] },
        });
        expect(ranked[0]).toBe(ChartKind.LINE);
        expect(ranked).not.toContain(ChartKind.MAP);
    });

    it('uses a horizontal bar after the map when there are more than 10 region codes', () => {
        const codes = [
            'USA',
            'GBR',
            'FRA',
            'DEU',
            'ITA',
            'ESP',
            'CAN',
            'AUS',
            'JPN',
            'BRA',
            'IND',
        ];
        expect(
            kinds({
                dimensions: [
                    dimension(
                        'orders_country',
                        DimensionType.STRING,
                        'Country',
                        'country',
                    ),
                ],
                metrics: [metric('orders_total')],
                columnValues: { orders_country: codes },
                distinctCounts: { orders_country: codes.length },
            }),
        ).toEqual([ChartKind.MAP, ChartKind.HORIZONTAL_BAR, ChartKind.TABLE]);
    });

    it('ranks latitude and longitude as a map, then a table', () => {
        const ranked = recommendChartTypes({
            dimensions: [
                dimension('users_lat', DimensionType.NUMBER, 'Latitude'),
                dimension('users_lng', DimensionType.NUMBER, 'lon'),
            ],
            metrics: [metric('orders_total')],
        });
        expect(ranked.map((item) => item.kind)).toEqual([
            ChartKind.MAP,
            ChartKind.TABLE,
        ]);
        expect(ranked[0].scatterMap).toEqual({
            latitudeFieldId: 'users_lat',
            longitudeFieldId: 'users_lng',
            sizeFieldId: 'orders_total',
        });
        expect(ranked[0].scatterMap?.valueFieldId).toBeUndefined();
    });

    it('sizes a scatter map by the only metric and leaves colour unset', () => {
        const [map] = recommendChartTypes({
            dimensions: [
                dimension('cities_lat', DimensionType.NUMBER, 'Lat'),
                dimension('cities_lon', DimensionType.NUMBER, 'Lon'),
            ],
            metrics: [metric('cities_total_population')],
        });
        expect(map.scatterMap).toEqual({
            latitudeFieldId: 'cities_lat',
            longitudeFieldId: 'cities_lon',
            sizeFieldId: 'cities_total_population',
        });
        expect(map.scatterMap?.valueFieldId).toBeUndefined();
    });

    it('sizes a scatter map by the metric and colours it by the other dimension', () => {
        const [map] = recommendChartTypes({
            dimensions: [
                dimension('cities_lat', DimensionType.NUMBER, 'Lat'),
                dimension('cities_lon', DimensionType.NUMBER, 'Lon'),
                dimension(
                    'cities_country',
                    DimensionType.STRING,
                    'Country code',
                ),
            ],
            metrics: [metric('cities_total_population')],
        });
        expect(map.scatterMap).toEqual({
            latitudeFieldId: 'cities_lat',
            longitudeFieldId: 'cities_lon',
            sizeFieldId: 'cities_total_population',
            valueFieldId: 'cities_country',
        });
    });

    it('sizes a scatter map by the first metric and colours it by the second', () => {
        const [map] = recommendChartTypes({
            dimensions: [
                dimension('cities_lat', DimensionType.NUMBER, 'Latitude'),
                dimension('cities_lon', DimensionType.NUMBER, 'Longitude'),
            ],
            metrics: [
                metric('cities_total_population'),
                metric('cities_average_population'),
            ],
        });
        expect(map.scatterMap).toEqual({
            latitudeFieldId: 'cities_lat',
            longitudeFieldId: 'cities_lon',
            sizeFieldId: 'cities_total_population',
            valueFieldId: 'cities_average_population',
        });
    });

    it('does not guess scatter size or colour for any other lat long selection', () => {
        const withBoth = recommendChartTypes({
            dimensions: [
                dimension('cities_lat', DimensionType.NUMBER, 'Lat'),
                dimension('cities_lon', DimensionType.NUMBER, 'Lon'),
                dimension(
                    'cities_country',
                    DimensionType.STRING,
                    'Country code',
                ),
            ],
            metrics: [
                metric('cities_total_population'),
                metric('cities_average_population'),
            ],
        });
        expect(withBoth[0].scatterMap).toBeNull();
        const coordinatesOnly = recommendChartTypes({
            dimensions: [
                dimension('cities_lat', DimensionType.NUMBER, 'Lat'),
                dimension('cities_lon', DimensionType.NUMBER, 'Lon'),
            ],
            metrics: [],
        });
        expect(coordinatesOnly[0].scatterMap).toBeNull();
    });

    it('accepts lat and long as the short labels', () => {
        expect(
            kinds({
                dimensions: [
                    dimension('a', DimensionType.NUMBER, 'lat'),
                    dimension('b', DimensionType.NUMBER, 'long'),
                ],
                metrics: [],
            }),
        ).toEqual([ChartKind.MAP, ChartKind.TABLE]);
    });

    it('ranks dimensions without metrics as a table', () => {
        expect(
            kinds({
                dimensions: [
                    dimension('orders_status', DimensionType.STRING, 'Status'),
                    dimension('orders_date', DimensionType.DATE, 'Date'),
                ],
                metrics: [],
            }),
        ).toEqual([ChartKind.TABLE]);
    });

    it('never puts funnel or gauge first, and never suggests funnel', () => {
        const fixtures: ChartRecommendationInput[] = [
            { dimensions: [], metrics: [metric('m')] },
            {
                dimensions: [],
                metrics: [metric('m1'), metric('m2')],
            },
            {
                dimensions: [dimension('d', DimensionType.DATE)],
                metrics: [metric('m')],
            },
            {
                dimensions: [dimension('c', DimensionType.STRING)],
                metrics: [metric('m')],
                rowCount: 40,
            },
            {
                dimensions: [
                    dimension('lat', DimensionType.NUMBER, 'latitude'),
                    dimension('lng', DimensionType.NUMBER, 'longitude'),
                ],
                metrics: [],
            },
        ];
        for (const fixture of fixtures) {
            const ranked = kinds(fixture);
            expect(ranked[0]).not.toBe(ChartKind.FUNNEL);
            expect(ranked[0]).not.toBe(ChartKind.GAUGE);
            expect(ranked).not.toContain(ChartKind.FUNNEL);
            expect(ranked).not.toContain(ChartKind.DATA_APP_VIZ);
        }
    });

    it('falls back to a table for a shape none of the rules name', () => {
        expect(
            kinds({
                dimensions: [
                    dimension('orders_age', DimensionType.NUMBER),
                    dimension('orders_tenure', DimensionType.NUMBER),
                ],
                metrics: [metric('orders_total')],
            }),
        ).toEqual([ChartKind.TABLE]);
    });

    // Same selections as chartTypeRecommender.spec.ts. The browser spec asserts
    // the applied config; this table asserts the ranking those configs come from.
    const date = dimension(
        'orders_order_date',
        DimensionType.DATE,
        'Order date',
    );
    const status = dimension('orders_status', DimensionType.STRING, 'Status');
    const shipping = dimension(
        'orders_shipping_method',
        DimensionType.STRING,
        'Shipping method',
    );
    const promo = dimension(
        'orders_promo_code',
        DimensionType.STRING,
        'Promo code',
    );
    const orders = metric('orders_unique_order_count');
    const amount = metric('orders_total_order_amount');

    it.each<{
        name: string;
        input: ChartRecommendationInput;
        kinds: ChartKind[];
        pivot: string[];
        areaMap?: ChartRecommendation['areaMap'];
        scatterMap?: ChartRecommendation['scatterMap'];
    }>([
        {
            name: 'one metric',
            input: { dimensions: [], metrics: [orders] },
            kinds: [ChartKind.BIG_NUMBER, ChartKind.GAUGE, ChartKind.TABLE],
            pivot: [],
        },
        {
            name: 'two metrics',
            input: { dimensions: [], metrics: [orders, amount] },
            kinds: [ChartKind.TABLE, ChartKind.BIG_NUMBER, ChartKind.SCATTER],
            pivot: [],
        },
        {
            name: 'date and one metric',
            input: { dimensions: [date], metrics: [orders] },
            kinds: [
                ChartKind.LINE,
                ChartKind.AREA,
                ChartKind.VERTICAL_BAR,
                ChartKind.TABLE,
            ],
            pivot: [],
        },
        {
            name: 'date and two metrics',
            input: { dimensions: [date], metrics: [orders, amount] },
            kinds: [
                ChartKind.LINE,
                ChartKind.AREA,
                ChartKind.VERTICAL_BAR,
                ChartKind.TABLE,
            ],
            pivot: [],
        },
        {
            name: 'date, status and one metric',
            input: {
                dimensions: [date, status],
                metrics: [orders],
                distinctCounts: { orders_status: 5 },
            },
            kinds: [
                ChartKind.LINE,
                ChartKind.AREA,
                ChartKind.VERTICAL_BAR,
                ChartKind.TABLE,
            ],
            pivot: ['orders_status'],
        },
        {
            name: 'date, status, shipping and one metric',
            input: {
                dimensions: [date, status, shipping],
                metrics: [orders],
                distinctCounts: { orders_status: 5, orders_shipping_method: 3 },
            },
            kinds: [ChartKind.LINE, ChartKind.AREA, ChartKind.TABLE],
            pivot: ['orders_status'],
        },
        {
            name: 'date and a category with more than five values',
            input: {
                dimensions: [date, promo],
                metrics: [orders],
                distinctCounts: { orders_promo_code: 6 },
            },
            kinds: [
                ChartKind.TABLE,
                ChartKind.LINE,
                ChartKind.AREA,
                ChartKind.VERTICAL_BAR,
            ],
            pivot: [],
        },
        {
            name: 'one category with few values',
            input: {
                dimensions: [status],
                metrics: [orders],
                distinctCounts: { orders_status: 5 },
            },
            kinds: [
                ChartKind.VERTICAL_BAR,
                ChartKind.PIE,
                ChartKind.TREEMAP,
                ChartKind.TABLE,
            ],
            pivot: [],
        },
        {
            name: 'one category with many values',
            input: {
                dimensions: [
                    dimension(
                        'customers_last_name',
                        DimensionType.STRING,
                        'Last name',
                    ),
                ],
                metrics: [metric('customers_unique_customer_count')],
                distinctCounts: { customers_last_name: 20 },
            },
            kinds: [
                ChartKind.HORIZONTAL_BAR,
                ChartKind.VERTICAL_BAR,
                ChartKind.TREEMAP,
                ChartKind.TABLE,
            ],
            pivot: [],
        },
        {
            name: 'one category and two metrics',
            input: { dimensions: [status], metrics: [orders, amount] },
            kinds: [ChartKind.VERTICAL_BAR, ChartKind.TABLE],
            pivot: [],
        },
        {
            name: 'two categories and one metric',
            input: {
                dimensions: [status, shipping],
                metrics: [orders],
                distinctCounts: { orders_shipping_method: 3 },
            },
            kinds: [
                ChartKind.VERTICAL_BAR,
                ChartKind.TREEMAP,
                ChartKind.SANKEY,
                ChartKind.TABLE,
            ],
            pivot: ['orders_shipping_method'],
        },
        {
            name: 'two categories when the second has more than five values',
            input: {
                dimensions: [status, promo],
                metrics: [orders],
                distinctCounts: { orders_promo_code: 6 },
            },
            kinds: [
                ChartKind.TREEMAP,
                ChartKind.TABLE,
                ChartKind.VERTICAL_BAR,
                ChartKind.SANKEY,
            ],
            pivot: [],
        },
        {
            name: 'three categories and one metric',
            input: {
                dimensions: [
                    status,
                    shipping,
                    dimension(
                        'orders_order_source',
                        DimensionType.STRING,
                        'Order source',
                    ),
                ],
                metrics: [orders],
            },
            kinds: [ChartKind.TREEMAP, ChartKind.TABLE, ChartKind.SANKEY],
            pivot: [],
        },
        {
            name: 'one numeric dimension and one metric',
            input: {
                dimensions: [
                    dimension(
                        'orders_estimated_delivery_days',
                        DimensionType.NUMBER,
                        'Estimated delivery days',
                    ),
                ],
                metrics: [orders],
            },
            kinds: [ChartKind.SCATTER, ChartKind.TABLE, ChartKind.VERTICAL_BAR],
            pivot: [],
        },
        {
            name: 'dimensions and no metric',
            input: { dimensions: [status, shipping], metrics: [] },
            kinds: [ChartKind.TABLE],
            pivot: [],
        },
        {
            name: 'country codes',
            input: {
                dimensions: [
                    dimension(
                        'world_country_metrics_country_code',
                        DimensionType.STRING,
                        'Country code',
                        'country_code',
                    ),
                ],
                metrics: [
                    metric('world_country_metrics_total_country_revenue'),
                ],
                columnValues: {
                    world_country_metrics_country_code: [
                        'AFG',
                        'AGO',
                        'USA',
                        'GBR',
                        'FRA',
                        'DEU',
                        'JPN',
                        'BRA',
                        'CAN',
                        'AUS',
                        'IND',
                    ],
                },
                distinctCounts: { world_country_metrics_country_code: 11 },
            },
            kinds: [ChartKind.MAP, ChartKind.HORIZONTAL_BAR, ChartKind.TABLE],
            pivot: [],
            areaMap: {
                locationFieldId: 'world_country_metrics_country_code',
                valueFieldId: 'world_country_metrics_total_country_revenue',
                mapType: MapChartLocation.WORLD,
                geoJsonPropertyKey: 'ISO3166-1-Alpha-3',
            },
        },
        {
            name: 'country names',
            input: {
                dimensions: [
                    dimension(
                        'world_country_metrics_country_name',
                        DimensionType.STRING,
                        'Country name',
                        'country_name',
                    ),
                ],
                metrics: [
                    metric('world_country_metrics_total_country_revenue'),
                ],
                columnValues: {
                    world_country_metrics_country_name: [
                        'France',
                        'Germany',
                        'Spain',
                    ],
                },
                distinctCounts: { world_country_metrics_country_name: 20 },
            },
            kinds: [
                ChartKind.HORIZONTAL_BAR,
                ChartKind.VERTICAL_BAR,
                ChartKind.TREEMAP,
                ChartKind.TABLE,
            ],
            pivot: [],
        },
        {
            name: 'lat, lon, one category and one metric',
            input: {
                dimensions: [
                    dimension('world_cities_lat', DimensionType.NUMBER, 'Lat'),
                    dimension('world_cities_lon', DimensionType.NUMBER, 'Lon'),
                    dimension(
                        'world_cities_country_code',
                        DimensionType.STRING,
                        'Country code',
                    ),
                ],
                metrics: [metric('world_cities_total_population')],
            },
            kinds: [ChartKind.MAP, ChartKind.TABLE],
            pivot: [],
            scatterMap: {
                latitudeFieldId: 'world_cities_lat',
                longitudeFieldId: 'world_cities_lon',
                sizeFieldId: 'world_cities_total_population',
                valueFieldId: 'world_cities_country_code',
            },
        },
        {
            name: 'lat, lon and one metric',
            input: {
                dimensions: [
                    dimension('world_cities_lat', DimensionType.NUMBER, 'Lat'),
                    dimension('world_cities_lon', DimensionType.NUMBER, 'Lon'),
                ],
                metrics: [metric('world_cities_total_population')],
            },
            kinds: [ChartKind.MAP, ChartKind.TABLE],
            pivot: [],
            scatterMap: {
                latitudeFieldId: 'world_cities_lat',
                longitudeFieldId: 'world_cities_lon',
                sizeFieldId: 'world_cities_total_population',
            },
        },
        {
            name: 'lat, lon and two metrics',
            input: {
                dimensions: [
                    dimension('world_cities_lat', DimensionType.NUMBER, 'Lat'),
                    dimension('world_cities_lon', DimensionType.NUMBER, 'Lon'),
                ],
                metrics: [
                    metric('world_cities_total_population'),
                    metric('world_cities_average_population'),
                ],
            },
            kinds: [ChartKind.MAP, ChartKind.TABLE],
            pivot: [],
            scatterMap: {
                latitudeFieldId: 'world_cities_lat',
                longitudeFieldId: 'world_cities_lon',
                sizeFieldId: 'world_cities_total_population',
                valueFieldId: 'world_cities_average_population',
            },
        },
        {
            name: 'lat, lon, two categories and one metric',
            input: {
                dimensions: [
                    dimension('world_cities_lat', DimensionType.NUMBER, 'Lat'),
                    dimension('world_cities_lon', DimensionType.NUMBER, 'Lon'),
                    dimension(
                        'world_cities_country_code',
                        DimensionType.STRING,
                        'Country code',
                    ),
                    dimension(
                        'world_cities_name',
                        DimensionType.STRING,
                        'Name',
                    ),
                ],
                metrics: [metric('world_cities_total_population')],
            },
            kinds: [ChartKind.MAP, ChartKind.TABLE],
            pivot: [],
            scatterMap: null,
        },
    ])('$name', ({ input, kinds: expected, pivot, areaMap, scatterMap }) => {
        const ranked = recommendChartTypes(input);
        expect(ranked.map((item) => item.kind)).toEqual(expected);
        expect(ranked[0]?.pivotFieldIds).toEqual(pivot);
        expect(ranked.map((item) => item.kind)).not.toContain(ChartKind.FUNNEL);
        expect(ranked[0]?.areaMap ?? null).toEqual(areaMap ?? null);
        if (scatterMap !== undefined) {
            expect(ranked[0]?.scatterMap ?? null).toEqual(scatterMap);
        }
        if (expected.includes(ChartKind.PIE) === false) {
            expect(ranked.map((item) => item.kind)).not.toContain(
                ChartKind.PIE,
            );
        }
        if (input.dimensions.some((item) => item.type === DimensionType.DATE)) {
            expect(ranked.map((item) => item.kind)).not.toContain(
                ChartKind.MAP,
            );
        }
    });
});
