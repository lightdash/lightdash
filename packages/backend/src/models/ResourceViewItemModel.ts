import {
    AnyType,
    ResourceViewChartItem,
    ResourceViewDashboardItem,
    ResourceViewDataAppItem,
    ResourceViewDocumentItem,
    ResourceViewItemType,
    ResourceViewSpaceItem,
} from '@lightdash/common';
import { Knex } from 'knex';
import { AppsTableName, AppVersionsTableName } from '../database/entities/apps';
import {
    DashboardsTableName,
    DashboardVersionsTableName,
} from '../database/entities/dashboards';
import { OrganizationTableName } from '../database/entities/organizations';
import {
    PinnedAppTableName,
    PinnedListTableName,
    PinnedSpaceTableName,
} from '../database/entities/pinnedList';
import { ProjectTableName } from '../database/entities/projects';
import { SavedChartsTableName } from '../database/entities/savedCharts';
import { SpaceTableName } from '../database/entities/spaces';
import { UserTableName } from '../database/entities/users';
import { chartTypeIconSql, toChartTypeIcon } from './chartTypeIcon';
import { leftJoinLatestDashboardVersion } from './DashboardModel/latestDashboardVersion';

type ResourceViewItemModelArguments = {
    database: Knex;
};

const getCharts = async (
    knex: Knex,
    projectUuid: string,
    pinnedListUuid: string,
    allowedSpaceUuids: string[],
    grantedChartUuids: string[] = [],
): Promise<ResourceViewChartItem[]> => {
    if (allowedSpaceUuids.length === 0 && grantedChartUuids.length === 0) {
        return [];
    }
    const rows = (await knex('pinned_list')
        .select({
            project_uuid: 'pinned_list.project_uuid',
            pinned_list_uuid: 'pinned_list.pinned_list_uuid',
            space_uuid: `${SpaceTableName}.space_uuid`,
            saved_chart_uuid: 'pinned_chart.saved_chart_uuid',
            updated_by_user_first_name: 'users.first_name',
            updated_by_user_last_name: 'users.last_name',
            updated_by_user_uuid: `${SavedChartsTableName}.last_version_updated_by_user_uuid`,
            order: 'pinned_chart.order',
            chart_kind: `${SavedChartsTableName}.last_version_chart_kind`,
            chart_type_icon: knex.raw(chartTypeIconSql(SavedChartsTableName)),
            name: `${SavedChartsTableName}.name`,
            description: `${SavedChartsTableName}.description`,
            updated_at: `${SavedChartsTableName}.last_version_updated_at`,
            views: `${SavedChartsTableName}.views_count`,
            first_viewed_at: `${SavedChartsTableName}.first_viewed_at`,
            slug: `${SavedChartsTableName}.slug`,
        })
        .innerJoin(
            'pinned_chart',
            'pinned_list.pinned_list_uuid',
            'pinned_chart.pinned_list_uuid',
        )
        .innerJoin(SavedChartsTableName, function nonDeletedChartJoin() {
            this.on(
                'pinned_chart.saved_chart_uuid',
                '=',
                `${SavedChartsTableName}.saved_query_uuid`,
            ).andOnNull(`${SavedChartsTableName}.deleted_at`);
        })
        .innerJoin(
            SpaceTableName,
            `${SavedChartsTableName}.space_id`,
            `${SpaceTableName}.space_id`,
        )
        .leftJoin(
            'users',
            `${SavedChartsTableName}.last_version_updated_by_user_uuid`,
            'users.user_uuid',
        )
        .where((accessFilter) => {
            void accessFilter.whereIn(
                `${SpaceTableName}.space_uuid`,
                allowedSpaceUuids,
            );
            if (grantedChartUuids.length > 0) {
                void accessFilter.orWhereIn(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    grantedChartUuids,
                );
            }
        })
        .whereNull(`${SpaceTableName}.deleted_at`)
        .andWhere('pinned_list.pinned_list_uuid', pinnedListUuid)
        .andWhere('pinned_list.project_uuid', projectUuid)
        .orderBy('pinned_chart.order', 'asc')) as Record<string, AnyType>[];
    const resourceType: ResourceViewItemType.CHART = ResourceViewItemType.CHART;
    const items = rows.map((row) => ({
        type: resourceType,
        data: {
            pinnedListUuid: row.pinned_list_uuid,
            pinnedListOrder: row.order,
            spaceUuid: row.space_uuid,
            uuid: row.saved_chart_uuid,
            name: row.name,
            description: row.description,
            updatedAt: row.updated_at,
            views: row.views,
            firstViewedAt: row.first_viewed_at,
            chartKind: row.chart_kind,
            chartTypeIcon: toChartTypeIcon(row.chart_type_icon),
            updatedByUser: row.updated_by_user_uuid && {
                userUuid: row.updated_by_user_uuid,
                firstName: row.updated_by_user_first_name,
                lastName: row.updated_by_user_last_name,
            },
            slug: row.slug,
            verification: null,
        },
    }));
    return items;
};

