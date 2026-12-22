import { resolveParametersInLabel } from '../../compiler/parameters';
import {
    CustomFormatType,
    FieldType,
    Format,
    MetricType,
    type ItemsMap,
    type Metric,
} from '../../types/field';
import { type ParametersValuesMap } from '../../types/parameters';
import { VizAggregationOptions, type EChartsSeries } from '../types';
import {
    buildCartesianTooltipFormatter,
    buildSqlRunnerCartesianTooltipFormatter,
    createStack100TooltipFormatter,
    findPivotColumnFromSeriesRef,
    transformToPercentageStacking,
    translatePivotRef,
} from './tooltipFormatter';

describe('buildCartesianTooltipFormatter with a table calculation x-axis', () => {
    const itemsMap: ItemsMap = {
        row_num: {
            name: 'row_num',
            displayName: 'Row Num',
            sql: 'ROW_NUMBER() OVER ()',
        },
        orders_total_amount: {
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            name: 'total_amount',
            label: 'Total order amount',
            table: 'orders',
            tableLabel: 'Orders',
            sql: '${TABLE}.amount',
            hidden: false,
            formatOptions: {
                type: CustomFormatType.CURRENCY,
                currency: Format.USD,
            },
        },
    };
    const params: Parameters<
        ReturnType<typeof buildCartesianTooltipFormatter>
    >[0] = [
        {
            $vars: ['seriesName', 'name', 'value'],
            componentType: 'series',
            componentSubType: 'bar',
            componentIndex: 0,
            seriesType: 'bar',
            seriesIndex: 0,
            seriesName: 'Total order amount',
            name: '1',
            dataIndex: 0,
            data: { row_num: 1, orders_total_amount: 32 },
            value: { row_num: 1, orders_total_amount: 32 },
            dimensionNames: ['row_num', 'orders_total_amount'],
            encode: { x: [0], y: [1] },
            axisId: 'x',
            axisIndex: 0,
            axisType: 'category',
            axisValue: 1,
            axisValueLabel: '1',
        },
    ];

    it.each([
        ['Cartesian', buildCartesianTooltipFormatter],
        ['SQL Runner', buildSqlRunnerCartesianTooltipFormatter],
    ] as const)(
        'renders a parameterized %s series name as text',
        (_, build) => {
            const options = {
                itemsMap,
                stackValue: undefined,
                flipAxes: false,
                xFieldId: 'row_num',
            };
            const seriesName = resolveParametersInLabel(
                'Total ${ld.parameters.metric}',
                {
                    metric: '<b>Sales & tax</b>',
                },
            );
            const html = build(options)(
                [{ ...params[0], seriesName }],
                '',
                () => {},
            );
            expect(html).toContain('Total &lt;b&gt;Sales &amp; tax&lt;/b&gt;');
            expect(html).not.toContain(seriesName);
        },
    );

    it.each([undefined, '- Total orders: ${orders_total_amount}'])(
        'preserves the header and metric rows with template %s',
        (tooltipHtmlTemplate) => {
            const formatter = buildCartesianTooltipFormatter({
                itemsMap,
                stackValue: undefined,
                flipAxes: false,
                xFieldId: 'row_num',
                tooltipHtmlTemplate,
            });

            const html = formatter(params, '', () => {});

            expect(html).toContain('1');
            expect(html).toContain('Total order amount');
            expect(html).toContain('$32.00');
            if (tooltipHtmlTemplate) {
                expect(html).toContain('- Total orders: $32.00');
                expect(html).not.toContain('${orders_total_amount}');
            } else {
                expect(html).not.toContain('- Total orders:');
            }
        },
    );
});

