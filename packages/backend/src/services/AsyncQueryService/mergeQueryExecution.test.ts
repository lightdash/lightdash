import {
    DimensionType,
    FieldType,
    formatValueWithExpression,
    getFormatParameterValues,
    getItemLabel,
    getResultColumnMetadataFromItem,
    isMergeMetricSource,
    MergeJoinType,
    MetricType,
    parseDateRangeDefault,
    type ItemsMap,
    type MergeColumnTotal,
    type MergeQuery,
    type MergeTypedColumn,
    type MetricQuery,
    type QueryHistory,
} from '@lightdash/common';
import {
    applyMergeExportLimit,
    buildComposeMergeOriginalColumns,
    buildMergeRowCapGuard,
    getMergeOutputColumnCount,
    getMergeResultSourceCutShortError,
    getMergeRowCapError,
    getMergeSourceLabels,
    planMergeSourceTotalLegs,
    withBareCalculationItems,
} from './mergeQueryExecution';

const sourceQuery = (metrics: string[], calculations: string[] = []) =>
    ({
        exploreName: 'orders',
        dimensions: ['orders_month'],
        metrics,
        filters: {},
        sorts: [],
        limit: 500,
        tableCalculations: calculations.map((name) => ({
            name,
            displayName: name,
            sql: '1',
        })),
    }) satisfies MetricQuery;

const mergeQuery: MergeQuery = {
    sources: [
        { id: 'orders', metricQuery: sourceQuery(['orders_count']) },
        {
            id: 'payments',
            metricQuery: sourceQuery(
                ['payments_sum', 'payments_count'],
                ['payments_average'],
            ),
        },
    ],
    joinKey: [
        {
            name: 'month',
            fieldIdBySourceId: {
                orders: 'orders_month',
                payments: 'orders_month',
            },
        },
    ],
    joinType: MergeJoinType.FULL,
    tableCalculations: [{ name: 'ratio', displayName: 'Ratio', sql: '1' }],
    limit: 500,
};

describe('merge query execution', () => {
    test('counts every column in the merged result', () => {
        expect(getMergeOutputColumnCount(mergeQuery)).toBe(6);
    });

    test('counts a dimension that is not a join key as a merged column', () => {
        expect(
            getMergeOutputColumnCount({
                ...mergeQuery,
                sources: [
                    {
                        id: 'orders',
                        metricQuery: {
                            ...sourceQuery(['orders_count']),
                            dimensions: ['orders_month', 'orders_status'],
                        },
                    },
                    {
                        id: 'payments',
                        metricQuery: sourceQuery(
                            ['payments_sum', 'payments_count'],
                            ['payments_average'],
                        ),
                        repeatValues: true,
                    },
                ],
            }),
        ).toBe(7);
    });

    test('applies requested and cell-based export limits once to the merge', () => {
        expect(
            applyMergeExportLimit({
                mergeQuery,
                requestedRows: 8,
                csvCellsLimit: 60,
            }).limit,
        ).toBe(8);
        expect(
            applyMergeExportLimit({
                mergeQuery,
                requestedRows: null,
                csvCellsLimit: 60,
            }).limit,
        ).toBe(10);
        const [firstSource] = mergeQuery.sources;
        expect(
            isMergeMetricSource(firstSource) && firstSource.metricQuery.limit,
        ).toBe(500);
    });

    test('leaves structural validation to compilation', () => {
        expect(
            applyMergeExportLimit({
                mergeQuery: {
                    sources: [],
                    joinKey: [],
                    joinType: MergeJoinType.FULL,
                    tableCalculations: [],
                    limit: 500,
                },
                requestedRows: null,
                csvCellsLimit: 60,
            }).limit,
        ).toBe(60);
    });
});

const itemsMap: ItemsMap = {
    orders_month: {
        fieldType: FieldType.DIMENSION,
        type: DimensionType.DATE,
        name: 'month',
        label: 'Month',
        table: 'orders',
        tableLabel: 'Orders',
        sql: '${TABLE}.month',
        hidden: false,
        groups: [],
    },
    orders_count: {
        fieldType: FieldType.METRIC,
        type: MetricType.COUNT,
        name: 'count',
        label: 'Count',
        table: 'orders',
        tableLabel: 'Orders',
        sql: '${TABLE}.count',
        hidden: false,
        groups: [],
    },
    merged_calc: {
        name: 'merged_calc',
        displayName: 'Merged calc',
        sql: '1',
    },
};
const typedColumns: MergeTypedColumn[] = [
    {
        reference: 'orders_month',
        type: DimensionType.DATE,
        origin: {
            kind: 'joinKey',
            fieldIdBySourceId: {
                orders: 'orders_month',
                payments: 'payments_month',
            },
        },
    },
    {
        reference: 'orders_count',
        type: DimensionType.NUMBER,
        origin: {
            kind: 'source',
            sourceId: 'orders',
            sourceFieldId: 'orders_count',
        },
    },
    {
        reference: 'merged_calc',
        type: DimensionType.NUMBER,
        origin: { kind: 'tableCalculation' },
    },
];

