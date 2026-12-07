import { merge, partition } from 'es-toolkit/compat';
import {
    getDeferredExploreName,
    getManifestNamespaceKey,
    qualifyManifestNames,
} from '../dbt/qualifiedName';
import {
    assertValidDbtModelIdentifiers,
    getDbtModelTextError,
} from '../dbt/validateDbtText';
import {
    buildModelGraph,
    convertColumnMetric,
    convertModelMetric,
    convertToAiHints,
    convertToGroups,
    patchPathParts,
    RESERVED_MODEL_META_KEYS,
    SupportedDbtAdapter,
    type DbtColumnLightdashAdditionalDimension,
    type DbtColumnLightdashDimension,
    type DbtColumnMetadata,
    type DbtExploreLightdashAdditionalDimension,
    type DbtModelColumn,
    type DbtModelJoin,
    type DbtModelNode,
    type DbtRawModelNode,
    type LineageGraph,
    type ModelInventoryEntry,
} from '../types/dbt';
import {
    CompileError,
    DbtModelTextError,
    MissingCatalogEntryError,
    NotSupportedError,
    ParseError,
} from '../types/errors';
import {
    InlineErrorType,
    isExploreError,
    JoinRelationship,
    type CustomMetaValue,
    type Explore,
    type ExploreError,
    type InlineError,
    type SkippedJoin,
    type Table,
} from '../types/explore';
import {
    defaultSql,
    DimensionType,
    FieldType,
    friendlyName,
    isTimestampDomain,
    type Dimension,
    type Metric,
    type Source,
    type TimestampDomain,
} from '../types/field';
import {
    isFilterValueMap,
    parseModelRequiredFilters,
    type RequiredFilter,
} from '../types/filterGrammar';
import {
    type CustomGranularity,
    type LightdashProjectConfig,
} from '../types/lightdashProjectConfig';
import { OrderFieldsByStrategy, type FieldGroupType } from '../types/table';
import { type TimeFrames } from '../types/timeFrames';
import {
    getCatalogMissingEntries,
    getCatalogNestedColumnShape,
    getCatalogNestedColumnsUnavailableReason,
    getCatalogTimestampDomain,
    WAREHOUSE_MISSING_ENTRIES_KEY,
    WAREHOUSE_NATIVE_TYPES_KEY,
    WAREHOUSE_NESTED_COLUMNS_KEY,
    WAREHOUSE_NESTED_COLUMNS_UNAVAILABLE_KEY,
    WAREHOUSE_TIMESTAMP_DOMAINS_KEY,
    type WarehouseCatalog,
    type WarehouseCatalogMissingEntry,
    type WarehouseNestedColumnShape,
    type WarehouseSqlBuilder,
    type WarehouseTableSchema,
} from '../types/warehouse';
import assertUnreachable from '../utils/assertUnreachable';
import {
    getDefaultTimeFrames,
    getTimeFramesWithProjectDefaults,
    isTimeInterval,
    timeFrameConfigs,
    validateTimeFrames,
    type ResolvedAdditionalTimeIntervals,
    type WeekDay,
} from '../utils/timeFrames';
import {
    ExploreCompiler,
    MISSING_JOIN_MODEL_REASON,
    showUnderlyingValuesWarning,
} from './exploreCompiler';
import { expandFieldsWithSetsLenient } from './fieldSetExpander';
import {
    resolveAdditionalTimeIntervals,
    resolveGranularityLabels,
} from './lightdashProjectConfig';

const convertTimezone = (
    timestampSql: string,
    default_source_tz: string,
    target_tz: string,
    adapterType: SupportedDbtAdapter,
) => {
    // todo: implement default_source_tz
    // todo: implement target_tz
    // todo: implement conversion for all adapters
    switch (adapterType) {
        case SupportedDbtAdapter.BIGQUERY:
            // TIMESTAMPS: stored as utc. returns utc. convert from utc to target_tz
            //   DATETIME: no tz. assume default_source_tz. covert from default_source_tz to target_tz
            return timestampSql;
        case SupportedDbtAdapter.SNOWFLAKE:
            // TIMESTAMP_NTZ: no tz. assume default_source_tz. convert from default_source_tz to target_tz
            // TIMESTAMP_LTZ: stored in utc. returns in session tz. convert from session tz to target_tz
            // TIMESTAMP_TZ: stored with tz. returns with tz. convert from value tz to target_tz
            return `TO_TIMESTAMP_NTZ(CONVERT_TIMEZONE('UTC', ${timestampSql}))`;
        case SupportedDbtAdapter.REDSHIFT:
            // TIMESTAMP WITH TIME ZONE: stored in utc. returns utc. convert from utc to target_tz
            // TIMESTAMP WITHOUT TIME ZONE: no tz. assume utc. convert from utc to target_tz
            return timestampSql;
        case SupportedDbtAdapter.POSTGRES:
            // TIMESTAMP WITH TIME ZONE: stored as utc. returns in session tz. convert from session tz to target tz
            // TIMESTAMP WITHOUT TIME ZONE: no tz. assume default_source_tz. convert from default_source_tz to target_tz
            return timestampSql;
        case SupportedDbtAdapter.DUCKDB:
            return timestampSql;
        case SupportedDbtAdapter.DATABRICKS:
        case SupportedDbtAdapter.SPARK:
            return timestampSql;
        // Athena uses Trino SQL, timestamps return in server timezone
        case SupportedDbtAdapter.TRINO:
        case SupportedDbtAdapter.ATHENA:
            return timestampSql;
        case SupportedDbtAdapter.CLICKHOUSE:
            // DateTime: stored in server timezone, returns in server timezone
            return timestampSql;
        default:
            return assertUnreachable(
                adapterType,
                new ParseError(`Cannot recognise warehouse ${adapterType}`),
            );
    }
};

// The UTC wrap the compiler applies to timestamp dimensions (Snowflake only).
export const convertTimestampToUtcSql = (
    timestampSql: string,
    adapterType: SupportedDbtAdapter,
): string => convertTimezone(timestampSql, 'UTC', 'UTC', adapterType);

const isInterval = (
    dimensionType: DimensionType,
    dimension?: DbtColumnMetadata['dimension'],
): boolean =>
    [DimensionType.DATE, DimensionType.TIMESTAMP].includes(dimensionType) &&
    dimension?.time_intervals !== false &&
    ((dimension?.time_intervals && dimension.time_intervals !== 'OFF') ||
        !dimension?.time_intervals);

const convertFilterAutocomplete = (
    filterAutocomplete: NonNullable<
        DbtColumnMetadata['dimension']
    >['filter_autocomplete'],
    modelName: string,
    dimensionName: string,
): {
    filterAutocomplete: Dimension['filterAutocomplete'] | undefined;
    warnings: InlineError[];
} => {
    if (!filterAutocomplete) {
        return { filterAutocomplete: undefined, warnings: [] };
    }

    const { values } = filterAutocomplete;
    const duplicateValues = values
        ?.map(({ value }) => value)
        .filter(
            (value, index, allValues) => allValues.indexOf(value) !== index,
        );
    const uniqueValues = values?.filter(
        ({ value }, index, allValues) =>
            allValues.findIndex((item) => item.value === value) === index,
    );
    const warnings: InlineError[] = [];
    if (duplicateValues && duplicateValues.length > 0) {
        warnings.push({
            type: InlineErrorType.FIELD_ERROR,
            message: `Duplicate filter autocomplete values found for dimension "${dimensionName}" in dbt model "${modelName}": ${[
                ...new Set(duplicateValues),
            ].join(', ')}. Keeping the first value and ignoring duplicates.`,
        });
    }

    const optionsFromDimension = filterAutocomplete.options_from_dimension;
    if (
        optionsFromDimension &&
        filterAutocomplete.fetch_from_warehouse === false
    ) {
        warnings.push({
            type: InlineErrorType.FIELD_ERROR,
            message: `Dimension "${dimensionName}" in dbt model "${modelName}" sets both "options_from_dimension" and "fetch_from_warehouse: false". Curated values are used and "options_from_dimension" is ignored.`,
        });
    }

    return {
        filterAutocomplete: {
            ...(uniqueValues ? { values: uniqueValues } : {}),
            fetchFromWarehouse: filterAutocomplete.fetch_from_warehouse ?? true,
            ...(filterAutocomplete.label_dimension
                ? { labelDimension: filterAutocomplete.label_dimension }
                : {}),
            ...(optionsFromDimension
                ? {
                      optionsFromDimension: {
                          model: optionsFromDimension.model,
                          dimension: optionsFromDimension.dimension,
                          ...(optionsFromDimension.label_dimension
                              ? {
                                    labelDimension:
                                        optionsFromDimension.label_dimension,
                                }
                              : {}),
                      },
                  }
                : {}),
        },
        warnings,
    };
};

const convertDimension = (
    index: number,
    targetWarehouse: SupportedDbtAdapter,
    model: Pick<DbtModelNode, 'name' | 'relation_name'>,
    tableLabel: string,
    column: DbtModelColumn,
    source?: Source,
    timeInterval?: TimeFrames,
    startOfWeek?: WeekDay | null,
    isAdditionalDimension?: boolean,
    disableTimestampConversion?: boolean,
    warnings?: InlineError[],
    granularityLabels?: Partial<Record<TimeFrames, string>>,
): Dimension => {
    // Config block takes priority, then meta block
    const meta = merge({}, column.meta, column.config?.meta);
    let type = meta.dimension?.type || column.data_type || DimensionType.STRING;
    if (!Object.values(DimensionType).includes(type)) {
        throw new MissingCatalogEntryError(
            `Could not recognise type "${type}" for dimension "${
                column.name
            }" in dbt model "${model.name}". Valid types are: ${Object.values(
                DimensionType,
            ).join(', ')}`,
            {},
        );
    }
    let name = meta.dimension?.name || column.name;
    let sql = meta.dimension?.sql || defaultSql(column.name);
    let label = meta.dimension?.label || friendlyName(name);
    if (type === DimensionType.TIMESTAMP && !disableTimestampConversion) {
        sql = convertTimestampToUtcSql(sql, targetWarehouse);
    }
    // YAML declaration wins over the warehouse catalog. The catalog describes
    // the physical column, so its domain is dropped when custom SQL replaces
    // the column — the expression may change the domain — and for additional
    // dimensions, whose carrier column is the parent's, not their own.
    // Computed on the base type so interval children inherit it like
    // skipTimezoneConversion does.
    const rawTimestampDomain =
        meta.dimension?.timestamp_domain ??
        (meta.dimension?.sql || isAdditionalDimension
            ? undefined
            : column.timestamp_domain);
    const timestampDomain: TimestampDomain | undefined =
        type === DimensionType.TIMESTAMP &&
        isTimestampDomain(rawTimestampDomain)
            ? rawTimestampDomain
            : undefined;
    const isIntervalBase =
        timeInterval === undefined && isInterval(type, meta.dimension);

    let timeIntervalBaseDimensionName: string | undefined;
    let timeIntervalBaseDimensionType: DimensionType | undefined;

    const groups: string[] = convertToGroups(
        meta.dimension?.groups,
        meta.dimension?.group_label,
    );
    const convertedFilterAutocomplete =
        meta.dimension?.filter_autocomplete !== undefined
            ? convertFilterAutocomplete(
                  meta.dimension.filter_autocomplete,
                  model.name,
                  name,
              )
            : undefined;
    if (convertedFilterAutocomplete?.warnings) {
        warnings?.push(...convertedFilterAutocomplete.warnings);
    }

    if (timeInterval) {
        timeIntervalBaseDimensionName = name;
        timeIntervalBaseDimensionType = type;
        sql = timeFrameConfigs[timeInterval].getSql(
            targetWarehouse,
            timeInterval,
            sql,
            type,
            startOfWeek,
        );
        name = `${column.name}_${timeInterval.toLowerCase()}`;
        const grainOverride = granularityLabels?.[timeInterval];
        label = grainOverride
            ? `${label} ${grainOverride}`
            : `${label} ${timeFrameConfigs[timeInterval]
                  .getLabel()
                  .toLowerCase()}`;

        groups.push(
            meta.dimension?.label ??
                friendlyName(timeIntervalBaseDimensionName),
        );

        type = timeFrameConfigs[timeInterval].getDimensionType(type);
    }
    return {
        index,
        fieldType: FieldType.DIMENSION,
        name,
        label,
        sql,
        table: model.name,
        tableLabel,
        type,
        description: meta.dimension?.description || column.description,
        source,
        timeInterval,
        timeIntervalBaseDimensionName,
        timeIntervalBaseDimensionType,
        ...(timeInterval && granularityLabels?.[timeInterval]
            ? { timeIntervalLabel: granularityLabels[timeInterval] }
            : {}),
        hidden: !!meta.dimension?.hidden,
        format: meta.dimension?.format,
        round: meta.dimension?.round,
        compact: meta.dimension?.compact,
        separator: meta.dimension?.separator,
        requiredAttributes: meta.dimension?.required_attributes,
        anyAttributes: meta.dimension?.any_attributes,
        colors: meta.dimension?.colors,
        ...(meta.dimension?.urls ? { urls: meta.dimension.urls } : {}),
        ...(meta.dimension?.image ? { image: meta.dimension.image } : {}),
        ...(meta.dimension?.richText
            ? { richText: meta.dimension.richText }
            : {}),
        ...(meta.dimension?.filter_autocomplete
            ? {
                  filterAutocomplete:
                      convertedFilterAutocomplete?.filterAutocomplete,
              }
            : {}),
        ...(isAdditionalDimension ? { isAdditionalDimension } : {}),
        // Polarity flip: YAML reads `convert_timezone: false` (defaults true,
        // matches dbt convention); in-memory we store the inverse so truthiness
        // matches the semantic — `if (dim.skipTimezoneConversion)` is correct,
        // no `=== false` trap, and absent collapses to the default.
        ...(meta.dimension?.convert_timezone === false
            ? { skipTimezoneConversion: true }
            : {}),
        ...(timestampDomain ? { timestampDomain } : {}),
        groups,
        isIntervalBase,
        ...(meta.dimension && meta.dimension.tags
            ? {
                  tags: Array.isArray(meta.dimension.tags)
                      ? meta.dimension.tags
                      : [meta.dimension.tags],
              }
            : {}),
        ...(meta.dimension?.ai_hint
            ? { aiHint: convertToAiHints(meta.dimension.ai_hint) }
            : {}),
        ...(meta.dimension?.case_sensitive !== undefined
            ? { caseSensitive: meta.dimension.case_sensitive }
            : {}),
        ...(meta.dimension?.spotlight?.filter_by === false ||
        meta.dimension?.spotlight?.segment_by === false
            ? {
                  spotlight: {
                      ...(meta.dimension?.spotlight?.filter_by === false && {
                          filterBy: false,
                      }),
                      ...(meta.dimension?.spotlight?.segment_by === false && {
                          segmentBy: false,
                      }),
                  },
              }
            : {}),
    };
};

