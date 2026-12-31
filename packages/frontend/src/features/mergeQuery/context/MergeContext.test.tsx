import {
    ChartType,
    CustomFormatType,
    CustomDimensionType,
    DimensionType,
    FieldType,
    FilterOperator,
    MergeJoinType,
    MetricType,
    type AdditionalMetric,
    MergeQueryErrorKind,
    QueryHistoryStatus,
    type ApiError,
    type ApiExecuteAsyncMergeQueryResults,
    type CustomSqlDimension,
    type ItemsMap,
    type MergeQuery,
    type SavedChartDAO,
} from '@lightdash/common';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useEffect, useRef, type PropsWithChildren } from 'react';
import { PRIMARY_SOURCE_ID } from '../constants';
import { getMergeSourceNames } from '../utils/getMergeSourceNames';
import { MergeProvider } from './MergeContext';
import { MERGE_URL_PARAM, serializeMergeState } from './mergeUrlState';
import { useMerge } from './useMerge';

const setSearchParams = vi.fn();
const {
    executeMergeQuery,
    executeSavedMergeQuery,
    pollForResults,
    searchParams,
} = vi.hoisted(() => ({
    executeMergeQuery: vi.fn(),
    executeSavedMergeQuery: vi.fn(),
    pollForResults: vi.fn(),
    searchParams: new URLSearchParams(),
}));

vi.mock('react-router', () => ({
    useParams: () => ({ projectUuid: 'project-uuid' }),
    useSearchParams: () => [searchParams, setSearchParams],
}));

vi.mock('../hooks/useCanAuthorMerge', () => ({
    useCanAuthorMerge: () => true,
}));
vi.mock('../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project-uuid',
}));

vi.mock('../../../hooks/useQueryResults', () => ({
    useInfiniteQueryResults: () => ({
        data: undefined,
        error: null,
        isFetching: false,
    }),
}));

vi.mock('../../queryRunner/executeQuery', () => ({ pollForResults }));

vi.mock('../hooks/useMergeQuery', () => ({
    executeMergeQuery,
    executeSavedMergeQuery,
}));

const mergeQuery: MergeQuery = {
    sources: [],
    joinKey: [],
    joinType: MergeJoinType.FULL,
    tableCalculations: [],
    limit: 500,
};

const fields: ItemsMap = {
    merge_month: {
        fieldType: FieldType.DIMENSION,
        type: DimensionType.DATE,
        name: 'month',
        label: 'Month',
        table: 'merge',
        tableLabel: 'Merged result',
        sql: '${TABLE}.month',
        hidden: false,
    },
    merge_status: {
        fieldType: FieldType.DIMENSION,
        type: DimensionType.STRING,
        name: 'status',
        label: 'Status',
        table: 'merge',
        tableLabel: 'Merged result',
        sql: '${TABLE}.status',
        hidden: false,
    },
    orders_total: {
        fieldType: FieldType.METRIC,
        type: MetricType.SUM,
        name: 'total',
        label: 'Total',
        table: 'orders',
        tableLabel: 'Orders',
        sql: '${TABLE}.total',
        hidden: false,
    },
};

const startedResult = (
    queryUuid: string,
): ApiExecuteAsyncMergeQueryResults => ({
    outcome: 'started',
    parameterReferences: [],
    fieldOrigins: {},
    query: {
        queryUuid,
        cacheMetadata: { cacheHit: false },
        parameterReferences: [],
        usedParametersValues: {},
        resolvedTimezone: null,
        metricQuery: {
            exploreName: 'merge',
            dimensions: ['merge_month', 'merge_status'],
            metrics: ['orders_total'],
            filters: {},
            sorts: [],
            limit: 500,
            tableCalculations: [],
            additionalMetrics: [],
        },
        fields,
        warnings: [],
    },
});

const wrapper = ({ children }: PropsWithChildren) => (
    <MergeProvider>{children}</MergeProvider>
);

