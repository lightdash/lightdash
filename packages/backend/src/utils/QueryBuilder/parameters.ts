import {
    escapeParameterValue,
    getParameterReferences,
    isDateRangeParameterValue,
    isReservedParameterName,
    parameterRegex,
    renderLiquidSql,
    UnexpectedServerError,
    unmarkBraces,
    type EscapedParameterValue,
    type FieldsContext,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type WarehouseSqlBuilder,
} from '@lightdash/common';
import { replaceLightdashValues, withValuesMarkedAsData } from './utils';

const validateAndSanitizeNumber = (value: unknown): number => {
    const num = Number(value);
    if (Number.isNaN(num) || !Number.isFinite(num)) {
        throw new UnexpectedServerError(
            `Invalid number parameter: "${value}" is not a valid number`,
        );
    }
    return num;
};

const validateAndSanitizeDate = (value: unknown): string => {
    // Date must be a string
    if (typeof value !== 'string') {
        throw new UnexpectedServerError(
            `Invalid date parameter: "${value}" is not a string`,
        );
    }

    // Validate ISO 8601 date format (YYYY-MM-DD)
    const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!isoDateRegex.test(value)) {
        throw new UnexpectedServerError(
            `Invalid date parameter: "${value}" is not a valid ISO 8601 date (YYYY-MM-DD)`,
        );
    }

    // Validate that the date is actually valid (e.g., not Feb 30)
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        throw new UnexpectedServerError(
            `Invalid date parameter: "${value}" is not a valid ISO 8601 date (YYYY-MM-DD)`,
        );
    }

    // Verify the date string matches what Date parsed (catches things like "2025-02-30")
    const [year, month, day] = value.split('-').map(Number);
    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() + 1 !== month ||
        date.getUTCDate() !== day
    ) {
        throw new UnexpectedServerError(
            `Invalid date parameter: "${value}" is not a valid ISO 8601 date (YYYY-MM-DD)`,
        );
    }

    return value;
};

const escapeParameterValues = (
    parameters: ParametersValuesMap,
    escapeString: (value: string) => string,
): Record<string, EscapedParameterValue> => {
    const escapedParameters: Record<string, EscapedParameterValue> = {};

    Object.entries(parameters).forEach(([key, value]) => {
        // A range is substituted through its resolved `.start`/`.end` keys
        if (isDateRangeParameterValue(value)) return;
        escapedParameters[key] = escapeParameterValue(value, {
            escapeString,
            allowMixedArrayValues: true,
        });
    });

    return escapedParameters;
};

// An empty reserved value (e.g. no date zoom applied) is a valid value, not missing.
// Non-reserved empty params stay missing.
const getEmptyReservedKeys = (parameterValuesMap: ParametersValuesMap) =>
    new Set(
        Object.keys(parameterValuesMap).filter(
            (key) =>
                isReservedParameterName(key) && parameterValuesMap[key] === '',
        ),
    );

export const safeReplaceParameters = ({
    sql,
    parameterValuesMap,
    escapeString,
    quoteChar,
    wrapChar,
    cast,
    allowEmptyKeys,
}: {
    sql: string;
    parameterValuesMap: ParametersValuesMap;
    escapeString: (value: string) => string;
    quoteChar: string;
    wrapChar?: string;
    cast?: 'DATE';
    allowEmptyKeys?: Set<string>;
}) => {
    // Don't allow empty quote char
    if (quoteChar === '') {
        throw new UnexpectedServerError(
            'Empty quote character is not allowed when replacing parameters',
        );
    }

    return replaceLightdashValues(
        parameterRegex,
        sql,
        escapeParameterValues(parameterValuesMap, escapeString),
        quoteChar,
        wrapChar ?? '', // ! Default to non-wrapped sql
        {
            replacementName: 'parameter',
            throwOnMissing: false,
            cast,
            allowEmptyKeys,
        },
    );
};

/** As safeReplaceParameters, with the `dateKeys` values (date range ends) cast to DATE. */
export const safeReplaceParametersCastingDates = ({
    dateKeys,
    parameterValuesMap,
    ...args
}: Parameters<typeof safeReplaceParameters>[0] & { dateKeys: string[] }) => {
    const dates = Object.fromEntries(
        Object.entries(parameterValuesMap).filter(([key]) =>
            dateKeys.includes(key),
        ),
    );
    const datesResult = safeReplaceParameters({
        ...args,
        parameterValuesMap: dates,
        cast: 'DATE',
    });
    const result = safeReplaceParameters({
        ...args,
        sql: datesResult.replacedSql,
        parameterValuesMap: Object.fromEntries(
            Object.entries(parameterValuesMap).filter(
                ([key]) => !dateKeys.includes(key),
            ),
        ),
    });
    return {
        ...result,
        references: new Set([...datesResult.references, ...result.references]),
    };
};

export const safeReplaceParametersWithSqlBuilder = (
    sql: string,
    parameterValuesMap: ParametersValuesMap,
    sqlBuilder: WarehouseSqlBuilder,
    dateKeys: string[] = [],
) =>
    safeReplaceParametersCastingDates({
        sql,
        parameterValuesMap,
        dateKeys,
        escapeString: sqlBuilder.escapeString.bind(sqlBuilder),
        quoteChar: sqlBuilder.getStringQuoteChar(),
    });

/**
 * Whether a reference to the parameter can stay in a quoted filter value: text
 * would close the quotes, while a missing value still has to be reported.
 */
