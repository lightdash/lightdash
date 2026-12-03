import { findLast } from 'es-toolkit/compat';
import { v4 as uuidv4 } from 'uuid';
import type {
    ConditionalFormattingRowFields,
    ConditionalFormattingWithCompareTarget,
    ConditionalRuleLabel,
    ItemsMap,
} from '..';
import {
    ConditionalFormattingColorApplyTo,
    isConditionalFormattingConfigWithColorRange,
    isConditionalFormattingConfigWithSingleColor,
    isConditionalFormattingWithCompareTarget,
    isConditionalFormattingWithValues,
    type ConditionalFormattingColorRange,
    type ConditionalFormattingConfig,
    type ConditionalFormattingConfigWithColorRange,
    type ConditionalFormattingConfigWithSingleColor,
    type ConditionalFormattingMinMax,
    type ConditionalFormattingMinMaxMap,
    type ConditionalFormattingTextStyle,
    type ConditionalFormattingWithFilterOperator,
} from '../types/conditionalFormatting';
import { LightdashError, NotImplementedError } from '../types/errors';
import {
    CustomFormatType,
    Format,
    isField,
    isFilterableItem,
    isTableCalculation,
    type FilterableItem,
} from '../types/field';
import { FilterOperator, type FieldTarget } from '../types/filter';
import { type ResultRow } from '../types/results';
import assertUnreachable from './assertUnreachable';
import {
    getItemId,
    isBooleanItem,
    isNumericItem,
    isStringDimension,
} from './item';

// Coerces warehouse boolean representations ('true'/'false' strings) to real
// booleans; leaves anything else (incl. null) untouched so equality fails
// rather than treating null as false
const parseBooleanValue = (value: unknown): unknown => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true') return true;
        if (normalized === 'false') return false;
    }
    return value;
};

const parseValueForField = (field: ItemsMap[string], value: unknown) => {
    if (isNumericItem(field)) return Number(value);
    if (isBooleanItem(field)) return parseBooleanValue(value);
    return value;
};

export const createConditionalFormattingRuleWithValues =
    (): ConditionalFormattingWithFilterOperator => ({
        id: uuidv4(),
        operator: FilterOperator.EQUALS,
        values: [],
    });

export const createConditionalFormattingRuleWithCompareTarget =
    (): ConditionalFormattingWithCompareTarget => ({
        id: uuidv4(),
        operator: FilterOperator.EQUALS,
        compareTarget: null,
    });

export const createConditionalFormattingRuleWithCompareTargetValues =
    (): ConditionalFormattingWithCompareTarget => ({
        id: uuidv4(),
        operator: FilterOperator.EQUALS,
        compareTarget: null,
        values: [],
    });

export const createConditionalFormattingConfigWithSingleColor = (
    defaultColor: string,
    target: FieldTarget | null = null,
): ConditionalFormattingConfigWithSingleColor => ({
    target,
    color: defaultColor,
    rules: [createConditionalFormattingRuleWithValues()],
});

export const createConditionalFormattingConfigWithColorRange = (
    defaultColor: string,
    target: FieldTarget | null = null,
): ConditionalFormattingConfigWithColorRange => ({
    target,
    color: {
        start: '#ffffff',
        end: defaultColor,
    },
    rule: {
        min: 0,
        max: 100,
    },
});

export const hasPercentageFormat = (field: ItemsMap[string] | undefined) => {
    if (!field) return false;

    return (
        (isField(field) && field?.format === Format.PERCENT) ||
        (isTableCalculation(field) &&
            field.format?.type === CustomFormatType.PERCENT)
    );
};

export const convertFormattedValue = <T extends unknown>(
    value: T,
    field: ItemsMap[string] | undefined,
): T | number => {
    if (!field) return value;

    if (hasPercentageFormat(field)) {
        return typeof value === 'number' ? value * 100 : value;
    }

    return value;
};

export const getMinMaxFromMinMaxMap = (
    minMaxMap: ConditionalFormattingMinMaxMap,
) => ({
    min: Math.min(...Object.values(minMaxMap).map((m) => m.min)),
    max: Math.max(...Object.values(minMaxMap).map((m) => m.max)),
});