describe('buildComposeMergeOriginalColumns', () => {
    test('formats a column on a range end as the unmerged query does', () => {
        const period = parseDateRangeDefault('inThePast 7 days')!;
        const resolvedDateRanges = {
            period: { start: '2026-11-27', end: '2026-12-03' },
        };
        const item = {
            ...itemsMap.orders_count,
            format: '${ld.parameters.period.end=="2026-12-03"?"$":"€"}0,0',
        } as ItemsMap[string];
        const merged = buildComposeMergeOriginalColumns({
            typedColumns,
            itemsMap: { ...itemsMap, orders_count: item },
            usedParametersValues: { period },
            resolvedDateRanges,
            resolvedDateRangesBySourceId: { orders: resolvedDateRanges },
            legReferenceBySourceId: {},
        });
        const unmerged = getResultColumnMetadataFromItem(
            item,
            'orders_count',
            getFormatParameterValues({ period }, resolvedDateRanges),
        );
        expect(unmerged.format).toBe('$0,0');
        expect(merged.orders_count.format).toBe(unmerged.format);
    });

    test('formats each source column with its own range dates', () => {
        const period = parseDateRangeDefault('inThePast 7 days')!;
        const format = '${ld.parameters.period.end=="2026-12-05"?"$":"€"}0,0';
        const numberItem = (table: string, name: string) =>
            ({
                ...itemsMap.orders_count,
                table,
                name,
                format,
            }) as ItemsMap[string];
        const merged = buildComposeMergeOriginalColumns({
            typedColumns: [
                {
                    reference: 'orders_id',
                    type: DimensionType.NUMBER,
                    origin: {
                        kind: 'joinKey',
                        fieldIdBySourceId: {
                            orders: 'orders_id',
                            payments: 'payments_id',
                        },
                    },
                },
                {
                    reference: 'orders_count',
                    type: DimensionType.NUMBER,
                    origin: {
                        kind: 'source',
                        sourceId: 'orders',
                        sourceFieldId: 'orders_count',
                    },
                },
                {
                    reference: 'payments_count',
                    type: DimensionType.NUMBER,
                    origin: {
                        kind: 'source',
                        sourceId: 'payments',
                        sourceFieldId: 'payments_count',
                    },
                },
            ],
            itemsMap: {
                orders_id: numberItem('orders', 'id'),
                orders_count: numberItem('orders', 'count'),
                payments_count: numberItem('payments', 'count'),
            },
            usedParametersValues: { period },
            resolvedDateRanges: {},
            resolvedDateRangesBySourceId: {
                orders: { period: { start: '2026-11-30', end: '2026-12-06' } },
                payments: {
                    period: { start: '2026-11-29', end: '2026-12-05' },
                },
            },
            legReferenceBySourceId: {},
        });
        const display = ({ format: columnFormat }: { format?: string }) =>
            columnFormat ? formatValueWithExpression(columnFormat, 42) : '42';
        expect(display(merged.orders_count)).toBe('€42');
        expect(display(merged.payments_count)).toBe('$42');
        expect(display(merged.orders_id)).toBe('42');
    });

    const columns = buildComposeMergeOriginalColumns({
        typedColumns,
        itemsMap,
        usedParametersValues: {},
        resolvedDateRanges: {},
        resolvedDateRangesBySourceId: {},
        legReferenceBySourceId: { orders: 'orders-leg-uuid' },
    });

    test('source-owned columns set provenance to the field in the leg query', () => {
        expect(columns.orders_count).toEqual({
            reference: 'orders_count',
            type: DimensionType.NUMBER,
            label: 'Orders Count',
            format: '#,##0.###',
            provenance: {
                fieldId: 'orders_count',
                sourceQueryUuid: 'orders-leg-uuid',
            },
        });
    });

    test('join keys keep the merged field as their own provenance', () => {
        expect(columns.orders_month).toEqual({
            reference: 'orders_month',
            type: DimensionType.DATE,
            label: 'Orders Month',
            provenance: { fieldId: 'orders_month' },
        });
    });

    test('table calculations get a label and no provenance', () => {
        expect(columns.merged_calc).toEqual({
            reference: 'merged_calc',
            type: DimensionType.NUMBER,
            label: 'Merged calc',
        });
    });

    test('a source without a leg query keeps the merged-field provenance', () => {
        const withoutLeg = buildComposeMergeOriginalColumns({
            typedColumns,
            itemsMap,
            usedParametersValues: {},
            resolvedDateRanges: {},
            resolvedDateRangesBySourceId: {},
            legReferenceBySourceId: {},
        });
        expect(withoutLeg.orders_count.provenance).toEqual({
            fieldId: 'orders_count',
        });
    });
});