const getDashboards = async (
    knex: Knex,
    projectUuid: string,
    pinnedListUuid: string,
    allowedSpaceUuids: string[],
    grantedDashboardUuids: string[] = [],
): Promise<ResourceViewDashboardItem[]> => {
    if (allowedSpaceUuids.length === 0 && grantedDashboardUuids.length === 0) {
        return [];
    }
    const rows = (await knex('pinned_list')
        .innerJoin(
            'pinned_dashboard',
            'pinned_list.pinned_list_uuid',
            'pinned_dashboard.pinned_list_uuid',
        )
        .innerJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
            this.on(
                'pinned_dashboard.dashboard_uuid',
                '=',
                `${DashboardsTableName}.dashboard_uuid`,
            ).andOnNull(`${DashboardsTableName}.deleted_at`);
        })
        .innerJoin(
            SpaceTableName,
            `${DashboardsTableName}.space_id`,
            `${SpaceTableName}.space_id`,
        )
        .modify(leftJoinLatestDashboardVersion)
        .whereNotNull(`${DashboardVersionsTableName}.dashboard_version_id`)
        .leftJoin(
            'users',
            `${DashboardVersionsTableName}.updated_by_user_uuid`,
            'users.user_uuid',
        )
        .where((accessFilter) => {
            void accessFilter.whereIn(
                `${SpaceTableName}.space_uuid`,
                allowedSpaceUuids,
            );
            if (grantedDashboardUuids.length > 0) {
                void accessFilter.orWhereIn(
                    `${DashboardsTableName}.dashboard_uuid`,
                    grantedDashboardUuids,
                );
            }
        })
        .whereNull(`${SpaceTableName}.deleted_at`)
        .andWhere('pinned_list.pinned_list_uuid', pinnedListUuid)
        .andWhere('pinned_list.project_uuid', projectUuid)
        .select(
            'pinned_list.project_uuid',
            'pinned_list.pinned_list_uuid',
            `${SpaceTableName}.space_uuid`,
            'pinned_dashboard.dashboard_uuid',
            `${DashboardsTableName}.slug`,
            'users.user_uuid as updated_by_user_uuid',
            'pinned_dashboard.order',
        )
        .max({
            name: `${DashboardsTableName}.name`,
            views: `${DashboardsTableName}.views_count`,
            first_viewed_at: `${DashboardsTableName}.first_viewed_at`,
            description: `${DashboardsTableName}.description`,
            updated_at: `${DashboardVersionsTableName}.created_at`,
            updated_by_user_first_name: 'users.first_name',
            updated_by_user_last_name: 'users.last_name',
        })
        .orderBy('pinned_dashboard.order', 'asc')
        .groupBy(1, 2, 3, 4, 5, 6, 7)) as Record<string, AnyType>[];
    const resourceType: ResourceViewItemType.DASHBOARD =
        ResourceViewItemType.DASHBOARD;
    const items = rows.map((row) => ({
        type: resourceType,
        data: {
            uuid: row.dashboard_uuid,
            slug: row.slug,
            spaceUuid: row.space_uuid,
            description: row.description,
            name: row.name,
            views: row.views,
            firstViewedAt: row.first_viewed_at,
            pinnedListUuid: row.pinned_list_uuid,
            pinnedListOrder: row.order,
            updatedAt: row.updated_at,
            updatedByUser: {
                userUuid: row.updated_by_user_uuid,
                firstName: row.updated_by_user_first_name,
                lastName: row.updated_by_user_last_name,
            },
            verification: null,
        },
    }));
    return items;
};