describe('buildCartesianTooltipFormatter custom pivot references', () => {
    const metricId = 'orders_total_amount';
    const pivotColumnName = 'orders_total_amount_any_region';
    const itemsMap = {
        row_num: {
            name: 'row_num',
            displayName: 'Row Num',
            sql: 'ROW_NUMBER() OVER ()',
        },
        [metricId]: {
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            name: 'total_amount',
            label: 'Total order amount',
            table: 'orders',
            tableLabel: 'Orders',
            sql: '${TABLE}.amount',
            hidden: false,
            formatOptions: {
                type: CustomFormatType.CURRENCY,
                currency: Format.USD,
            },
        },
    } satisfies ItemsMap;

    describe.each(['dataset', 'tuple'] as const)('%s mode', (dataMode) => {
        const renderTooltip = (
            pivotValue: string,
            template: string,
            extraValues: Record<string, unknown> = {},
            formatting?: { format: string; parameters: ParametersValuesMap },
        ) => {
            const row = { row_num: 1, [pivotColumnName]: 1234, ...extraValues };
            const value = dataMode === 'tuple' ? [1, 1234] : row;
            const formatter = buildCartesianTooltipFormatter({
                itemsMap: formatting
                    ? {
                          ...itemsMap,
                          [metricId]: {
                              ...itemsMap[metricId],
                              format: formatting.format,
                          },
                      }
                    : itemsMap,
                parameters: formatting?.parameters,
                stackValue: dataMode === 'tuple' ? 'stack' : undefined,
                flipAxes: false,
                xFieldId: 'row_num',
                tooltipHtmlTemplate: template,
                rows: [row],
                pivotValuesColumnsMap: {
                    [pivotColumnName]: {
                        referenceField: metricId,
                        pivotColumnName,
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                referenceField: 'orders_region',
                                value: pivotValue,
                                formatted: pivotValue,
                            },
                        ],
                    },
                },
            });

            return formatter(
                [
                    {
                        $vars: ['seriesName', 'name', 'value'],
                        componentType: 'series',
                        componentSubType: 'bar',
                        componentIndex: 0,
                        seriesType: 'bar',
                        seriesIndex: 0,
                        seriesName: 'Total order amount',
                        name: '1',
                        dataIndex: 0,
                        data: value,
                        value,
                        dimensionNames: ['row_num', pivotColumnName],
                        encode: { x: [0], y: [1] },
                        axisId: 'x',
                        axisIndex: 0,
                        axisType: 'category',
                        axisValue: 1,
                        axisValueLabel: '1',
                    },
                ],
                '',
                () => {},
            );
        };

        it.each([
            'Region A & B',
            'Region A < B',
            'Region <b>B</b>',
            'Region <img src=x>',
            'Region A &amp; B',
            'Region "B"',
            'Region B',
        ])(
            'resolves raw pivot value %s and repeated references',
            (pivotValue) => {
                const ref = `\${${metricId}.orders_region.${pivotValue}}`;
                const html = renderTooltip(
                    pivotValue,
                    `<b>First: ${ref}</b> & Second: ${ref}; missing: \${unknown}`,
                );

                expect(html).toContain(
                    '<b>First: $1,234.00</b> &amp; Second: $1,234.00; missing: ',
                );
                expect(html).not.toContain('${');
            },
        );

        it.each([
            ['A & B', 'A &amp; B'],
            ['A < B', 'A &lt; B'],
            ['&amp;', '&amp;'],
            ['&lt;b&gt;bold&lt;/b&gt;', '&lt;b&gt;bold&lt;/b&gt;'],
            ['<b>bold</b>', '<b>bold</b>'],
            [
                '<span style="color:red">red</span>',
                '<span style="color:red">red</span>',
            ],
        ])(
            'preserves interpolated text and allowed markup %s',
            (value, expected) => {
                const html = renderTooltip('Region B', '<p>${value}</p>', {
                    value,
                });

                expect(html).toContain(`<p>${expected}</p>`);
            },
        );

        it.each([
            [0, '0'],
            [null, '∅'],
            [false, 'false'],
            ['', ''],
        ])('preserves interpolated scalar %s', (value, expected) => {
            const html = renderTooltip('Region B', '<p>${value}</p>', {
                value,
            });

            expect(html).toContain(`<p>${expected}</p>`);
        });

        it('preserves interpolated values in safe attributes', () => {
            const html = renderTooltip(
                'Region B',
                '<a target="${target}" href="${url}">${value}</a>',
                {
                    target: '_blank',
                    url: 'https://example.com/?a=1&b=2',
                    value: 'Open & inspect',
                },
            );

            expect(html).toContain(
                '<a target="_blank" href="https://example.com/?a=1&amp;b=2">Open &amp; inspect</a>',
            );
        });

        it.each([
            ['USD', '$1,234.00'],
            ['EUR', '€1,234.00'],
        ])(
            'preserves parameter-driven formatting for %s',
            (currency, expected) => {
                const html = renderTooltip(
                    'Region B',
                    '<b>${orders_total_amount.orders_region.Region B}</b>',
                    {},
                    {
                        format: '${ld.parameters.currency=="USD"?"$":"€"}0,0.00',
                        parameters: { currency },
                    },
                );

                expect(html).toContain(`<b>${expected}</b>`);
            },
        );

        it('keeps unsafe template HTML out of the tooltip', () => {
            const html = renderTooltip(
                'Region A & B',
                // eslint-disable-next-line no-script-url
                '<script>alert(1)</script><b onclick="alert(2)">Total: ${orders_total_amount.orders_region.Region A & B}</b><a href="javascript:alert(3)">Link</a>',
            );

            expect(html).toContain('<b>Total: $1,234.00</b><a>Link</a>');
            expect(html).not.toMatch(/script|onclick|javascript|alert/);
        });

        it.each([
            [
                'https://example.com/?a=1&b=2',
                '<a href="https://example.com/?a=1&amp;b=2">Link</a>',
            ],
            // eslint-disable-next-line no-script-url
            ['javascript:alert(1)', '<a>Link</a>'],
        ])('sanitizes interpolated link %s', (url, expectedLink) => {
            const html = renderTooltip(
                'Region B',
                '<a href="${url}">Link</a>',
                {
                    url,
                },
            );

            expect(html).toContain(expectedLink);
            expect(html).not.toMatch(/javascript:/);
        });
    });
});

