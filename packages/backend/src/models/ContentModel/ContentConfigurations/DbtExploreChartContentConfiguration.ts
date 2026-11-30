import {
    ChartContent,
    ChartKind,
    ChartSourceType,
    ContentType,
} from '@lightdash/common';
import { Knex } from 'knex';
import { ContentVerificationTableName } from '../../../database/entities/contentVerification';
import { DashboardsTableName } from '../../../database/entities/dashboards';
import { OrganizationTableName } from '../../../database/entities/organizations';
import {
    PinnedChartTableName,
    PinnedListTableName,
} from '../../../database/entities/pinnedList';
import { ProjectTableName } from '../../../database/entities/projects';
import { SavedChartsTableName } from '../../../database/entities/savedCharts';
import { SchedulerTableName } from '../../../database/entities/scheduler';
import { SpaceTableName } from '../../../database/entities/spaces';
import { UserTableName } from '../../../database/entities/users';
import { chartTypeIconSql, toChartTypeIcon } from '../../chartTypeIcon';
import {
    ContentConfiguration,
    ContentFilters,
    ContentTypePriority,
    SummaryContentRow,
} from '../ContentModelTypes';
import { applyContentNameSearch } from '../ContentSearchUtils';

type SelectSavedChart = SummaryContentRow<{
    source: ChartSourceType.DBT_EXPLORE;
    chart_kind: ChartKind;
    chart_type_icon: string | null;
    dashboard_uuid: string | null;
    dashboard_name: string | null;
}>;

