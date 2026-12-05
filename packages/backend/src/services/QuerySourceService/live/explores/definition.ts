import {
    CompileError,
    ExploreCompiler,
    ExploreType,
    FieldType,
    FilterOperator,
    flattenFilterGroup,
    getApiSourceQueryIssues,
    getItemId,
    getItemMap,
    ParameterError,
    type ApiConnectorType,
    type ApiSourceExplore,
    type ApiSourceFieldRule,
    type ApiSourceMetricAggregation,
    type ApiSourceQueryContext,
    type ApiSourceQueryIssue,
    type Dimension,
    type DimensionType,
    type Explore,
    type FieldId,
    type FilterGroup,
    type FilterRule,
    type LiveSourceErrorData,
    type Metric,
    type MetricQuery,
    type MetricType,
    type SortField,
    type TimeFrames,
    type WarehouseSqlBuilder,
} from '@lightdash/common';
import { type LiveCapabilities } from '../types';

type ApiSourceFieldDefinition = {
    /** Stable within the explore: saved charts reference it forever, so never rename it. */
    name: string;
    apiName: string;
    /** The key of the catalog column the field reads, for integrations with a catalog. */
    column?: string;
    label: string;
    description?: string;
    filterOperators: FilterOperator[];
    /** Defaults to the API name; only SQL APIs need anything else. */
    sql?: string;
    /** Guidance only the AI agent reads; an admin's hint replaces it. */
    aiHint?: string;
    /** Display labels by stored value, for fields that show an option's label. */
    valueLabels?: Record<string, string>;
    groups?: string[];
    /**
     * Whether a source starts with the field in use; absent means it does.
     * An admin's choice wins over it, and turning it off later never takes
     * the field from a source that already has it.
     */
    onByDefault?: boolean;
    /** Built but not shown, like a ratio's part that stored YAML keeps hidden. */
    hidden?: boolean;
    /** Stored YAML reads this catalog column, which the catalog no longer has. */
    missingUpstream?: string;
    /**
     * Stored YAML computes the field from other fields: `sql` references
     * them as `${field name}`. The local step computes it, unless the vendor
     * runs Lightdash SQL, whose query then computes it.
     */
    local?: { sql: string };
    /**
     * Stored YAML wrote the field in the vendor's own language, such as
     * `hogql`: the vendor computes it from `sql` (or reads it as `apiName`),
     * and a query that needs the local step to compute it refuses.
     */
    dialect?: string;
};

export type LiveDimensionDefinition = ApiSourceFieldDefinition & {
    type: DimensionType;
    /** A coarser grain of a date dimension that the API groups by itself. */
    timeInterval?: { base: string; grain: TimeFrames };
};

export type LiveMetricDefinition = ApiSourceFieldDefinition & {
    type: MetricType;
    format?: string;
    /**
     * Whether the metric's values can be summed, checked against the API's
     * docs. Saved charts will rely on it, so never loosen a tag without
     * evidence. Absent (scanned metrics) means `non_additive`.
     */
    aggregation?: ApiSourceMetricAggregation;
};

/** One explore of an integration's semantic layer, written by hand or added by `extend`. */
export type LiveExploreDefinition = {
    /**
     * The model name, and the explore's one identity: the explore is
     * `<source prefix>_<name>`, and charts, edits and a Refresh all go by
     * it. For an explore only the vendor has, derive it from the vendor's
     * stable id with `toLiveModelName`, never from a label people can
     * rename.
     */
    name: string;
    /** The catalog table the explore reads, for integrations with a catalog. */
    table?: string;
    /**
     * The vendor's stable id of what the explore reads, e.g. Salesforce
     * `Invoice__c`, when a request needs it. The built explore carries it
     * for `compile` and for the source's access rules.
     */
    apiName?: string;
    /**
     * Whether a source starts with the explore on; absent means it does.
     * An admin's choice wins over it, and turning it off later never takes
     * the explore from a source that already has it.
     */
    onByDefault?: boolean;
    label: string;
    /** What the explore holds, written for people browsing it. */
    description: string;
    /** How the AI agent should query it: defaults, caps and rules people don't need. */
    aiHint?: string;
    dimensions: LiveDimensionDefinition[];
    metrics: LiveMetricDefinition[];
    maxDimensions: number | null;
    maxMetrics: number | null;
    dateRange: { dimension: string; defaultDays: number } | null;
    incompatible: {
        fields: string[];
        with: string[];
        reason: string;
        /** Only selected fields clash; filtering on them is fine. */
        selectedOnly?: true;
    }[];
};

