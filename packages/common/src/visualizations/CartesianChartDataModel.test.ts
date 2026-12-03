import {
    CustomFormatType,
    DimensionType,
    Format,
    NumberSeparator,
} from '../types/field';
import { CartesianSeriesType, ChartKind } from '../types/savedCharts';
import {
    CartesianChartDataModel,
    ValueLabelPositionOptions,
} from './CartesianChartDataModel';
import {
    StackType,
    VizAggregationOptions,
    VizIndexType,
    type PivotChartData,
} from './types';
import { type IResultsRunner } from './types/IResultsRunner';

describe('CartesianChartDataModel formatters', () => {
    test('formats SI tooltip values dynamically', () => {
        const formatter = CartesianChartDataModel.getTooltipFormatter(
            Format.SI,
        );

        expect(formatter?.(999)).toEqual('999');
        expect(formatter?.(1200)).toEqual('1.2K');
        expect(formatter?.(1200000)).toEqual('1.2M');
    });

    test('formats SI value labels dynamically', () => {
        const formatter = CartesianChartDataModel.getValueFormatter(Format.SI);

        expect(
            formatter?.({
                dimensionNames: ['category', 'value'],
                encode: { y: [1] },
                value: { category: 'Jan', value: 1200000 },
            }),
        ).toEqual('1.2M');
    });

    test('formats tooltip values with custom format options', () => {
        const formatter = CartesianChartDataModel.getTooltipFormatter({
            type: CustomFormatType.CURRENCY,
            currency: 'USD',
            round: 2,
            separator: NumberSeparator.COMMA_PERIOD,
        });

        expect(formatter?.(1234.5)).toEqual('$1,234.50');
    });

    test('prefers y-axis format options over the legacy preset', () => {
        const formatOptions = {
            type: CustomFormatType.NUMBER,
            prefix: '~',
            round: 1,
        };

        expect(
            CartesianChartDataModel.getAxisFormat({
                format: Format.PERCENT,
                formatOptions,
            }),
        ).toEqual(formatOptions);
        expect(
            CartesianChartDataModel.getAxisFormat({ format: Format.PERCENT }),
        ).toMatchObject({ type: CustomFormatType.PERCENT });
        expect(
            CartesianChartDataModel.getAxisFormat({
                formatOptions: { type: CustomFormatType.DEFAULT },
            }),
        ).toBeUndefined();
        expect(
            CartesianChartDataModel.getAxisFormat(undefined),
        ).toBeUndefined();
    });
});

