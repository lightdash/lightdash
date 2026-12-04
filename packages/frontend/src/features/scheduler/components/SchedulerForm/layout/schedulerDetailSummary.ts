import {
    FilterType,
    friendlyName,
    getConditionalRuleLabel,
    getFilterRules,
    isChartScheduler,
    isDashboardScheduler,
    isEmptyDashboardFilterRule,
    ThresholdOperator,
    type DashboardFilterRule,
    type FilterRule,
    type ParametersValuesMap,
    type ParameterValue,
    type SchedulerAndTargets,
    type SchedulerParameterControlValues,
    type ThresholdOptions,
} from '@lightdash/common'; // pragma: allowlist secret
import { formatParameterValueText } from '../../../../parameters/utils/parameterDisplayValue';

export type ConditionSummary = {
    field: string;
    operator: string;
    value: string;
};

const THRESHOLD_OPERATOR_TEXT: Record<ThresholdOperator, string> = {
    [ThresholdOperator.GREATER_THAN]: 'is greater than',
    [ThresholdOperator.LESS_THAN]: 'is less than',
    [ThresholdOperator.INCREASED_BY]: 'increased by',
    [ThresholdOperator.DECREASED_BY]: 'decreased by',
};

export const getAlertConditionSummaries = (
    thresholds: ThresholdOptions[] | undefined,
): ConditionSummary[] => {
    if (!thresholds?.length) return [];

    return thresholds.map((threshold) => {
        const isPercent =
            threshold.operator === ThresholdOperator.INCREASED_BY ||
            threshold.operator === ThresholdOperator.DECREASED_BY;
        return {
            field: friendlyName(threshold.fieldId),
            operator:
                THRESHOLD_OPERATOR_TEXT[threshold.operator] ??
                threshold.operator,
            value: `${threshold.value}${isPercent ? '%' : ''}`,
        };
    });
};

const getFilterTargetLabel = (
    rule: FilterRule,
    fallbackLabel?: string | null,
): string => {
    if (fallbackLabel) return fallbackLabel;
    const target = rule.target as { fieldId?: string; fieldRef?: string };
    return friendlyName(target.fieldId ?? target.fieldRef ?? '');
};

const formatFilterRule = (
    rule: FilterRule,
    fallbackLabel?: string | null,
): ConditionSummary => {
    const { field, operator, value } = getConditionalRuleLabel(
        rule,
        rule.settings ? FilterType.DATE : FilterType.STRING,
        getFilterTargetLabel(rule, fallbackLabel),
    );
    return {
        field,
        operator,
        value: value ?? '',
    };
};

const isActiveFilterRule = (rule: FilterRule): boolean =>
    !rule.disabled && !isEmptyDashboardFilterRule(rule);

export const getSchedulerFilterSummaries = (
    scheduler: SchedulerAndTargets,
): ConditionSummary[] => {
    if (isDashboardScheduler(scheduler) && Array.isArray(scheduler.filters)) {
        return scheduler.filters
            .filter(isActiveFilterRule)
            .map((rule: DashboardFilterRule) =>
                formatFilterRule(rule, rule.label),
            );
    }

    if (
        isChartScheduler(scheduler) &&
        scheduler.filters &&
        !Array.isArray(scheduler.filters)
    ) {
        return getFilterRules(scheduler.filters)
            .filter(isActiveFilterRule)
            .map((rule) => formatFilterRule(rule));
    }

    return [];
};

export const formatParameterValue = (value: ParameterValue | null): string => {
    if (
        value === null ||
        value === '' ||
        (Array.isArray(value) && value.length === 0)
    )
        return 'No value set';
    return formatParameterValueText(value);
};

/** Values by control apply only with the dashboard's saved controls (controlNames null without them) */
export const getSchedulerParameterSummaries = (
    parameters: ParametersValuesMap | undefined,
    parameterControlValues: SchedulerParameterControlValues | undefined,
    controlNames: Record<string, string> | null,
): ConditionSummary[] => [
    ...Object.entries(parameters ?? {}).map(([key, value]) => ({
        field: friendlyName(key),
        operator: 'is',
        value: formatParameterValueText(value),
    })),
    ...(controlNames === null
        ? []
        : Object.entries(parameterControlValues ?? {}).map(([id, value]) => ({
              field: controlNames[id] ?? 'Removed control',
              operator: 'is',
              value: formatParameterValue(value),
          }))),
];