export const isSafeInsideQuotes = (
    name: string,
    values: ParametersValuesMap,
    definitions: ParameterDefinitions = {},
): boolean => {
    const value = values[name];
    if (definitions[name]?.type === 'number') return true;
    if (value === '') return !isReservedParameterName(name);
    return [value].flat().every((item) => typeof item !== 'string');
};

/**
 * **Warning:** this function does not wrap the parameter values in quotes.
 * Use it only when you are sure that the parameters are safe. E.g. when in used in filter string compiler it get's wrapped in quotes.
 */
export const unsafeReplaceParametersAsRaw = (
    sql: string,
    parameterValuesMap: ParametersValuesMap,
) =>
    replaceLightdashValues(
        parameterRegex,
        sql,
        escapeParameterValues(parameterValuesMap, (value) => value),
        '',
        '',
        {
            replacementName: 'parameter',
            throwOnMissing: false,
            allowEmptyKeys: getEmptyReservedKeys(parameterValuesMap),
        },
    );

/**
 * Replace parameters with type awareness - leverages existing safe/unsafe functions
 * Numbers use unsafeReplaceParametersAsRaw (no quotes), strings use safeReplaceParameters (with quotes)
 */
export const safeReplaceParametersWithTypes = ({
    sql,
    parameterValuesMap,
    parameterDefinitions,
    sqlBuilder,
    wrapChar,
    fieldsContext,
    dateRangePartKeys,
}: {
    sql: string;
    parameterValuesMap: ParametersValuesMap;
    parameterDefinitions?: ParameterDefinitions;
    sqlBuilder: WarehouseSqlBuilder;
    wrapChar?: string;
    fieldsContext?: FieldsContext;
    dateRangePartKeys?: string[];
}) => {
    const { escapeString } = withValuesMarkedAsData(sqlBuilder);

    // Render Liquid template blocks ({% if %}/{% elsif %}/{% else %}/{% endif %})
    // before parameter substitution. This evaluates conditional SQL based on parameter values
    // and query context (field introspection via ld.query.fields/filters).
    const liquidRenderedSql = renderLiquidSql(
        sql,
        parameterValuesMap,
        fieldsContext,
        sqlBuilder.escapeString.bind(sqlBuilder),
        new Set(dateRangePartKeys),
    );

    const allowEmptyKeys = getEmptyReservedKeys(parameterValuesMap);

    // First, get all parameter references from the original SQL using the standard function
    // This ensures we capture ALL parameter references, not just the ones we have values for
    const allParametersResult = safeReplaceParameters({
        sql: liquidRenderedSql,
        parameterValuesMap,
        escapeString,
        quoteChar: sqlBuilder.getStringQuoteChar(),
        wrapChar,
        allowEmptyKeys,
    });

    // Liquid blocks (e.g. `{% if ld.parameters.x == "y" %}...{% endif %}`) reference parameters
    // but are evaluated and consumed by `renderLiquidSql` before the `${...}` regex scan above,
    // so their parameter references would otherwise be lost. Scan the pre-render SQL for
    // liquid-style references and merge them into the references set.
    getParameterReferences(sql).forEach((ref) => {
        allParametersResult.references.add(ref);
    });

    // If no parameter definitions are provided, use the standard replacement
    if (!parameterDefinitions) {
        return {
            ...allParametersResult,
            replacedSql: unmarkBraces(allParametersResult.replacedSql),
        };
    }

    // Split parameters by type
    const stringParameters: ParametersValuesMap = {};
    const numberParameters: ParametersValuesMap = {};
    const dateParameters: ParametersValuesMap = {};

    Object.entries(parameterValuesMap).forEach(([key, value]) => {
        const paramDef = parameterDefinitions?.[key];
        const paramType = paramDef?.type;

        if (paramType === 'number') {
            // Validate and convert to number to prevent SQL injection
            if (Array.isArray(value)) {
                numberParameters[key] = value.map(validateAndSanitizeNumber);
            } else {
                numberParameters[key] = validateAndSanitizeNumber(value);
            }
        } else if (paramType === 'date') {
            // Validate date format
            // Note: We don't support multiple dates
            if (Array.isArray(value)) {
                throw new UnexpectedServerError(
                    `Multiple date values not yet supported for parameter "${key}"`,
                );
            }
            dateParameters[key] = validateAndSanitizeDate(value);
        } else {
            stringParameters[key] = value;
        }
    });

    // First replace string parameters (with quotes and escaping)
    let processedSql = liquidRenderedSql;
    if (Object.keys(stringParameters).length > 0) {
        const stringResult = safeReplaceParameters({
            sql: processedSql,
            parameterValuesMap: stringParameters,
            escapeString,
            quoteChar: sqlBuilder.getStringQuoteChar(),
            wrapChar,
            allowEmptyKeys,
        });
        processedSql = stringResult.replacedSql;
    }

    // Then replace date parameters (with CAST wrapper and quotes)
    if (Object.keys(dateParameters).length > 0) {
        const dateResult = safeReplaceParameters({
            sql: processedSql,
            parameterValuesMap: dateParameters,
            escapeString,
            quoteChar: sqlBuilder.getStringQuoteChar(),
            wrapChar,
            cast: 'DATE',
        });
        processedSql = dateResult.replacedSql;
    }

    // Finally replace number parameters (without quotes)
    if (Object.keys(numberParameters).length > 0) {
        const numberResult = unsafeReplaceParametersAsRaw(
            processedSql,
            numberParameters,
        );
        processedSql = numberResult.replacedSql;
    }

    // Return the processed SQL but use the original references from the full parameter scan
    return {
        replacedSql: unmarkBraces(processedSql),
        references: allParametersResult.references,
        missingReferences: allParametersResult.missingReferences,
    };
};
