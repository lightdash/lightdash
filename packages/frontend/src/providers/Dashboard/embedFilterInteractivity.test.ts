import {
    FilterInteractivityValues,
    FilterOperator,
    type DashboardFilterRule,
    type DashboardFilters,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    applyEmbedFilterInteractivity,
    getEmbedHiddenFilters,
} from './embedFilterInteractivity';

const rule = (id: string): DashboardFilterRule => ({
    id,
    target: { fieldId: `orders_${id}`, tableName: 'orders' },
    operator: FilterOperator.EQUALS,
    values: ['x'],
    label: undefined,
});

const filters: DashboardFilters = {
    dimensions: [rule('d1'), rule('d2')],
    metrics: [rule('m1'), rule('m2')],
    tableCalculations: [rule('t1'), rule('t2')],
};

const some = {
    filters,
    dashboardFiltersInteractivity: {
        enabled: FilterInteractivityValues.some,
        allowedFilters: ['d1', 'm1', 't1'],
    },
};

describe("'some' embed filter interactivity", () => {
    it('keeps only the allowed rules of every kind', () => {
        expect(applyEmbedFilterInteractivity(filters, some)).toEqual({
            dimensions: [rule('d1')],
            metrics: [rule('m1')],
            tableCalculations: [rule('t1')],
        });
    });

    it('hides the rules outside allowedFilters of every kind', () => {
        expect(getEmbedHiddenFilters(some).map(({ id }) => id)).toEqual([
            'd2',
            'm2',
            't2',
        ]);
    });
});
