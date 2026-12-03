import {
    DimensionType,
    FieldType,
    FilterOperator,
    UnitOfTime,
    type DashboardFilterRule,
    type DashboardFilters,
    type DashboardViewFilter,
    type FilterableDimension,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    describeDashboardFilters,
    describeFilterOptions,
    planDashboardViewFilters,
} from './dashboardViewFilters';

const rule = (
    fieldId: string,
    overrides: Partial<DashboardFilterRule> = {},
): DashboardFilterRule => ({
    id: `filter-${fieldId}`,
    label: undefined,
    operator: FilterOperator.EQUALS,
    target: { fieldId, tableName: 'orders' },
    values: ['2026-01-01'],
    ...overrides,
});

const filters = (dimensions: DashboardFilterRule[]): DashboardFilters => ({
    dimensions,
    metrics: [],
    tableCalculations: [],
});

const statusField: FilterableDimension = {
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    name: 'status',
    label: 'Status',
    table: 'orders',
    tableLabel: 'Orders',
    sql: '${TABLE}.status',
    hidden: false,
};

const request = (
    fieldId: string,
    overrides: Partial<DashboardViewFilter> = {},
): DashboardViewFilter => ({
    fieldId,
    operator: FilterOperator.EQUALS,
    values: ['2026-02-01'],
    settings: null,
    ...overrides,
});

const plan = (
    requested: DashboardViewFilter[],
    overrides: Partial<Parameters<typeof planDashboardViewFilters>[0]> = {},
) =>
    planDashboardViewFilters({
        requested,
        savedFilters: filters([rule('orders_order_date_month')]),
        temporaryFilters: filters([]),
        fieldsById: { orders_status: statusField },
        fieldsByTileUuid: {},
        activeTabUuid: undefined,
        hasTabs: false,
        ...overrides,
    });

describe('planDashboardViewFilters', () => {
    it("changes a filter the dashboard already has, keeping it the dashboard's own", () => {
        const result = plan([request('orders_order_date_month')]);

        expect(result).toEqual({
            ok: true,
            additions: [],
            updates: [
                {
                    index: 0,
                    isTemporary: false,
                    filter: expect.objectContaining({
                        id: 'filter-orders_order_date_month',
                        values: ['2026-02-01'],
                        disabled: false,
                    }),
                },
            ],
        });
    });

    it('adds a filter for this view when the dashboard has none on the field', () => {
        const result = plan([
            request('orders_status', { values: ['completed'] }),
        ]);

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.updates).toEqual([]);
        expect(result.additions).toEqual([
            expect.objectContaining({
                target: expect.objectContaining({
                    fieldId: 'orders_status',
                    tableName: 'orders',
                }),
                values: ['completed'],
                disabled: false,
            }),
        ]);
    });

    it('changes a view filter the viewer already added instead of adding a second one', () => {
        const result = plan(
            [request('orders_status', { values: ['shipped'] })],
            { temporaryFilters: filters([rule('orders_status')]) },
        );

        expect(result).toEqual({
            ok: true,
            additions: [],
            updates: [expect.objectContaining({ index: 0, isTemporary: true })],
        });
    });

    it('carries the unit of a relative date filter', () => {
        const result = plan([
            request('orders_order_date_month', {
                operator: FilterOperator.IN_THE_PAST,
                values: [3],
                settings: { unitOfTime: UnitOfTime.months, completed: true },
            }),
        ]);

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.updates[0].filter).toMatchObject({
            operator: FilterOperator.IN_THE_PAST,
            values: [3],
            settings: { unitOfTime: UnitOfTime.months, completed: true },
        });
    });

    it('refuses a filter the editor locked', () => {
        const result = plan([request('orders_order_date_month')], {
            savedFilters: filters([
                rule('orders_order_date_month', {
                    lockedTabUuids: ['dashboard-1'],
                }),
            ]),
        });

        expect(result).toEqual({
            ok: false,
            error: expect.stringContaining('locked'),
        });
    });

    it('applies nothing when one of the fields cannot be filtered here', () => {
        const result = plan([
            request('orders_order_date_month'),
            request('customers_first_name'),
        ]);

        expect(result).toEqual({
            ok: false,
            error: expect.stringContaining('customers_first_name'),
        });
    });
});

describe('describeFilterOptions', () => {
    it("names the dashboard's filters and the other fields that can be filtered", () => {
        const text = describeFilterOptions(
            filters([
                rule('orders_order_date_month', {
                    label: 'Visit month',
                    disabled: true,
                    values: [],
                }),
            ]),
            filters([]),
            {
                orders_status: statusField,
                orders_order_date_month: statusField,
            },
        );

        expect(text).toContain(
            '- Visit month (orders_order_date_month) not set',
        );
        expect(text).toContain(
            'Other fields that can be filtered here: orders_status',
        );
    });

    it('says so when the dashboard has no filters of its own', () => {
        expect(
            describeFilterOptions(filters([]), filters([]), {
                orders_status: statusField,
            }),
        ).toContain('This dashboard has no filters of its own.');
    });
});

describe('describeDashboardFilters', () => {
    it("lists the dashboard's filters and the viewer's own", () => {
        const text = describeDashboardFilters(
            filters([rule('orders_order_date_month', { label: 'Month' })]),
            filters([rule('orders_status', { values: ['completed'] })]),
        );

        expect(text).toContain(
            '- Month (orders_order_date_month) equals ["2026-01-01"]',
        );
        expect(text).toContain('- orders_status equals ["completed"]');
    });

    it('says a filter waiting for a value is not set', () => {
        const text = describeDashboardFilters(
            filters([rule('orders_status', { disabled: true, values: [] })]),
            filters([]),
        );

        expect(text).toContain('- orders_status not set');
    });

    it('treats a filter with no values as not set', () => {
        const text = describeDashboardFilters(
            filters([rule('orders_status', { values: [] })]),
            filters([]),
        );

        expect(text).toContain('- orders_status not set');
    });

    it('says so when nothing is filtered', () => {
        expect(describeDashboardFilters(filters([]), filters([]))).toBe(
            'No filters are in effect on the dashboard.',
        );
    });
});
