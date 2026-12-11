import {
    CartesianSeriesType,
    ChartKind,
    ChartType,
    MapChartLocation,
    MapChartType,
    CustomDimensionType,
    DimensionType,
    FieldType,
    MetricType,
    recommendChartTypes,
    type Dimension,
    type ItemsMap,
    type Metric,
    type MetricQuery,
    type ResultRow,
    type SavedChart,
} from '@lightdash/common';
import { render } from '@testing-library/react';
import { type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultState } from '../../providers/Explorer/defaultState';
import {
    buildInitialVisualizationState,
    createVisualizationStore,
} from '../visualization/store';
import { selectMapEditor } from '../visualization/store/selectors';
import ApplyRecommendedChartType from './ApplyRecommendedChartType';
import {
    applyChartRecommendation,
    buildChartRecommendationInput,
} from './chartTypeRecommendation';
import { createExplorerStore, explorerActions } from './store';
import { buildInitialExplorerState } from './store/buildInitialState';

const dimension = (
    name: string,
    label: string,
    type: DimensionType,
    table: string,
): Dimension => ({
    fieldType: FieldType.DIMENSION,
    type,
    name,
    label,
    table,
    tableLabel: table,
    sql: `\${TABLE}.${name}`,
    hidden: false,
});

const metric = (name: string, label: string, table: string): Metric => ({
    fieldType: FieldType.METRIC,
    type: MetricType.SUM,
    name,
    label,
    table,
    tableLabel: table,
    sql: `\${TABLE}.${name}`,
    hidden: false,
});

const cell = (raw: unknown) => ({
    value: { raw, formatted: String(raw) },
});

const productName = dimension(
    'product_name',
    'Product name',
    DimensionType.STRING,
    'products',
);
const itemProfit = metric('item_profit', 'Item Profit', 'products');
const orderedOn = dimension(
    'ordered_on',
    'Ordered on',
    DimensionType.DATE,
    'orders',
);
const revenue = metric('revenue', 'Revenue', 'orders');

const productQuery: MetricQuery = {
    exploreName: 'products',
    dimensions: ['products_product_name'],
    metrics: ['products_item_profit'],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
    additionalMetrics: [],
};

const productRows: ResultRow[] = Array.from({ length: 40 }, (_, index) => ({
    products_product_name: cell(`Product ${index}`),
    products_item_profit: cell(index),
}));

const productItems: ItemsMap = {
    products_product_name: productName,
    products_item_profit: itemProfit,
};

const ordersQuery: MetricQuery = {
    exploreName: 'orders',
    dimensions: ['orders_ordered_on'],
    metrics: ['orders_revenue'],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
    additionalMetrics: [],
};

const ordersRows: ResultRow[] = [
    { orders_ordered_on: cell('2024-01-01'), orders_revenue: cell(10) },
    { orders_ordered_on: cell('2024-01-02'), orders_revenue: cell(12) },
];

const ordersItems: ItemsMap = {
    orders_ordered_on: orderedOn,
    orders_revenue: revenue,
};

const viz = vi.hoisted(() => ({
    current: {
        resultsData: {
            rows: [] as ResultRow[],
            metricQuery: undefined as MetricQuery | undefined,
            hasFetchedAllRows: false,
            fields: {} as ItemsMap,
        },
        itemsMap: {} as ItemsMap,
        columnOrder: [] as string[],
        isLoading: false,
    },
    setCartesianType: vi.fn(),
    setStacking: vi.fn(),
}));

vi.mock(
    '../../components/LightdashVisualization/useVisualizationContext',
    () => ({
        useVisualizationInputs: () => ({
            resultsData: viz.current.resultsData,
            itemsMap: viz.current.itemsMap,
            isLoading: viz.current.isLoading,
        }),
        useVisualizationServices: () => ({
            setCartesianType: viz.setCartesianType,
            setStacking: viz.setStacking,
            getInputs: () => ({
                resultsData: viz.current.resultsData,
                itemsMap: viz.current.itemsMap,
                columnOrder: viz.current.columnOrder,
                unsavedMetricQuery: viz.current.resultsData.metricQuery,
            }),
        }),
    }),
);