/**
 * Convert an explore-scoped additional dimension to Dimension(s).
 * Reuses convertDimension by creating a synthetic column object.
 * Returns the base dimension plus any time interval dimensions.
 */
const convertExploreScopedDimension = (
    index: number,
    tableName: string,
    tableLabel: string,
    dimensionName: string,
    dimensionConfig: DbtExploreLightdashAdditionalDimension,
    targetWarehouse: SupportedDbtAdapter,
    startOfWeek?: WeekDay | null,
): Record<string, Dimension> => {
    // Create a synthetic column to reuse convertDimension
    const syntheticColumn: DbtModelColumn = {
        name: dimensionName,
        data_type: dimensionConfig.type,
        meta: {
            dimension: dimensionConfig,
        },
    };

    const syntheticModel = {
        name: tableName,
        relation_name: tableName,
    };

    const baseDimension = convertDimension(
        index,
        targetWarehouse,
        syntheticModel,
        tableLabel,
        syntheticColumn,
        undefined,
        undefined,
        startOfWeek,
        true, // isAdditionalDimension
    );

    const result: Record<string, Dimension> = {
        [dimensionName]: baseDimension,
    };

    // Process time intervals if applicable (same logic as column-level additional dimensions)
    if (baseDimension.isIntervalBase) {
        let intervals: TimeFrames[] = [];

        if (
            dimensionConfig.time_intervals &&
            Array.isArray(dimensionConfig.time_intervals)
        ) {
            intervals = validateTimeFrames(dimensionConfig.time_intervals);
        } else {
            intervals = getDefaultTimeFrames(dimensionConfig.type);
        }

        intervals.forEach((interval) => {
            const intervalDimension = convertDimension(
                index,
                targetWarehouse,
                syntheticModel,
                tableLabel,
                syntheticColumn,
                undefined,
                interval,
                startOfWeek,
                true, // isAdditionalDimension
            );
            result[intervalDimension.name] = intervalDimension;
        });
    }

    return result;
};

const generateTableLineage = (
    model: DbtModelNode,
    depGraph: ReturnType<typeof buildModelGraph>,
): LineageGraph => {
    const modelFamilyIds = [
        ...depGraph.dependantsOf(model.unique_id),
        ...depGraph.dependenciesOf(model.unique_id),
        model.unique_id,
    ];
    return modelFamilyIds.reduce<LineageGraph>(
        (prev, nodeId) => ({
            ...prev,
            [depGraph.getNodeData(nodeId).name]: depGraph
                .directDependenciesOf(nodeId)
                .map((d) => depGraph.getNodeData(d)),
        }),
        {},
    );
};

function normalizePrimaryKey(
    primaryKey: DbtModelNode['meta']['primary_key'],
): string[] | undefined {
    if (primaryKey) {
        return Array.isArray(primaryKey) ? primaryKey : [primaryKey];
    }
    return undefined;
}

function validateSets(
    dimensions: Record<string, Dimension>,
    allMetrics: Record<string, Metric>,
    model: DbtModelNode,
    meta: DbtModelNode['meta'],
    allowPartialCompilation?: boolean,
): InlineError[] {
    const warnings: InlineError[] = [];
    const allFieldNames = new Set([
        ...Object.keys(dimensions),
        ...Object.keys(allMetrics),
    ]);

    if (!meta.sets) return warnings;

    Object.entries(meta.sets).forEach(([setName, setDef]) => {
        // Validate set name doesn't conflict with field names
        if (allFieldNames.has(setName)) {
            const errorMessage = `Set name "${setName}" in model "${model.name}" conflicts with an existing field name. Set names must be unique from dimension and metric names.`;
            if (allowPartialCompilation) {
                warnings.push({
                    type: InlineErrorType.SET_VALIDATION_ERROR,
                    message: errorMessage,
                });
                return; // Skip this set
            }
            throw new ParseError(errorMessage);
        }

        // Validate set definition structure
        if (!setDef.fields || !Array.isArray(setDef.fields)) {
            const errorMessage = `Set "${setName}" in model "${model.name}" must have a "fields" array`;
            if (allowPartialCompilation) {
                warnings.push({
                    type: InlineErrorType.SET_VALIDATION_ERROR,
                    message: errorMessage,
                });
                return; // Skip this set
            }
            throw new ParseError(errorMessage);
        }

        if (setDef.fields.length === 0) {
            const errorMessage = `Set "${setName}" in model "${model.name}" cannot be empty`;
            if (allowPartialCompilation) {
                warnings.push({
                    type: InlineErrorType.SET_VALIDATION_ERROR,
                    message: errorMessage,
                });
                return; // Skip this set
            }
            throw new ParseError(errorMessage);
        }

        // Validate field names don't have invalid characters
        setDef.fields.forEach((field) => {
            if (typeof field !== 'string') {
                const errorMessage = `Set "${setName}" in model "${model.name}" contains non-string field: ${field}`;
                if (allowPartialCompilation) {
                    warnings.push({
                        type: InlineErrorType.SET_VALIDATION_ERROR,
                        message: errorMessage,
                    });
                    return; // Skip this field
                }
                throw new ParseError(errorMessage);
            }

            // Allow field references ending with * (set references)
            // Allow field references starting with - (exclusions)
            const cleanField = field.replace(/^-/, '').replace(/\*$/, '');

            // Validate that the clean field name follows the lightdash variable pattern
            // (letters, numbers, underscores, and dots only)
            if (cleanField && !/^[a-zA-Z0-9_.]+$/.test(cleanField)) {
                const errorMessage = `Set "${setName}" in model "${model.name}" contains invalid field name "${field}". Field names must contain only letters, numbers, underscores, and dots.`;
                if (allowPartialCompilation) {
                    warnings.push({
                        type: InlineErrorType.SET_VALIDATION_ERROR,
                        message: errorMessage,
                    });
                    return; // Skip this field
                }
                throw new ParseError(errorMessage);
            }

            const isModelFieldName =
                !field.endsWith('*') && !field.startsWith('-');

            // Validate that regular field references exist in the model
            if (isModelFieldName) {
                const [joinName, fieldName] = field.includes('.')
                    ? field.split('.')
                    : [null, field];

                if (joinName) {
                    const joins = meta.joins || [];
                    const allJoinNames = joins.map((j) => j.alias || j.join);

                    if (!allJoinNames.includes(joinName)) {
                        const errorMessage = `Set "${setName}" in model "${model.name}" references non-existent join model "${joinName}".`;
                        if (allowPartialCompilation) {
                            warnings.push({
                                type: InlineErrorType.SET_VALIDATION_ERROR,
                                message: errorMessage,
                            });
                            return; // Skip this field
                        }
                        throw new ParseError(errorMessage);
                    }
                } else if (!allFieldNames.has(fieldName)) {
                    const errorMessage = `Set "${setName}" in model "${model.name}" references non-existent model field "${field}". Fields must correspond to actual dimensions or metrics in the model.`;
                    if (allowPartialCompilation) {
                        warnings.push({
                            type: InlineErrorType.SET_VALIDATION_ERROR,
                            message: errorMessage,
                        });
                        return; // Skip this field
                    }
                    throw new ParseError(errorMessage);
                }
            }

            // Validate nesting level: if this set references another set,
            // we check up to 3 levels of nesting
            const checkNesting = (
                fields: (string | unknown)[],
                depth: number,
            ) => {
                if (depth > 3) {
                    const errorMessage = `Set "${setName}" in model "${model.name}" exceeds the maximum nesting level of 3.`;
                    if (allowPartialCompilation) {
                        warnings.push({
                            type: InlineErrorType.SET_VALIDATION_ERROR,
                            message: errorMessage,
                        });
                        return; // Stop checking nesting
                    }
                    throw new ParseError(errorMessage);
                }

                fields.forEach((f) => {
                    if (
                        typeof f === 'string' &&
                        f.endsWith('*') &&
                        !f.startsWith('-')
                    ) {
                        const referencedSetName = f.substring(0, f.length - 1);
                        const referencedSet = meta.sets?.[referencedSetName];

                        if (referencedSet) {
                            checkNesting(referencedSet.fields, depth + 1);
                        }
                    }
                });
            };

            if (!isModelFieldName && field.endsWith('*')) {
                const referencedSetName = field.substring(0, field.length - 1);
                const referencedSet = meta.sets?.[referencedSetName];

                if (referencedSet) {
                    checkNesting(referencedSet.fields, 2);
                }
            }
        });
    });

    return warnings;
}

const getColumnMeta = (column: DbtModelColumn): DbtColumnMetadata =>
    merge({}, column.meta, column.config?.meta);

const hasRepeatedAncestor = (column: DbtModelColumn): boolean =>
    (column.repeated_ancestors?.length ?? 0) > 0;

/**
 * Under partial compilation a model filter with a map value is dropped with a
 * warning so the explore stays usable; otherwise the parser rejects it.
 */
function dropMapValuedModelFilters(
    owner: string,
    filters: RequiredFilter[] | undefined,
    allowPartialCompilation: boolean | undefined,
): { filters: RequiredFilter[] | undefined; warnings: InlineError[] } {
    if (!allowPartialCompilation || !filters) {
        return { filters, warnings: [] };
    }
    const warnings: InlineError[] = [];
    const validFilters = filters.filter((filter) => {
        const mapValuedKeys = Object.keys(filter).filter((key) =>
            isFilterValueMap(filter[key]),
        );
        mapValuedKeys.forEach((key) =>
            warnings.push({
                type: InlineErrorType.MODEL_FILTER_ERROR,
                message: `Filter "${key}" in ${owner} was ignored: it must be a single value or a list of values, not a map`,
            }),
        );
        return mapValuedKeys.length === 0;
    });
    return { filters: validFilters, warnings };
}

// Model-level additional dimensions have no column to fall back on.
const isCompleteAdditionalDimension = (
    config: DbtColumnLightdashAdditionalDimension,
): config is DbtExploreLightdashAdditionalDimension =>
    Boolean(config.type && config.sql);

const getModelAdditionalDimensions = (
    model: Pick<DbtRawModelNode, 'meta' | 'config'>,
): Record<string, DbtColumnLightdashAdditionalDimension> =>
    merge({}, model.meta, model.config?.meta).additional_dimensions ?? {};

export const hasModelAdditionalDimension = (
    model: Pick<DbtRawModelNode, 'meta' | 'config'>,
): boolean =>
    Object.values(getModelAdditionalDimensions(model)).some(
        isCompleteAdditionalDimension,
    );

