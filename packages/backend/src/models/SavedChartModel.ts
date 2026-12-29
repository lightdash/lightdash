import {
    AdditionalMetric,
    AnyType,
    BinType,
    ChartConfig,
    ChartKind,
    ChartSimilarityContext,
    ChartSourceType,
    ChartSummary,
    ChartType,
    ChartVersionSummary,
    ConflictError,
    ContentReviewContentType,
    ContentType,
    CreateSavedChart,
    CreateSavedChartVersion,
    CustomBinDimension,
    CustomDimensionType,
    CustomSqlDimension,
    DashboardTileChartQuery,
    DBFieldTypes,
    DeletedContentFilters,
    DeletedDbtChartContentSummary,
    DimensionOverrides,
    FieldImpactReport,
    FieldImpactSeverity,
    Filters,
    getChartKind,
    getChartType,
    getItemId,
    getStoredMergeFields,
    getStoredMergeQueryExploreNames,
    getStoredMergeSources,
    isCustomBinDimension,
    isCustomSqlDimension,
    isFormulaTableCalculation,
    isSqlTableCalculation,
    isTemplateTableCalculation,
    KnexPaginateArgs,
    KnexPaginatedData,
    LightdashUser,
    MetricFilterRule,
    MetricOverrides,
    MetricQuery,
    normalizeAgentIdentityClaim,
    normalizeSavedMergeDefinition,
    NotFoundError,
    Organization,
    ParameterError,
    parseStoredMergeDefinition,
    Project,
    ResolvedProjectColorPalette,
    SAVED_MERGE_QUERY_SCHEMA_VERSION,
    SavedChartDAO,
    SessionUser,
    SortField,
    Space,
    TableCalculation,
    TimeFrames,
    TimezoneSetting,
    toTimezoneSetting,
    UpdatedByUser,
    UpdateMultipleSavedChart,
    UpdateSavedChart,
    type AgentIdentityClaim,
    type StoredAgentIdentityClaim,
    type StoredMergeField,
    type StoredMergeSources,
    type UUID,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { Knex } from 'knex';
import { DatabaseError } from 'pg';
import { validate as isValidUuid } from 'uuid';
import { LightdashConfig } from '../config/parseConfig';
import {
    CatalogTableName,
    MetricsTreeEdgesTableName,
} from '../database/entities/catalog';
import {
    DashboardsTableName,
    DashboardTileChartTableName,
    DashboardVersionsTableName,
    DashboardViewsTableName,
} from '../database/entities/dashboards';
import { resolveColorPalette } from '../database/entities/organizationColorPalettes';
import { OrganizationTableName } from '../database/entities/organizations';
import {
    PinnedChartTableName,
    PinnedListTableName,
} from '../database/entities/pinnedList';
import { ProjectTableName } from '../database/entities/projects';
import {
    CreateDbSavedChartVersionField,
    CreateDbSavedChartVersionSort,
    DBFilteredAdditionalMetrics,
    DbSavedChart,
    DbSavedChartAdditionalMetric,
    DbSavedChartAdditionalMetricInsert,
    DbSavedChartCustomDimension,
    DbSavedChartCustomDimensionInsert,
    DbSavedChartCustomSqlDimension,
    DbSavedChartTableCalculation,
    DbSavedChartTableCalculationInsert,
    DbSavedChartVersion,
    DbSavedChartVersionField,
    DbSavedChartVersionSort,
    InsertChart,
    latestSavedChartVersionColumnSql,
    SavedChartAdditionalMetricTableName,
    SavedChartCustomDimensionsTableName,
    SavedChartCustomSqlDimensionsTableName,
    SavedChartsTableName,
    SavedChartTableCalculationTableName,
    SavedChartVersionFieldsTableName,
    SavedChartVersionSortsTableName,
    SavedChartVersionsTableName,
} from '../database/entities/savedCharts';
import { SavedChartSlugMappingsTableName } from '../database/entities/savedChartSlugMappings';
import { SchedulerTableName } from '../database/entities/scheduler';
import { SpaceTableName } from '../database/entities/spaces';
import { UserTableName } from '../database/entities/users';
import KnexPaginate from '../database/pagination';
import { BoltSearchService } from '../services/BoltSearchService/BoltSearchService';
import { traceSpan } from '../tracing/tracing';
import { wrapSentryTransaction } from '../utils';
import {
    acquireProjectSlugLock,
    generateUniqueSlugScopedToProject,
    MAX_SLUG_ALIAS_LENGTH,
} from '../utils/SlugUtils';
import { dismissOpenContentDrafts } from './ContentDraftModel';
import { cancelPendingContentReviewRequests } from './ContentReviewRequestModel';
import { ContentVerificationModel } from './ContentVerificationModel';
import { type OnContentVersionCreated } from './OnContentVersionCreated';

type DbSavedChartDetails = {
    project_uuid: string;
    saved_query_id: number;
    saved_query_uuid: string;
    name: string;
    description: string | undefined;
    saved_queries_version_id: number;
    explore_name: string;
    filters: AnyType;
    row_limit: number;
    metric_overrides: MetricOverrides | null;
    dimension_overrides: DimensionOverrides | null;
    chart_type: ChartConfig['type'];
    chart_config: ChartConfig['config'] | undefined;
    pivot_dimensions: string[] | undefined;
    pivot_rows: string[] | undefined;
    parameters: AnyType | null;
    created_at: Date;
    organization_uuid: string;
    user_uuid: string;
    first_name: string;
    last_name: string;
    pinned_list_uuid: string;
    dashboard_uuid: string | null;
    timezone: TimezoneSetting;
    color_palette_uuid: string | null;
};

const additionalMetricColumns = [
    'table',
    'name',
    'type',
    'label',
    'description',
    'sql',
    'hidden',
    'round',
    'format',
    'percentile',
    'distinct_keys',
    'filters',
    'base_dimension_name',
    'base_metric_name',
    'uuid',
    'compact',
    'format_options',
    // PoP metadata (optional)
    'generation_type',
    'base_metric_id',
    'time_dimension_id',
    'granularity',
    'period_offset',
] as const;

type SavedChartVersionQueryRow = Pick<
    DbSavedChartVersion,
    | 'explore_name'
    | 'filters'
    | 'row_limit'
    | 'metric_overrides'
    | 'dimension_overrides'
    | 'timezone'
>;

type SavedChartVersionRows = {
    fields: Pick<DbSavedChartVersionField, 'name' | 'field_type' | 'order'>[];
    sorts: Pick<
        DbSavedChartVersionSort,
        'field_name' | 'descending' | 'nulls_first' | 'pivot_values'
    >[];
    tableCalculations: Pick<
        DbSavedChartTableCalculation,
        | 'name'
        | 'display_name'
        | 'calculation_raw_sql'
        | 'order'
        | 'format'
        | 'type'
        | 'template'
        | 'formula'
        | 'total_mode'
    >[];
    additionalMetricsRows: Pick<
        DbSavedChartAdditionalMetric,
        (typeof additionalMetricColumns)[number]
    >[];
    customBinDimensionsRows: DbSavedChartCustomDimension[];
    customSqlDimensionsRows: DbSavedChartCustomSqlDimension[];
};

export type SavedChartSimilarityContext = ChartSimilarityContext & {
    uuid: string;
    name: string;
    spaceUuid: string;
};

const getSavedChartPivotConfig = (
    pivotDimensions: string[] | null | undefined,
    pivotRows: string[] | null | undefined,
): CreateSavedChartVersion['pivotConfig'] => {
    if (!pivotDimensions && !pivotRows) return undefined;

    return {
        columns: pivotDimensions ?? [],
        ...(pivotRows && { rows: pivotRows }),
    };
};

type SavedChartLocation = {
    projectUuid: string;
    dashboardUuid: string | null;
    spaceUuid: string;
};

const createSavedChartVersionFields = async (
    trx: Knex,
    data: CreateDbSavedChartVersionField[],
) => {
    if (data.length > 0) {
        return trx('saved_queries_version_fields')
            .insert<CreateDbSavedChartVersionField>(data)
            .returning('*');
    }
    return [];
};

const createSavedChartVersionSorts = async (
    trx: Knex,
    data: CreateDbSavedChartVersionSort[],
) => {
    if (data.length > 0) {
        return trx('saved_queries_version_sorts')
            .insert<CreateDbSavedChartVersionSort>(data)
            .returning('*');
    }
    return [];
};

const createSavedChartVersionTableCalculations = async (
    trx: Knex,
    data: DbSavedChartTableCalculationInsert[],
) => {
    if (data.length > 0) {
        return trx('saved_queries_version_table_calculations')
            .insert(data)
            .returning('*');
    }
    return [];
};

const createSavedChartVersionCustomDimensions = async (
    trx: Knex,
    data: DbSavedChartCustomDimensionInsert[],
) => {
    if (data.length > 0) {
        return trx('saved_queries_version_custom_dimensions')
            .insert(data)
            .returning('*');
    }
    return [];
};

const createSavedChartVersionCustomSqlDimensions = async (
    trx: Knex,
    data: DbSavedChartCustomSqlDimension[],
) => {
    if (data.length > 0) {
        return trx(SavedChartCustomSqlDimensionsTableName)
            .insert(data)
            .returning('*');
    }
    return [];
};

const createSavedChartVersionAdditionalMetrics = async (
    trx: Knex,
    data: DbSavedChartAdditionalMetricInsert[],
) => {
    if (data.length > 0) {
        return trx(SavedChartAdditionalMetricTableName)
            .insert(data)
            .returning('*');
    }
    return [];
};

const createSavedChartVersion = async (
    db: Knex,
    savedChartId: number,
    {
        tableName,
        metricQuery: {
            limit,
            metricOverrides,
            dimensionOverrides,
            filters,
            dimensions,
            metrics,
            sorts,
            tableCalculations,
            additionalMetrics,
            customDimensions,
            timezone,
        },
        chartConfig,
        tableConfig,
        pivotConfig,
        parameters,
        updatedByUser,
        merge,
    }: CreateSavedChartVersion,
    agentIdentity: AgentIdentityClaim | null,
): Promise<string> =>
    db.transaction(async (trx) => {
        // Only save overrides for existing metrics
        const validMetricOverrides = Object.fromEntries(
            Object.entries(metricOverrides || {}).filter(([key]) =>
                metrics.includes(key),
            ),
        );
        // Only save overrides for existing dimensions
        const validDimensionOverrides = Object.fromEntries(
            Object.entries(dimensionOverrides || {}).filter(([key]) =>
                dimensions.includes(key),
            ),
        );
        const storedDimensionOverrides =
            Object.keys(validDimensionOverrides).length > 0
                ? validDimensionOverrides
                : null;
        const [version] = await trx('saved_queries_versions')
            .insert({
                agent_identity: agentIdentity,
                row_limit: limit,
                metric_overrides: validMetricOverrides || null,
                dimension_overrides: storedDimensionOverrides,
                filters: JSON.stringify(filters),
                explore_name: tableName,
                saved_query_id: savedChartId,
                pivot_dimensions: pivotConfig ? pivotConfig.columns : null,
                pivot_rows: pivotConfig?.rows ?? null,
                chart_type: chartConfig.type,
                chart_config: chartConfig.config,
                parameters: parameters ? JSON.stringify(parameters) : null,
                updated_by_user_uuid: updatedByUser?.userUuid || null,
                timezone: toTimezoneSetting(timezone),
            })
            .returning('*');
        // Only merged versions get a row. Accept schema v2 requests,
        // but always persist the normalized schema v3 definition.
        const storedMerge = merge
            ? normalizeSavedMergeDefinition(merge, {
                  exploreName: tableName,
                  dimensions,
                  metrics,
                  filters,
                  sorts,
                  limit,
                  tableCalculations,
                  additionalMetrics,
                  customDimensions,
                  metricOverrides,
                  dimensionOverrides,
                  timezone,
              })
            : null;
        if (merge && !storedMerge) {
            throw new ParameterError('Invalid saved merge definition.');
        }
        if (storedMerge) {
            await trx('saved_queries_version_merges').insert({
                saved_queries_version_id: version.saved_queries_version_id,
                schema_version: SAVED_MERGE_QUERY_SCHEMA_VERSION,
                merge: JSON.stringify(storedMerge),
            });
        }

        await createSavedChartVersionFields(
            trx,
            dimensions.map((dimension) => ({
                name: dimension,
                field_type: DBFieldTypes.DIMENSION,
                saved_queries_version_id: version.saved_queries_version_id,
                order: tableConfig.columnOrder.findIndex(
                    (column) => column === dimension,
                ),
            })),
        );
        await createSavedChartVersionFields(
            trx,
            metrics.map((metric) => ({
                name: metric,
                field_type: DBFieldTypes.METRIC,
                saved_queries_version_id: version.saved_queries_version_id,
                order: tableConfig.columnOrder.findIndex(
                    (column) => column === metric,
                ),
            })),
        );
        await createSavedChartVersionSorts(
            trx,
            sorts.map((sort, index) => ({
                field_name: sort.fieldId,
                descending: sort.descending,
                saved_queries_version_id: version.saved_queries_version_id,
                nulls_first: sort.nullsFirst ?? null,
                order: index,
                pivot_values: sort.pivotValues?.length
                    ? JSON.stringify(sort.pivotValues)
                    : null,
            })),
        );
        await createSavedChartVersionTableCalculations(
            trx,
            (tableCalculations || []).map((tableCalculation) => ({
                name: tableCalculation.name,
                display_name: tableCalculation.displayName,
                calculation_raw_sql: isSqlTableCalculation(tableCalculation)
                    ? tableCalculation.sql
                    : '',
                saved_queries_version_id: version.saved_queries_version_id,
                format: tableCalculation.format,
                order: tableConfig.columnOrder.findIndex(
                    (column) => column === tableCalculation.name,
                ),
                type: tableCalculation.type,
                template: isTemplateTableCalculation(tableCalculation)
                    ? tableCalculation.template
                    : undefined,
                formula: isFormulaTableCalculation(tableCalculation)
                    ? tableCalculation.formula
                    : undefined,
                total_mode: tableCalculation.totalMode,
            })),
        );
        await createSavedChartVersionCustomDimensions(
            trx,
            (customDimensions || [])
                .filter(isCustomBinDimension)
                .map((customDimension) => ({
                    saved_queries_version_id: version.saved_queries_version_id,
                    id: customDimension.id,
                    name: customDimension.name,
                    dimension_id: customDimension.dimensionId,
                    table: customDimension.table,
                    bin_type: customDimension.binType,
                    bin_number:
                        customDimension.binType === BinType.FIXED_NUMBER
                            ? customDimension.binNumber
                            : null,
                    bin_width:
                        customDimension.binType === BinType.FIXED_WIDTH
                            ? customDimension.binWidth
                            : null,
                    custom_range:
                        customDimension.binType === BinType.CUSTOM_RANGE
                            ? JSON.stringify(customDimension.customRange)
                            : null,
                    custom_groups:
                        customDimension.binType === BinType.CUSTOM_GROUP
                            ? JSON.stringify(customDimension.customGroups)
                            : null,
                    order: tableConfig.columnOrder.findIndex(
                        (column) => column === getItemId(customDimension),
                    ),
                })),
        );
        await createSavedChartVersionCustomSqlDimensions(
            trx,
            (customDimensions || [])
                .filter(isCustomSqlDimension)
                .map((customDimension) => ({
                    saved_queries_version_id: version.saved_queries_version_id,
                    id: customDimension.id,
                    name: customDimension.name,
                    table: customDimension.table,
                    order: tableConfig.columnOrder.findIndex(
                        (column) => column === getItemId(customDimension),
                    ),
                    sql: customDimension.sql,
                    dimension_type: customDimension.dimensionType,
                })),
        );
        await createSavedChartVersionAdditionalMetrics(
            trx,
            (additionalMetrics || []).map((additionalMetric) => ({
                table: additionalMetric.table,
                name: additionalMetric.name,
                type: additionalMetric.type,
                label: additionalMetric.label,
                description: additionalMetric.description,
                sql: additionalMetric.sql,
                hidden: additionalMetric.hidden,
                percentile: additionalMetric.percentile,
                distinct_keys: additionalMetric.distinctKeys
                    ? JSON.stringify(additionalMetric.distinctKeys)
                    : undefined,
                compact: additionalMetric.compact,
                round: additionalMetric.round,
                format: additionalMetric.format,
                saved_queries_version_id: version.saved_queries_version_id,
                filters:
                    additionalMetric.filters &&
                    additionalMetric.filters.length > 0
                        ? JSON.stringify(additionalMetric.filters)
                        : null,
                base_dimension_name: additionalMetric.baseDimensionName ?? null,
                base_metric_name: additionalMetric.baseMetricName ?? null,
                format_options: additionalMetric.formatOptions
                    ? JSON.stringify(additionalMetric.formatOptions)
                    : null,
                generation_type: additionalMetric.generationType ?? null,
                base_metric_id: additionalMetric.baseMetricId ?? null,
                time_dimension_id: additionalMetric.timeDimensionId ?? null,
                granularity: additionalMetric.granularity ?? null,
                period_offset:
                    additionalMetric.periodOffset !== undefined
                        ? additionalMetric.periodOffset
                        : null,
            })),
        );
        return version.saved_queries_version_uuid;
    });

const ProjectSlugUniqueConstraint = 'saved_queries_project_uuid_slug_unique';
const MaxChartSlugCreateAttempts = 3;

type SavedChartSlugOwner = Pick<
    DbSavedChart,
    'saved_query_uuid' | 'deleted_at'
>;

const getSavedChartSlugOwner = async (
    database: Knex,
    projectUuid: string,
    slug: string,
): Promise<SavedChartSlugOwner | undefined> => {
    const canonicalOwner = await database(SavedChartsTableName)
        .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
        .where(`${SavedChartsTableName}.slug`, slug)
        .select(
            `${SavedChartsTableName}.saved_query_uuid`,
            `${SavedChartsTableName}.deleted_at`,
        )
        .first();
    if (canonicalOwner) return canonicalOwner;

    return database(SavedChartSlugMappingsTableName)
        .innerJoin(
            SavedChartsTableName,
            `${SavedChartsTableName}.saved_query_uuid`,
            `${SavedChartSlugMappingsTableName}.saved_query_uuid`,
        )
        .where(`${SavedChartSlugMappingsTableName}.project_uuid`, projectUuid)
        .where(`${SavedChartSlugMappingsTableName}.slug`, slug)
        .select(
            `${SavedChartsTableName}.saved_query_uuid`,
            `${SavedChartsTableName}.deleted_at`,
        )
        .first();
};

const resolveForcedChartSlug = async (
    database: Knex,
    projectUuid: string,
    slug: string,
): Promise<string | undefined> => {
    const existing = await getSavedChartSlugOwner(database, projectUuid, slug);
    if (!existing) return undefined;
    if (existing.deleted_at) {
        throw new ConflictError(
            `Chart slug "${slug}" is already used by a deleted chart`,
        );
    }
    return existing.saved_query_uuid;
};

const isProjectSlugUniqueViolation = (error: unknown): boolean =>
    error instanceof DatabaseError &&
    error.code === '23505' &&
    error.constraint === ProjectSlugUniqueConstraint;

export const createSavedChart = async (
    db: Knex,
    projectUuid: string,
    userUuid: string,
    {
        name,
        description,
        tableName,
        metricQuery,
        chartConfig,
        tableConfig,
        pivotConfig,
        parameters,
        updatedByUser,
        spaceUuid,
        dashboardUuid,
        colorPaletteUuid,
        slug,
        forceSlug,
        merge,
    }: CreateSavedChart & {
        updatedByUser: UpdatedByUser;
        slug: string;
        forceSlug?: boolean;
    },
    agentIdentity: AgentIdentityClaim | null = null,
    onVersionCreated?: OnContentVersionCreated,
): Promise<string> => {
    for (let attempt = 1; attempt <= MaxChartSlugCreateAttempts; attempt += 1) {
        try {
            // eslint-disable-next-line no-await-in-loop
            return await db.transaction(async (trx) => {
                await acquireProjectSlugLock(trx, projectUuid, slug);

                let deletedOwnerUuid: string | undefined;
                if (forceSlug) {
                    const owner = await getSavedChartSlugOwner(
                        trx,
                        projectUuid,
                        slug,
                    );
                    if (owner && !owner.deleted_at) {
                        return owner.saved_query_uuid;
                    }
                    deletedOwnerUuid = owner?.saved_query_uuid;
                }

                let chart: InsertChart;
                const baseChart = {
                    name,
                    description,
                    last_version_chart_kind:
                        getChartKind(chartConfig.type, chartConfig.config) ||
                        ChartKind.VERTICAL_BAR,
                    last_version_updated_by_user_uuid: userUuid,
                    project_uuid: projectUuid,
                    color_palette_uuid: colorPaletteUuid ?? null,
                    slug: forceSlug
                        ? slug
                        : await generateUniqueSlugScopedToProject(
                              trx,
                              projectUuid,
                              SavedChartsTableName,
                              slug,
                          ),
                };
                if (dashboardUuid) {
                    const dashboard = await trx(DashboardsTableName)
                        .innerJoin(
                            SpaceTableName,
                            `${SpaceTableName}.space_id`,
                            `${DashboardsTableName}.space_id`,
                        )
                        .innerJoin(
                            ProjectTableName,
                            `${ProjectTableName}.project_id`,
                            `${SpaceTableName}.project_id`,
                        )
                        .where(
                            `${DashboardsTableName}.dashboard_uuid`,
                            dashboardUuid,
                        )
                        .where(`${ProjectTableName}.project_uuid`, projectUuid)
                        .select(`${DashboardsTableName}.dashboard_uuid`)
                        .first();
                    if (!dashboard) {
                        throw new NotFoundError('Dashboard not found');
                    }
                    chart = {
                        ...baseChart,
                        dashboard_uuid: dashboardUuid,
                        space_id: null,
                    };
                } else {
                    if (!spaceUuid) {
                        throw new NotFoundError('No space specified for chart');
                    }
                    const space = await trx(SpaceTableName)
                        .innerJoin(
                            ProjectTableName,
                            `${ProjectTableName}.project_id`,
                            `${SpaceTableName}.project_id`,
                        )
                        .where(`${SpaceTableName}.space_uuid`, spaceUuid)
                        .where(`${ProjectTableName}.project_uuid`, projectUuid)
                        .select(`${SpaceTableName}.space_id`)
                        .first();
                    if (!space) {
                        throw new NotFoundError('Space not found');
                    }
                    chart = {
                        ...baseChart,
                        dashboard_uuid: null,
                        space_id: space.space_id,
                    };
                }
                // An exact slug owned by a deleted chart is the same content
                // as code identity, so it comes back where the upload puts it.
                const [newSavedChart] = deletedOwnerUuid
                    ? await trx(SavedChartsTableName)
                          .update({
                              name: chart.name,
                              description: chart.description,
                              last_version_chart_kind:
                                  chart.last_version_chart_kind,
                              last_version_updated_by_user_uuid:
                                  chart.last_version_updated_by_user_uuid,
                              last_version_updated_at: new Date(),
                              color_palette_uuid: chart.color_palette_uuid,
                              space_id: chart.space_id,
                              dashboard_uuid: chart.dashboard_uuid,
                              deleted_at: null,
                              deleted_by_user_uuid: null,
                          })
                          .where('saved_query_uuid', deletedOwnerUuid)
                          .returning('*')
                    : await trx(SavedChartsTableName)
                          .insert(chart)
                          .returning('*');
                const versionUuid = await createSavedChartVersion(
                    trx,
                    newSavedChart.saved_query_id,
                    {
                        tableName,
                        metricQuery,
                        chartConfig,
                        tableConfig,
                        pivotConfig,
                        parameters,
                        updatedByUser,
                        merge,
                    },
                    agentIdentity,
                );
                await onVersionCreated?.(
                    trx,
                    versionUuid,
                    newSavedChart.saved_query_uuid,
                );
                return newSavedChart.saved_query_uuid;
            });
        } catch (error) {
            if (!isProjectSlugUniqueViolation(error)) throw error;

            if (forceSlug) {
                // eslint-disable-next-line no-await-in-loop
                const existingUuid = await resolveForcedChartSlug(
                    db,
                    projectUuid,
                    slug,
                );
                if (existingUuid) return existingUuid;
            }

            if (attempt === MaxChartSlugCreateAttempts) throw error;
        }
    }

    throw new Error('Failed to create saved chart');
};

type SavedChartModelArguments = {
    database: Knex;
    lightdashConfig: LightdashConfig;
    contentVerificationModel?: ContentVerificationModel;
    boltSearchService?: BoltSearchService;
};

type VersionSummaryRow = {
    agent_identity: StoredAgentIdentityClaim | null;
    saved_query_uuid: string;
    saved_queries_version_uuid: string;
    created_at: Date;
    user_uuid: string | null;
    first_name: string | null;
    last_name: string | null;
};

export type SavedChartDeleteOptions = {
    projectUuid?: string;
    deleted?: boolean | 'any';
};

export class SavedChartModel {
    private database: Knex;

    private lightdashConfig: LightdashConfig;

    private contentVerificationModel: ContentVerificationModel | undefined;

    async transaction<T>(
        callback: (tx: Knex.Transaction) => Promise<T>,
    ): Promise<T> {
        return this.database.transaction(callback);
    }

    private readonly boltSearchService: BoltSearchService;

    constructor(args: SavedChartModelArguments) {
        this.database = args.database;
        this.lightdashConfig = args.lightdashConfig;
        this.contentVerificationModel = args.contentVerificationModel;
        this.boltSearchService =
            args.boltSearchService ?? new BoltSearchService();
    }

    /**
     * Active saved charts (space or dashboard scoped) whose latest version
     * renders the given data app viz. Callers add their own select/count.
     */
    private chartsUsingDataAppVizQuery(
        projectUuid: string,
        dataAppVizUuid: string,
    ) {
        return this.database(SavedChartsTableName)
            .leftJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_uuid`,
                `${SavedChartsTableName}.dashboard_uuid`,
            )
            .joinRaw(
                `INNER JOIN ${SpaceTableName} ON ${SpaceTableName}.space_id = COALESCE(${SavedChartsTableName}.space_id, ${DashboardsTableName}.space_id)`,
            )
            .joinRaw(
                `CROSS JOIN LATERAL (
                    SELECT saved_queries_version_id, chart_type, chart_config FROM ${SavedChartVersionsTableName}
                    WHERE saved_query_id = ${SavedChartsTableName}.saved_query_id
                    ORDER BY created_at DESC, saved_queries_version_id DESC
                    LIMIT 1
                ) AS latest_version`,
            )
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .where('latest_version.chart_type', ChartType.DATA_APP_VIZ)
            .whereRaw("latest_version.chart_config->>'dataAppVizUuid' = ?", [
                dataAppVizUuid,
            ]);
    }

    async countChartsUsingDataAppViz(
        projectUuid: string,
        dataAppVizUuid: string,
    ): Promise<number> {
        const [result] = await this.chartsUsingDataAppVizQuery(
            projectUuid,
            dataAppVizUuid,
        ).count<{ count: string }[]>({ count: '*' });

        return Number(result.count);
    }

    /** Usage counts for the upgrade confirmation: consumers, and how many pin a version. */
    async getDataAppVizUsageCounts(
        projectUuid: string,
        dataAppVizUuid: string,
    ): Promise<{ chartCount: number; pinnedChartCount: number }> {
        const [result] = await this.chartsUsingDataAppVizQuery(
            projectUuid,
            dataAppVizUuid,
        ).select<{ chart_count: string; pinned_chart_count: string }[]>(
            this.database.raw('count(*) as chart_count'),
            this.database.raw(
                `count(*) filter (where jsonb_exists(latest_version.chart_config, 'dataAppVizVersion')) as pinned_chart_count`,
            ),
        );

        return {
            chartCount: Number(result.chart_count),
            pinnedChartCount: Number(result.pinned_chart_count),
        };
    }

    /**
     * Move every pinned consumer of a data app viz onto `version`, in place on
     * each chart's latest version row so older versions keep their pin for
     * rollback. Unpinned charts already follow the latest version and are left
     * untouched. Returns the number of charts moved.
     */
    async repinChartsUsingDataAppViz(
        projectUuid: string,
        dataAppVizUuid: string,
        version: number,
    ): Promise<number> {
        const pinned = await this.chartsUsingDataAppVizQuery(
            projectUuid,
            dataAppVizUuid,
        )
            .whereRaw(
                "jsonb_exists(latest_version.chart_config, 'dataAppVizVersion')",
            )
            .select<{ saved_queries_version_id: number }[]>(
                'latest_version.saved_queries_version_id',
            );
        if (pinned.length === 0) {
            return 0;
        }
        await this.database(SavedChartVersionsTableName)
            .whereIn(
                'saved_queries_version_id',
                pinned.map((row) => row.saved_queries_version_id),
            )
            .update({
                chart_config: this.database.raw(
                    `jsonb_set(chart_config, '{dataAppVizVersion}', to_jsonb(?::integer), true)`,
                    [version],
                ) as unknown as ChartConfig['config'],
            });

        await this.boltSearchService.indexAsync({
            projectUuid,
            kinds: ['chart'],
            source: 'SavedChartModel.repinChartsUsingDataAppViz',
            rows: pinned.length,
        });

        return pinned.length;
    }

    /**
     * A query over one persisted-SQL child table at each chart's current version,
     * joined to the owning space directly or through its dashboard. Callers add
     * the table-specific `whereIn` + `distinct`.
     */
    private provenanceBaseQuery(
        childTable: string,
        projectUuid: string,
        exploreName: string,
    ) {
        return this.database(childTable)
            .innerJoin(
                SavedChartVersionsTableName,
                `${SavedChartVersionsTableName}.saved_queries_version_id`,
                `${childTable}.saved_queries_version_id`,
            )
            .innerJoin(
                SavedChartsTableName,
                `${SavedChartsTableName}.saved_query_id`,
                `${SavedChartVersionsTableName}.saved_query_id`,
            )
            .leftJoin(
                `${DashboardsTableName} as owner_dash`,
                function ownerDashboardJoin() {
                    this.on(
                        'owner_dash.dashboard_uuid',
                        '=',
                        `${SavedChartsTableName}.dashboard_uuid`,
                    )
                        .andOn(
                            'owner_dash.project_uuid',
                            '=',
                            `${SavedChartsTableName}.project_uuid`,
                        )
                        .andOnNull('owner_dash.deleted_at');
                },
            )
            .joinRaw(
                `INNER JOIN ${SpaceTableName} ON ${SpaceTableName}.space_id = COALESCE(${SavedChartsTableName}.space_id, owner_dash.space_id)`,
            )
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .where(`${SavedChartVersionsTableName}.explore_name`, exploreName)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .whereRaw(
                `${SavedChartVersionsTableName}.saved_queries_version_id = ${latestSavedChartVersionColumnSql(
                    'saved_queries_version_id',
                )}`,
            );
    }

    /**
     * Finds the spaces of saved charts whose current version persists the given
     * custom SQL, scoped to a project + explore. Used to authorize re-running unmodified
     * saved-chart SQL from the ad-hoc query path without granting SQL-authoring
     * scopes. Callers must still check that the returned spaces are viewable.
     *
     * Matching is byte-exact on the persisted raw SQL (plus table binding for
     * custom dimensions and additional metrics, since identical SQL resolves
     * differently against another table).
     */
    async findCustomSqlProvenance(args: {
        projectUuid: string;
        exploreName: string;
        tableCalculationSqls: string[];
        customSqlDimensions: { sql: string; table: string }[];
        additionalMetrics: { sql: string; table: string }[];
    }): Promise<{
        tableCalculations: { sql: string; spaceUuid: string }[];
        customSqlDimensions: {
            sql: string;
            table: string;
            spaceUuid: string;
        }[];
        additionalMetrics: {
            sql: string;
            table: string;
            spaceUuid: string;
        }[];
    }> {
        const {
            projectUuid,
            exploreName,
            tableCalculationSqls,
            customSqlDimensions,
            additionalMetrics,
        } = args;

        const tableCalculations =
            tableCalculationSqls.length === 0
                ? []
                : await this.provenanceBaseQuery(
                      SavedChartTableCalculationTableName,
                      projectUuid,
                      exploreName,
                  )
                      .whereIn(
                          `${SavedChartTableCalculationTableName}.calculation_raw_sql`,
                          tableCalculationSqls,
                      )
                      .distinct(
                          `${SavedChartTableCalculationTableName}.calculation_raw_sql as sql`,
                          `${SpaceTableName}.space_uuid as spaceUuid`,
                      );

        const customSqlDimensionMatches =
            customSqlDimensions.length === 0
                ? []
                : await this.provenanceBaseQuery(
                      SavedChartCustomSqlDimensionsTableName,
                      projectUuid,
                      exploreName,
                  )
                      .whereIn(
                          [
                              `${SavedChartCustomSqlDimensionsTableName}.sql`,
                              `${SavedChartCustomSqlDimensionsTableName}.table`,
                          ],
                          customSqlDimensions.map((d) => [d.sql, d.table]),
                      )
                      .distinct(
                          `${SavedChartCustomSqlDimensionsTableName}.sql as sql`,
                          `${SavedChartCustomSqlDimensionsTableName}.table as table`,
                          `${SpaceTableName}.space_uuid as spaceUuid`,
                      );

        const additionalMetricMatches =
            additionalMetrics.length === 0
                ? []
                : await this.provenanceBaseQuery(
                      SavedChartAdditionalMetricTableName,
                      projectUuid,
                      exploreName,
                  )
                      .whereIn(
                          [
                              `${SavedChartAdditionalMetricTableName}.sql`,
                              `${SavedChartAdditionalMetricTableName}.table`,
                          ],
                          additionalMetrics.map((m) => [m.sql, m.table]),
                      )
                      .distinct(
                          `${SavedChartAdditionalMetricTableName}.sql as sql`,
                          `${SavedChartAdditionalMetricTableName}.table as table`,
                          `${SpaceTableName}.space_uuid as spaceUuid`,
                      );

        return {
            tableCalculations,
            customSqlDimensions: customSqlDimensionMatches,
            additionalMetrics: additionalMetricMatches,
        };
    }

    /**
     * Gets only the persisted custom SQL needed to validate an embedded
     * Explore. The caller authorizes the chart first; this lookup stays scoped
     * to its project and latest version without hydrating the full chart.
     */
    async getCustomSqlProvenanceForChart({
        projectUuid,
        savedChartUuid,
    }: {
        projectUuid: UUID;
        savedChartUuid: UUID;
    }): Promise<{
        exploreName: string;
        tableCalculations: { sql: string }[];
        customSqlDimensions: { sql: string; table: string }[];
        additionalMetrics: { sql: string; table: string }[];
    }> {
        const version = await this.database(SavedChartsTableName)
            .innerJoin(
                SavedChartVersionsTableName,
                `${SavedChartVersionsTableName}.saved_query_id`,
                `${SavedChartsTableName}.saved_query_id`,
            )
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .where(`${SavedChartsTableName}.saved_query_uuid`, savedChartUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .orderBy(`${SavedChartVersionsTableName}.created_at`, 'desc')
            .orderBy(
                `${SavedChartVersionsTableName}.saved_queries_version_id`,
                'desc',
            )
            .first<{
                versionId: number;
                exploreName: string;
            }>({
                versionId: `${SavedChartVersionsTableName}.saved_queries_version_id`,
                exploreName: `${SavedChartVersionsTableName}.explore_name`,
            });

        if (!version) {
            throw new NotFoundError('Saved chart not found');
        }

        const [tableCalculations, customSqlDimensions, additionalMetrics] =
            await Promise.all([
                this.database(SavedChartTableCalculationTableName)
                    .where('saved_queries_version_id', version.versionId)
                    .select<{ sql: string }[]>('calculation_raw_sql as sql'),
                this.database(SavedChartCustomSqlDimensionsTableName)
                    .where('saved_queries_version_id', version.versionId)
                    .select<{ sql: string; table: string }[]>('sql', 'table'),
                this.database(SavedChartAdditionalMetricTableName)
                    .where('saved_queries_version_id', version.versionId)
                    .select<{ sql: string; table: string }[]>('sql', 'table'),
            ]);

        return {
            exploreName: version.exploreName,
            tableCalculations,
            customSqlDimensions,
            additionalMetrics,
        };
    }

    async resolveColorPalette(
        args: {
            projectUuid: string;
            chartUuid?: string;
            dashboardUuid?: string;
            spaceUuid?: string;
        },
        trx?: Knex,
    ): Promise<ResolvedProjectColorPalette> {
        return resolveColorPalette({
            ...args,
            database: trx ?? this.database,
            lightdashConfig: this.lightdashConfig,
        });
    }

    static convertVersionSummary(row: VersionSummaryRow): ChartVersionSummary {
        return {
            agentIdentity: normalizeAgentIdentityClaim(row.agent_identity),
            chartUuid: row.saved_query_uuid,
            versionUuid: row.saved_queries_version_uuid,
            createdAt: row.created_at,
            createdBy: row.user_uuid
                ? {
                      userUuid: row.user_uuid,
                      firstName: row.first_name ?? '',
                      lastName: row.last_name ?? '',
                  }
                : null,
        };
    }

    static convertDbSavedChartAdditionalMetricToAdditionalMetric(
        additionalMetric:
            | DBFilteredAdditionalMetrics
            | DbSavedChartAdditionalMetric,
    ): AdditionalMetric {
        return {
            name: additionalMetric.name,
            label: additionalMetric.label,
            description: additionalMetric.description,
            hidden: additionalMetric.hidden,
            round: additionalMetric.round,
            compact: additionalMetric.compact,
            // format can be a legacy Format enum value or a custom format
            // expression (e.g. '$#,##0.00'), so it must be passed through as-is
            format: additionalMetric.format,
            percentile: additionalMetric.percentile,
            ...(additionalMetric.distinct_keys
                ? {
                      distinctKeys:
                          typeof additionalMetric.distinct_keys === 'string'
                              ? JSON.parse(additionalMetric.distinct_keys)
                              : additionalMetric.distinct_keys,
                  }
                : {}),
            uuid: additionalMetric.uuid,
            sql: additionalMetric.sql,
            table: additionalMetric.table,
            type: additionalMetric.type,
            ...(additionalMetric.generation_type && {
                generationType:
                    additionalMetric.generation_type as 'periodOverPeriod',
            }),
            ...(additionalMetric.base_metric_id && {
                baseMetricId: additionalMetric.base_metric_id,
            }),
            ...(additionalMetric.time_dimension_id && {
                timeDimensionId: additionalMetric.time_dimension_id,
            }),
            ...(additionalMetric.granularity && {
                granularity: additionalMetric.granularity as TimeFrames,
            }),
            ...(additionalMetric.period_offset !== undefined &&
                additionalMetric.period_offset !== null && {
                    periodOffset: additionalMetric.period_offset,
                }),
            ...(additionalMetric.base_dimension_name && {
                baseDimensionName: additionalMetric.base_dimension_name,
            }),
            ...(additionalMetric.base_metric_name && {
                baseMetricName: additionalMetric.base_metric_name,
            }),
            ...(additionalMetric.filters && {
                filters: additionalMetric.filters,
            }),
            ...(additionalMetric.format_options && {
                formatOptions:
                    typeof additionalMetric.format_options === 'string'
                        ? JSON.parse(additionalMetric.format_options)
                        : additionalMetric.format_options,
            }),
        };
    }

    private getVersionSummaryQuery() {
        return this.database(SavedChartVersionsTableName)
            .leftJoin(
                SavedChartsTableName,
                `${SavedChartVersionsTableName}.saved_query_id`,
                `${SavedChartsTableName}.saved_query_id`,
            )
            .leftJoin(
                UserTableName,
                `${SavedChartVersionsTableName}.updated_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .select<VersionSummaryRow[]>(
                `${SavedChartsTableName}.saved_query_uuid`,
                `${SavedChartVersionsTableName}.saved_queries_version_uuid`,
                `${SavedChartVersionsTableName}.created_at`,
                `${SavedChartVersionsTableName}.agent_identity`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
            )
            .orderBy(`${SavedChartVersionsTableName}.created_at`, 'desc');
    }

    async getVersionSummary(
        chartUuid: string,
        versionUuid: string,
    ): Promise<ChartVersionSummary> {
        const chartVersion = await this.getVersionSummaryQuery()
            .where(`${SavedChartsTableName}.saved_query_uuid`, chartUuid)
            .where(
                `${SavedChartVersionsTableName}.saved_queries_version_uuid`,
                versionUuid,
            )
            .first();
        if (chartVersion === undefined) {
            throw new NotFoundError('Chart version not found');
        }
        return SavedChartModel.convertVersionSummary(chartVersion);
    }

    async getLatestVersionSummary(
        chartUuid: string,
    ): Promise<ChartVersionSummary | undefined> {
        const row = await this.getVersionSummaryQuery()
            .where(`${SavedChartsTableName}.saved_query_uuid`, chartUuid)
            .orderBy(`${SavedChartVersionsTableName}.created_at`, 'desc')
            .first();
        return row ? SavedChartModel.convertVersionSummary(row) : undefined;
    }

    async getVersionSummaryAtTimestamp(
        chartUuid: string,
        targetTimestamp: Date,
    ): Promise<ChartVersionSummary | undefined> {
        const row = await this.getVersionSummaryQuery()
            .where(`${SavedChartsTableName}.saved_query_uuid`, chartUuid)
            .where(
                `${SavedChartVersionsTableName}.created_at`,
                '<=',
                targetTimestamp,
            )
            .orderBy(`${SavedChartVersionsTableName}.created_at`, 'desc')
            .orderBy(
                `${SavedChartVersionsTableName}.saved_queries_version_id`,
                'desc',
            )
            .first();
        return row ? SavedChartModel.convertVersionSummary(row) : undefined;
    }

    async getLatestVersionSummaries(
        chartUuid: string,
    ): Promise<ChartVersionSummary[]> {
        const chartVersions = await this.getVersionSummaryQuery()
            .where(`${SavedChartsTableName}.saved_query_uuid`, chartUuid)
            .orderBy(`${SavedChartVersionsTableName}.created_at`, 'asc');

        return chartVersions.map(SavedChartModel.convertVersionSummary);
    }

    async create(
        projectUuid: string,
        userUuid: string,
        data: CreateSavedChart & {
            updatedByUser: UpdatedByUser;
            slug: string;
            forceSlug?: boolean;
        },
        agentIdentity: AgentIdentityClaim | null = null,
        onVersionCreated?: OnContentVersionCreated,
    ): Promise<SavedChartDAO> {
        const newSavedChartUuid = await createSavedChart(
            this.database,
            projectUuid,
            userUuid,
            data,
            agentIdentity,
            onVersionCreated,
        );

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'chart', uuid: newSavedChartUuid }],
            source: 'SavedChartModel.create',
        });

        return this.get(newSavedChartUuid);
    }

    async createVersion(
        savedChartUuid: string,
        data: CreateSavedChartVersion,
        user: SessionUser | undefined,
        tx?: Knex,
        expectedLocation?: SavedChartLocation,
        agentIdentity: AgentIdentityClaim | null = null,
        onVersionCreated?: OnContentVersionCreated,
    ): Promise<SavedChartDAO> {
        const doWork = async (trx: Knex) => {
            const chartQuery = this.getChartMutationQuery(
                trx,
                savedChartUuid,
                expectedLocation,
            ).select(['saved_query_id']);
            if (expectedLocation) {
                chartQuery.forUpdate();
            }
            const [savedChart] = await chartQuery;

            if (!savedChart) {
                if (expectedLocation) {
                    throw new ConflictError(
                        'Chart location changed. Reload the chart and try again.',
                    );
                }
                throw new NotFoundError('Saved chart not found');
            }

            const versionUuid = await createSavedChartVersion(
                trx,
                savedChart.saved_query_id,
                {
                    ...data,
                    updatedByUser: user,
                },
                agentIdentity,
            );

            await trx(SavedChartsTableName)
                .update({
                    last_version_chart_kind: getChartKind(
                        data.chartConfig.type,
                        data.chartConfig.config,
                    ),
                    last_version_updated_at: new Date(),
                    last_version_updated_by_user_uuid: user?.userUuid,
                })
                .where('saved_query_uuid', savedChartUuid)
                .whereNull('deleted_at');
            await onVersionCreated?.(
                trx as Knex.Transaction,
                versionUuid,
                savedChartUuid,
            );
        };

        if (tx) {
            await doWork(tx);
        } else {
            await this.database.transaction(async (trx) => doWork(trx));
        }

        const savedChart = await this.get(
            savedChartUuid,
            undefined,
            undefined,
            tx,
        );

        await this.boltSearchService.index({
            projectUuid: savedChart.projectUuid,
            items: [{ kind: 'chart', uuid: savedChartUuid }],
            source: 'SavedChartModel.createVersion',
            trx: tx,
        });

        return savedChart;
    }

    private getChartMutationQuery(
        database: Knex,
        savedChartUuid: string,
        expectedLocation?: SavedChartLocation,
    ) {
        const query = database(SavedChartsTableName)
            .where('saved_query_uuid', savedChartUuid)
            .whereNull('deleted_at');
        if (!expectedLocation) {
            return query;
        }

        query
            .where('project_uuid', expectedLocation.projectUuid)
            .where('dashboard_uuid', expectedLocation.dashboardUuid);
        if (expectedLocation.dashboardUuid !== null) {
            return query.whereNull('space_id');
        }
        return query.where(
            'space_id',
            database(SpaceTableName)
                .select('space_id')
                .where('space_uuid', expectedLocation.spaceUuid),
        );
    }

    private async updateChart(
        database: Knex,
        savedChartUuid: string,
        data: UpdateSavedChart,
        source: string,
        expectedLocation?: SavedChartLocation,
    ): Promise<void> {
        const savedChart = await database(SavedChartsTableName)
            .select(`${SavedChartsTableName}.project_uuid`)
            .where(`${SavedChartsTableName}.saved_query_uuid`, savedChartUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .first();
        if (!savedChart) {
            throw new NotFoundError('Saved chart not found');
        }

        let targetSpaceId: number | undefined;
        if (data.spaceUuid !== undefined) {
            const space = await database(SpaceTableName)
                .innerJoin(
                    ProjectTableName,
                    `${ProjectTableName}.project_id`,
                    `${SpaceTableName}.project_id`,
                )
                .select(`${SpaceTableName}.space_id`)
                .where(`${SpaceTableName}.space_uuid`, data.spaceUuid)
                .where(
                    `${ProjectTableName}.project_uuid`,
                    savedChart.project_uuid,
                )
                .first();
            if (!space) {
                throw new NotFoundError('Space not found');
            }
            targetSpaceId = space.space_id;
        }

        const updatedRows = await this.getChartMutationQuery(
            database,
            savedChartUuid,
            expectedLocation,
        ).update({
            name: data.name,
            description: data.description,
            project_uuid: savedChart.project_uuid,
            space_id: targetSpaceId,
            dashboard_uuid: data.spaceUuid ? null : undefined, // remove dashboard_uuid when moving chart to space
            color_palette_uuid: data.colorPaletteUuid,
        });
        if (expectedLocation && updatedRows !== 1) {
            throw new ConflictError(
                'Chart location changed. Reload the chart and try again.',
            );
        }

        await this.boltSearchService.index({
            projectUuid: savedChart.project_uuid,
            items: [{ kind: 'chart', uuid: savedChartUuid }],
            source,
            trx: database,
        });
    }

    async update(
        savedChartUuid: string,
        data: UpdateSavedChart,
        expectedLocation?: SavedChartLocation,
    ): Promise<SavedChartDAO> {
        await this.updateChart(
            this.database,
            savedChartUuid,
            data,
            'SavedChartModel.update',
            expectedLocation,
        );
        return this.get(savedChartUuid);
    }

    async updateInTransaction(
        savedChartUuid: string,
        data: UpdateSavedChart,
        transaction: Knex.Transaction,
    ): Promise<void> {
        await this.updateChart(
            transaction,
            savedChartUuid,
            data,
            'SavedChartModel.updateInTransaction',
        );
    }

    async renameSlug(
        {
            projectUuid,
            savedChartUuid,
            from,
            to,
        }: {
            projectUuid: string;
            savedChartUuid: string;
            from: string;
            to: string;
        },
        transaction?: Knex.Transaction,
    ): Promise<void> {
        const rename = async (trx: Knex) => {
            const slugsToLock = [...new Set([from, to])].sort();
            for (const slug of slugsToLock) {
                // eslint-disable-next-line no-await-in-loop
                await acquireProjectSlugLock(trx, projectUuid, slug);
            }

            const sourceOwner = await getSavedChartSlugOwner(
                trx,
                projectUuid,
                from,
            );
            if (
                !sourceOwner ||
                sourceOwner.deleted_at ||
                sourceOwner.saved_query_uuid !== savedChartUuid
            ) {
                throw new NotFoundError(`Chart slug "${from}" not found`);
            }

            const chart = await trx(SavedChartsTableName)
                .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
                .where(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    savedChartUuid,
                )
                .whereNull(`${SavedChartsTableName}.deleted_at`)
                .select(`${SavedChartsTableName}.slug`)
                .first();
            if (!chart) {
                throw new NotFoundError(`Chart slug "${from}" not found`);
            }

            if (chart.slug === to) {
                return;
            }

            if (chart.slug !== from) {
                throw new ConflictError(
                    `Chart slug "${from}" is a historical alias. Use the current slug "${chart.slug}" as the source`,
                );
            }

            const targetOwner = await getSavedChartSlugOwner(
                trx,
                projectUuid,
                to,
            );
            if (
                targetOwner &&
                targetOwner.saved_query_uuid !== savedChartUuid
            ) {
                throw new ConflictError(
                    `Chart slug "${to}" is already in use in this project`,
                );
            }

            const targetIsAlias = targetOwner !== undefined;
            if (targetIsAlias) {
                await trx(SavedChartSlugMappingsTableName)
                    .where('project_uuid', projectUuid)
                    .where('saved_query_uuid', savedChartUuid)
                    .where('slug', to)
                    .delete();
            }

            if (chart.slug.length <= MAX_SLUG_ALIAS_LENGTH) {
                await trx(SavedChartSlugMappingsTableName).insert({
                    project_uuid: projectUuid,
                    saved_query_uuid: savedChartUuid,
                    slug: chart.slug,
                });
            }

            const updated = await trx(SavedChartsTableName)
                .where('project_uuid', projectUuid)
                .where('saved_query_uuid', savedChartUuid)
                .where('slug', chart.slug)
                .whereNull('deleted_at')
                .update({ slug: to });
            if (updated !== 1) {
                throw new ConflictError(
                    `Chart slug "${chart.slug}" changed while it was being renamed`,
                );
            }
        };

        if (transaction) {
            await rename(transaction);
        } else {
            await this.database.transaction(rename);
        }

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'chart', uuid: savedChartUuid }],
            source: 'SavedChartModel.renameSlug',
            trx: transaction,
        });
    }

    async updateMultiple(
        projectUuid: string,
        data: UpdateMultipleSavedChart[],
    ): Promise<SavedChartDAO[]> {
        await this.database.transaction(async (trx) => {
            const promises = data.map(async (savedChart) => {
                const space = await trx(SpaceTableName)
                    .select(`${SpaceTableName}.space_id`)
                    .innerJoin(
                        ProjectTableName,
                        `${ProjectTableName}.project_id`,
                        `${SpaceTableName}.project_id`,
                    )
                    .where(`${SpaceTableName}.space_uuid`, savedChart.spaceUuid)
                    .where(`${ProjectTableName}.project_uuid`, projectUuid)
                    .first();

                if (!space) {
                    throw new NotFoundError('Space not found');
                }

                const updateCount = await trx(SavedChartsTableName)
                    .update({
                        name: savedChart.name,
                        description: savedChart.description,
                        project_uuid: projectUuid,
                        space_id: space.space_id,
                    })
                    .where('saved_query_uuid', savedChart.uuid)
                    .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
                    .whereNotNull(`${SavedChartsTableName}.space_id`)
                    .whereNull('deleted_at');

                if (updateCount !== 1) {
                    throw new NotFoundError('Saved query not found');
                }
            });
            await Promise.all(promises);
        });

        await this.boltSearchService.index({
            projectUuid,
            items: data.map((savedChart) => ({
                kind: 'chart' as const,
                uuid: savedChart.uuid,
            })),
            source: 'SavedChartModel.updateMultiple',
        });

        return Promise.all(
            data.map(async (savedChart) =>
                this.get(savedChart.uuid, undefined, { projectUuid }),
            ),
        );
    }

    async permanentDelete(
        savedChartUuid: string,
        options?: SavedChartDeleteOptions,
    ): Promise<SavedChartDAO> {
        const savedChart = await this.get(savedChartUuid, undefined, {
            deleted: options?.deleted ?? 'any',
            projectUuid: options?.projectUuid,
            uuidOnly: true,
        });
        const deleteQuery = this.database(SavedChartsTableName)
            .delete()
            .where('saved_query_uuid', savedChart.uuid);
        if (options?.projectUuid) {
            void deleteQuery.where('project_uuid', options.projectUuid);
        }
        if (options?.deleted === true) {
            void deleteQuery.whereNotNull('deleted_at');
        } else if (options?.deleted === false) {
            void deleteQuery.whereNull('deleted_at');
        }
        const deletedCount = await deleteQuery;
        if (deletedCount !== 1) {
            throw new NotFoundError('Saved query not found');
        }
        await dismissOpenContentDrafts(this.database, 'chart', [
            savedChart.uuid,
        ]);
        await cancelPendingContentReviewRequests(
            this.database,
            ContentReviewContentType.CHART,
            [savedChart.uuid],
        );

        await this.boltSearchService.index({
            projectUuid: savedChart.projectUuid,
            items: [{ kind: 'chart', uuid: savedChart.uuid }],
            source: 'SavedChartModel.permanentDelete',
        });

        return savedChart;
    }

    async softDelete(
        savedChartUuid: string,
        userUuid: string,
        options?: { projectUuid?: string },
    ): Promise<SavedChartDAO> {
        const savedChart = await this.get(savedChartUuid, undefined, {
            projectUuid: options?.projectUuid,
            uuidOnly: true,
        });
        const updateQuery = this.database(SavedChartsTableName)
            .update({
                deleted_at: new Date(),
                deleted_by_user_uuid: userUuid,
            })
            .where('saved_query_uuid', savedChart.uuid)
            .whereNull('deleted_at');
        if (options?.projectUuid) {
            void updateQuery.where('project_uuid', options.projectUuid);
        }
        const updateCount = await updateQuery;
        if (updateCount !== 1) {
            throw new NotFoundError('Saved query not found');
        }
        await dismissOpenContentDrafts(this.database, 'chart', [
            savedChart.uuid,
        ]);
        await cancelPendingContentReviewRequests(
            this.database,
            ContentReviewContentType.CHART,
            [savedChart.uuid],
        );
        return savedChart;
    }

    async getChartSummariesForFieldId(projectUuid: string, fieldId: string) {
        return wrapSentryTransaction(
            'SavedChartModel.getChartSummariesForFieldId',
            { project_uuid: projectUuid, field_id: fieldId },
            async () =>
                this.getChartSummaryQuery()
                    .innerJoin(
                        SavedChartVersionsTableName,
                        `${SavedChartsTableName}.saved_query_id`,
                        `${SavedChartVersionsTableName}.saved_query_id`,
                    )
                    .innerJoin(
                        SavedChartVersionFieldsTableName,
                        `${SavedChartVersionsTableName}.saved_queries_version_id`,
                        `${SavedChartVersionFieldsTableName}.saved_queries_version_id`,
                    )
                    .where(`${SavedChartVersionFieldsTableName}.name`, fieldId)
                    .where(
                        `${SavedChartVersionsTableName}.saved_queries_version_id`,
                        this.database.raw(`(select saved_queries_version_id
                    from ${SavedChartVersionsTableName}
                    where ${SavedChartsTableName}.saved_query_id = ${SavedChartVersionsTableName}.saved_query_id
                    order by ${SavedChartVersionsTableName}.created_at desc
                    limit 1)`),
                    )
                    .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
                    .orderBy(`${SavedChartsTableName}.views_count`, 'desc'),
        );
    }

    /**
     * Non-deleted saved charts on this explore, or only those using one of
     * its fields, with the dashboards that show or hold them.
     */
    async getContentOnExplore(
        projectUuid: string,
        exploreName: string,
        fieldId: string | null,
    ): Promise<{
        charts: { uuid: string; name: string; spaceUuid: string }[];
        dashboards: { uuid: string; name: string; spaceUuid: string }[];
    }> {
        const chartsQuery = this.database
            .from(this.getLatestChartVersions(projectUuid))
            .innerJoin(
                `${SavedChartVersionsTableName} as v`,
                'v.saved_queries_version_id',
                'latest_versions.max',
            )
            .innerJoin(
                `${SavedChartsTableName} as sq`,
                'sq.saved_query_id',
                'latest_versions.saved_query_id',
            )
            // A chart saved in a dashboard takes the dashboard's space
            .leftJoin(
                `${DashboardsTableName} as cd`,
                'cd.dashboard_uuid',
                'sq.dashboard_uuid',
            )
            .innerJoin(
                `${SpaceTableName} as s`,
                's.space_id',
                this.database.raw('COALESCE(sq.space_id, cd.space_id)'),
            )
            .where('v.explore_name', exploreName)
            .distinct<
                { id: number; uuid: string; name: string; spaceUuid: string }[]
            >({
                id: 'sq.saved_query_id',
                uuid: 'sq.saved_query_uuid',
                name: 'sq.name',
                spaceUuid: 's.space_uuid',
            })
            .orderBy('sq.name');
        if (fieldId !== null) {
            void chartsQuery.whereExists(
                this.database
                    .from(`${SavedChartVersionFieldsTableName} as f`)
                    .whereRaw(
                        'f.saved_queries_version_id = v.saved_queries_version_id',
                    )
                    .where('f.name', fieldId),
            );
        }
        const charts = await chartsQuery;
        if (charts.length === 0) {
            return { charts: [], dashboards: [] };
        }
        const chartIds = charts.map(({ id }) => id);
        const dashboards = await this.database
            .from(`${DashboardsTableName} as d`)
            .whereNull('d.deleted_at')
            .where((where) => {
                void where
                    .whereIn(
                        'd.dashboard_uuid',
                        this.database
                            .from(SavedChartsTableName)
                            .whereIn('saved_query_id', chartIds)
                            .whereNotNull('dashboard_uuid')
                            .select('dashboard_uuid'),
                    )
                    .orWhereIn(
                        'd.dashboard_id',
                        this.database
                            .from(`${DashboardTileChartTableName} as dtc`)
                            .innerJoin(
                                `${DashboardVersionsTableName} as dv`,
                                'dv.dashboard_version_id',
                                'dtc.dashboard_version_id',
                            )
                            .whereIn('dtc.saved_chart_id', chartIds)
                            .whereRaw(
                                `dv.dashboard_version_id = (SELECT MAX(latest.dashboard_version_id) FROM ${DashboardVersionsTableName} latest WHERE latest.dashboard_id = dv.dashboard_id)`,
                            )
                            .select('dv.dashboard_id'),
                    );
            })
            .innerJoin(`${SpaceTableName} as s`, 's.space_id', 'd.space_id')
            .select<{ uuid: string; name: string; spaceUuid: string }[]>({
                uuid: 'd.dashboard_uuid',
                name: 'd.name',
                spaceUuid: 's.space_uuid',
            })
            .orderBy('d.name');
        return {
            charts: charts.map(({ uuid, name, spaceUuid }) => ({
                uuid,
                name,
                spaceUuid,
            })),
            dashboards,
        };
    }

    /** Non-deleted saved charts on any of these explores, each counted once. */
    async getChartCountForExplores(
        projectUuid: string,
        exploreNames: string[],
    ): Promise<number> {
        if (exploreNames.length === 0) {
            return 0;
        }
        const [{ count }] = await this.database
            .countDistinct<{ count: string }[]>({
                count: 'latest_versions.saved_query_id',
            })
            .from(this.getLatestChartVersions(projectUuid))
            .innerJoin(
                SavedChartVersionsTableName,
                `${SavedChartVersionsTableName}.saved_queries_version_id`,
                'latest_versions.max',
            )
            .whereIn(
                `${SavedChartVersionsTableName}.explore_name`,
                exploreNames,
            );
        return Number(count);
    }

    async getChartCountPerField(projectUuid: string, fieldIds: string[]) {
        const results = await this.database
            .select({
                fieldId: `${SavedChartVersionFieldsTableName}.name`,
            })
            .count<{ fieldId: string; count: BigInt }[]>(
                `latest_versions.saved_query_id`,
            )
            .from(SavedChartVersionFieldsTableName)
            .innerJoin(
                this.getLatestChartVersions(projectUuid),
                `${SavedChartVersionFieldsTableName}.saved_queries_version_id`,
                'latest_versions.max',
            )
            .whereIn(`${SavedChartVersionFieldsTableName}.name`, fieldIds)
            .groupBy(`${SavedChartVersionFieldsTableName}.name`);

        return results.map(({ fieldId, count }) => ({
            fieldId,
            count: Number(count), // Count returns by default as BigInt, so we need to cast to number
        }));
    }

    /** The latest version of each non-deleted chart in the project. */
    private getLatestChartVersions(projectUuid: string) {
        const relevantCharts = this.database
            .select(`${SavedChartsTableName}.saved_query_id`)
            .distinct()
            .from(SavedChartsTableName)
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SavedChartsTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .joinRaw(
                `INNER JOIN ${SpaceTableName} ON ${SpaceTableName}.space_id = COALESCE(${SavedChartsTableName}.space_id, ${DashboardsTableName}.space_id) AND ${SpaceTableName}.deleted_at IS NULL`,
            )
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`);

        return this.database
            .select('saved_query_id')
            .max('saved_queries_version_id')
            .from(SavedChartVersionsTableName)
            .whereIn('saved_query_id', relevantCharts)
            .groupBy('saved_query_id')
            .as('latest_versions');
    }

    /**
     * Exact blast-radius for a semantic-layer field before it is removed/renamed.
     * Deterministic joins over the field-reference tables (no fuzzy search):
     * direct charts, dashboards embedding them, dashboard filters targeting the
     * field, metric-on-metric dependents, and scheduled deliveries/alerts.
     *
     * Mirrors getChartSummariesForFieldId's latest-version rule so counts match
     * the live app. Does NOT detect silent value-drift (same id, changed SQL).
     */
    async analyzeFieldImpact(
        projectUuid: string,
        fieldId: string,
    ): Promise<FieldImpactReport> {
        return wrapSentryTransaction(
            'SavedChartModel.analyzeFieldImpact',
            { project_uuid: projectUuid, field_id: fieldId },
            async () => {
                // fieldId comes from the AI agent's tool args; constrain it to
                // the expected `<table>_<field>` shape (alphanumeric + underscore)
                // before it reaches the raw query predicates below. Those are
                // already parameterized, so this is defense-in-depth.
                if (!/^[a-z0-9_]+$/i.test(fieldId)) {
                    throw new ParameterError(
                        `Invalid fieldId "${fieldId}": expected alphanumeric characters and underscores only.`,
                    );
                }

                const charts = await this.database
                    .with('latest_chart_versions', (qb) =>
                        qb
                            .from(SavedChartVersionsTableName)
                            .select('saved_query_id')
                            .max('saved_queries_version_id as vid')
                            .groupBy('saved_query_id'),
                    )
                    .from(`${SavedChartVersionFieldsTableName} as f`)
                    .innerJoin(
                        'latest_chart_versions as lcv',
                        'lcv.vid',
                        'f.saved_queries_version_id',
                    )
                    .innerJoin(
                        `${SavedChartsTableName} as sq`,
                        'sq.saved_query_id',
                        'lcv.saved_query_id',
                    )
                    .leftJoin(
                        `${DashboardsTableName} as owner_dash`,
                        function ownerDashJoin() {
                            this.on(
                                'owner_dash.dashboard_uuid',
                                '=',
                                'sq.dashboard_uuid',
                            ).andOnNull('owner_dash.deleted_at');
                        },
                    )
                    .joinRaw(
                        `INNER JOIN ${SpaceTableName} AS s ON s.space_id = COALESCE(sq.space_id, owner_dash.space_id) AND s.deleted_at IS NULL`,
                    )
                    .where('sq.project_uuid', projectUuid)
                    .where('f.name', fieldId)
                    .whereNull('sq.deleted_at')
                    .select<FieldImpactReport['charts']>({
                        uuid: 'sq.saved_query_uuid',
                        name: 'sq.name',
                        fieldType: 'f.field_type',
                        viewsCount: 'sq.views_count',
                        spaceUuid: 's.space_uuid',
                        spaceName: 's.name',
                        dashboardUuid: 'sq.dashboard_uuid',
                        dashboardName: 'owner_dash.name',
                    })
                    .orderBy('sq.views_count', 'desc');

                const chartUuids = charts.map((c) => c.uuid);

                const dashboardsEmbedding = chartUuids.length
                    ? this.database
                          .with('latest_dash_versions', (qb) =>
                              qb
                                  .from(DashboardVersionsTableName)
                                  .select('dashboard_id')
                                  .max('dashboard_version_id as vid')
                                  .groupBy('dashboard_id'),
                          )
                          .from(`${DashboardTileChartTableName} as dtc`)
                          .innerJoin(
                              'latest_dash_versions as ldv',
                              'ldv.vid',
                              'dtc.dashboard_version_id',
                          )
                          .innerJoin(
                              `${DashboardsTableName} as d`,
                              function nonDeletedDashboard() {
                                  this.on(
                                      'd.dashboard_id',
                                      '=',
                                      'ldv.dashboard_id',
                                  ).andOnNull('d.deleted_at');
                              },
                          )
                          .innerJoin(
                              `${SavedChartsTableName} as sq`,
                              function nonDeletedChart() {
                                  this.on(
                                      'sq.saved_query_id',
                                      '=',
                                      'dtc.saved_chart_id',
                                  ).andOnNull('sq.deleted_at');
                              },
                          )
                          .whereIn('sq.saved_query_uuid', chartUuids)
                          .distinct<FieldImpactReport['dashboards']>({
                              uuid: 'd.dashboard_uuid',
                              name: 'd.name',
                              viaChartName: 'sq.name',
                          })
                          .orderBy('d.name')
                    : Promise.resolve([]);

                // Dashboard filters can target the field even with no chart using it.
                // Filters live in dashboard_views.filters (one row per saved view of a
                // version), not dashboard_versions.config. Match the latest version of
                // each dashboard and test target.fieldId exactly via a jsonpath over the
                // dimensions/metrics/tableCalculations arrays (not a fuzzy text LIKE).
                const dashboardFilterTargets = this.database
                    .with('latest_dash_versions', (qb) =>
                        qb
                            .from(DashboardVersionsTableName)
                            .select('dashboard_id')
                            .max('dashboard_version_id as vid')
                            .groupBy('dashboard_id'),
                    )
                    .from(`${DashboardVersionsTableName} as dv`)
                    .innerJoin(
                        'latest_dash_versions as ldv',
                        'ldv.vid',
                        'dv.dashboard_version_id',
                    )
                    .innerJoin(
                        `${DashboardViewsTableName} as dvw`,
                        'dvw.dashboard_version_id',
                        'dv.dashboard_version_id',
                    )
                    .innerJoin(
                        `${DashboardsTableName} as d`,
                        function nonDeletedDashboard() {
                            this.on(
                                'd.dashboard_id',
                                '=',
                                'dv.dashboard_id',
                            ).andOnNull('d.deleted_at');
                        },
                    )
                    .joinRaw(
                        `INNER JOIN ${SpaceTableName} AS s ON s.space_id = d.space_id AND s.deleted_at IS NULL`,
                    )
                    .innerJoin(
                        `${ProjectTableName} as p`,
                        'p.project_id',
                        's.project_id',
                    )
                    .where('p.project_uuid', projectUuid)
                    .whereRaw(
                        // The jsonpath filter operator '?' must be escaped as '\\?'
                        // so knex does not treat it as a bind placeholder.
                        `jsonb_path_exists(dvw.filters, '$.*[*].target.fieldId \\? (@ == $fid)', jsonb_build_object('fid', ?::text))`,
                        [fieldId],
                    )
                    .distinct<FieldImpactReport['dashboardFilterTargets']>({
                        uuid: 'd.dashboard_uuid',
                        name: 'd.name',
                    });

                // Metrics built on this metric break too, with no chart between them.
                const metricTreeDependents = this.database
                    .from(`${CatalogTableName} as cs_src`)
                    .innerJoin(
                        `${MetricsTreeEdgesTableName} as e`,
                        'e.source_metric_catalog_search_uuid',
                        'cs_src.catalog_search_uuid',
                    )
                    .innerJoin(
                        `${CatalogTableName} as cs_dep`,
                        'cs_dep.catalog_search_uuid',
                        'e.target_metric_catalog_search_uuid',
                    )
                    .where('cs_src.project_uuid', projectUuid)
                    .whereRaw(`(cs_src.table_name || '_' || cs_src.name) = ?`, [
                        fieldId,
                    ])
                    .select<{ tableName: string; name: string }[]>({
                        tableName: 'cs_dep.table_name',
                        name: 'cs_dep.name',
                    });

                const [dashboards, filterTargets, dependentsRaw] =
                    await Promise.all([
                        dashboardsEmbedding,
                        dashboardFilterTargets,
                        metricTreeDependents,
                    ]);

                // fieldId reconstructed in JS to keep the select typed (no raw concat).
                const dependents: FieldImpactReport['metricTreeDependents'] =
                    dependentsRaw.map((d) => ({
                        fieldId: `${d.tableName}_${d.name}`,
                        tableName: d.tableName,
                        name: d.name,
                    }));

                const dashboardUuids = [
                    ...new Set([
                        ...dashboards.map((d) => d.uuid),
                        ...filterTargets.map((d) => d.uuid),
                    ]),
                ];

                const scheduledDeliveries =
                    chartUuids.length || dashboardUuids.length
                        ? await this.database
                              .from(SchedulerTableName)
                              .whereNull('deleted_at')
                              .where((qb) => {
                                  if (chartUuids.length) {
                                      void qb.orWhereIn(
                                          'saved_chart_uuid',
                                          chartUuids,
                                      );
                                  }
                                  if (dashboardUuids.length) {
                                      void qb.orWhereIn(
                                          'dashboard_uuid',
                                          dashboardUuids,
                                      );
                                  }
                              })
                              .select<FieldImpactReport['scheduledDeliveries']>(
                                  {
                                      name: 'name',
                                      savedChartUuid: 'saved_chart_uuid',
                                      dashboardUuid: 'dashboard_uuid',
                                  },
                              )
                        : [];

                const summary: FieldImpactReport['summary'] = {
                    charts: charts.length,
                    dashboards: dashboardUuids.length,
                    dashboardFilterTargets: filterTargets.length,
                    metricTreeDependents: dependents.length,
                    scheduledDeliveries: scheduledDeliveries.length,
                };

                const isBreaking =
                    charts.length + dependents.length + filterTargets.length >
                    0;

                return {
                    projectUuid,
                    fieldId,
                    fieldType: charts[0]?.fieldType ?? null,
                    severity: isBreaking
                        ? FieldImpactSeverity.Breaking
                        : FieldImpactSeverity.Safe,
                    summary,
                    charts,
                    dashboards,
                    dashboardFilterTargets: filterTargets,
                    metricTreeDependents: dependents,
                    scheduledDeliveries,
                };
            },
        );
    }

    /**
     * Finds candidate chart ids via two single-column index probes instead of
     * a `uuid = ? OR slug = ?` filter, which can degrade to a seq scan under
     * stale statistics. Returns all matches; the outer ORDER BY picks the winner.
     */
    private buildChartLookupCte(
        queryBuilder: Knex.QueryBuilder,
        savedChartUuidOrSlug: string,
        options?: { deleted?: boolean | 'any'; projectUuid?: string },
    ): void {
        const buildProbe = () => {
            const lookupQuery = this.database(SavedChartsTableName).select(
                `${SavedChartsTableName}.saved_query_id`,
            );

            if (options?.deleted === 'any') {
                // No filter — match regardless of deleted status
            } else if (options?.deleted) {
                void lookupQuery.whereNotNull(
                    `${SavedChartsTableName}.deleted_at`,
                );
            } else {
                void lookupQuery.whereNull(
                    `${SavedChartsTableName}.deleted_at`,
                );
            }

            if (options?.projectUuid) {
                void lookupQuery.where(
                    `${SavedChartsTableName}.project_uuid`,
                    options.projectUuid,
                );
            }

            return lookupQuery;
        };

        const lookupByUuid = buildProbe().where(
            `${SavedChartsTableName}.saved_query_uuid`,
            savedChartUuidOrSlug,
        );

        // Fallback for uuid-shaped canonical slugs
        const lookupByCanonicalSlug = buildProbe().where(
            `${SavedChartsTableName}.slug`,
            savedChartUuidOrSlug,
        );

        // Fallback for uuid-shaped historical slugs
        const lookupByHistoricalSlug = buildProbe()
            .innerJoin(
                SavedChartSlugMappingsTableName,
                `${SavedChartSlugMappingsTableName}.saved_query_uuid`,
                `${SavedChartsTableName}.saved_query_uuid`,
            )
            .where(
                `${SavedChartSlugMappingsTableName}.slug`,
                savedChartUuidOrSlug,
            );

        void queryBuilder.unionAll(
            [lookupByUuid, lookupByCanonicalSlug, lookupByHistoricalSlug],
            true,
        );
    }

    private applyChartSlugFilter(
        queryBuilder: Knex.QueryBuilder,
        slugs: string[],
    ): void {
        void queryBuilder.where((slugQuery) => {
            void slugQuery
                .whereIn(`${SavedChartsTableName}.slug`, slugs)
                .orWhereExists(
                    this.database(SavedChartSlugMappingsTableName)
                        .select(this.database.raw('1'))
                        .whereRaw(
                            `${SavedChartSlugMappingsTableName}.saved_query_uuid = ${SavedChartsTableName}.saved_query_uuid`,
                        )
                        .whereIn(
                            `${SavedChartSlugMappingsTableName}.slug`,
                            slugs,
                        ),
                );
        });
    }

    // Shared by get() and the batched similarity loader.
    private static buildMetricQuery(
        version: SavedChartVersionQueryRow,
        {
            fields,
            sorts,
            tableCalculations,
            additionalMetricsRows,
            customBinDimensionsRows,
            customSqlDimensionsRows,
        }: SavedChartVersionRows,
    ): MetricQuery {
        // Filters out "null" fields
        const additionalMetricsFiltered: DBFilteredAdditionalMetrics[] =
            additionalMetricsRows.map(
                (addMetric) =>
                    Object.fromEntries(
                        Object.entries(addMetric).filter(
                            ([_, value]) => value !== null,
                        ),
                    ) as DBFilteredAdditionalMetrics,
            );

        const additionalMetrics: AdditionalMetric[] =
            additionalMetricsFiltered.map(
                SavedChartModel.convertDbSavedChartAdditionalMetricToAdditionalMetric,
            );

        const [dimensions, metrics]: [string[], string[]] = fields.reduce<
            [string[], string[]]
        >(
            (result, field) => {
                result[
                    field.field_type === DBFieldTypes.DIMENSION ? 0 : 1
                ].push(field.name);
                return result;
            },
            [[], []],
        );

        return {
            exploreName: version.explore_name,
            dimensions,
            metrics,
            filters: version.filters,
            sorts: sorts.map<SortField>((sort) => ({
                fieldId: sort.field_name,
                descending: sort.descending,
                nullsFirst: sort.nulls_first ?? undefined,
                ...(sort.pivot_values && {
                    pivotValues: sort.pivot_values,
                }),
            })),
            limit: version.row_limit,
            metricOverrides: version.metric_overrides || undefined,
            dimensionOverrides: version.dimension_overrides || undefined,
            tableCalculations: tableCalculations.map(
                (tableCalculation) =>
                    ({
                        name: tableCalculation.name,
                        displayName: tableCalculation.display_name,
                        sql: tableCalculation.calculation_raw_sql || undefined,
                        format: tableCalculation.format || undefined,
                        type: tableCalculation.type || undefined,
                        template: tableCalculation.template || undefined,
                        formula: tableCalculation.formula || undefined,
                        totalMode: tableCalculation.total_mode || undefined,
                    }) as TableCalculation,
            ),
            additionalMetrics,
            customDimensions: [
                ...(customBinDimensionsRows || []).map<CustomBinDimension>(
                    (cd) => {
                        const base = {
                            id: cd.id,
                            name: cd.name,
                            type: CustomDimensionType.BIN as const,
                            dimensionId: cd.dimension_id,
                            table: cd.table,
                        };
                        switch (cd.bin_type) {
                            case BinType.FIXED_NUMBER:
                                return {
                                    ...base,
                                    binType: BinType.FIXED_NUMBER,
                                    binNumber: cd.bin_number || 1,
                                };
                            case BinType.FIXED_WIDTH:
                                return {
                                    ...base,
                                    binType: BinType.FIXED_WIDTH,
                                    binWidth: cd.bin_width || 1,
                                };
                            case BinType.CUSTOM_RANGE:
                                return {
                                    ...base,
                                    binType: BinType.CUSTOM_RANGE,
                                    customRange: cd.custom_range || [],
                                };
                            case BinType.CUSTOM_GROUP:
                                return {
                                    ...base,
                                    binType: BinType.CUSTOM_GROUP,
                                    customGroups: cd.custom_groups || [],
                                };
                            default:
                                throw new Error(
                                    `Unknown bin type "${cd.bin_type}" for custom dimension "${cd.name}"`,
                                );
                        }
                    },
                ),
                ...(customSqlDimensionsRows || []).map<CustomSqlDimension>(
                    (cd) => ({
                        id: cd.id,
                        name: cd.name,
                        type: CustomDimensionType.SQL,
                        table: cd.table,
                        sql: cd.sql,
                        dimensionType: cd.dimension_type,
                    }),
                ),
            ],
            timezone: version.timezone || undefined,
        };
    }

    async get(
        savedChartUuidOrSlug: string,
        versionUuid?: string,
        options?: {
            deleted?: boolean | 'any';
            projectUuid?: string;
            uuidOnly?: boolean;
        },
        trx?: Knex,
    ): Promise<SavedChartDAO> {
        const database = trx ?? this.database;
        return traceSpan(
            {
                op: 'SavedChartModel.get',
                name: 'SavedChartModel.get',
            },
            async () => {
                const isUuid = isValidUuid(savedChartUuidOrSlug);
                if (options?.uuidOnly && !isUuid) {
                    throw new NotFoundError('Saved query not found');
                }

                const chartQuery = database
                    .from<DbSavedChartDetails>(SavedChartsTableName)
                    .leftJoin(
                        DashboardsTableName,
                        `${DashboardsTableName}.dashboard_uuid`,
                        `${SavedChartsTableName}.dashboard_uuid`,
                    )
                    .joinRaw(
                        `INNER JOIN ${SpaceTableName} ON ${SpaceTableName}.space_id = COALESCE(${SavedChartsTableName}.space_id, ${DashboardsTableName}.space_id)`,
                    )
                    .innerJoin(
                        ProjectTableName,
                        `${SpaceTableName}.project_id`,
                        `${ProjectTableName}.project_id`,
                    )
                    .innerJoin(
                        OrganizationTableName,
                        `${OrganizationTableName}.organization_id`,
                        `${ProjectTableName}.organization_id`,
                    )
                    // Lateral fetches only the target version per chart
                    .joinRaw(
                        versionUuid
                            ? `CROSS JOIN LATERAL (
                                SELECT * FROM ${SavedChartVersionsTableName}
                                WHERE ${SavedChartVersionsTableName}.saved_query_id = ${SavedChartsTableName}.saved_query_id
                                AND ${SavedChartVersionsTableName}.saved_queries_version_uuid = ?
                                LIMIT 1
                            ) AS ${SavedChartVersionsTableName}`
                            : `CROSS JOIN LATERAL (
                                SELECT * FROM ${SavedChartVersionsTableName}
                                WHERE ${SavedChartVersionsTableName}.saved_query_id = ${SavedChartsTableName}.saved_query_id
                                ORDER BY ${SavedChartVersionsTableName}.created_at DESC, ${SavedChartVersionsTableName}.saved_queries_version_id DESC
                                LIMIT 1
                            ) AS ${SavedChartVersionsTableName}`,
                        versionUuid ? [versionUuid] : [],
                    )
                    .leftJoin(
                        UserTableName,
                        'saved_queries_versions.updated_by_user_uuid',
                        `${UserTableName}.user_uuid`,
                    )
                    .leftJoin(
                        PinnedChartTableName,
                        `${PinnedChartTableName}.saved_chart_uuid`,
                        `${SavedChartsTableName}.saved_query_uuid`,
                    )
                    .leftJoin(
                        PinnedListTableName,
                        `${PinnedListTableName}.pinned_list_uuid`,
                        `${PinnedChartTableName}.pinned_list_uuid`,
                    )
                    // Join for deleted_by user info
                    .leftJoin(
                        `${UserTableName} as deleted_by_user`,
                        `${SavedChartsTableName}.deleted_by_user_uuid`,
                        'deleted_by_user.user_uuid',
                    )
                    .select<
                        (DbSavedChartDetails & {
                            content_created_at: Date;
                            project_name: string;
                            project_type: SavedChartDAO['projectType'];
                            space_uuid: string;
                            spaceName: string;
                            dashboardName: string | null;
                            dashboardSlug: string | null;
                            slug: string;
                            deleted_at: Date | null;
                            deleted_by_user_uuid: string | null;
                            deleted_by_user_first_name: string | null;
                            deleted_by_user_last_name: string | null;
                        })[]
                    >([
                        `${SavedChartsTableName}.project_uuid`,
                        `${ProjectTableName}.name as project_name`,
                        `${ProjectTableName}.project_type`,
                        database.raw(
                            `${SavedChartsTableName}.created_at::timestamp as content_created_at`,
                        ),
                        `${SavedChartsTableName}.saved_query_id`,
                        `${SavedChartsTableName}.saved_query_uuid`,
                        `${SavedChartsTableName}.name`,
                        `${SavedChartsTableName}.description`,
                        `${SavedChartsTableName}.dashboard_uuid`,
                        `${SavedChartsTableName}.slug`,
                        `${DashboardsTableName}.name as dashboardName`,
                        `${DashboardsTableName}.slug as dashboardSlug`,
                        'saved_queries_versions.saved_queries_version_id',
                        'saved_queries_versions.explore_name',
                        'saved_queries_versions.filters',
                        'saved_queries_versions.row_limit',
                        'saved_queries_versions.metric_overrides',
                        'saved_queries_versions.dimension_overrides',
                        'saved_queries_versions.chart_type',
                        'saved_queries_versions.created_at',
                        'saved_queries_versions.chart_config',
                        'saved_queries_versions.pivot_dimensions',
                        'saved_queries_versions.pivot_rows',
                        'saved_queries_versions.timezone',
                        'saved_queries_versions.parameters',
                        `${OrganizationTableName}.organization_uuid`,
                        `${UserTableName}.user_uuid`,
                        `${UserTableName}.first_name`,
                        `${UserTableName}.last_name`,
                        `${SpaceTableName}.space_uuid`,
                        `${SpaceTableName}.name as spaceName`,
                        `${PinnedListTableName}.pinned_list_uuid`,
                        `${SavedChartsTableName}.deleted_at`,
                        `${SavedChartsTableName}.deleted_by_user_uuid`,
                        `${SavedChartsTableName}.color_palette_uuid`,
                        'deleted_by_user.first_name as deleted_by_user_first_name',
                        'deleted_by_user.last_name as deleted_by_user_last_name',
                    ])
                    .limit(1);

                // Filter by deleted status: deleted=true gets deleted charts, deleted='any' skips filter, default gets non-deleted
                if (options?.deleted === 'any') {
                    // No filter — find regardless of deleted status
                } else if (options?.deleted) {
                    void chartQuery.whereNotNull(
                        `${SavedChartsTableName}.deleted_at`,
                    );
                } else {
                    void chartQuery.whereNull(
                        `${SavedChartsTableName}.deleted_at`,
                    );
                }

                if (options?.uuidOnly) {
                    void chartQuery.where(
                        `${SavedChartsTableName}.saved_query_uuid`,
                        savedChartUuidOrSlug,
                    );
                } else if (isUuid) {
                    // ANY(ARRAY(...)) folds the candidate ids into a constant so
                    // the lookup stays an index probe; IN (subquery) plans as a
                    // full-table semi-join instead.
                    void chartQuery
                        .with('chart_lookup', (queryBuilder) =>
                            this.buildChartLookupCte(
                                queryBuilder,
                                savedChartUuidOrSlug,
                                options,
                            ),
                        )
                        .whereRaw(
                            `${SavedChartsTableName}.saved_query_id = ANY(ARRAY(SELECT saved_query_id FROM chart_lookup))`,
                        )
                        .orderByRaw(
                            `CASE WHEN ${SavedChartsTableName}.saved_query_uuid = ? THEN 0 WHEN ${SavedChartsTableName}.slug = ? THEN 1 ELSE 2 END`,
                            [savedChartUuidOrSlug, savedChartUuidOrSlug],
                        );
                } else {
                    this.applyChartSlugFilter(chartQuery, [
                        savedChartUuidOrSlug,
                    ]);
                }

                void chartQuery.orderBy(
                    'saved_queries_versions.created_at',
                    'desc',
                );

                if (options?.projectUuid) {
                    void chartQuery.where(
                        `${SavedChartsTableName}.project_uuid`,
                        options.projectUuid,
                    );
                }

                const [savedQuery] = await chartQuery;

                if (savedQuery === undefined) {
                    throw new NotFoundError('Saved query not found');
                }
                const savedQueriesVersionId =
                    savedQuery.saved_queries_version_id;

                const fieldsQuery = database('saved_queries_version_fields')
                    .select(['name', 'field_type', 'order'])
                    .where('saved_queries_version_id', savedQueriesVersionId)
                    .orderBy('order', 'asc');

                const sortsQuery = database('saved_queries_version_sorts')
                    .select([
                        'field_name',
                        'descending',
                        'nulls_first',
                        'pivot_values',
                    ])
                    .where('saved_queries_version_id', savedQueriesVersionId)
                    .orderBy('order', 'asc');
                const tableCalculationsQuery = database(
                    'saved_queries_version_table_calculations',
                )
                    .select([
                        'name',
                        'display_name',
                        'calculation_raw_sql',
                        'order',
                        'format',
                        'type',
                        'template',
                        'formula',
                        'total_mode',
                    ])
                    .where('saved_queries_version_id', savedQueriesVersionId);

                const additionalMetricsQuery = database(
                    SavedChartAdditionalMetricTableName,
                )
                    .select([...additionalMetricColumns])
                    .where('saved_queries_version_id', savedQueriesVersionId);

                const customBinDimensionsQuery = database(
                    SavedChartCustomDimensionsTableName,
                ).where('saved_queries_version_id', savedQueriesVersionId);
                const customSqlDimensionsQuery = database(
                    SavedChartCustomSqlDimensionsTableName,
                ).where('saved_queries_version_id', savedQueriesVersionId);

                const mergeQuery = database('saved_queries_version_merges')
                    .select(['schema_version', 'merge'])
                    .where('saved_queries_version_id', savedQueriesVersionId)
                    .first();

                const [
                    fields,
                    sorts,
                    tableCalculations,
                    additionalMetricsRows,
                    customBinDimensionsRows,
                    customSqlDimensionsRows,
                    resolvedPalette,
                    mergeRow,
                ] = await Promise.all([
                    fieldsQuery,
                    sortsQuery,
                    tableCalculationsQuery,
                    additionalMetricsQuery,
                    customBinDimensionsQuery,
                    customSqlDimensionsQuery,
                    this.resolveColorPalette(
                        {
                            projectUuid: savedQuery.project_uuid,
                            chartUuid: savedQuery.saved_query_uuid,
                            dashboardUuid:
                                savedQuery.dashboard_uuid ?? undefined,
                        },
                        trx,
                    ),
                    mergeQuery,
                ]);

                const metricQuery = SavedChartModel.buildMetricQuery(
                    savedQuery,
                    {
                        fields,
                        sorts,
                        tableCalculations,
                        additionalMetricsRows,
                        customBinDimensionsRows,
                        customSqlDimensionsRows,
                    },
                );
                // An unknown future shape leaves the chart working without its
                // merge rather than failing the whole chart.
                const merge = mergeRow
                    ? parseStoredMergeDefinition({
                          schemaVersion: mergeRow.schema_version,
                          value: mergeRow.merge,
                          chartMetricQuery: metricQuery,
                      })
                    : null;

                const columnOrder: string[] = [
                    ...fields,
                    ...tableCalculations,
                    ...customBinDimensionsRows,
                ]
                    .sort((a, b) => a.order - b.order)
                    .map((x) => x.name);

                const chartConfig = {
                    type: savedQuery.chart_type,
                    config: savedQuery.chart_config,
                } as ChartConfig;

                const verification =
                    (await this.contentVerificationModel?.getByContent(
                        ContentType.CHART,
                        savedQuery.saved_query_uuid,
                        trx,
                    )) ?? null;

                return {
                    uuid: savedQuery.saved_query_uuid,
                    projectUuid: savedQuery.project_uuid,
                    name: savedQuery.name,
                    description: savedQuery.description,
                    tableName: savedQuery.explore_name,
                    merge,
                    createdAt: savedQuery.content_created_at,
                    projectName: savedQuery.project_name,
                    projectType: savedQuery.project_type,
                    updatedAt: savedQuery.created_at,
                    updatedByUser: {
                        userUuid: savedQuery.user_uuid,
                        firstName: savedQuery.first_name,
                        lastName: savedQuery.last_name,
                    },
                    metricQuery,
                    parameters: savedQuery.parameters || undefined,
                    chartConfig,
                    tableConfig: {
                        columnOrder,
                    },
                    organizationUuid: savedQuery.organization_uuid,
                    pivotConfig: getSavedChartPivotConfig(
                        savedQuery.pivot_dimensions,
                        savedQuery.pivot_rows,
                    ),
                    spaceUuid: savedQuery.space_uuid,
                    spaceName: savedQuery.spaceName,
                    pinnedListUuid: savedQuery.pinned_list_uuid,
                    pinnedListOrder: null,
                    dashboardUuid: savedQuery.dashboard_uuid,
                    dashboardName: savedQuery.dashboardName,
                    dashboardSlug: savedQuery.dashboardSlug,
                    colorPalette: resolvedPalette.colors,
                    colorPaletteUuid: savedQuery.color_palette_uuid ?? null,
                    resolvedColorPalette: resolvedPalette,
                    slug: savedQuery.slug,
                    verification,
                    // Soft delete fields (only populated when deleted: true)
                    ...(savedQuery.deleted_at
                        ? {
                              deletedAt: savedQuery.deleted_at,
                              deletedBy: savedQuery.deleted_by_user_uuid
                                  ? {
                                        userUuid:
                                            savedQuery.deleted_by_user_uuid,
                                        firstName:
                                            savedQuery.deleted_by_user_first_name ??
                                            '',
                                        lastName:
                                            savedQuery.deleted_by_user_last_name ??
                                            '',
                                    }
                                  : null,
                          }
                        : {}),
                };
            },
        );
    }

    // One round trip per version table for a whole shortlist instead of a
    // full get() per chart.
    async getSimilarityContexts({
        projectUuid,
        uuids,
    }: {
        projectUuid: string;
        uuids: string[];
    }): Promise<SavedChartSimilarityContext[]> {
        if (uuids.length === 0) return [];
        const charts = await this.database
            .from(SavedChartsTableName)
            .leftJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_uuid`,
                `${SavedChartsTableName}.dashboard_uuid`,
            )
            .joinRaw(
                `INNER JOIN ${SpaceTableName} ON ${SpaceTableName}.space_id = COALESCE(${SavedChartsTableName}.space_id, ${DashboardsTableName}.space_id)`,
            )
            .joinRaw(
                `CROSS JOIN LATERAL (
                    SELECT * FROM ${SavedChartVersionsTableName}
                    WHERE ${SavedChartVersionsTableName}.saved_query_id = ${SavedChartsTableName}.saved_query_id
                    ORDER BY ${SavedChartVersionsTableName}.created_at DESC, ${SavedChartVersionsTableName}.saved_queries_version_id DESC
                    LIMIT 1
                ) AS ${SavedChartVersionsTableName}`,
            )
            .select<
                (SavedChartVersionQueryRow & {
                    saved_query_uuid: string;
                    name: string;
                    space_uuid: string;
                    saved_queries_version_id: number;
                    parameters: DbSavedChartVersion['parameters'];
                })[]
            >([
                `${SavedChartsTableName}.saved_query_uuid`,
                `${SavedChartsTableName}.name`,
                `${SpaceTableName}.space_uuid`,
                `${SavedChartVersionsTableName}.saved_queries_version_id`,
                `${SavedChartVersionsTableName}.explore_name`,
                `${SavedChartVersionsTableName}.filters`,
                `${SavedChartVersionsTableName}.row_limit`,
                `${SavedChartVersionsTableName}.metric_overrides`,
                `${SavedChartVersionsTableName}.dimension_overrides`,
                `${SavedChartVersionsTableName}.timezone`,
                `${SavedChartVersionsTableName}.parameters`,
            ])
            .whereIn(`${SavedChartsTableName}.saved_query_uuid`, uuids)
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`);
        if (charts.length === 0) return [];
        const versionIds = charts.map(
            (chart) => chart.saved_queries_version_id,
        );
        const [
            fields,
            sorts,
            tableCalculations,
            additionalMetricsRows,
            customBinDimensionsRows,
            customSqlDimensionsRows,
            mergeRows,
        ] = await Promise.all([
            this.database(SavedChartVersionFieldsTableName)
                .select([
                    'saved_queries_version_id',
                    'name',
                    'field_type',
                    'order',
                ])
                .whereIn('saved_queries_version_id', versionIds)
                .orderBy('order', 'asc'),
            this.database(SavedChartVersionSortsTableName)
                .select([
                    'saved_queries_version_id',
                    'field_name',
                    'descending',
                    'nulls_first',
                    'pivot_values',
                ])
                .whereIn('saved_queries_version_id', versionIds)
                .orderBy('order', 'asc'),
            this.database(SavedChartTableCalculationTableName)
                .select([
                    'saved_queries_version_id',
                    'name',
                    'display_name',
                    'calculation_raw_sql',
                    'order',
                    'format',
                    'type',
                    'template',
                    'formula',
                    'total_mode',
                ])
                .whereIn('saved_queries_version_id', versionIds),
            this.database(SavedChartAdditionalMetricTableName)
                .select([
                    'saved_queries_version_id',
                    ...additionalMetricColumns,
                ])
                .whereIn('saved_queries_version_id', versionIds),
            this.database(SavedChartCustomDimensionsTableName).whereIn(
                'saved_queries_version_id',
                versionIds,
            ),
            this.database(SavedChartCustomSqlDimensionsTableName).whereIn(
                'saved_queries_version_id',
                versionIds,
            ),
            this.database('saved_queries_version_merges')
                .select<
                    {
                        saved_queries_version_id: number;
                        schema_version: number;
                        merge: unknown;
                    }[]
                >(['saved_queries_version_id', 'schema_version', 'merge'])
                .whereIn('saved_queries_version_id', versionIds),
        ]);
        const byVersion = <T extends { saved_queries_version_id: number }>(
            rows: T[],
        ): Map<number, T[]> =>
            rows.reduce((grouped, row) => {
                const group = grouped.get(row.saved_queries_version_id) ?? [];
                group.push(row);
                grouped.set(row.saved_queries_version_id, group);
                return grouped;
            }, new Map<number, T[]>());
        const fieldsByVersion = byVersion(fields);
        const sortsByVersion = byVersion(sorts);
        const tableCalculationsByVersion = byVersion(tableCalculations);
        const additionalMetricsByVersion = byVersion(additionalMetricsRows);
        const customBinDimensionsByVersion = byVersion(customBinDimensionsRows);
        const customSqlDimensionsByVersion = byVersion(customSqlDimensionsRows);
        const mergeByVersion = byVersion(mergeRows);
        return charts.map((chart) => {
            const versionId = chart.saved_queries_version_id;
            const mergeRow = mergeByVersion.get(versionId)?.[0];
            const metricQuery = SavedChartModel.buildMetricQuery(chart, {
                fields: fieldsByVersion.get(versionId) ?? [],
                sorts: sortsByVersion.get(versionId) ?? [],
                tableCalculations:
                    tableCalculationsByVersion.get(versionId) ?? [],
                additionalMetricsRows:
                    additionalMetricsByVersion.get(versionId) ?? [],
                customBinDimensionsRows:
                    customBinDimensionsByVersion.get(versionId) ?? [],
                customSqlDimensionsRows:
                    customSqlDimensionsByVersion.get(versionId) ?? [],
            });
            return {
                uuid: chart.saved_query_uuid,
                name: chart.name,
                spaceUuid: chart.space_uuid,
                metricQuery,
                parameters: chart.parameters || undefined,
                // An unknown future shape leaves the chart working without its
                // merge rather than failing the whole chart.
                merge: mergeRow
                    ? parseStoredMergeDefinition({
                          schemaVersion: mergeRow.schema_version,
                          value: mergeRow.merge,
                          chartMetricQuery: metricQuery,
                      })
                    : null,
            };
        });
    }

    async getSummary(savedChartUuid: string): Promise<ChartSummary> {
        return traceSpan(
            {
                op: 'SavedChartModel.getSummary',
                name: 'Get chart summary',
            },
            async () => {
                const [chart] = await this.getChartSummaryQuery()
                    .where(
                        `${SavedChartsTableName}.saved_query_uuid`,
                        savedChartUuid,
                    )
                    .limit(1);
                if (chart === undefined) {
                    throw new NotFoundError('Saved query not found');
                }
                return chart;
            },
        );
    }

    private async getChartsNotInTilesUuids(
        savedCharts: Pick<SavedChartDAO, 'uuid' | 'dashboardUuid'>[],
    ): Promise<Set<string>> {
        const dashboardUuids = [
            ...new Set(
                savedCharts.flatMap(({ dashboardUuid }) =>
                    dashboardUuid === null ? [] : [dashboardUuid],
                ),
            ),
        ];
        if (dashboardUuids.length === 0) {
            return new Set();
        }

        const getChartsInTilesQuery = this.database(DashboardTileChartTableName)
            .distinct('saved_chart_id')
            .leftJoin(
                DashboardVersionsTableName,
                `${DashboardVersionsTableName}.dashboard_version_id`,
                `${DashboardTileChartTableName}.dashboard_version_id`,
            )
            .leftJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .whereRaw('?? = ANY(?::uuid[])', [
                `${DashboardsTableName}.dashboard_uuid`,
                dashboardUuids,
            ])
            .andWhere(
                // filter by last version
                `${DashboardVersionsTableName}.dashboard_version_id`,
                this.database.raw(`(select dashboard_version_id
                    from ${DashboardVersionsTableName} dv
                    where dv.dashboard_id = ${DashboardsTableName}.dashboard_id
                    order by dv.created_at desc
                    limit 1)`),
            )
            // Exclude NULL saved_chart_id to prevent NOT IN issues
            .whereNotNull(`${DashboardTileChartTableName}.saved_chart_id`);

        const chartsNotInTilesUuids = await this.database(SavedChartsTableName)
            .pluck(`saved_query_uuid`)
            .whereRaw('?? = ANY(?::uuid[])', [
                `${SavedChartsTableName}.dashboard_uuid`,
                dashboardUuids,
            ])
            .whereNotIn(`saved_query_id`, getChartsInTilesQuery)
            .whereNull(`${SavedChartsTableName}.deleted_at`);

        return new Set(chartsNotInTilesUuids);
    }

    // CTE to get the last version of each chart in the project
    private getProjectChartsLastVersionCTE(
        qb: Knex.QueryBuilder,
        projectUuid: string,
    ) {
        // First, get all chart IDs that belong to this project
        const projectChartIds = this.database
            .select('sq.saved_query_id')
            .from(`${SavedChartsTableName} as sq`)
            .leftJoin(`${DashboardsTableName} as d`, function joinDashboards() {
                this.on('d.dashboard_uuid', '=', 'sq.dashboard_uuid').andOnNull(
                    'd.deleted_at',
                );
            })
            .joinRaw(
                `INNER JOIN ${SpaceTableName} as s ON s.space_id = COALESCE(sq.space_id, d.space_id) AND s.deleted_at IS NULL`,
            )
            .where('sq.project_uuid', projectUuid)
            .whereNull('sq.deleted_at');

        // Select latest versions for charts in this project
        const latestVersions = this.database
            .select('saved_query_id')
            .max('saved_queries_version_id as max_version_id')
            .from(SavedChartVersionsTableName)
            .whereIn('saved_query_id', projectChartIds)
            .groupBy('saved_query_id')
            .as('latest');

        return qb
            .select({
                saved_query_uuid: 'sq.saved_query_uuid',
                name: 'sq.name',
                saved_queries_version_id: 'latest.max_version_id',
                dashboard_uuid: 'sq.dashboard_uuid',
            })
            .from(`${SavedChartsTableName} as sq`)
            .innerJoin(
                latestVersions,
                'latest.saved_query_id',
                'sq.saved_query_id',
            )
            .where('sq.project_uuid', projectUuid)
            .whereNull('sq.deleted_at');
    }

    async findChartsForValidation(
        projectUuid: string,
        chartUuid?: string,
        exploreNames?: string[],
    ): Promise<
        Array<{
            uuid: string;
            name: string;
            tableName: string;
            filters: Filters;
            dimensions: string[];
            metrics: string[];
            tableCalculations: string[];
            customMetrics: string[];
            customMetricsBaseDimensions: string[];
            customBinDimensions: string[];
            customSqlDimensions: string[];
            sorts: string[];
            /** Fields of the merged result; empty for a chart without a merge. */
            mergedFields: StoredMergeField[];
            customMetricsFilters: MetricFilterRule[];
            dashboardUuid: string | undefined;
            chartType: ChartConfig['type'];
            chartConfig: ChartConfig['config'] | undefined;
            pivotDimensions: string[];
        }>
    > {
        // Optimized: Use scalar subqueries instead of multiple LEFT JOINs to avoid cartesian product.
        // Previously, joining 6 child tables caused row explosion (e.g., 5 fields × 2 calcs × 3 metrics = 30+ rows per chart)
        const cteName = 'chart_last_version_cte';
        let query = this.database
            .with(cteName, (qb) =>
                this.getProjectChartsLastVersionCTE(qb, projectUuid),
            )
            .select({
                uuid: `${cteName}.saved_query_uuid`,
                name: `${cteName}.name`,
                dashboardUuid: `${cteName}.dashboard_uuid`,
                tableName: 'saved_queries_versions.explore_name',
                filters: 'saved_queries_versions.filters',
                parameters: 'saved_queries_versions.parameters',
                chartType: 'saved_queries_versions.chart_type',
                chartConfig: 'saved_queries_versions.chart_config',
                pivotDimensions: 'saved_queries_versions.pivot_dimensions',
                dimensions: this.database.raw(
                    `COALESCE((SELECT ARRAY_AGG(DISTINCT svf.name) FROM saved_queries_version_fields svf WHERE svf.saved_queries_version_id = saved_queries_versions.saved_queries_version_id AND svf.field_type = 'dimension'), '{}')`,
                ),
                metrics: this.database.raw(
                    `COALESCE((SELECT ARRAY_AGG(DISTINCT svf.name) FROM saved_queries_version_fields svf WHERE svf.saved_queries_version_id = saved_queries_versions.saved_queries_version_id AND svf.field_type = 'metric'), '{}')`,
                ),
                tableCalculations: this.database.raw(
                    `COALESCE((SELECT ARRAY_AGG(DISTINCT sqvtc.name) FROM saved_queries_version_table_calculations sqvtc WHERE sqvtc.saved_queries_version_id = saved_queries_versions.saved_queries_version_id), '{}')`,
                ),
                customMetrics: this.database.raw(
                    `COALESCE((SELECT ARRAY_AGG(DISTINCT (sqvam.table || '_' || sqvam.name)) FROM saved_queries_version_additional_metrics sqvam WHERE sqvam.saved_queries_version_id = saved_queries_versions.saved_queries_version_id), '{}')`,
                ),
                customMetricsFilters: this.database.raw(
                    `COALESCE((SELECT ARRAY_AGG(sqvam.filters) FROM saved_queries_version_additional_metrics sqvam WHERE sqvam.saved_queries_version_id = saved_queries_versions.saved_queries_version_id AND sqvam.filters IS NOT NULL), '{}')`,
                ),
                customMetricsBaseDimensions: this.database.raw(
                    `COALESCE((SELECT ARRAY_AGG(DISTINCT (sqvam.table || '_' || sqvam.base_dimension_name)) FROM saved_queries_version_additional_metrics sqvam WHERE sqvam.saved_queries_version_id = saved_queries_versions.saved_queries_version_id AND sqvam.base_dimension_name IS NOT NULL), '{}')`,
                ),
                customBinDimensions: this.database.raw(
                    `COALESCE((SELECT ARRAY_AGG(DISTINCT sqvcd.id) FROM saved_queries_version_custom_dimensions sqvcd WHERE sqvcd.saved_queries_version_id = saved_queries_versions.saved_queries_version_id), '{}')`,
                ),
                customSqlDimensions: this.database.raw(
                    `COALESCE((SELECT ARRAY_AGG(DISTINCT sqvcsd.id) FROM saved_queries_version_custom_sql_dimensions sqvcsd WHERE sqvcsd.saved_queries_version_id = saved_queries_versions.saved_queries_version_id), '{}')`,
                ),
                sorts: this.database.raw(
                    `COALESCE((SELECT ARRAY_AGG(DISTINCT sqvs.field_name) FROM saved_queries_version_sorts sqvs WHERE sqvs.saved_queries_version_id = saved_queries_versions.saved_queries_version_id), '{}')`,
                ),
                mergeSchemaVersion:
                    'saved_queries_version_merges.schema_version',
                merge: 'saved_queries_version_merges.merge',
            })
            .from(cteName)
            .leftJoin(
                SavedChartVersionsTableName,
                `${cteName}.saved_queries_version_id`,
                'saved_queries_versions.saved_queries_version_id',
            )
            .leftJoin(
                'saved_queries_version_merges',
                'saved_queries_version_merges.saved_queries_version_id',
                'saved_queries_versions.saved_queries_version_id',
            );

        // Filter by specific chart UUID if provided
        if (chartUuid) {
            query = query.where(`${cteName}.saved_query_uuid`, chartUuid);
        }

        if (exploreNames) {
            query = query.whereIn(
                'saved_queries_versions.explore_name',
                exploreNames,
            );
        }

        const savedCharts = await query;

        // Filter out charts that are saved in a dashboard and don't belong to any tile in their dashboard last version
        const chartsNotInTilesUuids =
            await this.getChartsNotInTilesUuids(savedCharts);
        return savedCharts
            .map(({ mergeSchemaVersion, merge, ...chart }) => ({
                ...chart,
                customMetricsFilters: chart.customMetricsFilters.flat(),
                pivotDimensions: chart.pivotDimensions ?? [],
                mergedFields:
                    mergeSchemaVersion === null ||
                    mergeSchemaVersion === undefined
                        ? []
                        : getStoredMergeFields({
                              schemaVersion: mergeSchemaVersion,
                              value: merge,
                              chart: {
                                  exploreName: chart.tableName,
                                  dimensions: chart.dimensions,
                                  metrics: chart.metrics,
                                  tableCalculations: chart.tableCalculations,
                                  customFieldIds: [
                                      ...chart.customMetrics,
                                      ...chart.customBinDimensions,
                                      ...chart.customSqlDimensions,
                                  ],
                              },
                          }),
            }))
            .filter((chart) => !chartsNotInTilesUuids.has(chart.uuid));
    }

    async getSlugsForUuids(uuids: string[]): Promise<string[]> {
        const charts = await this.database(SavedChartsTableName)
            .whereIn(`${SavedChartsTableName}.saved_query_uuid`, uuids)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .select(`${SavedChartsTableName}.slug`);
        return charts.map((chart) => chart.slug);
    }

    /** uuid → slug for the given charts; deleted charts are omitted. */
    async getSlugsByUuids(
        uuids: string[],
        projectUuid?: string,
    ): Promise<Record<string, string>> {
        if (uuids.length === 0) return {};
        const query = this.database(SavedChartsTableName)
            .whereIn(`${SavedChartsTableName}.saved_query_uuid`, uuids)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .select({
                uuid: `${SavedChartsTableName}.saved_query_uuid`,
                slug: `${SavedChartsTableName}.slug`,
            });
        if (projectUuid !== undefined) {
            void query.where('project_uuid', projectUuid);
        }
        const charts = await query;
        return Object.fromEntries(
            charts.map((chart) => [chart.uuid, chart.slug]),
        );
    }

    /** Latest-version explore and field ids keyed by chart slug; deleted charts are omitted. */
    async getLatestVersionQueriesBySlugs(
        projectUuid: string,
        slugs: string[],
    ): Promise<Record<string, DashboardTileChartQuery>> {
        if (slugs.length === 0) return {};
        const rows = await this.database(SavedChartsTableName)
            .innerJoin(
                SavedChartVersionsTableName,
                `${SavedChartVersionsTableName}.saved_query_id`,
                `${SavedChartsTableName}.saved_query_id`,
            )
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .whereIn(`${SavedChartsTableName}.slug`, slugs)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .whereRaw(
                `${SavedChartVersionsTableName}.saved_queries_version_id = ${latestSavedChartVersionColumnSql(
                    'saved_queries_version_id',
                )}`,
            )
            .select<
                { slug: string; explore_name: string; field_ids: string[] }[]
            >(
                `${SavedChartsTableName}.slug`,
                `${SavedChartVersionsTableName}.explore_name`,
                this.database.raw(
                    `COALESCE((
                        SELECT ARRAY_AGG(svf.name ORDER BY svf.name)
                        FROM ${SavedChartVersionFieldsTableName} svf
                        WHERE svf.saved_queries_version_id = ${SavedChartVersionsTableName}.saved_queries_version_id
                    ), '{}') AS field_ids`,
                ),
            );
        return Object.fromEntries(
            rows.map((row) => [
                row.slug,
                { exploreName: row.explore_name, fieldIds: row.field_ids },
            ]),
        );
    }

    async getSlugAliasesForUuids(uuids: string[]): Promise<string[]> {
        if (uuids.length === 0) return [];
        const aliases = await this.database(SavedChartSlugMappingsTableName)
            .whereIn(
                `${SavedChartSlugMappingsTableName}.saved_query_uuid`,
                uuids,
            )
            .select(`${SavedChartSlugMappingsTableName}.slug`);
        return aliases.map((alias) => alias.slug);
    }

    async getSlugAliasMappingsForUuids(
        projectUuid: string,
        uuids: string[],
    ): Promise<Array<{ slug: string; savedChartUuid: string }>> {
        if (uuids.length === 0) return [];
        return this.database(SavedChartSlugMappingsTableName)
            .where(
                `${SavedChartSlugMappingsTableName}.project_uuid`,
                projectUuid,
            )
            .whereIn(
                `${SavedChartSlugMappingsTableName}.saved_query_uuid`,
                uuids,
            )
            .select({
                slug: `${SavedChartSlugMappingsTableName}.slug`,
                savedChartUuid: `${SavedChartSlugMappingsTableName}.saved_query_uuid`,
            });
    }

    async find(filters: {
        projectUuid?: string;
        spaceUuids?: string[];
        slug?: string;
        slugs?: string[];
        exploreName?: string;
        exploreNames?: string[];
        excludeChartsSavedInDashboard?: boolean;
        includeOrphanChartsWithinDashboard?: boolean;
    }): Promise<(ChartSummary & { updatedAt: Date })[]> {
        return traceSpan(
            {
                op: 'SavedChartModel.find',
                name: 'SavedChartModel.find',
            },
            async () => {
                const query = this.getChartSummaryQuery();
                if (filters.projectUuid) {
                    void query.where(
                        `${SavedChartsTableName}.project_uuid`,
                        filters.projectUuid,
                    );
                }

                if (filters.excludeChartsSavedInDashboard) {
                    void query.whereNotNull(`${SavedChartsTableName}.space_id`); // Note: charts saved in dashboards have saved_queries.space_id = null
                }
                if (
                    !filters.includeOrphanChartsWithinDashboard &&
                    !filters.excludeChartsSavedInDashboard
                ) {
                    const latestDashboardVersions = this.database(
                        DashboardVersionsTableName,
                    )
                        .select(
                            `${DashboardVersionsTableName}.dashboard_id`,
                            `${DashboardVersionsTableName}.dashboard_version_id`,
                        )
                        .innerJoin(
                            DashboardsTableName,
                            `${DashboardsTableName}.dashboard_id`,
                            `${DashboardVersionsTableName}.dashboard_id`,
                        )
                        .innerJoin(
                            SpaceTableName,
                            `${SpaceTableName}.space_id`,
                            `${DashboardsTableName}.space_id`,
                        )
                        .innerJoin(
                            'projects',
                            'projects.project_id',
                            `${SpaceTableName}.project_id`,
                        )
                        .modify((builder) => {
                            if (filters.projectUuid) {
                                void builder.where(
                                    'projects.project_uuid',
                                    filters.projectUuid,
                                );
                            }
                        })
                        .distinctOn(
                            `${DashboardVersionsTableName}.dashboard_id`,
                        )
                        .orderBy([
                            `${DashboardVersionsTableName}.dashboard_id`,
                            {
                                column: `${DashboardVersionsTableName}.created_at`,
                                order: 'desc',
                            },
                            {
                                column: `${DashboardVersionsTableName}.dashboard_version_id`,
                                order: 'desc',
                            },
                        ]);
                    const currentDashboardCharts = this.database
                        .from(
                            latestDashboardVersions.as(
                                'latest_dashboard_versions',
                            ),
                        )
                        .innerJoin(
                            DashboardTileChartTableName,
                            `${DashboardTileChartTableName}.dashboard_version_id`,
                            'latest_dashboard_versions.dashboard_version_id',
                        )
                        .distinct(
                            'latest_dashboard_versions.dashboard_id',
                            `${DashboardTileChartTableName}.saved_chart_id`,
                        );
                    void query
                        .leftJoin(
                            currentDashboardCharts.as(
                                'current_dashboard_charts',
                            ),
                            function chartsJoin() {
                                this.on(
                                    'current_dashboard_charts.dashboard_id',
                                    '=',
                                    `${DashboardsTableName}.dashboard_id`,
                                ).andOn(
                                    'current_dashboard_charts.saved_chart_id',
                                    '=',
                                    `${SavedChartsTableName}.saved_query_id`,
                                );
                            },
                        )
                        .where((builder) => {
                            void builder
                                .whereNull(
                                    `${DashboardsTableName}.dashboard_id`,
                                )
                                .orWhereNotNull(
                                    'current_dashboard_charts.saved_chart_id',
                                );
                        })
                        .distinctOn(`${SavedChartsTableName}.saved_query_uuid`);
                }

                if (filters.spaceUuids) {
                    void query.whereIn(
                        `${SpaceTableName}.space_uuid`,
                        filters.spaceUuids,
                    );
                }
                if (filters.slug) {
                    this.applyChartSlugFilter(query, [filters.slug]);
                }
                if (filters.slugs) {
                    this.applyChartSlugFilter(query, filters.slugs);
                }

                if (filters.exploreName || filters.exploreNames) {
                    const latestChartVersions = this.database(
                        SavedChartVersionsTableName,
                    )
                        .select(
                            `${SavedChartVersionsTableName}.saved_query_id`,
                            `${SavedChartVersionsTableName}.explore_name`,
                        )
                        .innerJoin(
                            SavedChartsTableName,
                            `${SavedChartsTableName}.saved_query_id`,
                            `${SavedChartVersionsTableName}.saved_query_id`,
                        )
                        .modify((builder) => {
                            if (filters.projectUuid) {
                                void builder.where(
                                    `${SavedChartsTableName}.project_uuid`,
                                    filters.projectUuid,
                                );
                            }
                        })
                        .distinctOn(
                            `${SavedChartVersionsTableName}.saved_query_id`,
                        )
                        .orderBy([
                            `${SavedChartVersionsTableName}.saved_query_id`,
                            {
                                column: `${SavedChartVersionsTableName}.created_at`,
                                order: 'desc',
                            },
                            {
                                column: `${SavedChartVersionsTableName}.saved_queries_version_id`,
                                order: 'desc',
                            },
                        ]);
                    void query
                        .innerJoin(
                            latestChartVersions.as('latest_chart_versions'),
                            'latest_chart_versions.saved_query_id',
                            `${SavedChartsTableName}.saved_query_id`,
                        )
                        .distinctOn(`${SavedChartsTableName}.saved_query_uuid`);
                    if (filters.exploreName) {
                        void query.where(
                            'latest_chart_versions.explore_name',
                            filters.exploreName,
                        );
                    }
                    if (filters.exploreNames) {
                        void query.whereIn(
                            'latest_chart_versions.explore_name',
                            filters.exploreNames,
                        );
                    }
                }
                const chartSummaries = await query;
                return chartSummaries.map((chart) => ({
                    ...chart,
                    chartType: getChartType(chart.chartKind),
                }));
            },
        );
    }

    private getChartSummaryQuery() {
        return this.database(SavedChartsTableName)
            .select({
                uuid: `${SavedChartsTableName}.saved_query_uuid`,
                name: `${SavedChartsTableName}.name`,
                description: `${SavedChartsTableName}.description`,
                spaceUuid: `${SpaceTableName}.space_uuid`,
                spaceName: `${SpaceTableName}.name`,
                projectUuid: `${SavedChartsTableName}.project_uuid`,
                organizationUuid: 'organizations.organization_uuid',
                pinnedListUuid: `${PinnedListTableName}.pinned_list_uuid`,
                chartKind: `${SavedChartsTableName}.last_version_chart_kind`,
                dashboardUuid: `${DashboardsTableName}.dashboard_uuid`,
                dashboardName: `${DashboardsTableName}.name`,
                dashboardSlug: `${DashboardsTableName}.slug`,
                updatedAt: `${SavedChartsTableName}.last_version_updated_at`,
                slug: `${SavedChartsTableName}.slug`,
                viewsCount: `${SavedChartsTableName}.views_count`,
            })
            .leftJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_uuid`,
                `${SavedChartsTableName}.dashboard_uuid`,
            )
            .joinRaw(
                `INNER JOIN ${SpaceTableName} ON ${SpaceTableName}.space_id = COALESCE(${SavedChartsTableName}.space_id, ${DashboardsTableName}.space_id) AND ${SpaceTableName}.deleted_at IS NULL`,
            )
            .leftJoin(
                'projects',
                `${SpaceTableName}.project_id`,
                'projects.project_id',
            )
            .leftJoin(
                OrganizationTableName,
                'organizations.organization_id',
                'projects.organization_id',
            )
            .leftJoin(
                PinnedChartTableName,
                `${PinnedChartTableName}.saved_chart_uuid`,
                `${SavedChartsTableName}.saved_query_uuid`,
            )
            .leftJoin(
                PinnedListTableName,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedChartTableName}.pinned_list_uuid`,
            )
            .whereNull(`${SavedChartsTableName}.deleted_at`);
    }

    async getInfoForAvailableFilters(savedChartUuids: string[]): Promise<
        ({
            spaceUuid: Space['uuid'];
        } & Pick<
            SavedChartDAO,
            'uuid' | 'name' | 'tableName' | 'dashboardUuid'
        > &
            Pick<Project, 'projectUuid'> &
            Pick<Organization, 'organizationUuid'> & {
                /** Every explore the chart queries: its own, then a merge's other queries'. */
                exploreNames: string[];
                mergeSources: StoredMergeSources | null;
                /** The custom SQL dimensions of the chart's latest version */
                customSqlDimensions: CustomSqlDimension[];
            })[]
    > {
        const charts: (Pick<
            SavedChartDAO,
            'uuid' | 'name' | 'tableName' | 'dashboardUuid'
        > & {
            spaceUuid: Space['uuid'];
            projectUuid: Project['projectUuid'];
            organizationUuid: Organization['organizationUuid'];
            versionId: number;
            mergeSchemaVersion: number | null;
            merge: unknown;
        })[] = await this.database(SavedChartsTableName)
            .whereIn(
                `${SavedChartsTableName}.saved_query_uuid`,
                savedChartUuids,
            )
            .select({
                uuid: `${SavedChartsTableName}.saved_query_uuid`,
                name: `${SavedChartsTableName}.name`,
                spaceUuid: `${SpaceTableName}.space_uuid`,
                dashboardUuid: `${SavedChartsTableName}.dashboard_uuid`,
                tableName: `${SavedChartVersionsTableName}.explore_name`,
                projectUuid: `${SavedChartsTableName}.project_uuid`,
                organizationUuid: 'organizations.organization_uuid',
                versionId: `${SavedChartVersionsTableName}.saved_queries_version_id`,
                mergeSchemaVersion:
                    'saved_queries_version_merges.schema_version',
                merge: 'saved_queries_version_merges.merge',
            })
            .leftJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_uuid`,
                `${SavedChartsTableName}.dashboard_uuid`,
            )
            .innerJoin(SpaceTableName, function spaceJoin() {
                this.on(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${DashboardsTableName}.space_id`,
                ).orOn(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${SavedChartsTableName}.space_id`,
                );
            })
            .joinRaw(
                `inner join lateral (
                    select sqv.explore_name, sqv.saved_queries_version_id
                    from ?? as sqv
                    where sqv.saved_query_id = ??.saved_query_id
                    order by sqv.saved_queries_version_id desc
                    limit 1
                ) as ?? on true`,
                [
                    SavedChartVersionsTableName,
                    SavedChartsTableName,
                    SavedChartVersionsTableName,
                ],
            )
            .leftJoin(
                'saved_queries_version_merges',
                'saved_queries_version_merges.saved_queries_version_id',
                `${SavedChartVersionsTableName}.saved_queries_version_id`,
            )
            .leftJoin(
                'projects',
                `${SpaceTableName}.project_id`,
                'projects.project_id',
            )
            .leftJoin(
                OrganizationTableName,
                'organizations.organization_id',
                'projects.organization_id',
            )
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`);

        if (charts.length === 0) {
            throw new NotFoundError('Saved queries not found');
        }
        const customSqlDimensionRows: DbSavedChartCustomSqlDimension[] =
            await this.database(SavedChartCustomSqlDimensionsTableName)
                .whereIn(
                    'saved_queries_version_id',
                    charts.map(({ versionId }) => versionId),
                )
                .orderBy('order', 'asc');
        return charts.map(
            ({ versionId, mergeSchemaVersion, merge, ...chart }) => ({
                ...chart,
                customSqlDimensions: customSqlDimensionRows
                    .filter((row) => row.saved_queries_version_id === versionId)
                    .map<CustomSqlDimension>((row) => ({
                        id: row.id,
                        name: row.name,
                        type: CustomDimensionType.SQL,
                        table: row.table,
                        sql: row.sql,
                        dimensionType: row.dimension_type,
                    })),
                exploreNames: [
                    ...new Set([
                        chart.tableName,
                        ...(mergeSchemaVersion === null
                            ? []
                            : getStoredMergeQueryExploreNames({
                                  schemaVersion: mergeSchemaVersion,
                                  value: merge,
                              })),
                    ]),
                ],
                mergeSources:
                    mergeSchemaVersion === null
                        ? null
                        : getStoredMergeSources({
                              schemaVersion: mergeSchemaVersion,
                              value: merge,
                              chartExploreName: chart.tableName,
                          }),
            }),
        );
    }

    async findInfoForDbtExposures(
        projectUuid: string,
    ): Promise<
        Array<
            Pick<SavedChartDAO, 'uuid' | 'name' | 'description' | 'tableName'> &
                Pick<LightdashUser, 'firstName' | 'lastName'>
        >
    > {
        return this.database(SavedChartsTableName)
            .select({
                uuid: `${SavedChartsTableName}.saved_query_uuid`,
                name: `${SavedChartsTableName}.name`,
                description: `${SavedChartsTableName}.description`,
                tableName: `${SavedChartVersionsTableName}.explore_name`,
                firstName: `${UserTableName}.first_name`,
                lastName: `${UserTableName}.last_name`,
            })
            .innerJoin(
                SavedChartVersionsTableName,
                `${SavedChartsTableName}.saved_query_id`,
                'saved_queries_versions.saved_query_id',
            )
            .leftJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_uuid`,
                `${SavedChartsTableName}.dashboard_uuid`,
            )
            .innerJoin(SpaceTableName, function spaceJoin() {
                this.on(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${DashboardsTableName}.space_id`,
                ).orOn(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${SavedChartsTableName}.space_id`,
                );
            })
            .leftJoin(
                'projects',
                `${SpaceTableName}.project_id`,
                'projects.project_id',
            )
            .leftJoin(
                UserTableName,
                `${SavedChartVersionsTableName}.updated_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .where(
                // filter by last version
                `saved_queries_version_id`,
                this.database.raw(`(select saved_queries_version_id
                                           from ${SavedChartVersionsTableName}
                                           where ${SavedChartsTableName}.saved_query_id = ${SavedChartVersionsTableName}.saved_query_id
                                           order by ${SavedChartVersionsTableName}.created_at desc
                                           limit 1)`),
            )
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`);
    }

    async findChartsWithCustomFields(projectUuid: string): Promise<
        Array<{
            uuid: string;
            name: string;
            tableName: string;
            dashboardUuid: string | null;
            customMetrics: AdditionalMetric[];
        }>
    > {
        const cteName = 'chart_last_version_cte';
        const savedCharts = await this.database
            .with(cteName, (qb) =>
                this.getProjectChartsLastVersionCTE(qb, projectUuid),
            )
            .select({
                uuid: `${cteName}.saved_query_uuid`,
                name: `${cteName}.name`,
                dashboardUuid: `${cteName}.dashboard_uuid`,
                tableName: 'saved_queries_versions.explore_name',
                customMetrics: this.database.raw(
                    "COALESCE(jsonb_agg(sqvam) FILTER (WHERE sqvam.name IS NOT NULL), '[]')",
                ),
            })
            .from(cteName)
            .leftJoin(
                SavedChartVersionsTableName,
                `${cteName}.saved_queries_version_id`,
                'saved_queries_versions.saved_queries_version_id',
            )
            .leftJoin(
                'saved_queries_version_additional_metrics as sqvam',
                'saved_queries_versions.saved_queries_version_id',
                'sqvam.saved_queries_version_id',
            )
            .groupBy(1, 2, 3, 4)
            .havingRaw(
                'jsonb_agg(sqvam) FILTER (WHERE sqvam.name IS NOT NULL) IS NOT NULL',
            );

        // Filter out charts that are saved in a dashboard and don't belong to any tile in their dashboard last version
        const chartsNotInTilesUuids =
            await this.getChartsNotInTilesUuids(savedCharts);
        return savedCharts
            .filter((chart) => !chartsNotInTilesUuids.has(chart.uuid))
            .map((chart) => ({
                ...chart,
                customMetrics: chart.customMetrics.map(
                    SavedChartModel.convertDbSavedChartAdditionalMetricToAdditionalMetric,
                ),
            }));
    }

    async moveToSpace(
        {
            projectUuid,
            itemUuid: savedChartUuid,
            targetSpaceUuid,
        }: {
            projectUuid: string;
            itemUuid: string;
            targetSpaceUuid: string | null;
        },
        { tx = this.database }: { tx?: Knex } = {},
    ): Promise<void> {
        if (targetSpaceUuid === null) {
            throw new Error('Cannot move saved chart out of a space');
        }

        const space = await tx(SpaceTableName)
            .select('space_id')
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where('space_uuid', targetSpaceUuid)
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .first();

        if (!space) {
            throw new NotFoundError('Space not found');
        }

        const savedChart = await tx(SavedChartsTableName)
            .select(`${SavedChartsTableName}.saved_query_uuid`)
            .where(`${SavedChartsTableName}.saved_query_uuid`, savedChartUuid)
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .first();
        if (!savedChart) {
            throw new NotFoundError('Saved chart not found');
        }

        const updateCount = await tx(SavedChartsTableName)
            // if we move a chart from a dashboard to a space, we need to set the dashboard_uuid to null
            .update({
                project_uuid: projectUuid,
                space_id: space.space_id,
                dashboard_uuid: null,
            })
            .where('saved_query_uuid', savedChartUuid)
            .whereNull('deleted_at');

        if (updateCount !== 1) {
            throw new Error('Failed to move saved chart to space');
        }

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'chart', uuid: savedChartUuid }],
            source: 'SavedChartModel.moveToSpace',
            trx: tx,
        });
    }

    /**
     * Get deleted charts for a project with optional filters
     */
    async getDeletedCharts(
        projectUuid: string,
        filters: DeletedContentFilters,
        paginateArgs?: KnexPaginateArgs,
        userUuid?: string,
    ): Promise<KnexPaginatedData<DeletedDbtChartContentSummary[]>> {
        const query = this.database(SavedChartsTableName)
            .leftJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_uuid`,
                `${SavedChartsTableName}.dashboard_uuid`,
            )
            .innerJoin(SpaceTableName, function spaceJoin() {
                this.on(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${DashboardsTableName}.space_id`,
                ).orOn(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${SavedChartsTableName}.space_id`,
                );
            })
            .innerJoin(
                ProjectTableName,
                `${SpaceTableName}.project_id`,
                `${ProjectTableName}.project_id`,
            )
            .innerJoin(
                OrganizationTableName,
                `${ProjectTableName}.organization_id`,
                `${OrganizationTableName}.organization_id`,
            )
            .leftJoin(
                UserTableName,
                `${SavedChartsTableName}.deleted_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .select<
                {
                    uuid: string;
                    name: string;
                    description: string | null;
                    chart_kind: ChartKind | null;
                    deleted_at: Date;
                    deleted_by_user_uuid: string | null;
                    first_name: string | null;
                    last_name: string | null;
                    space_uuid: string;
                    space_name: string;
                    project_uuid: string;
                    organization_uuid: string;
                }[]
            >([
                `${SavedChartsTableName}.saved_query_uuid as uuid`,
                `${SavedChartsTableName}.name`,
                `${SavedChartsTableName}.description`,
                `${SavedChartsTableName}.last_version_chart_kind as chart_kind`,
                `${SavedChartsTableName}.deleted_at`,
                `${SavedChartsTableName}.deleted_by_user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${SpaceTableName}.space_uuid`,
                `${SpaceTableName}.name as space_name`,
                `${SavedChartsTableName}.project_uuid`,
                `${OrganizationTableName}.organization_uuid`,
            ])
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .whereNotNull(`${SavedChartsTableName}.deleted_at`);

        // Filter by user if not admin (when userUuid is provided)
        if (userUuid) {
            void query.where(
                `${SavedChartsTableName}.deleted_by_user_uuid`,
                userUuid,
            );
        }

        // Apply search filter
        if (filters.search) {
            void query.whereILike(
                `${SavedChartsTableName}.name`,
                `%${filters.search}%`,
            );
        }

        // Apply deletedByUserUuids filter
        if (
            filters.deletedByUserUuids &&
            filters.deletedByUserUuids.length > 0
        ) {
            void query.whereIn(
                `${SavedChartsTableName}.deleted_by_user_uuid`,
                filters.deletedByUserUuids,
            );
        }

        // Order by deleted_at descending (most recently deleted first)
        void query.orderBy(`${SavedChartsTableName}.deleted_at`, 'desc');

        const { pagination, data } = await KnexPaginate.paginate(
            query,
            paginateArgs,
        );

        return {
            pagination,
            data: data.map((chart) => ({
                uuid: chart.uuid,
                name: chart.name,
                description: chart.description,
                contentType: ContentType.CHART as const,
                source: ChartSourceType.DBT_EXPLORE,
                chartKind: chart.chart_kind,
                deletedAt: chart.deleted_at,
                deletedBy: chart.deleted_by_user_uuid
                    ? {
                          userUuid: chart.deleted_by_user_uuid,
                          firstName: chart.first_name ?? '',
                          lastName: chart.last_name ?? '',
                      }
                    : null,
                spaceUuid: chart.space_uuid,
                spaceName: chart.space_name,
                projectUuid: chart.project_uuid,
                organizationUuid: chart.organization_uuid,
            })),
        };
    }

    /**
     * Restore a soft-deleted chart
     */
    async restore(
        savedChartUuid: string,
        options?: { projectUuid?: string },
    ): Promise<void> {
        if (!isValidUuid(savedChartUuid)) {
            throw new NotFoundError('Deleted chart not found');
        }
        const updateQuery = this.database(SavedChartsTableName)
            .update({
                deleted_at: null,
                deleted_by_user_uuid: null,
            })
            .where('saved_query_uuid', savedChartUuid)
            .whereNotNull('deleted_at');
        if (options?.projectUuid) {
            void updateQuery.where('project_uuid', options.projectUuid);
        }
        const updateCount = await updateQuery;

        if (updateCount !== 1) {
            throw new NotFoundError('Deleted chart not found');
        }
    }

    async getCurrentVersionUuids(
        savedChartUuids: UUID[],
        db: Knex = this.database,
    ): Promise<Map<UUID, UUID>> {
        const rows = await db(SavedChartsTableName)
            .select<{ saved_query_uuid: UUID; version_uuid: UUID }[]>(
                'saved_query_uuid',
                db.raw(
                    `${latestSavedChartVersionColumnSql('saved_queries_version_uuid')} as version_uuid`,
                ),
            )
            .whereIn('saved_query_uuid', savedChartUuids);
        return new Map(rows.map((r) => [r.saved_query_uuid, r.version_uuid]));
    }

    /** Like getCurrentVersionUuids, and holds new versions of these charts until the transaction ends. */
    async lockCurrentVersionUuids(
        savedChartUuids: UUID[],
        trx: Knex.Transaction,
    ): Promise<Map<UUID, UUID>> {
        await trx(SavedChartsTableName)
            .select('saved_query_id')
            .whereIn('saved_query_uuid', savedChartUuids)
            .orderBy('saved_query_uuid')
            .forUpdate();
        // Read after the lock, in a new statement, so it sees versions committed while it waited
        return this.getCurrentVersionUuids(savedChartUuids, trx);
    }
}