describe('translatePivotRef', () => {
    const pivotValuesColumnsMap = {
        orders_unique_order_count_any_completed: {
            referenceField: 'orders_unique_order_count',
            pivotColumnName: 'orders_unique_order_count_any_completed',
            aggregation: VizAggregationOptions.ANY,
            pivotValues: [
                {
                    referenceField: 'orders_status',
                    value: 'completed',
                    formatted: 'completed',
                },
            ],
        },
        orders_unique_order_count_any_shipped: {
            referenceField: 'orders_unique_order_count',
            pivotColumnName: 'orders_unique_order_count_any_shipped',
            aggregation: VizAggregationOptions.ANY,
            pivotValues: [
                {
                    referenceField: 'orders_status',
                    value: 'shipped',
                    formatted: 'shipped',
                },
            ],
        },
    };

    it('returns undefined when pivotValuesColumnsMap is undefined', () => {
        expect(translatePivotRef('metric.dim.val', undefined)).toBeUndefined();
    });

    it('returns undefined for invalid ref format (less than 3 parts)', () => {
        expect(
            translatePivotRef('metric', pivotValuesColumnsMap),
        ).toBeUndefined();
        expect(
            translatePivotRef('metric.dim', pivotValuesColumnsMap),
        ).toBeUndefined();
    });

    it('returns undefined for invalid ref format (even number of parts)', () => {
        expect(
            translatePivotRef('metric.dim.val.extra', pivotValuesColumnsMap),
        ).toBeUndefined();
    });

    it('translates pivot ref to SQL pivot column name', () => {
        expect(
            translatePivotRef(
                'orders_unique_order_count.orders_status.completed',
                pivotValuesColumnsMap,
            ),
        ).toBe('orders_unique_order_count_any_completed');

        expect(
            translatePivotRef(
                'orders_unique_order_count.orders_status.shipped',
                pivotValuesColumnsMap,
            ),
        ).toBe('orders_unique_order_count_any_shipped');
    });

    it('returns undefined when metric does not match', () => {
        expect(
            translatePivotRef(
                'unknown_metric.orders_status.completed',
                pivotValuesColumnsMap,
            ),
        ).toBeUndefined();
    });

    it('returns undefined when pivot value does not match', () => {
        expect(
            translatePivotRef(
                'orders_unique_order_count.orders_status.pending',
                pivotValuesColumnsMap,
            ),
        ).toBeUndefined();
    });

    it('returns undefined when pivot dimension does not match', () => {
        expect(
            translatePivotRef(
                'orders_unique_order_count.wrong_dimension.completed',
                pivotValuesColumnsMap,
            ),
        ).toBeUndefined();
    });
});

