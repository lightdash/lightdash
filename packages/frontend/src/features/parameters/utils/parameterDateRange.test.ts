import {
    FilterOperator,
    UnitOfTime,
    type DateRangeParameterValue,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    getDateRangeRuleForOperator,
    getDateRangeValueFromRule,
    getRuleFromDateRangeValue,
} from './parameterDateRange';

describe('date range rule adapter', () => {
    it.each<DateRangeParameterValue>([
        {
            operator: FilterOperator.IN_THE_PAST,
            values: [14],
            settings: { unitOfTime: UnitOfTime.days, completed: false },
        },
        {
            operator: FilterOperator.IN_THE_NEXT,
            values: [2],
            settings: { unitOfTime: UnitOfTime.weeks, completed: true },
        },
        {
            operator: FilterOperator.IN_THE_CURRENT,
            values: [1],
            settings: { unitOfTime: UnitOfTime.quarters },
        },
        {
            operator: FilterOperator.IN_BETWEEN,
            values: ['2026-01-01', '2026-03-31'],
            settings: null,
        },
    ])('round-trips $operator', (value) => {
        expect(
            getDateRangeValueFromRule(getRuleFromDateRangeValue('p', value)),
        ).toEqual(value);
    });

    it('gives every operator a complete rule to start from', () => {
        [
            FilterOperator.IN_THE_PAST,
            FilterOperator.IN_THE_NEXT,
            FilterOperator.IN_THE_CURRENT,
            FilterOperator.IN_BETWEEN,
        ].forEach((operator) => {
            const value = getDateRangeValueFromRule(
                getDateRangeRuleForOperator('p', operator),
            );
            expect(value?.operator).toBe(operator);
        });
        expect(
            getDateRangeValueFromRule(
                getDateRangeRuleForOperator('p', FilterOperator.IN_THE_CURRENT),
            )?.settings,
        ).toEqual({ unitOfTime: UnitOfTime.weeks });
    });

    it('returns null while the count is empty, zero or the dates are reversed', () => {
        const past = getRuleFromDateRangeValue('p', {
            operator: FilterOperator.IN_THE_PAST,
            values: [14],
            settings: { unitOfTime: UnitOfTime.days, completed: false },
        });
        expect(getDateRangeValueFromRule({ ...past, values: [] })).toBeNull();
        expect(getDateRangeValueFromRule({ ...past, values: [0] })).toBeNull();
        expect(
            getDateRangeValueFromRule({
                ...past,
                operator: FilterOperator.IN_BETWEEN,
                values: ['2026-02-01', '2026-01-01'],
            }),
        ).toBeNull();
    });
});