const getApps = async (
    knex: Knex,
    projectUuid: string,
    pinnedListUuid: string,
    allowedSpaceUuids: string[],
    grantedAppUuids: string[] = [],
): Promise<ResourceViewDataAppItem[]> => {
    if (allowedSpaceUuids.length === 0 && grantedAppUuids.length === 0) {
        return [];
    }
    // Latest version per app — mirrors DataAppContentConfiguration
    const latestVersion = knex(AppVersionsTableName)
        .distinctOn('app_id')
        .orderBy('app_id')
        .orderBy('version', 'desc')
        .select(
            'app_id',
            'version',
            'status',
            'created_at as updated_at',
            'created_by_user_uuid',
        )
        .as('lv');
    const latestReadyVersion = knex(AppVersionsTableName)
        .distinctOn('app_id')
        .where('status', 'ready')
        .orderBy('app_id')
        .orderBy('version', 'desc')
        .select('app_id', 'version')
        .as('lrv');

    const rows = (await knex(PinnedListTableName)
        .innerJoin(
            PinnedAppTableName,
            `${PinnedListTableName}.pinned_list_uuid`,
            `${PinnedAppTableName}.pinned_list_uuid`,
        )
        .innerJoin(AppsTableName, function nonDeletedAppJoin() {
            this.on(
                `${PinnedAppTableName}.app_uuid`,
                '=',
                `${AppsTableName}.app_id`,
            ).andOnNull(`${AppsTableName}.deleted_at`);
        })
        // Left join: granted personal apps have no space row.
        .leftJoin(
            SpaceTableName,
            `${AppsTableName}.space_uuid`,
            `${SpaceTableName}.space_uuid`,
        )
        .leftJoin(latestVersion, 'lv.app_id', `${AppsTableName}.app_id`)
        .leftJoin(latestReadyVersion, 'lrv.app_id', `${AppsTableName}.app_id`)
        .leftJoin(UserTableName, 'lv.created_by_user_uuid', 'users.user_uuid')
        .where((accessFilter) => {
            void accessFilter.whereIn(
                `${SpaceTableName}.space_uuid`,
                allowedSpaceUuids,
            );
            if (grantedAppUuids.length > 0) {
                void accessFilter.orWhereIn(
                    `${AppsTableName}.app_id`,
                    grantedAppUuids,
                );
            }
        })
        .whereNull(`${SpaceTableName}.deleted_at`)
        .andWhere(`${PinnedListTableName}.pinned_list_uuid`, pinnedListUuid)
        .andWhere(`${PinnedListTableName}.project_uuid`, projectUuid)
        .select({
            pinned_list_uuid: `${PinnedListTableName}.pinned_list_uuid`,
            order: `${PinnedAppTableName}.order`,
            space_uuid: `${SpaceTableName}.space_uuid`,
            app_uuid: `${AppsTableName}.app_id`,
            name: `${AppsTableName}.name`,
            description: `${AppsTableName}.description`,
            created_by_user_uuid: `${AppsTableName}.created_by_user_uuid`,
            views: `${AppsTableName}.views_count`,
            first_viewed_at: knex.raw(`${AppsTableName}.created_at`),
            updated_at: knex.raw(
                `COALESCE(lv.updated_at, ${AppsTableName}.created_at)`,
            ),
            updated_by_user_uuid: 'users.user_uuid',
            updated_by_user_first_name: 'users.first_name',
            updated_by_user_last_name: 'users.last_name',
            latest_version_number: 'lv.version',
            latest_version_status: 'lv.status',
            latest_ready_version_number: 'lrv.version',
        })
        .orderBy(`${PinnedAppTableName}.order`, 'asc')) as Record<
        string,
        AnyType
    >[];

    const resourceType: ResourceViewItemType.DATA_APP =
        ResourceViewItemType.DATA_APP;
    return rows.map((row) => ({
        type: resourceType,
        data: {
            uuid: row.app_uuid,
            name: row.name,
            description: row.description || undefined,
            spaceUuid: row.space_uuid,
            createdByUserUuid: row.created_by_user_uuid,
            updatedAt: row.updated_at,
            updatedByUser: row.updated_by_user_uuid
                ? {
                      userUuid: row.updated_by_user_uuid,
                      firstName: row.updated_by_user_first_name,
                      lastName: row.updated_by_user_last_name,
                  }
                : null,
            views: Number(row.views ?? 0),
            firstViewedAt: row.first_viewed_at,
            latestVersionNumber: row.latest_version_number ?? null,
            latestVersionStatus: row.latest_version_status ?? null,
            latestReadyVersionNumber: row.latest_ready_version_number ?? null,
            pinnedListUuid: row.pinned_list_uuid,
            pinnedListOrder: row.order,
            verification: null,
        },
    }));
};

// Intermediate type returned by the model (without access data).
// PinningService enriches these with access data from SpacePermissionService.
export type ResourceViewSpaceItemBase = Omit<ResourceViewSpaceItem, 'data'> & {
    data: Omit<ResourceViewSpaceItem['data'], 'access' | 'accessListLength'>;
};