describe('findPivotColumnFromSeriesRef', () => {
    const pivotValuesColumnsMap = {
        order_count_any_shipped: {
            referenceField: 'order_count',
            pivotColumnName: 'order_count_any_shipped',
            aggregation: VizAggregationOptions.ANY,
            pivotValues: [
                {
                    referenceField: 'orders_status',
                    value: 'shipped',
                    formatted: 'shipped',
                },
            ],
        },
        pct_of_total_any_shipped: {
            referenceField: 'pct_of_total',
            pivotColumnName: 'pct_of_total_any_shipped',
            aggregation: VizAggregationOptions.ANY,
            pivotValues: [
                {
                    referenceField: 'orders_status',
                    value: 'shipped',
                    formatted: 'shipped',
                },
            ],
        },
        order_count_any_completed: {
            referenceField: 'order_count',
            pivotColumnName: 'order_count_any_completed',
            aggregation: VizAggregationOptions.ANY,
            pivotValues: [
                {
                    referenceField: 'orders_status',
                    value: 'completed',
                    formatted: 'completed',
                },
            ],
        },
        pct_of_total_any_completed: {
            referenceField: 'pct_of_total',
            pivotColumnName: 'pct_of_total_any_completed',
            aggregation: VizAggregationOptions.ANY,
            pivotValues: [
                {
                    referenceField: 'orders_status',
                    value: 'completed',
                    formatted: 'completed',
                },
            ],
        },
    };

    // Only visible series (the metric) - hidden table calc is NOT in this array
    const visibleSeries: EChartsSeries[] = [
        {
            type: 'bar',
            pivotReference: {
                field: 'order_count',
                pivotValues: [{ field: 'orders_status', value: 'shipped' }],
            },
        } as EChartsSeries,
        {
            type: 'bar',
            pivotReference: {
                field: 'order_count',
                pivotValues: [{ field: 'orders_status', value: 'completed' }],
            },
        } as EChartsSeries,
    ];

    // Hidden table calc pivot references (passed separately)
    const hiddenPivotRefs = [
        {
            field: 'pct_of_total',
            pivotValues: [{ field: 'orders_status', value: 'shipped' }],
        },
        {
            field: 'pct_of_total',
            pivotValues: [{ field: 'orders_status', value: 'completed' }],
        },
    ];

    it('resolves a hidden series (table calc) via hiddenSeriesPivotRefs', () => {
        // User hovers over "order_count - shipped" (series index 0)
        const params = [{ seriesIndex: 0 }];

        const result = findPivotColumnFromSeriesRef(
            'pct_of_total',
            params,
            visibleSeries,
            pivotValuesColumnsMap,
            hiddenPivotRefs,
        );

        expect(result).toBe('pct_of_total_any_shipped');
    });

    it('resolves to the correct pivot value when hovering a different group', () => {
        // User hovers over "order_count - completed" (series index 1)
        const params = [{ seriesIndex: 1 }];

        const result = findPivotColumnFromSeriesRef(
            'pct_of_total',
            params,
            visibleSeries,
            pivotValuesColumnsMap,
            hiddenPivotRefs,
        );

        expect(result).toBe('pct_of_total_any_completed');
    });

    it('does not resolve hidden series without hiddenSeriesPivotRefs', () => {
        const params = [{ seriesIndex: 0 }];

        const result = findPivotColumnFromSeriesRef(
            'pct_of_total',
            params,
            visibleSeries,
            pivotValuesColumnsMap,
        );

        expect(result).toBeUndefined();
    });

    it('resolves a visible series (metric) by matching its own pivot values', () => {
        const params = [{ seriesIndex: 0 }];

        const result = findPivotColumnFromSeriesRef(
            'order_count',
            params,
            visibleSeries,
            pivotValuesColumnsMap,
        );

        expect(result).toBe('order_count_any_shipped');
    });

    it('returns undefined when ref does not match any series', () => {
        const params = [{ seriesIndex: 0 }];

        const result = findPivotColumnFromSeriesRef(
            'unknown_field',
            params,
            visibleSeries,
            pivotValuesColumnsMap,
            hiddenPivotRefs,
        );

        expect(result).toBeUndefined();
    });

    it('returns undefined when series is undefined', () => {
        const params = [{ seriesIndex: 0 }];

        const result = findPivotColumnFromSeriesRef(
            'pct_of_total',
            params,
            undefined,
            pivotValuesColumnsMap,
            hiddenPivotRefs,
        );

        expect(result).toBeUndefined();
    });
});

