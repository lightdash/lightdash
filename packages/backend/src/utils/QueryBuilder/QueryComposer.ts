import {
    convertVirtualViewTimestampsToUtc,
    expandDateRangeParameters,
    getDateRangePartKeys,
    getFieldFormatOverrideProps,
    getMetricOverridesWithPopInheritance,
    mergeReservedDefinitions,
    mergeReservedValues,
    resolveReservedParameterValues,
    splitUsedDateRangeParameterValues,
    validateReferencedDateRangeParameterValues,
    type DateZoom,
    type Explore,
    type IntrinsicUserAttributes,
    type ItemsMap,
    type MetricQuery,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type PivotConfiguration,
    type QueryExecutionContext,
    type QueryWarning,
    type ResolvedDateRanges,
    type SemanticQueryUsage,
    type UserAccessControls,
    type UserAttributeValueMap,
    type WarehouseSqlBuilder,
    type WeekDay,
} from '@lightdash/common';
import { compileMetricQuery } from '../../queryCompiler';
import { wrapSentryTransactionSync } from '../../utils';
import {
    getDateRangeStartOfWeek,
    type PinnedDateRangeSettings,
} from './dateRangeSettings';
import { updateExploreWithDateZoom } from './dateZoom';
import { CompiledQuery, MetricQueryBuilder } from './MetricQueryBuilder';
import { isSafeInsideQuotes } from './parameters';
import { PivotQueryBuilder } from './PivotQueryBuilder';
import { buildSemanticQueryUsage } from './semanticQueryUsage';
import { TotalConfiguration } from './utils';

export type { TotalConfiguration } from './utils';

/** What to compile: the metric query and, optionally, how to pivot it. */
export type QueryComposerDefinition = {
    metricQuery: MetricQuery;
    pivotConfiguration?: PivotConfiguration;
    // When set, MetricQueryBuilder builds the totals query for this grain
    // instead of the source query. Mutually exclusive with dashboard filters
    // (totals only arrive from the internal calculate-total path, which never
    // sets them).
    totalConfiguration?: TotalConfiguration;
    // Compile without ORDER BY / LIMIT, for embedding as a CTE body in an
    // outer statement (a merge) that orders and limits once.
    asCteBody?: boolean;
};

/**
 * Raw inputs the composer needs to prepare context and build SQL. Only
 * `explore` and `warehouseSqlBuilder` are always needed; the rest drive the
 * metric-compile path and are optional so SQL charts (which override
 * `computeCompiled`) can omit them.
 */
export type QueryComposerContext = {
    explore: Explore;
    warehouseSqlBuilder: WarehouseSqlBuilder;
    intrinsicUserAttributes?: IntrinsicUserAttributes;
    userAttributes?: UserAttributeValueMap;
    timezone?: string;
    /** The project's query timezone (project, else instance default, else UTC), which date ranges resolve "today" in */
    projectTimezone?: string;
    /** The week start date ranges use when the builder's dialect isn't the project warehouse's (pre-aggregates) */
    dateRangeStartOfWeek?: WeekDay;
    /** The moment relative ranges resolve against; unset pins it on first read */
    dateRangeNow?: Date;
    availableParameterDefinitions?: ParameterDefinitions;
    parameters?: ParametersValuesMap;
    dateZoom?: DateZoom;
    pivotDimensions?: string[];
    /**
     * itemsMap the pivot resolves field metadata against. Defaults to the
     * freshly compiled fields when undefined; pre-agg supplies the source
     * query's persisted fields instead.
     */
    pivotItemsMap?: ItemsMap;
    continueOnError?: boolean;
    skipModelRequiredFilters?: boolean;
    useTimezoneAwareDateTrunc?: boolean;
    columnTimezone?: string;
    dataTimezone?: string;
    /** `isTimestampConversionEnabled(credentials)`: virtual views then get the
     *  UTC wrap dbt dimensions get at compile time. */
    convertTimestampsToUtc?: boolean;
    applyDateZoomToFilters?: boolean;
    // The metric whose underlying data this query shows.
    underlyingDataMetricId?: string;
    queryExecutionContext?: QueryExecutionContext;
    /**
     * Flag-gated timezone echoed to clients and persisted with the query.
     * Not a compile input — `timezone` drives SQL. SQL charts set it to null.
     */
    displayTimezone?: string | null;
};