/** Min and max of each field across the rows, over all its pivot columns when pivoted. */
export const getConditionalFormattingMinMaxMapFromRows = ({
    fieldIds,
    itemsMap,
    rows,
    pivotValuesColumns,
    isColumnVisible,
}: {
    fieldIds: Set<string>;
    itemsMap: ItemsMap;
    rows: ResultRow[];
    /** The SQL pivot's value columns; undefined when the results are not pivoted. */
    pivotValuesColumns:
        | Array<{ referenceField: string; pivotColumnName: string }>
        | undefined;
    isColumnVisible: (fieldId: string) => boolean;
}): ConditionalFormattingMinMaxMap | undefined => {
    const fieldColumnMapping = new Map<string, string[]>();
    for (const fieldId of fieldIds) {
        const field = itemsMap[fieldId];
        if (isColumnVisible(fieldId) && field && isNumericItem(field)) {
            if (!pivotValuesColumns) {
                fieldColumnMapping.set(fieldId, [fieldId]);
            } else {
                const pivotColumnNames = pivotValuesColumns
                    .filter((col) => col.referenceField === fieldId)
                    .map((col) => col.pivotColumnName);
                if (pivotColumnNames.length > 0) {
                    fieldColumnMapping.set(fieldId, pivotColumnNames);
                }
            }
        }
    }

    if (fieldColumnMapping.size === 0) {
        return undefined;
    }

    // Accumulated in the scan: spreading every value into Math.min overflows the stack
    const result = new Map<string, { min: number; max: number }>();
    for (const row of rows) {
        for (const [fieldId, columnNames] of fieldColumnMapping.entries()) {
            const field = itemsMap[fieldId];

            for (const columnName of columnNames) {
                const rawValue = row[columnName]?.value?.raw;
                if (
                    rawValue !== undefined &&
                    rawValue !== null &&
                    rawValue !== ''
                ) {
                    const numValue = Number(rawValue);
                    if (!Number.isNaN(numValue)) {
                        const value = convertFormattedValue(numValue, field);
                        const current = result.get(fieldId);
                        result.set(
                            fieldId,
                            current
                                ? {
                                      min: Math.min(current.min, value),
                                      max: Math.max(current.max, value),
                                  }
                                : { min: value, max: value },
                        );
                    }
                }
            }
        }
    }

    return result.size > 0 ? Object.fromEntries(result) : undefined;
};

export class ConditionalFormattingError extends LightdashError {
    constructor(message: string) {
        super({
            message,
            name: 'ConditionalFormattingError',
            statusCode: 400,
            data: {},
        });
    }
}