export const convertTable = (
    adapterType: SupportedDbtAdapter,
    model: DbtModelNode,
    spotlightConfig: LightdashProjectConfig['spotlight'],
    startOfWeek?: WeekDay | null,
    disableTimestampConversion?: boolean,
    customGranularities?: Record<string, CustomGranularity>,
    allowPartialCompilation?: boolean,
    additionalTimeIntervals?: ResolvedAdditionalTimeIntervals,
    granularityLabels?: Partial<Record<TimeFrames, string>>,
): Omit<Table, 'lineageGraph'> => {
    // Config block takes priority, then meta block
    const meta = merge({}, model.meta, model.config?.meta);
    const tableLabel = meta.label || friendlyName(model.name);
    const tableWarnings: InlineError[] = [];

    const processIntervalDimension = (
        dim: Dimension,
        overrideTimeIntervals: DbtColumnLightdashDimension['time_intervals'],
        column: DbtModelColumn,
        columnMeta: DbtColumnMetadata,
        index: number,
    ) => {
        if (dim.isIntervalBase) {
            let allIntervals: (TimeFrames | string)[] = [];

            if (
                !dim.isAdditionalDimension &&
                columnMeta.dimension?.time_intervals &&
                Array.isArray(columnMeta?.dimension.time_intervals)
            ) {
                allIntervals = columnMeta.dimension.time_intervals;
            } else if (
                dim.isAdditionalDimension &&
                Array.isArray(overrideTimeIntervals)
            ) {
                allIntervals = overrideTimeIntervals;
            } else {
                allIntervals = getTimeFramesWithProjectDefaults(
                    dim.type,
                    additionalTimeIntervals,
                );
            }

            // Split into standard TimeFrames and custom granularity names
            const intervals = validateTimeFrames(allIntervals);
            const customIntervalNames = allIntervals.filter(
                (v) => !isTimeInterval(v.toUpperCase()),
            );

            const dimensionMeta = {
                ...columnMeta.dimension,
                type: dim.type,
                label: dim.label,
                groups: dim.groups,
                sql: dim.sql,
                description: dim.description,
                hidden: dim.hidden,
                // Additional-dim children must inherit the additional
                // dimension's own resolved domain, not the parent
                // column's annotation riding in the meta spread.
                timestamp_domain: dim.timestampDomain,
            };

            // Generate standard interval dimensions
            const standardDims = intervals.reduce<Record<string, Dimension>>(
                (acc, interval) => ({
                    ...acc,
                    [`${dim.name}_${interval.toLowerCase()}`]: convertDimension(
                        index,
                        adapterType,
                        model,
                        tableLabel,
                        {
                            ...column,
                            ...('isAdditionalDimension' in dim &&
                            dim.isAdditionalDimension
                                ? {
                                      name: dim.name,
                                      meta: {
                                          dimension: dimensionMeta,
                                      },
                                      // In dbt 1.10+, config.meta takes precedence over meta
                                      // so we must set config.meta.dimension to prevent
                                      // the base dimension's properties from overwriting
                                      config: {
                                          meta: {
                                              dimension: dimensionMeta,
                                          },
                                      },
                                  }
                                : {}),
                        },
                        undefined,
                        interval,
                        startOfWeek,
                        'isAdditionalDimension' in dim &&
                            dim.isAdditionalDimension,
                        // Additional-dim children derive from the
                        // parent's compiled sql, which already
                        // carries the timestamp conversion.
                        dim.isAdditionalDimension
                            ? true
                            : disableTimestampConversion,
                        undefined,
                        granularityLabels,
                    ),
                }),
                {},
            );

            // Generate custom granularity dimensions
            const customDims = customIntervalNames.reduce<
                Record<string, Dimension>
            >((acc, customName) => {
                const granularity = customGranularities?.[customName];
                if (!granularity) {
                    tableWarnings.push({
                        type: InlineErrorType.FIELD_ERROR,
                        message: `Unknown time interval "${customName}" on column "${dim.name}" in model "${model.name}". It is not a standard time frame or a custom granularity defined in lightdash.config.yml.`,
                    });
                    return acc;
                }

                const customSql = granularity.sql.replace(
                    /\$\{COLUMN\}/g,
                    () => dim.sql,
                );
                const customType = granularity.type || DimensionType.DATE;
                const customDimName = `${dim.name}_${customName}`;

                const groups: string[] = [...(dim.groups || [])];
                if (!groups.includes(dim.label)) {
                    groups.push(dim.label);
                }

                return {
                    ...acc,
                    [customDimName]: {
                        index,
                        fieldType: FieldType.DIMENSION,
                        name: customDimName,
                        label: granularity.label,
                        sql: customSql,
                        table: model.name,
                        tableLabel,
                        type: customType,
                        description: dim.description,
                        source: undefined,
                        timeInterval: undefined,
                        timeIntervalBaseDimensionName: dim.name,
                        timeIntervalBaseDimensionType: dim.type,
                        customTimeInterval: customName,
                        hidden: dim.hidden,
                        format: undefined,
                        round: undefined,
                        compact: undefined,
                        requiredAttributes: dim.requiredAttributes,
                        anyAttributes: dim.anyAttributes,
                        groups,
                        isIntervalBase: false,
                        isAdditionalDimension: dim.isAdditionalDimension,
                        ...(dim.skipTimezoneConversion
                            ? { skipTimezoneConversion: true }
                            : {}),
                        // Custom granularity SQL may change the base
                        // column's domain, so keep its output unknown.
                    } satisfies Dimension,
                };
            }, {});

            return { ...standardDims, ...customDims };
        }
        return {};
    };

    const [columnDimensions, metrics]: [
        Record<string, Dimension>,
        Record<string, Metric>,
    ] = Object.values(model.columns).reduce(
        ([prevDimensions, prevMetrics], column, index) => {
            // Config block takes priority, then meta block
            const columnMeta = merge({}, column.meta, column.config?.meta);
            const routedByUnnest = !columnMeta.dimension?.sql;
            // Leaves under an array belong to the unnested table, unless
            // custom SQL made the column scalar on purpose.
            if (routedByUnnest && hasRepeatedAncestor(column)) {
                return [prevDimensions, prevMetrics];
            }
            // A struct or array can't be selected as a scalar, but the
            // additional dimensions and explicit-SQL metrics declared under
            // it dereference its fields and stay on the model.
            const isContainer =
                routedByUnnest && column.nested_shape !== undefined;
            const isScalarArray =
                isContainer &&
                column.nested_shape?.repeated === true &&
                column.nested_shape.record === false;
            const dimension = isContainer
                ? undefined
                : convertDimension(
                      index,
                      adapterType,
                      model,
                      tableLabel,
                      column,
                      undefined,
                      undefined,
                      startOfWeek,
                      undefined,
                      disableTimestampConversion,
                      tableWarnings,
                      granularityLabels,
                  );

            let extraDimensions = dimension
                ? {
                      ...processIntervalDimension(
                          dimension,
                          undefined,
                          column,
                          columnMeta,
                          index,
                      ),
                  }
                : {};

            extraDimensions = Object.entries(
                columnMeta.additional_dimensions || {},
            ).reduce((acc, [subDimensionName, subDimension]) => {
                const additionalDim = convertDimension(
                    index,
                    adapterType,
                    model,
                    tableLabel,
                    {
                        ...column,
                        name: subDimensionName,
                        meta: {
                            dimension: subDimension,
                        },
                        config: {
                            meta: {
                                dimension: subDimension,
                            },
                        },
                    },
                    undefined,
                    undefined,
                    startOfWeek,
                    true,
                    disableTimestampConversion,
                    tableWarnings,
                    granularityLabels,
                );

                return {
                    ...acc,
                    // When the additional dim is interval AND the base dimension is a interval base then we want to compute all additional dims with the parent intervals otherwise just set the additional dim
                    [subDimensionName]: additionalDim,
                    ...processIntervalDimension(
                        additionalDim,
                        subDimension.time_intervals,
                        column,
                        columnMeta,
                        index,
                    ),
                };
            }, extraDimensions);

            // Metrics under an array of scalars aggregate its elements and
            // live on the unnested table. A struct's metrics stay: a count
            // of the struct itself is valid SQL and was how errors were
            // counted before containers stopped being dimensions.
            const columnMetrics = Object.fromEntries(
                Object.entries(columnMeta.metrics || {})
                    .filter(() => !isScalarArray)
                    .map(([name, metric]) => [
                        name,
                        convertColumnMetric({
                            modelName: model.name,
                            dimensionName: dimension?.name,
                            dimensionSql:
                                dimension?.sql ?? defaultSql(column.name),
                            dimensionType:
                                dimension?.type ??
                                column.data_type ??
                                DimensionType.STRING,
                            dimensionTimeInterval: dimension?.timeInterval,
                            name,
                            metric,
                            tableLabel,
                            requiredAttributes: dimension?.requiredAttributes,
                            anyAttributes: dimension?.anyAttributes,
                            spotlightConfig: {
                                ...spotlightConfig,
                                default_visibility:
                                    meta.spotlight?.visibility ??
                                    spotlightConfig.default_visibility,
                            },
                            modelCategories: meta.spotlight?.categories,
                            modelOwner: meta.spotlight?.owner ?? meta.owner,
                            defaultShowUnderlyingValues:
                                meta.default_show_underlying_values,
                        }),
                    ]),
            );

            return [
                {
                    ...prevDimensions,
                    ...(dimension ? { [column.name]: dimension } : {}),
                    ...extraDimensions,
                },
                { ...prevMetrics, ...columnMetrics },
            ];
        },
        [{}, {}],
    );

    const dimensions: Record<string, Dimension> = { ...columnDimensions };
    const metricNames = new Set([
        ...Object.keys(metrics),
        ...Object.keys(meta.metrics ?? {}),
    ]);
    const isDuplicateDimension = (name: string) => {
        const existing =
            (dimensions[name] && 'dimension') ||
            (metricNames.has(name) && 'metric');
        if (!existing) return false;
        tableWarnings.push({
            type: InlineErrorType.DUPLICATE_FIELD_NAME,
            message: `Skipped additional dimension "${name}" in model "${model.name}" because a ${existing} with the same name exists.`,
        });
        return true;
    };
    const columnCount = Object.keys(model.columns).length;
    Object.entries(getModelAdditionalDimensions(model)).forEach(
        ([name, config], position) => {
            if (!isCompleteAdditionalDimension(config)) {
                const missing = [
                    ...(config.type ? [] : ['type']),
                    ...(config.sql ? [] : ['sql']),
                ]
                    .map((key) => `"${key}"`)
                    .join(' and ');
                tableWarnings.push({
                    type: InlineErrorType.FIELD_ERROR,
                    message: `Skipped additional dimension "${name}" in model "${model.name}" because it is missing ${missing}. Model-level additional dimensions need both "type" and "sql".`,
                });
                return;
            }
            if (isDuplicateDimension(name)) return;
            const index = columnCount + position;
            const column: DbtModelColumn = {
                name,
                data_type: config.type,
                meta: { dimension: config },
            };
            const baseDimension = convertDimension(
                index,
                adapterType,
                model,
                tableLabel,
                column,
                undefined,
                undefined,
                startOfWeek,
                true,
                disableTimestampConversion,
                tableWarnings,
                granularityLabels,
            );
            dimensions[name] = baseDimension;
            Object.entries(
                processIntervalDimension(
                    baseDimension,
                    config.time_intervals,
                    column,
                    { dimension: config },
                    index,
                ),
            ).forEach(([intervalName, intervalDimension]) => {
                if (!isDuplicateDimension(intervalName)) {
                    dimensions[intervalName] = intervalDimension;
                }
            });
        },
    );

    const modelMetrics = Object.fromEntries(
        Object.entries(meta.metrics || {}).map(([name, metric]) => [
            name,
            convertModelMetric({
                modelName: model.name,
                name,
                metric,
                tableLabel,
                spotlightConfig: {
                    ...spotlightConfig,
                    default_visibility:
                        meta.spotlight?.visibility ??
                        spotlightConfig.default_visibility,
                },
                modelCategories: meta.spotlight?.categories,
                modelOwner: meta.spotlight?.owner ?? meta.owner,
                defaultShowUnderlyingValues:
                    meta.default_show_underlying_values,
            }),
        ]),
    );

    const allMetrics: Record<string, Metric> = Object.values({
        ...modelMetrics,
        ...metrics,
    }).reduce(
        (acc, metric, index) => ({
            ...acc,
            [metric.name]: { ...metric, index },
        }),
        {},
    );

    const duplicatedNames = Object.keys(allMetrics).filter((metric) =>
        Object.keys(dimensions).includes(metric),
    );
    if (duplicatedNames.length > 0) {
        duplicatedNames.forEach((name) => {
            delete allMetrics[name];
            tableWarnings.push({
                type: InlineErrorType.DUPLICATE_FIELD_NAME,
                message: `Skipped metric "${name}" because a dimension with the same name exists. Dimensions take priority.`,
            });
        });
    }

    const groupDetails: Record<string, FieldGroupType> = {};
    if (meta.group_details) {
        Object.entries(meta.group_details).forEach(([key, data]) => {
            groupDetails[key] = {
                label: data.label,
                description: data.description,
                ...(data.ai_hint
                    ? { aiHint: convertToAiHints(data.ai_hint) }
                    : {}),
            };
        });
    }

    if (meta.sets) {
        const warnings = validateSets(
            dimensions,
            allMetrics,
            model,
            meta,
            allowPartialCompilation,
        );
        tableWarnings.push(...warnings);
    }

    if (model.nested_columns_unavailable) {
        tableWarnings.push({
            type: InlineErrorType.WAREHOUSE_COLUMN_ERROR,
            message: `Nested columns in model "${model.name}" compile as plain columns: ${model.nested_columns_unavailable}`,
        });
    }

    const requiredFilters = dropMapValuedModelFilters(
        `model "${model.name}"`,
        meta.required_filters,
        allowPartialCompilation,
    );
    const defaultFilters = dropMapValuedModelFilters(
        `model "${model.name}"`,
        meta.default_filters,
        allowPartialCompilation,
    );
    tableWarnings.push(...requiredFilters.warnings, ...defaultFilters.warnings);

    const sqlTable = meta.sql_from || model.relation_name;
    if (sqlTable === null || sqlTable === undefined || sqlTable === '') {
        throw new Error(`Model "${model.name}" is missing a table reference.`);
    }

    // Expand set refs here so the query-time fallback (used when drilling from
    // a non-metric cell) always receives plain field refs.
    const showUnderlyingValuesContext = `"default_show_underlying_values" in model "${model.name}"`;
    const expandedDefaultShowUnderlyingValues =
        meta.default_show_underlying_values
            ? expandFieldsWithSetsLenient(meta.default_show_underlying_values, {
                  name: model.name,
                  sets: meta.sets,
              })
            : undefined;
    expandedDefaultShowUnderlyingValues?.setExpansionErrors.forEach((problem) =>
        tableWarnings.push(
            showUnderlyingValuesWarning(showUnderlyingValuesContext, problem),
        ),
    );
    const defaultShowUnderlyingValues =
        expandedDefaultShowUnderlyingValues?.fields.filter((ref) => {
            const parts = ref.split('.');
            if (parts.length > 2) {
                tableWarnings.push(
                    showUnderlyingValuesWarning(
                        showUnderlyingValuesContext,
                        `Invalid reference "${ref}".`,
                    ),
                );
                return false;
            }
            const [tableRef, fieldRef] =
                parts.length === 2 ? parts : [model.name, ref];
            if (tableRef !== model.name) {
                // Refs to other models can only resolve at explore compile time.
                return true;
            }
            const isValidReference = !!(
                dimensions[fieldRef] || allMetrics[fieldRef]
            );
            if (!isValidReference) {
                tableWarnings.push(
                    showUnderlyingValuesWarning(
                        showUnderlyingValuesContext,
                        `Unknown field "${ref}" in table "${model.name}".`,
                    ),
                );
            }
            return isValidReference;
        });

    return {
        name: model.name,
        label: tableLabel,
        database: model.database,
        schema: model.schema,
        sqlTable,
        description: model.description || `${model.name} table`,
        dimensions,
        metrics: allMetrics,
        orderFieldsBy:
            meta.order_fields_by &&
            Object.values(OrderFieldsByStrategy).includes(
                meta.order_fields_by.toUpperCase() as OrderFieldsByStrategy,
            )
                ? (meta.order_fields_by.toUpperCase() as OrderFieldsByStrategy)
                : OrderFieldsByStrategy.LABEL,
        groupLabel: meta.group_label,
        primaryKey: normalizePrimaryKey(meta.primary_key),
        sqlWhere: meta.sql_filter || meta.sql_where,
        requiredFilters: parseModelRequiredFilters({
            requiredFilters: requiredFilters.filters,
            defaultFilters: defaultFilters.filters,
        }),
        requiredAttributes: meta.required_attributes,
        anyAttributes: meta.any_attributes,
        groupDetails,
        ...(meta.default_time_dimension
            ? {
                  defaultTimeDimension: {
                      field: meta.default_time_dimension.field,
                      interval: meta.default_time_dimension.interval,
                  },
              }
            : {}),
        ...(defaultShowUnderlyingValues ? { defaultShowUnderlyingValues } : {}),
        ...(meta.ai_hint ? { aiHint: convertToAiHints(meta.ai_hint) } : {}),
        ...(meta.parameters ? { parameters: meta.parameters } : {}),
        ...(meta.sets ? { sets: meta.sets } : {}),
        ...(tableWarnings.length > 0 ? { warnings: tableWarnings } : {}),
        ...(model.package_name ? { dbtPackageName: model.package_name } : {}),
        ...(model.lightdash_source_uuid
            ? { dbtSourceUuid: model.lightdash_source_uuid }
            : {}),
        ...(model.patch_path
            ? { ymlPath: patchPathParts(model.patch_path).path }
            : {}),
        ...(model.path ? { sqlPath: model.path } : {}),
    };
};