/**
 * Facade that owns metric SQL generation end-to-end. It prepares the query
 * context internally (reserved-parameter merge, date-zoom explore rewrite,
 * metric-query compilation) and orchestrates MetricQueryBuilder and
 * PivotQueryBuilder — it does not generate SQL itself. Totals are entirely
 * MetricQueryBuilder's job: the composer just forwards `totalConfiguration`
 * and reads the effective (collapsed) query back from the builder.
 */
export class QueryComposer {
    protected readonly definition: QueryComposerDefinition;

    protected readonly context: QueryComposerContext;

    protected compiledQuery: CompiledQuery | undefined;

    /** Every range the parameters resolved to; compile() keeps those the SQL read. */
    protected resolvedDateRanges: ResolvedDateRanges = {};

    private usedResolvedDateRanges: ResolvedDateRanges = {};

    private dateRangeNow: Date | undefined;

    private queryBuilder: MetricQueryBuilder | undefined;

    constructor(
        definition: QueryComposerDefinition,
        context: QueryComposerContext,
    ) {
        this.definition = definition;
        this.context = context;
    }

    /**
     * Prepares the compile context (reserved parameters, date-zoom explore
     * rewrite, metric-query compilation) and constructs the builder. Memoized.
     */
    private getQueryBuilder(): MetricQueryBuilder {
        if (this.queryBuilder) {
            return this.queryBuilder;
        }

        const { metricQuery, pivotConfiguration, totalConfiguration } =
            this.definition;
        const {
            explore: contextExplore,
            warehouseSqlBuilder,
            // Always supplied on the metric-compile path; defaulted so the
            // optional context type stays satisfied.
            intrinsicUserAttributes = {},
            userAttributes = {},
            timezone = '',
            availableParameterDefinitions = {},
            parameters,
            dateZoom,
            pivotDimensions,
            continueOnError,
            skipModelRequiredFilters,
            useTimezoneAwareDateTrunc,
            columnTimezone,
            dataTimezone,
            convertTimestampsToUtc,
            applyDateZoomToFilters,
            underlyingDataMetricId,
            queryExecutionContext,
        } = this.context;

        // Every consumer below (date zoom, custom dimensions, filters) reads this explore
        const explore = convertTimestampsToUtc
            ? convertVirtualViewTimestampsToUtc(
                  contextExplore,
                  warehouseSqlBuilder,
              )
            : contextExplore;

        // Fold reserved definitions in so custom SQL referencing them compiles; a
        // same-named user parameter wins (shadows the reserved one).
        // Each date range reaches SQL as its `.start` and `.end` dates, resolved per query
        const dateRanges = expandDateRangeParameters({
            parameters: parameters ?? {},
            definitions: availableParameterDefinitions,
            // compile() refuses a malformed range once the SQL shows it reads it
            references: [],
            ...this.getDateRangeSettings(),
        });
        this.resolvedDateRanges = dateRanges.resolvedDateRanges;
        const parameterDefinitionsWithReserved: ParameterDefinitions =
            mergeReservedDefinitions(dateRanges.definitions);
        const availableParameters = Object.keys(
            parameterDefinitionsWithReserved,
        );

        // Date zoom targets the source query's dimensions; it rewrites the
        // explore, not the metric query, and stays inert when a collapsed
        // totals query doesn't select the zoom dimension.
        const {
            explore: exploreWithOverride,
            dateZoomApplied,
            dateZoomTargetFieldId,
        } = updateExploreWithDateZoom(
            explore,
            metricQuery,
            warehouseSqlBuilder,
            availableParameters,
            dateZoom,
        );

        // Resolve reserved values from the query context (date zoom reflects the
        // selected grain whenever a zoom reaches the query); a same-named user
        // value wins.
        const parametersWithReserved: ParametersValuesMap = mergeReservedValues(
            dateRanges.parameters,
            resolveReservedParameterValues({ dateZoom }),
        );

        const compiledMetricQuery = compileMetricQuery({
            explore: exploreWithOverride,
            metricQuery,
            warehouseSqlBuilder,
            availableParameters,
            isLiveParameter: (name) =>
                isSafeInsideQuotes(
                    name,
                    parametersWithReserved,
                    parameterDefinitionsWithReserved,
                ),
        });

        this.queryBuilder = new MetricQueryBuilder({
            explore: exploreWithOverride,
            compiledMetricQuery,
            warehouseSqlBuilder,
            intrinsicUserAttributes,
            userAttributes,
            timezone,
            parameters: parametersWithReserved,
            parameterDefinitions: parameterDefinitionsWithReserved,
            dateRangePartKeys: getDateRangePartKeys(
                dateRanges.resolvedDateRanges,
            ),
            pivotConfiguration,
            pivotDimensions,
            continueOnError,
            skipModelRequiredFilters,
            originalExplore: dateZoom ? explore : undefined,
            dateZoomFilterTargetFieldId:
                applyDateZoomToFilters && dateZoomApplied
                    ? dateZoomTargetFieldId
                    : undefined,
            useTimezoneAwareDateTrunc,
            columnTimezone,
            dataTimezone,
            totalConfiguration,
            underlyingDataMetricId,
            queryExecutionContext,
        });
        return this.queryBuilder;
    }