export const hasMatchingConditionalRules = (
    field: ItemsMap[string],
    value: unknown,
    minMaxMap: ConditionalFormattingMinMaxMap,
    config: ConditionalFormattingConfig | undefined,
    rowFields?: ConditionalFormattingRowFields,
) => {
    if (!config) return false;

    const parsedValue = parseValueForField(field, value);
    const convertedValue = convertFormattedValue(parsedValue, field);

    const currentFieldId = getItemId(field);
    const targetFieldId = config.target?.fieldId;
    if (targetFieldId !== undefined && targetFieldId !== currentFieldId) {
        return false;
    }

    if (isConditionalFormattingConfigWithSingleColor(config)) {
        return config.rules.every((rule) => {
            let convertedCompareValue: number | unknown | undefined;
            let compareField: ItemsMap[string] | undefined;

            if (
                isConditionalFormattingWithCompareTarget(rule) &&
                rule.compareTarget?.fieldId &&
                rowFields
            ) {
                const rowField = rowFields[rule.compareTarget.fieldId];

                if (!rowField) return false;

                compareField = rowField.field;

                const parsedCompareValue = parseValueForField(
                    compareField,
                    rowField.value,
                );
                convertedCompareValue = convertFormattedValue(
                    parsedCompareValue,
                    compareField,
                );
            }

            // Compares field value to values when there is no compare target
            const shouldCompareFieldToValue =
                isConditionalFormattingWithValues(rule) &&
                !isConditionalFormattingWithCompareTarget(rule);

            // Compares field value to compare target when there is a compare target and there are no values
            const shouldCompareFieldToTarget =
                isConditionalFormattingWithCompareTarget(rule) &&
                !isConditionalFormattingWithValues(rule);

            // Compares compare target value to values when there is a compare target and there are values
            const shouldCompareTargetToValue =
                isConditionalFormattingWithCompareTarget(rule) &&
                isConditionalFormattingWithValues(rule);

            switch (rule.operator) {
                case FilterOperator.NULL:
                    return value === null;
                case FilterOperator.NOT_NULL:
                    return value !== null;
                case FilterOperator.EQUALS:
                    if (shouldCompareFieldToValue) {
                        return rule.values.some((v) => convertedValue === v);
                    }

                    if (shouldCompareFieldToTarget) {
                        return convertedValue === convertedCompareValue;
                    }

                    if (shouldCompareTargetToValue) {
                        return rule.values.some(
                            (v) => convertedCompareValue === v,
                        );
                    }

                    throw new NotImplementedError();
                case FilterOperator.NOT_EQUALS:
                    if (shouldCompareFieldToValue) {
                        return rule.values.some((v) => convertedValue !== v);
                    }

                    if (shouldCompareFieldToTarget) {
                        return convertedValue !== convertedCompareValue;
                    }

                    if (shouldCompareTargetToValue) {
                        return rule.values.some(
                            (v) => convertedCompareValue !== v,
                        );
                    }

                    throw new NotImplementedError();
                case FilterOperator.LESS_THAN:
                    if (shouldCompareFieldToValue) {
                        return rule.values.some(
                            (v) =>
                                isNumericItem(field) &&
                                typeof v === 'number' &&
                                typeof convertedValue === 'number' &&
                                convertedValue < v,
                        );
                    }

                    if (shouldCompareFieldToTarget) {
                        return (
                            isNumericItem(field) &&
                            isNumericItem(compareField) &&
                            typeof convertedCompareValue === 'number' &&
                            typeof convertedValue === 'number' &&
                            convertedValue < convertedCompareValue
                        );
                    }

                    if (shouldCompareTargetToValue) {
                        return rule.values.some(
                            (v) =>
                                isNumericItem(compareField) &&
                                typeof v === 'number' &&
                                typeof convertedCompareValue === 'number' &&
                                convertedCompareValue < v,
                        );
                    }

                    throw new NotImplementedError();
                case FilterOperator.GREATER_THAN:
                    if (shouldCompareFieldToValue) {
                        return rule.values.some(
                            (v) =>
                                isNumericItem(field) &&
                                typeof v === 'number' &&
                                typeof convertedValue === 'number' &&
                                convertedValue > v,
                        );
                    }

                    if (shouldCompareFieldToTarget) {
                        return (
                            isNumericItem(field) &&
                            isNumericItem(compareField) &&
                            typeof convertedCompareValue === 'number' &&
                            typeof convertedValue === 'number' &&
                            convertedValue > convertedCompareValue
                        );
                    }

                    if (shouldCompareTargetToValue) {
                        return rule.values.some(
                            (v) =>
                                isNumericItem(compareField) &&
                                typeof v === 'number' &&
                                typeof convertedCompareValue === 'number' &&
                                convertedCompareValue > v,
                        );
                    }

                    throw new NotImplementedError();
                case FilterOperator.STARTS_WITH:
                case FilterOperator.ENDS_WITH:
                case FilterOperator.INCLUDE:
                    if (shouldCompareFieldToValue) {
                        return rule.values.some(
                            (v) =>
                                isStringDimension(field) &&
                                typeof v === 'string' &&
                                typeof convertedValue === 'string' &&
                                convertedValue.includes(v),
                        );
                    }

                    if (shouldCompareFieldToTarget) {
                        return (
                            isStringDimension(field) &&
                            isStringDimension(compareField) &&
                            typeof convertedValue === 'string' &&
                            typeof convertedCompareValue === 'string' &&
                            convertedValue.includes(convertedCompareValue)
                        );
                    }

                    if (shouldCompareTargetToValue) {
                        return rule.values.some(
                            (v) =>
                                isStringDimension(compareField) &&
                                typeof v === 'string' &&
                                typeof convertedCompareValue === 'string' &&
                                convertedCompareValue.includes(v),
                        );
                    }

                    throw new NotImplementedError();
                case FilterOperator.IN_BETWEEN:
                    if (isStringDimension(field)) {
                        throw new ConditionalFormattingError(
                            `String dimensions are not supported for conditional formatting with ${rule.operator}`,
                        );
                    }

                    if (shouldCompareFieldToValue) {
                        if (typeof convertedValue !== 'number') {
                            throw new ConditionalFormattingError(
                                `Conditional formatting with ${rule.operator} requires a numeric value`,
                            );
                        }

                        const ruleValues = rule.values;

                        if (
                            ruleValues.length !== 2 ||
                            typeof ruleValues[0] !== 'number' ||
                            typeof ruleValues[1] !== 'number'
                        ) {
                            return false;
                        }

                        return (
                            convertedValue >= ruleValues[0] &&
                            convertedValue <= ruleValues[1]
                        );
                    }

                    if (shouldCompareFieldToTarget) {
                        throw new ConditionalFormattingError(
                            `Conditional formatting with ${rule.operator} does not support compare targets`,
                        );
                    }

                    if (shouldCompareTargetToValue) {
                        throw new ConditionalFormattingError(
                            `Conditional formatting with ${rule.operator} does not support target values`,
                        );
                    }

                    // should never happen
                    return false;

                case FilterOperator.NOT_IN_BETWEEN:
                    if (isStringDimension(field)) {
                        throw new ConditionalFormattingError(
                            `String dimensions are not supported for conditional formatting with ${rule.operator}`,
                        );
                    }

                    if (shouldCompareFieldToValue) {
                        if (typeof convertedValue !== 'number') {
                            throw new ConditionalFormattingError(
                                `Conditional formatting with ${rule.operator} requires a numeric value`,
                            );
                        }

                        const ruleValues = rule.values;

                        if (
                            ruleValues.length !== 2 ||
                            typeof ruleValues[0] !== 'number' ||
                            typeof ruleValues[1] !== 'number'
                        ) {
                            return false;
                        }

                        return (
                            convertedValue < ruleValues[0] ||
                            convertedValue > ruleValues[1]
                        );
                    }

                    if (shouldCompareTargetToValue) {
                        throw new ConditionalFormattingError(
                            `Conditional formatting with ${rule.operator} does not support target values`,
                        );
                    }

                    if (shouldCompareFieldToTarget) {
                        throw new ConditionalFormattingError(
                            `Conditional formatting with ${rule.operator} does not support compare targets`,
                        );
                    }

                    // should never happen
                    return false;

                case FilterOperator.LESS_THAN_OR_EQUAL:
                    if (shouldCompareFieldToValue) {
                        return rule.values.some(
                            (v) =>
                                isNumericItem(field) &&
                                typeof v === 'number' &&
                                typeof convertedValue === 'number' &&
                                convertedValue <= v,
                        );
                    }

                    if (shouldCompareFieldToTarget) {
                        return (
                            isNumericItem(field) &&
                            isNumericItem(compareField) &&
                            typeof convertedCompareValue === 'number' &&
                            typeof convertedValue === 'number' &&
                            convertedValue <= convertedCompareValue
                        );
                    }

                    if (shouldCompareTargetToValue) {
                        return rule.values.some(
                            (v) =>
                                isNumericItem(compareField) &&
                                typeof v === 'number' &&
                                typeof convertedCompareValue === 'number' &&
                                convertedCompareValue <= v,
                        );
                    }

                    throw new NotImplementedError();

                case FilterOperator.GREATER_THAN_OR_EQUAL:
                    if (shouldCompareFieldToValue) {
                        return rule.values.some(
                            (v) =>
                                isNumericItem(field) &&
                                typeof v === 'number' &&
                                typeof convertedValue === 'number' &&
                                convertedValue >= v,
                        );
                    }

                    if (shouldCompareFieldToTarget) {
                        return (
                            isNumericItem(field) &&
                            isNumericItem(compareField) &&
                            typeof convertedCompareValue === 'number' &&
                            typeof convertedValue === 'number' &&
                            convertedValue >= convertedCompareValue
                        );
                    }

                    if (shouldCompareTargetToValue) {
                        return rule.values.some(
                            (v) =>
                                isNumericItem(compareField) &&
                                typeof v === 'number' &&
                                typeof convertedCompareValue === 'number' &&
                                convertedCompareValue >= v,
                        );
                    }

                    throw new NotImplementedError();

                case FilterOperator.NOT_INCLUDE:
                case FilterOperator.IN_THE_PAST:
                case FilterOperator.NOT_IN_THE_PAST:
                case FilterOperator.IN_THE_NEXT:
                case FilterOperator.IN_THE_CURRENT:
                case FilterOperator.NOT_IN_THE_CURRENT:
                case FilterOperator.IN_PERIOD_TO_DATE:
                    throw new NotImplementedError(
                        `Conditional formatting with ${rule.operator} is not implemented`,
                    );
                default:
                    return assertUnreachable(
                        rule.operator,
                        'Unknown operator for conditional formatting',
                    );
            }
        });
    }

    if (isConditionalFormattingConfigWithColorRange(config)) {
        if (typeof convertedValue !== 'number') return false;

        let min: number;
        let max: number;

        if (config.rule.min === 'auto') {
            min =
                targetFieldId && targetFieldId in minMaxMap
                    ? minMaxMap[targetFieldId].min
                    : getMinMaxFromMinMaxMap(minMaxMap).min;
        } else {
            min = config.rule.min;
        }

        if (config.rule.max === 'auto') {
            max =
                targetFieldId && targetFieldId in minMaxMap
                    ? minMaxMap[targetFieldId].max
                    : getMinMaxFromMinMaxMap(minMaxMap).max;
        } else {
            max = config.rule.max;
        }

        return convertedValue >= min && convertedValue <= max;
    }

    return assertUnreachable(config, 'Unknown conditional formatting config');
};