describe('CartesianChartDataModel y-axis format options', () => {
    const usd = {
        type: CustomFormatType.CURRENCY,
        currency: 'USD',
        round: 2,
        separator: NumberSeparator.COMMA_PERIOD,
    };

    const getModel = async (
        results = [{ month: 'Jan', sales: 1234.5, margin: 0.25 }],
    ) => {
        const pivotChartData: PivotChartData = {
            queryUuid: undefined,
            fileUrl: undefined,
            results,
            indexColumn: { reference: 'month', type: VizIndexType.CATEGORY },
            valuesColumns: ['sales', 'margin'].map((reference) => ({
                referenceField: reference,
                pivotColumnName: reference,
                aggregation: VizAggregationOptions.SUM,
                pivotValues: [],
            })),
            columns: [],
            columnCount: 3,
        };
        const model = new CartesianChartDataModel({
            type: ChartKind.VERTICAL_BAR,
            resultsRunner: {
                getPivotedVisualizationData: async () => pivotChartData,
                getColumnNames: () => ['month', 'sales', 'margin'],
                getColumnTypes: () => ({}),
                getRows: () => [],
                getPivotQueryDimensions: () => [],
                getPivotQueryMetrics: () => [],
                getPivotQueryCustomMetrics: () => [],
            },
            fieldConfig: {
                x: { reference: 'month', type: VizIndexType.CATEGORY },
                y: ['sales', 'margin'].map((reference) => ({
                    reference,
                    aggregation: VizAggregationOptions.SUM,
                })),
                groupBy: undefined,
            },
        });
        await model.getPivotedChartData({
            sql: 'SELECT 1',
            limit: 500,
            sortBy: [],
            filters: [],
        });
        return model;
    };

    const tooltipParam = (column: string, columnIndex: number) => ({
        seriesName: column,
        marker: '',
        dimensionNames: ['month', 'sales', 'margin'],
        encode: { x: [0], y: [columnIndex] },
        value: { month: 'Jan', sales: 1234.5, margin: 0.25 },
    });

    test('formats the axis labels, value labels and tooltip of each axis', async () => {
        const model = await getModel();
        const spec = model.getSpec({
            yAxis: [{ formatOptions: usd }, { format: Format.PERCENT }],
            series: {
                sales: { valueLabelPosition: ValueLabelPositionOptions.TOP },
                margin: {
                    valueLabelPosition: ValueLabelPositionOptions.TOP,
                    whichYAxis: 1,
                },
            },
        });

        expect(spec.yAxis[0].axisLabel.formatter(1234.5)).toBe('$1,234.50');
        expect(spec.yAxis[1].axisLabel.formatter(0.25)).toBe('25%');
        expect(spec.series[0].label.formatter(tooltipParam('sales', 1))).toBe(
            '$1,234.50',
        );
        expect(spec.series[1].label.formatter(tooltipParam('margin', 2))).toBe(
            '25%',
        );

        const tooltip = spec.tooltip.formatter([
            tooltipParam('sales', 1),
            tooltipParam('margin', 2),
        ]);
        expect(tooltip).toContain('$1,234.50');
        expect(tooltip).toContain('25%');

        // "$1,234.50" needs more room than the default gap before the title
        expect(spec.yAxis[0].nameGap).toBeGreaterThan(50);
        expect(spec.yAxis[1].nameGap).toBe(50);
    });

    test('leaves axes and tooltips unformatted without a format', async () => {
        const model = await getModel();
        const spec = model.getSpec({});

        expect(spec.yAxis[0].axisLabel.formatter).toBeUndefined();
        expect(spec.yAxis[1].axisLabel.formatter).toBeUndefined();
        expect(spec.yAxis[0].nameGap).toBe(50);
        expect(spec.tooltip.formatter([tooltipParam('sales', 1)])).toContain(
            (1234.5).toLocaleString(),
        );
    });

    test('escapes markup in formatted tooltip values', async () => {
        const model = await getModel();
        const spec = model.getSpec({
            yAxis: [
                {
                    formatOptions: {
                        type: CustomFormatType.NUMBER,
                        prefix: '<img src=x onerror=alert(1)>',
                    },
                },
            ],
        });

        const tooltip = spec.tooltip.formatter([tooltipParam('sales', 1)]);
        expect(tooltip).not.toContain('<img');
        expect(tooltip).toContain('&lt;img src=x onerror=alert(1)&gt;');
    });

    test('formats value labels on regular stacked bars', async () => {
        const model = await getModel();
        const spec = model.getSpec({
            stack: StackType.NORMAL,
            yAxis: [{ formatOptions: usd }],
            series: {
                sales: { valueLabelPosition: ValueLabelPositionOptions.TOP },
            },
        });

        // Rounded stack corners turn the series data into tuple rows
        const sales = spec.series[0];
        expect(Array.isArray(sales.data[0].value)).toBe(true);
        expect(
            sales.label.formatter({
                dimensionNames: sales.dimensions,
                encode: { x: [0], y: [1] },
                value: sales.data[0].value,
            }),
        ).toBe('$1,234.50');
    });

    test('formats the original amount in 100% stack tooltips', async () => {
        const model = await getModel();
        const spec = model.getSpec({
            stack: StackType.PERCENT,
            yAxis: [{ formatOptions: usd }],
        });

        const row = spec.dataset.source[0];
        const tooltip = spec.tooltip.formatter([
            {
                seriesName: 'sales',
                marker: '',
                dimensionNames: ['month', 'sales'],
                encode: { x: [0], y: [1] },
                value: row,
                data: row,
            },
        ]);
        expect(tooltip).toContain(`${row.sales.toFixed(1)}% ($1,234.50)`);
    });

    test('sizes the title gap from tick labels the data does not reach', async () => {
        // The axis ticks run to 600, past the largest value (550)
        const model = await getModel([{ month: 'Jan', sales: 550, margin: 0 }]);
        const spec = model.getSpec({
            yAxis: [
                {
                    formatOptions: {
                        type: CustomFormatType.CUSTOM,
                        custom: '[>=600]"over budget "0;0',
                    },
                },
            ],
        });

        expect(spec.yAxis[0].axisLabel.formatter(550)).toBe('550');
        expect(spec.yAxis[0].axisLabel.formatter(600)).toBe('over budget 600');
        expect(spec.yAxis[0].nameGap).toBeGreaterThan(50);
    });
});