/**
 * A vendor whose query language runs SQL (`native` custom fields) computes
 * stored YAML's composed fields itself where their LQL translates into its
 * dialect with the same meaning: `vendorSql` holds each field SQL's
 * translation, `${name}` references kept, or null when it has none. A
 * field without one stays with the local step. Filters on pushed fields
 * take the operators of their type.
 */
const toVendorComposedFields = (
    definition: LiveExploreDefinition,
    { pushdown, filters }: LiveCapabilities,
    vendorSql: Record<string, string | null>,
): LiveExploreDefinition => {
    const isNative =
        pushdown.customDimensions === 'native' ||
        pushdown.customMetrics === 'native';
    const hasTranslated = [
        ...definition.dimensions,
        ...definition.metrics,
    ].some(({ local }) => local && typeof vendorSql[local.sql] === 'string');
    if (!isNative || !hasTranslated) return definition;
    const toVendorField = <F extends ApiSourceFieldDefinition>(
        field: F,
        operators: FilterOperator[] | undefined,
    ): F => {
        const sql = field.local ? vendorSql[field.local.sql] : undefined;
        if (typeof sql !== 'string') return field;
        return {
            ...field,
            local: undefined,
            sql,
            filterOperators:
                field.filterOperators.length > 0
                    ? field.filterOperators
                    : (operators ?? []),
        };
    };
    return {
        ...definition,
        dimensions:
            pushdown.customDimensions === 'native'
                ? definition.dimensions.map((dimension) =>
                      toVendorField(
                          dimension,
                          filters.operators[dimension.type],
                      ),
                  )
                : definition.dimensions,
        metrics:
            pushdown.customMetrics === 'native'
                ? definition.metrics.map((metric) =>
                      toVendorField(metric, filters.operators.metric),
                  )
                : definition.metrics,
    };
};

/**
 * Fields in the vendor's own language filter with the operators the
 * vendor takes for their type, as any field it computes does.
 */
const withNativeFieldOperators = (
    definition: LiveExploreDefinition,
    { filters }: LiveCapabilities,
): LiveExploreDefinition => {
    const withOperators = <F extends ApiSourceFieldDefinition>(
        field: F,
        operators: FilterOperator[] | undefined,
    ): F =>
        field.dialect && field.filterOperators.length === 0
            ? { ...field, filterOperators: operators ?? [] }
            : field;
    if (
        ![...definition.dimensions, ...definition.metrics].some(
            ({ dialect }) => dialect,
        )
    ) {
        return definition;
    }
    return {
        ...definition,
        dimensions: definition.dimensions.map((dimension) =>
            withOperators(dimension, filters.operators[dimension.type]),
        ),
        metrics: definition.metrics.map((metric) =>
            withOperators(metric, filters.operators.metric),
        ),
    };
};

