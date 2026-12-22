import {
    FilterInteractivityValues,
    FilterOperator,
    type DashboardDAO,
    type DashboardFilterInteractivityOptions,
    type DashboardFilterRule,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { getEffectiveEmbedDashboardFilters } from './embedDashboardFilters';

const rule = (
    id: string,
    fieldId: string,
    values: string[],
    extra: Partial<DashboardFilterRule> = {},
): DashboardFilterRule => ({
    id,
    target: { fieldId, tableName: 'orders' },
    operator: FilterOperator.EQUALS,
    values,
    label: undefined,
    ...extra,
});

const allowedDimension = rule('allowed', 'orders_status', ['shipped']);
const restrictedDimension = rule('restricted', 'orders_customer', ['acme']);
const restrictedMetric = rule('restricted-metric', 'orders_total', ['100']);
const allowedMetric = rule('allowed-metric', 'orders_count', ['5']);

const dashboard: Pick<DashboardDAO, 'filters' | 'tiles' | 'tabs'> = {
    filters: {
        dimensions: [allowedDimension, restrictedDimension],
        metrics: [allowedMetric, restrictedMetric],
        tableCalculations: [],
    },
    tiles: [{ uuid: 'tile-uuid' }] as DashboardDAO['tiles'],
    tabs: [],
};

const some: DashboardFilterInteractivityOptions = {
    enabled: FilterInteractivityValues.some,
    allowedFilters: [allowedDimension.id, allowedMetric.id],
};

const idsOf = (rules: DashboardFilterRule[]) => rules.map(({ id }) => id);

describe('getEffectiveEmbedDashboardFilters', () => {
    describe("with 'some' filter interactivity", () => {
        it('applies an override of an allowed filter', () => {
            const changed = { ...allowedDimension, values: ['pending'] };
            const { filters } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                {
                    dimensions: [changed, restrictedDimension],
                    metrics: [allowedMetric, restrictedMetric],
                    tableCalculations: [],
                },
            );
            expect(filters.dimensions).toContainEqual(changed);
            expect(filters.dimensions).not.toContainEqual(allowedDimension);
        });

        it('ignores an override of a filter outside allowedFilters', () => {
            const { filters, droppedCount } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                {
                    dimensions: [
                        allowedDimension,
                        { ...restrictedDimension, values: ['other-customer'] },
                    ],
                    metrics: [
                        allowedMetric,
                        { ...restrictedMetric, disabled: true },
                    ],
                    tableCalculations: [],
                },
            );
            expect(filters.dimensions).toContainEqual(restrictedDimension);
            expect(filters.metrics).toContainEqual(restrictedMetric);
            expect(idsOf(filters.dimensions)).toEqual([
                restrictedDimension.id,
                allowedDimension.id,
            ]);
            expect(idsOf(filters.metrics)).toEqual([
                restrictedMetric.id,
                allowedMetric.id,
            ]);
            expect(droppedCount).toBe(2);
        });

        it('keeps a filter outside allowedFilters that the request omits', () => {
            const { filters } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                {
                    dimensions: [allowedDimension],
                    metrics: [],
                    tableCalculations: [],
                },
            );
            expect(idsOf(filters.dimensions)).toEqual([
                restrictedDimension.id,
                allowedDimension.id,
            ]);
            expect(idsOf(filters.metrics)).toEqual([restrictedMetric.id]);
        });

        it('lets the request remove an allowed filter', () => {
            const { filters } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                { dimensions: [], metrics: [], tableCalculations: [] },
            );
            expect(idsOf(filters.dimensions)).toEqual([restrictedDimension.id]);
        });

        it('adds a new filter on top of the restricted ones', () => {
            const added = rule('added', 'orders_customer', ['globex']);
            const { filters } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                {
                    dimensions: [added],
                    metrics: [],
                    tableCalculations: [],
                },
            );
            expect(idsOf(filters.dimensions)).toEqual([
                restrictedDimension.id,
                added.id,
            ]);
        });

        it('keeps a locked filter outside allowedFilters once', () => {
            const lockedRestricted = {
                ...restrictedDimension,
                lockedTabUuids: ['dashboard-uuid'],
            };
            const { filters } = getEffectiveEmbedDashboardFilters(
                {
                    ...dashboard,
                    filters: {
                        ...dashboard.filters,
                        dimensions: [allowedDimension, lockedRestricted],
                    },
                },
                'tile-uuid',
                some,
                {
                    dimensions: [{ ...lockedRestricted, values: ['other'] }],
                    metrics: [],
                    tableCalculations: [],
                },
            );
            expect(filters.dimensions).toEqual([lockedRestricted]);
        });
    });

    it("lets 'all' interactivity override any unlocked filter", () => {
        const changed = { ...restrictedDimension, values: ['other-customer'] };
        const { filters } = getEffectiveEmbedDashboardFilters(
            dashboard,
            'tile-uuid',
            { enabled: FilterInteractivityValues.all },
            { dimensions: [changed], metrics: [], tableCalculations: [] },
        );
        expect(filters.dimensions).toEqual([changed]);
    });

    it("runs the saved filters with 'none' interactivity", () => {
        const { filters } = getEffectiveEmbedDashboardFilters(
            dashboard,
            'tile-uuid',
            { enabled: FilterInteractivityValues.none },
            { dimensions: [], metrics: [], tableCalculations: [] },
        );
        expect(filters).toEqual(dashboard.filters);
    });
});
