import {
    DashboardTileTypes,
    DimensionType,
    FieldType,
    FilterOperator,
    MetricType,
    type DashboardFilterRule,
    type DashboardTile,
} from '@lightdash/common';
import { renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type SqlChartTileMetadata } from '../../providers/Dashboard/types';
import {
    createDashboardTestStore,
    type DashboardEditTestValues,
    seedDashboardEditState,
} from '../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../testing/DashboardStoreTestProvider';
import { useAppliedTileCount } from './useAppliedTileCount';
import { useSqlColumnsByTile } from './useSqlColumnsByTile';

const mockDashboardContext = vi.hoisted(() => ({
    current: {} as Record<string, unknown>,
}));
const mockTileStatus = vi.hoisted(() => ({
    current: {} as Record<string, unknown>,
}));

vi.mock('../../providers/Dashboard/useDashboardContext', () => ({
    default: vi.fn((selector) => selector(mockDashboardContext.current)),
}));
const field = {
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    name: 'status',
    label: 'Status',
    table: 'orders',
    tableLabel: 'Orders',
    sql: '${TABLE}.status',
    hidden: false,
};
const revenue = {
    ...field,
    fieldType: FieldType.METRIC,
    type: MetricType.NUMBER,
    name: 'revenue',
    label: 'Revenue',
};

const tile = (uuid: string, type: DashboardTileTypes) =>
    ({ uuid, type }) as DashboardTile;

const rule = (target: DashboardFilterRule['target']): DashboardFilterRule => ({
    id: 'filter-1',
    label: undefined,
    operator: FilterOperator.EQUALS,
    target,
    values: [],
});

const country = { reference: 'country', type: DimensionType.STRING };
const total = { reference: 'total', type: DimensionType.NUMBER };
const city = { reference: 'city', type: DimensionType.STRING };

