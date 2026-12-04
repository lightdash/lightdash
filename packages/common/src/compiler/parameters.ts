/**
 * Utility functions for handling SQL parameter references
 */

import betterAjvErrors from '@sidvind/better-ajv-errors';
import Ajv from 'ajv';
import AjvErrors from 'ajv-errors';
import {
    isReservedParameterName,
    mergeReservedNames,
} from '../parameters/reservedParameters';
import lightdashDbtYamlSchema from '../schemas/json/lightdash-dbt-2.0.json';
import { CompileError } from '../types/errors';
import {
    InlineErrorType,
    type CompiledTable,
    type Explore,
    type InlineError,
    type Table,
} from '../types/explore';
import { DimensionType } from '../types/field';
import {
    isLightdashParameterOption,
    type LightdashProjectParameter,
} from '../types/lightdashProjectConfig';
import type {
    ParameterDefinitions,
    ParametersValuesMap,
} from '../types/parameters';

// Regex for SQL parameter substitution - requires the full ${...} syntax.
// Used by `replaceLightdashValues` to find substitution sites.
export const parameterRegex =
    /\$\{(?:lightdash|ld)\.parameters\.(\w+(?:\.\w+)?)\}/g;

// Broader regex that also matches bare `ld.parameters.X` references — used to catch
// references inside Liquid template tags (e.g. `{% if ld.parameters.grain == "day" %}`).
// The lookbehind requires a non-word,
// non-dot boundary before `ld`/`lightdash` so identifiers like `myld.parameters.x`
// don't false-match.
const parameterReferencePattern =
    /(?<![\w.])(?:lightdash|ld)\.parameters\.(\w+(?:\.\w+)?)/g;

const formatPlaceholderPattern = /\$\{([^}]+)\}/g;
const quotedStringPattern = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g;
const parameterOperandPattern =
    /^(?:lightdash|ld)\.parameters\.(\w+(?:\.\w+)?)$/;

export enum LightdashParameters {
    PREFIX = 'lightdash.parameters',
    PREFIX_SHORT = 'ld.parameters',
}

const matchAll = (input: string, regex: RegExp): string[] => {
    const matches = input.match(regex);
    if (!matches) return [];
    return matches.map((match) => match.replace(regex, '$1'));
};

/**
 * Single source of truth for extracting parameter references from a templated SQL or
 * format string. Detects `${ld.parameters.X}` substitution sites, conditional format
 * placeholders, and bare references in Liquid templates (only when `{%` is present).
 *
 * @param sources - One or more strings to scan (e.g. compiled SQL, sql_from, format string).
 * @returns A deduplicated array of parameter names.
 */
export const getParameterReferences = (
    ...sources: (string | undefined)[]
): string[] => {
    const references = new Set<string>();
    sources.forEach((source) => {
        if (!source || typeof source !== 'string') return;
        // Always match ${...} substitution sites.
        matchAll(source, parameterRegex).forEach((name) =>
            references.add(name),
        );
        matchAll(source, formatPlaceholderPattern).forEach((expression) => {
            // Quoted text and ternary output branches are literals, not parameter reads.
            const unquoted = expression.replace(quotedStringPattern, ' ');
            const questionIndex = unquoted.indexOf('?');
            if (
                questionIndex === -1 ||
                unquoted.indexOf(':', questionIndex + 1) === -1
            ) {
                return;
            }
            const condition = unquoted.slice(0, questionIndex);
            condition.split(/==|!=/).forEach((operand) => {
                const match = operand.trim().match(parameterOperandPattern);
                if (match) references.add(match[1]);
            });
        });
        // If the source contains Liquid tags, also match bare references inside them.
        if (source.includes('{%')) {
            matchAll(source, parameterReferencePattern).forEach((name) =>
                references.add(name),
            );
        }
    });
    return [...references];
};

export const validateParameterReferences = (
    tableName: string,
    parameterReferences: string[],
    availableParameters: string[],
) => {
    const missingParameters = parameterReferences.filter(
        (p) => !availableParameters.includes(p),
    );

    if (missingParameters.length > 0) {
        // When a short-form reference (e.g. `attribution_source`) doesn't match
        // but a model-prefixed parameter does (e.g. `model.attribution_source`),
        // surface the correct full reference so the user knows what to write.
        const hints = missingParameters.reduce<string[]>((acc, missing) => {
            if (missing.includes('.')) return acc;
            const matches = availableParameters.filter((p) =>
                p.endsWith(`.${missing}`),
            );
            if (matches.length === 0) return acc;
            const suggestions = matches
                .map((m) => `\${lightdash.parameters.${m}}`)
                .join(' or ');
            acc.push(
                `"${missing}" is a model-level parameter — use the model name prefix: ${suggestions}`,
            );
            return acc;
        }, []);

        const hintMsg = hints.length > 0 ? ` Hint: ${hints.join('; ')}` : '';

        throw new CompileError(
            `Failed to compile explore "${tableName}". Missing parameters: ${missingParameters.join(
                ', ',
            )}.${hintMsg}`,
            {},
        );
    }
};