const buildExplore = ({
    definition,
    exploreName,
    label,
    groupLabel,
    connectionUuid,
    integration,
    baseVersion,
    definitionHash,
    capabilities,
    warehouseSqlBuilder,
    aiHint,
    tags = [],
    caseSensitive,
}: {
    definition: LiveExploreDefinition;
    exploreName: string;
    label: string;
    /** The source's name, when its integration has several explores. */
    groupLabel?: string;
    connectionUuid: string;
    integration: ApiConnectorType;
    baseVersion: number;
    definitionHash?: string;
    capabilities: LiveCapabilities;
    warehouseSqlBuilder: WarehouseSqlBuilder;
    aiHint?: string[];
    /** The source's tags, which AI agents limited to tags match on. */
    tags?: string[];
    /** False when the vendor's string filters ignore case. */
    caseSensitive?: false;
}): Explore => {
    const quote = warehouseSqlBuilder.getFieldQuoteChar();
    const base = {
        table: exploreName,
        tableLabel: label,
        hidden: false,
    };
    const toSql = (field: ApiSourceFieldDefinition) =>
        field.sql ?? `\${TABLE}.${quote}${field.apiName}${quote}`;
    const toCuratedProperties = (field: ApiSourceFieldDefinition) => ({
        ...(field.aiHint ? { aiHint: field.aiHint } : {}),
        ...(field.groups ? { groups: field.groups } : {}),
        ...(field.hidden ? { hidden: true } : {}),
    });
    const intervalBases = new Set(
        definition.dimensions.flatMap(({ timeInterval }) =>
            timeInterval ? [timeInterval.base] : [],
        ),
    );
    const toTimeIntervalProperties = (
        dimension: LiveDimensionDefinition,
    ): Partial<Dimension> => {
        // A base that is also its own finest grain stays selectable
        if (!dimension.timeInterval) {
            return intervalBases.has(dimension.name)
                ? { isIntervalBase: true }
                : {};
        }
        const baseDimension = definition.dimensions.find(
            ({ name }) => name === dimension.timeInterval?.base,
        );
        return {
            timeInterval: dimension.timeInterval.grain,
            timeIntervalBaseDimensionName: dimension.timeInterval.base,
            timeIntervalBaseDimensionType: baseDimension?.type,
            groups: [baseDimension?.label ?? dimension.timeInterval.base],
        };
    };
    const dimensions = definition.dimensions.map((dimension): Dimension => ({
        ...base,
        fieldType: FieldType.DIMENSION,
        name: dimension.name,
        label: dimension.label,
        description: dimension.description,
        type: dimension.type,
        sql: toSql(dimension),
        ...toCuratedProperties(dimension),
        ...toTimeIntervalProperties(dimension),
    }));
    const metrics = definition.metrics.map((metric): Metric => ({
        ...base,
        fieldType: FieldType.METRIC,
        name: metric.name,
        label: metric.label,
        description: metric.description,
        type: metric.type,
        sql: toSql(metric),
        ...(metric.format ? { format: metric.format } : {}),
        ...toCuratedProperties(metric),
    }));
    const toFieldId = (name: string) => getItemId({ table: exploreName, name });
    const toFieldRule = (
        field: ApiSourceFieldDefinition,
    ): ApiSourceFieldRule => ({
        apiName: field.apiName,
        filterOperators: field.filterOperators,
        ...(field.valueLabels ? { valueLabels: field.valueLabels } : {}),
        ...(field.missingUpstream !== undefined
            ? { missingUpstream: field.missingUpstream }
            : {}),
        ...(field.local ? { local: field.local } : {}),
        ...(field.dialect ? { dialect: field.dialect } : {}),
    });

    const explore = new ExploreCompiler(warehouseSqlBuilder).compileExplore({
        name: exploreName,
        label,
        ...(groupLabel ? { groupLabel } : {}),
        tags,
        baseTable: exploreName,
        joinedTables: [],
        tables: {
            [exploreName]: {
                name: exploreName,
                label,
                description: definition.description,
                sqlTable: `${quote}${definition.name}${quote}`,
                dimensions: Object.fromEntries(
                    dimensions.map((dimension) => [dimension.name, dimension]),
                ),
                metrics: Object.fromEntries(
                    metrics.map((metric) => [metric.name, metric]),
                ),
                lineageGraph: {},
                database: '',
                schema: '',
            },
        },
        targetDatabase: warehouseSqlBuilder.getAdapterType(),
        meta: {},
        aiHint,
    });
    return {
        ...explore,
        ...(caseSensitive === false ? { caseSensitive } : {}),
        type: ExploreType.API_SOURCE,
        apiSource: {
            connectionUuid,
            integration,
            baseVersion,
            definitionHash,
            ...(definition.apiName !== undefined
                ? { apiName: definition.apiName }
                : {}),
            // Kept for readers of explores built before capabilities
            filterGroups: {
                or: capabilities.filters.or,
                nested: capabilities.filters.nestedGroups,
            },
            maxDimensions: definition.maxDimensions,
            maxMetrics: definition.maxMetrics,
            dateRange: definition.dateRange
                ? {
                      fieldId: toFieldId(definition.dateRange.dimension),
                      defaultDays: definition.dateRange.defaultDays,
                  }
                : null,
            fields: Object.fromEntries([
                ...definition.dimensions.map((field) => [
                    toFieldId(field.name),
                    toFieldRule(field),
                ]),
                ...definition.metrics.map((metric) => [
                    toFieldId(metric.name),
                    {
                        ...toFieldRule(metric),
                        regroup: metric.aggregation ?? {
                            aggregation: 'non_additive',
                        },
                    },
                ]),
            ]),
            incompatible: definition.incompatible.map((incompatibility) => ({
                fields: incompatibility.fields.map(toFieldId),
                with: incompatibility.with.map(toFieldId),
                reason: incompatibility.reason,
                ...(incompatibility.selectedOnly
                    ? { selectedOnly: incompatibility.selectedOnly }
                    : {}),
            })),
            capabilities: {
                ...capabilities,
                metrics: Object.fromEntries(
                    definition.metrics.map((metric) => [
                        metric.name,
                        metric.aggregation ?? { aggregation: 'non_additive' },
                    ]),
                ),
            },
        },
    };
};