describe('CartesianChartDataModel series draw order', () => {
    const columns = ['target', 'sales'];

    const getModel = async (references = columns) => {
        const pivotChartData: PivotChartData = {
            queryUuid: undefined,
            fileUrl: undefined,
            results: [{ month: 'Jan', target: 40, sales: 100 }],
            indexColumn: { reference: 'month', type: VizIndexType.CATEGORY },
            valuesColumns: references.map((reference) => ({
                referenceField: reference.split('__')[0],
                pivotColumnName: reference,
                aggregation: VizAggregationOptions.SUM,
                pivotValues: [],
            })),
            columns: [],
            columnCount: references.length + 1,
        };
        const model = new CartesianChartDataModel({
            type: ChartKind.VERTICAL_BAR,
            resultsRunner: {
                getPivotedVisualizationData: async () => pivotChartData,
                getColumnNames: () => ['month', ...references],
                getColumnTypes: () => ({}),
                getRows: () => [],
                getPivotQueryDimensions: () => [],
                getPivotQueryMetrics: () => [],
                getPivotQueryCustomMetrics: () => [],
            },
            fieldConfig: {
                x: { reference: 'month', type: VizIndexType.CATEGORY },
                y: columns.map((reference) => ({
                    reference,
                    aggregation: VizAggregationOptions.SUM,
                })),
                groupBy: undefined,
            },
        });
        await model.getPivotedChartData({
            sql: 'SELECT 1',
            limit: 500,
            sortBy: [],
            filters: [],
        });
        return model;
    };

    test('brings a line in front of bars without changing its color or settings', async () => {
        const model = await getModel();
        const display = {
            series: {
                target: {
                    type: CartesianSeriesType.LINE as const,
                    label: 'Target',
                    whichYAxis: 1,
                    format: Format.PERCENT,
                },
                sales: { type: CartesianSeriesType.BAR as const },
            },
        };
        const before = model.getSpec(display);
        const after = model.getSpec({
            ...display,
            seriesOrder: ['sales', 'target'],
        });

        expect(before.series[0].z).toBeLessThan(before.series[1].z);
        expect(after.series.map((s: { name: string }) => s.name)).toEqual([
            'Sales',
            'Target',
        ]);
        expect(after.series[1]).toMatchObject({
            type: 'line',
            yAxisIndex: 1,
            color: before.series[0].color,
        });
        expect(after.series[0].color).toEqual(before.series[1].color);
        expect(after.series[1].z).toBeGreaterThan(after.series[0].z);
        expect(after.series[1].tooltip.valueFormatter(0.5)).toBe('50%');
    });

    test('orders pivot series independently, ignoring removed series and retaining new ones', async () => {
        const model = await getModel([
            'target__west',
            'sales__west',
            'target__east',
            'sales__east',
            'profit',
        ]);
        const spec = model.getSpec({
            seriesOrder: [
                'removed',
                'sales__west',
                'sales__east',
                'target__east',
                'target__west',
            ],
        });
        expect(
            spec.series.map((s: { encode: { y: string } }) => s.encode.y),
        ).toEqual([
            'sales__west',
            'sales__east',
            'target__east',
            'target__west',
            'profit',
        ]);
    });

    test('keeps the query series order when no order is saved', async () => {
        const model = await getModel();
        expect(
            model
                .getSpec()
                .series.map((s: { encode: { y: string } }) => s.encode.y),
        ).toEqual(columns);
    });

    test('uses readable bar label colors by default and allows an override', async () => {
        const model = await getModel();
        const display = {
            series: {
                sales: {
                    type: CartesianSeriesType.BAR as const,
                    color: '#00171f',
                    valueLabelPosition: ValueLabelPositionOptions.INSIDE,
                },
            },
        };

        const automatic = model.getSpec(display).series[1].label;
        const overridden = model.getSpec({
            series: {
                sales: {
                    ...display.series.sales,
                    valueLabelColor: '#ff00ff',
                },
            },
        }).series[1].label;
        expect(automatic).toMatchObject({
            color: 'white',
            backgroundColor: '#00171f',
            borderRadius: 4,
            padding: [1, 2],
        });
        expect(overridden).toMatchObject({
            color: '#ff00ff',
        });
    });
});