    /** The explore the query runs against. */
    getExplore(): Explore {
        return this.context.explore;
    }

    /** Called only on execution, after compilation, when usage capture is enabled. */
    getSemanticUsage(): SemanticQueryUsage {
        return buildSemanticQueryUsage(
            this.getMetricQuery(),
            this.getExplore(),
            this.getFields(),
        );
    }

    /** The effective (totals-collapsed) metric query the composer compiles. */
    getMetricQuery(): MetricQuery {
        if (this.definition.totalConfiguration) {
            return this.getQueryBuilder().getEffectiveMetricQuery();
        }
        return this.definition.metricQuery;
    }

    /** The effective (totals-collapsed) pivot configuration, if any. */
    getPivotConfiguration(): PivotConfiguration | undefined {
        if (this.definition.totalConfiguration) {
            return this.getQueryBuilder().getEffectivePivotConfiguration();
        }
        return this.definition.pivotConfiguration;
    }

    /**
     * Compiled fields with metric/dimension format overrides applied.
     * Overrides live on the source query; PoP metric overrides inherit from
     * their base metric.
     */
    getFields(): ItemsMap {
        const { fields } = this.compile();
        const sourceMetricQuery = this.definition.metricQuery;
        const resolvedMetricOverrides =
            getMetricOverridesWithPopInheritance(sourceMetricQuery);

        return Object.fromEntries(
            Object.entries(fields).map(([key, value]) => {
                const override =
                    resolvedMetricOverrides[key] ||
                    sourceMetricQuery.dimensionOverrides?.[key];
                const formatOptions = override?.formatOptions;
                if (formatOptions) {
                    return [
                        key,
                        {
                            ...value,
                            ...getFieldFormatOverrideProps(formatOptions),
                        },
                    ];
                }
                return [key, value];
            }),
        );
    }

    /** What date range values resolve against: also passed to pre-aggregate composers, whose dialect isn't the warehouse's. */
    getDateRangeSettings(): PinnedDateRangeSettings {
        const { projectTimezone, dateRangeStartOfWeek, warehouseSqlBuilder } =
            this.context;
        this.dateRangeNow ??= this.context.dateRangeNow ?? new Date();
        return {
            now: this.dateRangeNow,
            timezone: projectTimezone || 'UTC',
            startOfWeek:
                dateRangeStartOfWeek ??
                getDateRangeStartOfWeek({
                    type: warehouseSqlBuilder.getAdapterType(),
                    startOfWeek: warehouseSqlBuilder.getStartOfWeek(),
                }),
        };
    }

    /** Resolved timezone the SQL was compiled with. */
    getTimezone(): string | undefined {
        return this.context.timezone;
    }