export const getConditionalFormattingConfig = ({
    field,
    value,
    minMaxMap = {},
    conditionalFormattings,
    rowFields,
    applyTo,
}: {
    field: ItemsMap[string] | undefined;
    value: unknown | undefined;
    minMaxMap: ConditionalFormattingMinMaxMap | undefined;
    conditionalFormattings: ConditionalFormattingConfig[] | undefined;
    rowFields?: ConditionalFormattingRowFields;
    applyTo?: ConditionalFormattingColorApplyTo;
}) => {
    // For backwards compatibility with old table calculations without type
    const isCalculationTypeUndefined =
        field && isTableCalculation(field) && field.type === undefined;
    if (
        !conditionalFormattings ||
        !field ||
        (!isNumericItem(field) &&
            !isStringDimension(field) &&
            !isBooleanItem(field) &&
            !isCalculationTypeUndefined)
    )
        return undefined;

    return findLast(conditionalFormattings, (config) => {
        if (
            applyTo !== undefined &&
            (config.applyTo ?? ConditionalFormattingColorApplyTo.CELL) !==
                applyTo
        ) {
            return false;
        }

        return hasMatchingConditionalRules(
            field,
            value,
            minMaxMap,
            config,
            rowFields,
        );
    });
};

export const getConditionalFormattingDescription = (
    field: ItemsMap[string] | undefined,
    conditionalFormattingConfig: ConditionalFormattingConfig | undefined,
    rowFields: ConditionalFormattingRowFields,
    getConditionalRuleLabel: (
        rule: ConditionalFormattingWithFilterOperator,
        item: FilterableItem,
    ) => ConditionalRuleLabel,
): string | undefined => {
    if (!field || !isFilterableItem(field) || !conditionalFormattingConfig) {
        return undefined;
    }

    if (
        isConditionalFormattingConfigWithColorRange(conditionalFormattingConfig)
    ) {
        return [
            `is greater than or equal to ${
                conditionalFormattingConfig.rule.min === 'auto'
                    ? 'min value in table'
                    : conditionalFormattingConfig.rule.min
            }`,
            `is less than or equal to ${
                conditionalFormattingConfig.rule.max === 'auto'
                    ? 'max value in table'
                    : conditionalFormattingConfig.rule.max
            }`,
        ].join(' and ');
    }

    if (
        isConditionalFormattingConfigWithSingleColor(
            conditionalFormattingConfig,
        )
    ) {
        return conditionalFormattingConfig.rules
            .map<
                ConditionalRuleLabel & { isComparingTargetToValues?: boolean }
            >((r) => {
                const fieldLabel = getConditionalRuleLabel(r, field);
                if (isConditionalFormattingWithCompareTarget(r)) {
                    const compareRowField = r.compareTarget?.fieldId
                        ? rowFields[r.compareTarget?.fieldId]
                        : undefined;

                    if (
                        !compareRowField ||
                        !isFilterableItem(compareRowField.field)
                    ) {
                        return fieldLabel;
                    }

                    // If there are no values, then the field is being compared to the compare target
                    if (!isConditionalFormattingWithValues(r)) {
                        return {
                            ...fieldLabel,
                            value: String(compareRowField.value),
                        };
                    }

                    // If there are values, then the target is being compared to the values
                    return {
                        ...getConditionalRuleLabel(r, compareRowField.field),
                        isComparingTargetToValues: true,
                    };
                }

                return fieldLabel;
            })
            .map((l) =>
                l.isComparingTargetToValues
                    ? `${l.field} ${l.operator} ${l.value}`
                    : `${l.operator} ${l.value}`,
            )
            .join(' and ');
    }

    return assertUnreachable(
        conditionalFormattingConfig,
        'Unknown conditional formatting config',
    );
};