const getAllSpaces = async (
    knex: Knex,
    projectUuid: string,
    pinnedListUuid: string,
): Promise<ResourceViewSpaceItemBase[]> => {
    const spaces = await knex
        .with('space_counts', (qb) =>
            qb
                .select({
                    space_id: `${SpaceTableName}.space_id`,
                    dashboard_count: knex.countDistinct(
                        `${DashboardsTableName}.dashboard_id`,
                    ),
                    chart_count: knex.countDistinct(
                        `${SavedChartsTableName}.saved_query_id`,
                    ),
                    child_space_count: knex.raw(
                        `(SELECT count(*) FROM ${SpaceTableName} cs WHERE cs.parent_space_uuid = ${SpaceTableName}.space_uuid AND cs.deleted_at IS NULL)`,
                    ),
                    app_count: knex.raw(
                        `(SELECT count(*) FROM ${AppsTableName} a WHERE a.space_uuid = ${SpaceTableName}.space_uuid AND a.deleted_at IS NULL)`,
                    ),
                })
                .from(SpaceTableName)
                .leftJoin(
                    DashboardsTableName,
                    function nonDeletedDashboardJoin() {
                        this.on(
                            `${DashboardsTableName}.space_id`,
                            '=',
                            `${SpaceTableName}.space_id`,
                        ).andOnNull(`${DashboardsTableName}.deleted_at`);
                    },
                )
                .leftJoin(SavedChartsTableName, function nonDeletedChartJoin() {
                    this.on(
                        `${SavedChartsTableName}.space_id`,
                        '=',
                        `${SpaceTableName}.space_id`,
                    ).andOnNull(`${SavedChartsTableName}.deleted_at`);
                })
                .whereIn(
                    `${SpaceTableName}.space_uuid`,
                    function getSpacesByPinnedListUuid() {
                        return this.select(`${PinnedSpaceTableName}.space_uuid`)
                            .from(PinnedSpaceTableName)
                            .where(
                                `${PinnedSpaceTableName}.pinned_list_uuid`,
                                pinnedListUuid,
                            );
                    },
                )
                .groupBy(`${SpaceTableName}.space_id`),
        )
        .from(PinnedListTableName)
        .innerJoin(
            ProjectTableName,
            `${PinnedListTableName}.project_uuid`,
            `${ProjectTableName}.project_uuid`,
        )
        .innerJoin(
            OrganizationTableName,
            `${ProjectTableName}.organization_id`,
            `${OrganizationTableName}.organization_id`,
        )
        .innerJoin(
            PinnedSpaceTableName,
            `${PinnedListTableName}.pinned_list_uuid`,
            `${PinnedSpaceTableName}.pinned_list_uuid`,
        )
        .innerJoin(
            SpaceTableName,
            `${PinnedSpaceTableName}.space_uuid`,
            `${SpaceTableName}.space_uuid`,
        )
        .leftJoin(
            'space_counts as sc',
            'sc.space_id',
            `${SpaceTableName}.space_id`,
        )
        .select({
            organization_uuid: `${OrganizationTableName}.organization_uuid`,
            project_uuid: `${PinnedListTableName}.project_uuid`,
            pinned_list_uuid: `${PinnedListTableName}.pinned_list_uuid`,
            space_uuid: `${PinnedSpaceTableName}.space_uuid`,
            order: `${PinnedSpaceTableName}.order`,
            name: `${SpaceTableName}.name`,
            inherit_parent_permissions: `${SpaceTableName}.inherit_parent_permissions`,
            parent_space_uuid: `${SpaceTableName}.parent_space_uuid`,
            path: `${SpaceTableName}.path`,
            dashboard_count: knex.raw('COALESCE(sc.dashboard_count, 0)'),
            chart_count: knex.raw('COALESCE(sc.chart_count, 0)'),
            child_space_count: knex.raw('COALESCE(sc.child_space_count, 0)'),
            app_count: knex.raw('COALESCE(sc.app_count, 0)'),
        })
        .where({
            [`${PinnedListTableName}.project_uuid`]: projectUuid,
            [`${PinnedListTableName}.pinned_list_uuid`]: pinnedListUuid,
        })
        .orderBy(`${PinnedSpaceTableName}.order`, 'asc');

    return spaces.map<ResourceViewSpaceItemBase>((row) => ({
        type: ResourceViewItemType.SPACE,
        data: {
            organizationUuid: row.organization_uuid,
            projectUuid: row.project_uuid,
            pinnedListUuid: row.pinned_list_uuid,
            pinnedListOrder: row.order,
            uuid: row.space_uuid,
            name: row.name,
            inheritParentPermissions: row.inherit_parent_permissions,
            dashboardCount: Number(row.dashboard_count),
            chartCount: Number(row.chart_count),
            childSpaceCount: Number(row.child_space_count),
            appCount: Number(row.app_count),
            parentSpaceUuid: row.parent_space_uuid,
            path: row.path,
        },
    }));
};