export const dbtExploreChartContentConfiguration: ContentConfiguration<SelectSavedChart> =
    {
        shouldQueryBeIncluded: (filters: ContentFilters) => {
            // Only dashboards have owners
            if (filters.ownerUserUuids) return false;
            const contentTypeMatch =
                !filters.contentTypes ||
                filters.contentTypes?.includes(ContentType.CHART);
            const sourceMatch =
                !filters.chart?.sources ||
                filters.chart.sources?.includes(ChartSourceType.DBT_EXPLORE);
            return contentTypeMatch && sourceMatch;
        },
        getSummaryQuery: (
            knex: Knex,
            filters: ContentFilters,
        ): Knex.QueryBuilder =>
            knex
                .from(SavedChartsTableName)
                .leftJoin(
                    DashboardsTableName,
                    function nonDeletedDashboardJoin() {
                        this.on(
                            `${DashboardsTableName}.dashboard_uuid`,
                            '=',
                            `${SavedChartsTableName}.dashboard_uuid`,
                        ).andOnNull(`${DashboardsTableName}.deleted_at`);
                    },
                )
                .innerJoin(
                    SpaceTableName,
                    `${SpaceTableName}.space_id`,
                    `${SavedChartsTableName}.space_id`,
                )
                .innerJoin(
                    ProjectTableName,
                    `${SpaceTableName}.project_id`,
                    `${ProjectTableName}.project_id`,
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
                .leftJoin(
                    `${UserTableName} as updatedByUser`,
                    `${SavedChartsTableName}.last_version_updated_by_user_uuid`,
                    `updatedByUser.user_uuid`,
                )
                .leftJoin(
                    ContentVerificationTableName,
                    function verificationJoin() {
                        this.on(
                            `${ContentVerificationTableName}.content_uuid`,
                            '=',
                            `${SavedChartsTableName}.saved_query_uuid`,
                        ).andOn(
                            `${ContentVerificationTableName}.content_type`,
                            '=',
                            knex.raw('?', [ContentType.CHART]),
                        );
                    },
                )
                .leftJoin(
                    `${UserTableName} as verifiedByUser`,
                    `verifiedByUser.user_uuid`,
                    `${ContentVerificationTableName}.verified_by_user_uuid`,
                )
                .select<SelectSavedChart[]>([
                    knex.raw(`'${ContentType.CHART}' as content_type`),
                    knex.raw(
                        `${ContentTypePriority.CHART} as content_type_rank`,
                    ),
                    knex.raw(
                        `${SavedChartsTableName}.saved_query_uuid::text as uuid`,
                    ),
                    `${SavedChartsTableName}.name`,
                    `${SavedChartsTableName}.description`,
                    `${SavedChartsTableName}.slug`,
                    `${SpaceTableName}.space_uuid`,
                    `${SpaceTableName}.name as space_name`,
                    `${ProjectTableName}.project_uuid`,
                    `${ProjectTableName}.name as project_name`,
                    `${OrganizationTableName}.organization_uuid`,
                    `${OrganizationTableName}.organization_name`,
                    `${PinnedListTableName}.pinned_list_uuid`,
                    knex.raw(
                        `${SavedChartsTableName}.created_at::timestamp as created_at`,
                    ),
                    knex.raw(`NULL as created_by_user_uuid`), // TODO: Implement create by user
                    knex.raw(`NULL as created_by_user_first_name`),
                    knex.raw(`NULL as created_by_user_last_name`),
                    knex.raw(
                        `${SavedChartsTableName}.last_version_updated_at::timestamp as last_updated_at`,
                    ),
                    `updatedByUser.user_uuid as last_updated_by_user_uuid`,
                    `updatedByUser.first_name as last_updated_by_user_first_name`,
                    `updatedByUser.last_name as last_updated_by_user_last_name`,
                    `${SavedChartsTableName}.views_count as views`,
                    knex.raw(
                        `${SavedChartsTableName}.first_viewed_at::timestamp as first_viewed_at`,
                    ),
                    knex.raw('null::timestamp as last_viewed_at'),
                    knex.raw(
                        `${SavedChartsTableName}.deleted_at::timestamp as deleted_at`,
                    ),
                    `${SavedChartsTableName}.deleted_by_user_uuid as deleted_by_user_uuid`,
                    knex.raw(
                        `(SELECT first_name FROM users WHERE user_uuid = ${SavedChartsTableName}.deleted_by_user_uuid) as deleted_by_user_first_name`,
                    ),
                    knex.raw(
                        `(SELECT last_name FROM users WHERE user_uuid = ${SavedChartsTableName}.deleted_by_user_uuid) as deleted_by_user_last_name`,
                    ),
                    `${ContentVerificationTableName}.verified_at as verified_at`,
                    `verifiedByUser.user_uuid as verified_by_user_uuid`,
                    `verifiedByUser.first_name as verified_by_user_first_name`,
                    `verifiedByUser.last_name as verified_by_user_last_name`,
                    knex.raw(`null::uuid as owner_user_uuid`),
                    knex.raw(`null as owner_user_first_name`),
                    knex.raw(`null as owner_user_last_name`),
                    knex.raw(`null as owner_user_email`),
                    knex.raw(`json_build_object(
                    'source','${ChartSourceType.DBT_EXPLORE}',
                    'chart_kind', ${SavedChartsTableName}.last_version_chart_kind,
                    'chart_type_icon', ${chartTypeIconSql(SavedChartsTableName)},
                    'dashboard_uuid', ${DashboardsTableName}.dashboard_uuid,
                    'dashboard_name', ${DashboardsTableName}.name
                    ${
                        filters.includeDescendantCounts
                            ? `, 'schedulerCount', (
                                SELECT count(*) FROM ${SchedulerTableName} sch
                                WHERE sch.saved_chart_uuid = ${SavedChartsTableName}.saved_query_uuid
                            )`
                            : ''
                    }
                 ) as metadata`),
                ])
                .where((builder) => {
                    if (filters.deleted) {
                        void builder.whereNotNull(
                            `${SavedChartsTableName}.deleted_at`,
                        );
                        if (filters.deletedByUserUuids) {
                            void builder.whereIn(
                                `${SavedChartsTableName}.deleted_by_user_uuid`,
                                filters.deletedByUserUuids,
                            );
                        }
                    } else {
                        void builder.whereNull(
                            `${SavedChartsTableName}.deleted_at`,
                        );
                    }
                })
                .where((builder) => {
                    if (filters.projectUuids) {
                        void builder.whereIn(
                            `${ProjectTableName}.project_uuid`,
                            filters.projectUuids,
                        );
                    }

                    if (filters.uuids) {
                        void builder.whereIn(
                            `${SavedChartsTableName}.saved_query_uuid`,
                            filters.uuids,
                        );
                    }

                    if (filters.spaceUuids) {
                        void builder.whereIn(
                            `${SpaceTableName}.space_uuid`,
                            filters.spaceUuids,
                        );
                    }
                    if (filters.search) {
                        applyContentNameSearch(
                            builder,
                            `${SavedChartsTableName}.name`,
                            filters.search,
                        );
                    }

                    // Exclude charts in deleted spaces
                    void builder.whereNull(`${SpaceTableName}.deleted_at`);
                }),
        shouldRowBeConverted: (value): value is SelectSavedChart => {
            const contentTypeMatch = value.content_type === ContentType.CHART;
            const sourceMatch =
                value.metadata.source === ChartSourceType.DBT_EXPLORE;
            return contentTypeMatch && sourceMatch;
        },
        convertSummaryRow: (value): ChartContent => {
            if (
                !dbtExploreChartContentConfiguration.shouldRowBeConverted(value)
            ) {
                throw new Error('Invalid content row');
            }
            return {
                contentType: ContentType.CHART,
                // Filled in by ContentService for the requesting user.
                directAccessRoles: [],
                uuid: value.uuid,
                slug: value.slug,
                name: value.name,
                description: value.description,
                createdAt: value.created_at,
                createdBy: value.created_by_user_uuid
                    ? {
                          uuid: value.created_by_user_uuid,
                          firstName: value.created_by_user_first_name ?? '',
                          lastName: value.created_by_user_last_name ?? '',
                      }
                    : null,
                lastUpdatedAt: value.last_updated_at,
                lastUpdatedBy: value.last_updated_by_user_uuid
                    ? {
                          uuid: value.last_updated_by_user_uuid,
                          firstName:
                              value.last_updated_by_user_first_name ?? '',
                          lastName: value.last_updated_by_user_last_name ?? '',
                      }
                    : null,
                project: {
                    uuid: value.project_uuid,
                    name: value.project_name,
                },
                organization: {
                    uuid: value.organization_uuid,
                    name: value.organization_name,
                },
                source: value.metadata.source,
                chartKind: value.metadata.chart_kind,
                chartTypeIcon: toChartTypeIcon(value.metadata.chart_type_icon),
                space: {
                    uuid: value.space_uuid,
                    name: value.space_name,
                },
                dashboard: value.metadata.dashboard_uuid
                    ? {
                          uuid: value.metadata.dashboard_uuid,
                          name: value.metadata.dashboard_name ?? '',
                      }
                    : null,
                pinnedList: value.pinned_list_uuid
                    ? {
                          uuid: value.pinned_list_uuid,
                      }
                    : null,
                views: value.views,
                firstViewedAt: value.first_viewed_at,
                lastViewedAt: value.last_viewed_at,
                verification:
                    value.verified_at !== null &&
                    value.verified_by_user_uuid !== null &&
                    value.verified_by_user_first_name !== null &&
                    value.verified_by_user_last_name !== null
                        ? {
                              verifiedBy: {
                                  userUuid: value.verified_by_user_uuid,
                                  firstName: value.verified_by_user_first_name,
                                  lastName: value.verified_by_user_last_name,
                              },
                              verifiedAt: value.verified_at,
                          }
                        : null,
            };
        },
    };
