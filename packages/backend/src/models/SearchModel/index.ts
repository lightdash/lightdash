import {
    AllChartsSearchResult,
    ChartKind,
    ComposerChartSearchResult,
    ContentType,
    ContentVerificationInfo,
    DashboardChartSummary,
    DashboardSearchResult,
    DashboardTabResult,
    DataAppSearchResult,
    DocumentSearchResult,
    Explore,
    ExploreError,
    ExploreType,
    FieldSearchResult,
    getChartKind,
    hasIntersection,
    isDimension,
    isExploreError,
    isUserManagedExplore,
    NotFoundError,
    SavedChartSearchResult,
    SearchFilters,
    SearchItemType,
    SearchResults,
    SpaceSearchResult,
    SqlChartSearchResult,
    TableErrorSearchResult,
    TableSearchResult,
    TableSelectionType,
    type ApiConnectorType,
    type ChartConfig,
} from '@lightdash/common';
import { Knex } from 'knex';
import {
    AppsTableName,
    AppVersionsTableName,
} from '../../database/entities/apps';
import {
    ComposerChartsTableName,
    ComposerChartVersionsTableName,
} from '../../database/entities/composerCharts';
import { ContentVerificationTableName } from '../../database/entities/contentVerification';
import {
    DashboardsTableName,
    DashboardTabsTableName,
    DashboardVersionsTableName,
} from '../../database/entities/dashboards';
import {
    CachedExploreTableName,
    ProjectTableName,
} from '../../database/entities/projects';
import {
    latestSavedChartVersionColumnSql,
    SavedChartsTableName,
    SavedChartVersionsTableName,
} from '../../database/entities/savedCharts';
import { SavedSqlTableName } from '../../database/entities/savedSql';
import { SpaceTableName } from '../../database/entities/spaces';
import { UserTableName } from '../../database/entities/users';
import KnexPaginate from '../../database/pagination';
import {
    OmnibarSearchTiming,
    timeOmnibarSearch,
    timeOmnibarSearchSync,
} from '../../logging/omnibarSearchTiming';
import { excludeLiveIntegrationsSql } from '../../utils/disabledLiveIntegrations';
import { AppModel } from '../AppModel';
import { ContentVerificationModel } from '../ContentVerificationModel';
import {
    filterByCreatedAt,
    filterByCreatedByUuid,
    filtersCanMatchComposerCharts,
    shouldSearchForType,
} from './utils/filters';
import {
    getExactOrPrefixLabelScore,
    getFullTextSearchFilterSql,
    getFullTextSearchRankCalcSql,
    getRegexFromUserQuery,
    getTableOrFieldMatchCount,
    searchReservingVerified,
} from './utils/search';

type SearchModelArguments = {
    database: Knex;
    contentVerificationModel: ContentVerificationModel;
};

const SEARCH_LIMIT_PER_ITEM_TYPE = 10;

export type SearchContentOptions = {
    fullTextSearchOperator?: 'OR' | 'AND';
    verifiedOnly?: boolean;
};

export class SearchModel {
    private database: Knex;

    private contentVerificationModel: ContentVerificationModel;

    constructor(args: SearchModelArguments) {
        this.database = args.database;
        this.contentVerificationModel = args.contentVerificationModel;
    }