export type GetColorFromRangeFunction = (
    value: number,
    colorRange: ConditionalFormattingColorRange,
    minMaxRange: ConditionalFormattingMinMax,
) => string | undefined;

export type ConditionalFormattingColorResult = {
    color: string;
    applyTo: ConditionalFormattingColorApplyTo;
};

export const getConditionalFormattingColorWithColorRange = ({
    field,
    value,
    config,
    minMaxMap = {},
    getColorFromRange,
}: {
    field: ItemsMap[string] | undefined;
    value: unknown;
    config: ConditionalFormattingConfigWithColorRange;
    minMaxMap: ConditionalFormattingMinMaxMap | undefined;
    getColorFromRange: GetColorFromRangeFunction;
}): ConditionalFormattingColorResult | undefined => {
    if (!field) return undefined;

    const numericValue = typeof value === 'string' ? parseFloat(value) : value;
    const convertedValue = convertFormattedValue(numericValue, field);

    const currentFieldId = getItemId(field);
    const targetFieldId = config.target?.fieldId;
    if (targetFieldId !== undefined && targetFieldId !== currentFieldId) {
        return undefined;
    }

    if (typeof convertedValue !== 'number') return undefined;

    let min: number;
    let max: number;

    if (config.rule.min === 'auto') {
        min =
            targetFieldId && targetFieldId in minMaxMap
                ? minMaxMap[targetFieldId].min
                : getMinMaxFromMinMaxMap(minMaxMap).min;
    } else {
        min = config.rule.min;
    }

    if (config.rule.max === 'auto') {
        max =
            targetFieldId && targetFieldId in minMaxMap
                ? minMaxMap[targetFieldId].max
                : getMinMaxFromMinMaxMap(minMaxMap).max;
    } else {
        max = config.rule.max;
    }

    const color = getColorFromRange(convertedValue, config.color, { min, max });
    if (!color) return undefined;

    return {
        color,
        applyTo: config.applyTo ?? ConditionalFormattingColorApplyTo.CELL,
    };
};

