import { Liquid } from 'liquidjs';
import { CompileError } from '../types/errors';
import {
    escapeParameterValue,
    type ParameterValue,
    type PrimitiveParameterValue,
} from '../types/parameters';

// `escapeString` strips NUL from values, so `{\0` marks a brace as data that
// later template passes (Liquid, `${...}`) must not read.
export const markBracesAsData = (value: string): string =>
    value.replaceAll('{', '{\0');

export const unmarkBraces = (sql: string): string => sql.replaceAll('\0', '');

/**
 * Liquid template engine for SQL rendering.
 * Uses default Liquid delimiters ({% %} for tags, {{ }} for output)
 * to support conditional SQL syntax like:
 *   {% if ld.parameters.grain == "day" %} ${snapshot_date} {% endif %}
 *
 * This is consistent with the existing Lightdash parameter syntax
 * (${ld.parameters.x}) — just using Liquid delimiters instead of ${}.
 *
 * This is separate from the URL template engine (template.ts) which
 * uses custom delimiters (${} for output).
 */
const liquidSqlEngine = new Liquid({
    cache: true,
    strictVariables: false, // Allow missing variables to resolve to falsy
    strictFilters: false,
});

// Only activate Liquid rendering when the SQL contains Lightdash parameter
// or query context references inside {% %} tags. A bare {% without
// ld.parameters/lightdash.parameters/ld.query could be unrelated syntax.
const LIGHTDASH_LIQUID_PATTERN =
    /\{%[^%]*(?:ld|lightdash)\.(?:parameters|query)\b/;

const UNSAFE_PARAMETER_KEY_PARTS = new Set([
    '__proto__',
    'constructor',
    'prototype',
]);

const isSafeParameterKey = (key: string) =>
    !key.split('.').some((part) => UNSAFE_PARAMETER_KEY_PARTS.has(part));

/**
 * Query-time field introspection for a single field.
 * Used internally to derive the ld.query.fields/filters arrays.
 */
export type FieldIntrospection = {
    inQuery: boolean;
    isFiltered: boolean;
};

/**
 * Nested table → field → introspection map.
 * e.g., { events: { event_id: { inQuery: true, isFiltered: false } } }
 */
export type FieldsContext = Record<string, Record<string, FieldIntrospection>>;

type LiquidParameterGroup = Record<
    string,
    PrimitiveParameterValue | Record<string, PrimitiveParameterValue>
>;
type LiquidParameters = Record<
    string,
    PrimitiveParameterValue | LiquidParameterGroup
>;

/**
 * Build a Liquid context from a parameter values map.
 * Maps parameter values into a nested `ld.parameters` structure
 * to match Lightdash's existing parameter syntax:
 *   {% if ld.parameters.grain == "day" %} ...
 *
 * For dotted parameter names like "model.grain", the value is also
 * accessible via just the short name ("grain").
 */
export const buildLiquidContext = (
    parameterValuesMap: Record<string, ParameterValue>,
    fieldsContext?: FieldsContext,
    escapeString?: (value: string) => string,
    // A project range's `.start`/`.end`: nested only, never a short name
    dateRangePartKeys: ReadonlySet<string> = new Set(),
): {
    ld: {
        parameters: LiquidParameters;
        query: { fields: string[]; filters: string[] };
    };
    lightdash: {
        parameters: LiquidParameters;
        query: { fields: string[]; filters: string[] };
    };
} => {
    const parameters: LiquidParameters = {};
    // A project range owns its name: a model parameter's short alias can't replace it
    const dateRangeNames = new Set(
        [...dateRangePartKeys].map((key) => key.replace(/\.(start|end)$/, '')),
    );

    for (const [key, value] of Object.entries(parameterValuesMap)) {
        if (isSafeParameterKey(key)) {
            const escapedValue = escapeParameterValue(value, { escapeString });

            parameters[key] = escapedValue;

            // For dotted names like "model.grain":
            // - expose as short name ("grain") for backwards compatibility
            // - expose as nested object ({ model: { grain: value } }) so Liquid
            //   dot access like ld.parameters.model.grain works
            const parts = key.split('.');
            const shortName = parts[parts.length - 1];
            if (parts.length === 3) {
                // A model date range's end: only ld.parameters.model.range.start|end
                const [tableName, rangeName, end] = parts;
                const table = parameters[tableName];
                const tableParameters: LiquidParameterGroup =
                    typeof table === 'object' && !Array.isArray(table)
                        ? table
                        : {};
                const range = tableParameters[rangeName];
                tableParameters[rangeName] = {
                    ...(typeof range === 'object' && !Array.isArray(range)
                        ? range
                        : {}),
                    [end]: escapedValue,
                };
                parameters[tableName] = tableParameters;
            } else if (shortName !== key) {
                if (
                    !dateRangePartKeys.has(key) &&
                    !dateRangeNames.has(shortName)
                ) {
                    parameters[shortName] = escapedValue;
                }

                const [tableName, paramName] = parts;
                const existing = parameters[tableName];
                if (
                    existing !== undefined &&
                    typeof existing === 'object' &&
                    !Array.isArray(existing)
                ) {
                    existing[paramName] = escapedValue;
                } else {
                    parameters[tableName] = { [paramName]: escapedValue };
                }
            }
        }
    }

    // Derive flat arrays from fieldsContext for the
    // ld.query.fields/filters "contains" syntax:
    //   {% if ld.query.fields contains "events.event_id" %}
    const queryFields: string[] = [];
    const queryFilters: string[] = [];

    for (const [tableName, tableFields] of Object.entries(
        fieldsContext ?? {},
    )) {
        for (const [fieldName, introspection] of Object.entries(tableFields)) {
            const dottedId = `${tableName}.${fieldName}`;
            if (introspection.inQuery) {
                queryFields.push(dottedId);
            }
            if (introspection.isFiltered) {
                queryFilters.push(dottedId);
            }
        }
    }

    const query = { fields: queryFields, filters: queryFilters };

    return {
        ld: { parameters, query },
        lightdash: { parameters, query },
    };
};

/**
 * Render Liquid template blocks in SQL using parameter values.
 *
 * This function evaluates Liquid if/elsif/else/endif blocks in dimension/metric
 * SQL at query time, when parameter values are known.
 *
 * @param sql - The compiled SQL that may contain Liquid template blocks
 * @param parameterValuesMap - Map of parameter names to their current values
 * @returns The SQL with Liquid blocks evaluated and resolved
 *
 * @example
 * ```ts
 * const sql = `{% if ld.parameters.grain == "day" %} DATE_TRUNC('day', "events".report_date)
 *   {% elsif ld.parameters.grain == "week" %} DATE_TRUNC('week', "events".report_date)
 *   {% else %} "events".report_date
 *   {% endif %}`;
 *
 * renderLiquidSql(sql, { grain: 'day' });
 * // => ' DATE_TRUNC(\'day\', "events".report_date)\n'
 * ```
 */
export const renderLiquidSql = (
    sql: string,
    parameterValuesMap: Record<string, ParameterValue>,
    fieldsContext?: FieldsContext,
    escapeString?: (value: string) => string,
    dateRangePartKeys?: ReadonlySet<string>,
): string => {
    // Only process SQL that contains Lightdash parameter or field references in Liquid tags.
    // This avoids accidentally processing unrelated {% %} syntax.
    if (!LIGHTDASH_LIQUID_PATTERN.test(sql)) {
        return sql;
    }

    try {
        const context = buildLiquidContext(
            parameterValuesMap,
            fieldsContext,
            escapeString,
            dateRangePartKeys,
        );
        // `$\0{` sets the template's own references apart from any `${` that
        // Liquid emits from a value, which must stay data.
        const rendered = String(
            liquidSqlEngine.parseAndRenderSync(
                sql.replace(/\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\}|\$\{/g, (match) =>
                    match === '${' ? '$\0{' : match,
                ),
                context,
            ),
        );
        return rendered.replaceAll('${', '${\0').replaceAll('$\0{', '${');
    } catch (error) {
        if (error instanceof CompileError) {
            throw error;
        }

        // If Liquid parsing fails (e.g., malformed syntax or unrelated {% in SQL),
        // fall back to the original SQL so we don't break existing queries
        return sql;
    }
};