const translateDbtModelsToTableLineage = (
    models: DbtModelNode[],
): Record<string, Pick<Table, 'lineageGraph'>> => {
    const graph = buildModelGraph(models);
    const lineageByModelName: Record<string, Pick<Table, 'lineageGraph'>> = {};
    models.forEach((currentValue) => {
        lineageByModelName[currentValue.name] = {
            lineageGraph: generateTableLineage(currentValue, graph),
        };
    });
    return lineageByModelName;
};

export type ExplorePostProcessor = (
    compiledExplores: Explore[],
    context: {
        model: DbtModelNode;
        meta: Record<string, unknown>;
        startOfWeek: WeekDay | null;
    },
) => (Explore | ExploreError)[];

export const getNestedTableName = (modelName: string, columnPath: string) =>
    `${modelName}__${columnPath.split('.').join('__')}`;

type NestedTableTemplate = {
    nodePath: string;
    segment: string;
    parentPath: string;
    /** Leaf columns renamed to the remainder of their path below the node. */
    columns: DbtModelColumn[];
    label: string | undefined;
    description: string | undefined;
};

const isRepeatedScalarColumn = (column: DbtModelColumn): boolean =>
    column.nested_shape?.repeated === true &&
    column.nested_shape.record === false &&
    !getColumnMeta(column).dimension?.sql;

/**
 * An array of scalars has no leaves of its own: the element is the value, so
 * the virtual table exposes it as a single `value` dimension whose SQL is the
 * unnest alias itself. The container's dimension config (type, format...)
 * applies to that element; its label names the table instead.
 */
const getScalarElementColumn = (container: DbtModelColumn): DbtModelColumn => {
    const {
        repeated_ancestors: _ancestors,
        nested_shape: _shape,
        config: _config,
        ...column
    } = container;
    const {
        dimension,
        additional_dimensions: _additionalDimensions,
        ...meta
    } = getColumnMeta(container);
    const { label: _label, ...dimensionConfig } = dimension ?? {};
    return {
        ...column,
        name: 'value',
        description: container.description ?? `Element of ${container.name}`,
        meta: { ...meta, dimension: { ...dimensionConfig, sql: '${TABLE}' } },
    };
};

/**
 * One template per repeated node: every array of records reached by a
 * documented leaf, and every documented array of scalars. Outermost first so
 * a child's join always follows its parent's. Templates carry no table
 * names: the same model can be joined under several aliases, and the UNNEST
 * has to reference the parent by the name it has in that explore.
 */
export const getNestedTableTemplates = (
    model: DbtModelNode,
): NestedTableTemplate[] => {
    const columns = Object.values(model.columns);
    const isRoutedLeaf = (column: DbtModelColumn) =>
        hasRepeatedAncestor(column) && !getColumnMeta(column).dimension?.sql;
    const nodePaths = Array.from(
        new Set([
            ...columns
                .filter(isRoutedLeaf)
                .flatMap((column) => column.repeated_ancestors ?? []),
            ...columns
                .filter(isRepeatedScalarColumn)
                .flatMap((column) => [
                    ...(column.repeated_ancestors ?? []),
                    column.name,
                ]),
        ]),
    ).sort(
        (a, b) =>
            a.split('.').length - b.split('.').length || a.localeCompare(b),
    );
    // A node can sit below a struct inside its repeated parent, so the
    // parent is the deepest repeated prefix, not the previous path segment.
    const getParentPath = (nodePath: string) =>
        nodePaths
            .filter((candidate) => nodePath.startsWith(`${candidate}.`))
            .sort((a, b) => b.length - a.length)[0] ?? '';
    return nodePaths.map((nodePath) => {
        const parentPath = getParentPath(nodePath);
        const container = model.columns[nodePath];
        const leafColumns = columns
            .filter(
                (column) =>
                    isRoutedLeaf(column) &&
                    column.repeated_ancestors?.[
                        column.repeated_ancestors.length - 1
                    ] === nodePath,
            )
            .map(
                ({
                    repeated_ancestors: _ancestors,
                    nested_shape: nestedShape,
                    ...column
                }): DbtModelColumn => ({
                    ...column,
                    name: column.name.slice(nodePath.length + 1),
                    ...(nestedShape ? { nested_shape: nestedShape } : {}),
                }),
            );
        return {
            nodePath,
            segment: parentPath
                ? nodePath.slice(parentPath.length + 1)
                : nodePath,
            parentPath,
            columns:
                container && isRepeatedScalarColumn(container)
                    ? [getScalarElementColumn(container)]
                    : leafColumns,
            label: container
                ? getColumnMeta(container).dimension?.label
                : undefined,
            description: container?.description,
        };
    });
};

type InstantiateNestedTablesArgs = {
    adapterType: SupportedDbtAdapter;
    warehouseSqlBuilder: WarehouseSqlBuilder;
    model: DbtModelNode;
    templates: NestedTableTemplate[];
    /** Name the parent model has in the explore: its own name or its join alias. */
    parentAlias: string;
    parentLabel: string;
    reservedTableNames: Set<string>;
    spotlightConfig: LightdashProjectConfig['spotlight'];
    startOfWeek?: WeekDay | null;
    disableTimestampConversion?: boolean;
    customGranularities?: Record<string, CustomGranularity>;
    allowPartialCompilation?: boolean;
    additionalTimeIntervals?: ResolvedAdditionalTimeIntervals;
    granularityLabels?: Partial<Record<TimeFrames, string>>;
};

/**
 * Turns a model's templates into virtual tables for one parent alias. Each is
 * a synthetic model run through convertTable, so leaves keep every column
 * feature; its FROM item is the warehouse's unnest of the parent's column and
 * it is joined as one-to-many. Field ids follow the alias, exactly as an
 * aliased join renames its own fields.
 */
export const instantiateNestedTables = ({
    adapterType,
    warehouseSqlBuilder,
    model,
    templates,
    parentAlias,
    parentLabel,
    reservedTableNames,
    spotlightConfig,
    startOfWeek,
    disableTimestampConversion,
    customGranularities,
    allowPartialCompilation,
    additionalTimeIntervals,
    granularityLabels,
}: InstantiateNestedTablesArgs): {
    tables: Omit<Table, 'lineageGraph'>[];
    joins: NonNullable<DbtModelNode['meta']['joins']>;
} => {
    const fieldQuoteChar = warehouseSqlBuilder.getFieldQuoteChar();
    const labelsByPath = new Map<string, string>();
    // A chained unnest explodes a column of the parent element, so it has to
    // reference the parent the way that warehouse addresses elements.
    const elementSqlByPath = new Map<string, string>();
    return templates.reduce<{
        tables: Omit<Table, 'lineageGraph'>[];
        joins: NonNullable<DbtModelNode['meta']['joins']>;
    }>(
        (acc, template) => {
            const { nodePath, segment, parentPath } = template;
            const parentTable = parentPath
                ? getNestedTableName(parentAlias, parentPath)
                : parentAlias;
            const tableName = getNestedTableName(parentAlias, nodePath);
            if (reservedTableNames.has(tableName)) {
                throw new ParseError(
                    `Repeated column "${nodePath}" in model "${model.name}" would be unnested as table "${tableName}" under "${parentAlias}", but that name is already used by another table in the explore. Rename one of them.`,
                );
            }
            const label =
                template.label ??
                [
                    labelsByPath.get(parentPath) ?? parentLabel,
                    ...segment.split('.').map(friendlyName),
                ].join(': ');
            labelsByPath.set(nodePath, label);

            const unnest = warehouseSqlBuilder.getUnnestSql({
                parentElementSql:
                    elementSqlByPath.get(parentPath) ??
                    `${fieldQuoteChar}${parentTable}${fieldQuoteChar}`,
                columnSegment: segment,
                alias: tableName,
            });
            if (unnest === null) {
                throw new NotSupportedError(
                    `Repeated column "${nodePath}" in model "${model.name}" can't be unnested: ${adapterType} doesn't support unnesting repeated columns yet.`,
                );
            }
            elementSqlByPath.set(nodePath, unnest.elementSql);

            const offsetColumn: DbtModelColumn = {
                name: 'offset',
                description: `Position of the element within ${nodePath}, starting at 0`,
                data_type: DimensionType.NUMBER,
                meta: {
                    dimension: {
                        type: DimensionType.NUMBER,
                        sql: unnest.offsetSql,
                    },
                },
            };
            const syntheticModel: DbtModelNode = {
                ...model,
                name: tableName,
                alias: tableName,
                unique_id: `${model.unique_id}.${parentAlias}.${nodePath}`,
                description:
                    template.description ??
                    `Elements of ${nodePath} in ${parentAlias}`,
                relation_name: unnest.fromSql,
                columns: Object.fromEntries(
                    [...template.columns, offsetColumn].map((column) => [
                        column.name,
                        column,
                    ]),
                ),
                meta: { label },
                config: { ...model.config, meta: {} },
            };
            const table: Omit<Table, 'lineageGraph'> = {
                ...convertTable(
                    adapterType,
                    syntheticModel,
                    spotlightConfig,
                    startOfWeek,
                    disableTimestampConversion,
                    customGranularities,
                    allowPartialCompilation,
                    additionalTimeIntervals,
                    granularityLabels,
                ),
                nestedFrom: {
                    parentTable,
                    columnPath: nodePath,
                    elementSql: unnest.elementSql,
                    offsetSql: unnest.offsetSql,
                    joinCondition: unnest.joinCondition,
                },
            };
            return {
                tables: [...acc.tables, table],
                joins: [
                    ...acc.joins,
                    {
                        join: tableName,
                        sql_on: 'TRUE',
                        type: 'left',
                        relationship: JoinRelationship.ONE_TO_MANY,
                        label,
                        description: table.description,
                    },
                ],
            };
        },
        { tables: [], joins: [] },
    );
};

export type DbtJoinAvailability = Readonly<{
    unavailableSources: readonly Readonly<{
        sourceUuid: string;
        sourceName: string;
        withoutSavedExplores?: true;
    }>[];
}>;

export type PlainExploreNameOwner = Readonly<{
    sourceUuid: string;
    sourceName: string;
}>;

export type PlainExploreNameOwners = ReadonlyMap<string, PlainExploreNameOwner>;

export type PrefixedExploreName = Readonly<{
    sourceUuid: string;
    exploreName: string;
}>;

export type PrefixedExploreNames = ReadonlyMap<
    string,
    readonly PrefixedExploreName[]
>;

export type ConvertExploresOptions = {
    joinAvailability?: DbtJoinAvailability;
    plainExploreNameOwners?: PlainExploreNameOwners;
    readableSourceUuids?: ReadonlySet<string>;
    prefixedExploreNames?: PrefixedExploreNames;
    unavailableModels?: readonly ModelInventoryEntry[];
    disableTimestampConversion?: boolean;
    allowPartialCompilation?: boolean;
    postProcessors?: ExplorePostProcessor[];
    deferExploreNaming?: boolean;
    modelInventory?: ModelInventoryEntry[];
    allowCrossSourceJoinFallback?: boolean;
    includeModelIdentity?: boolean;
    joinOnlyModels?: DbtModelNode[];
};

