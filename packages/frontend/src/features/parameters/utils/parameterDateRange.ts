import {
    DimensionType,
    FieldType,
    FilterOperator,
    getFilterRuleFromFieldWithDefaultValue,
    isDateRangeParameterValue,
    isValidParameterValueForDefinition,
    UnitOfTime,
    type DateFilterRule,
    type DateRangeParameterValue,
    type FilterableItem,
} from '@lightdash/common';

export const DATE_RANGE_OPERATORS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_NEXT,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
] as const;

// The date filter's inputs take a field; a range parameter is a date with no table
export const DATE_RANGE_FIELD: FilterableItem = {
    fieldType: FieldType.DIMENSION,
    type: DimensionType.DATE,
    name: 'date_range',
    table: 'parameters',
    label: 'Date range',
    tableLabel: 'Parameters',
    sql: '',
    hidden: false,
};

export const getRuleFromDateRangeValue = (
    paramKey: string,
    value: DateRangeParameterValue,
): DateFilterRule => ({
    id: paramKey,
    target: { fieldId: paramKey },
    operator: value.operator,
    values: value.values,
    settings: value.settings ?? undefined,
});

/** A new rule for an operator, with the date filter's defaults (a custom range starts and ends today) */
export const getDateRangeRuleForOperator = (
    paramKey: string,
    operator: FilterOperator,
): DateFilterRule => {
    const rule: DateFilterRule = getFilterRuleFromFieldWithDefaultValue(
        DATE_RANGE_FIELD,
        { id: paramKey, target: { fieldId: paramKey }, operator, values: [] },
        [],
    );
    if (operator === FilterOperator.IN_BETWEEN) {
        return { ...rule, values: [rule.values?.[0], rule.values?.[0]] };
    }
    if (operator === FilterOperator.IN_THE_CURRENT) {
        return {
            ...rule,
            settings: { unitOfTime: UnitOfTime.weeks, completed: false },
        };
    }
    return rule;
};

/** The rule as a range value; null while it is incomplete or outside what a range takes */
export const getDateRangeValueFromRule = (
    rule: DateFilterRule,
): DateRangeParameterValue | null => {
    const unitOfTime = rule.settings?.unitOfTime;
    const candidate: unknown =
        rule.operator === FilterOperator.IN_BETWEEN
            ? { operator: rule.operator, values: rule.values, settings: null }
            : {
                  operator: rule.operator,
                  values: rule.values,
                  settings:
                      rule.operator === FilterOperator.IN_THE_CURRENT
                          ? { unitOfTime }
                          : {
                                unitOfTime,
                                completed: !!rule.settings?.completed,
                            },
              };
    return isValidParameterValueForDefinition(
        { label: '', type: 'date_range' },
        candidate,
    ) && isDateRangeParameterValue(candidate)
        ? candidate
        : null;
};
