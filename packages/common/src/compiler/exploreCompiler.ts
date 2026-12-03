import {
    dataDefaultLookupWarning,
    getUnreadableDateDefaults,
    unreadableDateDefaultsMessage,
} from '../parameters/parameterDefaults';
import { type DbtRawModelNode, type SupportedDbtAdapter } from '../types/dbt';
import { CompileError } from '../types/errors';
import {
    InlineErrorType,
    type CompiledExploreJoin,
    type CompiledTable,
    type Explore,
    type ExploreJoin,
    type InlineError,
    type Table,
} from '../types/explore';
import {
    DimensionType,
    friendlyName,
    getDefaultLevelOfDetailAggregate,
    GRAIN_METRIC_BASE_TYPES,
    isCompiledDimension,
    isCustomBinDimension,
    isGrainMetricBaseType,
    isNonAggregateMetric,
    isPostCalculationMetric,
    LEVEL_OF_DETAIL_AGGREGATES,
    LevelOfDetailType,
    MetricType,
    type CompiledCustomDimension,
    type CompiledCustomSqlDimension,
    type CompiledDimension,
    type CompiledMetric,
    type CompiledMetricLevelOfDetail,
    type CompiledMetricRelativeDateFilter,
    type CompiledMetricSemiAdditive,
    type CompiledMetricTimestampFilter,
    type CustomDimension,
    type CustomSqlDimension,
    type Dimension,
    type FieldCompilationError,
    type Metric,
} from '../types/field';
import {
    isRelativeDateFilterOperator,
    type ModelRequiredFilterRule,
} from '../types/filter';
import { type LightdashProjectConfig } from '../types/lightdashProjectConfig';
import {
    isMetricsExplorerCompatibleDimension,
    METRICS_EXPLORER_FILTER_OPERATORS,
} from '../types/metricsExplorer';
import { type PreAggregateDef } from '../types/preAggregate';
import {
    dateGranularityToTimeFrameMap,
    type DateGranularity,
} from '../types/timeFrames';
import { type WarehouseSqlBuilder } from '../types/warehouse';
import { getItemId } from '../utils/item';
import { timeFrameConfigs } from '../utils/timeFrames';
import {
    expandFieldsWithSetsLenient,
    expandJoinFields,
} from './fieldSetExpander';
import { renderFilterRuleSqlFromField } from './filtersCompiler';
import {
    getCategoriesFromResource,
    getSpotlightConfigurationForResource,
} from './lightdashProjectConfig';
import {
    getAvailableParameterNames,
    getAvailableParametersFromTables,
    getParameterReferences,
    validateParameterConfiguration,
    validateParameterNames,
    validateParameterReferences,
} from './parameters';
import {
    getChainedDataDefaultParameters,
    getCircularDataDefaultParameters,
    getMissingDataDefaultDimensionParameters,
} from './queryParameterReferences';
import {
    getReferencedDimensionCaseInsensitive,
    getReferencedTable,
} from './referenceLookup';
import {
    getAllReferences,
    getParsedReference,
    lightdashVariablePattern,
    parseAllReferences,
} from './references';

export {
    getAllReferences,
    getParsedReference,
    lightdashVariablePattern,
    parseAllReferences,
};

const lightdashTableColumnReferenceSearchPattern = /\$\{TABLE\}\.(\w+)/g;

/**
 * Regex pattern to detect SQL aggregation functions.
 * Used to allow dimension references in non-aggregate metrics when
 * the SQL itself contains an aggregation function (common pattern).
 *
 * Matches: sum(, count(, avg(, etc. with word boundary to avoid false positives
 * like "summary" matching "sum".
 */
// Diamond metric references repeat the same recorded filter predicate
const uniqByFilterId = <T extends { id: string }>(filters: T[]): T[] =>
    filters.filter(
        (filter, index) =>
            filters.findIndex((other) => other.id === filter.id) === index,
    );