    private async searchSpaces(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
    ): Promise<SpaceSearchResult[]> {
        if (!shouldSearchForType(SearchItemType.SPACE, filters?.type)) {
            return [];
        }

        const searchRankRawSql = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: {
                searchVectorColumn: `${SpaceTableName}.search_vector`,
                searchQuery: query,
            },
            nameColumn: `${SpaceTableName}.name`,
        });

        // Use GIN index filter to reduce rows before computing ts_rank_cd
        const searchFilterSql = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn: `${SpaceTableName}.search_vector`,
            searchQuery: query,
        });

        let subquery = this.database(SpaceTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .column({ uuid: 'space_uuid' }, `${SpaceTableName}.name`, {
                search_rank: searchRankRawSql,
            })
            .where('projects.project_uuid', projectUuid)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .whereRaw(searchFilterSql)
            .orderBy('search_rank', 'desc');

        subquery = filterByCreatedAt(SpaceTableName, subquery, filters);
        subquery = filterByCreatedByUuid(
            subquery,
            {
                join: {
                    joinTableName: UserTableName,
                    joinTableIdColumnName: 'user_id',
                    joinTableUserUuidColumnName: 'user_uuid',
                    tableIdColumnName: 'created_by_user_id',
                },
                tableName: SpaceTableName,
            },
            filters,
        );

        return this.database(SpaceTableName)
            .select()
            .from(subquery.as('spaces_with_rank'))
            .limit(10);
    }

    // Applied inside the ranked subqueries so verified items compete for
    // the result cap among themselves, not against unverified matches.
    private verifiedContentExists(
        projectUuid: string,
        contentType: ContentType,
        contentUuidColumn: string,
    ) {
        return this.database(ContentVerificationTableName)
            .select(this.database.raw('1'))
            .where(`${ContentVerificationTableName}.project_uuid`, projectUuid)
            .where(`${ContentVerificationTableName}.content_type`, contentType)
            .whereRaw(
                `${ContentVerificationTableName}.content_uuid = ${contentUuidColumn}`,
            );
    }

    async searchDashboards(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
        {
            fullTextSearchOperator = 'AND',
            verifiedOnly = false,
        }: SearchContentOptions = {},
    ): Promise<DashboardSearchResult[]> {
        if (!shouldSearchForType(SearchItemType.DASHBOARD, filters?.type)) {
            return [];
        }

        const dashboardSearchRankRawSql = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: {
                searchVectorColumn: `${DashboardsTableName}.search_vector`,
                searchQuery: query,
            },
            fullTextSearchOperator,
            nameColumn: `${DashboardsTableName}.name`,
        });

        const chartSearchRankRawSql = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: {
                searchVectorColumn: `${SavedChartsTableName}.search_vector`,
                searchQuery: query,
            },
            fullTextSearchOperator,
            nameColumn: `${SavedChartsTableName}.name`,
        });

        // GIN index filters - these use indexes instead of computing rank for all rows
        const dashboardSearchFilterSql = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn: `${DashboardsTableName}.search_vector`,
            searchQuery: query,
            fullTextSearchOperator,
        });
        const chartSearchFilterSql = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn: `${SavedChartsTableName}.search_vector`,
            searchQuery: query,
            fullTextSearchOperator,
        });

        const firstVersionJoin = {
            table: this.database.raw(
                `${DashboardVersionsTableName} as first_version`,
            ),
            on: this.database.raw(
                `first_version.dashboard_id = ${DashboardsTableName}.dashboard_id AND first_version.dashboard_version_id = (SELECT MIN(dashboard_version_id) FROM ${DashboardVersionsTableName} WHERE dashboard_id = ${DashboardsTableName}.dashboard_id)`,
            ),
        };
        const lastVersionJoin = {
            table: this.database.raw(
                `${DashboardVersionsTableName} as last_version`,
            ),
            on: this.database.raw(
                `last_version.dashboard_id = ${DashboardsTableName}.dashboard_id AND last_version.dashboard_version_id = (SELECT MAX(dashboard_version_id) FROM ${DashboardVersionsTableName} WHERE dashboard_id = ${DashboardsTableName}.dashboard_id)`,
            ),
        };

        let eligibleDashboards = this.database(DashboardsTableName)
            .innerJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .select(
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardsTableName}.dashboard_uuid`,
            )
            .where(`${DashboardsTableName}.project_uuid`, projectUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`);

        eligibleDashboards = filterByCreatedAt(
            DashboardsTableName,
            eligibleDashboards,
            filters,
        );
        if (verifiedOnly) {
            eligibleDashboards = eligibleDashboards.whereExists(
                this.verifiedContentExists(
                    projectUuid,
                    ContentType.DASHBOARD,
                    `${DashboardsTableName}.dashboard_uuid`,
                ),
            );
        }
        if (filters?.createdByUuid) {
            // Prefilter by any authored version to keep sparse creators cheap;
            // the exact first-version check still runs after grouping.
            eligibleDashboards = eligibleDashboards.whereIn(
                `${DashboardsTableName}.dashboard_id`,
                this.database(DashboardVersionsTableName)
                    .select(`${DashboardVersionsTableName}.dashboard_id`)
                    .where(
                        `${DashboardVersionsTableName}.updated_by_user_uuid`,
                        filters.createdByUuid,
                    ),
            );
        }

        // Reuse chart ranks across ownership and tile matches without carrying
        // chart names and search vectors through the tile joins.
        const matchingCharts = this.database(SavedChartsTableName)
            .select(
                `${SavedChartsTableName}.saved_query_id`,
                `${SavedChartsTableName}.dashboard_uuid`,
                this.database.raw('? as search_rank', [chartSearchRankRawSql]),
            )
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .where(chartSearchFilterSql);

        const nameMatches = this.database(DashboardsTableName)
            .innerJoin(
                'eligible_dashboards',
                'eligible_dashboards.dashboard_id',
                `${DashboardsTableName}.dashboard_id`,
            )
            .select(
                `${DashboardsTableName}.dashboard_id`,
                this.database.raw('NULL::float as search_rank'),
            )
            .where(dashboardSearchFilterSql);

        const directChartMatches = this.database('matching_charts')
            .innerJoin(
                'eligible_dashboards',
                'eligible_dashboards.dashboard_uuid',
                'matching_charts.dashboard_uuid',
            )
            .select(
                'eligible_dashboards.dashboard_id',
                'matching_charts.search_rank',
            );

        // Resolve latest versions as a grouped set, including only dashboards
        // eligible for this search before joining their chart tiles.
        // A heavily saved dashboard can have far more historical tile rows
        // than current ones.
        const currentVersions = this.database(DashboardVersionsTableName)
            .innerJoin(
                'eligible_dashboards',
                'eligible_dashboards.dashboard_id',
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .select(`${DashboardVersionsTableName}.dashboard_id`)
            .max(
                `${DashboardVersionsTableName}.dashboard_version_id as dashboard_version_id`,
            )
            .groupBy(`${DashboardVersionsTableName}.dashboard_id`);

        const tileChartMatches = this.database('matching_charts')
            .innerJoin(
                'dashboard_tile_charts',
                'dashboard_tile_charts.saved_chart_id',
                'matching_charts.saved_query_id',
            )
            .innerJoin(
                currentVersions.as('current_version'),
                'current_version.dashboard_version_id',
                'dashboard_tile_charts.dashboard_version_id',
            )
            .select(
                'current_version.dashboard_id',
                'matching_charts.search_rank',
            );

        const matchedDashboards = this.database
            .from(
                nameMatches
                    .unionAll([directChartMatches, tileChartMatches], true)
                    .as('matches'),
            )
            .select('matches.dashboard_id')
            .max('matches.search_rank as search_rank')
            .groupBy('matches.dashboard_id');

        // Calculate the dashboard's own rank after grouping, so the large
        // aggregation contains only dashboard IDs and numeric chart ranks.
        let rankedCandidates = this.database
            .withNotMaterialized('eligible_dashboards', eligibleDashboards)
            .withMaterialized('matching_charts', matchingCharts)
            .from(matchedDashboards.as('matched_dashboards'))
            .innerJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_id`,
                'matched_dashboards.dashboard_id',
            )
            .select(`${DashboardsTableName}.dashboard_id`)
            .select(
                this.database.raw(
                    'GREATEST(?, matched_dashboards.search_rank) as search_rank',
                    [dashboardSearchRankRawSql],
                ),
            );

        // Keep the exact first-version check after grouping; its correlated MIN
        // can distort row estimates inside the inlined eligibility CTE.
        if (filters?.createdByUuid) {
            rankedCandidates = filterByCreatedByUuid(
                rankedCandidates.leftJoin(
                    firstVersionJoin.table,
                    firstVersionJoin.on,
                ),
                {
                    tableName: 'first_version',
                    tableUserUuidColumnName: 'updated_by_user_uuid',
                },
                filters,
            );
        }
        rankedCandidates = rankedCandidates
            .orderBy('search_rank', 'desc')
            .limit(SEARCH_LIMIT_PER_ITEM_TYPE);

        const dashboards = await this.database
            .from(rankedCandidates.as('dashboards_with_rank'))
            .innerJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_id`,
                'dashboards_with_rank.dashboard_id',
            )
            .leftJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .leftJoin(firstVersionJoin.table, firstVersionJoin.on)
            .leftJoin(lastVersionJoin.table, lastVersionJoin.on)
            .leftJoin(
                `${UserTableName} as created_by_user`,
                `created_by_user.user_uuid`,
                `first_version.updated_by_user_uuid`,
            )
            .leftJoin(
                `${UserTableName} as updated_by_user`,
                `updated_by_user.user_uuid`,
                `last_version.updated_by_user_uuid`,
            )
            .column(
                { uuid: `${DashboardsTableName}.dashboard_uuid` },
                `${DashboardsTableName}.slug`,
                `${DashboardsTableName}.name`,
                `${DashboardsTableName}.description`,
                { projectUuid: `${ProjectTableName}.project_uuid` },
                { spaceUuid: `${SpaceTableName}.space_uuid` },
                'dashboards_with_rank.search_rank',
                { viewsCount: `${DashboardsTableName}.views_count` },
                { firstViewedAt: `${DashboardsTableName}.first_viewed_at` },
                { lastModified: `last_version.created_at` },
                { createdByFirstName: 'created_by_user.first_name' },
                { createdByLastName: 'created_by_user.last_name' },
                { createdByUserUuid: 'created_by_user.user_uuid' },
                { lastUpdatedByFirstName: 'updated_by_user.first_name' },
                { lastUpdatedByLastName: 'updated_by_user.last_name' },
                { lastUpdatedByUserUuid: 'updated_by_user.user_uuid' },
            )
            .orderBy('dashboards_with_rank.search_rank', 'desc');

        const dashboardUuids = dashboards.map((dashboard) => dashboard.uuid);

        const verificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.DASHBOARD,
                dashboardUuids,
            );

        const validationErrors = await this.database('validations')
            .where('project_uuid', projectUuid)
            .whereNull('job_id')
            .whereIn('dashboard_uuid', dashboardUuids)
            .andWhereNot('dashboard_uuid', null)
            .select('validation_uuid', 'validation_id', 'dashboard_uuid')
            .then((rows) =>
                rows.reduce<
                    Record<
                        string,
                        Array<{
                            validationUuid: string;
                            validationId: number | null;
                        }>
                    >
                >((acc, row) => {
                    if (row.dashboard_uuid) {
                        acc[row.dashboard_uuid] = [
                            ...(acc[row.dashboard_uuid] ?? []),
                            {
                                validationUuid: row.validation_uuid,
                                validationId: row.validation_id,
                            },
                        ];
                    }
                    return acc;
                }, {}),
            );

        const directChartsQuery = this.database(SavedChartsTableName)
            .select(
                'dashboard_uuid',
                { uuid: 'saved_query_uuid' },
                'name',
                'description',
                { chartType: 'last_version_chart_kind' },
                'views_count',
            )
            .whereIn('dashboard_uuid', dashboardUuids)
            .whereNull('deleted_at');

        const tileChartsQuery = this.database(DashboardsTableName)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .join(
                'dashboard_versions',
                `${DashboardsTableName}.dashboard_id`,
                'dashboard_versions.dashboard_id',
            )
            .join(
                'dashboard_tiles',
                'dashboard_versions.dashboard_version_id',
                'dashboard_tiles.dashboard_version_id',
            )
            .join('dashboard_tile_charts', function joinTileCharts() {
                this.on(
                    'dashboard_tile_charts.dashboard_version_id',
                    '=',
                    'dashboard_tiles.dashboard_version_id',
                ).andOn(
                    'dashboard_tile_charts.dashboard_tile_uuid',
                    '=',
                    'dashboard_tiles.dashboard_tile_uuid',
                );
            })
            .join(SavedChartsTableName, function nonDeletedChartJoin() {
                this.on(
                    `${SavedChartsTableName}.saved_query_id`,
                    '=',
                    'dashboard_tile_charts.saved_chart_id',
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .select(
                `${DashboardsTableName}.dashboard_uuid`,
                { uuid: `${SavedChartsTableName}.saved_query_uuid` },
                `${SavedChartsTableName}.name`,
                `${SavedChartsTableName}.description`,
                {
                    chartType: `${SavedChartsTableName}.last_version_chart_kind`,
                },
                `${SavedChartsTableName}.views_count`,
            )
            .whereIn(`${DashboardsTableName}.dashboard_uuid`, dashboardUuids)
            .whereRaw(
                `dashboard_versions.dashboard_version_id = (
                        SELECT MAX(dashboard_version_id)
                        FROM dashboard_versions dv2
                        WHERE dv2.dashboard_id = ${DashboardsTableName}.dashboard_id
                    )`,
            );

        const [directCharts, tileCharts] =
            dashboardUuids.length > 0
                ? await Promise.all([directChartsQuery, tileChartsQuery])
                : [];

        const dashboardCharts = [
            ...(directCharts ?? []),
            ...(tileCharts ?? []),
        ];

        const innerChartVerificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.CHART,
                dashboardCharts.map((chart) => chart.uuid),
            );

        const chartsByDashboard = dashboardCharts.reduce<
            Record<
                string,
                Array<{
                    uuid: string;
                    name: string;
                    description: string;
                    chartType: string;
                    viewsCount: number;
                    verification: ContentVerificationInfo | null;
                }>
            >
        >((acc, chart) => {
            if (!acc[chart.dashboard_uuid]) {
                acc[chart.dashboard_uuid] = [];
            }
            acc[chart.dashboard_uuid].push({
                uuid: chart.uuid,
                name: chart.name,
                description: chart.description,
                chartType: chart.chartType,
                viewsCount: chart.views_count,
                verification: innerChartVerificationMap.get(chart.uuid) ?? null,
            });
            return acc;
        }, {});

        return dashboards.map((dashboard) => ({
            ...dashboard,
            validationErrors: validationErrors[dashboard.uuid] || [],
            viewsCount: dashboard.viewsCount || 0,
            firstViewedAt: dashboard.firstViewedAt || null,
            lastModified: dashboard.lastModified || null,
            createdBy: dashboard.createdByUserUuid
                ? {
                      firstName: dashboard.createdByFirstName,
                      lastName: dashboard.createdByLastName,
                      userUuid: dashboard.createdByUserUuid,
                  }
                : null,
            lastUpdatedBy: dashboard.lastUpdatedByUserUuid
                ? {
                      firstName: dashboard.lastUpdatedByFirstName,
                      lastName: dashboard.lastUpdatedByLastName,
                      userUuid: dashboard.lastUpdatedByUserUuid,
                  }
                : null,
            charts: chartsByDashboard[dashboard.uuid] || [],
            verification: verificationMap.get(dashboard.uuid) ?? null,
        }));
    }

    async getDashboardCharts(
        projectUuid: string,
        dashboardUuid: string,
        page: number,
        pageSize: number,
    ): Promise<{
        dashboardName: string;
        charts: DashboardChartSummary[];
        pagination: {
            page: number;
            pageSize: number;
            totalResults: number;
            totalPageCount: number;
        };
    }> {
        const dashboard = await this.database(DashboardsTableName)
            .join(
                SpaceTableName,
                `${SpaceTableName}.space_id`,
                `${DashboardsTableName}.space_id`,
            )
            .join(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .select(
                `${DashboardsTableName}.dashboard_uuid`,
                `${DashboardsTableName}.name`,
            )
            .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .where(`${DashboardsTableName}.project_uuid`, projectUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .first();

        if (!dashboard) {
            throw new NotFoundError(`Dashboard not found: ${dashboardUuid}`);
        }

        // Charts can belong to a dashboard directly (dashboard_uuid on saved_queries)
        // or via dashboard tiles. UNION deduplicates across both sources.
        // Column order must match between both queries (PostgreSQL UNION matches by position).
        const directCharts = this.database(SavedChartsTableName)
            .leftJoin(
                SpaceTableName,
                `${SpaceTableName}.space_id`,
                `${SavedChartsTableName}.space_id`,
            )
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .select(
                { uuid: `${SavedChartsTableName}.saved_query_uuid` },
                `${SavedChartsTableName}.name`,
                `${SavedChartsTableName}.description`,
                {
                    chartType: `${SavedChartsTableName}.last_version_chart_kind`,
                },
                { viewsCount: `${SavedChartsTableName}.views_count` },
                {
                    exploreName: this.database.raw(
                        latestSavedChartVersionColumnSql('explore_name'),
                    ),
                },
            )
            .where(`${SavedChartsTableName}.dashboard_uuid`, dashboardUuid)
            .where((builder) => {
                void builder
                    .whereNull(`${SavedChartsTableName}.space_id`)
                    .orWhere(`${ProjectTableName}.project_uuid`, projectUuid);
            })
            .whereNull(`${SavedChartsTableName}.deleted_at`);

        const tileCharts = this.database(DashboardsTableName)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .join(
                'dashboard_versions',
                `${DashboardsTableName}.dashboard_id`,
                'dashboard_versions.dashboard_id',
            )
            .join(
                'dashboard_tiles',
                'dashboard_versions.dashboard_version_id',
                'dashboard_tiles.dashboard_version_id',
            )
            .join('dashboard_tile_charts', function joinTileCharts() {
                this.on(
                    'dashboard_tile_charts.dashboard_version_id',
                    '=',
                    'dashboard_tiles.dashboard_version_id',
                ).andOn(
                    'dashboard_tile_charts.dashboard_tile_uuid',
                    '=',
                    'dashboard_tiles.dashboard_tile_uuid',
                );
            })
            .join(SavedChartsTableName, function nonDeletedChartJoin() {
                this.on(
                    `${SavedChartsTableName}.saved_query_id`,
                    '=',
                    'dashboard_tile_charts.saved_chart_id',
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .leftJoin(
                `${SpaceTableName} as chart_space`,
                'chart_space.space_id',
                `${SavedChartsTableName}.space_id`,
            )
            .leftJoin(
                `${ProjectTableName} as chart_project`,
                'chart_project.project_id',
                'chart_space.project_id',
            )
            .select(
                { uuid: `${SavedChartsTableName}.saved_query_uuid` },
                `${SavedChartsTableName}.name`,
                `${SavedChartsTableName}.description`,
                {
                    chartType: `${SavedChartsTableName}.last_version_chart_kind`,
                },
                { viewsCount: `${SavedChartsTableName}.views_count` },
                {
                    exploreName: this.database.raw(
                        latestSavedChartVersionColumnSql('explore_name'),
                    ),
                },
            )
            .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .where((builder) => {
                void builder
                    .where(function dashboardOwnedChart() {
                        void this.whereNull(
                            `${SavedChartsTableName}.space_id`,
                        ).where(
                            `${SavedChartsTableName}.dashboard_uuid`,
                            dashboardUuid,
                        );
                    })
                    .orWhere('chart_project.project_uuid', projectUuid);
            })
            .whereRaw(
                `dashboard_versions.dashboard_version_id = (
                    SELECT MAX(dashboard_version_id)
                    FROM dashboard_versions dv2
                    WHERE dv2.dashboard_id = ${DashboardsTableName}.dashboard_id
                )`,
            );

        type ChartRow = {
            uuid: string;
            name: string;
            description: string;
            chartType: ChartKind;
            viewsCount: number;
            exploreName: string;
        };

        const chartsQuery = this.database
            .from(
                this.database.raw(`(? UNION ?) as dashboard_charts`, [
                    directCharts,
                    tileCharts,
                ]),
            )
            .select<ChartRow[]>('*');

        const { data: charts, pagination } = await KnexPaginate.paginate(
            chartsQuery,
            { page, pageSize },
        );

        const chartVerificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.CHART,
                charts.map((chart) => chart.uuid),
            );

        return {
            dashboardName: dashboard.name,
            charts: charts.map((chart) => ({
                uuid: chart.uuid,
                name: chart.name,
                description: chart.description,
                chartType: chart.chartType,
                viewsCount: chart.viewsCount,
                exploreName: chart.exploreName,
                verification: chartVerificationMap.get(chart.uuid) ?? null,
            })),
            pagination: {
                page,
                pageSize,
                totalResults: pagination?.totalResults ?? 0,
                totalPageCount: pagination?.totalPageCount ?? 0,
            },
        };
    }

    private async searchDashboardTabs(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
    ): Promise<DashboardTabResult[]> {
        if (!shouldSearchForType(SearchItemType.DASHBOARD_TAB, filters?.type)) {
            return [];
        }

        const reducedDashboardTabs = 'reduced_dashboard_tabs';
        const dashboardTabs = await this.database
            .withMaterialized(reducedDashboardTabs, (queryBuilder) =>
                queryBuilder
                    .select(
                        `${DashboardTabsTableName}.uuid`,
                        `${DashboardTabsTableName}.dashboard_id`,
                        `${DashboardTabsTableName}.name`,
                    )
                    .from(DashboardTabsTableName)
                    .where(
                        `${DashboardTabsTableName}.name`,
                        'ilike',
                        this.database.raw('?', [`%${query}%`]),
                    )
                    .groupBy(
                        `${DashboardTabsTableName}.uuid`,
                        `${DashboardTabsTableName}.dashboard_id`,
                        `${DashboardTabsTableName}.name`,
                    ),
            )
            .from(reducedDashboardTabs)
            .innerJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${reducedDashboardTabs}.dashboard_id`,
            )
            .leftJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .column<DashboardTabResult[]>(
                { uuid: `${reducedDashboardTabs}.uuid` },
                { name: `${reducedDashboardTabs}.name` },
                { dashboardUuid: `${DashboardsTableName}.dashboard_uuid` },
                { dashboardSlug: `${DashboardsTableName}.slug` },
                { dashboardName: `${DashboardsTableName}.name` },
                { spaceUuid: `${SpaceTableName}.space_uuid` },
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .where(`${DashboardsTableName}.project_uuid`, projectUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .distinctOn(`${reducedDashboardTabs}.uuid`);

        return dashboardTabs;
    }

    private async searchCharts(
        searchTable: {
            name: string;
            uuidColumnName: string;
        },
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
        {
            fullTextSearchOperator = 'AND',
            verifiedOnly = false,
        }: SearchContentOptions = {},
    ) {
        const { name: tableName, uuidColumnName } = searchTable;

        const searchRankRawSql = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: {
                searchVectorColumn: `${tableName}.search_vector`,
                searchQuery: query,
            },
            fullTextSearchOperator,
            nameColumn: `${tableName}.name`,
        });

        // Use GIN index filter to reduce rows before computing ts_rank_cd
        const searchFilterSql = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn: `${tableName}.search_vector`,
            searchQuery: query,
            fullTextSearchOperator,
        });

        // Needs to be a subquery to be able to use the search rank column to filter out 0 rank results
        let subquery = this.database(tableName)
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${tableName}.dashboard_uuid`,
                    '=',
                    `${DashboardsTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            // Two separate joins to avoid OR condition (which causes Cartesian product)
            .leftJoin(
                `${SpaceTableName} as direct_space`,
                `${tableName}.space_uuid`,
                `direct_space.space_uuid`,
            )
            .leftJoin(
                `${SpaceTableName} as dashboard_space`,
                `${DashboardsTableName}.space_id`,
                `dashboard_space.space_id`,
            )
            .innerJoin(
                ProjectTableName,
                this.database.raw(
                    `${ProjectTableName}.project_id = COALESCE(direct_space.project_id, dashboard_space.project_id)`,
                ),
            )
            .leftJoin(
                `${UserTableName} as created_by_user`,
                `created_by_user.user_uuid`,
                `${tableName}.created_by_user_uuid`,
            )
            .leftJoin(
                `${UserTableName} as updated_by_user`,
                `updated_by_user.user_uuid`,
                `${tableName}.last_version_updated_by_user_uuid`,
            )
            .column(
                { uuid: uuidColumnName },
                `${tableName}.slug`,
                `${tableName}.name`,
                `${tableName}.description`,
                {
                    chartType: `${tableName}.last_version_chart_kind`,
                },
                { dashboardUuid: `${tableName}.dashboard_uuid` },
                { spaceUuid: `${tableName}.space_uuid` },
                { projectUuid: `${ProjectTableName}.project_uuid` },
                { viewsCount: `${tableName}.views_count` },
                { firstViewedAt: `${tableName}.first_viewed_at` },
                { lastModified: `${tableName}.last_version_updated_at` },
                { createdByFirstName: 'created_by_user.first_name' },
                { createdByLastName: 'created_by_user.last_name' },
                { createdByUserUuid: 'created_by_user.user_uuid' },
                { lastUpdatedByFirstName: 'updated_by_user.first_name' },
                { lastUpdatedByLastName: 'updated_by_user.last_name' },
                { lastUpdatedByUserUuid: 'updated_by_user.user_uuid' },
                { search_rank: searchRankRawSql },
            )
            .whereNull(`${tableName}.deleted_at`)
            // Exclude charts in deleted spaces (either direct or via dashboard)
            .where(function excludeDeletedSpaces() {
                void this.whereNull('direct_space.deleted_at').orWhereNull(
                    'direct_space.space_uuid',
                );
            })
            .where(function excludeDeletedDashboardSpaces() {
                void this.whereNull('dashboard_space.deleted_at').orWhereNull(
                    'dashboard_space.space_uuid',
                );
            })
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .where(`${tableName}.project_uuid`, projectUuid)
            .whereRaw(searchFilterSql)
            .orderBy('search_rank', 'desc');

        subquery = filterByCreatedAt(tableName, subquery, filters);
        subquery = filterByCreatedByUuid(
            subquery,
            {
                tableName,
                tableUserUuidColumnName: 'created_by_user_uuid',
            },
            filters,
        );

        if (verifiedOnly) {
            subquery = subquery.whereExists(
                this.verifiedContentExists(
                    projectUuid,
                    ContentType.CHART,
                    `${tableName}.${uuidColumnName}`,
                ),
            );
        }

        const charts = await this.database(tableName)
            .select()
            .from(subquery.as('saved_charts_with_rank'))
            .limit(10);

        return charts.map((chart) => ({
            ...chart,
            chartSource: 'sql' as const,
            viewsCount: chart.viewsCount || 0,
            firstViewedAt: chart.firstViewedAt || null,
            lastModified: chart.lastModified || null,
            createdBy: chart.createdByUserUuid
                ? {
                      firstName: chart.createdByFirstName,
                      lastName: chart.createdByLastName,
                      userUuid: chart.createdByUserUuid,
                  }
                : null,
            lastUpdatedBy: chart.lastUpdatedByUserUuid
                ? {
                      firstName: chart.lastUpdatedByFirstName,
                      lastName: chart.lastUpdatedByLastName,
                      userUuid: chart.lastUpdatedByUserUuid,
                  }
                : null,
        }));
    }

    private async searchSqlCharts(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
        {
            fullTextSearchOperator = 'AND',
            verifiedOnly = false,
        }: SearchContentOptions = {},
    ): Promise<SqlChartSearchResult[]> {
        if (!shouldSearchForType(SearchItemType.SQL_CHART, filters?.type)) {
            return [];
        }

        return this.searchCharts(
            {
                name: SavedSqlTableName,
                uuidColumnName: 'saved_sql_uuid',
            },
            projectUuid,
            query,
            filters,
            { fullTextSearchOperator, verifiedOnly },
        );
    }

    private async searchSavedCharts(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
        {
            fullTextSearchOperator = 'AND',
            verifiedOnly = false,
        }: SearchContentOptions = {},
    ): Promise<SavedChartSearchResult[]> {
        if (!shouldSearchForType(SearchItemType.CHART, filters?.type)) {
            return [];
        }

        const searchRankRawSql = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: {
                searchVectorColumn: `${SavedChartsTableName}.search_vector`,
                searchQuery: query,
            },
            fullTextSearchOperator,
            nameColumn: `${SavedChartsTableName}.name`,
        });

        // Use GIN index filter to reduce rows before computing ts_rank_cd
        const searchFilterSql = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn: `${SavedChartsTableName}.search_vector`,
            searchQuery: query,
            fullTextSearchOperator,
        });

        // Needs to be a subquery to be able to use the search rank column to filter out 0 rank results
        let subquery = this.database(SavedChartsTableName)
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${SavedChartsTableName}.dashboard_uuid`,
                    '=',
                    `${DashboardsTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .leftJoin(
                SpaceTableName,
                this.database.raw(
                    `${SpaceTableName}.space_id = COALESCE(${SavedChartsTableName}.space_id, ${DashboardsTableName}.space_id)`,
                ),
            )
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .leftJoin(
                this.database.raw(`saved_queries_versions as first_version`),
                this.database.raw(
                    `first_version.saved_query_id = ${SavedChartsTableName}.saved_query_id AND first_version.saved_queries_version_id = (SELECT MIN(saved_queries_version_id) FROM saved_queries_versions WHERE saved_query_id = ${SavedChartsTableName}.saved_query_id)`,
                ),
            )
            .leftJoin(
                `${UserTableName} as created_by_user`,
                `created_by_user.user_uuid`,
                `first_version.updated_by_user_uuid`,
            )
            .leftJoin(
                `${UserTableName} as updated_by_user`,
                `updated_by_user.user_uuid`,
                `${SavedChartsTableName}.last_version_updated_by_user_uuid`,
            )
            .column(
                { uuid: 'saved_query_uuid' },
                `${SavedChartsTableName}.slug`,
                `${SavedChartsTableName}.name`,
                `${SavedChartsTableName}.description`,
                {
                    chartType: `${SavedChartsTableName}.last_version_chart_kind`,
                },
                { dashboardUuid: `${SavedChartsTableName}.dashboard_uuid` },
                { spaceUuid: 'space_uuid' },
                { projectUuid: `${ProjectTableName}.project_uuid` },
                { search_rank: searchRankRawSql },
                { viewsCount: `${SavedChartsTableName}.views_count` },
                { firstViewedAt: `${SavedChartsTableName}.first_viewed_at` },
                {
                    lastModified: `${SavedChartsTableName}.last_version_updated_at`,
                },
                { createdByFirstName: 'created_by_user.first_name' },
                { createdByLastName: 'created_by_user.last_name' },
                { createdByUserUuid: 'created_by_user.user_uuid' },
                { lastUpdatedByFirstName: 'updated_by_user.first_name' },
                { lastUpdatedByLastName: 'updated_by_user.last_name' },
                { lastUpdatedByUserUuid: 'updated_by_user.user_uuid' },
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .whereRaw(searchFilterSql)
            .orderBy('search_rank', 'desc');

        subquery = filterByCreatedAt(SavedChartsTableName, subquery, filters);
        subquery = filterByCreatedByUuid(
            subquery,
            {
                tableName: SavedChartsTableName,
                tableUserUuidColumnName: 'last_version_updated_by_user_uuid',
            },
            filters,
        );

        if (verifiedOnly) {
            subquery = subquery.whereExists(
                this.verifiedContentExists(
                    projectUuid,
                    ContentType.CHART,
                    `${SavedChartsTableName}.saved_query_uuid`,
                ),
            );
        }

        const savedCharts = await this.database(SavedChartsTableName)
            .select()
            .from(subquery.as('saved_charts_with_rank'))
            .limit(10);

        const chartUuids = savedCharts.map((chart) => chart.uuid);

        const savedChartVerificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.CHART,
                chartUuids,
            );

        const validationErrors = await this.database('validations')
            .where('project_uuid', projectUuid)
            .whereNull('job_id')
            .whereIn('saved_chart_uuid', chartUuids)
            .andWhereNot('saved_chart_uuid', null)
            .select('validation_uuid', 'validation_id', 'saved_chart_uuid')
            .then((rows) =>
                rows.reduce<
                    Record<
                        string,
                        Array<{
                            validationUuid: string;
                            validationId: number | null;
                        }>
                    >
                >((acc, row) => {
                    if (row.saved_chart_uuid) {
                        acc[row.saved_chart_uuid] = [
                            ...(acc[row.saved_chart_uuid] ?? []),
                            {
                                validationUuid: row.validation_uuid,
                                validationId: row.validation_id,
                            },
                        ];
                    }
                    return acc;
                }, {}),
            );

        return savedCharts.map((chart) => ({
            ...chart,
            validationErrors: validationErrors[chart.uuid] || [],
            viewsCount: chart.viewsCount || 0,
            firstViewedAt: chart.firstViewedAt || null,
            lastModified: chart.lastModified || null,
            createdBy: chart.createdByUserUuid
                ? {
                      firstName: chart.createdByFirstName,
                      lastName: chart.createdByLastName,
                      userUuid: chart.createdByUserUuid,
                  }
                : null,
            lastUpdatedBy: chart.lastUpdatedByUserUuid
                ? {
                      firstName: chart.lastUpdatedByFirstName,
                      lastName: chart.lastUpdatedByLastName,
                      userUuid: chart.lastUpdatedByUserUuid,
                  }
                : null,
            verification: savedChartVerificationMap.get(chart.uuid) ?? null,
        }));
    }

    async searchDocuments(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
    ): Promise<DocumentSearchResult[]> {
        if (
            filters?.verifiedOnly ||
            !shouldSearchForType(SearchItemType.DOCUMENT, filters?.type)
        ) {
            return [];
        }
        const searchRank = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: {
                searchVectorColumn: 'documents.search_vector',
                searchQuery: query,
            },
            nameColumn: 'documents.name',
        });
        const searchFilter = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn: 'documents.search_vector',
            searchQuery: query,
        });
        const baseQuery = this.database('documents')
            .innerJoin('spaces', 'spaces.space_id', 'documents.space_id')
            .leftJoin(
                'users as creator',
                'creator.user_uuid',
                'documents.created_by_user_uuid',
            )
            .select(
                { uuid: 'documents.document_uuid' },
                'documents.slug',
                'documents.name',
                'documents.description',
                { projectUuid: 'documents.project_uuid' },
                { spaceUuid: 'spaces.space_uuid' },
                { search_rank: searchRank },
                { firstName: 'creator.first_name' },
                { lastName: 'creator.last_name' },
                { userUuid: 'creator.user_uuid' },
            )
            .where('documents.project_uuid', projectUuid)
            .whereNull('documents.deleted_at')
            .whereNull('spaces.deleted_at')
            .whereRaw(searchFilter)
            .orderBy('search_rank', 'desc')
            .orderBy('documents.document_uuid')
            .limit(SEARCH_LIMIT_PER_ITEM_TYPE);
        const dateFiltered = filterByCreatedAt('documents', baseQuery, filters);
        const rows: (Omit<DocumentSearchResult, 'createdBy'> & {
            firstName: string | null;
            lastName: string | null;
            userUuid: string | null;
        })[] = await filterByCreatedByUuid(
            dateFiltered,
            {
                tableName: 'documents',
                tableUserUuidColumnName: 'created_by_user_uuid',
            },
            filters,
        );
        return rows.map(({ firstName, lastName, userUuid, ...document }) => ({
            ...document,
            createdBy: userUuid
                ? {
                      firstName: firstName ?? '',
                      lastName: lastName ?? '',
                      userUuid,
                  }
                : null,
        }));
    }

    async searchComposerCharts(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
        {
            fullTextSearchOperator = 'AND',
        }: Pick<SearchContentOptions, 'fullTextSearchOperator'> = {},
    ): Promise<ComposerChartSearchResult[]> {
        if (!filtersCanMatchComposerCharts(filters)) return [];
        const searchVectorColumn = `${ComposerChartsTableName}.search_vector`;
        const searchRank = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: { searchVectorColumn, searchQuery: query },
            fullTextSearchOperator,
            nameColumn: `${ComposerChartsTableName}.name`,
        });
        const searchFilter = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn,
            searchQuery: query,
            fullTextSearchOperator,
        });
        // Space-owned only: the inner join on space_uuid drops dashboard-owned charts
        const baseQuery = this.database(ComposerChartsTableName)
            .innerJoin(
                SpaceTableName,
                `${SpaceTableName}.space_uuid`,
                `${ComposerChartsTableName}.space_uuid`,
            )
            .leftJoin(
                `${UserTableName} as creator`,
                'creator.user_uuid',
                `${ComposerChartsTableName}.created_by_user_uuid`,
            )
            .select(
                { uuid: `${ComposerChartsTableName}.composer_chart_uuid` },
                `${ComposerChartsTableName}.slug`,
                `${ComposerChartsTableName}.name`,
                `${ComposerChartsTableName}.description`,
                { projectUuid: `${ComposerChartsTableName}.project_uuid` },
                { spaceUuid: `${SpaceTableName}.space_uuid` },
                { search_rank: searchRank },
                { firstName: 'creator.first_name' },
                { lastName: 'creator.last_name' },
                { userUuid: 'creator.user_uuid' },
            )
            .where(`${ComposerChartsTableName}.project_uuid`, projectUuid)
            .whereNull(`${ComposerChartsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .whereRaw(searchFilter)
            .orderBy('search_rank', 'desc')
            .orderBy(`${ComposerChartsTableName}.composer_chart_uuid`)
            .limit(SEARCH_LIMIT_PER_ITEM_TYPE);
        const dateFiltered = filterByCreatedAt(
            ComposerChartsTableName,
            baseQuery,
            filters,
        );
        const rows: (Omit<
            ComposerChartSearchResult,
            'createdBy' | 'chartType'
        > & {
            firstName: string | null;
            lastName: string | null;
            userUuid: string | null;
        })[] = await filterByCreatedByUuid(
            dateFiltered,
            {
                tableName: ComposerChartsTableName,
                tableUserUuidColumnName: 'created_by_user_uuid',
            },
            filters,
        );
        if (rows.length === 0) return [];

        // Stored charts passed the strict chart parser when written
        const latestChartConfigs = await this.database(
            ComposerChartVersionsTableName,
        )
            .distinctOn('composer_chart_uuid')
            .select<
                { composer_chart_uuid: string; chart_config: ChartConfig }[]
            >(
                'composer_chart_uuid',
                this.database.raw(`chart -> 'chartConfig' AS chart_config`),
            )
            .whereIn(
                'composer_chart_uuid',
                rows.map(({ uuid }) => uuid),
            )
            .orderBy([
                { column: 'composer_chart_uuid' },
                { column: 'created_at', order: 'desc' },
            ]);
        const chartKindOf = ({ type, config }: ChartConfig) => {
            // A cartesian config the strict parser accepts can still throw here
            try {
                return getChartKind(type, config) ?? null;
            } catch {
                return null;
            }
        };
        const chartKindByUuid = new Map(
            latestChartConfigs.map(({ composer_chart_uuid, chart_config }) => [
                composer_chart_uuid,
                chartKindOf(chart_config),
            ]),
        );

        return rows.map(({ firstName, lastName, userUuid, ...chart }) => ({
            ...chart,
            chartType: chartKindByUuid.get(chart.uuid) ?? null,
            createdBy: userUuid
                ? {
                      firstName: firstName ?? '',
                      lastName: lastName ?? '',
                      userUuid,
                  }
                : null,
        }));
    }

    async searchDataApps(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
        {
            fullTextSearchOperator = 'AND',
            verifiedOnly = false,
        }: SearchContentOptions = {},
    ): Promise<DataAppSearchResult[]> {
        if (!shouldSearchForType(SearchItemType.DATA_APP, filters?.type)) {
            return [];
        }

        const searchRankRawSql = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: {
                searchVectorColumn: `${AppsTableName}.search_vector`,
                searchQuery: query,
            },
            nameColumn: `${AppsTableName}.name`,
            fullTextSearchOperator,
        });

        const searchFilterSql = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn: `${AppsTableName}.search_vector`,
            searchQuery: query,
            fullTextSearchOperator,
        });

        // Only surface apps that have at least one ready version — apps that
        // have only ever been building or errored have no preview to land on.
        const hasReadyVersionSql = this.database.raw(
            `EXISTS (
                SELECT 1 FROM ?? v
                WHERE v.app_id = ??.app_id AND v.status = 'ready'
            )`,
            [AppVersionsTableName, AppsTableName],
        );

        let subquery = this.database(AppsTableName)
            .leftJoin(
                `${UserTableName} as created_by_user`,
                `created_by_user.user_uuid`,
                `${AppsTableName}.created_by_user_uuid`,
            )
            .column(
                { uuid: `${AppsTableName}.app_id` },
                `${AppsTableName}.slug`,
                `${AppsTableName}.name`,
                `${AppsTableName}.description`,
                { spaceUuid: `${AppsTableName}.space_uuid` },
                { projectUuid: `${AppsTableName}.project_uuid` },
                { search_rank: searchRankRawSql },
                { viewsCount: `${AppsTableName}.views_count` },
                { createdByFirstName: 'created_by_user.first_name' },
                { createdByLastName: 'created_by_user.last_name' },
                { createdByUserUuid: 'created_by_user.user_uuid' },
            )
            .where(`${AppsTableName}.project_uuid`, projectUuid)
            .whereNull(`${AppsTableName}.deleted_at`)
            .whereRaw(hasReadyVersionSql)
            .whereRaw(searchFilterSql)
            .orderBy('search_rank', 'desc');

        // Custom chart types are not data apps — they have their own gallery
        // and must not surface as "Data app" search results.
        AppModel.applyDataAppVizsFilter(subquery, 'exclude');

        if (verifiedOnly) {
            subquery = subquery.whereExists(
                this.verifiedContentExists(
                    projectUuid,
                    ContentType.DATA_APP,
                    `${AppsTableName}.app_id`,
                ),
            );
        }

        subquery = filterByCreatedAt(AppsTableName, subquery, filters);
        subquery = filterByCreatedByUuid(
            subquery,
            {
                tableName: AppsTableName,
                tableUserUuidColumnName: 'created_by_user_uuid',
            },
            filters,
        );

        const apps = await this.database(AppsTableName)
            .select()
            .from(subquery.as('apps_with_rank'))
            .limit(SEARCH_LIMIT_PER_ITEM_TYPE);

        return apps.map((app) => ({
            uuid: app.uuid,
            slug: app.slug,
            name: app.name,
            description: app.description,
            spaceUuid: app.spaceUuid,
            projectUuid: app.projectUuid,
            search_rank: app.search_rank,
            viewsCount: app.viewsCount || 0,
            createdBy: app.createdByUserUuid
                ? {
                      firstName: app.createdByFirstName,
                      lastName: app.createdByLastName,
                      userUuid: app.createdByUserUuid,
                  }
                : null,
        }));
    }

    async searchAllCharts(
        projectUuid: string,
        query: string,
        {
            fullTextSearchOperator = 'AND',
            verifiedOnly = false,
        }: SearchContentOptions = {},
    ): Promise<Array<AllChartsSearchResult>> {
        const savedChartsSearchRankRawSql = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: {
                searchVectorColumn: `${SavedChartsTableName}.search_vector`,
                searchQuery: query,
            },
            fullTextSearchOperator,
            nameColumn: `${SavedChartsTableName}.name`,
        });

        // GIN index filter for saved charts
        const savedChartsSearchFilterSql = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn: `${SavedChartsTableName}.search_vector`,
            searchQuery: query,
            fullTextSearchOperator,
        });

        const savedChartsSubquery = this.database(SavedChartsTableName)
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${SavedChartsTableName}.dashboard_uuid`,
                    '=',
                    `${DashboardsTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .leftJoin(
                SpaceTableName,
                this.database.raw(
                    `${SpaceTableName}.space_id = COALESCE(${SavedChartsTableName}.space_id, ${DashboardsTableName}.space_id)`,
                ),
            )
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .leftJoin(
                this.database.raw(
                    `saved_queries_versions as saved_chart_first_version`,
                ),
                this.database.raw(
                    `saved_chart_first_version.saved_query_id = ${SavedChartsTableName}.saved_query_id AND saved_chart_first_version.saved_queries_version_id = (SELECT MIN(saved_queries_version_id) FROM saved_queries_versions WHERE saved_query_id = ${SavedChartsTableName}.saved_query_id)`,
                ),
            )
            .leftJoin(
                `${UserTableName} as saved_chart_created_by_user`,
                `saved_chart_created_by_user.user_uuid`,
                `saved_chart_first_version.updated_by_user_uuid`,
            )
            .leftJoin(
                `${UserTableName} as saved_chart_updated_by_user`,
                `saved_chart_updated_by_user.user_uuid`,
                `${SavedChartsTableName}.last_version_updated_by_user_uuid`,
            )
            .column(
                { uuid: 'saved_query_uuid' },
                `${SavedChartsTableName}.slug`,
                `${SavedChartsTableName}.name`,
                `${SavedChartsTableName}.description`,
                {
                    chartType: `${SavedChartsTableName}.last_version_chart_kind`,
                },
                { dashboardUuid: `${SavedChartsTableName}.dashboard_uuid` },
                { spaceUuid: `${SpaceTableName}.space_uuid` },
                { search_rank: savedChartsSearchRankRawSql },
                { projectUuid: `${ProjectTableName}.project_uuid` },
                { viewsCount: `${SavedChartsTableName}.views_count` },
                { firstViewedAt: `${SavedChartsTableName}.first_viewed_at` },
                {
                    lastModified: `${SavedChartsTableName}.last_version_updated_at`,
                },
                {
                    createdByFirstName:
                        'saved_chart_created_by_user.first_name',
                },
                { createdByLastName: 'saved_chart_created_by_user.last_name' },
                { createdByUserUuid: 'saved_chart_created_by_user.user_uuid' },
                {
                    lastUpdatedByFirstName:
                        'saved_chart_updated_by_user.first_name',
                },
                {
                    lastUpdatedByLastName:
                        'saved_chart_updated_by_user.last_name',
                },
                {
                    lastUpdatedByUserUuid:
                        'saved_chart_updated_by_user.user_uuid',
                },
                this.database.raw('? as chart_source', ['saved']),
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .where(`${SavedChartsTableName}.project_uuid`, projectUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .whereRaw(savedChartsSearchFilterSql);

        const savedSqlSearchRankRawSql = getFullTextSearchRankCalcSql({
            database: this.database,
            variables: {
                searchVectorColumn: `${SavedSqlTableName}.search_vector`,
                searchQuery: query,
            },
            fullTextSearchOperator,
            nameColumn: `${SavedSqlTableName}.name`,
        });

        // GIN index filter for SQL charts
        const savedSqlSearchFilterSql = getFullTextSearchFilterSql({
            database: this.database,
            searchVectorColumn: `${SavedSqlTableName}.search_vector`,
            searchQuery: query,
            fullTextSearchOperator,
        });

        const savedSqlSubquery = this.database(SavedSqlTableName)
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${SavedSqlTableName}.dashboard_uuid`,
                    '=',
                    `${DashboardsTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            // Two separate joins to avoid OR condition (which causes Cartesian product)
            .leftJoin(
                `${SpaceTableName} as direct_space`,
                `${SavedSqlTableName}.space_uuid`,
                `direct_space.space_uuid`,
            )
            .leftJoin(
                `${SpaceTableName} as dashboard_space`,
                `${DashboardsTableName}.space_id`,
                `dashboard_space.space_id`,
            )
            .innerJoin(
                ProjectTableName,
                this.database.raw(
                    `${ProjectTableName}.project_id = COALESCE(direct_space.project_id, dashboard_space.project_id)`,
                ),
            )
            .leftJoin(
                `${UserTableName} as sql_chart_created_by_user`,
                `sql_chart_created_by_user.user_uuid`,
                `${SavedSqlTableName}.created_by_user_uuid`,
            )
            .leftJoin(
                `${UserTableName} as sql_chart_updated_by_user`,
                `sql_chart_updated_by_user.user_uuid`,
                `${SavedSqlTableName}.last_version_updated_by_user_uuid`,
            )
            .column(
                { uuid: 'saved_sql_uuid' },
                `${SavedSqlTableName}.slug`,
                `${SavedSqlTableName}.name`,
                `${SavedSqlTableName}.description`,
                {
                    chartType: `${SavedSqlTableName}.last_version_chart_kind`,
                },
                { dashboardUuid: `${SavedSqlTableName}.dashboard_uuid` },
                { spaceUuid: `${SavedSqlTableName}.space_uuid` },
                { search_rank: savedSqlSearchRankRawSql },
                { projectUuid: `${ProjectTableName}.project_uuid` },
                // Need to add null values for saved chart specific fields to match union structure
                // Cast nulls to proper types to avoid UNION type mismatch
                this.database.raw('null::integer as "viewsCount"'),
                this.database.raw('null::timestamp as "firstViewedAt"'),
                this.database.raw('null::timestamp as "lastModified"'),
                this.database.raw(
                    'sql_chart_created_by_user.first_name as "createdByFirstName"',
                ),
                this.database.raw(
                    'sql_chart_created_by_user.last_name as "createdByLastName"',
                ),
                this.database.raw(
                    'sql_chart_created_by_user.user_uuid as "createdByUserUuid"',
                ),
                this.database.raw(
                    'sql_chart_updated_by_user.first_name as "lastUpdatedByFirstName"',
                ),
                this.database.raw(
                    'sql_chart_updated_by_user.last_name as "lastUpdatedByLastName"',
                ),
                this.database.raw(
                    'sql_chart_updated_by_user.user_uuid as "lastUpdatedByUserUuid"',
                ),
                this.database.raw('? as chart_source', ['sql']),
            )
            .whereNull(`${SavedSqlTableName}.deleted_at`)
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .where(`${SavedSqlTableName}.project_uuid`, projectUuid)
            .whereRaw(savedSqlSearchFilterSql);

        if (verifiedOnly) {
            savedChartsSubquery.whereExists(
                this.verifiedContentExists(
                    projectUuid,
                    ContentType.CHART,
                    `${SavedChartsTableName}.saved_query_uuid`,
                ),
            );
            savedSqlSubquery.whereExists(
                this.verifiedContentExists(
                    projectUuid,
                    ContentType.CHART,
                    `${SavedSqlTableName}.saved_sql_uuid`,
                ),
            );
        }

        // Type-safe union by ensuring both subqueries have identical column structure
        const unionQuery = this.database
            .select<{
                uuid: string;
                slug: string;
                name: string;
                description: string;
                chartType: string;
                spaceUuid: string;
                search_rank: number;
                projectUuid: string;
                viewsCount: number;
                firstViewedAt: string;
                lastModified: string;
                createdByFirstName: string;
                createdByLastName: string;
                createdByUserUuid: string;
                lastUpdatedByFirstName: string;
                lastUpdatedByLastName: string;
                lastUpdatedByUserUuid: string;
                chart_source: 'saved' | 'sql';
            }>()
            .from(savedChartsSubquery.as('saved_charts'))
            .unionAll(
                this.database
                    .select()
                    .from(savedSqlSubquery.as(SavedSqlTableName)),
            );

        const results = await this.database
            .select<
                Array<{
                    uuid: string;
                    slug: string;
                    name: string;
                    description: string;
                    chartType: string;
                    dashboardUuid: string | null;
                    spaceUuid: string;
                    search_rank: number;
                    projectUuid: string;
                    viewsCount: number;
                    firstViewedAt: string;
                    lastModified: string;
                    createdByFirstName: string;
                    createdByLastName: string;
                    createdByUserUuid: string;
                    lastUpdatedByFirstName: string;
                    lastUpdatedByLastName: string;
                    lastUpdatedByUserUuid: string;
                    chart_source: 'saved' | 'sql';
                }>
            >('*')
            .from(unionQuery.as('all_charts_with_rank'))
            .orderBy('search_rank', 'desc')
            .limit(20);

        const chartUuids = results.map((r) => r.uuid);
        const chartVerificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.CHART,
                chartUuids,
            );

        return results.map((result) => ({
            uuid: result.uuid,
            slug: result.slug,
            name: result.name,
            description: result.description,
            chartType: result.chartType as ChartKind, // ChartKind type from database
            dashboardUuid: result.dashboardUuid,
            spaceUuid: result.spaceUuid,
            search_rank: result.search_rank,
            projectUuid: result.projectUuid,
            viewsCount: result.viewsCount || 0,
            firstViewedAt: result.firstViewedAt || null,
            lastModified: result.lastModified || null,
            chartSource: result.chart_source as 'saved' | 'sql',
            createdBy: result.createdByUserUuid
                ? {
                      firstName: result.createdByFirstName,
                      lastName: result.createdByLastName,
                      userUuid: result.createdByUserUuid,
                  }
                : null,
            lastUpdatedBy: result.lastUpdatedByUserUuid
                ? {
                      firstName: result.lastUpdatedByFirstName,
                      lastName: result.lastUpdatedByLastName,
                      userUuid: result.lastUpdatedByUserUuid,
                  }
                : null,
            verification: chartVerificationMap.get(result.uuid) ?? null,
        }));
    }

    private async getProjectExplores(
        projectUuid: string,
        excludedIntegrations: ReadonlySet<ApiConnectorType>,
        timing?: OmnibarSearchTiming,
    ): Promise<Explore[]> {
        const getProjects = () =>
            this.database(ProjectTableName)
                .select(['table_selection_type', 'table_selection_value'])
                .where('project_uuid', projectUuid)
                .limit(1);
        const projects = await timeOmnibarSearch(
            timing,
            'exploreSelection',
            getProjects,
        );
        if (projects.length === 0) {
            throw new NotFoundError(
                `Cannot find project with id: ${projectUuid}`,
            );
        }
        const tableSelection = {
            type: projects[0].table_selection_type,
            value: projects[0].table_selection_value,
        };

        // One row per explore, not the whole-set blob. That blob was a single jsonb value
        // holding every explore, so a global search parsed the entire catalog on every
        // request. The pre-aggregate exclusion is pushed into SQL so those rows never leave
        // Postgres. Explores with no type predate the column and must be kept, hence
        // IS DISTINCT FROM rather than <>.
        const getRows = () => {
            const rowsQuery = this.database(CachedExploreTableName)
                .select<{ explore: Explore | ExploreError }[]>('explore')
                .where('project_uuid', projectUuid)
                .whereRaw("explore->>'type' IS DISTINCT FROM ?", [
                    ExploreType.PRE_AGGREGATE,
                ]);
            return (
                excludedIntegrations.size > 0
                    ? rowsQuery.whereRaw(
                          excludeLiveIntegrationsSql('explore'),
                          [[...excludedIntegrations]],
                      )
                    : rowsQuery
            ).orderBy('name');
        };
        const rows = await timeOmnibarSearch(timing, 'exploreRows', getRows);

        const filterRows = () =>
            rows
                .map(({ explore }) => explore)
                .filter((explore: Explore | ExploreError) => {
                    if (tableSelection.type === TableSelectionType.WITH_TAGS) {
                        return (
                            hasIntersection(
                                explore.tags || [],
                                tableSelection.value || [],
                            ) || isUserManagedExplore(explore)
                        );
                    }
                    if (tableSelection.type === TableSelectionType.WITH_NAMES) {
                        return (
                            (tableSelection.value || []).includes(
                                explore.name,
                            ) || isUserManagedExplore(explore)
                        );
                    }
                    return true;
                }) as Explore[];

        return timeOmnibarSearchSync(timing, 'exploreFilter', filterRows);
    }

    static searchTablesAndFields(
        query: string,
        explores: Explore[],
        filters?: SearchFilters,
    ): [TableSearchResult[], FieldSearchResult[]] {
        const shouldSearchForTables = shouldSearchForType(
            SearchItemType.TABLE,
            filters?.type,
        );

        const shouldSearchForFields = shouldSearchForType(
            SearchItemType.FIELD,
            filters?.type,
        );

        // Building regex to match any of the words in the query and then using it to match against the label and description
        // results are sorted by the number of matches - we create a set out of the matches to remove duplicates
        const queryRegex = getRegexFromUserQuery(query);

        const [unsortedTables, unsortedFields] = explores
            .filter((explore) => !isExploreError(explore))
            .reduce<[TableSearchResult[], FieldSearchResult[]]>(
                (acc, explore) =>
                    Object.values(explore.tables).reduce<
                        [TableSearchResult[], FieldSearchResult[]]
                    >(([tables, fields], table) => {
                        const tableRegexMatchCount = getTableOrFieldMatchCount(
                            queryRegex,
                            table,
                        );

                        if (shouldSearchForTables && tableRegexMatchCount > 0) {
                            tables.push({
                                name: table.name,
                                label: table.label,
                                description: table.description,
                                explore: explore.name,
                                exploreLabel: explore.label,
                                requiredAttributes: table.requiredAttributes,
                                anyAttributes: table.anyAttributes,
                                regexMatchCount: tableRegexMatchCount,
                            });
                        }

                        if (shouldSearchForFields) {
                            [
                                ...Object.values(table.dimensions),
                                ...Object.values(table.metrics),
                            ].forEach((field) => {
                                const fieldRegexMatchCount =
                                    getTableOrFieldMatchCount(
                                        queryRegex,
                                        field,
                                    );

                                if (!field.hidden && fieldRegexMatchCount > 0) {
                                    fields.push({
                                        name: field.name,
                                        label: field.label,
                                        description: field.description,
                                        type: field.type,
                                        fieldType: field.fieldType,
                                        table: field.table,
                                        tableLabel: field.tableLabel,
                                        explore: explore.name,
                                        exploreLabel: explore.label,
                                        requiredAttributes: isDimension(field)
                                            ? field.requiredAttributes
                                            : undefined,
                                        anyAttributes: isDimension(field)
                                            ? field.anyAttributes
                                            : undefined,
                                        tablesRequiredAttributes:
                                            field.tablesRequiredAttributes,
                                        tablesAnyAttributes:
                                            field.tablesAnyAttributes,
                                        regexMatchCount: fieldRegexMatchCount,
                                    });
                                }
                            });
                        }

                        return [tables, fields];
                    }, acc),
                [[], []],
            );

        const sortedTables = unsortedTables
            .sort((a, b) => {
                const exactDiff =
                    getExactOrPrefixLabelScore(query, b.label) -
                    getExactOrPrefixLabelScore(query, a.label);
                if (exactDiff !== 0) {
                    return exactDiff;
                }
                return b.regexMatchCount - a.regexMatchCount;
            })
            .slice(0, SEARCH_LIMIT_PER_ITEM_TYPE);

        const sortedFields = unsortedFields
            .sort((a, b) => {
                const exactDiff =
                    getExactOrPrefixLabelScore(query, b.label) -
                    getExactOrPrefixLabelScore(query, a.label);
                if (exactDiff !== 0) {
                    return exactDiff;
                }
                return b.regexMatchCount - a.regexMatchCount;
            })
            .slice(0, SEARCH_LIMIT_PER_ITEM_TYPE);

        return [sortedTables, sortedFields];
    }

    private async searchTableErrors(
        projectUuid: string,
        query: string,
        explores: Explore[],
    ): Promise<TableErrorSearchResult[]> {
        const lowerCaseQuery = query.toLowerCase();

        const validationErrors = await this.database('validations')
            .where('project_uuid', projectUuid)
            .whereNull('job_id')
            .whereNotNull('model_name')
            .select('validation_uuid', 'validation_id', 'model_name')
            .then((rows) =>
                rows.reduce<
                    Record<
                        string,
                        Array<{
                            validationUuid: string;
                            validationId: number | null;
                        }>
                    >
                >((acc, row) => {
                    if (row.model_name) {
                        acc[row.model_name] = [
                            ...(acc[row.model_name] ?? []),
                            {
                                validationUuid: row.validation_uuid,
                                validationId: row.validation_id,
                            },
                        ];
                    }
                    return acc;
                }, {}),
            );

        return explores.reduce<TableErrorSearchResult[]>((acc, explore) => {
            if (
                isExploreError(explore) &&
                explore.name.toLowerCase().includes(lowerCaseQuery) &&
                explore.name in validationErrors
            ) {
                return [
                    ...acc,
                    {
                        explore: explore.name,
                        exploreLabel: explore.label,
                        validationErrors: validationErrors[explore.name],
                    },
                ];
            }
            return acc;
        }, []);
    }

    private static searchPages(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
    ) {
        if (!shouldSearchForType(SearchItemType.PAGE, filters?.type)) {
            return [];
        }

        const allPages = [
            {
                uuid: `user-activity`,
                name: 'User activity',
                url: `/projects/${projectUuid}/user-activity`,
            },
        ];

        return allPages.filter((page) =>
            page.name?.toLowerCase().includes(query.toLowerCase()),
        );
    }

    async search(
        projectUuid: string,
        query: string,
        filters?: SearchFilters,
        timing?: OmnibarSearchTiming,
        /** Live source integrations whose explores are left out. */
        excludedIntegrations: ReadonlySet<ApiConnectorType> = new Set(),
        /** Callers resolve the `composer-charts` flag; off skips the query. */
        includeComposerCharts: boolean = false,
    ): Promise<SearchResults> {
        const verifiedOnly = filters?.verifiedOnly === true;
        const contentOptions: SearchContentOptions = { verifiedOnly };

        // Verified is only meaningful for charts and dashboards — skip every
        // other type so the Item type filter behaves as a verified-content view.
        if (verifiedOnly) {
            const searchContent = () =>
                Promise.all([
                    timeOmnibarSearch(timing, 'dashboards', () =>
                        this.searchDashboards(
                            projectUuid,
                            query,
                            filters,
                            contentOptions,
                        ),
                    ),
                    timeOmnibarSearch(timing, 'savedCharts', () =>
                        this.searchSavedCharts(
                            projectUuid,
                            query,
                            filters,
                            contentOptions,
                        ),
                    ),
                    timeOmnibarSearch(timing, 'sqlCharts', () =>
                        this.searchSqlCharts(
                            projectUuid,
                            query,
                            filters,
                            contentOptions,
                        ),
                    ),
                ]);
            const [dashboards, savedCharts, sqlCharts] =
                await timeOmnibarSearch(timing, 'contentGroup', searchContent);

            return {
                spaces: [],
                dashboards,
                savedCharts,
                sqlCharts,
                tables: [],
                fields: [],
                pages: [],
                dashboardTabs: [],
                dataApps: [],
                documents: [],
                composerCharts: [],
            };
        }

        const searchSpaces = () =>
            this.searchSpaces(projectUuid, query, filters);
        const spaces = await timeOmnibarSearch(timing, 'spaces', searchSpaces);
        const searchContent = () =>
            Promise.all([
                timeOmnibarSearch(timing, 'dashboards', () =>
                    searchReservingVerified(false, (opts) =>
                        this.searchDashboards(
                            projectUuid,
                            query,
                            filters,
                            opts,
                        ),
                    ),
                ),
                timeOmnibarSearch(timing, 'savedCharts', () =>
                    searchReservingVerified(false, (opts) =>
                        this.searchSavedCharts(
                            projectUuid,
                            query,
                            filters,
                            opts,
                        ),
                    ),
                ),
                timeOmnibarSearch(timing, 'sqlCharts', () =>
                    searchReservingVerified(false, (opts) =>
                        this.searchSqlCharts(projectUuid, query, filters, opts),
                    ),
                ),
                includeComposerCharts
                    ? timeOmnibarSearch(timing, 'composerCharts', () =>
                          this.searchComposerCharts(
                              projectUuid,
                              query,
                              filters,
                          ),
                      )
                    : [],
            ]);
        const [dashboards, savedCharts, sqlCharts, composerCharts] =
            await timeOmnibarSearch(timing, 'contentGroup', searchContent);
        const searchDashboardTabs = () =>
            this.searchDashboardTabs(projectUuid, query, filters);
        const dashboardTabs = await timeOmnibarSearch(
            timing,
            'dashboardTabs',
            searchDashboardTabs,
        );
        const searchDataApps = () =>
            this.searchDataApps(projectUuid, query, filters);
        const dataApps = await timeOmnibarSearch(
            timing,
            'dataAppsSearch',
            searchDataApps,
        );

        const documents = await this.searchDocuments(
            projectUuid,
            query,
            filters,
        );
        const explores = await this.getProjectExplores(
            projectUuid,
            excludedIntegrations,
            timing,
        );
        const searchTableErrors = () =>
            this.searchTableErrors(projectUuid, query, explores);
        const tableErrors = await timeOmnibarSearch(
            timing,
            'tableErrors',
            searchTableErrors,
        );
        const searchTablesAndFields = () =>
            SearchModel.searchTablesAndFields(query, explores, filters);
        const [tables, fields] = timeOmnibarSearchSync(
            timing,
            'tablesFields',
            searchTablesAndFields,
        );

        const tablesAndErrors = [...tables, ...tableErrors];
        const searchPages = () =>
            SearchModel.searchPages(projectUuid, query, filters);
        const pages = timeOmnibarSearchSync(timing, 'pages', searchPages);

        return {
            spaces,
            dashboards,
            savedCharts,
            sqlCharts,
            tables: tablesAndErrors,
            fields,
            pages,
            dashboardTabs,
            dataApps,
            documents,
            composerCharts,
        };
    }
}