/**
 * Get all available parameter names for a project and explore
 * @param projectParameters - The project parameters
 * @param exploreParameters - The explore parameters
 * @returns An array of available parameter names
 */
export const getAvailableParameterNames = (
    projectParameters: Record<string, LightdashProjectParameter> | undefined,
    exploreParameters: Record<string, LightdashProjectParameter> | undefined,
): string[] =>
    mergeReservedNames(
        Object.keys(projectParameters || {}).concat(
            Object.keys(exploreParameters || {}),
        ),
    );

/** Whether any reference is a reserved (system-owned) parameter. */
export const hasReservedParameterReference = (
    parameterReferences: string[],
): boolean => parameterReferences.some(isReservedParameterName);

/**
 * Which referenced parameters still need a value (no value and no default). Both checks
 * use key presence, so an explicit falsy value or default (`0`, `''`, `[]`) counts as
 * supplied, matching the backend's `default !== undefined`. Reserved params never count.
 */
export const getMissingRequiredParameters = (
    parameterReferences: string[],
    parameterValues: ParametersValuesMap | undefined,
    parameterDefinitions: ParameterDefinitions | undefined,
): string[] =>
    parameterReferences.filter((name) => {
        if (isReservedParameterName(name)) return false;
        const hasValue = name in (parameterValues ?? {});
        const definition = parameterDefinitions?.[name];
        const hasDefault =
            definition !== undefined &&
            ('default' in definition ||
                definition.default_from_dimension !== undefined);
        return !hasValue && !hasDefault;
    });

/**
 * Get all available parameter names for a project and explore
 * @param exploreParameters - The explore parameters
 * @param includedTables - The included tables
 * @returns An array of available parameter names
 */
export const getAvailableParametersFromTables = (
    includedTables: (Table | CompiledTable)[],
): Record<string, LightdashProjectParameter> =>
    includedTables.reduce((acc, table) => {
        const tableParameters = Object.keys(table.parameters || {}).reduce<
            Record<string, LightdashProjectParameter>
        >((acc2, p) => {
            const parameter = table.parameters?.[p];
            if (!parameter) {
                return acc2;
            }

            // Use the original table name for parameters if available, otherwise use the current name
            const tableName = table.originalName ?? table.name;
            const parameterKey = `${tableName}.${p}`;

            return {
                ...acc2,
                [parameterKey]: {
                    ...parameter,
                    type: parameter.type || 'string',
                },
            };
        }, {});

        return {
            ...acc,
            ...tableParameters,
        };
    }, {});

/** Table-scoped plus explore-level parameter definitions for an explore (empty when absent). */
export const getExploreParameterDefinitions = (
    explore: Explore | undefined,
): Record<string, LightdashProjectParameter> =>
    explore
        ? {
              ...getAvailableParametersFromTables(
                  Object.values(explore.tables),
              ),
              ...(explore.parameters ?? {}),
          }
        : {};

/**
 * Every parameter name referenced anywhere in an explore's compiled SQL —
 * joins, table sql_where, and each field's SQL. These are the parameters whose
 * values can change what a query against the explore returns.
 */
export const getExploreParameterReferences = (explore: Explore): string[] => {
    const references = new Set<string>();
    explore.joinedTables.forEach((join) => {
        join.parameterReferences?.forEach((name) => references.add(name));
    });
    Object.values(explore.tables).forEach((table) => {
        table.parameterReferences?.forEach((name) => references.add(name));
        [
            ...Object.values(table.dimensions),
            ...Object.values(table.metrics),
        ].forEach((field) => {
            field.parameterReferences?.forEach((name) => references.add(name));
        });
    });
    return [...references];
};

/**
 * The subset of user parameter definitions that are actually referenced. A referenced
 * name with no user definition (e.g. a reserved system variable referenced on its own)
 * is excluded, so callers only surface user-editable parameters.
 */
export const getReferencedParameterDefinitions = (
    definitions: Record<string, LightdashProjectParameter>,
    references: string[] | undefined,
): Record<string, LightdashProjectParameter> =>
    Object.fromEntries(
        Object.entries(definitions).filter(([key]) =>
            references?.includes(key),
        ),
    );

/** Project- and model-level definitions merged (model wins), filtered to the parameters the explore actually references. */
export const getReferencedExploreParameterDefinitions = (
    explore: Explore,
    projectParameterDefinitions: ParameterDefinitions = {},
): ParameterDefinitions =>
    getReferencedParameterDefinitions(
        {
            ...projectParameterDefinitions,
            ...getExploreParameterDefinitions(explore),
        },
        getExploreParameterReferences(explore),
    );

// Max and min return one of the dimension's values, so the dimension must hold the parameter's kind of value
const dataDefaultDimensionTypes: Record<
    NonNullable<LightdashProjectParameter['type']>,
    DimensionType[]