    /** Flag-gated timezone echoed to clients and persisted with the query. */
    getDisplayTimezone(): string | null {
        return this.context.displayTimezone ?? null;
    }

    getDateZoom(): DateZoom | undefined {
        return this.context.dateZoom;
    }

    /** Raw combined parameter values (not the reserved-merged compile variant). */
    getParameters(): ParametersValuesMap | undefined {
        return this.context.parameters;
    }

    getUserAccessControls(): UserAccessControls | undefined {
        const { userAttributes, intrinsicUserAttributes } = this.context;
        if (
            userAttributes === undefined ||
            intrinsicUserAttributes === undefined
        ) {
            return undefined;
        }
        return { userAttributes, intrinsicUserAttributes };
    }

    getAvailableParameterDefinitions(): ParameterDefinitions | undefined {
        return this.context.availableParameterDefinitions;
    }

    getPivotDimensions(): string[] | undefined {
        return this.context.pivotDimensions;
    }

    getUseTimezoneAwareDateTrunc(): boolean {
        return this.context.useTimezoneAwareDateTrunc ?? false;
    }

    getWarnings(): QueryWarning[] {
        return this.compile().warnings;
    }

    getUsedParameters(): ParametersValuesMap {
        return this.compile().usedParameters;
    }

    getParameterReferences(): string[] {
        return Array.from(this.compile().parameterReferences);
    }

    getMissingParameterReferences(): string[] {
        return Array.from(this.compile().missingParameterReferences);
    }

    /** Compile to base SQL, memoized. Delegates to the overridable seam. */
    compile(): CompiledQuery {
        if (this.compiledQuery) {
            return this.compiledQuery;
        }
        const compiled = this.computeCompiled();
        validateReferencedDateRangeParameterValues(
            this.context.parameters ?? {},
            this.context.availableParameterDefinitions ?? {},
            compiled.parameterReferences,
        );
        const used = splitUsedDateRangeParameterValues(
            compiled.usedParameters,
            this.context.parameters ?? {},
            this.resolvedDateRanges,
        );
        this.usedResolvedDateRanges = used.resolvedDateRanges;
        this.compiledQuery = {
            ...compiled,
            usedParameters: used.usedParameters,
        };
        return this.compiledQuery;
    }

    /** The dates each range the query reads resolved to, both ends; only formats read them. */
    getResolvedDateRanges(): ResolvedDateRanges {
        this.compile();
        return this.usedResolvedDateRanges;
    }

    /**
     * Produce the base CompiledQuery. Subclasses override this to compile from
     * different inputs (e.g. SQL charts wrap user SQL instead of a metric query).
     */
    protected computeCompiled(): CompiledQuery {
        const queryBuilder = this.getQueryBuilder();
        return wrapSentryTransactionSync('QueryBuilder.buildQuery', {}, () =>
            queryBuilder.compileQuery({
                excludeOrderByAndLimit: this.definition.asCteBody,
            }),
        );
    }

    /**
     * SQL for the query — PivotQueryBuilder-wrapped when a pivot config is set,
     * otherwise the base query.
     */
    getSql({ columnLimit }: { columnLimit: number }): string {
        const compiledQuery = this.compile();
        const pivotConfiguration = this.getPivotConfiguration();

        if (!pivotConfiguration) {
            return this.finalizeSql(compiledQuery.query, false);
        }

        const pivotQueryBuilder = new PivotQueryBuilder(
            compiledQuery.query,
            pivotConfiguration,
            this.context.warehouseSqlBuilder,
            this.getMetricQuery().limit,
            this.context.pivotItemsMap ?? compiledQuery.fields,
        );
        return this.finalizeSql(pivotQueryBuilder.toSql({ columnLimit }), true);
    }

    /**
     * Last composition seam, after the optional pivot. Most queries need no
     * extra stage; composed result sets can attach assertions or wrappers
     * without reimplementing the async execution path.
     */
    protected finalizeSql(sql: string, _isPivoted: boolean): string {
        return sql;
    }
}