describe('getMergeSourceLabels', () => {
    test('labels a source by the explore label its columns carry', () => {
        expect(
            getMergeSourceLabels({
                sources: [{ id: 'orders' }],
                typedColumns,
                itemsMap,
            }),
        ).toEqual({ orders: 'Orders' });
    });

    test('falls back to the slot label for a source with no value column', () => {
        expect(
            getMergeSourceLabels({
                sources: [{ id: 'orders' }, { id: 'empty' }],
                typedColumns,
                itemsMap,
            }),
        ).toEqual({ orders: 'Orders', empty: 'Query B' });
    });
});

describe('getMergeRowCapError', () => {
    test('refuses and names the source that reached the cap', () => {
        expect(
            getMergeRowCapError({
                legs: [
                    { label: 'Orders', rowCount: 500, limit: null },
                    { label: 'Payments', rowCount: 12, limit: null },
                ],
                sourceRowCap: 500,
            }),
        ).toBe(
            'Orders returned the maximum of 500 rows, so the merged results would be missing data. Add a filter to Orders, then merge again.',
        );
    });

    test('names every source that reached the cap', () => {
        expect(
            getMergeRowCapError({
                legs: [
                    { label: 'Orders', rowCount: 500, limit: null },
                    { label: 'Payments', rowCount: 501, limit: null },
                ],
                sourceRowCap: 500,
            }),
        ).toBe(
            'Orders and Payments each returned the maximum of 500 rows, so the merged results would be missing data. Add a filter to each, then merge again.',
        );
    });

    test('allows a merge whose sources are all under the cap', () => {
        expect(
            getMergeRowCapError({
                legs: [
                    { label: 'Orders', rowCount: 499, limit: null },
                    { label: 'Payments', rowCount: 0, limit: null },
                ],
                sourceRowCap: 500,
            }),
        ).toBeNull();
    });

    test('refuses a leg that reached its own lower limit', () => {
        expect(
            getMergeRowCapError({
                legs: [
                    { label: 'Orders', rowCount: 500, limit: 500 },
                    { label: 'Payments', rowCount: 900, limit: 1000 },
                ],
                sourceRowCap: 5000,
            }),
        ).toBe(
            'Orders returned its limit of 500 rows, so the merged results would be missing data. Raise the limit of Orders or narrow it, then merge again.',
        );
    });

    test('allows complete legs that ran with a limit above the cap', () => {
        expect(
            getMergeRowCapError({
                legs: [
                    { label: 'Orders', rowCount: 5587, limit: 10000 },
                    { label: 'Payments', rowCount: 5587, limit: 10000 },
                ],
                sourceRowCap: 5000,
            }),
        ).toBeNull();
    });

    test('refuses a leg that filled a limit above the cap', () => {
        expect(
            getMergeRowCapError({
                legs: [{ label: 'Orders', rowCount: 10000, limit: 10000 }],
                sourceRowCap: 5000,
            }),
        ).toBe(
            'Orders returned its limit of 10000 rows, so the merged results would be missing data. Raise the limit of Orders or narrow it, then merge again.',
        );
    });

    test('allows a source whose row count is unknown', () => {
        expect(
            getMergeRowCapError({
                legs: [{ label: 'Orders', rowCount: null, limit: null }],
                sourceRowCap: 500,
            }),
        ).toBeNull();
    });
});

describe('getMergeResultSourceCutShortError', () => {
    test('refuses a result that returned as many rows as its own limit', () => {
        expect(
            getMergeResultSourceCutShortError({
                limit: 500,
                totalRowCount: 500,
            }),
        ).toBe(
            'its results were cut short at their own limit of 500 rows, so the merged results would be missing data. Re-run that query with a higher limit or without one, then merge again.',
        );
    });

    test('allows a result under its own limit, whatever the instance cap', () => {
        expect(
            getMergeResultSourceCutShortError({
                limit: 500,
                totalRowCount: 499,
            }),
        ).toBeNull();
        expect(
            getMergeResultSourceCutShortError({
                limit: 5000,
                totalRowCount: 0,
            }),
        ).toBeNull();
    });

    test('leaves a result with no recorded limit or row count alone', () => {
        expect(
            getMergeResultSourceCutShortError({
                limit: null,
                totalRowCount: 500,
            }),
        ).toBeNull();
        expect(
            getMergeResultSourceCutShortError({
                limit: 500,
                totalRowCount: null,
            }),
        ).toBeNull();
    });
});