> = {
    string: [DimensionType.STRING],
    number: [DimensionType.NUMBER],
    date: [DimensionType.DATE, DimensionType.TIMESTAMP],
};

/** Warnings for data defaults the explore references whose source cannot resolve. */
export const getParameterDataDefaultWarnings = (
    explore: Explore,
    projectParameters: Record<string, LightdashProjectParameter> | undefined,
    tables: Record<string, Table>,
): InlineError[] => {
    const definitions = {
        ...projectParameters,
        ...getExploreParameterDefinitions(explore),
    };
    return getExploreParameterReferences(explore).flatMap((name) => {
        const source = definitions[name]?.default_from_dimension;
        if (!source) return [];
        const parameterType = definitions[name].type ?? 'string';
        const table = tables[source.model];
        const dimension = table?.dimensions[source.dimension];
        const references = dimension
            ? getParameterReferences(
                  table.sqlTable,
                  table.sqlWhere,
                  dimension.sql,
              )
            : [];
        const sourceDefinitions = table
            ? { ...definitions, ...getAvailableParametersFromTables([table]) }
            : definitions;
        const other = references.find(
            (reference) =>
                reference !== name &&
                sourceDefinitions[reference]?.default_from_dimension,
        );
        let problem: string | null = null;
        if (!table) problem = `model "${source.model}" does not exist`;
        else if (!dimension)
            problem = `model "${source.model}" has no dimension "${source.dimension}"`;
        else if (references.includes(name))
            problem = 'its SQL references the parameter itself';
        else if (other)
            problem = `its SQL references parameter "${other}", which also takes its default from the data`;
        else if (
            !dataDefaultDimensionTypes[parameterType].includes(dimension.type)
        )
            problem = `a ${dimension.type} dimension can't give a ${parameterType} parameter its default`;
        return problem
            ? [
                  {
                      type: InlineErrorType.FIELD_ERROR,
                      message: `The default of parameter "${name}" (${source.aggregate} of ${source.model}.${source.dimension}) can't be loaded: ${problem}.`,
                  },
              ]
            : [];
    });
};

/** A definition's option values as raw values, or null when options aren't statically declared. */
export const getParameterOptionValues = (
    definition: LightdashProjectParameter,
): (string | number)[] | null =>
    definition.options
        ? definition.options.map((option) =>
              isLightdashParameterOption(option) ? option.value : option,
          )
        : null;

/**
 * Validate parameter names. Only bad-pattern names are invalid; names colliding with a
 * reserved parameter are returned separately so callers can warn (the user param wins).
 */
export const validateParameterNames = (
    parameters: Record<string, LightdashProjectParameter> | undefined,
) => {
    const validNamePattern = /^[a-zA-Z0-9_-]+$/;
    const parameterNames = Object.keys(parameters || {});
    const invalidParameters = parameterNames.filter(
        (paramName) => !validNamePattern.test(paramName),
    );
    const reservedParameters = parameterNames.filter((paramName) =>
        isReservedParameterName(paramName),
    );
    return {
        isInvalid: invalidParameters.length > 0,
        invalidParameters,
        reservedParameters,
    };
};

// Lazy-initialized AJV validator to avoid module-level side effects
let cached: {
    schema: object;
    validator: ReturnType<Ajv['compile']>;
} | null = null;

const getParametersSchemaAndValidator = ():
    | { schema: object; validator: ReturnType<Ajv['compile']> }
    | undefined => {
    if (!cached) {
        const parametersSchema =
            lightdashDbtYamlSchema.$defs?.modelMeta?.properties?.parameters;
        if (!parametersSchema) {
            // eslint-disable-next-line no-console
            console.warn(
                'Parameters schema not found in lightdash-dbt-2.0.json — expected $defs.modelMeta.properties.parameters. Skipping parameter config validation.',
            );
            return undefined;
        }
        const ajv = new Ajv({
            coerceTypes: true,
            allowUnionTypes: true,
            allErrors: true,
        });
        AjvErrors(ajv);
        cached = {
            schema: parametersSchema,
            validator: ajv.compile(parametersSchema),
        };
    }
    return cached;
};

/**
 * Validate parameter configuration using AJV against the JSON schema.
 */
export const validateParameterConfiguration = (
    parameters: Record<string, LightdashProjectParameter> | undefined,
): { isValid: boolean; error: string | null } => {
    if (!parameters || Object.keys(parameters).length === 0) {
        return { isValid: true, error: null };
    }

    const schemaAndValidator = getParametersSchemaAndValidator();
    if (!schemaAndValidator) {
        return { isValid: true, error: null };
    }

    const { schema, validator } = schemaAndValidator;

    if (!validator(parameters)) {
        const error = betterAjvErrors(
            schema,
            parameters,
            validator.errors || [],
            { indent: 2 },
        );
        return {
            isValid: false,
            error: error || 'Invalid parameter configuration',
        };
    }

    return { isValid: true, error: null };
};