const SQL_AGGREGATION_FUNCTIONS_PATTERN =
    /\b(sum|count_if|countif|count|avg|average|max_by|min_by|min|max|median|stddev|stddev_pop|stddev_samp|variance|var_pop|var_samp|percentile|percentile_cont|percentile_disc|count_distinct|approx_count_distinct|any_value|array_agg|string_agg|group_concat|listagg|corr|covar_pop|covar_samp|mode|approx_percentile)\s*\(/i;

/**
 * Check if the SQL contains any aggregation functions.
 *
 * This is used to determine if a non-aggregate metric with dimension references
 * should be allowed. It's common to define metrics as type:number
 * with aggregation functions in the SQL field. These are valid in Lightdash
 * because the aggregation happens in the SQL itself.
 *
 * @param sql - The SQL expression to check
 * @returns True if the SQL contains aggregation functions, false otherwise
 */
export const sqlContainsAggregation = (
    sql: string | undefined | null,
): boolean => {
    if (!sql) return false;
    return SQL_AGGREGATION_FUNCTIONS_PATTERN.test(sql);
};

/**
 * Check if any of the given ${} references appear inside an SQL aggregation
 * function call. This is used to distinguish:
 * - `sum(${max_value})` — ref IS inside aggregation (nested aggregate)
 * - `sum(raw_col) / ${count_records}` — ref is NOT inside aggregation
 *
 * Uses a simple parenthesis-depth approach: track aggregation function
 * positions and check if references fall within their parentheses.
 */
export const sqlAggregationWrapsReferences = (
    sql: string,
    refNames: string[],
): boolean => {
    if (!sql || refNames.length === 0) return false;

    // Build a pattern that matches aggregation functions with opening paren
    const aggPattern = new RegExp(
        SQL_AGGREGATION_FUNCTIONS_PATTERN.source,
        'gi',
    );

    // Find all aggregation function positions and their matching close-paren
    const aggRanges: Array<{ start: number; end: number }> = [];
    let match: RegExpExecArray | null;
    // eslint-disable-next-line no-cond-assign
    while ((match = aggPattern.exec(sql)) !== null) {
        const openParenPos = sql.indexOf('(', match.index + match[1].length);
        if (openParenPos !== -1) {
            // Find the matching close paren by tracking depth
            let depth = 1;
            let pos = openParenPos + 1;
            while (pos < sql.length && depth > 0) {
                if (sql[pos] === '(') depth += 1;
                else if (sql[pos] === ')') depth -= 1;
                pos += 1;
            }
            if (depth === 0) {
                aggRanges.push({ start: openParenPos, end: pos - 1 });
            }
        }
    }

    if (aggRanges.length === 0) return false;

    // Check if any of the references appear inside any aggregation range
    return refNames.some((refName) => {
        const refPattern = new RegExp(
            `\\$\\{${refName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`,
            'g',
        );
        let refMatch: RegExpExecArray | null;
        // eslint-disable-next-line no-cond-assign
        while ((refMatch = refPattern.exec(sql)) !== null) {
            const refPos = refMatch.index;
            if (
                aggRanges.some(
                    (range) => refPos > range.start && refPos < range.end,
                )
            ) {
                return true;
            }
        }
        return false;
    });
};

type FieldContext = {
    fieldType:
        | 'metric'
        | 'dimension'
        | 'custom_dimension'
        | 'join'
        | 'sql_where';
    fieldName: string;
};
/**
 * Validate metric spotlight `default_segment` / `default_filter` at compile time.
 * Stricter than the segment_by/filter_by allowlists: a wrong default silently
 * produces a wrong landing view in the Metrics Explorer, so we hard-fail.
 * Only runs when the optional fields are present — existing configs are untouched.
 */
const validateSpotlightDefaults = (
    metric: Metric,
    tables: Record<string, Table>,
): void => {
    const { spotlight } = metric;
    if (!spotlight) return;

    // Resolve a default's reference exactly like metric.filters does, so
    // bare ("status") and joined ("customers.first_name") refs both work.
    const resolveDimension = (ref: string): Dimension | undefined => {
        const { refTable, refName } = getParsedReference(ref, metric.table);
        return getReferencedDimensionCaseInsensitive(refTable, refName, tables);
    };

    // Allowlists store bare dimension names (matched against dimension.name in
    // the explorer), but accept the fully-qualified ref too.
    const isInAllowlist = (allowlist: string[], ref: string): boolean => {
        const { refName } = getParsedReference(ref, metric.table);
        return allowlist.includes(ref) || allowlist.includes(refName);
    };

    if (spotlight.defaultSegment !== undefined) {
        const ref = spotlight.defaultSegment;
        if (spotlight.segmentBy && !isInAllowlist(spotlight.segmentBy, ref)) {
            throw new CompileError(
                `Metric "${metric.name}": default_segment '${ref}' must be one of segment_by: [${spotlight.segmentBy.join(
                    ', ',
                )}]`,
            );
        }
        const dimension = resolveDimension(ref);
        const isSegmentable =
            dimension !== undefined &&
            isMetricsExplorerCompatibleDimension(dimension);
        if (!isSegmentable) {
            throw new CompileError(
                `Metric "${metric.name}": default_segment '${ref}' must reference an existing dimension that is segmentable (string or boolean)`,
            );
        }
    }

    if (spotlight.defaultFilter !== undefined) {
        const { fieldRef } = spotlight.defaultFilter.target;
        if (
            spotlight.filterBy &&
            !isInAllowlist(spotlight.filterBy, fieldRef)
        ) {
            throw new CompileError(
                `Metric "${metric.name}": default_filter dimension '${fieldRef}' must be one of filter_by: [${spotlight.filterBy.join(
                    ', ',
                )}]`,
            );
        }
        if (resolveDimension(fieldRef) === undefined) {
            throw new CompileError(
                `Metric "${metric.name}": default_filter references an unknown dimension '${fieldRef}'`,
            );
        }
        if (
            !METRICS_EXPLORER_FILTER_OPERATORS.includes(
                spotlight.defaultFilter.operator,
            )
        ) {
            throw new CompileError(
                `Metric "${metric.name}": default_filter uses operator '${spotlight.defaultFilter.operator}' which is not supported in the Metrics Explorer (use 'is' or 'is not')`,
            );
        }
    }
};

const getDimensionFromRequiredFilter = ({
    requiredFilter,
    baseTable,
    tables,
}: {
    requiredFilter: ModelRequiredFilterRule;
    baseTable: string;
    tables: Record<string, Table>;
}): Dimension | undefined => {
    const { refTable, refName } = getParsedReference(
        requiredFilter.target.fieldRef,
        baseTable,
    );
    return getReferencedDimensionCaseInsensitive(refTable, refName, tables);
};

const getHiddenRequiredFilterRefs = ({
    requiredFilters,
    baseTable,
    tables,
}: {
    requiredFilters: ModelRequiredFilterRule[] | undefined;
    baseTable: string;
    tables: Record<string, Table>;
}): string[] => {
    if (!requiredFilters || requiredFilters.length === 0) {
        return [];
    }

    return requiredFilters
        .filter((requiredFilter) => {
            const dimension = getDimensionFromRequiredFilter({
                requiredFilter,
                baseTable,
                tables,
            });
            return dimension?.hidden === true;
        })
        .map((requiredFilter) => requiredFilter.target.fieldRef);
};

export const getTableColumnReferences = (raw: string): string[] =>
    Array.from(
        new Set(
            [
                ...raw.matchAll(lightdashTableColumnReferenceSearchPattern),
            ].flatMap((match) => (match[1] === undefined ? [] : [match[1]])),
        ),
    );

/**
 * Returns the fields of `table` that `fieldNames` depend on through their SQL
 * or metric filters, following references transitively.
 */
const getFieldDependenciesInTable = (
    fieldNames: string[],
    table: Table,
): Set<string> => {
    const dependencies = new Set<string>();
    const toVisit = [...fieldNames];
    let fieldName = toVisit.pop();
    while (fieldName !== undefined) {
        const field = table.dimensions[fieldName] ?? table.metrics[fieldName];
        const references = field
            ? [
                  ...parseAllReferences(field.sql, table.name),
                  ...(table.metrics[fieldName]?.filters ?? []).map((filter) =>
                      getParsedReference(filter.target.fieldRef, table.name),
                  ),
              ]
            : [];
        references.forEach(({ refTable, refName }) => {
            if (refTable === table.name && !dependencies.has(refName)) {
                dependencies.add(refName);
                toVisit.push(refName);
            }
        });
        fieldName = toVisit.pop();
    }
    return dependencies;
};

export type UncompiledExplore = {
    name: string;
    label: string;
    tags: string[];
    baseTable: string;
    /** @deprecated Use groups instead */
    groupLabel?: string;
    groups?: string[];
    joinedTables: ExploreJoin[];
    tables: Record<string, Table>;
    targetDatabase: SupportedDbtAdapter;
    sqlWhere?: string;
    warehouse?: string;
    ymlPath?: string;
    sqlPath?: string;
    joinAliases?: Record<string, Record<string, string>>;
    spotlightConfig?: LightdashProjectConfig['spotlight'];
    aiHint?: string | string[];
    customMeta?: Explore['customMeta'];
    meta: DbtRawModelNode['meta'];
    databricksCompute?: string;
    projectParameters?: LightdashProjectConfig['parameters'];
    preAggregates?: PreAggregateDef[];
    caseSensitive?: boolean;
    combineJoinedFields?: boolean;
    projectDefaults?: LightdashProjectConfig['defaults'];
};

/**
 * Options for the ExploreCompiler.
 */
export type ExploreCompilerOptions = {
    /**
     * When enabled, fields that fail to compile will be marked with a
     * compilationError instead of causing the entire explore to fail.
     * This allows users to still access other fields in the explore.
     */
    allowPartialCompilation?: boolean;
};

export const showUnderlyingValuesWarning = (
    context: string,
    problem: string,
): InlineError => ({
    type: InlineErrorType.SHOW_UNDERLYING_VALUES_ERROR,
    message: `${context}: ${problem} The reference will be ignored.`,
});

export class ExploreCompiler {
    private readonly warehouseClient: WarehouseSqlBuilder;

    private readonly options: ExploreCompilerOptions;

    constructor(
        warehouseClient: WarehouseSqlBuilder,
        options: ExploreCompilerOptions = {},
    ) {
        this.warehouseClient = warehouseClient;
        this.options = options;
    }

    compileExplore({
        name,
        label,
        tags,
        baseTable,
        joinedTables,
        tables,
        targetDatabase,
        groupLabel,
        groups,
        warehouse,
        ymlPath,
        sqlPath,
        spotlightConfig,
        meta,
        databricksCompute,
        aiHint,
        customMeta,
        projectParameters,
        preAggregates,
        caseSensitive,
        combineJoinedFields,
        projectDefaults,
    }: UncompiledExplore): Explore {
        // Check that base table exists (always required)
        if (!tables[baseTable]) {
            throw new CompileError(
                `Failed to compile explore "${name}". Tried to find base table but cannot find table with name "${baseTable}"`,
                {},
            );
        }

        const hiddenRequiredFilterRefs = getHiddenRequiredFilterRefs({
            requiredFilters: tables[baseTable].requiredFilters,
            baseTable,
            tables,
        });

        if (hiddenRequiredFilterRefs.length > 0) {
            throw new CompileError(
                `Failed to compile explore "${name}". Hidden fields can't be used in default_filters or required_filters: ${hiddenRequiredFilterRefs.join(
                    ', ',
                )}.`,
                {},
            );
        }

        // Collect warnings for partial compilation
        const exploreWarnings: InlineError[] = [];

        // Collect warnings from the base table (e.g. unresolved custom granularities, duplicate field names)
        if (tables[baseTable].warnings) {
            exploreWarnings.push(...(tables[baseTable].warnings ?? []));
        }

        // Filter joined tables - skip missing tables when partial compilation is enabled
        const validJoinedTables = this.options.allowPartialCompilation
            ? joinedTables.filter((join) => {
                  if (tables[join.table] === undefined) {
                      exploreWarnings.push({
                          type: InlineErrorType.MISSING_TABLE,
                          message: `Join "${join.alias || join.table}" to table "${join.table}" was skipped because the model is not available in this project. Check that the model exists, is included by the project's tags/selector, and compiles successfully, then refresh the project.`,
                      });
                      return false;
                  }
                  return true;
              })
            : joinedTables;

        // Validate all joined tables exist (only when partial compilation is disabled)
        if (!this.options.allowPartialCompilation) {
            joinedTables.forEach((join) => {
                if (!tables[join.table]) {
                    throw new CompileError(
                        `Failed to compile explore "${name}". Tried to join table "${join.table}" to "${baseTable}" but cannot find table with name "${join.table}"`,
                        {},
                    );
                }
            });
        }

        const aliases = [
            baseTable,
            ...validJoinedTables.map((join) => join.alias || join.table),
        ];
        if (aliases.length !== new Set(aliases).size) {
            throw new CompileError(
                `Failed to compile explore "${name}". Cannot join to the same table multiple times table in an explore. Use an 'alias'`,
                {},
            );
        }

        const {
            isInvalid: hasInvalidParameterNames,
            invalidParameters,
            reservedParameters,
        } = validateParameterNames(meta.parameters);

        if (hasInvalidParameterNames) {
            throw new CompileError(
                `Failed to compile explore "${name}". Invalid parameter names: ${invalidParameters.join(
                    ', ',
                )}.`,
                { invalidParameters },
            );
        }

        // Collisions with a reserved name don't fail compilation: the user parameter wins.
        // Warn so the override is discoverable rather than silent.
        if (reservedParameters.length > 0) {
            exploreWarnings.push({
                type: InlineErrorType.INVALID_PARAMETER,
                message: `Parameter${
                    reservedParameters.length > 1 ? 's' : ''
                } ${reservedParameters.join(', ')} ${
                    reservedParameters.length > 1 ? 'override' : 'overrides'
                } a reserved system variable and will take priority over it.`,
            });
        }

        const { isValid, error: paramConfigError } =
            validateParameterConfiguration(meta.parameters);

        if (!isValid) {
            exploreWarnings.push({
                type: InlineErrorType.INVALID_PARAMETER,
                message: `Invalid parameter configuration: ${paramConfigError}`,
            });
        }

        const unreadableDateDefaults = getUnreadableDateDefaults(
            meta.parameters,
        );
        if (unreadableDateDefaults.length > 0) {
            exploreWarnings.push({
                type: InlineErrorType.INVALID_PARAMETER,
                message: unreadableDateDefaultsMessage(unreadableDateDefaults),
            });
        }

        const includedTables: Record<string, Table> = {
            [baseTable]: tables[baseTable],
        };
        validJoinedTables.forEach((join) => {
            const joinTableName = join.alias || tables[join.table].name;
            const joinTableLabel =
                join.label ||
                (join.alias && friendlyName(join.alias)) ||
                tables[join.table].label;
            const joinDescription =
                join.description !== undefined
                    ? join.description
                    : tables[join.table].description;

            const fieldSelection = join.fields
                ? expandJoinFields(join.fields, tables[join.table])
                : undefined;
            const isSelected = (isListed: boolean) =>
                fieldSelection === undefined ||
                (fieldSelection.mode === 'include' ? isListed : !isListed);

            if (fieldSelection?.mode === 'exclude') {
                const unknownExclusions = fieldSelection.fields.filter(
                    (field) =>
                        !tables[join.table].dimensions[field] &&
                        !tables[join.table].metrics[field],
                );
                if (unknownExclusions.length > 0) {
                    exploreWarnings.push({
                        type: InlineErrorType.FIELD_ERROR,
                        message: `Join "${joinTableName}" excludes unknown field${
                            unknownExclusions.length > 1 ? 's' : ''
                        } ${unknownExclusions
                            .map((field) => `"${field}"`)
                            .join(', ')} from table "${join.table}"`,
                    });
                }
            }

            const requiredDimensionsForJoin = parseAllReferences(
                join.sqlOn,
                join.table,
            ).reduce<string[]>((acc, reference) => {
                if (reference.refTable === joinTableName) {
                    acc.push(reference.refName);
                }
                return acc;
            }, []);

            const tableDimensions = tables[join.table].dimensions;
            const isFieldListed = (fieldName: string) =>
                !!fieldSelection?.fields.includes(fieldName);
            const isDimensionVisible = (dimensionKey: string) => {
                const dimension = tableDimensions[dimensionKey];
                // Time interval dimensions follow their base dimension
                const isTimeIntervalBaseDimensionListed =
                    (dimension.timeInterval || dimension.customTimeInterval) &&
                    dimension.timeIntervalBaseDimensionName
                        ? isFieldListed(dimension.timeIntervalBaseDimensionName)
                        : false;
                return isSelected(
                    isFieldListed(dimensionKey) ||
                        isTimeIntervalBaseDimensionListed,
                );
            };
            const isMetricVisible = (metricKey: string) =>
                isSelected(isFieldListed(metricKey));

            // Fields that the join or the visible fields depend on are kept
            // as hidden fields so they still compile
            const requiredFieldNames = new Set(requiredDimensionsForJoin);
            if (fieldSelection) {
                getFieldDependenciesInTable(
                    [
                        ...requiredDimensionsForJoin,
                        ...Object.keys(tableDimensions).filter(
                            isDimensionVisible,
                        ),
                        ...Object.keys(tables[join.table].metrics).filter(
                            isMetricVisible,
                        ),
                    ],
                    tables[join.table],
                ).forEach((fieldName) => requiredFieldNames.add(fieldName));
            }

            includedTables[join.alias || join.table] = {
                ...tables[join.table],
                originalName:
                    tables[join.table].originalName ?? tables[join.table].name,
                ...(tables[join.table].originalName !== undefined ||
                tables[join.table].canonicalName !== undefined
                    ? {
                          canonicalName:
                              tables[join.table].canonicalName ??
                              tables[join.table].name,
                      }
                    : {}),
                name: joinTableName,
                label: joinTableLabel,
                ...(joinDescription !== undefined && {
                    description: joinDescription,
                }),
                hidden: join.hidden,
                dimensions: Object.keys(tableDimensions).reduce<
                    Record<string, Dimension>
                >((acc, dimensionKey) => {
                    const dimension = tableDimensions[dimensionKey];
                    const isRequired = requiredFieldNames.has(dimensionKey);
                    const isVisible = isDimensionVisible(dimensionKey);

                    if (isRequired || isVisible) {
                        acc[dimensionKey] = {
                            ...dimension,
                            hidden:
                                join.hidden || dimension.hidden || !isVisible,
                            table: joinTableName,
                            tableLabel: joinTableLabel,
                        };
                    }
                    return acc;
                }, {}),
                metrics: Object.fromEntries(
                    Object.keys(tables[join.table].metrics)
                        .filter(
                            (d) =>
                                isMetricVisible(d) || requiredFieldNames.has(d),
                        )
                        .map((metricKey): [string, Metric] => {
                            const metric =
                                tables[join.table].metrics[metricKey];
                            return [
                                metricKey,
                                {
                                    ...metric,
                                    hidden:
                                        !!join.hidden ||
                                        metric.hidden ||
                                        !isMetricVisible(metricKey),
                                    table: joinTableName,
                                    tableLabel: joinTableLabel,
                                },
                            ];
                        }),
                ),
            };
        });

        // get all available parameters from the included tables
        const exploreAvailableParameters = getAvailableParametersFromTables(
            Object.values(includedTables),
        );

        // available parameters are the combination of project parameters and model parameters
        // used for validating parameter references
        const availableParametersNames = getAvailableParameterNames(
            projectParameters,
            exploreAvailableParameters,
        );

        // Compile joins first to determine which ones succeed
        // Failed joins will be skipped along with their tables when partial compilation is enabled
        const joinResults: Array<{
            join: ExploreJoin;
            compiled: CompiledExploreJoin | null;
            tableName: string;
        }> = validJoinedTables.map((j) => {
            const tableName = j.alias || j.table;
            if (this.options.allowPartialCompilation) {
                try {
                    const references = parseAllReferences(j.sqlOn, tableName);
                    const missingJoin = joinedTables.find(
                        (join) =>
                            !tables[join.table] &&
                            references.some(
                                ({ refTable }) =>
                                    refTable === (join.alias || join.table),
                            ),
                    );
                    if (missingJoin) {
                        throw new CompileError(
                            `Join "${tableName}" was skipped because it depends on skipped join "${missingJoin.alias || missingJoin.table}" (table "${missingJoin.table}"). Resolve the missing-table warning for that join, then refresh the project.`,
                        );
                    }
                    return {
                        join: j,
                        compiled: this.compileJoin(
                            j,
                            includedTables,
                            availableParametersNames,
                        ),
                        tableName,
                    };
                } catch (e) {
                    // Join failed to compile - skip it and add error
                    const errorMessage =
                        e instanceof Error
                            ? e.message
                            : `Failed to compile join to "${j.table}"`;
                    exploreWarnings.push({
                        type: InlineErrorType.SKIPPED_JOIN,
                        message: errorMessage,
                    });
                    return { join: j, compiled: null, tableName };
                }
            }
            return {
                join: j,
                compiled: this.compileJoin(
                    j,
                    includedTables,
                    availableParametersNames,
                ),
                tableName,
            };
        });

        // Filter to only successful joins
        const compiledJoins: CompiledExploreJoin[] = joinResults
            .filter((r) => r.compiled !== null)
            .map((r) => r.compiled!);

        // Get table names that should be included (base table + successful joins)
        const successfulTableNames = new Set([
            baseTable,
            ...joinResults
                .filter((r) => r.compiled !== null)
                .map((r) => r.tableName),
        ]);

        const tableResults = aliases
            .filter((tableName) => successfulTableNames.has(tableName))
            .map((tableName) => ({
                tableName,
                ...this.compileTable(
                    includedTables[tableName],
                    includedTables,
                    availableParametersNames,
                    tables,
                ),
            }));
        exploreWarnings.push(
            ...tableResults.flatMap(({ warnings }) => warnings),
        );
        const compiledTables: Record<string, CompiledTable> =
            Object.fromEntries(
                tableResults.map(({ tableName, table }) => [tableName, table]),
            );

        // Collect field-level compilation errors
        if (this.options.allowPartialCompilation) {
            Object.entries(compiledTables).forEach(([, table]) => {
                Object.entries(table.dimensions).forEach(([, dimension]) => {
                    if (dimension.compilationError) {
                        exploreWarnings.push({
                            type: InlineErrorType.FIELD_ERROR,
                            message: dimension.compilationError.message,
                        });
                    }
                });
                Object.entries(table.metrics).forEach(([, metric]) => {
                    if (metric.compilationError) {
                        exploreWarnings.push({
                            type: InlineErrorType.FIELD_ERROR,
                            message: metric.compilationError.message,
                        });
                    }
                });
            });
        }

        const dataDefaultExplore = {
            name,
            baseTable,
            joinedTables: compiledJoins,
            tables: compiledTables,
        };
        const dataDefaultDefinitions = {
            ...projectParameters,
            ...exploreAvailableParameters,
        };
        const circularDataDefaults = getCircularDataDefaultParameters(
            dataDefaultExplore,
            dataDefaultDefinitions,
        );
        if (circularDataDefaults.length > 0) {
            exploreWarnings.push({
                type: InlineErrorType.INVALID_PARAMETER,
                message: dataDefaultLookupWarning(
                    circularDataDefaults,
                    `"${name}", whose SQL references the parameter itself`,
                ),
            });
        }
        const chainedDataDefaults = getChainedDataDefaultParameters(
            dataDefaultExplore,
            dataDefaultDefinitions,
        );
        if (chainedDataDefaults.length > 0) {
            exploreWarnings.push({
                type: InlineErrorType.INVALID_PARAMETER,
                message: dataDefaultLookupWarning(
                    chainedDataDefaults,
                    `"${name}", whose SQL references another parameter that takes its default from data`,
                ),
            });
        }
        const missingDataDefaultDimensions =
            getMissingDataDefaultDimensionParameters(
                dataDefaultExplore,
                dataDefaultDefinitions,
            );
        if (missingDataDefaultDimensions.length > 0) {
            exploreWarnings.push({
                type: InlineErrorType.INVALID_PARAMETER,
                message: dataDefaultLookupWarning(
                    missingDataDefaultDimensions,
                    `a dimension "${baseTable}" doesn't have`,
                ),
            });
        }

        const spotlightVisibility =
            meta.spotlight?.visibility ?? spotlightConfig?.default_visibility;

        const spotlightCategories = getCategoriesFromResource(
            'explore',
            name,
            spotlightConfig,
            meta.spotlight?.categories,
        );

        return {
            name,
            label,
            tags,
            baseTable,
            ...(combineJoinedFields !== undefined
                ? { combineJoinedFields }
                : {}),
            joinedTables: compiledJoins,
            tables: compiledTables,
            targetDatabase,
            groupLabel,
            ...(groups && groups.length > 0 ? { groups } : {}),
            warehouse,
            ymlPath,
            sqlPath,
            databricksCompute,
            // Use explore-level caseSensitive if set, otherwise fall back to project defaults
            ...(caseSensitive !== undefined ||
            projectDefaults?.case_sensitive !== undefined
                ? {
                      caseSensitive:
                          caseSensitive ?? projectDefaults?.case_sensitive,
                  }
                : {}),
            ...(aiHint ? { aiHint } : {}),
            ...(customMeta && Object.keys(customMeta).length > 0
                ? { customMeta }
                : {}),
            ...getSpotlightConfigurationForResource({
                visibility: spotlightVisibility,
                categories: spotlightCategories,
                owner: meta.spotlight?.owner ?? meta.owner,
            }),
            ...(meta.parameters && Object.keys(meta.parameters).length > 0
                ? { parameters: meta.parameters }
                : {}),
            ...(preAggregates && preAggregates.length > 0
                ? { preAggregates }
                : {}),
            ...(exploreWarnings.length > 0
                ? { warnings: exploreWarnings }
                : {}),
        };
    }

    /**
     * Creates a dimension with a compilation error marker.
     * Used when partial compilation is enabled and a dimension fails to compile.
     */
    private static createDimensionWithError(
        dimension: Dimension,
        error: FieldCompilationError,
    ): CompiledDimension {
        return {
            ...dimension,
            compiledSql: 'NULL', // Placeholder SQL that won't cause query failures
            tablesReferences: undefined,
            compilationError: error,
        };
    }

    /**
     * Creates a metric with a compilation error marker.
     * Used when partial compilation is enabled and a metric fails to compile.
     */
    private static createMetricWithError(
        metric: Metric,
        error: FieldCompilationError,
    ): CompiledMetric {
        return {
            ...metric,
            compiledSql: 'NULL', // Placeholder SQL that won't cause query failures
            tablesReferences: undefined,
            compilationError: error,
        };
    }

    compileTable(
        table: Table,
        tables: Record<string, Table>,
        availableParameters: string[],
        allTables: Record<string, Table>,
    ): { table: CompiledTable; warnings: InlineError[] } {
        const dimensions: Record<string, CompiledDimension> = {};
        Object.keys(table.dimensions).forEach((dimensionKey) => {
            const dimension = table.dimensions[dimensionKey];
            if (this.options.allowPartialCompilation) {
                try {
                    dimensions[dimensionKey] = this.compileDimension(
                        dimension,
                        tables,
                        availableParameters,
                    );
                } catch (e) {
                    const baseMessage =
                        e instanceof Error
                            ? e.message
                            : 'unknown compile error';
                    const errorMessage = `Dimension "${dimensionKey}" failed to compile: ${baseMessage}`;
                    dimensions[dimensionKey] =
                        ExploreCompiler.createDimensionWithError(dimension, {
                            message: errorMessage,
                        });
                }
                return;
            }
            dimensions[dimensionKey] = this.compileDimension(
                dimension,
                tables,
                availableParameters,
            );
        });

        const metricResults = Object.entries(table.metrics).map(
            ([metricKey, metric]) => {
                const { showUnderlyingValues, warnings } =
                    ExploreCompiler.compileShowUnderlyingValues(
                        metric,
                        tables,
                        allTables,
                    );
                const metricToCompile =
                    showUnderlyingValues === undefined
                        ? metric
                        : { ...metric, showUnderlyingValues };
                try {
                    return {
                        metricKey,
                        compiledMetric: this.compileMetric(
                            metricToCompile,
                            tables,
                            availableParameters,
                        ),
                        warnings,
                    };
                } catch (e) {
                    if (!this.options.allowPartialCompilation) {
                        throw e;
                    }
                    const baseMessage =
                        e instanceof Error
                            ? e.message
                            : 'unknown compile error';
                    const errorMessage = `Metric "${metricKey}" failed to compile: ${baseMessage}`;
                    return {
                        metricKey,
                        compiledMetric: ExploreCompiler.createMetricWithError(
                            metric,
                            { message: errorMessage },
                        ),
                        warnings,
                    };
                }
            },
        );
        const metrics: Record<string, CompiledMetric> = Object.fromEntries(
            metricResults.map(({ metricKey, compiledMetric }) => [
                metricKey,
                compiledMetric,
            ]),
        );

        const compiledSqlWhere = table.sqlWhere?.replace(
            lightdashVariablePattern,
            (_, p1) => {
                const compiledReference = this.compileDimensionReference(
                    p1,
                    tables,
                    table.name,
                    { fieldType: 'sql_where', fieldName: table.name },
                );

                return compiledReference.sql;
            },
        );

        // Extract parameter references from sqlWhere
        const parameterReferences = compiledSqlWhere
            ? getParameterReferences(compiledSqlWhere)
            : [];

        validateParameterReferences(
            table.name,
            parameterReferences,
            availableParameters,
        );

        return {
            table: {
                ...table,
                uncompiledSqlWhere: table.sqlWhere,
                sqlWhere: compiledSqlWhere,
                dimensions,
                metrics,
                ...(parameterReferences.length > 0
                    ? { parameterReferences }
                    : {}),
                ...(table.parameters && Object.keys(table.parameters).length > 0
                    ? { parameters: table.parameters }
                    : {}),
            },
            warnings: metricResults.flatMap(({ warnings }) => warnings),
        };
    }

    // show_underlying_values only curates the drill-down modal, so mistakes
    // warn and drop the ref — they must never make a metric fail to compile.
    private static compileShowUnderlyingValues(
        metric: Metric,
        tables: Record<string, Table>,
        allTables: Record<string, Table>,
    ): {
        showUnderlyingValues: string[] | undefined;
        warnings: InlineError[];
    } {
        if (!Array.isArray(metric.showUnderlyingValues)) {
            return { showUnderlyingValues: undefined, warnings: [] };
        }

        const currentTable = tables[metric.table];
        if (!currentTable) {
            return {
                showUnderlyingValues: metric.showUnderlyingValues,
                warnings: [],
            };
        }

        const warnings: InlineError[] = [];
        const warn = (problem: string) =>
            warnings.push(
                showUnderlyingValuesWarning(
                    `"show_underlying_values" for metric "${metric.name}"`,
                    problem,
                ),
            );

        const { fields: expandedValues, setExpansionErrors } =
            expandFieldsWithSetsLenient(
                metric.showUnderlyingValues,
                currentTable,
            );
        setExpansionErrors.forEach(warn);

        const showUnderlyingValues = expandedValues.filter((fieldRef) => {
            try {
                const { refTable, refName } = getParsedReference(
                    fieldRef,
                    metric.table,
                );
                const referencedTable = getReferencedTable(refTable, tables);
                if (!referencedTable) {
                    // Unqualified refs parse to the metric's own table, which is
                    // guaranteed present above — so this ref is table-qualified.
                    // If its table exists in the project it may resolve in other
                    // explores where that table is joined, so skip it silently;
                    // a table found in no explore is a mistake worth surfacing.
                    // (May false-positive for a join alias defined only in
                    // another explore; acceptable as the warning is non-blocking.)
                    if (!getReferencedTable(refTable, allTables)) {
                        warn(
                            `Unknown table "${refTable}" referenced by "${fieldRef}".`,
                        );
                    }
                    return false;
                }
                const isValidReference = !!(
                    referencedTable.dimensions[refName] ||
                    referencedTable.metrics[refName]
                );
                if (!isValidReference) {
                    warn(`Unknown field "${fieldRef}" in table "${refTable}".`);
                }
                return isValidReference;
            } catch {
                warn(`Invalid reference "${fieldRef}".`);
                return false;
            }
        });

        return { showUnderlyingValues, warnings };
    }

    compileMetric(
        metric: Metric,
        tables: Record<string, Table>,
        availableParameters: string[],
    ): CompiledMetric {
        const compiledMetric = this.compileMetricSql(
            metric,
            tables,
            availableParameters,
        );

        const tablesRequiredAttributes = Array.from(
            compiledMetric.tablesReferences,
        ).reduce<Record<string, Record<string, string | string[]>>>(
            (acc, tableReference) => {
                const table = tables[tableReference] as Table | undefined;
                if (table?.requiredAttributes) {
                    acc[tableReference] = table.requiredAttributes;
                }
                return acc;
            },
            {},
        );
        const tablesAnyAttributes = Array.from(
            compiledMetric.tablesReferences,
        ).reduce<Record<string, Record<string, string | string[]>>>(
            (acc, tableReference) => {
                const table = tables[tableReference] as Table | undefined;
                if (table?.anyAttributes) {
                    acc[tableReference] = table.anyAttributes;
                }
                return acc;
            },
            {},
        );

        const compiledSql = compiledMetric.sql;

        // Extract parameter references from both SQL and format string
        const parameterReferences = getParameterReferences(
            compiledSql,
            typeof metric.format === 'string' ? metric.format : undefined,
        );

        validateParameterReferences(
            metric.table,
            parameterReferences,
            availableParameters,
        );

        validateSpotlightDefaults(metric, tables);

        return {
            ...metric,
            compiledSql,
            showUnderlyingValues: metric.showUnderlyingValues,
            tablesReferences: Array.from(compiledMetric.tablesReferences),
            ...(Object.keys(tablesRequiredAttributes).length
                ? { tablesRequiredAttributes }
                : {}),
            ...(Object.keys(tablesAnyAttributes).length
                ? { tablesAnyAttributes }
                : {}),
            ...(parameterReferences.length > 0 ? { parameterReferences } : {}),
            ...(compiledMetric.valueSql !== undefined
                ? { compiledValueSql: compiledMetric.valueSql }
                : {}),
            ...(compiledMetric.compiledDistinctKeys
                ? { compiledDistinctKeys: compiledMetric.compiledDistinctKeys }
                : {}),
            ...(compiledMetric.compiledSemiAdditive
                ? { compiledSemiAdditive: compiledMetric.compiledSemiAdditive }
                : {}),
            ...(compiledMetric.compiledLevelOfDetail
                ? {
                      compiledLevelOfDetail:
                          compiledMetric.compiledLevelOfDetail,
                  }
                : {}),
            ...(compiledMetric.compiledRelativeDateFilters
                ? {
                      compiledRelativeDateFilters:
                          compiledMetric.compiledRelativeDateFilters,
                  }
                : {}),
            ...(compiledMetric.compiledTimestampFilters
                ? {
                      compiledTimestampFilters:
                          compiledMetric.compiledTimestampFilters,
                  }
                : {}),
        };
    }

    compileMetricSql(
        metric: Metric,
        tables: Record<string, Table>,
        availableParameters: string[],
    ): {
        sql: string;
        tablesReferences: Set<string>;
        valueSql?: string;
        compiledDistinctKeys?: string[];
        compiledSemiAdditive?: CompiledMetricSemiAdditive;
        compiledLevelOfDetail?: CompiledMetricLevelOfDetail;
        compiledRelativeDateFilters?: CompiledMetricRelativeDateFilter[];
        compiledTimestampFilters?: CompiledMetricTimestampFilter[];
    } {
        // Metric might have references to other dimensions
        if (!tables[metric.table]) {
            throw new CompileError(
                `Metric "${metric.name}" references a table "${metric.table}" which matches no model`,
                {},
            );
        }
        const currentRef = `${metric.table}.${metric.name}`;
        const currentShortRef = metric.name;
        let tablesReferences = new Set([metric.table]);
        let relativeDateFilters: CompiledMetricRelativeDateFilter[] | undefined;
        let timestampFilters: CompiledMetricTimestampFilter[] | undefined;
        // Referenced metrics inline their baked filter predicates into this
        // metric's SQL — carry their records too so the query-time rewrite
        // reaches derived metrics.
        const referencedRelativeDateFilters: CompiledMetricRelativeDateFilter[] =
            [];
        const referencedTimestampFilters: CompiledMetricTimestampFilter[] = [];
        if (metric.sql === undefined || metric.sql === null) {
            throw new CompileError(
                `Metric "${metric.name}" in table "${metric.table}" is missing a sql definition`,
                {},
            );
        }
        let renderedSql = metric.sql.replace(
            lightdashVariablePattern,
            (_, p1) => {
                if ([currentShortRef, currentRef].includes(p1)) {
                    throw new CompileError(
                        `Metric "${metric.name}" in table "${metric.table}" has a sql string referencing itself: "${metric.sql}"`,
                        {},
                    );
                }

                const fieldContext = {
                    fieldType: 'metric' as const,
                    fieldName: metric.name,
                };

                // Determine how to resolve the reference:
                // - Post-calculation metrics can ONLY reference other metrics
                // - Non-aggregate metrics without aggregation can only reference other metrics
                // - Non-aggregate metrics that have aggregation in their SQL can
                //   reference BOTH dimensions AND metrics (common pattern like
                //   type:number with sql: "sum(${dim}) / ${metric}")
                // - Aggregate metrics can only reference dimensions
                const isNonAggregate = isNonAggregateMetric(metric);
                const isPostCalc = isPostCalculationMetric(metric);
                const hasAggregationInSql =
                    isNonAggregate && sqlContainsAggregation(metric.sql);

                // Check what type the reference is (dimension or metric)
                const { refTable, refName } = getParsedReference(
                    p1,
                    metric.table,
                );
                const referencedTable = getReferencedTable(refTable, tables);
                const isDimensionRef =
                    referencedTable?.dimensions[refName] !== undefined;
                const isMetricRef =
                    referencedTable?.metrics[refName] !== undefined;

                let compiledReference: {
                    sql: string;
                    tablesReferences: Set<string>;
                    compiledRelativeDateFilters?: CompiledMetricRelativeDateFilter[];
                    compiledTimestampFilters?: CompiledMetricTimestampFilter[];
                };

                if (isPostCalc) {
                    // Post-calc metrics can ONLY reference other metrics
                    compiledReference = this.compileMetricReference(
                        p1,
                        tables,
                        metric.table,
                        availableParameters,
                        fieldContext,
                    );
                } else if (isNonAggregate && !hasAggregationInSql) {
                    // Non-aggregate metrics without SQL aggregation can only reference metrics
                    compiledReference = this.compileMetricReference(
                        p1,
                        tables,
                        metric.table,
                        availableParameters,
                        fieldContext,
                    );
                } else if (hasAggregationInSql) {
                    // Non-aggregate metrics WITH SQL aggregation can reference both
                    // dimensions and metrics - detect based on what the reference actually is
                    // Handle TABLE reference first (common pattern: ${TABLE}.column)
                    if (p1 === 'TABLE') {
                        compiledReference = this.compileDimensionReference(
                            p1,
                            tables,
                            metric.table,
                            fieldContext,
                        );
                    } else if (isDimensionRef) {
                        compiledReference = this.compileDimensionReference(
                            p1,
                            tables,
                            metric.table,
                            fieldContext,
                        );
                    } else if (isMetricRef) {
                        compiledReference = this.compileMetricReference(
                            p1,
                            tables,
                            metric.table,
                            availableParameters,
                            fieldContext,
                        );
                    } else {
                        throw new CompileError(
                            `Metric "${metric.name}" references "${p1}" which is neither a dimension nor a metric`,
                            {},
                        );
                    }
                } else {
                    // Aggregate metrics can only reference dimensions
                    compiledReference = this.compileDimensionReference(
                        p1,
                        tables,
                        metric.table,
                        fieldContext,
                    );
                }
                tablesReferences = new Set([
                    ...tablesReferences,
                    ...compiledReference.tablesReferences,
                ]);
                referencedRelativeDateFilters.push(
                    ...(compiledReference.compiledRelativeDateFilters ?? []),
                );
                referencedTimestampFilters.push(
                    ...(compiledReference.compiledTimestampFilters ?? []),
                );
                return compiledReference.sql;
            },
        );
        if (metric.filters !== undefined && metric.filters.length > 0) {
            if (
                isNonAggregateMetric(metric) ||
                isPostCalculationMetric(metric)
            ) {
                throw new CompileError(
                    `Error: ${metric.name} - metric filters cannot be used with non-aggregate or post-calculation metrics`,
                );
            }

            const compiledRelativeDateFilters: CompiledMetricRelativeDateFilter[] =
                [];
            const compiledTimestampFilters: CompiledMetricTimestampFilter[] =
                [];
            const conditions = metric.filters.map((filter) => {
                const fieldRef =
                    // @ts-expect-error This fallback is to support old metric filters in yml. We can delete this after a few months since we can assume all projects have been redeployed
                    filter.target.fieldRef || filter.target.fieldId;
                const { refTable, refName } = getParsedReference(
                    fieldRef,
                    metric.table,
                );

                const table = getReferencedTable(refTable, tables);

                if (!table) {
                    throw new CompileError(
                        `Filter for metric "${metric.name}" has a reference to an unknown table`,
                    );
                }

                const dimensionField = getReferencedDimensionCaseInsensitive(
                    refTable,
                    refName,
                    tables,
                );

                if (!dimensionField) {
                    throw new CompileError(
                        `Filter for metric "${metric.name}" has a reference to an unknown dimension: ${fieldRef}`,
                    );
                }
                const compiledDimension = this.compileDimension(
                    dimensionField,
                    tables,
                    availableParameters,
                );
                if (compiledDimension.tablesReferences) {
                    tablesReferences = new Set([
                        ...tablesReferences,
                        ...compiledDimension.tablesReferences,
                    ]);
                }
                const conditionSql = renderFilterRuleSqlFromField(
                    filter,
                    compiledDimension,
                    this.warehouseClient.getFieldQuoteChar(),
                    this.warehouseClient.getStringQuoteChar(),
                    this.warehouseClient.escapeString.bind(
                        this.warehouseClient,
                    ),
                    this.warehouseClient.getStartOfWeek(),
                    this.warehouseClient.getAdapterType(),
                );
                // Relative date boundaries are baked at compile time here. Record
                // the predicate (and the dimension it targets) so the query
                // builder can re-evaluate it against "now" at query time and swap
                // it into the compiled SQL.
                if (isRelativeDateFilterOperator(filter.operator)) {
                    compiledRelativeDateFilters.push({
                        id: filter.id,
                        fieldId: getItemId(compiledDimension),
                        compiledSql: conditionSql,
                    });
                } else if (
                    compiledDimension.type === DimensionType.TIMESTAMP &&
                    filter.values !== undefined &&
                    filter.values.length > 0
                ) {
                    // Absolute timestamp predicate: baked with no domain
                    // context — record it so the query builder can re-render
                    // it against a classified column at query time.
                    compiledTimestampFilters.push({
                        id: filter.id,
                        fieldId: getItemId(compiledDimension),
                        compiledSql: conditionSql,
                    });
                }
                return conditionSql;
            });
            renderedSql = `CASE WHEN (${conditions.join(
                ' AND ',
            )}) THEN (${renderedSql}) ELSE NULL END`;

            if (compiledRelativeDateFilters.length > 0) {
                relativeDateFilters = compiledRelativeDateFilters;
            }
            if (compiledTimestampFilters.length > 0) {
                timestampFilters = compiledTimestampFilters;
            }
        }
        if (referencedRelativeDateFilters.length > 0) {
            relativeDateFilters = uniqByFilterId([
                ...(relativeDateFilters ?? []),
                ...referencedRelativeDateFilters,
            ]);
        }
        if (referencedTimestampFilters.length > 0) {
            timestampFilters = uniqByFilterId([
                ...(timestampFilters ?? []),
                ...referencedTimestampFilters,
            ]);
        }
        const compiledGrain = this.compileMetricGrain(metric, tables);
        compiledGrain.tablesReferences.forEach((table) =>
            tablesReferences.add(table),
        );

        if (
            metric.type === MetricType.SUM_DISTINCT ||
            metric.type === MetricType.AVERAGE_DISTINCT
        ) {
            if (!metric.distinctKeys || metric.distinctKeys.length === 0) {
                throw new CompileError(
                    `Metric "${metric.name}" of type "${metric.type}" requires a "distinct_keys" property`,
                    {},
                );
            }
            const compiledKeys = metric.distinctKeys.map((keyRef) => {
                const compiled = this.compileDimensionReference(
                    keyRef,
                    tables,
                    metric.table,
                    { fieldType: 'metric', fieldName: metric.name },
                );
                tablesReferences = new Set([
                    ...tablesReferences,
                    ...compiled.tablesReferences,
                ]);
                return compiled.sql;
            });
            // CTE-based dedup is handled by MetricQueryBuilder; store metadata here
            const fallbackAgg =
                metric.type === MetricType.AVERAGE_DISTINCT ? 'AVG' : 'SUM';
            return {
                sql: `${fallbackAgg}(${renderedSql})`, // fallback compiledSql
                tablesReferences,
                valueSql: renderedSql,
                compiledDistinctKeys: compiledKeys,
                compiledRelativeDateFilters: relativeDateFilters,
                compiledTimestampFilters: timestampFilters,
            };
        }

        const compiledSql = this.warehouseClient.getMetricSql(
            renderedSql,
            metric,
        );

        return {
            sql: compiledSql,
            tablesReferences,
            valueSql: renderedSql,
            compiledSemiAdditive: compiledGrain.compiledSemiAdditive,
            compiledLevelOfDetail: compiledGrain.compiledLevelOfDetail,
            compiledRelativeDateFilters: relativeDateFilters,
            compiledTimestampFilters: timestampFilters,
        };
    }

    // Compiles the dimension references of `semi_additive` and `level_of_detail`.
    private compileMetricGrain(
        metric: Metric,
        tables: Record<string, Table>,
    ): {
        tablesReferences: Set<string>;
        compiledSemiAdditive?: CompiledMetricSemiAdditive;
        compiledLevelOfDetail?: CompiledMetricLevelOfDetail;
    } {
        const tablesReferences = new Set<string>();
        const { semiAdditive, levelOfDetail } = metric;
        if (!semiAdditive && !levelOfDetail) {
            return { tablesReferences };
        }
        if (semiAdditive && levelOfDetail) {
            throw new CompileError(
                `Metric "${metric.name}" cannot set both "semi_additive" and "level_of_detail"`,
                {},
            );
        }
        if (!isGrainMetricBaseType(metric.type)) {
            const property = semiAdditive ? 'semi_additive' : 'level_of_detail';
            throw new CompileError(
                `Metric "${metric.name}" of type "${metric.type}" does not support "${property}". Supported types: ${GRAIN_METRIC_BASE_TYPES.join(', ')}`,
                {},
            );
        }
        const compileRef = (ref: string) => {
            const compiled = this.compileDimensionReference(
                ref,
                tables,
                metric.table,
                { fieldType: 'metric', fieldName: metric.name },
            );
            compiled.tablesReferences.forEach((table) =>
                tablesReferences.add(table),
            );
            const { refTable, refName } = getParsedReference(ref, metric.table);
            const referencedTable = getReferencedTable(refTable, tables);
            return {
                fieldId: getItemId({
                    table: referencedTable?.name ?? refTable,
                    name: refName,
                }),
                sql: compiled.sql,
            };
        };
        if (semiAdditive) {
            return {
                tablesReferences,
                compiledSemiAdditive: {
                    timeDimension: compileRef(semiAdditive.timeDimension),
                    position: semiAdditive.position,
                    groupBy: (semiAdditive.groupBy ?? []).map(compileRef),
                },
            };
        }
        if (!levelOfDetail) {
            return { tablesReferences };
        }
        if (
            levelOfDetail.type !== LevelOfDetailType.FIXED &&
            levelOfDetail.dimensions.length === 0
        ) {
            throw new CompileError(
                `Metric "${metric.name}" needs at least one dimension in "level_of_detail.${levelOfDetail.type}"`,
                {},
            );
        }
        if (
            levelOfDetail.aggregate !== undefined &&
            !LEVEL_OF_DETAIL_AGGREGATES.includes(levelOfDetail.aggregate)
        ) {
            throw new CompileError(
                `Metric "${metric.name}" has an unsupported "level_of_detail.aggregate": "${levelOfDetail.aggregate}". Supported: ${LEVEL_OF_DETAIL_AGGREGATES.join(', ')}`,
                {},
            );
        }
        return {
            tablesReferences,
            compiledLevelOfDetail: {
                type: levelOfDetail.type,
                dimensions: levelOfDetail.dimensions.map(compileRef),
                aggregate:
                    levelOfDetail.aggregate ??
                    getDefaultLevelOfDetailAggregate(metric.type),
            },
        };
    }

    compileDimension(
        dimension: Dimension,
        tables: Record<string, Table>,
        availableParameters: string[],
    ): CompiledDimension {
        const compiledDimension = this.compileDimensionSql(dimension, tables);
        const tablesRequiredAttributes = Array.from(
            compiledDimension.tablesReferences,
        ).reduce<Record<string, Record<string, string | string[]>>>(
            (acc, tableReference) => {
                const table = tables[tableReference] as Table | undefined;
                if (table?.requiredAttributes) {
                    acc[tableReference] = table.requiredAttributes;
                }
                return acc;
            },
            {},
        );
        const tablesAnyAttributes = Array.from(
            compiledDimension.tablesReferences,
        ).reduce<Record<string, Record<string, string | string[]>>>(
            (acc, tableReference) => {
                const table = tables[tableReference] as Table | undefined;
                if (table?.anyAttributes) {
                    acc[tableReference] = table.anyAttributes;
                }
                return acc;
            },
            {},
        );

        const compiledSql = compiledDimension.sql;

        // Extract parameter references from both SQL and format string
        const parameterReferences = getParameterReferences(
            compiledSql,
            typeof dimension.format === 'string' ? dimension.format : undefined,
        );

        validateParameterReferences(
            dimension.table,
            parameterReferences,
            availableParameters,
        );

        return {
            ...dimension,
            compiledSql,
            tablesReferences: Array.from(compiledDimension.tablesReferences),
            ...(Object.keys(tablesRequiredAttributes).length
                ? { tablesRequiredAttributes }
                : {}),
            ...(Object.keys(tablesAnyAttributes).length
                ? { tablesAnyAttributes }
                : {}),
            ...(parameterReferences.length > 0 ? { parameterReferences } : {}),
        };
    }

    compileDimensionSql(
        dimension: Dimension,
        tables: Record<string, Table>,
    ): { sql: string; tablesReferences: Set<string> } {
        // Dimension might have references to other dimensions
        // Check we don't reference yourself
        const currentRef = `${dimension.table}.${dimension.name}`;
        const currentShortRef = dimension.name;
        let tablesReferences = new Set([dimension.table]);
        const sql = dimension.sql.replace(lightdashVariablePattern, (_, p1) => {
            if ([currentShortRef, currentRef].includes(p1)) {
                throw new CompileError(
                    `Dimension "${dimension.name}" in table "${dimension.table}" has a sql string referencing itself: "${dimension.sql}"`,
                    {},
                );
            }
            // eslint-disable-next-line @typescript-eslint/no-use-before-define
            const compiledReference = this.compileDimensionReference(
                p1,
                tables,
                dimension.table,
                { fieldType: 'dimension', fieldName: dimension.name },
            );
            tablesReferences = new Set([
                ...tablesReferences,
                ...compiledReference.tablesReferences,
            ]);
            return compiledReference.sql;
        });
        return { sql, tablesReferences };
    }

    compileCustomDimensionSql(
        dimension: CustomSqlDimension,
        tables: Record<string, Table>,
        availableParameters: string[],
    ): Pick<
        CompiledCustomSqlDimension,
        'compiledSql' | 'tablesReferences' | 'parameterReferences'
    > {
        const currentRef = dimension.id;
        let tablesReferences = new Set<string>([]);
        const compiledSql = dimension.sql.replace(
            lightdashVariablePattern,
            (_, p1) => {
                if (currentRef === p1) {
                    throw new CompileError(
                        `Dimension "${dimension.name}" in table "${dimension.table}" has a sql string referencing itself: "${dimension.sql}"`,
                        {},
                    );
                }

                const compiledReference = this.compileDimensionReference(
                    p1,
                    tables,
                    dimension.table,
                    {
                        fieldType: 'custom_dimension',
                        fieldName: dimension.name,
                    },
                );
                tablesReferences = new Set([
                    ...tablesReferences,
                    ...compiledReference.tablesReferences,
                ]);
                return compiledReference.sql;
            },
        );

        // Extract parameter references from custom dimension sql
        const parameterReferences = getParameterReferences(compiledSql);

        validateParameterReferences(
            dimension.table,
            parameterReferences,
            availableParameters,
        );

        return {
            compiledSql,
            tablesReferences: Array.from(tablesReferences),
            ...(parameterReferences.length > 0 ? { parameterReferences } : {}),
        };
    }

    compileCustomDimension(
        customDimension: CustomDimension,
        tables: Record<string, Table>,
        availableParameters: string[],
    ): CompiledCustomDimension {
        if (isCustomBinDimension(customDimension)) {
            return customDimension;
        }

        const compiledCustomDimensionSql = this.compileCustomDimensionSql(
            customDimension,
            tables,
            availableParameters,
        );

        return {
            ...customDimension,
            ...compiledCustomDimensionSql,
        };
    }

    compileDimensionReference(
        ref: string,
        tables: Record<string, Table>,
        currentTable: string,
        fieldContext?: FieldContext,
    ): { sql: string; tablesReferences: Set<string> } {
        // Reference to current table; for an unnested table that is the element
        // reference the warehouse gave it, not necessarily the bare alias.
        if (ref === 'TABLE') {
            const fieldQuoteChar = this.warehouseClient.getFieldQuoteChar();
            return {
                sql:
                    tables[currentTable]?.nestedFrom?.elementSql ??
                    `${fieldQuoteChar}${currentTable}${fieldQuoteChar}`,
                tablesReferences: new Set([currentTable]),
            };
        }
        const { refTable, refName } = getParsedReference(ref, currentTable);

        /** Resolve the table reference through its original name, or via an alias: */
        const referencedTable = getReferencedTable(refTable, tables);

        const referencedDimension = referencedTable?.dimensions[refName];

        if (referencedDimension === undefined) {
            const fieldInfo = fieldContext
                ? ` in ${fieldContext.fieldType} "${fieldContext.fieldName}"`
                : '';
            throw new CompileError(
                `Model "${currentTable}"${fieldInfo} has a dimension reference: \${${ref}} which matches no dimension`,
                {},
            );
        }
        // Already-compiled dimensions (e.g. pre-aggregate explores rewritten to
        // materialized columns) are authoritative: reuse instead of recompiling.
        if (
            isCompiledDimension(referencedDimension) &&
            referencedDimension.tablesReferences
        ) {
            return {
                sql: `(${referencedDimension.compiledSql})`,
                tablesReferences: new Set(referencedDimension.tablesReferences),
            };
        }

        const compiledDimension = this.compileDimensionSql(
            referencedDimension,
            tables,
        );

        return {
            sql: `(${compiledDimension.sql})`,
            tablesReferences: new Set([
                referencedTable?.name || refTable,
                ...compiledDimension.tablesReferences,
            ]),
        };
    }

    compileMetricReference(
        ref: string,
        tables: Record<string, Table>,
        currentTable: string,
        availableParameters: string[],
        fieldContext?: FieldContext,
    ): {
        sql: string;
        tablesReferences: Set<string>;
        compiledRelativeDateFilters?: CompiledMetricRelativeDateFilter[];
        compiledTimestampFilters?: CompiledMetricTimestampFilter[];
    } {
        // Reference to current table; for an unnested table that is the element
        // reference the warehouse gave it, not necessarily the bare alias.
        if (ref === 'TABLE') {
            const fieldQuoteChar = this.warehouseClient.getFieldQuoteChar();
            return {
                sql:
                    tables[currentTable]?.nestedFrom?.elementSql ??
                    `${fieldQuoteChar}${currentTable}${fieldQuoteChar}`,
                tablesReferences: new Set([currentTable]),
            };
        }

        const { refTable: refTableName, refName } = getParsedReference(
            ref,
            currentTable,
        );

        const referencedTable = getReferencedTable(refTableName, tables);
        const referencedMetric = referencedTable?.metrics[refName];

        if (referencedMetric === undefined) {
            const fieldInfo = fieldContext
                ? ` in ${fieldContext.fieldType} "${fieldContext.fieldName}"`
                : '';
            throw new CompileError(
                `Model "${currentTable}"${fieldInfo} has a metric reference: \${${ref}} which matches no metric`,
                {},
            );
        }

        // eslint-disable-next-line @typescript-eslint/no-use-before-define
        const compiledMetric = this.compileMetricSql(
            referencedMetric,
            tables,
            availableParameters,
        );
        return {
            sql: `(${compiledMetric.sql})`,
            tablesReferences: new Set([
                referencedTable?.name || refTableName,
                ...compiledMetric.tablesReferences,
            ]),
            compiledRelativeDateFilters:
                compiledMetric.compiledRelativeDateFilters,
            compiledTimestampFilters: compiledMetric.compiledTimestampFilters,
        };
    }

    compileExploreJoinSql(
        join: Pick<ExploreJoin, 'sqlOn' | 'table'>,
        tables: Record<string, Table>,
    ): { sql: string; tablesReferences: Set<string> } {
        const tablesReferences = new Set<string>([]);
        // Sql join contains references to dimensions
        const sql = join.sqlOn.replace(lightdashVariablePattern, (_, p1) => {
            const compiledReference = this.compileDimensionReference(
                p1,
                tables,
                join.table,
                { fieldType: 'join', fieldName: join.table },
            );
            // Update table references
            compiledReference.tablesReferences.forEach((value) =>
                tablesReferences.add(value),
            );
            return compiledReference.sql;
        });
        return { sql, tablesReferences };
    }

    compileJoin(
        join: ExploreJoin,
        tables: Record<string, Table>,
        availableParameters: string[],
    ): CompiledExploreJoin {
        const { sql, tablesReferences } = this.compileExploreJoinSql(
            {
                table: join.alias || join.table,
                sqlOn: join.sqlOn,
            },
            tables,
        );
        // An unnested table's ON clause is TRUE; its dependency on the parent
        // lives in the FROM item, so it is recorded here for join ordering
        // and fan-out detection.
        const nestedFrom = tables[join.table]?.nestedFrom;
        if (nestedFrom) {
            tablesReferences.add(nestedFrom.parentTable);
        }

        // Extract parameter references from sqlOn
        const parameterReferences = getParameterReferences(sql);

        validateParameterReferences(
            join.table,
            parameterReferences,
            availableParameters,
        );

        return {
            table: join.alias || join.table,
            sqlOn: join.sqlOn,
            type: join.type,
            compiledSqlOn: sql,
            tablesReferences: Array.from(tablesReferences),
            hidden: join.hidden,
            always: join.always,
            relationship: join.relationship,
            ...(parameterReferences.length > 0 ? { parameterReferences } : {}),
        };
    }
}

export const createDimensionWithGranularity = (
    dimensionName: string,
    baseTimeDimension: CompiledDimension,
    explore: Explore,
    warehouseSqlBuilder: WarehouseSqlBuilder,
    granularity: DateGranularity,
    availableParameters: string[],
) => {
    const newTimeInterval = dateGranularityToTimeFrameMap[granularity];
    const exploreCompiler = new ExploreCompiler(warehouseSqlBuilder);
    return exploreCompiler.compileDimension(
        {
            ...baseTimeDimension,
            name: dimensionName,
            // Base dimensions (isIntervalBase) don't have timeIntervalBaseDimensionName set,
            // but the zoomed dimension needs it for field identification (e.g., granularity labels)
            timeIntervalBaseDimensionName:
                baseTimeDimension.timeIntervalBaseDimensionName ??
                baseTimeDimension.name,
            timeIntervalBaseDimensionType:
                baseTimeDimension.timeIntervalBaseDimensionType ??
                baseTimeDimension.type,
            type: timeFrameConfigs[newTimeInterval].getDimensionType(
                baseTimeDimension.type,
            ),
            timeInterval: newTimeInterval,
            label: explore.granularityLabels?.[newTimeInterval]
                ? `${baseTimeDimension.label} ${explore.granularityLabels[newTimeInterval]}`
                : `${baseTimeDimension.label} ${timeFrameConfigs[
                      newTimeInterval
                  ]
                      .getLabel()
                      .toLowerCase()}`,
            ...(explore.granularityLabels?.[newTimeInterval]
                ? {
                      timeIntervalLabel:
                          explore.granularityLabels[newTimeInterval],
                  }
                : {}),
            sql: timeFrameConfigs[newTimeInterval].getSql(
                warehouseSqlBuilder.getAdapterType(),
                newTimeInterval,
                baseTimeDimension.sql,
                timeFrameConfigs[newTimeInterval].getDimensionType(
                    baseTimeDimension.type,
                ),
                warehouseSqlBuilder.getStartOfWeek(),
            ),
        },
        explore.tables,
        availableParameters,
    );
};