describe('transformToPercentageStacking', () => {
    test('converts absolute values to percentages summing to 100 per x bucket', () => {
        const rows = [
            { date: '2024-01-01', a: 3, b: 7 },
            { date: '2024-02-01', a: 1, b: 1 },
        ];

        const { transformedResults, originalValues } =
            transformToPercentageStacking(rows, 'date', ['a', 'b']);

        expect(transformedResults[0].a).toBeCloseTo(30);
        expect(transformedResults[0].b).toBeCloseTo(70);
        expect(transformedResults[1].a).toBeCloseTo(50);
        expect(transformedResults[1].b).toBeCloseTo(50);
        expect(originalValues.get('2024-01-01')?.get('a')).toBe(3);
        expect(originalValues.get('2024-02-01')?.get('b')).toBe(1);
    });

    test('preserves yField absence on gap rows instead of writing explicit 0%', () => {
        // Shape padDatasetForContinuousAxis produces for gap rows:
        // only the xField populated, every yField absent. Writing 0% here
        // would surface as a "0.0% (0)" tooltip line at gap dates.
        const rows: Record<string, unknown>[] = [
            { date: '2024-01-01', a: 3, b: 7 },
            { date: '2024-02-01' }, // gap row from padding
            { date: '2024-03-01', a: 4, b: 6 },
        ];

        const { transformedResults, originalValues } =
            transformToPercentageStacking(rows, 'date', ['a', 'b']);

        // Gap row keeps yFields absent — no NaN, no explicit 0.
        expect('a' in transformedResults[1]).toBe(false);
        expect('b' in transformedResults[1]).toBe(false);
        // originalValues has no entry for the gap xValue.
        expect(originalValues.has('2024-02-01')).toBe(false);
        // Real rows still total 100% — gap rows don't perturb other buckets.
        expect(
            (transformedResults[0].a as number) +
                (transformedResults[0].b as number),
        ).toBeCloseTo(100);
        expect(
            (transformedResults[2].a as number) +
                (transformedResults[2].b as number),
        ).toBeCloseTo(100);
    });

    test('passes rows through when no yFieldRefs are supplied', () => {
        const rows = [{ date: '2024-01-01', a: 3 }];

        const { transformedResults } = transformToPercentageStacking(
            rows,
            'date',
            [],
        );

        expect(transformedResults[0]).toEqual({ date: '2024-01-01', a: 3 });
    });
});

describe('createStack100TooltipFormatter', () => {
    const metric: Metric = {
        fieldType: FieldType.METRIC,
        type: MetricType.SUM,
        name: 'total_order_amount',
        label: 'Total order amount',
        table: 'orders',
        tableLabel: 'Orders',
        sql: '${TABLE}.amount',
        hidden: false,
        formatOptions: {
            type: CustomFormatType.CURRENCY,
            currency: Format.USD,
        },
    };
    const itemsMap: ItemsMap = { orders_total_order_amount: metric };

    const params = [
        {
            seriesName: 'completed',
            marker: '',
            data: {
                orders_status: 'completed',
                orders_total_order_amount: 46.9,
            },
        },
    ];

    test('renders stack series labels as text alongside formatted values', () => {
        const formatter = createStack100TooltipFormatter(
            new Map([
                [
                    'completed',
                    new Map([['orders_total_order_amount', 1125.25]]),
                ],
            ]),
            () => 'orders_total_order_amount',
            'orders_status',
            itemsMap,
        );
        const html = formatter([
            { ...params[0], seriesName: 'Sales <target> & fees' },
        ]);
        expect(html).toContain('Sales &lt;target&gt; &amp; fees');
        expect(html).toContain('46.9% ($1,125.25)');
    });

    test('formats the count with the field format for 100% stacked charts', () => {
        const originalValues = new Map([
            ['completed', new Map([['orders_total_order_amount', 1125.25]])],
        ]);

        const formatter = createStack100TooltipFormatter(
            originalValues,
            () => 'orders_total_order_amount',
            'orders_status',
            itemsMap,
        );

        const html = formatter(params);

        expect(html).toContain('46.9% ($1,125.25)');
        expect(html).not.toContain('(1,125.25)');
    });

    test('falls back to toLocaleString when no itemsMap is available', () => {
        const originalValues = new Map([
            ['completed', new Map([['orders_total_order_amount', 1125.25]])],
        ]);

        const formatter = createStack100TooltipFormatter(
            originalValues,
            () => 'orders_total_order_amount',
            'orders_status',
        );

        const html = formatter(params);

        expect(html).toContain('46.9% (1,125.25)');
    });

    test('resolves a pivoted count via pivotValuesColumnsMap.referenceField', () => {
        const pivotColumn = 'orders_total_order_amount_any_web';
        const pivotValuesColumnsMap = {
            [pivotColumn]: {
                referenceField: 'orders_total_order_amount',
                pivotColumnName: pivotColumn,
                aggregation: VizAggregationOptions.ANY,
                pivotValues: [
                    {
                        referenceField: 'orders_source',
                        value: 'web',
                        formatted: 'web',
                    },
                ],
            },
        };

        const originalValues = new Map([
            ['completed', new Map([[pivotColumn, 1125.25]])],
        ]);

        const pivotedParams = [
            {
                seriesName: 'web',
                marker: '',
                data: {
                    orders_status: 'completed',
                    [pivotColumn]: 46.9,
                },
            },
        ];

        const formatter = createStack100TooltipFormatter(
            originalValues,
            () => pivotColumn,
            'orders_status',
            itemsMap,
            undefined,
            undefined,
            undefined,
            pivotValuesColumnsMap,
        );

        const html = formatter(pivotedParams);

        expect(html).toContain('46.9% ($1,125.25)');
    });
});