const RESERVED_MODEL_META_KEY_SET = new Set<string>(RESERVED_MODEL_META_KEYS);

const MODELS_PER_EVENT_LOOP_YIELD = 200;

// setImmediate has no timer clamp but exists only on Node; this package is
// bundled for the browser too.
const yieldToEventLoop = (): Promise<void> =>
    new Promise((resolve) => {
        if (typeof setImmediate === 'function') {
            setImmediate(resolve);
        } else {
            setTimeout(resolve, 0);
        }
    });

export async function* iterateExplores(
    ownModels: DbtModelNode[],
    loadSources: boolean,
    adapterType: SupportedDbtAdapter,
    warehouseSqlBuilder: WarehouseSqlBuilder,
    lightdashProjectConfig: LightdashProjectConfig,
    options?: ConvertExploresOptions,
): AsyncGenerator<Explore | ExploreError> {
    const {
        disableTimestampConversion,
        allowPartialCompilation,
        postProcessors,
        deferExploreNaming,
        includeModelIdentity = deferExploreNaming,
        allowCrossSourceJoinFallback = true,
        joinAvailability,
        plainExploreNameOwners,
        readableSourceUuids,
        prefixedExploreNames,
        unavailableModels = [],
        joinOnlyModels = [],
    } = options ?? {};
    const models =
        joinOnlyModels.length > 0
            ? [...ownModels, ...joinOnlyModels]
            : ownModels;
    const modelInventory = options?.modelInventory ?? models;
    const referencedJoinOnlyModels = new Set<DbtModelNode>();
    models.forEach((model) => assertValidDbtModelIdentifiers(model));
    const resolvedNamesByUniqueId = deferExploreNaming
        ? new Map(
              models.map((model) => [
                  model.unique_id,
                  getDeferredExploreName(model),
              ]),
          )
        : qualifyManifestNames(
              models.map((model) => ({
                  uniqueId: model.unique_id,
                  name: model.name,
                  version: model.version,
                  lightdash_source_name: model.lightdash_source_name,
                  package_name: model.package_name,
              })),
              'model',
          );
    const inventoryByNamespaceAndName = new Map<
        string,
        ModelInventoryEntry[]
    >();
    modelInventory.forEach((model) => {
        const key = getManifestNamespaceKey(model, model.name);
        if (key !== undefined)
            inventoryByNamespaceAndName.set(key, [
                ...(inventoryByNamespaceAndName.get(key) ?? []),
                model,
            ]);
    });
    const selectJoinTarget = (
        candidates: DbtModelNode[],
    ): DbtModelNode | null => {
        const first = candidates[0];
        if (candidates.every((model) => model.version == null))
            return candidates.length === 1 ? first : null;
        const key = getManifestNamespaceKey(first, first.name);
        if (
            candidates.some(
                (model) =>
                    model.version == null ||
                    model.package_name !== first.package_name ||
                    getManifestNamespaceKey(model, model.name) !== key,
            )
        )
            return null;
        const declarations = new Set(
            [
                ...candidates,
                ...(key === undefined
                    ? []
                    : (inventoryByNamespaceAndName.get(key) ?? [])),
            ].flatMap((model) =>
                model.latest_version == null
                    ? []
                    : [String(model.latest_version)],
            ),
        );
        if (declarations.size !== 1) return null;
        const latest = candidates.filter(
            (model) => String(model.version) === [...declarations][0],
        );
        return latest.length === 1 ? latest[0] : null;
    };
    const versionGroups = new Map<string, DbtModelNode[]>();
    models.forEach((model) => {
        const key = getManifestNamespaceKey(model, model.name);
        if (key !== undefined)
            versionGroups.set(key, [...(versionGroups.get(key) ?? []), model]);
    });
    const joinTargets = [...versionGroups.values()].map((candidates) => ({
        representative: candidates[0],
        target: selectJoinTarget(candidates),
    }));
    const unavailableGroups = new Map<string, ModelInventoryEntry>();
    unavailableModels.forEach((model) => {
        const key = getManifestNamespaceKey(model, model.name);
        if (key !== undefined && !versionGroups.has(key))
            unavailableGroups.set(key, model);
    });
    const allJoinTargets: {
        representative: ModelInventoryEntry;
        target: DbtModelNode | null;
    }[] = [
        ...joinTargets,
        ...[...unavailableGroups.values()].map((representative) => ({
            representative,
            target: null,
        })),
    ];
    const buildJoinLookup = (
        keyFor: (model: ModelInventoryEntry) => string | undefined,
    ) => {
        const lookup = new Map<string, DbtModelNode | null>();
        allJoinTargets.forEach(({ representative, target }) => {
            const key = keyFor(representative);
            if (key !== undefined)
                lookup.set(key, lookup.has(key) ? null : target);
        });
        return lookup;
    };
    const modelsByNamespaceAndName = buildJoinLookup((model) =>
        getManifestNamespaceKey(model, model.name),
    );
    const modelsByQualifiedName = buildJoinLookup(
        (model) =>
            `${model.lightdash_source_name ?? model.package_name}__${model.name}`,
    );
    const modelsByPlainName = buildJoinLookup((model) => model.name);
    const modelsBySourceAndName = buildJoinLookup((model) =>
        'lightdash_source_uuid' in model &&
        typeof model.lightdash_source_uuid === 'string'
            ? `${model.lightdash_source_uuid}\u0000${model.name}`
            : undefined,
    );
    const modelKeysBySavedPrefixedName = new Map(
        [...(prefixedExploreNames ?? [])].flatMap(([modelName, names]) =>
            names.map(
                ({ sourceUuid, exploreName }) =>
                    [exploreName, `${sourceUuid}\u0000${modelName}`] as const,
            ),
        ),
    );
    const modelByQualifiedOrSavedName = (joinName: string) => {
        if (modelsByQualifiedName.has(joinName))
            return modelsByQualifiedName.get(joinName);
        const key = modelKeysBySavedPrefixedName.get(joinName);
        return key === undefined
            ? undefined
            : (modelsBySourceAndName.get(key) ?? undefined);
    };
    const inventoryNamespaceKeys = new Set(
        modelInventory.map((model) =>
            getManifestNamespaceKey(model, model.name),
        ),
    );
    const missingJoinModels = new WeakMap<
        DbtModelJoin,
        PlainExploreNameOwner
    >();
    const joinResolutionErrors = new WeakMap<DbtModelJoin, string>();
    const skippedJoinsBySourceFailure = new WeakMap<
        DbtModelJoin,
        SkippedJoin
    >();
    const recordSkippedJoin = (
        join: DbtModelJoin,
        modelName: string,
        sources: readonly { sourceUuid: string; sourceName: string }[],
    ) => {
        if (plainExploreNameOwners === undefined) return;
        skippedJoinsBySourceFailure.set(join, {
            alias: join.alias || join.join,
            modelName,
            sources: sources.map(({ sourceUuid, sourceName }) => ({
                sourceUuid,
                sourceName,
            })),
        });
    };
    const joinResolutionNotes = new WeakMap<DbtModelJoin, string>();
    const describeOtherSources = (
        joinName: string,
        joinedModel: DbtModelNode,
    ): string | undefined => {
        if (plainExploreNameOwners === undefined) return undefined;
        const joinedSourceName =
            joinedModel.lightdash_source_name ?? joinedModel.package_name;
        const otherSourceNames = [
            ...new Set(
                modelInventory
                    .filter((entry) => entry.name === joinName)
                    .map(
                        (entry) =>
                            entry.lightdash_source_name ?? entry.package_name,
                    )
                    .filter((sourceName) => sourceName !== joinedSourceName),
            ),
        ].sort();
        if (otherSourceNames.length === 0) return undefined;
        return [
            `Join "${joinName}" uses the model from source "${joinedSourceName}".`,
            ...otherSourceNames.map(
                (sourceName) =>
                    `Use "${sourceName}__${joinName}" for the model from source "${sourceName}".`,
            ),
        ].join(' ');
    };
    const compiledSourceNames = new Set(
        [...models, ...modelInventory].map(
            (entry) => entry.lightdash_source_name ?? entry.package_name,
        ),
    );
    const describeUnreadableSources = (
        joinName: string,
        unreadableSources: readonly { sourceName: string }[],
    ): string => {
        const unreadableSourceNames = unreadableSources
            .map((source) => source.sourceName)
            .sort();
        const unreadableSourceList = unreadableSourceNames.join(', ');
        if (plainExploreNameOwners === undefined)
            return `source inventory is unavailable: ${unreadableSourceList}`;
        const namesReadableSource = [...compiledSourceNames].some(
            (sourceName) =>
                !unreadableSourceNames.includes(sourceName) &&
                joinName.startsWith(`${sourceName}__`),
        );
        if (namesReadableSource) return MISSING_JOIN_MODEL_REASON;
        const readableCandidates = [...modelsByQualifiedName.entries()]
            .filter(
                ([, candidate]) =>
                    candidate !== null && candidate.name === joinName,
            )
            .map(([qualifiedName]) => qualifiedName)
            .sort();
        if (readableCandidates.length > 0)
            return `the bare model name can also match a model in these sources, whose models Lightdash cannot read: ${unreadableSourceList}. Use one of: ${readableCandidates.join(', ')}`;
        return `no source that Lightdash can read has the model, and Lightdash cannot read the models of these sources: ${unreadableSourceList}`;
    };
    const describePrefixedPlainNameCandidates = (
        joinName: string,
        joiningSourceUuid: string | undefined,
    ): string | undefined => {
        const prefixedNames = (
            prefixedExploreNames?.get(joinName) ?? []
        ).filter(({ sourceUuid }) => sourceUuid !== joiningSourceUuid);
        if (prefixedNames.length === 0) return undefined;
        const candidates = allJoinTargets
            .map(({ representative }) => representative)
            .filter(
                (candidate) =>
                    candidate.name === joinName &&
                    !(
                        'lightdash_source_uuid' in candidate &&
                        candidate.lightdash_source_uuid === joiningSourceUuid
                    ),
            );
        const candidateNames = candidates.map((candidate) => {
            const savedName =
                'lightdash_source_uuid' in candidate
                    ? prefixedNames.find(
                          ({ sourceUuid }) =>
                              sourceUuid === candidate.lightdash_source_uuid,
                      )?.exploreName
                    : undefined;
            return {
                name:
                    savedName ??
                    `${candidate.lightdash_source_name ?? candidate.package_name}__${candidate.name}`,
                isSavedWithPrefix: savedName !== undefined,
            };
        });
        if (!candidateNames.some(({ isSavedWithPrefix }) => isSavedWithPrefix))
            return undefined;
        const names = [
            ...new Set(candidateNames.map(({ name }) => name)),
        ].sort();
        return `a model with this name has an explore name with a source prefix and is reached only by that name. Use one of: ${names.join(', ')}`;
    };
    const resolveJoins = (
        model: DbtModelNode,
        joins: DbtModelNode['meta']['joins'],
    ): DbtModelNode['meta']['joins'] =>
        joins?.map((join) => {
            const namespaceKey = getManifestNamespaceKey(model, join.join);
            if (namespaceKey === undefined) {
                return join;
            }
            const joinsOwnSourceModel =
                modelsByNamespaceAndName.has(namespaceKey);
            let joinedModel = joinsOwnSourceModel
                ? modelsByNamespaceAndName.get(namespaceKey)
                : modelByQualifiedOrSavedName(join.join);
            let note =
                joinsOwnSourceModel && joinedModel
                    ? describeOtherSources(join.join, joinedModel)
                    : undefined;
            if (!joinedModel) {
                if (
                    modelsByNamespaceAndName.has(namespaceKey) ||
                    modelsByQualifiedName.has(join.join)
                ) {
                    joinResolutionErrors.set(
                        join,
                        'the declared latest version is unavailable or the model name is ambiguous',
                    );
                    return join;
                }
                if (inventoryNamespaceKeys.has(namespaceKey)) {
                    joinResolutionErrors.set(
                        join,
                        'the own-source model is disabled or excluded from compilation',
                    );
                    return join;
                }
                const unavailableSources =
                    joinAvailability?.unavailableSources ?? [];
                const unavailableTarget = unavailableSources.find((source) => {
                    const prefix = `${source.sourceName}__`;
                    return (
                        join.join.startsWith(prefix) &&
                        (!source.withoutSavedExplores ||
                            plainExploreNameOwners?.get(
                                join.join.slice(prefix.length),
                            )?.sourceUuid === source.sourceUuid)
                    );
                });
                if (unavailableTarget) {
                    const modelName = join.join.slice(
                        unavailableTarget.sourceName.length + 2,
                    );
                    joinResolutionErrors.set(
                        join,
                        unavailableTarget.withoutSavedExplores
                            ? `source "${unavailableTarget.sourceName}" was removed from the project`
                            : `source "${unavailableTarget.sourceName}" inventory is unavailable`,
                    );
                    recordSkippedJoin(join, modelName, [unavailableTarget]);
                    return join;
                }
                if (!(
                    model.lightdash_model_inventory_complete ??
                    allowCrossSourceJoinFallback
                )) {
                    joinResolutionErrors.set(
                        join,
                        'the full own-source model inventory is unavailable, so cross-source fallback is unsafe',
                    );
                    return join;
                }
                const owner = plainExploreNameOwners?.get(join.join);
                if (owner !== undefined) {
                    const failedOwner = unavailableSources.find(
                        (source) => source.sourceUuid === owner.sourceUuid,
                    );
                    if (failedOwner) {
                        joinResolutionErrors.set(
                            join,
                            failedOwner.withoutSavedExplores
                                ? `source "${failedOwner.sourceName}" was removed from the project`
                                : `this refresh could not read the models of source "${failedOwner.sourceName}"`,
                        );
                        recordSkippedJoin(join, join.join, [failedOwner]);
                        return join;
                    }
                    const ownerModelKey = `${owner.sourceUuid}\u0000${join.join}`;
                    if (!modelsBySourceAndName.has(ownerModelKey)) {
                        if (
                            readableSourceUuids?.has(owner.sourceUuid) ||
                            compiledSourceNames.has(owner.sourceName)
                        ) {
                            joinResolutionErrors.set(
                                join,
                                MISSING_JOIN_MODEL_REASON,
                            );
                            missingJoinModels.set(join, owner);
                            return join;
                        }
                        return {
                            ...join,
                            join: `${owner.sourceName}__${join.join}`,
                            alias: join.alias ?? join.join,
                        };
                    }
                    if (owner.sourceUuid !== model.lightdash_source_uuid) {
                        joinedModel =
                            modelsBySourceAndName.get(ownerModelKey) ??
                            undefined;
                        if (!joinedModel) {
                            joinResolutionErrors.set(
                                join,
                                'the declared latest version is unavailable or the model name is ambiguous',
                            );
                            return join;
                        }
                        note = describeOtherSources(join.join, joinedModel);
                    }
                }
            }
            if (!joinedModel) {
                const unavailableSources =
                    joinAvailability?.unavailableSources ?? [];
                const unavailableSiblings = unavailableSources.filter(
                    (source) =>
                        source.sourceUuid !== model.lightdash_source_uuid &&
                        !source.withoutSavedExplores,
                );
                if (unavailableSiblings.length > 0) {
                    const reason = describeUnreadableSources(
                        join.join,
                        unavailableSiblings,
                    );
                    joinResolutionErrors.set(join, reason);
                    if (reason !== MISSING_JOIN_MODEL_REASON)
                        recordSkippedJoin(join, join.join, unavailableSiblings);
                    return join;
                }
                const prefixedReason = describePrefixedPlainNameCandidates(
                    join.join,
                    model.lightdash_source_uuid,
                );
                if (prefixedReason !== undefined) {
                    joinResolutionErrors.set(join, prefixedReason);
                    return join;
                }
                joinedModel = modelsByPlainName.get(join.join) ?? undefined;
                if (!joinedModel && modelsByPlainName.has(join.join)) {
                    const candidates = [...modelsByQualifiedName.entries()]
                        .filter(
                            ([qualifiedName, candidate]) =>
                                candidate !== null &&
                                candidate.name === join.join &&
                                modelsByNamespaceAndName.get(
                                    getManifestNamespaceKey(
                                        model,
                                        qualifiedName,
                                    ) ?? '',
                                ) === undefined,
                        )
                        .map(([qualifiedName]) => qualifiedName)
                        .sort();
                    joinResolutionErrors.set(
                        join,
                        candidates.length > 0
                            ? `the bare model name is ambiguous. Use one of: ${candidates.join(', ')}`
                            : 'the declared latest version is unavailable or the model name is ambiguous',
                    );
                }
            }
            if (joinedModel) referencedJoinOnlyModels.add(joinedModel);
            const resolvedJoinName = joinedModel
                ? resolvedNamesByUniqueId.get(joinedModel.unique_id)
                : undefined;
            const resolvedJoin =
                !resolvedJoinName || resolvedJoinName === join.join
                    ? join
                    : {
                          ...join,
                          join: resolvedJoinName,
                          alias: join.alias ?? join.join,
                      };
            if (note !== undefined) joinResolutionNotes.set(resolvedJoin, note);
            return resolvedJoin;
        });
    const resolvedModels = models.map((model) => {
        const resolvedName =
            resolvedNamesByUniqueId.get(model.unique_id) ?? model.name;
        return {
            ...model,
            name: resolvedName,
            meta: deferExploreNaming
                ? {
                      ...model.meta,
                      label: model.meta.label ?? friendlyName(model.name),
                  }
                : model.meta,
        };
    });

    if (joinOnlyModels.length > 0) {
        resolvedModels.slice(0, ownModels.length).forEach((model) => {
            const meta = merge({}, model.meta, model.config?.meta);
            resolveJoins(model, meta.joins);
            Object.values(meta.explores ?? {}).forEach((exploreConfig) =>
                resolveJoins(model, exploreConfig.joins),
            );
        });
    }
    const originalModelsByUniqueId = new Map(
        models.map((model) => [model.unique_id, model]),
    );
    const originalNamesByUniqueId = new Map(
        models.map((model) => [model.unique_id, model.name]),
    );
    const tableLineage = translateDbtModelsToTableLineage(resolvedModels);
    const nestedTemplatesByModel = new Map<
        string,
        { model: DbtModelNode; templates: NestedTableTemplate[] }
    >();
    const additionalTimeIntervals = resolveAdditionalTimeIntervals(
        lightdashProjectConfig.defaults?.additional_time_intervals,
        lightdashProjectConfig.custom_granularities,
    );
    const granularityLabels = resolveGranularityLabels(
        lightdashProjectConfig.defaults?.granularity_labels,
    );
    const tables: Table[] = [];
    const preferredVersionTables = new WeakSet<Table>();
    const exploreErrors: ExploreError[] = [];
    const modelsToConvert = resolvedModels.flatMap((model, index) => {
        const isJoinOnly = index >= ownModels.length;
        return !isJoinOnly || referencedJoinOnlyModels.has(models[index])
            ? [{ model, isJoinOnly }]
            : [];
    });
    // eslint-disable-next-line no-restricted-syntax
    for (const [
        modelIndex,
        { model, isJoinOnly },
    ] of modelsToConvert.entries()) {
        // Config block takes priority, then meta block
        const meta = merge({}, model.meta, model.config?.meta);

        // model.config.tags has type string[] | string | undefined - normalise it to string[]
        const configTags =
            typeof model.config?.tags === 'string'
                ? [model.config.tags]
                : model.config?.tags;

        // model.config.tags takes priority over model.tags - if config tags is an empty list, we'll use model tags
        const tags =
            configTags && configTags.length > 0 ? configTags : model.tags;

        // If there are any errors compiling the table return an ExploreError
        try {
            const textError = getDbtModelTextError(model);
            if (textError !== null) throw textError;
            const table = convertTable(
                adapterType,
                model,
                lightdashProjectConfig.spotlight,
                warehouseSqlBuilder.getStartOfWeek(),
                disableTimestampConversion,
                lightdashProjectConfig.custom_granularities,
                allowPartialCompilation,
                additionalTimeIntervals,
                granularityLabels,
            );

            // add lineage
            const tableWithLineage: Table = {
                ...table,
                ...(includeModelIdentity
                    ? {
                          dbtModelUniqueId: model.unique_id,
                          ...(model.lightdash_source_name !== undefined
                              ? { dbtSourceName: model.lightdash_source_name }
                              : {}),
                      }
                    : {}),
                ...(originalNamesByUniqueId.get(model.unique_id) !== model.name
                    ? {
                          originalName: originalNamesByUniqueId.get(
                              model.unique_id,
                          ),
                      }
                    : {}),
                ...tableLineage[model.name],
            };

            if (
                model.version != null &&
                modelsByNamespaceAndName.get(
                    getManifestNamespaceKey(
                        model,
                        originalNamesByUniqueId.get(model.unique_id) ??
                            model.name,
                    ) ?? '',
                )?.unique_id === model.unique_id
            )
                preferredVersionTables.add(tableWithLineage);
            tables.push(tableWithLineage);
            const templates = getNestedTableTemplates(model);
            if (templates.length > 0) {
                nestedTemplatesByModel.set(model.name, {
                    model,
                    templates,
                });
            }
        } catch (e: unknown) {
            if (e instanceof DbtModelTextError) {
                if (!allowPartialCompilation) throw e;
                if (!isJoinOnly)
                    exploreErrors.push({
                        name: model.name,
                        label: friendlyName(
                            originalNamesByUniqueId.get(model.unique_id) ??
                                model.name,
                        ),
                        errors: [
                            {
                                type: InlineErrorType.METADATA_PARSE_ERROR,
                                message: e.message,
                            },
                        ],
                    });
            } else {
                const exploreError: ExploreError = {
                    name: model.name,
                    label: meta.label || friendlyName(model.name),
                    tags,
                    groupLabel: meta.group_label,
                    ...(meta.groups && meta.groups.length > 0
                        ? { groups: meta.groups }
                        : {}),
                    errors: [
                        {
                            type:
                                e instanceof ParseError
                                    ? InlineErrorType.METADATA_PARSE_ERROR
                                    : InlineErrorType.NO_DIMENSIONS_FOUND,
                            message:
                                e instanceof Error
                                    ? e.message
                                    : `Could not convert dbt model: "${model.name}" into an explore`,
                        },
                    ],
                };
                if (!isJoinOnly) exploreErrors.push(exploreError);
            }
        }

        if ((modelIndex + 1) % MODELS_PER_EVENT_LOOP_YIELD === 0) {
            // eslint-disable-next-line no-await-in-loop
            await yieldToEventLoop();
        }
    }
    const tableLookup: Record<string, Table> = {};
    tables.forEach((table) => {
        const existing = tableLookup[table.name];
        if (
            existing === undefined ||
            !preferredVersionTables.has(existing) ||
            preferredVersionTables.has(table)
        )
            tableLookup[table.name] = table;
    });
    // Virtual tables are instantiated per explore, once for the base model
    // and once per join, named after the join alias; their joins go right
    // after the parent's so a child never precedes its parent.
    const attachNestedTables = (
        baseModelName: string,
        joins: NonNullable<DbtModelNode['meta']['joins']>,
        exploreTables: Record<string, Table>,
    ): {
        joins: NonNullable<DbtModelNode['meta']['joins']>;
        tables: Record<string, Table>;
    } => {
        // Copying the table map per explore is quadratic in project size, so
        // explores without repeated columns are passed through untouched.
        if (
            !nestedTemplatesByModel.has(baseModelName) &&
            !joins.some((join) => nestedTemplatesByModel.has(join.join))
        ) {
            return { joins, tables: exploreTables };
        }
        const reservedTableNames = new Set([
            ...Object.keys(exploreTables),
            ...joins.map((join) => join.alias ?? join.join),
        ]);
        const nestedTables: Record<string, Table> = {};
        const instantiate = (
            modelName: string,
            parentAlias: string,
            parentLabel: string | undefined,
        ): NonNullable<DbtModelNode['meta']['joins']> => {
            const entry = nestedTemplatesByModel.get(modelName);
            if (!entry) return [];
            const nested = instantiateNestedTables({
                adapterType,
                warehouseSqlBuilder,
                model: entry.model,
                templates: entry.templates,
                parentAlias,
                parentLabel:
                    parentLabel ??
                    exploreTables[modelName]?.label ??
                    friendlyName(parentAlias),
                reservedTableNames,
                spotlightConfig: lightdashProjectConfig.spotlight,
                startOfWeek: warehouseSqlBuilder.getStartOfWeek(),
                disableTimestampConversion,
                customGranularities:
                    lightdashProjectConfig.custom_granularities,
                allowPartialCompilation,
                additionalTimeIntervals,
                granularityLabels,
            });
            nested.tables.forEach((table) => {
                reservedTableNames.add(table.name);
                nestedTables[table.name] = { ...table, lineageGraph: {} };
            });
            return nested.joins;
        };
        const nestedJoins = [
            ...instantiate(baseModelName, baseModelName, undefined),
            ...joins.flatMap((join) => [
                join,
                ...instantiate(join.join, join.alias ?? join.join, join.label),
            ]),
        ];
        return {
            joins: nestedJoins,
            tables: { ...exploreTables, ...nestedTables },
        };
    };
    const validModels = resolvedModels.slice(0, ownModels.length).filter(
        (model) =>
            tableLookup[model.name] !== undefined &&
            // Seeds are compiled as tables (for join resolution) but should
            // not generate standalone explores — they're join targets only.
            model.resource_type !== 'seed',
    );

    const exploreCompiler = new ExploreCompiler(warehouseSqlBuilder, {
        allowPartialCompilation,
    });
    // eslint-disable-next-line no-restricted-syntax
    for (const [modelIndex, model] of validModels.entries()) {
        // Config block takes priority, then meta block
        const meta = merge({}, model.meta, model.config?.meta);
        const customMeta = Object.fromEntries(
            Object.entries(meta).filter(
                (entry): entry is [string, CustomMetaValue] =>
                    !RESERVED_MODEL_META_KEY_SET.has(entry[0]) &&
                    (typeof entry[1] === 'string' ||
                        typeof entry[1] === 'number' ||
                        typeof entry[1] === 'boolean'),
            ),
        );

        const configTags =
            typeof model.config?.tags === 'string'
                ? [model.config.tags]
                : model.config?.tags;
        const tags =
            configTags && configTags.length > 0 ? configTags : model.tags;

        // Create an array of explores to generate: base explore + any additional explores.
        // `meta.hidden` skips the base explore - the model is still compiled as a
        // table, so it stays available as a join target and as the base table for
        // the explores defined under `meta.explores`.
        const exploresToCreate = [
            ...(meta.hidden
                ? []
                : [
                      {
                          name: model.name,
                          label: meta.label || friendlyName(model.name),
                          tags: tags || [],
                          groupLabel: meta.group_label,
                          ...(meta.groups && meta.groups.length > 0
                              ? { groups: meta.groups }
                              : {}),
                          joins: meta?.joins || [],
                          description: meta.description,
                          caseSensitive: meta.case_sensitive,
                          combineJoinedFields: meta.combine_joined_fields,
                          tables: tableLookup,
                      },
                  ]),
            ...(meta.explores
                ? Object.entries(meta.explores).map(
                      ([exploreName, exploreConfig]) => {
                          const baseTable = tableLookup[model.name];
                          const baseTableLabel =
                              meta.label || friendlyName(model.name);
                          const exploreRequiredFilters =
                              dropMapValuedModelFilters(
                                  `explore "${exploreName}"`,
                                  exploreConfig.required_filters,
                                  allowPartialCompilation,
                              );
                          const exploreDefaultFilters =
                              dropMapValuedModelFilters(
                                  `explore "${exploreName}"`,
                                  exploreConfig.default_filters,
                                  allowPartialCompilation,
                              );
                          const exploreFilterWarnings = [
                              ...exploreRequiredFilters.warnings,
                              ...exploreDefaultFilters.warnings,
                          ];

                          // Convert explore-scoped additional dimensions
                          const exploreScopedDimensions: Record<
                              string,
                              Dimension
                          > = {};
                          if (exploreConfig.additional_dimensions) {
                              const existingDimensionCount = Object.keys(
                                  baseTable.dimensions,
                              ).length;

                              Object.entries(
                                  exploreConfig.additional_dimensions,
                              ).forEach(([dimName, dimConfig], dimIndex) => {
                                  const convertedDims =
                                      convertExploreScopedDimension(
                                          existingDimensionCount + dimIndex,
                                          model.name,
                                          baseTableLabel,
                                          dimName,
                                          dimConfig,
                                          adapterType,
                                          warehouseSqlBuilder.getStartOfWeek(),
                                      );
                                  Object.assign(
                                      exploreScopedDimensions,
                                      convertedDims,
                                  );
                              });
                          }

                          const exploreTags =
                              typeof exploreConfig.tags === 'string'
                                  ? [exploreConfig.tags]
                                  : exploreConfig.tags;

                          return {
                              name: exploreName,
                              label:
                                  exploreConfig.label ||
                                  friendlyName(exploreName),
                              tags: exploreTags ?? tags ?? [],
                              groupLabel:
                                  exploreConfig.group_label || meta.group_label,
                              ...((exploreConfig.groups &&
                                  exploreConfig.groups.length > 0) ||
                              (meta.groups && meta.groups.length > 0)
                                  ? {
                                        groups:
                                            exploreConfig.groups || meta.groups,
                                    }
                                  : {}),
                              // Inherit joins from base model if not specified in explore config
                              joins: exploreConfig.joins || meta?.joins || [],
                              description: exploreConfig.description,
                              caseSensitive: exploreConfig.case_sensitive,
                              combineJoinedFields:
                                  exploreConfig.combine_joined_fields ??
                                  meta.combine_joined_fields,
                              tables: {
                                  ...tableLookup,
                                  // Override the base table with required filters and explore-scoped dimensions
                                  [model.name]: {
                                      ...baseTable,
                                      sqlWhere:
                                          exploreConfig.sql_filter ||
                                          exploreConfig.sql_where ||
                                          baseTable.sqlWhere,
                                      requiredFilters:
                                          parseModelRequiredFilters({
                                              requiredFilters:
                                                  exploreRequiredFilters.filters,
                                              defaultFilters:
                                                  exploreDefaultFilters.filters,
                                          }),
                                      ...(exploreFilterWarnings.length > 0
                                          ? {
                                                warnings: [
                                                    ...(baseTable.warnings ??
                                                        []),
                                                    ...exploreFilterWarnings,
                                                ],
                                            }
                                          : {}),
                                      // Merge explore-scoped dimensions with existing dimensions
                                      dimensions: {
                                          ...baseTable.dimensions,
                                          ...exploreScopedDimensions,
                                      },
                                  },
                              },
                          };
                      },
                  )
                : []),
        ];

        // Multiple explores can be created from a single model. The base explore + additional explores
        // Properties created from `model` are the same across all explores. e.g. all explores will have the same base table & warehouse
        // Properties created from `exploreToCreate` are specific to each explore. e.g. each explore can have a different name, label & joins
        const compiledExplores = exploresToCreate.map((exploreToCreate) => {
            try {
                const resolvedJoins =
                    resolveJoins(model, exploreToCreate.joins) ?? [];
                const resolutionWarnings: InlineError[] = resolvedJoins.flatMap(
                    (join): InlineError[] => {
                        const note = joinResolutionNotes.get(join);
                        if (note !== undefined)
                            return [
                                {
                                    type: InlineErrorType.EXPLORE_NAME_COLLISION,
                                    message: note,
                                },
                            ];
                        const reason = joinResolutionErrors.get(join);
                        if (reason === undefined) return [];
                        const missingModel = missingJoinModels.get(join);
                        const message = missingModel
                            ? `Join "${join.alias || join.join}" to model "${join.join}" was skipped because it is not available from source "${missingModel.sourceName}". Check that the model exists, is included by the project's tags/selector, and compiles successfully, then refresh the project.`
                            : `Join "${join.alias || join.join}" to table "${join.join}" was skipped because ${reason}.`;
                        if (!allowPartialCompilation)
                            throw new CompileError(message, {});
                        const skippedJoin =
                            skippedJoinsBySourceFailure.get(join);
                        return [
                            {
                                type: InlineErrorType.MISSING_TABLE,
                                message,
                                ...(skippedJoin !== undefined
                                    ? { skippedJoin }
                                    : {}),
                            },
                        ];
                    },
                );
                const { joins: exploreJoins, tables: exploreTables } =
                    attachNestedTables(
                        model.name,
                        resolvedJoins.filter(
                            (join) => !joinResolutionErrors.has(join),
                        ),
                        exploreToCreate.tables,
                    );
                const compiled = exploreCompiler.compileExplore({
                    name: exploreToCreate.name,
                    label: exploreToCreate.label,
                    tags: exploreToCreate.tags,
                    baseTable: model.name,
                    groupLabel: exploreToCreate.groupLabel,
                    ...(exploreToCreate.groups &&
                    exploreToCreate.groups.length > 0
                        ? { groups: exploreToCreate.groups }
                        : {}),
                    caseSensitive: exploreToCreate.caseSensitive,
                    combineJoinedFields: exploreToCreate.combineJoinedFields,
                    joinedTables: exploreJoins.map((join) => ({
                        table: join.join,
                        sqlOn: join.sql_on,
                        type: join.type,
                        alias: join.alias,
                        label: join.label,
                        fields: join.fields,
                        hidden: join.hidden,
                        always: join.always,
                        relationship: join.relationship,
                        description: join.description,
                    })),
                    tables: exploreTables,
                    targetDatabase: adapterType,
                    warehouse: model.config?.snowflake_warehouse,
                    databricksCompute: model.config?.databricks_compute,
                    ymlPath: model.patch_path
                        ? patchPathParts(model.patch_path).path
                        : undefined,
                    sqlPath: model.path,
                    spotlightConfig: lightdashProjectConfig.spotlight,
                    ...(meta.ai_hint
                        ? { aiHint: convertToAiHints(meta.ai_hint) }
                        : {}),
                    ...(Object.keys(customMeta).length > 0
                        ? { customMeta }
                        : {}),
                    meta: {
                        ...meta,
                        // Override description for additional explores
                        ...(exploreToCreate.description !== undefined
                            ? { description: exploreToCreate.description }
                            : {}),
                    },
                    projectParameters: lightdashProjectConfig.parameters,
                    projectDefaults: lightdashProjectConfig.defaults,
                });
                return {
                    ...compiled,
                    ...(resolutionWarnings.length > 0
                        ? {
                              warnings: [
                                  ...(compiled.warnings ?? []),
                                  ...resolutionWarnings,
                              ],
                          }
                        : {}),
                    ...(Object.keys(granularityLabels).length > 0
                        ? { granularityLabels }
                        : {}),
                };
            } catch (e: unknown) {
                return {
                    name: exploreToCreate.name,
                    label: exploreToCreate.label,
                    tags: exploreToCreate.tags,
                    groupLabel: exploreToCreate.groupLabel,
                    ...(exploreToCreate.groups &&
                    exploreToCreate.groups.length > 0
                        ? { groups: exploreToCreate.groups }
                        : {}),
                    errors: [
                        {
                            // TODO improve parsing of error type
                            type:
                                e instanceof ParseError ||
                                e instanceof CompileError
                                    ? InlineErrorType.METADATA_PARSE_ERROR
                                    : InlineErrorType.NO_DIMENSIONS_FOUND,
                            message:
                                e instanceof Error
                                    ? e.message
                                    : `Could not convert ${
                                          exploreToCreate.name === model.name
                                              ? 'dbt model'
                                              : 'additional explore'
                                      }: "${exploreToCreate.name}" ${
                                          exploreToCreate.name !== model.name
                                              ? `from model "${model.name}"`
                                              : 'is not a valid model'
                                      }`,
                        },
                    ],
                } as ExploreError;
            }
        });

        // Split compiled explores into successes and errors,
        // then run post-processors over successful explores only
        const [compileErrors, successfulExplores] = partition(
            compiledExplores,
            isExploreError,
        );

        const postProcessorContext = {
            model,
            meta,
            startOfWeek: warehouseSqlBuilder.getStartOfWeek() ?? null,
        };
        const postProcessedExplores = (postProcessors ?? []).reduce<
            (Explore | ExploreError)[]
        >((currentExplores, processor) => {
            const [errors, successes] = partition(
                currentExplores,
                isExploreError,
            );
            return [...errors, ...processor(successes, postProcessorContext)];
        }, successfulExplores);

        const originalModel = originalModelsByUniqueId.get(model.unique_id)!;
        for (const explore of [...compileErrors, ...postProcessedExplores]) {
            yield {
                ...explore,
                ...(includeModelIdentity
                    ? {
                          dbtModelIdentity: {
                              sourceUuid: model.lightdash_source_uuid ?? null,
                              sourceName: model.lightdash_source_name ?? null,
                              packageName: model.package_name,
                              uniqueId: model.unique_id,
                              ...(model.version != null
                                  ? {
                                        version: model.version,
                                        latestVersion: model.latest_version,
                                    }
                                  : {}),
                              modelName:
                                  explore.name === model.name
                                      ? originalModel.name
                                      : explore.name,
                          },
                      }
                    : {}),
            };
        }

        if ((modelIndex + 1) % MODELS_PER_EVENT_LOOP_YIELD === 0) {
            // eslint-disable-next-line no-await-in-loop
            await yieldToEventLoop();
        }
    }

    const originalModelsByResolvedName = new Map(
        models.map((model) => [
            resolvedNamesByUniqueId.get(model.unique_id) ?? model.name,
            model,
        ]),
    );
    for (const explore of exploreErrors) {
        const model = originalModelsByResolvedName.get(explore.name);
        yield includeModelIdentity && model
            ? {
                  ...explore,
                  dbtModelIdentity: {
                      sourceUuid: model.lightdash_source_uuid ?? null,
                      sourceName: model.lightdash_source_name ?? null,
                      packageName: model.package_name,
                      uniqueId: model.unique_id,
                      ...(model.version != null
                          ? {
                                version: model.version,
                                latestVersion: model.latest_version,
                            }
                          : {}),
                      modelName: model.name,
                  },
              }
            : explore;
    }
}