describe('buildMergeRowCapGuard', () => {
    const completed = (rowCountByTable: Record<string, number | null>) =>
        Object.fromEntries(
            Object.entries(rowCountByTable).map(([table, totalRowCount]) => [
                table,
                { totalRowCount } as QueryHistory,
            ]),
        );
    const guard = buildMergeRowCapGuard({
        legLabelByReferenceTable: {
            merge_source_0: 'Orders',
            merge_source_1: 'Payments',
        },
        sourceRowCap: 500,
    });

    test('reads each leg row count from its completed query history', () => {
        expect(
            guard(completed({ merge_source_0: 500, merge_source_1: 12 })),
        ).toBe(
            'Orders returned the maximum of 500 rows, so the merged results would be missing data. Add a filter to Orders, then merge again.',
        );
        expect(
            guard(completed({ merge_source_0: 499, merge_source_1: 12 })),
        ).toBeNull();
    });

    test('checks only the legs it was given, never a referenced result', () => {
        expect(
            guard(
                completed({
                    merge_source_0: 1,
                    merge_source_1: 1,
                    merge_source_2: 500,
                }),
            ),
        ).toBeNull();
    });

    test('checks a leg that ran at its own limit against that limit', () => {
        const composerGuard = buildMergeRowCapGuard({
            legLabelByReferenceTable: { merge_source_0: 'Orders' },
            sourceRowCap: 500,
            legLimitByReferenceTable: { merge_source_0: 1000 },
        });
        expect(composerGuard(completed({ merge_source_0: 600 }))).toBeNull();
        expect(composerGuard(completed({ merge_source_0: 1000 }))).toBe(
            'Orders returned its limit of 1000 rows, so the merged results would be missing data. Raise the limit of Orders or narrow it, then merge again.',
        );
    });
});

describe('planMergeSourceTotalLegs', () => {
    const columnTotals: Record<string, MergeColumnTotal> = {
        orders_orders_count: { from: 'mergedRows', aggregation: 'sum' },
        payments_payments_unique: {
            from: 'sourceQuery',
            sourceId: 'payments',
            sourceFieldId: 'payments_unique',
            sourceLabel: 'Payments',
        },
        payments_payments_average: {
            from: 'sourceQuery',
            sourceId: 'payments',
            sourceFieldId: 'payments_average',
            sourceLabel: 'Payments',
        },
    };
    const payments = {
        id: 'payments',
        metricQuery: {
            ...sourceQuery(['payments_unique', 'payments_average'], ['ratio']),
            exploreName: 'payments',
            sorts: [{ fieldId: 'orders_month', descending: true }],
        },
    };

    it('collapses a source to one row carrying only the metrics its columns need', () => {
        const legs = planMergeSourceTotalLegs({
            mergeQuery: {
                ...mergeQuery,
                sources: [mergeQuery.sources[0], payments],
            },
            columnTotals,
        });

        expect(legs).toHaveLength(1);
        const [leg] = legs;
        expect(leg.sourceId).toBe('payments');
        expect(leg.nodeId).toBe('source_total_1');
        expect(leg.label).toBe('Payments total');
        expect(leg.columns).toEqual([
            {
                fieldId: 'payments_payments_unique',
                sourceFieldId: 'payments_unique',
            },
            {
                fieldId: 'payments_payments_average',
                sourceFieldId: 'payments_average',
            },
        ]);
        expect(leg.node).toMatchObject({
            nodeId: 'source_total_1',
            exploreName: 'payments',
            dimensions: [],
            metrics: ['payments_unique', 'payments_average'],
            sorts: [],
            limit: 1,
            tableCalculations: [],
        });
    });

    it('plans no leg for a source none of whose columns total from it', () => {
        expect(
            planMergeSourceTotalLegs({
                mergeQuery,
                columnTotals: {
                    orders_orders_count: columnTotals.orders_orders_count,
                },
            }),
        ).toEqual([]);
    });
});

describe('withBareCalculationItems', () => {
    test('drops the merged table label from calculations only', () => {
        const item = (name: string) =>
            ({
                table: 'merge',
                tableLabel: 'Merged',
                name,
                label: name,
                fieldType: FieldType.METRIC,
            }) as unknown as ItemsMap[string];
        const items = withBareCalculationItems(
            { merge_month: item('month'), merge_rate: item('rate') },
            {
                tableCalculations: [
                    { name: 'rate', displayName: 'Rate', sql: '' },
                ],
            },
        );
        expect(getItemLabel(items.merge_rate)).toBe('rate');
        expect(getItemLabel(items.merge_month)).toBe('Merged month');
    });
});