export const getConditionalFormattingColorWithSingleColor = ({
    config,
}: {
    config: ConditionalFormattingConfigWithSingleColor;
}): ConditionalFormattingColorResult => ({
    color: config.color,
    applyTo: config.applyTo ?? ConditionalFormattingColorApplyTo.CELL,
});

export const getConditionalFormattingColor = ({
    field,
    value,
    config,
    minMaxMap,
    getColorFromRange,
}: {
    field: ItemsMap[string] | undefined;
    value: unknown;
    config: ConditionalFormattingConfig | undefined;
    minMaxMap: ConditionalFormattingMinMaxMap | undefined;
    getColorFromRange: GetColorFromRangeFunction;
}): ConditionalFormattingColorResult | undefined => {
    if (!config) return undefined;

    if (isConditionalFormattingConfigWithSingleColor(config)) {
        return getConditionalFormattingColorWithSingleColor({ config });
    }

    return getConditionalFormattingColorWithColorRange({
        field,
        value,
        config,
        minMaxMap,
        getColorFromRange,
    });
};

/**
 * Row-level conditional formatting (PROD-8058): returns the matching `applyTo:
 * ROW` config whose trigger field matches, or undefined. Evaluated once per
 * row, independent of the cell being drawn.
 */
export const getRowConditionalFormattingConfig = ({
    conditionalFormattings,
    rowFields,
    minMaxMap = {},
}: {
    conditionalFormattings: ConditionalFormattingConfig[] | undefined;
    rowFields: ConditionalFormattingRowFields;
    minMaxMap: ConditionalFormattingMinMaxMap | undefined;
}): ConditionalFormattingConfig | undefined => {
    if (!conditionalFormattings) return undefined;

    return conditionalFormattings.find((config) => {
        if (config.applyTo !== ConditionalFormattingColorApplyTo.ROW) {
            return false;
        }
        const targetFieldId = config.target?.fieldId;
        if (!targetFieldId) return false;
        const trigger = rowFields[targetFieldId];
        if (!trigger) return false;
        return hasMatchingConditionalRules(
            trigger.field,
            trigger.value,
            minMaxMap,
            config,
            rowFields,
        );
    });
};