export const convertExplores = async (
    models: DbtModelNode[],
    loadSources: boolean,
    adapterType: SupportedDbtAdapter,
    warehouseSqlBuilder: WarehouseSqlBuilder,
    lightdashProjectConfig: LightdashProjectConfig,
    options?: ConvertExploresOptions,
): Promise<(Explore | ExploreError)[]> => {
    const explores: (Explore | ExploreError)[] = [];
    for await (const explore of iterateExplores(
        models,
        loadSources,
        adapterType,
        warehouseSqlBuilder,
        lightdashProjectConfig,
        options,
    )) {
        explores.push(explore);
    }
    return explores;
};

export type AttachTypesDiagnostics = {
    durationMs: number;
    modelCount: number;
    columnCount: number;
    catalogTableCount: number;
    schemaPairs: { databaseSchema: string; models: number }[];
    exactLookups: number;
    caseInsensitiveLookups: number;
    missingLookups: number;
};

type CatalogTableLocation = { database: string; schema: string; table: string };

const RESERVED_CATALOG_KEYS = new Set<string>([
    WAREHOUSE_TIMESTAMP_DOMAINS_KEY,
    WAREHOUSE_NESTED_COLUMNS_KEY,
    WAREHOUSE_NESTED_COLUMNS_UNAVAILABLE_KEY,
    WAREHOUSE_MISSING_ENTRIES_KEY,
    WAREHOUSE_NATIVE_TYPES_KEY,
]);