describe('CartesianChartDataModel getSpec', () => {
    const pivotChartData: PivotChartData = {
        queryUuid: undefined,
        fileUrl: undefined,
        results: [
            { month: '2026-04-01T00:00:00.000Z', month_count: '1' },
            { month: '2026-05-01T00:00:00.000Z', month_count: '2' },
        ],
        indexColumn: { reference: 'month', type: VizIndexType.TIME },
        valuesColumns: [
            {
                referenceField: 'month_count',
                pivotColumnName: 'month_count',
                aggregation: VizAggregationOptions.COUNT,
                pivotValues: [],
            },
        ],
        columns: [
            { reference: 'month', type: DimensionType.TIMESTAMP },
            { reference: 'month_count', type: DimensionType.NUMBER },
        ],
        columnCount: 2,
    };

    const resultsRunner: IResultsRunner = {
        getPivotedVisualizationData: async () => pivotChartData,
        getColumnNames: () => ['month', 'month_count'],
        getColumnTypes: () => ({}),
        getRows: () => [],
        getPivotQueryDimensions: () => [
            {
                reference: 'month',
                axisType: VizIndexType.TIME,
                dimensionType: DimensionType.TIMESTAMP,
            },
        ],
        getPivotQueryMetrics: () => [],
        getPivotQueryCustomMetrics: () => [],
    };

    test('renders time axis in UTC so tick placement matches the UTC label formatter', async () => {
        const model = new CartesianChartDataModel({
            resultsRunner,
            fieldConfig: {
                x: { reference: 'month', type: VizIndexType.TIME },
                y: [
                    {
                        reference: 'month_count',
                        aggregation: VizAggregationOptions.COUNT,
                    },
                ],
                groupBy: undefined,
            },
        });

        await model.getPivotedChartData({
            sql: 'SELECT 1',
            limit: 500,
            sortBy: [],
            filters: [],
        });
        const spec = model.getSpec();

        expect(spec.useUTC).toBe(true);
        expect(spec.xAxis.type).toBe(VizIndexType.TIME);
        expect(spec.xAxis.axisLabel.hideOverlap).toBe(true);
    });
});

test('names date groups by day and keeps settings keyed by column name', async () => {
    const group = (
        value: string | null,
        formatted: string,
        suffix: string,
    ) => ({
        referenceField: 'orders',
        pivotColumnName: `orders_sum_${suffix}`,
        aggregation: VizAggregationOptions.SUM,
        pivotValues: [{ referenceField: 'cohort', value, formatted }],
    });
    const firstDay = group(
        '2024-06-01T00:00:00.000Z',
        '2024-06-01',
        'Sat Jun 01 2024 00:00:00 GMT+0000 (Coordinated Universal Time)',
    );
    const secondDay = group(
        '2024-06-02T00:00:00.000Z',
        '2024-06-02',
        'Sun Jun 02 2024 00:00:00 GMT+0000 (Coordinated Universal Time)',
    );
    const valuesColumns = [firstDay, secondDay, group(null, 'null', '<null>')];
    const model = new CartesianChartDataModel({
        resultsRunner: {
            getPivotedVisualizationData: async () => ({
                queryUuid: undefined,
                fileUrl: undefined,
                results: [{ region: 'EU', [firstDay.pivotColumnName]: 25 }],
                indexColumn: {
                    reference: 'region',
                    type: VizIndexType.CATEGORY,
                },
                valuesColumns,
                columns: [],
                columnCount: 4,
            }),
            getColumnNames: () => [],
            getColumnTypes: () => ({}),
            getRows: () => [],
            getPivotQueryDimensions: () => [],
            getPivotQueryMetrics: () => [],
            getPivotQueryCustomMetrics: () => [],
        },
    });
    await model.getPivotedChartData({
        sql: 'SELECT 1',
        limit: 500,
        sortBy: [],
        filters: [],
    });

    const spec = model.getSpec({
        series: { [secondDay.pivotColumnName]: { color: '#123456' } },
    });

    expect(spec.series.map((series: { name: string }) => series.name)).toEqual([
        'Orders sum 2024-06-01',
        'Orders sum 2024-06-02',
        'Orders sum <null>',
    ]);
    expect(spec.series[1].color).toBe('#123456');
    expect(spec.yAxis[0].name).toBe('Orders sum 2024-06-01');
    expect(
        model.getPivotedTableData()?.columnsConfig?.[firstDay.pivotColumnName]
            .label,
    ).toBe('orders_sum_2024-06-01');
});