/**
 * Row-level conditional formatting (PROD-8058): returns the background color to
 * paint across an entire row when a single `applyTo: ROW` rule's trigger field
 * matches. Returns null when no ROW rule matches.
 */
export const getRowConditionalFormattingColor = (args: {
    conditionalFormattings: ConditionalFormattingConfig[] | undefined;
    rowFields: ConditionalFormattingRowFields;
    minMaxMap: ConditionalFormattingMinMaxMap | undefined;
}): string | null => {
    const match = getRowConditionalFormattingConfig(args);

    if (!match) return null;
    return isConditionalFormattingConfigWithSingleColor(match)
        ? match.color
        : null;
};

/**
 * Merges the text styling (bold/italic/underline) from every matching config
 * that applies to a cell — its cell-level, text-level and row-level matches —
 * into a single style. Returns undefined when no style is set so callers can
 * skip styling entirely.
 */
export const getConditionalFormattingTextStyle = (
    configs: Array<ConditionalFormattingConfig | undefined>,
): ConditionalFormattingTextStyle | undefined => {
    const merged = configs.reduce<ConditionalFormattingTextStyle>(
        (acc, config) => {
            const style = config?.textStyle;
            if (!style) return acc;
            return {
                bold: acc.bold || !!style.bold,
                italic: acc.italic || !!style.italic,
                underline: acc.underline || !!style.underline,
            };
        },
        { bold: false, italic: false, underline: false },
    );

    return merged.bold || merged.italic || merged.underline
        ? merged
        : undefined;
};

/**
 * Canonical key for a pivot cell's dimension context (index + header dims).
 * Used by both pivotQueryResults (to store hidden values) and the pivot
 * renderer (to look them up), so the keys cannot drift. Entries are sorted by
 * fieldId; null and undefined raw values are normalised to the same token.
 */
export const getPivotRowContextKey = (
    dimValues: Record<string, unknown>,
): string => {
    const entries = Object.keys(dimValues)
        .sort()
        .map((fieldId) => {
            const raw = dimValues[fieldId];
            const token = raw === null || raw === undefined ? ' ' : String(raw);
            return [fieldId, token];
        });
    return JSON.stringify(entries);
};