const catalogTableKey = (database: string, schema: string, table: string) =>
    `${database}\u0000${schema}\u0000${table}`;

const foldedCatalogTableKey = (
    database: string,
    schema: string,
    table: string,
) =>
    catalogTableKey(
        database.toLowerCase(),
        schema.toLowerCase(),
        table.toLowerCase(),
    );

/** Indexes a warehouse catalog once for table lookups by database, schema and table. */
export const indexWarehouseCatalog = (
    warehouseCatalog: WarehouseCatalog,
    caseSensitiveMatching: boolean,
) => {
    // Indexed once instead of rescanning Object.keys() at three catalog levels for every
    // column of every model, which made the cost models x columns x tables-in-schema.
    const exactIndex = new Map<string, WarehouseTableSchema>();
    const foldedIndex = new Map<string, WarehouseTableSchema>();
    const exactLocation = new Map<string, CatalogTableLocation>();
    const foldedLocation = new Map<string, CatalogTableLocation>();

    let tableCount = 0;
    Object.keys(warehouseCatalog).forEach((database) => {
        // Reserved sidecars sit beside the database keys and are not databases.
        if (RESERVED_CATALOG_KEYS.has(database)) return;
        const schemas = warehouseCatalog[database];
        if (schemas === undefined || schemas === null) return;
        Object.keys(schemas).forEach((schema) => {
            const tables = schemas[schema];
            if (tables === undefined || tables === null) return;
            Object.keys(tables).forEach((table) => {
                const columns = tables[table];
                if (columns === undefined || columns === null) return;
                tableCount += 1;
                const location = { database, schema, table };
                const exact = catalogTableKey(database, schema, table);
                // Object.keys() yields insertion order and the replaced code took the FIRST
                // match, so only absent keys are set — that preserves which duplicate wins.
                if (!exactIndex.has(exact)) {
                    exactIndex.set(exact, columns);
                    exactLocation.set(exact, location);
                }
                const folded = foldedCatalogTableKey(database, schema, table);
                if (!foldedIndex.has(folded)) {
                    foldedIndex.set(folded, columns);
                    foldedLocation.set(folded, location);
                }
            });
        });
    });

    const lookup = (
        database: string,
        schema: string,
        table: string,
    ):
        | {
              columns: WarehouseTableSchema;
              location: CatalogTableLocation;
              caseInsensitive: boolean;
          }
        | undefined => {
        const exact = catalogTableKey(database, schema, table);
        const exactHit = exactIndex.get(exact);
        if (exactHit !== undefined) {
            return {
                columns: exactHit,
                location: exactLocation.get(exact)!,
                caseInsensitive: false,
            };
        }
        if (caseSensitiveMatching) return undefined;
        const folded = foldedCatalogTableKey(database, schema, table);
        const foldedHit = foldedIndex.get(folded);
        if (foldedHit !== undefined) {
            return {
                columns: foldedHit,
                location: foldedLocation.get(folded)!,
                caseInsensitive: true,
            };
        }
        return undefined;
    };

    return { lookup, tableCount };
};