describe('useSqlColumnsByTile', () => {
    beforeEach(() => {
        mockDashboardContext.current = {
            dashboardTiles: [
                tile('chart', DashboardTileTypes.SAVED_CHART),
                tile('sql-1', DashboardTileTypes.SQL_CHART),
                tile('sql-2', DashboardTileTypes.SQL_CHART),
            ],
            allFilterableFieldsMap: { orders_status: field },
            allFilterableMetricsMap: { orders_revenue: revenue },
            filterableFieldsByTileUuid: { chart: [field, revenue] },
        };
        mockTileStatus.current = {
            sqlChartTilesMetadata: {
                'sql-1': { columns: [country, total] },
                'sql-2': { columns: [city] },
            },
        };
    });

    const renderWithStore = <T,>(hook: () => T) =>
        renderHook(hook, {
            wrapper: ({ children }: { children: ReactNode }) => (
                <DashboardStoreTestProvider
                    store={seedDashboardEditState(
                        createDashboardTestStore({
                            sqlChartTilesMetadata: mockTileStatus.current
                                .sqlChartTilesMetadata as Record<
                                string,
                                SqlChartTileMetadata
                            >,
                        }),
                        mockDashboardContext.current as DashboardEditTestValues,
                    )}
                >
                    {children}
                </DashboardStoreTestProvider>
            ),
        }).result.current;
    const columnsFor = (target: DashboardFilterRule['target'] | null) =>
        renderWithStore(() =>
            useSqlColumnsByTile(target === null ? null : rule(target)),
        );

    const all = { 'sql-1': [country, total], 'sql-2': [city] };

    it('maps the SQL chart tiles to every column they have, as the shipped popover does', () => {
        expect(
            columnsFor({ fieldId: 'orders_status', tableName: 'orders' }),
        ).toEqual(all);
    });

    it('does not narrow them to the type of a SQL column filter', () => {
        expect(
            columnsFor({
                fieldId: 'total',
                tableName: 'sql_chart',
                isSqlColumn: true,
                fallbackType: DimensionType.NUMBER,
            }),
        ).toEqual(all);
    });

    it('maps them for a metric filter and for a field that is gone', () => {
        expect(
            columnsFor({ fieldId: 'orders_revenue', tableName: 'orders' }),
        ).toEqual(all);
        expect(
            columnsFor({ fieldId: 'orders_gone', tableName: 'orders' }),
        ).toEqual(all);
    });

    it('leaves out columns with no usable name', () => {
        mockTileStatus.current = {
            sqlChartTilesMetadata: {
                'sql-1': { columns: [country, { type: DimensionType.STRING }] },
            },
        };
        expect(
            columnsFor({ fieldId: 'orders_status', tableName: 'orders' }),
        ).toEqual({ 'sql-1': [country], 'sql-2': [] });
    });

    describe('with a composer chart tile reporting SQL columns', () => {
        const status = { reference: 'status', type: DimensionType.STRING };
        const n = { reference: 'n', type: DimensionType.NUMBER };
        const onStatusColumn: DashboardFilterRule = {
            ...rule({ fieldId: 'orders_status', tableName: 'orders' }),
            tileTargets: {
                composer: {
                    fieldId: 'status',
                    tableName: 'mock_table',
                    isSqlColumn: true,
                },
            },
        };

        beforeEach(() => {
            mockDashboardContext.current = {
                ...mockDashboardContext.current,
                dashboardTiles: [
                    tile('chart', DashboardTileTypes.SAVED_CHART),
                    tile('composer', DashboardTileTypes.COMPOSER_CHART),
                ],
                dashboardTabs: [],
            };
            mockTileStatus.current = {
                sqlChartTilesMetadata: { composer: { columns: [status, n] } },
            };
        });

        it('maps the tile to its columns, as a SQL chart tile', () => {
            expect(
                columnsFor({ fieldId: 'orders_status', tableName: 'orders' }),
            ).toEqual({ composer: [status, n] });
        });

        it('tells a tile yet to report its columns from one that reported none', () => {
            mockTileStatus.current = { sqlChartTilesMetadata: {} };
            expect(
                columnsFor({ fieldId: 'orders_status', tableName: 'orders' }),
            ).toEqual({});
            mockTileStatus.current = {
                sqlChartTilesMetadata: { composer: { columns: [] } },
            };
            expect(
                columnsFor({ fieldId: 'orders_status', tableName: 'orders' }),
            ).toEqual({ composer: [] });
        });

        it('counts the tile a filter is mapped to by one of its columns', () => {
            expect(
                renderWithStore(() => useAppliedTileCount(onStatusColumn)),
            ).toBe(2);
        });

        it('maps a tile that also has fields, counted on its field or on a column, and waits for the fields', () => {
            mockDashboardContext.current = {
                ...mockDashboardContext.current,
                filterableFieldsByTileUuid: {
                    chart: [field],
                    composer: [field],
                },
            };
            expect(
                columnsFor({ fieldId: 'orders_status', tableName: 'orders' }),
            ).toEqual({ composer: [status, n] });
            // Auto-filtered by its field, as the server applies it
            const countFor = (
                tileTargets: DashboardFilterRule['tileTargets'],
            ) =>
                renderWithStore(() =>
                    useAppliedTileCount({
                        ...rule({
                            fieldId: 'orders_status',
                            tableName: 'orders',
                        }),
                        tileTargets,
                    }),
                );
            expect(countFor(undefined)).toBe(2);
            expect(countFor(onStatusColumn.tileTargets)).toBe(2);
            expect(countFor({ composer: false })).toBe(1);

            mockDashboardContext.current = {
                ...mockDashboardContext.current,
                filterableFieldsByTileUuid: undefined,
            };
            expect(
                columnsFor({ fieldId: 'orders_status', tableName: 'orders' }),
            ).toEqual({});
        });
    });

    it('maps nothing for a placeholder or when no control is edited', () => {
        expect(columnsFor({ fieldId: '', tableName: '' })).toEqual({});
        expect(columnsFor(null)).toEqual({});
    });
});