export class ResourceViewItemModel {
    database: Knex;

    async getPinnedDocuments(
        projectUuid: string,
        pinnedListUuid: string,
    ): Promise<ResourceViewDocumentItem[]> {
        const rows = await this.database('documents')
            .innerJoin('spaces', 'spaces.space_id', 'documents.space_id')
            .innerJoin(
                'projects',
                'projects.project_uuid',
                'documents.project_uuid',
            )
            .innerJoin(
                'organizations',
                'organizations.organization_id',
                'projects.organization_id',
            )
            .leftJoin('document_versions as latest', (join) => {
                join.on(
                    'latest.document_id',
                    '=',
                    'documents.document_id',
                ).andOn(
                    'latest.version_number',
                    '=',
                    this.database.raw(
                        '(select max(version_number) from document_versions where document_id = documents.document_id)',
                    ),
                );
            })
            .leftJoin(
                'users as updater',
                'updater.user_uuid',
                'latest.created_by_user_uuid',
            )
            .where('documents.project_uuid', projectUuid)
            .innerJoin(
                'pinned_document',
                'pinned_document.document_uuid',
                'documents.document_uuid',
            )
            .innerJoin(
                'pinned_list',
                'pinned_list.pinned_list_uuid',
                'pinned_document.pinned_list_uuid',
            )
            .where('pinned_list.project_uuid', projectUuid)
            .where('pinned_document.pinned_list_uuid', pinnedListUuid)
            .whereNull('documents.deleted_at')
            .whereNull('spaces.deleted_at')
            .select(
                'pinned_document.pinned_list_uuid',
                'pinned_document.order',
                'documents.document_uuid',
                'documents.project_uuid',
                'documents.name',
                'documents.slug',
                'documents.description',
                'documents.created_by_user_uuid',
                'documents.updated_at',
                'documents.document_views_count',
                'documents.document_first_viewed_at',
                'organizations.organization_uuid',
                'spaces.space_uuid',
                'updater.user_uuid as updated_by_user_uuid',
                'updater.first_name as updated_by_first_name',
                'updater.last_name as updated_by_last_name',
            );

        return rows.map((row) => ({
            type: ResourceViewItemType.DOCUMENT,
            data: {
                uuid: row.document_uuid,
                projectUuid: row.project_uuid,
                organizationUuid: row.organization_uuid,
                spaceUuid: row.space_uuid,
                name: row.name,
                slug: row.slug,
                description: row.description,
                createdByUserUuid: row.created_by_user_uuid,
                updatedAt: row.updated_at,
                updatedByUser: row.updated_by_user_uuid
                    ? {
                          userUuid: row.updated_by_user_uuid,
                          firstName: row.updated_by_first_name ?? '',
                          lastName: row.updated_by_last_name ?? '',
                      }
                    : undefined,
                directAccessRoles: [],
                views: row.document_views_count,
                firstViewedAt: row.document_first_viewed_at,
                pinnedListUuid: row.pinned_list_uuid,
                pinnedListOrder: row.order,
                verification: null,
            },
        }));
    }

    constructor(args: ResourceViewItemModelArguments) {
        this.database = args.database;
    }

    async getAllowedChartsAndDashboards(
        projectUuid: string,
        pinnedListUuid: string,
        allowedSpacesUuids: string[],
        granted?: {
            chartUuids: string[];
            dashboardUuids: string[];
            appUuids: string[];
        },
    ): Promise<{
        dashboards: ResourceViewDashboardItem[];
        charts: ResourceViewChartItem[];
        apps: ResourceViewDataAppItem[];
    }> {
        const results = await this.database.transaction(async (trx) => {
            const dashboards = await getDashboards(
                trx,
                projectUuid,
                pinnedListUuid,
                allowedSpacesUuids,
                granted?.dashboardUuids,
            );
            const charts = await getCharts(
                trx,
                projectUuid,
                pinnedListUuid,
                allowedSpacesUuids,
                granted?.chartUuids,
            );
            const apps = await getApps(
                trx,
                projectUuid,
                pinnedListUuid,
                allowedSpacesUuids,
                granted?.appUuids,
            );
            return {
                dashboards,
                charts,
                apps,
            };
        });
        return results;
    }

    async getAllSpacesByPinnedListUuid(
        projectUuid: string,
        pinnedListUuid: string,
    ): Promise<ResourceViewSpaceItemBase[]> {
        return getAllSpaces(this.database, projectUuid, pinnedListUuid);
    }
}