/**
 * Builds a live source explore whose field ids are `<exploreName>_<field name>`.
 * When a translated composed field won't compile into the vendor's SQL (a
 * reference the compiler can't resolve), every composed field stays with
 * the local step, so one field never breaks the whole explore.
 */
export const buildLiveExplore = ({
    vendorSql = {},
    ...args
}: Parameters<typeof buildExplore>[0] & {
    /** Composed fields' SQL in the vendor's dialect; see `toVendorComposedFields`. */
    vendorSql?: Record<string, string | null>;
}): Explore => {
    const base = {
        ...args,
        definition: withNativeFieldOperators(
            args.definition,
            args.capabilities,
        ),
    };
    const definition = toVendorComposedFields(
        base.definition,
        args.capabilities,
        vendorSql,
    );
    if (definition === base.definition) return buildExplore(base);
    try {
        return buildExplore({ ...base, definition });
    } catch (error) {
        if (!(error instanceof CompileError)) throw error;
        return buildExplore(base);
    }
};

/** What an integration's `compile` writes; `compileLiveMetricQuery` adds the rest. */
export type LiveCompiledRequest = {
    /** The integration's own request, e.g. a GA4 runReport body. */
    query: string;
    /**
     * Sorts the API can't apply. Rows are then read up to `limits.maxRows`
     * and sorted here; see `getLiveRequestLimit`.
     */
    localSorts?: SortField[];
    /**
     * Filter rules the API can't be trusted to apply. The local step applies
     * them to every row read, so the fetch reads up to `limits.maxRows`.
     */
    localFilters?: FilterRule[];
    /** The field each response column answers; defaults to the fields' API names. */
    fieldIdsByColumn?: Record<string, FieldId>;
};

/** A metric query compiled into one integration request, plus what to do with its rows. */
export type CompiledLiveQuery = {
    /** The integration's own request, e.g. a GA4 runReport body. */
    query: string;
    /** Rows to ask the API for; more than `limit` when rows are sorted locally. */
    requestLimit: number;
    limit: number;
    /** The field each column of the API's rows answers. */
    fieldIdsByColumn: Record<string, FieldId>;
    /** Sorts the API can't apply; the local step runs them. */
    localSorts: SortField[];
    /** Filter rules the API can't apply; the local step runs them. */
    localFilters: FilterRule[];
    /**
     * Columns holding compact periods (GA4's YYYYWW ISO weeks, YYYYMM or
     * YYYY), turned into the period's first day so they read as dates.
     */
    periodColumns?: Record<string, LivePeriodFormat>;
};