const renderApplier = (store: ReturnType<typeof createExplorerStore>) => {
    const wrapper = ({ children }: { children: ReactNode }) => (
        <Provider store={store}>{children}</Provider>
    );
    return render(<ApplyRecommendedChartType />, { wrapper });
};

describe('buildChartRecommendationInput', () => {
    it('counts table calculations as metrics and custom dimensions as categories', () => {
        const input = buildChartRecommendationInput({
            metricQuery: {
                ...productQuery,
                dimensions: ['custom_region'],
                metrics: [],
                tableCalculations: [
                    {
                        name: 'profit_margin',
                        displayName: 'Profit margin',
                        sql: '1',
                    },
                ],
                customDimensions: [
                    {
                        id: 'custom_region',
                        name: 'Region group',
                        table: 'products',
                        type: CustomDimensionType.SQL,
                        sql: 'region',
                        dimensionType: DimensionType.NUMBER,
                    },
                ],
            },
            itemsMap: {
                custom_region: {
                    id: 'custom_region',
                    name: 'Region group',
                    table: 'products',
                    type: CustomDimensionType.SQL,
                    sql: 'region',
                    dimensionType: DimensionType.NUMBER,
                },
            } as ItemsMap,
            rows: Array.from({ length: 12 }, (_, index) => ({
                custom_region: cell(`Region ${index}`),
            })),
        });
        expect(input?.dimensions).toEqual([
            {
                fieldId: 'custom_region',
                type: 'custom',
                name: 'Region group',
                label: 'Region group',
            },
        ]);
        expect(input?.metrics).toEqual([{ fieldId: 'profit_margin' }]);
        expect(recommendChartTypes(input!).map((item) => item.kind)).toEqual([
            ChartKind.HORIZONTAL_BAR,
            ChartKind.VERTICAL_BAR,
            ChartKind.TREEMAP,
            ChartKind.TABLE,
        ]);
    });
});