describe('MergeProvider', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        searchParams.delete(MERGE_URL_PARAM);
    });

    it('stops waiting for a restored merge once it is refused before execution', () => {
        searchParams.set(
            MERGE_URL_PARAM,
            serializeMergeState({
                focus: { kind: 'join' },
                primarySourceName: null,
                additionalSources: [
                    {
                        id: 'b',
                        exploreName: 'payments',
                        dimensions: [
                            'orders_status',
                            'payments_payment_method',
                        ],
                        metrics: ['payments_total_revenue'],
                        filters: {},
                    },
                ],
                joinParts: [
                    {
                        fieldIdBySourceId: {
                            [PRIMARY_SOURCE_ID]: 'orders_status',
                            b: 'orders_status',
                        },
                    },
                ],
                joinType: MergeJoinType.FULL,
                repeatValuesSourceIds: [],
                tableCalculations: [],
            }),
        );
        const { result } = renderHook(() => useMerge(), { wrapper });
        expect(result.current.wasRestored).toBe(true);

        act(() => result.current.refuseRestoredRun());

        expect(result.current.wasRestored).toBe(false);
        expect(result.current.isRunning).toBe(false);
        expect(result.current.mergeResults).toBeNull();
        expect(result.current.runErrors).toEqual([]);
        expect(result.current.runError).toBeNull();
        expect(executeMergeQuery).not.toHaveBeenCalled();
    });

    it('keeps replacing the Explorer query through a re-run and a refusal, until the merge is removed', async () => {
        executeMergeQuery.mockResolvedValueOnce(startedResult('first'));
        const { result } = renderHook(() => useMerge(), { wrapper });
        expect(result.current.replacesQuery).toBe(false);

        act(() => result.current.run(mergeQuery));
        await waitFor(() =>
            expect(result.current.mergeResults?.queryUuid).toBe('first'),
        );
        expect(result.current.replacesQuery).toBe(true);

        // A re-run clears the results while it waits; the Explorer's own
        // query must not wake up in the gap, its sorts may name merged fields
        let resolveRerun: (
            value: ApiExecuteAsyncMergeQueryResults,
        ) => void = () => {};
        executeMergeQuery.mockReturnValueOnce(
            new Promise<ApiExecuteAsyncMergeQueryResults>((resolve) => {
                resolveRerun = resolve;
            }),
        );
        act(() => result.current.run(mergeQuery));
        expect(result.current.mergeResults).toBeNull();
        expect(result.current.replacesQuery).toBe(true);

        await act(async () => {
            resolveRerun({
                outcome: 'refused',
                errors: [
                    {
                        kind: MergeQueryErrorKind.FAN_OUT,
                        sourceId: 'b',
                        fieldIds: [],
                        message: 'Fan-out',
                    },
                ],
                parameterReferences: [],
                fieldOrigins: {},
            });
        });
        await waitFor(() => expect(result.current.runErrors).toHaveLength(1));
        expect(result.current.replacesQuery).toBe(true);

        act(() => result.current.removeSource('b'));
        expect(result.current.replacesQuery).toBe(false);
    });

    it('publishes join type changes immediately', () => {
        const { result } = renderHook(() => useMerge(), { wrapper });

        expect(result.current.joinType).toBe(MergeJoinType.FULL);

        act(() => result.current.setJoinType(MergeJoinType.LEFT));

        expect(result.current.joinType).toBe(MergeJoinType.LEFT);
    });

    it('owns merge-level table calculations independently of either source', () => {
        const { result } = renderHook(() => useMerge(), { wrapper });
        const calculation = {
            name: 'ratio',
            displayName: 'Ratio',
            sql: '',
            formula: '=a_total / b_total',
        };

        act(() => result.current.addTableCalculation(calculation));
        expect(result.current.tableCalculations).toEqual([calculation]);

        act(() =>
            result.current.updateTableCalculation('ratio', {
                ...calculation,
                displayName: 'Conversion rate',
            }),
        );
        expect(result.current.tableCalculations[0].displayName).toBe(
            'Conversion rate',
        );

        act(() => result.current.removeTableCalculation('ratio'));
        expect(result.current.tableCalculations).toEqual([]);
    });

    it('adds, deselects, and removes source fields without orphaning join state', () => {
        const { result } = renderHook(() => useMerge(), { wrapper });

        act(() => result.current.addSource('b'));
        act(() => result.current.setSourceExplore('b', 'payments', {}));
        act(() => {
            result.current.toggleSourceField('b', 'orders_status', true);
            result.current.toggleSourceField(
                'b',
                'payments_unique_payment_count',
                false,
            );
            result.current.setJoinField(0, 'b', 'orders_status');
        });

        expect(result.current.additionalSources[0]).toMatchObject({
            id: 'b',
            exploreName: 'payments',
            dimensions: ['orders_status'],
            metrics: ['payments_unique_payment_count'],
        });
        expect(result.current.joinParts[0].fieldIdBySourceId.b).toBe(
            'orders_status',
        );

        act(() =>
            result.current.toggleSourceField(
                'b',
                'payments_unique_payment_count',
                false,
            ),
        );
        expect(result.current.additionalSources[0].metrics).toEqual([]);

        act(() => result.current.removeSource('b'));
        expect(result.current.isMerging).toBe(false);
        expect(result.current.additionalSources).toEqual([]);
        expect(
            result.current.joinParts[0].fieldIdBySourceId,
        ).not.toHaveProperty('b');
    });

    it('adds a custom metric to its source query and selects it', () => {
        const { result } = renderHook(() => useMerge(), { wrapper });
        const metric = {
            name: 'amount_sum',
            label: 'Sum of amount',
            table: 'payments',
            sql: '${TABLE}.amount',
            type: MetricType.SUM,
            baseDimensionName: 'amount',
        };

        act(() => result.current.addSource('b'));
        act(() => result.current.setSourceExplore('b', 'payments', {}));
        act(() => result.current.addSourceAdditionalMetric('b', metric));
        act(() => result.current.addSourceAdditionalMetric('b', metric));

        expect(result.current.additionalSources[0]).toMatchObject({
            id: 'b',
            exploreName: 'payments',
            additionalMetrics: [metric],
            metrics: ['payments_amount_sum'],
        });
    });

    it('adds a custom dimension to its source query and selects it', () => {
        const { result } = renderHook(() => useMerge(), { wrapper });
        const customDimension: CustomSqlDimension = {
            id: 'amount_size',
            name: 'Amount size',
            table: 'payments',
            type: CustomDimensionType.SQL,
            sql: '${payments.amount}',
            dimensionType: DimensionType.STRING,
        };

        act(() => result.current.addSource('b'));
        act(() => result.current.addSource('c'));
        act(() => result.current.setSourceExplore('b', 'payments', {}));
        act(() =>
            result.current.addSourceCustomDimension('b', customDimension),
        );
        act(() =>
            result.current.addSourceCustomDimension('b', customDimension),
        );

        expect(result.current.additionalSources[0]).toMatchObject({
            id: 'b',
            customDimensions: [customDimension],
            dimensions: ['amount_size'],
        });
        expect(result.current.additionalSources[1].dimensions).toEqual([]);
    });

    describe('source custom metrics', () => {
        const metric: AdditionalMetric = {
            uuid: 'total-uuid',
            name: 'total',
            label: 'Total',
            table: 'payments',
            sql: '1',
            type: MetricType.SUM,
        };
        const rule = {
            id: 'total-rule',
            target: { fieldId: 'payments_total' },
            operator: FilterOperator.EQUALS,
            values: [1],
        };
        const keep = {
            ...rule,
            id: 'keep',
            target: { fieldId: 'payments_count' },
        };
        const format = { formatOptions: { type: CustomFormatType.PERCENT } };
        const calculation = {
            name: 'ratio',
            displayName: 'Ratio',
            sql: '${payments_2.payments_total}',
        };
        const setup = (selected: boolean) => {
            const source = {
                exploreName: 'payments',
                metrics: selected
                    ? ['payments_total', 'payments_count']
                    : ['payments_count'],
                dimensions: [],
                additionalMetrics: [metric],
                metricOverrides: {
                    payments_total: format,
                    payments_count: {},
                },
                filters: {
                    metrics: {
                        id: 'root',
                        and: [keep, { id: 'nested', or: [rule] }],
                    },
                },
            };
            searchParams.set(
                MERGE_URL_PARAM,
                serializeMergeState({
                    focus: { kind: 'source', sourceId: 'b' },
                    primarySourceName: 'orders',
                    additionalSources: [
                        { ...source, id: 'b', name: 'payments_2' },
                        { ...source, id: 'c', name: 'payments' },
                    ],
                    joinParts: [
                        { fieldIdBySourceId: { a: 'day', b: 'day', c: 'day' } },
                    ],
                    joinType: MergeJoinType.FULL,
                    repeatValuesSourceIds: [],
                    tableCalculations: [calculation],
                }),
            );
            return renderHook(() => useMerge(), { wrapper }).result;
        };

        it.each([true, false])(
            'moves references on edit with selected=%s',
            (selected) => {
                const result = setup(selected);
                const [owner, neighbor] = result.current.additionalSources;
                const updated = { ...metric, name: 'net', table: 'orders' };

                act(() =>
                    result.current.updateSourceAdditionalMetric(
                        'b',
                        updated,
                        'payments_total',
                    ),
                );

                expect(result.current.additionalSources).toEqual([
                    {
                        ...owner,
                        additionalMetrics: [updated],
                        metrics: selected
                            ? ['orders_net', 'payments_count']
                            : ['payments_count'],
                        metricOverrides: {
                            orders_net: format,
                            payments_count: {},
                        },
                        filters: {
                            metrics: {
                                id: 'root',
                                and: [
                                    keep,
                                    {
                                        id: 'nested',
                                        or: [
                                            {
                                                ...rule,
                                                target: {
                                                    fieldId: 'orders_net',
                                                },
                                            },
                                        ],
                                    },
                                ],
                            },
                        },
                    },
                    neighbor,
                ]);
                expect(
                    result.current.additionalSources[1].filters.metrics,
                ).toEqual({
                    id: 'root',
                    and: [keep, { id: 'nested', or: [rule] }],
                });
            },
        );

        it.each([null, undefined])(
            'edits only the matching legacy metric with uuid=%s',
            (uuid) => {
                const { result } = renderHook(() => useMerge(), { wrapper });
                const original = { ...metric, uuid };
                const other = { ...original, name: 'other' };
                act(() => result.current.addSource('b'));
                act(() => {
                    result.current.addSourceAdditionalMetric('b', original);
                    result.current.addSourceAdditionalMetric('b', other);
                });
                const edited = { ...original, name: 'net' };

                act(() =>
                    result.current.updateSourceAdditionalMetric(
                        'b',
                        edited,
                        'payments_total',
                    ),
                );

                expect(result.current.additionalSources[0]).toMatchObject({
                    additionalMetrics: [edited, other],
                    metrics: ['payments_net', 'payments_other'],
                });
            },
        );

        it.each([true, false])(
            'cleans up only the owner on delete with selected=%s',
            (selected) => {
                const result = setup(selected);
                const [owner, neighbor] = result.current.additionalSources;

                act(() =>
                    result.current.removeSourceAdditionalMetric(
                        'b',
                        'payments_total',
                    ),
                );

                expect(result.current.additionalSources).toEqual([
                    {
                        ...owner,
                        additionalMetrics: [],
                        metrics: ['payments_count'],
                        metricOverrides: { payments_count: {} },
                        filters: { metrics: { id: 'root', and: [keep] } },
                    },
                    neighbor,
                ]);
                expect(result.current.tableCalculations).toEqual([calculation]);
            },
        );
    });

    describe('source custom dimensions', () => {
        const dimension: CustomSqlDimension = {
            id: 'size',
            name: 'Size',
            table: 'payments',
            type: CustomDimensionType.SQL,
            sql: '1',
            dimensionType: DimensionType.STRING,
        };
        const other = { ...dimension, id: 'other', name: 'Other' };
        const rule = {
            id: 'size-rule',
            target: { fieldId: 'size' },
            operator: FilterOperator.EQUALS,
            values: ['1'],
        };
        const keep = { ...rule, id: 'keep', target: { fieldId: 'other' } };
        const setup = (selected: boolean) => {
            const source = {
                exploreName: 'payments',
                customDimensions: [dimension, other],
                dimensions: selected ? ['size', 'other'] : ['other'],
                metrics: [],
                dimensionOverrides: { size: {}, other: {} },
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [keep, { id: 'nested', or: [rule] }],
                    },
                },
            };
            searchParams.set(
                MERGE_URL_PARAM,
                serializeMergeState({
                    focus: { kind: 'join' },
                    primarySourceName: null,
                    additionalSources: [
                        { ...source, id: 'b' },
                        { ...source, id: 'c' },
                    ],
                    joinParts: [
                        {
                            name: 'key',
                            fieldIdBySourceId: {
                                a: 'size',
                                b: 'size',
                                c: 'size',
                            },
                        },
                        {
                            name: 'second',
                            fieldIdBySourceId: {
                                a: 'other',
                                b: 'other',
                                c: 'other',
                            },
                        },
                    ],
                    joinType: MergeJoinType.FULL,
                    repeatValuesSourceIds: ['b'],
                    tableCalculations: [
                        {
                            name: 'ratio',
                            displayName: 'Ratio',
                            sql: '',
                            formula: '=b_size / c_size',
                        },
                    ],
                }),
            );
            return renderHook(() => useMerge(), { wrapper }).result;
        };

        it.each([true, false])(
            'edits in place with selected=%s',
            (selected) => {
                const result = setup(selected);
                const [owner, neighbor] = result.current.additionalSources;
                const updated = { ...dimension, name: 'New size', sql: '2' };
                act(() =>
                    result.current.updateSourceCustomDimension('b', updated),
                );
                expect(result.current.additionalSources).toEqual([
                    { ...owner, customDimensions: [updated, other] },
                    neighbor,
                ]);
            },
        );

        it.each([true, false])(
            'removes only the owner references with selected=%s',
            (selected) => {
                const result = setup(selected);
                const {
                    additionalSources: [owner, neighbor],
                    joinParts,
                    tableCalculations,
                } = result.current;
                act(() =>
                    result.current.removeSourceCustomDimension('b', 'size'),
                );
                expect(result.current.additionalSources).toEqual([
                    {
                        ...owner,
                        dimensions: ['other'],
                        customDimensions: [other],
                        dimensionOverrides: { other: {} },
                        filters: { dimensions: { id: 'root', and: [keep] } },
                    },
                    neighbor,
                ]);
                expect(result.current.joinParts).toEqual([
                    {
                        name: 'key',
                        fieldIdBySourceId: { a: 'size', b: false, c: 'size' },
                    },
                    joinParts[1],
                ]);
                expect(result.current.repeatValuesSourceIds).toEqual(['b']);
                expect(tableCalculations).toHaveLength(1);
                expect(result.current.tableCalculations).toEqual(
                    tableCalculations,
                );
            },
        );

        it('clears only the first source across multiple join parts', () => {
            const result = setup(true);
            act(() =>
                result.current.setJoinField(1, PRIMARY_SOURCE_ID, 'size'),
            );
            act(() =>
                result.current.removeSourceCustomDimension(
                    PRIMARY_SOURCE_ID,
                    'size',
                ),
            );
            expect(result.current.joinParts).toEqual([
                {
                    name: 'key',
                    fieldIdBySourceId: { a: false, b: 'size', c: 'size' },
                },
                {
                    name: 'second',
                    fieldIdBySourceId: { a: false, b: 'other', c: 'other' },
                },
            ]);
            act(() =>
                result.current.setJoinField(0, PRIMARY_SOURCE_ID, 'other'),
            );
            expect(result.current.joinParts[0].fieldIdBySourceId.a).toBe(
                'other',
            );
        });

        it('keeps join parts when the deleted dimension is not mapped', () => {
            const result = setup(true);
            act(() => result.current.setJoinField(1, 'b', 'size'));
            const { joinParts } = result.current;
            act(() => result.current.removeSourceCustomDimension('b', 'other'));
            expect(result.current.joinParts).toEqual(joinParts);
        });

        it('allows defaults in a merge started after the old key was deleted', () => {
            const result = setup(true);
            act(() => {
                result.current.removeSource('b');
                result.current.removeSource('c');
            });
            act(() =>
                result.current.removeSourceCustomDimension(
                    PRIMARY_SOURCE_ID,
                    'size',
                ),
            );
            act(() => result.current.addSource('b'));
            expect(result.current.joinParts[0].fieldIdBySourceId).toEqual({
                a: null,
                b: null,
            });
        });

        it('allows defaults on a replaced table or after starting a new merge', () => {
            const result = setup(true);
            act(() => result.current.removeSourceCustomDimension('b', 'size'));
            act(() =>
                result.current.removeSourceCustomDimension(
                    PRIMARY_SOURCE_ID,
                    'size',
                ),
            );
            act(() => result.current.setSourceExplore('b', 'refunds', {}));
            expect(result.current.joinParts[0].fieldIdBySourceId).toEqual({
                a: false,
                b: null,
                c: 'size',
            });
            act(() => {
                result.current.removeSource('b');
                result.current.removeSource('c');
            });
            act(() => result.current.addSource('b'));
            expect(result.current.joinParts[0].fieldIdBySourceId).toEqual({
                a: null,
                b: null,
            });
        });

        it('clears the last dimension filter', () => {
            const result = setup(false);
            act(() =>
                result.current.setSourceFilters('b', {
                    dimensions: { id: 'root', and: [rule] },
                }),
            );
            act(() => result.current.removeSourceCustomDimension('b', 'size'));
            expect(
                result.current.additionalSources[0].filters.dimensions,
            ).toBeUndefined();
        });

        it.each([
            ['missing', 'size'],
            ['b', 'model'],
        ])('ignores unknown source or definition %s/%s', (id, fieldId) => {
            const result = setup(true);
            act(() => result.current.setJoinField(0, 'b', fieldId));
            const { additionalSources, joinParts } = result.current;
            act(() =>
                result.current.updateSourceCustomDimension(id, {
                    ...dimension,
                    id: fieldId,
                    name: 'New',
                }),
            );
            act(() => result.current.removeSourceCustomDimension(id, fieldId));
            expect(result.current.additionalSources).toEqual(additionalSources);
            expect(result.current.joinParts).toEqual(joinParts);
        });
    });

    it('removes a middle source without changing the remaining keys, names or repeat flags', () => {
        const { result } = renderHook(() => useMerge(), { wrapper });
        act(() => {
            result.current.addSource('b');
            result.current.addSource('c');
            result.current.addSource('d');
        });
        act(() => {
            result.current.setSourceExplore('b', 'payments', {});
            result.current.setSourceExplore('c', 'payments', {});
            result.current.setSourceExplore('d', 'payments', {});
            result.current.setJoinField(0, 'a', 'orders_week');
            result.current.setJoinField(0, 'b', 'payments_week');
            result.current.setJoinField(0, 'c', 'payments_week');
            result.current.setJoinField(0, 'd', 'payments_week');
            result.current.setRepeatValues('b', true);
            result.current.setRepeatValues('d', true);
            result.current.addTableCalculation({
                name: 'keep_ratio',
                displayName: 'Keep ratio',
                sql: '${payments.payments_total} / ${payments_3.payments_total}',
            });
            result.current.addTableCalculation({
                name: 'remove_ratio',
                displayName: 'Remove ratio',
                sql: '${payments_2.payments_total} / ${payments.payments_total}',
            });
        });
        act(() =>
            result.current.removeSource('c', {
                a: 'orders',
                b: 'payments',
                c: 'payments_2',
                d: 'payments_3',
            }),
        );
        expect(
            result.current.additionalSources.map(({ id, name }) => ({
                id,
                name,
            })),
        ).toEqual([
            { id: 'b', name: 'payments' },
            { id: 'd', name: 'payments_3' },
        ]);
        expect(result.current.joinParts[0].fieldIdBySourceId).toEqual({
            a: 'orders_week',
            b: 'payments_week',
            d: 'payments_week',
        });
        expect(result.current.repeatValuesSourceIds).toEqual(['b', 'd']);
        expect(
            result.current.tableCalculations.map(({ name }) => name),
        ).toEqual(['keep_ratio']);
        act(() => result.current.addSource('d'));
        expect(result.current.additionalSources).toHaveLength(2);
    });

    it('drops only formula calculations that reference a removed middle source', () => {
        const { result } = renderHook(() => useMerge(), { wrapper });
        act(() => {
            result.current.addSource('b');
            result.current.addSource('c');
            result.current.addSource('d');
        });
        act(() => {
            ['b', 'c', 'd'].forEach((id) => {
                result.current.setSourceExplore(id, 'payments', {});
            });
        });
        act(() => {
            ['b', 'c', 'd'].forEach((id) => {
                result.current.toggleSourceField(id, 'payments_total', false);
            });
            result.current.addTableCalculation({
                name: 'keep_sum',
                displayName: 'Keep sum',
                sql: '',
                formula: '=payments_payments_total + payments_3_payments_total',
            });
            result.current.addTableCalculation({
                name: 'remove_sum',
                displayName: 'Remove sum',
                sql: '',
                formula: '=payments_payments_total + payments_2_payments_total',
            });
        });
        act(() =>
            result.current.removeSource('c', {
                a: 'orders',
                b: 'payments',
                c: 'payments_2',
                d: 'payments_3',
            }),
        );
        expect(
            result.current.tableCalculations.map(({ name }) => name),
        ).toEqual(['keep_sum']);
    });

    it('keeps the other sources names when a middle source changes explore', () => {
        const { result } = renderHook(() => useMerge(), { wrapper });
        const names = () =>
            getMergeSourceNames({
                tableName: 'payments',
                primarySourceName: null,
                additionalSources: result.current.additionalSources,
            }).nameByHandle;
        act(() => {
            result.current.addSource('b');
            result.current.addSource('c');
        });
        act(() => {
            result.current.setSourceExplore('b', 'payments', names());
        });
        act(() => {
            result.current.setSourceExplore('c', 'payments', names());
        });
        act(() => {
            ['b', 'c'].forEach((id) => {
                result.current.toggleSourceField(id, 'payments_total', false);
            });
            result.current.addTableCalculation({
                name: 'keep_sum',
                displayName: 'Keep sum',
                sql: '',
                formula: '=payments_payments_total + payments_3_payments_total',
            });
            result.current.addTableCalculation({
                name: 'remove_sum',
                displayName: 'Remove sum',
                sql: '',
                formula: '=payments_payments_total + payments_2_payments_total',
            });
        });
        expect(names()).toEqual({
            a: 'payments',
            b: 'payments_2',
            c: 'payments_3',
        });
        act(() => result.current.setSourceExplore('b', 'refunds', names()));
        expect(names()).toEqual({
            a: 'payments',
            b: 'refunds',
            c: 'payments_3',
        });
        expect(
            result.current.tableCalculations.map(({ name }) => name),
        ).toEqual(['keep_sum']);
    });

    it('finishes a run started on mount under StrictMode', async () => {
        executeMergeQuery.mockResolvedValueOnce(startedResult('mount-query'));
        const RunOnMount = () => {
            const merge = useMerge();
            const hasRun = useRef(false);
            useEffect(() => {
                if (hasRun.current) return;
                hasRun.current = true;
                merge.run(mergeQuery);
            }, [merge]);
            return null;
        };
        const { result } = renderHook(() => useMerge(), {
            wrapper: ({ children }: PropsWithChildren) => (
                <MergeProvider>
                    <RunOnMount />
                    {children}
                </MergeProvider>
            ),
            reactStrictMode: true,
        });

        await waitFor(() =>
            expect(result.current.mergeResults?.queryUuid).toBe('mount-query'),
        );
        expect(result.current.isRunning).toBe(false);
    });

    it('keeps the parameter values used by the merged run', async () => {
        executeMergeQuery.mockResolvedValueOnce({
            outcome: 'started',
            parameterReferences: ['customers.customer_name'],
            fieldOrigins: {},
            query: {
                queryUuid: 'merge-query-uuid',
                cacheMetadata: { cacheHit: false },
                parameterReferences: ['customers.customer_name'],
                usedParametersValues: {
                    'customers.customer_name': 'Ken',
                },
                resolvedTimezone: null,
                metricQuery: {
                    exploreName: 'orders',
                    dimensions: [],
                    metrics: [],
                    filters: {},
                    sorts: [],
                    limit: 500,
                    tableCalculations: [],
                    additionalMetrics: [],
                },
                fields: {},
                warnings: [],
            },
        } satisfies ApiExecuteAsyncMergeQueryResults);
        const { result } = renderHook(() => useMerge(), { wrapper });

        act(() =>
            result.current.run(mergeQuery, {
                'customers.customer_name': 'Ken',
            }),
        );

        await waitFor(() =>
            expect(result.current.mergeResults?.usedParametersValues).toEqual({
                'customers.customer_name': 'Ken',
            }),
        );
        expect(executeMergeQuery).toHaveBeenCalledWith(
            expect.anything(),
            'project-uuid',
            mergeQuery,
            { 'customers.customer_name': 'Ken' },
            undefined,
            undefined,
        );
    });

    it('starts an unpivoted run for the raw Results table', async () => {
        executeMergeQuery
            .mockResolvedValueOnce(startedResult('pivoted-query'))
            .mockResolvedValueOnce(startedResult('raw-query'));
        const { result } = renderHook(() => useMerge(), { wrapper });
        const savedChart = {
            chartConfig: { type: ChartType.TABLE },
            pivotConfig: { columns: ['merge_status'] },
        } satisfies Pick<SavedChartDAO, 'chartConfig' | 'pivotConfig'>;

        act(() => result.current.run(mergeQuery, undefined, savedChart));

        await waitFor(() =>
            expect(
                result.current.mergeResults?.unpivotedResults,
            ).not.toBeNull(),
        );
        expect(executeMergeQuery).toHaveBeenNthCalledWith(
            1,
            expect.anything(),
            'project-uuid',
            mergeQuery,
            undefined,
            savedChart,
            undefined,
        );
        expect(executeMergeQuery).toHaveBeenNthCalledWith(
            2,
            expect.anything(),
            'project-uuid',
            mergeQuery,
            undefined,
            undefined,
            undefined,
        );
    });

    it('keeps the pivoted chart when the raw Results query is refused', async () => {
        executeMergeQuery
            .mockResolvedValueOnce(startedResult('pivoted-query'))
            .mockResolvedValueOnce({
                outcome: 'refused',
                errors: [
                    {
                        kind: MergeQueryErrorKind.UNRESOLVED_COLUMN_TYPE,
                        sourceId: null,
                        fieldIds: ['merge_status'],
                        message: 'Could not compile raw results',
                    },
                ],
                parameterReferences: [],
                fieldOrigins: {},
            });
        const { result } = renderHook(() => useMerge(), { wrapper });
        const savedChart = {
            chartConfig: { type: ChartType.TABLE },
            pivotConfig: { columns: ['merge_status'] },
        } satisfies Pick<SavedChartDAO, 'chartConfig' | 'pivotConfig'>;

        act(() => result.current.run(mergeQuery, undefined, savedChart));

        await waitFor(() =>
            expect(result.current.mergeResults?.queryUuid).toBe(
                'pivoted-query',
            ),
        );
        expect(result.current.mergeResults?.unpivotedResults).toBeNull();
        expect(result.current.runErrors).toEqual([]);
        expect(result.current.unpivotedRunErrors).toHaveLength(1);
    });

    it('keeps the pivoted chart when the raw Results request fails', async () => {
        const rawResultsError: ApiError = {
            status: 'error',
            error: {
                name: 'NetworkError',
                statusCode: 500,
                message: 'Could not start raw results',
                data: {},
            },
        };
        executeMergeQuery
            .mockResolvedValueOnce(startedResult('pivoted-query'))
            .mockRejectedValueOnce(rawResultsError);
        const { result } = renderHook(() => useMerge(), { wrapper });
        const savedChart = {
            chartConfig: { type: ChartType.TABLE },
            pivotConfig: { columns: ['merge_status'] },
        } satisfies Pick<SavedChartDAO, 'chartConfig' | 'pivotConfig'>;

        act(() => result.current.run(mergeQuery, undefined, savedChart));

        await waitFor(() =>
            expect(result.current.mergeResults?.queryUuid).toBe(
                'pivoted-query',
            ),
        );
        expect(result.current.runError).toBeNull();
        expect(result.current.unpivotedRunError).toBe(rawResultsError);
    });

    it('names the saved chart instead of sending its merge in view mode', async () => {
        executeSavedMergeQuery
            .mockResolvedValueOnce(startedResult('pivoted-query'))
            .mockResolvedValueOnce(startedResult('raw-query'))
            .mockResolvedValueOnce(startedResult('export-query'));
        pollForResults.mockResolvedValueOnce({
            status: QueryHistoryStatus.READY,
        });
        const savedChartRun = {
            savedChartUuid: 'chart-uuid',
            includeUnpublishedDraft: false,
        };
        const { result } = renderHook(() => useMerge(), {
            wrapper: ({ children }: PropsWithChildren) => (
                <MergeProvider readOnly savedChartRun={savedChartRun}>
                    {children}
                </MergeProvider>
            ),
        });
        const savedChart = {
            chartConfig: { type: ChartType.TABLE },
            pivotConfig: { columns: ['merge_status'] },
        } satisfies Pick<SavedChartDAO, 'chartConfig' | 'pivotConfig'>;

        act(() => result.current.run(mergeQuery, { region: 'EU' }, savedChart));
        await waitFor(() =>
            expect(
                result.current.mergeResults?.unpivotedResults,
            ).not.toBeNull(),
        );
        await act(() => result.current.getDownloadQueryUuid(100));

        expect(executeMergeQuery).not.toHaveBeenCalled();
        // [run, parameters, pivotResults, csvLimit] per request
        expect(
            executeSavedMergeQuery.mock.calls.map((call) => call.slice(2)),
        ).toEqual([
            [savedChartRun, { region: 'EU' }, true, undefined],
            [savedChartRun, { region: 'EU' }, false, undefined],
            [savedChartRun, { region: 'EU' }, false, 100],
        ]);
    });

    it('hands over a download only once its query is ready', async () => {
        executeMergeQuery
            .mockResolvedValueOnce(startedResult('shown-query'))
            .mockResolvedValueOnce(startedResult('export-query'));
        let finish: (value: { status: QueryHistoryStatus }) => void = () => {};
        pollForResults.mockReturnValueOnce(
            new Promise((resolve) => {
                finish = resolve;
            }),
        );
        const { result } = renderHook(() => useMerge(), { wrapper });
        act(() => result.current.run(mergeQuery));
        await waitFor(() =>
            expect(result.current.mergeResults?.queryUuid).toBe('shown-query'),
        );
        const handedOver = vi.fn();

        const download = result.current
            .getDownloadQueryUuid(100)
            .then(handedOver);
        await waitFor(() =>
            expect(pollForResults).toHaveBeenCalledWith(
                expect.anything(),
                'project-uuid',
                'export-query',
            ),
        );
        expect(handedOver).not.toHaveBeenCalled();
        finish({ status: QueryHistoryStatus.READY });
        await download;

        expect(handedOver).toHaveBeenCalledWith('export-query');
    });

    it('refuses a download whose query failed, with its error', async () => {
        executeMergeQuery
            .mockResolvedValueOnce(startedResult('shown-query'))
            .mockResolvedValueOnce(startedResult('export-query'));
        pollForResults.mockResolvedValueOnce({
            status: QueryHistoryStatus.ERROR,
            error: 'Warehouse failed',
        });
        const { result } = renderHook(() => useMerge(), { wrapper });
        act(() => result.current.run(mergeQuery));
        await waitFor(() =>
            expect(result.current.mergeResults?.queryUuid).toBe('shown-query'),
        );

        await expect(result.current.getDownloadQueryUuid(100)).rejects.toThrow(
            'Warehouse failed',
        );
    });
});