/**
 * Rows a query reads: all it may when the local step sorts or filters its
 * rows, else its limit up to the cap. A limit past the cap returns the
 * first rows, flagged as cut off; the local step needs every row, so it
 * refuses instead.
 */
export const getLiveRequestLimit = (
    limit: number,
    localRules: unknown[],
    maxRows: number,
) => (localRules.length > 0 ? maxRows : Math.min(limit, maxRows));

export type LivePeriodFormat = 'iso_week' | 'year_month' | 'year';

/** The explore's live source rules; fails for any other explore. */
export const getLiveExplore = (explore: Explore): ApiSourceExplore => {
    const { apiSource } = explore;
    if (explore.type !== ExploreType.API_SOURCE || !apiSource) {
        throw new ParameterError(
            `"${explore.name}" isn't a live source explore`,
        );
    }
    return apiSource;
};

/** The vendor's id of what a live explore reads, or null when its integration gave none. */
export const getLiveExploreApiName = (explore: Explore): string | null =>
    getLiveExplore(explore).apiName ?? null;

/**
 * The name of the definition a live explore was built from, such as
 * `pull_requests`, for integrations with more than one explore.
 */
export const getLiveDefinitionName = (explore: Explore): string => {
    getLiveExplore(explore);
    const { sqlTable } = explore.tables[explore.baseTable];
    return sqlTable.replace(/^["`]|["`]$/g, '');
};

// Operators that take no value: their rules apply with an empty value list
const VALUELESS_OPERATORS = [FilterOperator.NULL, FilterOperator.NOT_NULL];

/** The filters that apply: enabled, with something to compare against or a null check. */
export const getActiveFilterRules = (
    group: FilterGroup | undefined,
): FilterRule[] =>
    (group ? flattenFilterGroup(group) : []).filter(
        (rule) =>
            !rule.disabled &&
            (VALUELESS_OPERATORS.includes(rule.operator) ||
                (rule.values ?? []).length > 0),
    );

/** A field the API can't report at the grain the query asked for. */
export const toFieldCombinationIssue = (
    fieldId: string | null,
    message: string,
): ApiSourceQueryIssue => ({
    code: 'live_source.refused.field_combination',
    fieldId,
    message,
});

/**
 * One error for every fixable reason the API can't answer a query, its
 * messages joined and its refusal codes in `data`.
 */
export const toLiveQueryError = (
    issues: ApiSourceQueryIssue[],
): ParameterError => {
    const data: LiveSourceErrorData & { liveSourceFieldIds: string[] } = {
        liveSourceErrorCode: issues[0].code,
        liveSourceErrorCodes: [...new Set(issues.map(({ code }) => code))],
        liveSourceFieldIds: [
            ...new Set(issues.flatMap(({ fieldId }) => fieldId ?? [])),
        ],
    };
    return new ParameterError(
        issues.map(({ message }) => message).join(' '),
        data,
    );
};

/**
 * Fails with every fixable reason the API can't answer the query, from the
 * shared check every entry point runs, so compilers only translate.
 */
export const assertLiveQuery = (
    explore: Explore,
    metricQuery: MetricQuery,
    context: ApiSourceQueryContext = {},
): ApiSourceExplore => {
    const apiSource = getLiveExplore(explore);
    const issues = getApiSourceQueryIssues(apiSource, metricQuery, {
        itemsMap: getItemMap(explore),
        ...context,
    });
    if (issues.length > 0) {
        throw toLiveQueryError(issues);
    }
    return apiSource;
};

/** The API's name for every field the query selects, sorts or filters by. */
export const getApiName = (apiSource: ApiSourceExplore, fieldId: FieldId) => {
    const rule = Object.hasOwn(apiSource.fields, fieldId)
        ? apiSource.fields[fieldId]
        : undefined;
    if (!rule) {
        throw new ParameterError(
            `"${fieldId}" isn't available from this live source.`,
        );
    }
    return rule.apiName;
};