describe('applyChartRecommendation', () => {
    it('sets a line series instead of falling back to bar', () => {
        const store = createExplorerStore();
        const [line] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: ordersQuery,
                itemsMap: ordersItems,
                rows: ordersRows,
            })!,
        );
        const setCartesianType = vi.fn();
        applyChartRecommendation({
            recommendation: line,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType,
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows: ordersRows,
                    metricQuery: ordersQuery,
                    hasFetchedAllRows: true,
                },
                itemsMap: ordersItems,
                columnOrder: ['orders_ordered_on', 'orders_revenue'],
                unsavedMetricQuery: ordersQuery,
            }),
        });

        const chartConfig =
            store.getState().explorer.unsavedChartVersion.chartConfig;
        expect(chartConfig.type).toBe(ChartType.CARTESIAN);
        if (chartConfig.type !== ChartType.CARTESIAN) return;
        expect(chartConfig.config?.layout.flipAxes).toBe(false);
        expect(chartConfig.config?.eChartsConfig.series?.[0]?.type).toBe(
            CartesianSeriesType.LINE,
        );
        expect(chartConfig.config?.eChartsConfig.series?.[0]?.areaStyle).toBe(
            undefined,
        );
        expect(setCartesianType).toHaveBeenCalledWith({
            type: CartesianSeriesType.LINE,
            flipAxes: false,
            hasAreaStyle: false,
        });
        expect(store.getState().explorer.chartTypeSource).toBe('recommended');
        expect(store.getState().explorer.recommendedChartKind).toBe(
            ChartKind.LINE,
        );
        expect(store.getState().history.past).toHaveLength(0);
    });

    it('pivots a time series on the category after the chart type is set', () => {
        const store = createExplorerStore();
        const status = dimension(
            'status',
            'Status',
            DimensionType.STRING,
            'orders',
        );
        const query: MetricQuery = {
            ...ordersQuery,
            dimensions: ['orders_ordered_on', 'orders_status'],
        };
        const items: ItemsMap = { ...ordersItems, orders_status: status };
        const [line] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: query,
                itemsMap: items,
                rows: ordersRows.map((row) => ({
                    ...row,
                    orders_status: cell('completed'),
                })),
            })!,
        );
        applyChartRecommendation({
            recommendation: line,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType: vi.fn(),
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows: ordersRows,
                    metricQuery: query,
                    hasFetchedAllRows: true,
                },
                itemsMap: items,
                columnOrder: [
                    'orders_ordered_on',
                    'orders_status',
                    'orders_revenue',
                ],
                unsavedMetricQuery: query,
            }),
        });
        const chartConfig =
            store.getState().explorer.unsavedChartVersion.chartConfig;
        expect(chartConfig.type).toBe(ChartType.CARTESIAN);
        if (chartConfig.type !== ChartType.CARTESIAN) return;
        expect(chartConfig.config?.layout.xField).toBe('orders_ordered_on');
        expect(chartConfig.config?.eChartsConfig.series?.[0]?.type).toBe(
            CartesianSeriesType.LINE,
        );
        expect(chartConfig.config?.eChartsConfig.series?.[0]?.areaStyle).toBe(
            undefined,
        );
        expect(
            store.getState().explorer.unsavedChartVersion.pivotConfig?.columns,
        ).toEqual(['orders_status']);
        expect(store.getState().explorer.queryExecution.pendingFetch).toBe(
            true,
        );
        expect(store.getState().explorer.chartTypeSource).toBe('recommended');
        expect(store.getState().history.past).toHaveLength(0);
    });

    it('writes scatter size and colour only on the automatic apply', () => {
        const latitude = dimension(
            'lat',
            'Lat',
            DimensionType.NUMBER,
            'cities',
        );
        const longitude = dimension(
            'lon',
            'Lon',
            DimensionType.NUMBER,
            'cities',
        );
        const country = dimension(
            'country_code',
            'Country code',
            DimensionType.STRING,
            'cities',
        );
        const population = metric(
            'total_population',
            'Total population',
            'cities',
        );
        const query: MetricQuery = {
            ...ordersQuery,
            exploreName: 'world_cities',
            dimensions: ['cities_lat', 'cities_lon', 'cities_country_code'],
            metrics: ['cities_total_population'],
        };
        const items: ItemsMap = {
            cities_lat: latitude,
            cities_lon: longitude,
            cities_country_code: country,
            cities_total_population: population,
        };
        const [map] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: query,
                itemsMap: items,
                rows: [
                    {
                        cities_lat: cell(1),
                        cities_lon: cell(2),
                        cities_country_code: cell('US'),
                        cities_total_population: cell(10),
                    },
                ],
            })!,
        );
        const apply = (origin: 'recommended' | 'user') => {
            const store = createExplorerStore();
            applyChartRecommendation({
                recommendation: map,
                origin,
                dispatch: store.dispatch,
                getState: store.getState,
                setCartesianType: vi.fn(),
                setStacking: vi.fn(),
                getInputs: () => ({
                    resultsData: {
                        rows: [],
                        metricQuery: query,
                        hasFetchedAllRows: true,
                    },
                    itemsMap: items,
                    columnOrder: query.dimensions,
                    unsavedMetricQuery: query,
                }),
            });
            return store.getState().explorer.unsavedChartVersion.chartConfig;
        };
        expect(apply('recommended')).toMatchObject({
            type: ChartType.MAP,
            config: {
                locationType: MapChartType.SCATTER,
                latitudeFieldId: 'cities_lat',
                longitudeFieldId: 'cities_lon',
                sizeFieldId: 'cities_total_population',
                valueFieldId: 'cities_country_code',
            },
        });
        const chosen = apply('user');
        expect(chosen.type).toBe(ChartType.MAP);
        if (chosen.type === ChartType.MAP) {
            expect(chosen.config?.sizeFieldId).toBeUndefined();
            expect(chosen.config?.valueFieldId).toBeUndefined();
        }
    });

    it('sizes a scatter map by the only metric and leaves colour unset', () => {
        const latitude = dimension(
            'lat',
            'Lat',
            DimensionType.NUMBER,
            'cities',
        );
        const longitude = dimension(
            'lon',
            'Lon',
            DimensionType.NUMBER,
            'cities',
        );
        const population = metric(
            'total_population',
            'Total population',
            'cities',
        );
        const query: MetricQuery = {
            ...ordersQuery,
            exploreName: 'world_cities',
            dimensions: ['cities_lat', 'cities_lon'],
            metrics: ['cities_total_population'],
        };
        const items: ItemsMap = {
            cities_lat: latitude,
            cities_lon: longitude,
            cities_total_population: population,
        };
        const [map] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: query,
                itemsMap: items,
                rows: [
                    {
                        cities_lat: cell(1),
                        cities_lon: cell(2),
                        cities_total_population: cell(10),
                    },
                ],
            })!,
        );
        expect(map.scatterMap).toEqual({
            latitudeFieldId: 'cities_lat',
            longitudeFieldId: 'cities_lon',
            sizeFieldId: 'cities_total_population',
        });
        const store = createExplorerStore();
        applyChartRecommendation({
            recommendation: map,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType: vi.fn(),
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows: [],
                    metricQuery: query,
                    hasFetchedAllRows: true,
                },
                itemsMap: items,
                columnOrder: query.dimensions,
                unsavedMetricQuery: query,
            }),
        });
        const chartConfig =
            store.getState().explorer.unsavedChartVersion.chartConfig;
        expect(chartConfig).toMatchObject({
            type: ChartType.MAP,
            config: {
                locationType: MapChartType.SCATTER,
                latitudeFieldId: 'cities_lat',
                longitudeFieldId: 'cities_lon',
                sizeFieldId: 'cities_total_population',
            },
        });
        if (chartConfig.type === ChartType.MAP) {
            expect(chartConfig.config?.valueFieldId).toBeUndefined();
        }
        expect(store.getState().explorer.chartTypeSource).toBe('recommended');
    });

    it('does not re-fetch when the recommendation does not add a pivot', () => {
        const store = createExplorerStore();
        const [line] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: ordersQuery,
                itemsMap: ordersItems,
                rows: ordersRows,
            })!,
        );
        applyChartRecommendation({
            recommendation: line,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType: vi.fn(),
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows: ordersRows,
                    metricQuery: ordersQuery,
                    hasFetchedAllRows: true,
                },
                itemsMap: ordersItems,
                columnOrder: ['orders_ordered_on', 'orders_revenue'],
                unsavedMetricQuery: ordersQuery,
            }),
        });
        expect(store.getState().explorer.queryExecution.pendingFetch).toBe(
            false,
        );
        expect(store.getState().explorer.chartTypeSource).toBe('recommended');
    });

    it('does not ask for another query when the pivot is already applied', () => {
        const store = createExplorerStore();
        const status = dimension(
            'status',
            'Status',
            DimensionType.STRING,
            'orders',
        );
        const query: MetricQuery = {
            ...ordersQuery,
            dimensions: ['orders_ordered_on', 'orders_status'],
        };
        const items: ItemsMap = { ...ordersItems, orders_status: status };
        const [line] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: query,
                itemsMap: items,
                rows: ordersRows.map((row) => ({
                    ...row,
                    orders_status: cell('completed'),
                })),
            })!,
        );
        store.dispatch(explorerActions.setPivotColumns(['orders_status']));
        store.dispatch(explorerActions.clearPendingFetch());
        applyChartRecommendation({
            recommendation: line,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType: vi.fn(),
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows: ordersRows,
                    metricQuery: query,
                    hasFetchedAllRows: true,
                },
                itemsMap: items,
                columnOrder: [
                    'orders_ordered_on',
                    'orders_status',
                    'orders_revenue',
                ],
                unsavedMetricQuery: query,
            }),
        });
        expect(store.getState().explorer.queryExecution.pendingFetch).toBe(
            false,
        );
    });

    it('does not re-fetch when too many groups make the top pick a table', () => {
        const store = createExplorerStore();
        const status = dimension(
            'status',
            'Status',
            DimensionType.STRING,
            'orders',
        );
        const query: MetricQuery = {
            ...ordersQuery,
            dimensions: ['orders_ordered_on', 'orders_status'],
        };
        const items: ItemsMap = { ...ordersItems, orders_status: status };
        const rows = Array.from({ length: 6 }, (_, index) => ({
            orders_ordered_on: cell(`2024-01-0${index + 1}`),
            orders_status: cell(`status-${index}`),
            orders_revenue: cell(index),
        }));
        const [top] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: query,
                itemsMap: items,
                rows,
            })!,
        );
        expect(top.kind).toBe(ChartKind.TABLE);
        expect(top.pivotFieldIds).toEqual([]);
        applyChartRecommendation({
            recommendation: top,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType: vi.fn(),
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows,
                    metricQuery: query,
                    hasFetchedAllRows: true,
                },
                itemsMap: items,
                columnOrder: [
                    'orders_ordered_on',
                    'orders_status',
                    'orders_revenue',
                ],
                unsavedMetricQuery: query,
            }),
        });
        expect(store.getState().explorer.queryExecution.pendingFetch).toBe(
            false,
        );
        expect(store.getState().explorer.chartTypeSource).toBe('recommended');
        expect(store.getState().explorer.recommendedChartKind).toBe(
            ChartKind.TABLE,
        );
        expect(
            store.getState().explorer.unsavedChartVersion.pivotConfig?.columns,
        ).toBeUndefined();
    });

    it('applies a pivoted area as a filled line on the first category', () => {
        const store = createExplorerStore();
        const status = dimension(
            'status',
            'Status',
            DimensionType.STRING,
            'orders',
        );
        const query: MetricQuery = {
            ...ordersQuery,
            dimensions: ['orders_ordered_on', 'orders_status'],
        };
        const items: ItemsMap = { ...ordersItems, orders_status: status };
        const area = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: query,
                itemsMap: items,
                rows: ordersRows.map((row) => ({
                    ...row,
                    orders_status: cell('completed'),
                })),
            })!,
        ).find((item) => item.kind === ChartKind.AREA);
        expect(area?.pivotFieldIds).toEqual(['orders_status']);
        applyChartRecommendation({
            recommendation: area!,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType: vi.fn(),
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows: ordersRows,
                    metricQuery: query,
                    hasFetchedAllRows: true,
                },
                itemsMap: items,
                columnOrder: [
                    'orders_ordered_on',
                    'orders_status',
                    'orders_revenue',
                ],
                unsavedMetricQuery: query,
            }),
        });

        const chartConfig =
            store.getState().explorer.unsavedChartVersion.chartConfig;
        expect(chartConfig.type).toBe(ChartType.CARTESIAN);
        if (chartConfig.type !== ChartType.CARTESIAN) return;
        const series = chartConfig.config?.eChartsConfig.series ?? [];
        expect(series.length).toBeGreaterThan(0);
        expect(series[0]?.type).toBe(CartesianSeriesType.LINE);
        expect(series[0]?.areaStyle).toEqual({});
        expect(
            store.getState().explorer.unsavedChartVersion.pivotConfig?.columns,
        ).toEqual(['orders_status']);
    });

    it('splits a time series by the first string dimension, not the second', () => {
        const store = createExplorerStore();
        const status = dimension(
            'status',
            'Status',
            DimensionType.STRING,
            'orders',
        );
        const shipping = dimension(
            'shipping_method',
            'Shipping method',
            DimensionType.STRING,
            'orders',
        );
        const query: MetricQuery = {
            ...ordersQuery,
            dimensions: [
                'orders_ordered_on',
                'orders_status',
                'orders_shipping_method',
            ],
        };
        const items: ItemsMap = {
            ...ordersItems,
            orders_status: status,
            orders_shipping_method: shipping,
        };
        const [line] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: query,
                itemsMap: items,
                rows: ordersRows.map((row) => ({
                    ...row,
                    orders_status: cell('completed'),
                    orders_shipping_method: cell('express'),
                })),
            })!,
        );
        expect(line.kind).toBe(ChartKind.LINE);
        expect(line.pivotFieldIds).toEqual(['orders_status']);
        applyChartRecommendation({
            recommendation: line,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType: vi.fn(),
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows: ordersRows,
                    metricQuery: query,
                    hasFetchedAllRows: true,
                },
                itemsMap: items,
                columnOrder: [
                    'orders_ordered_on',
                    'orders_status',
                    'orders_shipping_method',
                    'orders_revenue',
                ],
                unsavedMetricQuery: query,
            }),
        });

        const chartConfig =
            store.getState().explorer.unsavedChartVersion.chartConfig;
        expect(chartConfig.type).toBe(ChartType.CARTESIAN);
        if (chartConfig.type !== ChartType.CARTESIAN) return;
        expect(chartConfig.config?.eChartsConfig.series?.[0]?.type).toBe(
            CartesianSeriesType.LINE,
        );
        expect(
            store.getState().explorer.unsavedChartVersion.pivotConfig?.columns,
        ).toEqual(['orders_status']);
    });

    it('applies an area map when country values are ISO3 codes', () => {
        const store = createExplorerStore();
        const country = dimension(
            'country',
            'Country',
            DimensionType.STRING,
            'orders',
        );
        const query: MetricQuery = {
            ...ordersQuery,
            dimensions: ['orders_country'],
            metrics: ['orders_revenue'],
        };
        const items: ItemsMap = {
            orders_country: country,
            orders_revenue: revenue,
        };
        const rows = [
            {
                orders_country: cell('USA'),
                orders_revenue: cell(10),
            },
            {
                orders_country: cell('GBR'),
                orders_revenue: cell(12),
            },
        ];
        const [map] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: query,
                itemsMap: items,
                rows,
            })!,
        );
        expect(map.kind).toBe(ChartKind.MAP);
        applyChartRecommendation({
            recommendation: map,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType: vi.fn(),
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows,
                    metricQuery: query,
                    hasFetchedAllRows: true,
                },
                itemsMap: items,
                columnOrder: ['orders_country', 'orders_revenue'],
                unsavedMetricQuery: query,
            }),
        });

        const chartConfig =
            store.getState().explorer.unsavedChartVersion.chartConfig;
        expect(chartConfig).toMatchObject({
            type: ChartType.MAP,
            config: {
                locationType: MapChartType.AREA,
                mapType: MapChartLocation.WORLD,
                locationFieldId: 'orders_country',
                valueFieldId: 'orders_revenue',
                geoJsonPropertyKey: 'ISO3166-1-Alpha-3',
            },
        });
        expect(store.getState().explorer.chartTypeSource).toBe('recommended');

        const viz = createVisualizationStore(
            buildInitialVisualizationState(chartConfig, {
                itemsMap: items,
                hasConfigOwner: true,
            }),
        );
        const editor = selectMapEditor(viz.getState());
        expect(editor.locationType).toBe(MapChartType.AREA);
        expect(editor.mapType).toBe(MapChartLocation.WORLD);
        expect(editor.locationFieldId).toBe('orders_country');
        expect(editor.valueFieldId).toBe('orders_revenue');
        expect(editor.geoJsonPropertyKey).toBe('ISO3166-1-Alpha-3');
    });

    it('applies a world area map joined on alpha-2 when the values are two-letter codes', () => {
        const store = createExplorerStore();
        const country = dimension(
            'country',
            'Country',
            DimensionType.STRING,
            'orders',
        );
        const query: MetricQuery = {
            ...ordersQuery,
            dimensions: ['orders_country'],
            metrics: ['orders_revenue'],
        };
        const items: ItemsMap = {
            orders_country: country,
            orders_revenue: revenue,
        };
        const rows = ['PT', 'FR', 'DE', 'JP', 'BR'].map((code) => ({
            orders_country: cell(code),
            orders_revenue: cell(10),
        }));
        const [map] = recommendChartTypes(
            buildChartRecommendationInput({
                metricQuery: query,
                itemsMap: items,
                rows,
            })!,
        );
        expect(map.kind).toBe(ChartKind.MAP);
        expect(map.areaMap?.geoJsonPropertyKey).toBe('ISO3166-1-Alpha-2');
        applyChartRecommendation({
            recommendation: map,
            origin: 'recommended',
            dispatch: store.dispatch,
            getState: store.getState,
            setCartesianType: vi.fn(),
            setStacking: vi.fn(),
            getInputs: () => ({
                resultsData: {
                    rows,
                    metricQuery: query,
                    hasFetchedAllRows: true,
                },
                itemsMap: items,
                columnOrder: ['orders_country', 'orders_revenue'],
                unsavedMetricQuery: query,
            }),
        });

        const chartConfig =
            store.getState().explorer.unsavedChartVersion.chartConfig;
        expect(chartConfig).toMatchObject({
            type: ChartType.MAP,
            config: {
                locationType: MapChartType.AREA,
                mapType: MapChartLocation.WORLD,
                locationFieldId: 'orders_country',
                valueFieldId: 'orders_revenue',
                geoJsonPropertyKey: 'ISO3166-1-Alpha-2',
            },
        });
    });
});