const tableKeyFor = (caseSensitiveMatching: boolean) =>
    caseSensitiveMatching ? catalogTableKey : foldedCatalogTableKey;

/** The catalog's own name for a column of a table; undefined when the table does not have it. */
export const findCatalogColumn = (
    columns: WarehouseTableSchema,
    columnName: string,
    caseSensitiveMatching: boolean,
): string | undefined =>
    Object.keys(columns).find((column) =>
        caseSensitiveMatching
            ? column === columnName
            : column.toLowerCase() === columnName.toLowerCase(),
    );

const createMissingEntryIndex = (
    entries: WarehouseCatalogMissingEntry[],
    caseSensitiveMatching: boolean,
) => {
    const toKey = tableKeyFor(caseSensitiveMatching);
    const toColumn = (column: string) =>
        caseSensitiveMatching ? column : column.toLowerCase();
    const index = new Map<string, Set<string> | null>();
    entries.forEach(({ database, schema, table, columns }) => {
        index.set(
            toKey(database, schema, table),
            columns === null ? null : new Set(columns.map(toColumn)),
        );
    });
    return {
        isTableMissing: (database: string, schema: string, table: string) =>
            index.get(toKey(database, schema, table)) === null,
        isColumnMissing: (
            database: string,
            schema: string,
            table: string,
            column: string,
        ) =>
            index.get(toKey(database, schema, table))?.has(toColumn(column)) ===
            true,
    };
};

/**
 * Lists the tables and columns the models request but the catalog lacks,
 * split into entries the catalog's last full fetch already recorded as
 * missing and entries it has not seen.
 */
export const getMissingCatalogEntries = (
    warehouseCatalog: WarehouseCatalog,
    models: DbtModelNode[],
    caseSensitiveMatching: boolean,
): {
    knownMissing: WarehouseCatalogMissingEntry[];
    unknownMissing: WarehouseCatalogMissingEntry[];
} => {
    const { lookup } = indexWarehouseCatalog(
        warehouseCatalog,
        caseSensitiveMatching,
    );
    const recorded = createMissingEntryIndex(
        getCatalogMissingEntries(warehouseCatalog),
        caseSensitiveMatching,
    );
    const toKey = tableKeyFor(caseSensitiveMatching);
    const absentByTable = new Map<string, WarehouseCatalogMissingEntry>();
    models.forEach(({ database, schema, name, alias, columns }) => {
        const table = alias || name;
        const key = toKey(database, schema, table);
        const hit = lookup(database, schema, table);
        if (hit === undefined) {
            absentByTable.set(key, { database, schema, table, columns: null });
            return;
        }
        const missingColumns = Object.keys(columns).filter(
            (column) =>
                findCatalogColumn(
                    hit.columns,
                    column,
                    caseSensitiveMatching,
                ) === undefined,
        );
        if (missingColumns.length === 0) return;
        const previous = absentByTable.get(key)?.columns ?? [];
        absentByTable.set(key, {
            database,
            schema,
            table,
            columns: [...new Set([...previous, ...missingColumns])],
        });
    });

    const knownMissing: WarehouseCatalogMissingEntry[] = [];
    const unknownMissing: WarehouseCatalogMissingEntry[] = [];
    absentByTable.forEach((entry) => {
        const { database, schema, table, columns } = entry;
        const known =
            columns === null
                ? recorded.isTableMissing(database, schema, table)
                : columns.every((column) =>
                      recorded.isColumnMissing(database, schema, table, column),
                  );
        (known ? knownMissing : unknownMissing).push(entry);
    });
    return { knownMissing, unknownMissing };
};

/**
 * Compares the known missing entries with a catalog fetched for only their
 * tables. True when any entry appeared, or when more became missing.
 */
export const haveMissingCatalogEntriesChanged = (
    probedCatalog: WarehouseCatalog,
    models: DbtModelNode[],
    knownMissing: WarehouseCatalogMissingEntry[],
    caseSensitiveMatching: boolean,
): boolean => {
    const toKey = tableKeyFor(caseSensitiveMatching);
    const knownTables = new Set(
        knownMissing.map(({ database, schema, table }) =>
            toKey(database, schema, table),
        ),
    );
    const probedModels = models.filter(({ database, schema, name, alias }) =>
        knownTables.has(toKey(database, schema, alias || name)),
    );
    const { unknownMissing: stillMissing } = getMissingCatalogEntries(
        probedCatalog,
        probedModels,
        caseSensitiveMatching,
    );
    const toEntryKeys = (entries: WarehouseCatalogMissingEntry[]) =>
        entries
            .flatMap(({ database, schema, table, columns }) => {
                const tableKey = toKey(database, schema, table);
                return columns === null
                    ? [tableKey]
                    : columns.map(
                          (column) =>
                              `${tableKey}\u0000${caseSensitiveMatching ? column : column.toLowerCase()}`,
                      );
            })
            .sort()
            .join('\n');
    return toEntryKeys(knownMissing) !== toEntryKeys(stillMissing);
};

export const attachTypesToModels = (
    models: DbtModelNode[],
    warehouseCatalog: WarehouseCatalog,
    throwOnMissingCatalogEntry: boolean = true,
    caseSensitiveMatching: boolean = true,
    onDiagnostics?: (diagnostics: AttachTypesDiagnostics) => void,
    knownMissingEntries: WarehouseCatalogMissingEntry[] = [],
): DbtModelNode[] => {
    const startedAt = Date.now();
    let exactLookups = 0;
    let caseInsensitiveLookups = 0;
    let missingLookups = 0;
    let columnCount = 0;

    const { lookup, tableCount: catalogTableCount } = indexWarehouseCatalog(
        warehouseCatalog,
        caseSensitiveMatching,
    );
    const knownMissing = createMissingEntryIndex(
        knownMissingEntries,
        caseSensitiveMatching,
    );

    // Check that all models appear in the warehouse
    models.forEach(({ database, schema, name, alias }) => {
        const tableName = alias || name;
        if (
            lookup(database, schema, tableName) === undefined &&
            !knownMissing.isTableMissing(database, schema, tableName) &&
            throwOnMissingCatalogEntry
        ) {
            throw new MissingCatalogEntryError(
                `Model "${name}" was expected in your target warehouse at "${database}.${schema}.${tableName}". Does the table exist in your target data warehouse?`,
                {},
            );
        }
    });

    const getColumnType = (
        { database, schema, name, alias }: DbtModelNode,
        columnName: string,
    ):
        | {
              type: DimensionType;
              timestampDomain: TimestampDomain | undefined;
              nestedShape: WarehouseNestedColumnShape | undefined;
              repeatedAncestors: string[];
          }
        | undefined => {
        const tableName = alias || name;
        const hit = lookup(database, schema, tableName);
        if (hit !== undefined) {
            const columnMatch = findCatalogColumn(
                hit.columns,
                columnName,
                caseSensitiveMatching,
            );
            if (columnMatch !== undefined) {
                // A lookup is only exact when BOTH the table and the column matched exactly.
                if (hit.caseInsensitive || columnMatch !== columnName) {
                    caseInsensitiveLookups += 1;
                } else {
                    exactLookups += 1;
                }
                const getShape = (columnPath: string) =>
                    getCatalogNestedColumnShape(
                        warehouseCatalog,
                        hit.location.database,
                        hit.location.schema,
                        hit.location.table,
                        columnPath,
                    );
                const segments = columnMatch.split('.');
                const repeatedAncestors = segments
                    .slice(0, -1)
                    .map((_, index) => segments.slice(0, index + 1).join('.'))
                    .filter((prefix) => getShape(prefix)?.repeated === true);
                return {
                    type: hit.columns[columnMatch],
                    timestampDomain: getCatalogTimestampDomain(
                        warehouseCatalog,
                        hit.location.database,
                        hit.location.schema,
                        hit.location.table,
                        columnMatch,
                    ),
                    nestedShape: getShape(columnMatch),
                    repeatedAncestors,
                };
            }
        }
        missingLookups += 1;
        if (
            throwOnMissingCatalogEntry &&
            !(hit === undefined
                ? knownMissing.isTableMissing(database, schema, tableName)
                : knownMissing.isColumnMissing(
                      database,
                      schema,
                      tableName,
                      columnName,
                  ))
        ) {
            throw new MissingCatalogEntryError(
                `Column "${columnName}" from model "${tableName}" does not exist.\n "${tableName}.${columnName}" was not found in your target warehouse at ${database}.${schema}.${tableName}. Try rerunning dbt to update your warehouse.`,
                {},
            );
        }
        return undefined;
    };

    const getNestedColumnsUnavailableReason = (
        model: DbtModelNode,
    ): string | undefined => {
        if (!Object.keys(model.columns).some((name) => name.includes('.'))) {
            return undefined;
        }
        const hit = lookup(
            model.database,
            model.schema,
            model.alias || model.name,
        );
        return hit
            ? getCatalogNestedColumnsUnavailableReason(
                  warehouseCatalog,
                  hit.location.database,
                  hit.location.schema,
                  hit.location.table,
              )
            : undefined;
    };

    // Update the dbt models with type info
    const typedModels = models.map((model) => ({
        ...model,
        ...(getNestedColumnsUnavailableReason(model)
            ? {
                  nested_columns_unavailable:
                      getNestedColumnsUnavailableReason(model),
              }
            : {}),
        columns: Object.fromEntries(
            Object.entries(model.columns).map(([column_name, column]) => {
                columnCount += 1;
                const columnType = getColumnType(model, column_name);
                return [
                    column_name,
                    {
                        ...column,
                        data_type: columnType?.type,
                        // Sibling of data_type: that field is overwritten
                        // wholesale, so the domain must ride separately.
                        ...(columnType?.timestampDomain
                            ? { timestamp_domain: columnType.timestampDomain }
                            : {}),
                        ...(columnType?.nestedShape
                            ? { nested_shape: columnType.nestedShape }
                            : {}),
                        ...(columnType &&
                        columnType.repeatedAncestors.length > 0
                            ? {
                                  repeated_ancestors:
                                      columnType.repeatedAncestors,
                              }
                            : {}),
                    },
                ];
            }),
        ),
    }));

    if (onDiagnostics) {
        const modelsByPair = new Map<string, number>();
        models.forEach(({ database, schema }) => {
            const pair = `${database}.${schema}`;
            modelsByPair.set(pair, (modelsByPair.get(pair) ?? 0) + 1);
        });
        onDiagnostics({
            durationMs: Date.now() - startedAt,
            modelCount: models.length,
            columnCount,
            catalogTableCount,
            schemaPairs: [...modelsByPair.entries()]
                .map(([databaseSchema, count]) => ({
                    databaseSchema,
                    models: count,
                }))
                .sort((a, b) => b.models - a.models),
            exactLookups,
            caseInsensitiveLookups,
            missingLookups,
        });
    }

    return typedModels;
};

export const getSchemaStructureFromDbtModels = (
    dbtModels: DbtModelNode[],
): { database: string; schema: string; table: string }[] =>
    dbtModels.map(({ database, schema, name, alias }) => ({
        database,
        schema,
        table: alias || name,
    }));