describe('ApplyRecommendedChartType', () => {
    beforeEach(() => {
        viz.setCartesianType.mockClear();
        viz.setStacking.mockClear();
        viz.current = {
            resultsData: {
                rows: [],
                metricQuery: undefined,
                hasFetchedAllRows: false,
                fields: productItems,
            },
            itemsMap: productItems,
            columnOrder: ['products_product_name', 'products_item_profit'],
            isLoading: false,
        };
    });

    const withFields = () => {
        const store = createExplorerStore();
        store.dispatch(explorerActions.setDimensions(productQuery.dimensions));
        store.dispatch(explorerActions.setMetrics(productQuery.metrics));
        return store;
    };

    const showResults = () => {
        viz.current = {
            ...viz.current,
            resultsData: {
                rows: productRows,
                metricQuery: productQuery,
                hasFetchedAllRows: true,
                fields: productItems,
            },
        };
    };

    it('applies the top pick on the first complete result and not again', () => {
        const store = withFields();
        const stepsBeforeResults = store.getState().history.past.length;
        const view = renderApplier(store);
        expect(viz.setCartesianType).not.toHaveBeenCalled();

        showResults();
        view.rerender(
            <Provider store={store}>
                <ApplyRecommendedChartType />
            </Provider>,
        );

        const chartConfig =
            store.getState().explorer.unsavedChartVersion.chartConfig;
        expect(chartConfig.type).toBe(ChartType.CARTESIAN);
        if (chartConfig.type === ChartType.CARTESIAN) {
            expect(chartConfig.config?.layout.flipAxes).toBe(true);
            expect(chartConfig.config?.eChartsConfig.series?.[0]?.type).toBe(
                CartesianSeriesType.BAR,
            );
            expect(
                chartConfig.config?.eChartsConfig.series?.[0]?.areaStyle,
            ).toBe(undefined);
        }
        expect(viz.setCartesianType).toHaveBeenCalledTimes(1);
        expect(viz.setCartesianType).toHaveBeenCalledWith({
            type: CartesianSeriesType.BAR,
            flipAxes: true,
            hasAreaStyle: false,
        });
        expect(store.getState().explorer.chartTypeSource).toBe('recommended');
        expect(store.getState().history.past).toHaveLength(stepsBeforeResults);

        viz.current = {
            ...viz.current,
            resultsData: {
                ...viz.current.resultsData,
                rows: [...productRows],
            },
        };
        view.rerender(
            <Provider store={store}>
                <ApplyRecommendedChartType />
            </Provider>,
        );
        expect(viz.setCartesianType).toHaveBeenCalledTimes(1);
    });

    it('does not switch after the user edits the chart config', () => {
        const store = withFields();
        store.dispatch(
            explorerActions.setChartConfig({
                chartConfig: {
                    type: ChartType.PIE,
                    config: { showLegend: false, valueLabel: 'outside' },
                },
            }),
        );
        showResults();
        renderApplier(store);
        expect(viz.setCartesianType).not.toHaveBeenCalled();
        expect(store.getState().explorer.chartTypeSource).toBe('user');
        expect(
            store.getState().explorer.unsavedChartVersion.chartConfig.type,
        ).toBe(ChartType.PIE);
    });

    it('does not switch a saved chart that is reopened', () => {
        const store = createExplorerStore({
            explorer: buildInitialExplorerState({
                savedChart: {
                    tableName: 'products',
                    chartConfig: defaultState.unsavedChartVersion.chartConfig,
                    metricQuery: productQuery,
                    tableConfig: { columnOrder: [] },
                } as unknown as SavedChart,
            }),
        });
        expect(store.getState().explorer.chartTypeSource).toBe('user');
        showResults();
        renderApplier(store);
        expect(viz.setCartesianType).not.toHaveBeenCalled();
        expect(
            store.getState().explorer.unsavedChartVersion.chartConfig.type,
        ).toBe(ChartType.TABLE);
    });
});
