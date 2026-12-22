import {
    assertUnreachable,
    ConflictError,
    ContentReviewContentType,
    ContentType,
    CreateDashboard,
    CreateDashboardChartTile,
    CreateDashboardComposerChartTile,
    CreateDashboardDataAppTile,
    CreateDashboardHeadingTile,
    CreateDashboardLoomTile,
    CreateDashboardMarkdownTile,
    CreateDashboardSqlChartTile,
    DashboardChartTile,
    DashboardDAO,
    DashboardDataAppTile,
    DashboardHeadingTile,
    DashboardLoomTile,
    DashboardMarkdownTile,
    DashboardSqlChartTile,
    DashboardTab,
    DashboardTileTypes,
    DashboardUnversionedFields,
    DashboardVersionedFields,
    findUnsafeMarkdownTileMarkup,
    getMalformedParameterControlMessages,
    hasMarkdownSyntaxScriptUrl,
    isDashboardChartTileType,
    isDashboardDataAppTileType,
    isDashboardHeadingTileType,
    isDashboardLoomTileType,
    isDashboardMarkdownTileType,
    isDashboardSqlChartTile,
    LightdashUser,
    normalizeAgentIdentityClaim,
    NotFoundError,
    ParameterError,
    pruneParameterControls,
    sanitizeMarkdownTileContent,
    SavedChart,
    SessionUser,
    UnexpectedServerError,
    UpdateMultipleDashboards,
    UserDashboardsSummary,
    validateParameterControls,
    type AgentIdentityClaim,
    type DashboardBasicDetailsWithTileTypes,
    type DashboardConfig,
    type DashboardFilters,
    type DashboardParameterControl,
    type DashboardParameters,
    type DashboardVersionSummary,
    type ParameterDefinitions,
    type StoredAgentIdentityClaim,
} from '@lightdash/common';
import { Knex } from 'knex';
import { validate as isValidUuid, v4 as uuidv4 } from 'uuid';
import { AppsTableName } from '../../database/entities/apps';
import {
    ComposerChartsTableName,
    DashboardTileComposerChartsTableName,
} from '../../database/entities/composerCharts';
import {
    DashboardsTableName,
    DashboardTable,
    DashboardTabsTableName,
    DashboardTileChartTable,
    DashboardTileChartTableName,
    DashboardTileDataAppsTableName,
    DashboardTileHeadingsTableName,
    DashboardTileLoomsTableName,
    DashboardTileMarkdownsTableName,
    DashboardTileSqlChartTableName,
    DashboardTilesTableName,
    DashboardVersionsTableName,
    DashboardVersionTable,
    DashboardViewsTableName,
} from '../../database/entities/dashboards';
import { DashboardSlugMappingsTableName } from '../../database/entities/dashboardSlugMappings';
import { EmailTableName } from '../../database/entities/emails';
import {
    OrganizationTable,
    OrganizationTableName,
} from '../../database/entities/organizations';
import {
    PinnedDashboardTable,
    PinnedDashboardTableName,
    PinnedListTable,
    PinnedListTableName,
} from '../../database/entities/pinnedList';
import {
    ProjectTable,
    ProjectTableName,
} from '../../database/entities/projects';
import {
    SavedChartAdditionalMetricTableName,
    SavedChartCustomSqlDimensionsTableName,
    SavedChartsTableName,
    SavedChartTable,
    SavedChartVersionsTableName,
} from '../../database/entities/savedCharts';
import { SavedSqlTableName } from '../../database/entities/savedSql';
import { SpaceTableName } from '../../database/entities/spaces';
import { UserTable, UserTableName } from '../../database/entities/users';
import { DbValidationTable } from '../../database/entities/validation';
import Logger from '../../logging/logger';
import { BoltSearchService } from '../../services/BoltSearchService/BoltSearchService';
import {
    acquireProjectSlugLock,
    generateUniqueSlugScopedToProject,
    MAX_SLUG_ALIAS_LENGTH,
} from '../../utils/SlugUtils';
import { ContentVerificationModel } from '../ContentVerificationModel';
import { type OnContentVersionCreated } from '../OnContentVersionCreated';
import {
    insertComposerChartTiles,
    onComposerChartTile,
    onNonDeletedComposerChart,
    restoreDashboardComposerCharts,
    softDeleteDashboardComposerCharts,
    toComposerChartTile,
} from './composerChartTiles';
import {
    fromDbHeadingTileConfig,
    toDbHeadingTileConfig,
    type DbHeadingTileConfig,
} from './headingTileConfig';
import { leftJoinLatestDashboardVersion } from './latestDashboardVersion';
import Transaction = Knex.Transaction;
import { dismissOpenContentDrafts } from '../ContentDraftModel';
import { cancelPendingContentReviewRequests } from '../ContentReviewRequestModel';

export type GetDashboardQuery = Pick<
    DashboardTable['base'],
    | 'dashboard_id'
    | 'dashboard_uuid'
    | 'name'
    | 'description'
    | 'slug'
    | 'views_count'
    | 'first_viewed_at'
> &
    Pick<
        DashboardVersionTable['base'],
        | 'dashboard_version_id'
        | 'dashboard_version_uuid'
        | 'created_at'
        | 'config'
    > &
    Pick<ProjectTable['base'], 'project_uuid'> &
    Pick<UserTable['base'], 'user_uuid' | 'first_name' | 'last_name'> &
    Pick<OrganizationTable['base'], 'organization_uuid'> &
    Pick<PinnedListTable['base'], 'pinned_list_uuid'> &
    Pick<PinnedDashboardTable['base'], 'order'> & {
        owner_user_uuid: string | null;
        owner_first_name: string | null;
        owner_last_name: string | null;
        owner_email: string | null;
    };

export type GetDashboardDetailsQuery = Pick<
    DashboardTable['base'],
    | 'dashboard_uuid'
    | 'name'
    | 'description'
    | 'views_count'
    | 'first_viewed_at'
> &
    Pick<DashboardVersionTable['base'], 'created_at'> &
    Pick<ProjectTable['base'], 'project_uuid'> &
    Pick<UserTable['base'], 'user_uuid' | 'first_name' | 'last_name'> &
    Pick<OrganizationTable['base'], 'organization_uuid'> &
    Pick<PinnedListTable['base'], 'pinned_list_uuid'> &
    Pick<PinnedDashboardTable['base'], 'order'>;

export type GetChartTileQuery = Pick<
    DashboardTileChartTable['base'],
    'dashboard_tile_uuid'
> &
    Pick<SavedChartTable['base'], 'saved_query_uuid'>;

type DashboardModelArguments = {
    database: Knex;
    contentVerificationModel?: ContentVerificationModel;
    boltSearchService?: BoltSearchService;
};

type DeletedDashboardSlugOwner = {
    dashboard_uuid: string;
    deleted_by_user_uuid: string | null;
};

const getDashboardSlugOwner = async (
    database: Knex,
    projectUuid: string,
    slug: string,
): Promise<
    (DeletedDashboardSlugOwner & { deleted_at: Date | null }) | undefined
> => {
    const columns = {
        dashboard_uuid: `${DashboardsTableName}.dashboard_uuid`,
        deleted_at: `${DashboardsTableName}.deleted_at`,
        deleted_by_user_uuid: `${DashboardsTableName}.deleted_by_user_uuid`,
    };
    const canonicalOwner = await database(DashboardsTableName)
        .where(`${DashboardsTableName}.project_uuid`, projectUuid)
        .where(`${DashboardsTableName}.slug`, slug)
        .select(columns)
        .first();
    if (canonicalOwner) return canonicalOwner;

    return database(DashboardSlugMappingsTableName)
        .innerJoin(
            DashboardsTableName,
            `${DashboardsTableName}.dashboard_uuid`,
            `${DashboardSlugMappingsTableName}.dashboard_uuid`,
        )
        .where(`${DashboardSlugMappingsTableName}.project_uuid`, projectUuid)
        .where(`${DashboardsTableName}.project_uuid`, projectUuid)
        .where(`${DashboardSlugMappingsTableName}.slug`, slug)
        .select(columns)
        .first();
};

const keepSavedTiles = <T>(
    byTileUuid: Record<string, T>,
    savedTileUuids: Set<string>,
): Record<string, T> =>
    Object.fromEntries(
        Object.entries(byTileUuid).filter(([tileUuid]) =>
            savedTileUuids.has(tileUuid),
        ),
    );

/** Drops date zoom targets and parameter control tile targets of tiles not in this version */
export const pruneConfigTileTargets = (
    config: DashboardConfig | undefined,
    savedTileUuids: Set<string>,
): DashboardConfig | undefined =>
    config && {
        ...config,
        ...(config.dateZoomConfig && {
            dateZoomConfig: {
                ...config.dateZoomConfig,
                tileTargets: keepSavedTiles(
                    config.dateZoomConfig.tileTargets,
                    savedTileUuids,
                ),
            },
        }),
        ...(config.parameterControls && {
            parameterControls: pruneParameterControls(
                config.parameterControls,
                { isTile: (tileUuid) => savedTileUuids.has(tileUuid) },
            ),
        }),
    };

/** Rejects parameter controls that break the one-setter rules, naming the controls and tiles */
export const assertValidParameterControls = (
    controls: DashboardParameterControl[] | undefined,
    definitions?: ParameterDefinitions,
    tileNameOf?: (tileUuid: string) => string,
): void => {
    const messages = validateParameterControls(
        controls ?? [],
        definitions,
        tileNameOf,
    );
    if (messages.length > 0) {
        throw new ParameterError(messages.join('. '));
    }
};

export const validateAndPruneDashboardConfig = (
    configInput: DashboardConfig | undefined,
    tiles: DashboardVersionedFields['tiles'],
): DashboardConfig | undefined => {
    const savedTileUuids = new Set(
        tiles.map((tile) => tile.uuid).filter((uuid): uuid is string => !!uuid),
    );
    if (configInput?.parameterControls !== undefined) {
        const messages = getMalformedParameterControlMessages(
            configInput.parameterControls,
        );
        if (messages.length) throw new ParameterError(messages.join('. '));
    }
    const config = pruneConfigTileTargets(configInput, savedTileUuids);
    if (config?.parameterControls) {
        const tileNames = new Map(
            tiles.flatMap((tile) => {
                if (!tile.uuid) return [];
                const { properties } = tile;
                return [
                    [
                        tile.uuid,
                        properties.title ||
                            ('chartName' in properties
                                ? properties.chartName
                                : null) ||
                            tile.uuid,
                    ],
                ];
            }),
        );
        assertValidParameterControls(
            config.parameterControls,
            undefined,
            (uuid) => tileNames.get(uuid) ?? uuid,
        );
    }

    return config;
};

export class DashboardModel {
    private readonly database: Knex;

    private contentVerificationModel: ContentVerificationModel | undefined;

    private readonly boltSearchService: BoltSearchService;

    constructor(args: DashboardModelArguments) {
        this.database = args.database;
        this.contentVerificationModel = args.contentVerificationModel;
        this.boltSearchService =
            args.boltSearchService ?? new BoltSearchService();
    }

    private static async createVersion(
        trx: Transaction,
        dashboardId: number,
        version: DashboardVersionedFields,
        agentIdentity: AgentIdentityClaim | null,
    ): Promise<string> {
        const config = validateAndPruneDashboardConfig(
            version.config,
            version.tiles,
        );

        const [versionId] = await trx(DashboardVersionsTableName).insert(
            {
                agent_identity: agentIdentity,
                dashboard_id: dashboardId,
                dashboard_version_uuid: uuidv4(),
                updated_by_user_uuid: version.updatedByUser?.userUuid,
                config,
            },
            [
                'dashboard_version_id',
                'dashboard_version_uuid',
                'updated_by_user_uuid',
            ],
        );

        await trx(DashboardViewsTableName).insert({
            dashboard_version_id: versionId.dashboard_version_id,
            name: 'Default',
            filters: version.filters || {
                dimensions: [],
                metrics: [],
                tableCalculations: [],
            },
            parameters: version.parameters || null,
        });

        if (version.tabs.length > 0) {
            await trx(DashboardTabsTableName).insert(
                version.tabs.map((tab) => ({
                    dashboard_version_id: versionId.dashboard_version_id,
                    name: tab.name,
                    uuid: tab.uuid,
                    dashboard_id: dashboardId,
                    order: tab.order,
                    hidden: tab.hidden ?? false,
                })),
            );
        }

        // Tiles may carry a tabUuid for a tab that no longer exists in this
        // version (stale frontend state, concurrent edits, CLI/promotion).
        // Drop those references so the insert can't violate the
        // (tab_uuid, dashboard_version_id) FK on dashboard_tabs.
        const validTabUuids = new Set(version.tabs.map((tab) => tab.uuid));

        const tilesWithUuids: Array<
            | (CreateDashboardChartTile & { uuid: string })
            | (CreateDashboardMarkdownTile & { uuid: string })
            | (CreateDashboardLoomTile & { uuid: string })
            | (CreateDashboardSqlChartTile & { uuid: string })
            | (CreateDashboardHeadingTile & { uuid: string })
            | (CreateDashboardDataAppTile & { uuid: string })
            | (CreateDashboardComposerChartTile & { uuid: string })
        > = version.tiles.map((tile) => ({
            ...tile,
            uuid: tile.uuid || uuidv4(),
        }));

        const droppedTabUuids = [
            ...new Set(
                tilesWithUuids
                    .map((t) => t.tabUuid)
                    .filter(
                        (uuid): uuid is string =>
                            !!uuid && !validTabUuids.has(uuid),
                    ),
            ),
        ];
        if (droppedTabUuids.length > 0) {
            Logger.warn(
                `Dropped stale tabUuid on tiles for dashboard ${dashboardId} version ${versionId.dashboard_version_id}: ${droppedTabUuids.join(', ')}`,
            );
        }

        if (tilesWithUuids.length > 0) {
            await trx(DashboardTilesTableName).insert(
                tilesWithUuids.map(({ uuid, type, w, h, x, y, tabUuid }) => ({
                    dashboard_version_id: versionId.dashboard_version_id,
                    dashboard_tile_uuid: uuid,
                    type,
                    height: h,
                    width: w,
                    x_offset: x,
                    y_offset: y,
                    tab_uuid:
                        tabUuid && validTabUuids.has(tabUuid) ? tabUuid : null,
                })),
            );
        }

        const chartTiles = tilesWithUuids.filter(isDashboardChartTileType);
        if (chartTiles.length > 0) {
            const chartIds = await trx(SavedChartsTableName)
                .select(['saved_query_id', 'saved_query_uuid'])
                .whereIn(
                    'saved_query_uuid',
                    chartTiles.map(
                        ({ properties }) => properties.savedChartUuid,
                    ),
                )
                .whereNull('deleted_at');

            const getChartId = (savedChartUuid: string): number => {
                const matchingChartId = chartIds.find(
                    (chart) => chart.saved_query_uuid === savedChartUuid,
                )?.saved_query_id;
                if (matchingChartId === undefined) {
                    throw new NotFoundError('Saved chart not found');
                }
                return matchingChartId;
            };

            await trx(DashboardTileChartTableName).insert(
                tilesWithUuids
                    .filter(isDashboardChartTileType)
                    .map(({ uuid, properties }) => ({
                        dashboard_version_id: versionId.dashboard_version_id,
                        dashboard_tile_uuid: uuid,
                        saved_chart_id: properties.savedChartUuid
                            ? getChartId(properties.savedChartUuid)
                            : null,
                        hide_title: properties.hideTitle,
                        title: properties.title,
                    })),
            );
        }

        const loomTiles = tilesWithUuids.filter(isDashboardLoomTileType);
        if (loomTiles.length > 0) {
            await trx(DashboardTileLoomsTableName).insert(
                loomTiles.map(({ uuid, properties }) => ({
                    dashboard_version_id: versionId.dashboard_version_id,
                    dashboard_tile_uuid: uuid,
                    title: properties.title,
                    url: properties.url,
                    hide_title: properties.hideTitle,
                })),
            );
        }

        const markdownTiles = tilesWithUuids.filter(
            isDashboardMarkdownTileType,
        );
        if (markdownTiles.length > 0) {
            const cleanedTiles = markdownTiles.map(({ uuid, properties }) => ({
                uuid,
                properties,
                content: sanitizeMarkdownTileContent(properties.content),
            }));
            cleanedTiles.forEach(({ uuid, properties, content }) => {
                const tile = `markdown tile ${uuid} for dashboard ${dashboardId} version ${versionId.dashboard_version_id}`;
                const unsafeMarkup = findUnsafeMarkdownTileMarkup(
                    properties.content,
                );
                if (unsafeMarkup.length > 0) {
                    Logger.warn(
                        `Removed unsafe markup from ${tile}: ${unsafeMarkup.join(', ')}`,
                    );
                }
                if (hasMarkdownSyntaxScriptUrl(content)) {
                    Logger.warn(
                        `Saved ${tile} with a script URL in markdown syntax, which renderers drop`,
                    );
                }
            });
            await trx(DashboardTileMarkdownsTableName).insert(
                cleanedTiles.map(({ uuid, properties, content }) => ({
                    dashboard_version_id: versionId.dashboard_version_id,
                    dashboard_tile_uuid: uuid,
                    title: properties.title,
                    content,
                    hide_frame: properties.hideFrame ?? false,
                })),
            );
        }

        const headingTiles = tilesWithUuids.filter(isDashboardHeadingTileType);
        if (headingTiles.length > 0) {
            await trx(DashboardTileHeadingsTableName).insert(
                headingTiles.map(({ uuid, properties }) => ({
                    dashboard_version_id: versionId.dashboard_version_id,
                    dashboard_tile_uuid: uuid,
                    text: properties.text,
                    show_divider: properties.showDivider ?? false,
                    config: toDbHeadingTileConfig(properties),
                })),
            );
        }

        const sqlChartTiles = tilesWithUuids.filter(isDashboardSqlChartTile);
        if (sqlChartTiles.length > 0) {
            await trx(DashboardTileSqlChartTableName).insert(
                sqlChartTiles.map(({ uuid, properties }) => ({
                    dashboard_version_id: versionId.dashboard_version_id,
                    dashboard_tile_uuid: uuid,
                    saved_sql_uuid: properties.savedSqlUuid,
                    hide_title: properties.hideTitle,
                    title: properties.title,
                })),
            );
        }

        const dataAppTiles = tilesWithUuids.filter(isDashboardDataAppTileType);
        if (dataAppTiles.length > 0) {
            await trx(DashboardTileDataAppsTableName).insert(
                dataAppTiles.map(({ uuid, properties }) => ({
                    dashboard_version_id: versionId.dashboard_version_id,
                    dashboard_tile_uuid: uuid,
                    app_uuid: properties.appUuid,
                    title: properties.title ?? null,
                    hide_title: properties.hideTitle ?? false,
                })),
            );
        }

        await insertComposerChartTiles(
            trx,
            dashboardId,
            versionId.dashboard_version_id,
            tilesWithUuids,
        );

        const tileUuids = tilesWithUuids.map((tile) => tile.uuid);

        // Local pick keeps the stored key order of tileTargets
        const pick = <T>(object: Record<string, T>, keys: string[]) =>
            Object.keys(object)
                .filter((key) => keys.includes(key))
                .reduce<typeof object>(
                    (obj, key) => ({ ...obj, [key]: object[key] }),
                    {},
                );

        const updateData: {
            filters: DashboardFilters;
            parameters?: DashboardParameters;
        } = {
            filters: {
                dimensions:
                    version.filters?.dimensions.map((filter) => ({
                        ...filter,
                        tileTargets: filter.tileTargets
                            ? pick(filter.tileTargets, tileUuids)
                            : undefined,
                    })) ?? [],
                metrics:
                    version.filters?.metrics?.map((filter) => ({
                        ...filter,
                        tileTargets: filter.tileTargets
                            ? pick(filter.tileTargets, tileUuids)
                            : undefined,
                    })) ?? [],
                tableCalculations:
                    version.filters?.tableCalculations?.map((filter) => ({
                        ...filter,
                        tileTargets: filter.tileTargets
                            ? pick(filter.tileTargets, tileUuids)
                            : undefined,
                    })) ?? [],
            },
        };

        // Only update parameters if they were provided in the version
        if (version.parameters !== undefined) {
            updateData.parameters = version.parameters;
        }

        await trx(DashboardViewsTableName)
            .update(updateData)
            .where({ dashboard_version_id: versionId.dashboard_version_id });
        return versionId.dashboard_version_uuid;
    }

    private async getDashboardVersionTileTypes(dashboardVersionId: number) {
        const tileTypes = await this.database(DashboardTilesTableName)
            .select<
                {
                    type: DashboardTileTypes;
                }[]
            >(`${DashboardTilesTableName}.type`)
            .where(
                `${DashboardTilesTableName}.dashboard_version_id`,
                dashboardVersionId,
            )
            .distinctOn(`${DashboardTilesTableName}.type`);

        return tileTypes.map((t) => t.type);
    }

    async getAllByProject(
        projectUuid: string,
        chartUuid?: string,
    ): Promise<DashboardBasicDetailsWithTileTypes[]> {
        const cteTableName = 'cte';
        const dashboardsQuery = this.database
            .with(cteTableName, (queryBuilder) => {
                void queryBuilder
                    .table(DashboardsTableName)
                    .modify(leftJoinLatestDashboardVersion)
                    .leftJoin(
                        SpaceTableName,
                        `${DashboardsTableName}.space_id`,
                        `${SpaceTableName}.space_id`,
                    )
                    .leftJoin(
                        UserTableName,
                        `${UserTableName}.user_uuid`,
                        `${DashboardVersionsTableName}.updated_by_user_uuid`,
                    )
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
                        PinnedDashboardTableName,
                        `${PinnedDashboardTableName}.dashboard_uuid`,
                        `${DashboardsTableName}.dashboard_uuid`,
                    )
                    .leftJoin(
                        PinnedListTableName,
                        `${PinnedListTableName}.pinned_list_uuid`,
                        `${PinnedDashboardTableName}.pinned_list_uuid`,
                    )
                    .select<GetDashboardDetailsQuery[]>([
                        `${DashboardsTableName}.dashboard_uuid`,
                        `${DashboardsTableName}.slug`,
                        `${DashboardsTableName}.name`,
                        `${DashboardsTableName}.description`,
                        `${DashboardVersionsTableName}.created_at`,
                        `${DashboardVersionsTableName}.dashboard_version_id`,
                        `${ProjectTableName}.project_uuid`,
                        `${UserTableName}.user_uuid`,
                        `${UserTableName}.first_name`,
                        `${UserTableName}.last_name`,
                        `${OrganizationTableName}.organization_uuid`,
                        `${SpaceTableName}.space_uuid`,
                        `${PinnedListTableName}.pinned_list_uuid`,
                        `${PinnedDashboardTableName}.order`,
                        `${DashboardsTableName}.views_count`,
                        `${DashboardsTableName}.first_viewed_at`,
                        this.database.raw(`
                            COALESCE(
                                (
                                    SELECT json_agg(validations.*)
                                    FROM validations
                                    WHERE validations.dashboard_uuid = ${DashboardsTableName}.dashboard_uuid
                                    AND validations.job_id IS NULL
                                ), '[]'
                            ) as validation_errors
                        `),
                    ])
                    .orderBy([
                        {
                            column: `${DashboardVersionsTableName}.dashboard_id`,
                        },
                        {
                            column: `${DashboardVersionsTableName}.created_at`,
                            order: 'desc',
                        },
                    ])
                    .distinctOn(`${DashboardVersionsTableName}.dashboard_id`)
                    .where(`${ProjectTableName}.project_uuid`, projectUuid)
                    .whereNull(`${DashboardsTableName}.deleted_at`);
            })
            .select(`${cteTableName}.*`);

        if (chartUuid) {
            void dashboardsQuery
                .leftJoin(
                    DashboardTilesTableName,
                    `${DashboardTilesTableName}.dashboard_version_id`,
                    `${cteTableName}.dashboard_version_id`,
                )
                .leftJoin(
                    DashboardTileChartTableName,
                    function joinDashboardTileChartTableName() {
                        this.on(
                            `${DashboardTileChartTableName}.dashboard_version_id`,
                            '=',
                            `${DashboardTilesTableName}.dashboard_version_id`,
                        );
                        this.andOn(
                            `${DashboardTileChartTableName}.dashboard_tile_uuid`,
                            '=',
                            `${DashboardTilesTableName}.dashboard_tile_uuid`,
                        );
                    },
                )
                .leftJoin(
                    SavedChartsTableName,
                    `${SavedChartsTableName}.saved_query_id`,
                    `${DashboardTileChartTableName}.saved_chart_id`,
                )
                .whereNull(`${SavedChartsTableName}.deleted_at`)
                .distinctOn(`${cteTableName}.dashboard_uuid`)
                .andWhere(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    chartUuid,
                );
        }
        const dashboards = await dashboardsQuery.from(cteTableName);

        return Promise.all(
            dashboards.map(
                async ({
                    name,
                    description,
                    dashboard_uuid,
                    slug,
                    created_at,
                    project_uuid,
                    user_uuid,
                    first_name,
                    last_name,
                    organization_uuid,
                    space_uuid,
                    pinned_list_uuid,
                    order,
                    views_count,
                    first_viewed_at,
                    validation_errors,
                    dashboard_version_id,
                }) => {
                    const tileTypes =
                        await this.getDashboardVersionTileTypes(
                            dashboard_version_id,
                        );

                    return {
                        organizationUuid: organization_uuid,
                        name,
                        description,
                        uuid: dashboard_uuid,
                        slug,
                        updatedAt: created_at,
                        projectUuid: project_uuid,
                        updatedByUser: {
                            userUuid: user_uuid,
                            firstName: first_name,
                            lastName: last_name,
                        },
                        spaceUuid: space_uuid,
                        pinnedListUuid: pinned_list_uuid,
                        pinnedListOrder: order,
                        views: views_count,
                        firstViewedAt: first_viewed_at,
                        validationErrors: validation_errors?.map(
                            (error: DbValidationTable) => ({
                                validationUuid: error.validation_uuid,
                                validationId: error.validation_id,
                                error: error.error,
                                createdAt: error.created_at,
                            }),
                        ),
                        verification: null,
                        tileTypes,
                    };
                },
            ),
        );
    }

    async findDashboardsForValidation(
        projectUuid: string,
        dashboardUuid?: string,
    ): Promise<
        Array<{
            dashboardUuid: string;
            name: string;
            filters: DashboardFilters;
            parameters: DashboardParameters | null;
            chartUuids: string[];
            /** Tile uuid to the custom SQL dimension ids its chart's latest version defines */
            customDimensionIdsByTile: Record<string, string[]>;
        }>
    > {
        const cteName = 'dashboard_last_version_cte';
        return (
            this.database
                // cte to get the last version of each dashboard in the project
                .with(cteName, (qb) => {
                    let cteQuery = qb
                        .select({
                            dashboard_uuid: `${DashboardsTableName}.dashboard_uuid`,
                            name: `${DashboardsTableName}.name`,
                            dashboard_version_id: this.database.raw(
                                'MAX(dashboard_versions.dashboard_version_id)',
                            ),
                        })
                        .from(DashboardsTableName)
                        .leftJoin(
                            SpaceTableName,
                            `${DashboardsTableName}.space_id`,
                            `${SpaceTableName}.space_id`,
                        )
                        .leftJoin(
                            ProjectTableName,
                            `${SpaceTableName}.project_id`,
                            'projects.project_id',
                        )
                        .leftJoin(
                            DashboardVersionsTableName,
                            `${DashboardsTableName}.dashboard_id`,
                            `${DashboardVersionsTableName}.dashboard_id`,
                        )
                        .where('projects.project_uuid', projectUuid)
                        .whereNull(`${DashboardsTableName}.deleted_at`);

                    // Filter by specific dashboard UUID if provided
                    if (dashboardUuid) {
                        cteQuery = cteQuery.where(
                            `${DashboardsTableName}.dashboard_uuid`,
                            dashboardUuid,
                        );
                    }

                    void cteQuery.groupBy(
                        `${DashboardsTableName}.dashboard_uuid`,
                        `${DashboardsTableName}.name`,
                    );
                })
                .select({
                    dashboardUuid: `${cteName}.dashboard_uuid`,
                    name: `${cteName}.name`,
                    filters: `${DashboardViewsTableName}.filters`,
                    parameters: `${DashboardViewsTableName}.parameters`,
                    chartUuids: this.database.raw(
                        `COALESCE(ARRAY_AGG(DISTINCT ${SavedChartsTableName}.saved_query_uuid) FILTER (WHERE ${SavedChartsTableName}.saved_query_uuid IS NOT NULL), '{}')`,
                    ),
                    customDimensionIdsByTile: this.database.raw(
                        `COALESCE(JSONB_OBJECT_AGG(${DashboardTileChartTableName}.dashboard_tile_uuid, (SELECT COALESCE(JSONB_AGG(cd.id), '[]') FROM ${SavedChartCustomSqlDimensionsTableName} cd WHERE cd.saved_queries_version_id = (SELECT MAX(v.saved_queries_version_id) FROM ${SavedChartVersionsTableName} v WHERE v.saved_query_id = ${SavedChartsTableName}.saved_query_id))) FILTER (WHERE ${SavedChartsTableName}.saved_query_uuid IS NOT NULL), '{}')`,
                    ),
                })
                .from(cteName)
                .leftJoin(
                    DashboardViewsTableName,
                    `${cteName}.dashboard_version_id`,
                    `${DashboardViewsTableName}.dashboard_version_id`,
                )
                .leftJoin(
                    DashboardTileChartTableName,
                    `${cteName}.dashboard_version_id`,
                    `${DashboardTileChartTableName}.dashboard_version_id`,
                )
                .leftJoin(
                    SavedChartsTableName,
                    `${DashboardTileChartTableName}.saved_chart_id`,
                    `${SavedChartsTableName}.saved_query_id`,
                )
                .whereNull(`${SavedChartsTableName}.deleted_at`)
                .groupBy(1, 2, 3, 4)
        );
    }

    async getSlugsForUuids(uuids: string[]): Promise<Record<string, string>> {
        // Uuids are globally unique, so no need to filter by project
        const dashboards = await this.database(DashboardsTableName)
            .select('slug', 'dashboard_uuid')
            .whereIn('dashboard_uuid', uuids)
            .whereNull('deleted_at');
        return Object.fromEntries(
            dashboards.map((dashboard) => [
                dashboard.dashboard_uuid,
                dashboard.slug,
            ]),
        );
    }

    async getSummaryByUuid(dashboardUuid: string): Promise<{
        projectUuid: string;
        organizationUuid: string;
        spaceUuid: string;
    }> {
        const dashboard = await this.database(DashboardsTableName)
            .innerJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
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
            .select({
                projectUuid: `${ProjectTableName}.project_uuid`,
                organizationUuid: `${OrganizationTableName}.organization_uuid`,
                spaceUuid: `${SpaceTableName}.space_uuid`,
            })
            .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .first();

        if (!dashboard) {
            throw new NotFoundError('Dashboard not found');
        }

        return dashboard;
    }

    async find({
        slug,
        slugs,
        projectUuid,
        organizationUuid,
    }: {
        projectUuid?: string;
        organizationUuid?: string;
        slug?: string;
        slugs?: string[];
    }): Promise<
        Pick<
            DashboardDAO,
            'uuid' | 'name' | 'spaceUuid' | 'description' | 'slug'
        >[]
    > {
        const query = this.database(DashboardsTableName)
            .select(
                `${DashboardsTableName}.name`,
                `${DashboardsTableName}.dashboard_uuid`,
                `${SpaceTableName}.space_uuid`,
                `${DashboardsTableName}.description`,
                `${DashboardsTableName}.slug`,
            )
            .whereNull(`${DashboardsTableName}.deleted_at`);

        if (projectUuid || organizationUuid) {
            void query
                .innerJoin(SpaceTableName, function spaceJoin() {
                    this.on(
                        `${SpaceTableName}.space_id`,
                        '=',
                        `${DashboardsTableName}.space_id`,
                    );
                })
                .leftJoin(
                    'projects',
                    `${SpaceTableName}.project_id`,
                    'projects.project_id',
                );
        }

        if (projectUuid) {
            void query.where('projects.project_uuid', projectUuid);
        }

        if (organizationUuid) {
            void query
                .leftJoin(
                    OrganizationTableName,
                    `${OrganizationTableName}.organization_id`,
                    'projects.organization_id',
                )
                .where(
                    `${OrganizationTableName}.organization_uuid`,
                    organizationUuid,
                );
        }

        if (slug) {
            await this.applyDashboardSlugFilter(query, [slug], projectUuid);
        }

        if (slugs) {
            await this.applyDashboardSlugFilter(query, slugs, projectUuid);
        }

        const dashboards = await query;

        return dashboards.map(
            ({
                name,
                dashboard_uuid,
                space_uuid,
                description,
                slug: dashboardSlug,
            }) => ({
                name,
                description,
                uuid: dashboard_uuid,
                spaceUuid: space_uuid,
                slug: dashboardSlug,
            }),
        );
    }

    private async getDashboardUuidsForSlugAliases(
        slugs: string[],
        projectUuid?: string,
    ): Promise<string[]> {
        if (slugs.length === 0) return [];

        const query = this.database(DashboardSlugMappingsTableName)
            .select('dashboard_uuid')
            .whereIn('slug', slugs);

        if (projectUuid) {
            void query.where('project_uuid', projectUuid);
        }

        const aliases = await query;
        return aliases.map(({ dashboard_uuid }) => dashboard_uuid);
    }

    private async applyDashboardSlugFilter(
        query: Knex.QueryBuilder,
        slugs: string[],
        projectUuid?: string,
    ): Promise<void> {
        const aliasDashboardUuids = await this.getDashboardUuidsForSlugAliases(
            slugs,
            projectUuid,
        );

        void query.where((builder) => {
            void builder.whereIn(`${DashboardsTableName}.slug`, slugs);
            if (aliasDashboardUuids.length > 0) {
                void builder.orWhereIn(
                    `${DashboardsTableName}.dashboard_uuid`,
                    aliasDashboardUuids,
                );
            }
        });
    }

    private async resolveDashboardUuidBySlug(
        slug: string,
        projectUuid?: string,
        trx?: Knex.Transaction,
    ): Promise<string | undefined> {
        const dashboardQuery = (trx ?? this.database)(DashboardsTableName)
            .select('dashboard_uuid')
            .where('slug', slug);

        if (projectUuid) {
            void dashboardQuery.where('project_uuid', projectUuid);
        }

        const dashboard = await dashboardQuery.first();
        if (dashboard) return dashboard.dashboard_uuid;

        const aliasQuery = (trx ?? this.database)(
            DashboardSlugMappingsTableName,
        )
            .select('dashboard_uuid')
            .where('slug', slug);

        if (projectUuid) {
            void aliasQuery.where('project_uuid', projectUuid);
        }

        const alias = await aliasQuery.first();
        return alias?.dashboard_uuid;
    }

    async getSlugAliasesForUuids(uuids: string[]): Promise<string[]> {
        if (uuids.length === 0) return [];
        const aliases = await this.database(DashboardSlugMappingsTableName)
            .whereIn('dashboard_uuid', uuids)
            .select('slug');
        return aliases.map((alias) => alias.slug);
    }

    async renameSlug(
        {
            projectUuid,
            dashboardUuid,
            from,
            to,
        }: {
            projectUuid: string;
            dashboardUuid: string;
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

            const sourceOwner = await getDashboardSlugOwner(
                trx,
                projectUuid,
                from,
            );
            if (
                !sourceOwner ||
                sourceOwner.deleted_at ||
                sourceOwner.dashboard_uuid !== dashboardUuid
            ) {
                throw new NotFoundError(`Dashboard slug "${from}" not found`);
            }

            const dashboard = await trx(DashboardsTableName)
                .where(`${DashboardsTableName}.project_uuid`, projectUuid)
                .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
                .whereNull(`${DashboardsTableName}.deleted_at`)
                .select(`${DashboardsTableName}.slug`)
                .first();
            if (!dashboard) {
                throw new NotFoundError(`Dashboard slug "${from}" not found`);
            }

            if (dashboard.slug === to) {
                return;
            }

            if (dashboard.slug !== from) {
                throw new ConflictError(
                    `Dashboard slug "${from}" is a historical alias. Use the current slug "${dashboard.slug}" as the source`,
                );
            }

            const targetOwner = await getDashboardSlugOwner(
                trx,
                projectUuid,
                to,
            );
            if (targetOwner && targetOwner.dashboard_uuid !== dashboardUuid) {
                throw new ConflictError(
                    `Dashboard slug "${to}" is already in use in this project`,
                );
            }

            const targetIsAlias = targetOwner !== undefined;
            if (targetIsAlias) {
                await trx(DashboardSlugMappingsTableName)
                    .where('project_uuid', projectUuid)
                    .where('dashboard_uuid', dashboardUuid)
                    .where('slug', to)
                    .delete();
            }

            if (dashboard.slug.length <= MAX_SLUG_ALIAS_LENGTH) {
                await trx(DashboardSlugMappingsTableName).insert({
                    project_uuid: projectUuid,
                    dashboard_uuid: dashboardUuid,
                    slug: dashboard.slug,
                });
            }

            const updated = await trx(DashboardsTableName)
                .where('project_uuid', projectUuid)
                .where('dashboard_uuid', dashboardUuid)
                .where('slug', dashboard.slug)
                .whereNull('deleted_at')
                .update({ slug: to });
            if (updated !== 1) {
                throw new ConflictError(
                    `Dashboard slug "${dashboard.slug}" changed while it was being renamed`,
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
            items: [{ kind: 'dashboard', uuid: dashboardUuid }],
            source: 'DashboardModel.renameSlug',
            trx: transaction,
        });
    }

    async getByIdOrSlug(
        dashboardUuidOrSlug: string,
        options?: { deleted?: boolean | 'any'; projectUuid?: string },
        trx?: Knex.Transaction,
    ): Promise<DashboardDAO> {
        const database = trx ?? this.database;
        const query = database(DashboardsTableName)
            .leftJoin(
                DashboardVersionsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .leftJoin(
                UserTableName,
                `${DashboardVersionsTableName}.updated_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .leftJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .leftJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .leftJoin(
                PinnedDashboardTableName,
                `${PinnedDashboardTableName}.dashboard_uuid`,
                `${DashboardsTableName}.dashboard_uuid`,
            )
            .leftJoin(
                PinnedListTableName,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedDashboardTableName}.pinned_list_uuid`,
            )
            // Join for deleted_by user info
            .leftJoin(
                `${UserTableName} as deleted_by_user`,
                `${DashboardsTableName}.deleted_by_user_uuid`,
                'deleted_by_user.user_uuid',
            )
            .leftJoin(
                `${UserTableName} as owner_user`,
                `${DashboardsTableName}.owner_user_uuid`,
                'owner_user.user_uuid',
            )
            .leftJoin(
                `${EmailTableName} as owner_email`,
                function ownerEmailJoin() {
                    this.on(
                        'owner_email.user_id',
                        '=',
                        'owner_user.user_id',
                    ).andOnVal('owner_email.is_primary', true);
                },
            )
            .select<
                (GetDashboardQuery & {
                    content_created_at: Date;
                    project_name: string;
                    project_type: DashboardDAO['projectType'];
                    space_uuid: string;
                    space_name: string;
                    deleted_at: Date | null;
                    deleted_by_user_uuid: string | null;
                    deleted_by_user_first_name: string | null;
                    deleted_by_user_last_name: string | null;
                    color_palette_uuid: string | null;
                })[]
            >([
                `${ProjectTableName}.project_uuid`,
                `${ProjectTableName}.name as project_name`,
                `${ProjectTableName}.project_type`,
                database.raw(
                    `${DashboardsTableName}.created_at::timestamp as content_created_at`,
                ),
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardsTableName}.dashboard_uuid`,
                `${DashboardsTableName}.name`,
                `${DashboardsTableName}.description`,
                `${DashboardsTableName}.slug`,
                `${DashboardVersionsTableName}.dashboard_version_id`,
                `${DashboardVersionsTableName}.dashboard_version_uuid`,
                `${DashboardVersionsTableName}.created_at`,
                `${DashboardVersionsTableName}.config`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${OrganizationTableName}.organization_uuid`,
                `${SpaceTableName}.space_uuid`,
                `${SpaceTableName}.name as space_name`,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedDashboardTableName}.order`,
                `${DashboardsTableName}.views_count`,
                `${DashboardsTableName}.first_viewed_at`,
                `${DashboardsTableName}.deleted_at`,
                `${DashboardsTableName}.deleted_by_user_uuid`,
                `${DashboardsTableName}.color_palette_uuid`,
                'deleted_by_user.first_name as deleted_by_user_first_name',
                'deleted_by_user.last_name as deleted_by_user_last_name',
                `${DashboardsTableName}.owner_user_uuid`,
                'owner_user.first_name as owner_first_name',
                'owner_user.last_name as owner_last_name',
                'owner_email.email as owner_email',
            ])
            .orderBy(`${DashboardVersionsTableName}.created_at`, 'desc')
            .limit(1);

        // Filter by deleted status: deleted=true gets deleted items, deleted='any' skips filter, default gets non-deleted
        if (options?.deleted === 'any') {
            // No filter — find regardless of deleted status
        } else if (options?.deleted) {
            void query.whereNotNull(`${DashboardsTableName}.deleted_at`);
        } else {
            void query.whereNull(`${DashboardsTableName}.deleted_at`);
        }

        if (options?.projectUuid) {
            void query.where(
                `${DashboardsTableName}.project_uuid`,
                options.projectUuid,
            );
        }

        const fetchByUuid = async (dashboardUuid: string) => {
            const [dashboard] = await query
                .clone()
                .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid);
            return dashboard;
        };

        let dashboard = isValidUuid(dashboardUuidOrSlug)
            ? await fetchByUuid(dashboardUuidOrSlug)
            : undefined;

        if (!dashboard) {
            const resolvedDashboardUuid = await this.resolveDashboardUuidBySlug(
                dashboardUuidOrSlug,
                options?.projectUuid,
                trx,
            );
            dashboard = resolvedDashboardUuid
                ? await fetchByUuid(resolvedDashboardUuid)
                : undefined;
        }

        if (!dashboard) {
            throw new NotFoundError('Dashboard not found');
        }

        const viewQuery = database(DashboardViewsTableName)
            .select('*')
            .orderBy(`${DashboardViewsTableName}.created_at`, 'desc')
            .where(`dashboard_version_id`, dashboard.dashboard_version_id);

        const tilesQuery = database(DashboardTilesTableName)
            .select<
                {
                    x_offset: number;
                    y_offset: number;
                    type: DashboardTileTypes;
                    width: number;
                    height: number;
                    dashboard_tile_uuid: string;
                    saved_query_uuid: string | null;
                    saved_sql_uuid: string | null;
                    url: string | null;
                    content: string | null;
                    text: string | null;
                    hide_title: boolean | null;
                    hide_frame: boolean | null;
                    show_divider: boolean | null;
                    heading_config: DbHeadingTileConfig | null;
                    title: string | null;
                    views_count: string;
                    first_viewed_at: Date | null;
                    belongs_to_dashboard: boolean;
                    name: string | null;
                    last_version_chart_kind: string | null;
                    tab_uuid: string;
                    chart_slug: string;
                    app_uuid: string | null;
                    app_slug: string | null;
                    data_app_deleted_at: Date | null;
                    composer_chart_uuid: string | null;
                }[]
            >(
                `${DashboardTilesTableName}.x_offset`,
                `${DashboardTilesTableName}.y_offset`,
                `${DashboardTilesTableName}.type`,
                `${DashboardTilesTableName}.width`,
                `${DashboardTilesTableName}.height`,
                `${DashboardTilesTableName}.dashboard_tile_uuid`,
                `${DashboardTilesTableName}.tab_uuid`,
                `${SavedChartsTableName}.saved_query_uuid`,
                database.raw(
                    ` COALESCE(
                        ${SavedChartsTableName}.name,
                        ${SavedSqlTableName}.name,
                        ${ComposerChartsTableName}.name
                    ) AS name`,
                ),
                database.raw(
                    ` COALESCE(
                        ${SavedChartsTableName}.slug,
                        ${SavedSqlTableName}.slug,
                        ${ComposerChartsTableName}.slug
                    ) AS chart_slug`,
                ),
                `${SavedChartsTableName}.last_version_chart_kind`,
                `${DashboardTileSqlChartTableName}.saved_sql_uuid`,
                database.raw(
                    `${SavedChartsTableName}.dashboard_uuid IS NOT NULL AS belongs_to_dashboard`,
                ),
                database.raw(
                    `COALESCE(
                        ${DashboardTileChartTableName}.title,
                        ${DashboardTileLoomsTableName}.title,
                        ${DashboardTileMarkdownsTableName}.title,
                        ${DashboardTileSqlChartTableName}.title,
                        ${DashboardTileDataAppsTableName}.title,
                        ${DashboardTileComposerChartsTableName}.title
                    ) AS title`,
                ),
                database.raw(
                    `COALESCE(
                        ${DashboardTileLoomsTableName}.hide_title,
                        ${DashboardTileChartTableName}.hide_title,
                        ${DashboardTileSqlChartTableName}.hide_title,
                        ${DashboardTileDataAppsTableName}.hide_title,
                        ${DashboardTileComposerChartsTableName}.hide_title
                    ) AS hide_title`,
                ),
                `${DashboardTileLoomsTableName}.url`,
                `${DashboardTileMarkdownsTableName}.content`,
                `${DashboardTileMarkdownsTableName}.hide_frame`,
                `${DashboardTileHeadingsTableName}.text`,
                `${DashboardTileHeadingsTableName}.show_divider`,
                `${DashboardTileHeadingsTableName}.config AS heading_config`,
                `${DashboardTileDataAppsTableName}.app_uuid`,
                `${DashboardTileComposerChartsTableName}.composer_chart_uuid`,
                database.raw(`${AppsTableName}.slug AS app_slug`),
                database.raw(
                    `${AppsTableName}.deleted_at AS data_app_deleted_at`,
                ),
            )
            .leftJoin(DashboardTileChartTableName, function chartsJoin() {
                this.on(
                    `${DashboardTileChartTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileChartTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(DashboardTileSqlChartTableName, function sqlChartsJoin() {
                this.on(
                    `${DashboardTileSqlChartTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileSqlChartTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(DashboardTileLoomsTableName, function loomsJoin() {
                this.on(
                    `${DashboardTileLoomsTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileLoomsTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(DashboardTileMarkdownsTableName, function markdownJoin() {
                this.on(
                    `${DashboardTileMarkdownsTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileMarkdownsTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(DashboardTileHeadingsTableName, function headingsJoin() {
                this.on(
                    `${DashboardTileHeadingsTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileHeadingsTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(SavedSqlTableName, function nonDeletedSavedSqlJoin() {
                this.on(
                    `${DashboardTileSqlChartTableName}.saved_sql_uuid`,
                    '=',
                    `${SavedSqlTableName}.saved_sql_uuid`,
                ).andOnNull(`${SavedSqlTableName}.deleted_at`);
            })
            .leftJoin(SavedChartsTableName, function savedChartsJoin() {
                this.on(
                    `${DashboardTileChartTableName}.saved_chart_id`,
                    '=',
                    `${SavedChartsTableName}.saved_query_id`,
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .leftJoin(DashboardTileDataAppsTableName, function dataAppsJoin() {
                this.on(
                    `${DashboardTileDataAppsTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileDataAppsTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            // Intentionally does NOT filter `apps.deleted_at IS NULL`. We
            // need to surface soft-deleted apps so the frontend can render a
            // "this app no longer exists" placeholder instead of a broken
            // iframe.
            .leftJoin(
                AppsTableName,
                `${DashboardTileDataAppsTableName}.app_uuid`,
                `${AppsTableName}.app_id`,
            )
            .leftJoin(DashboardTileComposerChartsTableName, onComposerChartTile)
            .leftJoin(ComposerChartsTableName, onNonDeletedComposerChart)
            .where(
                `${DashboardTilesTableName}.dashboard_version_id`,
                dashboard.dashboard_version_id,
            )
            .orderBy([
                { column: `${DashboardTilesTableName}.y_offset` },
                { column: `${DashboardTilesTableName}.x_offset` },
                { column: `${DashboardTilesTableName}.tab_uuid` },
                {
                    column: `${DashboardTilesTableName}.dashboard_tile_uuid`,
                },
            ]);

        const tabsQuery = database(DashboardTabsTableName)
            .select<DashboardTab[]>(
                `${DashboardTabsTableName}.name`,
                `${DashboardTabsTableName}.uuid`,
                `${DashboardTabsTableName}.order`,
                `${DashboardTabsTableName}.hidden`,
            )
            .where(
                `${DashboardTabsTableName}.dashboard_version_id`,
                dashboard.dashboard_version_id,
            )
            .andWhere(
                `${DashboardTabsTableName}.dashboard_id`,
                dashboard.dashboard_id,
            );

        const verificationQuery = this.contentVerificationModel?.getByContent(
            ContentType.DASHBOARD,
            dashboard.dashboard_uuid,
            trx,
        );

        const [[view], tiles, tabs, verificationResult] = await Promise.all([
            viewQuery,
            tilesQuery,
            tabsQuery,
            verificationQuery,
        ]);
        const verification = verificationResult ?? null;

        // A version may have no dashboard_views row (e.g. legacy or partially
        // written data). Guard the backfill — the return below already defaults
        // `filters` when `view` is absent.
        if (view?.filters) {
            view.filters.tableCalculations =
                view.filters.tableCalculations || [];
        }

        return {
            createdAt: dashboard.content_created_at,
            projectName: dashboard.project_name,
            projectType: dashboard.project_type,
            organizationUuid: dashboard.organization_uuid,
            projectUuid: dashboard.project_uuid,
            dashboardVersionId: dashboard.dashboard_version_id,
            versionUuid: dashboard.dashboard_version_uuid,
            uuid: dashboard.dashboard_uuid,
            name: dashboard.name,
            verification,
            description: dashboard.description,
            updatedAt: dashboard.created_at,
            pinnedListUuid: dashboard.pinned_list_uuid,
            pinnedListOrder: dashboard.order,
            tiles: tiles.map(
                ({
                    type,
                    height,
                    width,
                    x_offset,
                    y_offset,
                    dashboard_tile_uuid,
                    saved_query_uuid,
                    saved_sql_uuid,
                    title,
                    hide_title,
                    url,
                    content,
                    hide_frame,
                    show_divider,
                    heading_config,
                    text,
                    belongs_to_dashboard,
                    name,
                    last_version_chart_kind,
                    tab_uuid,
                    chart_slug,
                    app_uuid,
                    app_slug,
                    data_app_deleted_at,
                    composer_chart_uuid,
                }) => {
                    const base: Omit<
                        DashboardDAO['tiles'][number],
                        'type' | 'properties'
                    > = {
                        uuid: dashboard_tile_uuid,
                        x: x_offset,
                        y: y_offset,
                        h: height,
                        w: width,
                        tabUuid: tab_uuid,
                    };

                    const commonProperties = {
                        title: title ?? '',
                        hideTitle: hide_title ?? false,
                    };
                    switch (type) {
                        case DashboardTileTypes.SAVED_CHART:
                            return <DashboardChartTile>{
                                ...base,
                                type: DashboardTileTypes.SAVED_CHART,
                                properties: {
                                    ...commonProperties,
                                    savedChartUuid: saved_query_uuid,
                                    belongsToDashboard: belongs_to_dashboard,
                                    chartName: name,
                                    chartSlug: chart_slug,
                                    lastVersionChartKind:
                                        last_version_chart_kind,
                                },
                            };
                        case DashboardTileTypes.MARKDOWN:
                            return <DashboardMarkdownTile>{
                                ...base,
                                type: DashboardTileTypes.MARKDOWN,
                                properties: {
                                    ...commonProperties,
                                    content: sanitizeMarkdownTileContent(
                                        content || '',
                                    ),
                                    hideFrame: hide_frame ?? false,
                                },
                            };
                        case DashboardTileTypes.LOOM:
                            return <DashboardLoomTile>{
                                ...base,
                                type: DashboardTileTypes.LOOM,
                                properties: {
                                    ...commonProperties,
                                    url: url || '',
                                },
                            };
                        case DashboardTileTypes.SQL_CHART:
                            return <DashboardSqlChartTile>{
                                ...base,
                                type: DashboardTileTypes.SQL_CHART,
                                properties: {
                                    ...commonProperties,
                                    chartName: name,
                                    savedSqlUuid: saved_sql_uuid,
                                    chartSlug: chart_slug,
                                },
                            };
                        case DashboardTileTypes.HEADING:
                            return <DashboardHeadingTile>{
                                ...base,
                                type: DashboardTileTypes.HEADING,
                                properties: {
                                    text: text || '',
                                    showDivider: show_divider ?? false,
                                    ...fromDbHeadingTileConfig(heading_config),
                                },
                            };
                        case DashboardTileTypes.DATA_APP:
                            return <DashboardDataAppTile>{
                                ...base,
                                type: DashboardTileTypes.DATA_APP,
                                properties: {
                                    ...commonProperties,
                                    appUuid: app_uuid ?? '',
                                    appSlug: app_slug ?? null,
                                    appDeletedAt:
                                        data_app_deleted_at?.toISOString() ??
                                        null,
                                },
                            };
                        case DashboardTileTypes.COMPOSER_CHART:
                            return toComposerChartTile(base, {
                                title,
                                hide_title,
                                composer_chart_uuid,
                                name,
                                chart_slug,
                            });
                        default: {
                            return assertUnreachable(
                                type,
                                new UnexpectedServerError(
                                    `Dashboard tile type "${type}" not recognised`,
                                ),
                            );
                        }
                    }
                },
            ),
            tabs,
            filters: view?.filters || {
                dimensions: [],
                metrics: [],
                tableCalculations: [],
            },
            parameters: view?.parameters || undefined,
            spaceUuid: dashboard.space_uuid,
            spaceName: dashboard.space_name,
            views: dashboard.views_count,
            firstViewedAt: dashboard.first_viewed_at,
            updatedByUser: {
                userUuid: dashboard.user_uuid,
                firstName: dashboard.first_name,
                lastName: dashboard.last_name,
            },
            slug: dashboard.slug,
            config: dashboard?.config,
            colorPaletteUuid: dashboard.color_palette_uuid ?? null,
            owner: dashboard.owner_user_uuid
                ? {
                      userUuid: dashboard.owner_user_uuid,
                      firstName: dashboard.owner_first_name ?? '',
                      lastName: dashboard.owner_last_name ?? '',
                      email: dashboard.owner_email,
                  }
                : null,
            ...(dashboard.deleted_at
                ? {
                      deletedAt: dashboard.deleted_at,
                      deletedBy: dashboard.deleted_by_user_uuid
                          ? {
                                userUuid: dashboard.deleted_by_user_uuid,
                                firstName:
                                    dashboard.deleted_by_user_first_name ?? '',
                                lastName:
                                    dashboard.deleted_by_user_last_name ?? '',
                            }
                          : null,
                  }
                : {}),
        };
    }

    /**
     * Lightweight query to fetch only dashboard parameters without loading
     * tiles, tabs, verification, or other dashboard metadata.
     * Used by dashboard chart query execution where only parameters are needed.
     */
    async getDashboardParameterStateByIdOrSlug(
        dashboardUuidOrSlug: string,
        projectUuid: string,
    ): Promise<
        {
            parameters: DashboardParameters | undefined;
            spaceUuid: string;
        } & Pick<DashboardConfig, 'parameterControls'>
    > {
        const query = this.database(DashboardsTableName)
            .innerJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .innerJoin(
                DashboardVersionsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .leftJoin(
                DashboardViewsTableName,
                `${DashboardVersionsTableName}.dashboard_version_id`,
                `${DashboardViewsTableName}.dashboard_version_id`,
            )
            .select<
                | {
                      parameters: DashboardParameters | null;
                      config: DashboardConfig | null;
                      space_uuid: string;
                  }
                | undefined
            >(
                `${DashboardViewsTableName}.parameters`,
                `${DashboardVersionsTableName}.config`,
                `${SpaceTableName}.space_uuid`,
            )
            .where(`${DashboardsTableName}.project_uuid`, projectUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .orderBy(`${DashboardVersionsTableName}.created_at`, 'desc')
            .orderBy(`${DashboardViewsTableName}.created_at`, 'desc');

        const fetchByUuid = (dashboardUuid: string) =>
            query
                .clone()
                .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
                .first();

        let row = isValidUuid(dashboardUuidOrSlug)
            ? await fetchByUuid(dashboardUuidOrSlug)
            : undefined;

        if (!row) {
            const resolvedDashboardUuid = await this.resolveDashboardUuidBySlug(
                dashboardUuidOrSlug,
                projectUuid,
            );
            row = resolvedDashboardUuid
                ? await fetchByUuid(resolvedDashboardUuid)
                : undefined;
        }

        if (!row) {
            throw new NotFoundError('Dashboard not found');
        }

        return {
            parameters: row.parameters ?? undefined,
            parameterControls: row.config?.parameterControls,
            spaceUuid: row.space_uuid,
        };
    }

    /*
    This utility method wraps the slug generation functionality for testing purposes
    */
    static async generateUniqueSlug(
        trx: Knex,
        projectUuid: string,
        slug: string,
    ): Promise<string> {
        return generateUniqueSlugScopedToProject(
            trx,
            projectUuid,
            DashboardsTableName,
            slug,
        );
    }

    // An exact slug owned by a deleted dashboard is the same content as code
    // identity, so it comes back in the requested space with the new content.
    // It isn't new content, so it keeps its owner; ownerEmail is applied after.
    private static async reviveDeletedDashboard(
        trx: Knex.Transaction,
        deletedDashboard: DeletedDashboardSlugOwner,
        spaceId: number,
        dashboard: CreateDashboard & { slug: string },
        user: Pick<SessionUser, 'userUuid'>,
        agentIdentity: AgentIdentityClaim | null,
        onVersionCreated?: OnContentVersionCreated,
    ): Promise<string> {
        const [revived] = await trx(DashboardsTableName)
            .update({
                name: dashboard.name,
                description: dashboard.description,
                space_id: spaceId,
                deleted_at: null,
                deleted_by_user_uuid: null,
            })
            .where('dashboard_uuid', deletedDashboard.dashboard_uuid)
            .returning(['dashboard_id', 'dashboard_uuid']);

        // Dashboard charts cascade-deleted with it come back too
        if (deletedDashboard.deleted_by_user_uuid) {
            await trx(SavedChartsTableName)
                .update({
                    deleted_at: null,
                    deleted_by_user_uuid: null,
                })
                .where('dashboard_uuid', deletedDashboard.dashboard_uuid)
                .whereNull('space_id')
                .where(
                    'deleted_by_user_uuid',
                    deletedDashboard.deleted_by_user_uuid,
                );
            await restoreDashboardComposerCharts(
                trx,
                deletedDashboard.dashboard_uuid,
                deletedDashboard.deleted_by_user_uuid,
            );
        }

        const versionUuid = await DashboardModel.createVersion(
            trx,
            revived.dashboard_id,
            {
                ...dashboard,
                tabs: dashboard.tabs || [],
                updatedByUser: user,
            },
            agentIdentity,
        );

        await onVersionCreated?.(trx, versionUuid, revived.dashboard_uuid);
        return revived.dashboard_uuid;
    }

    async create(
        spaceUuid: string,
        dashboard: CreateDashboard & { slug: string; forceSlug?: boolean },
        user: Pick<SessionUser, 'userUuid'>,
        projectUuid: string,
        agentIdentity: AgentIdentityClaim | null = null,
        onVersionCreated?: OnContentVersionCreated,
    ): Promise<DashboardDAO> {
        const dashboardId = await this.database.transaction(async (trx) => {
            await acquireProjectSlugLock(trx, projectUuid, dashboard.slug);

            let deletedOwner: DeletedDashboardSlugOwner | undefined;
            if (dashboard.forceSlug) {
                const existing = await getDashboardSlugOwner(
                    trx,
                    projectUuid,
                    dashboard.slug,
                );
                if (existing && !existing.deleted_at) {
                    return existing.dashboard_uuid;
                }
                deletedOwner = existing;
            }

            const [space] = await trx(SpaceTableName)
                .innerJoin(
                    ProjectTableName,
                    `${ProjectTableName}.project_id`,
                    `${SpaceTableName}.project_id`,
                )
                .where(`${SpaceTableName}.space_uuid`, spaceUuid)
                .where(`${ProjectTableName}.project_uuid`, projectUuid)
                .select(`${SpaceTableName}.space_id`)
                .limit(1);
            if (!space) {
                throw new NotFoundError('Space not found');
            }

            if (deletedOwner) {
                return DashboardModel.reviveDeletedDashboard(
                    trx,
                    deletedOwner,
                    space.space_id,
                    dashboard,
                    user,
                    agentIdentity,
                    onVersionCreated,
                );
            }

            const [newDashboard] = await trx(DashboardsTableName)
                .insert({
                    project_uuid: projectUuid,
                    name: dashboard.name,
                    description: dashboard.description,
                    space_id: space.space_id,
                    owner_user_uuid: dashboard.ownerUserUuid ?? null,
                    slug: dashboard.forceSlug
                        ? dashboard.slug
                        : await DashboardModel.generateUniqueSlug(
                              trx,
                              projectUuid,
                              dashboard.slug,
                          ),
                })
                .returning(['dashboard_id', 'dashboard_uuid']);

            const versionUuid = await DashboardModel.createVersion(
                trx,
                newDashboard.dashboard_id,
                {
                    ...dashboard,
                    tabs: dashboard.tabs || [],
                    updatedByUser: user,
                },
                agentIdentity,
            );

            await onVersionCreated?.(
                trx,
                versionUuid,
                newDashboard.dashboard_uuid,
            );
            return newDashboard.dashboard_uuid;
        });

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'dashboard', uuid: dashboardId }],
            source: 'DashboardModel.create',
        });

        return this.getByIdOrSlug(dashboardId);
    }

    /**
     * Counts non-deleted dashboards owned by a user, broken down by project.
     * Used for the offboarding flow when deleting an organization member.
     */
    async getDashboardsSummaryByOwner(
        organizationUuid: string,
        userUuid: string,
    ): Promise<UserDashboardsSummary> {
        const rows = await this.ownedDashboardsInOrganization(
            organizationUuid,
            userUuid,
        )
            .groupBy(
                `${ProjectTableName}.project_uuid`,
                `${ProjectTableName}.name`,
            )
            .orderBy(`${ProjectTableName}.name`, 'asc')
            .select<
                {
                    project_uuid: string;
                    project_name: string;
                    count: string | number;
                }[]
            >(
                `${ProjectTableName}.project_uuid`,
                `${ProjectTableName}.name as project_name`,
                this.database.raw(
                    `count(${DashboardsTableName}.dashboard_uuid) as count`,
                ),
            );

        const byProject = rows.map((row) => ({
            projectUuid: row.project_uuid,
            projectName: row.project_name,
            count: Number(row.count),
        }));

        return {
            totalCount: byProject.reduce(
                (total, project) => total + project.count,
                0,
            ),
            byProject,
        };
    }

    /**
     * Transfers ownership of all non-deleted dashboards owned by one user to
     * another, scoped to the given projects. Returns the number updated.
     */
    async updateOwnerByUser(
        organizationUuid: string,
        fromUserUuid: string,
        toUserUuid: string,
        projectUuids: string[],
    ): Promise<number> {
        if (projectUuids.length === 0) return 0;

        const dashboardUuids = this.ownedDashboardsInOrganization(
            organizationUuid,
            fromUserUuid,
        )
            .select(`${DashboardsTableName}.dashboard_uuid`)
            .whereIn(`${ProjectTableName}.project_uuid`, projectUuids);

        const updated = await this.database(DashboardsTableName)
            .update({ owner_user_uuid: toUserUuid })
            .where('owner_user_uuid', fromUserUuid)
            .whereNull('deleted_at')
            .whereIn('dashboard_uuid', dashboardUuids);
        await Promise.all(
            projectUuids.map((projectUuid) =>
                this.boltSearchService.indexAsync({
                    projectUuid,
                    kinds: ['dashboard'],
                    source: 'DashboardModel.updateOwnerByUser',
                }),
            ),
        );
        return updated;
    }

    async update(
        dashboardUuidOrSlug: string,
        dashboard: Partial<DashboardUnversionedFields>,
        trx?: Knex.Transaction,
    ): Promise<DashboardDAO> {
        const existingDashboard = await this.getByIdOrSlug(
            dashboardUuidOrSlug,
            undefined,
            trx,
        );
        let withSpaceId: { space_id: number } | Record<string, never> = {};
        if (dashboard.spaceUuid) {
            const space = await (trx ?? this.database)(SpaceTableName)
                .innerJoin(
                    ProjectTableName,
                    `${ProjectTableName}.project_id`,
                    `${SpaceTableName}.project_id`,
                )
                .select(`${SpaceTableName}.space_id`)
                .where(`${SpaceTableName}.space_uuid`, dashboard.spaceUuid)
                .where(
                    `${ProjectTableName}.project_uuid`,
                    existingDashboard.projectUuid,
                )
                .first();
            if (!space) {
                throw new NotFoundError('Space not found');
            }
            withSpaceId = { space_id: space.space_id };
        }
        const withColorPalette =
            dashboard.colorPaletteUuid !== undefined
                ? { color_palette_uuid: dashboard.colorPaletteUuid }
                : {};
        const withOwner =
            dashboard.ownerUserUuid !== undefined
                ? { owner_user_uuid: dashboard.ownerUserUuid }
                : {};
        const query = (trx ?? this.database)(DashboardsTableName)
            .update({
                project_uuid: existingDashboard.projectUuid,
                // Owner-only updates omit name; leave it unchanged in that case
                ...(dashboard.name !== undefined
                    ? { name: dashboard.name }
                    : {}),
                ...(dashboard.description !== undefined
                    ? { description: dashboard.description }
                    : {}),
                ...withSpaceId,
                ...withColorPalette,
                ...withOwner,
            })
            .where('dashboard_uuid', existingDashboard.uuid)
            .whereNull('deleted_at');

        await query;

        await this.boltSearchService.index({
            projectUuid: existingDashboard.projectUuid,
            items: [{ kind: 'dashboard', uuid: existingDashboard.uuid }],
            source: 'DashboardModel.update',
            trx,
        });

        return this.getByIdOrSlug(
            existingDashboard.uuid,
            {
                projectUuid: existingDashboard.projectUuid,
            },
            trx,
        );
    }

    async updateMultiple(
        projectUuid: string,
        dashboards: UpdateMultipleDashboards[],
    ): Promise<DashboardDAO[]> {
        await this.database.transaction(async (trx) => {
            await Promise.all(
                dashboards.map(async (dashboard) => {
                    let withSpaceId:
                        | { space_id: number }
                        | Record<string, never> = {};
                    if (dashboard.spaceUuid) {
                        const space = await trx(SpaceTableName)
                            .innerJoin(
                                ProjectTableName,
                                `${ProjectTableName}.project_id`,
                                `${SpaceTableName}.project_id`,
                            )
                            .select(`${SpaceTableName}.space_id`)
                            .where(
                                `${SpaceTableName}.space_uuid`,
                                dashboard.spaceUuid,
                            )
                            .where(
                                `${ProjectTableName}.project_uuid`,
                                projectUuid,
                            )
                            .first();
                        if (!space) {
                            throw new NotFoundError('Space not found');
                        }
                        withSpaceId = { space_id: space.space_id };
                    }
                    const updateCount = await trx(DashboardsTableName)
                        .update({
                            project_uuid: projectUuid,
                            name: dashboard.name,
                            description: dashboard.description,
                            ...withSpaceId,
                        })
                        .where('dashboard_uuid', dashboard.uuid)
                        .whereIn(
                            'space_id',
                            trx(SpaceTableName)
                                .select(`${SpaceTableName}.space_id`)
                                .innerJoin(
                                    ProjectTableName,
                                    `${ProjectTableName}.project_id`,
                                    `${SpaceTableName}.project_id`,
                                )
                                .where(
                                    `${ProjectTableName}.project_uuid`,
                                    projectUuid,
                                ),
                        )
                        .whereNull('deleted_at');
                    if (updateCount !== 1) {
                        throw new NotFoundError('Dashboard not found');
                    }
                }),
            );
        });

        await this.boltSearchService.index({
            projectUuid,
            items: dashboards.map((dashboard) => ({
                kind: 'dashboard' as const,
                uuid: dashboard.uuid,
            })),
            source: 'DashboardModel.updateMultiple',
        });

        return Promise.all(
            dashboards.map(async (dashboard) =>
                this.getByIdOrSlug(dashboard.uuid, { projectUuid }),
            ),
        );
    }

    private ownedDashboardsInOrganization(
        organizationUuid: string,
        userUuid: string,
    ) {
        return this.database(DashboardsTableName)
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
            .innerJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .where(
                `${OrganizationTableName}.organization_uuid`,
                organizationUuid,
            )
            .where(`${DashboardsTableName}.owner_user_uuid`, userUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`);
    }

    /** Holds the dashboard against new versions and deletion until the transaction ends. */
    async lockForVersioning(
        dashboardUuid: string,
        trx: Knex.Transaction,
    ): Promise<void> {
        await trx(DashboardsTableName)
            .select('dashboard_id')
            .where('dashboard_uuid', dashboardUuid)
            .forUpdate();
    }

    async permanentDelete(dashboardUuid: string): Promise<DashboardDAO> {
        const dashboard = await this.getByIdOrSlug(dashboardUuid, {
            deleted: 'any',
        });
        const ownedChartUuids =
            await this.getDashboardScopedChartUuids(dashboardUuid);
        await this.database(DashboardsTableName)
            .where('dashboard_uuid', dashboardUuid)
            .delete();
        await this.dismissContentDrafts(dashboardUuid, ownedChartUuids);
        // The delete cascades to the charts saved in the dashboard
        await this.boltSearchService.index({
            projectUuid: dashboard.projectUuid,
            items: [
                { kind: 'dashboard', uuid: dashboardUuid },
                ...ownedChartUuids.map((uuid) => ({
                    kind: 'chart' as const,
                    uuid,
                })),
            ],
            source: 'DashboardModel.permanentDelete',
        });

        return dashboard;
    }

    private async getDashboardScopedChartUuids(
        dashboardUuid: string,
    ): Promise<string[]> {
        const rows = await this.database(SavedChartsTableName)
            .select('saved_query_uuid')
            .where('dashboard_uuid', dashboardUuid)
            .whereNull('space_id');
        return rows.map((row) => row.saved_query_uuid);
    }

    private async dismissContentDrafts(
        dashboardUuid: string,
        ownedChartUuids: string[],
    ): Promise<void> {
        await dismissOpenContentDrafts(this.database, 'dashboard', [
            dashboardUuid,
        ]);
        await dismissOpenContentDrafts(this.database, 'chart', ownedChartUuids);
        await cancelPendingContentReviewRequests(
            this.database,
            ContentReviewContentType.DASHBOARD,
            [dashboardUuid],
        );
        await cancelPendingContentReviewRequests(
            this.database,
            ContentReviewContentType.CHART,
            ownedChartUuids,
        );
    }

    async softDelete(
        dashboardUuid: string,
        userUuid: string,
    ): Promise<DashboardDAO> {
        const dashboard = await this.getByIdOrSlug(dashboardUuid);
        const now = new Date();
        await this.database(DashboardsTableName)
            .update({
                deleted_at: now,
                deleted_by_user_uuid: userUuid,
            })
            .where('dashboard_uuid', dashboardUuid);

        // Cascade: soft-delete dashboard-scoped charts (space_id IS NULL)
        await this.database(SavedChartsTableName)
            .update({
                deleted_at: now,
                deleted_by_user_uuid: userUuid,
            })
            .where('dashboard_uuid', dashboardUuid)
            .whereNull('space_id')
            .whereNull('deleted_at');
        await softDeleteDashboardComposerCharts(this.database, dashboardUuid, {
            at: now,
            userUuid,
        });
        await this.dismissContentDrafts(
            dashboardUuid,
            await this.getDashboardScopedChartUuids(dashboardUuid),
        );

        return dashboard;
    }

    async restore(dashboardUuid: string): Promise<void> {
        // Get the dashboard to find who deleted it (for cascade restore)
        const [dashboardRow] = await this.database(DashboardsTableName)
            .select('deleted_by_user_uuid')
            .where('dashboard_uuid', dashboardUuid)
            .whereNotNull('deleted_at');

        if (!dashboardRow) {
            throw new NotFoundError('Deleted dashboard not found');
        }

        // Restore the dashboard
        await this.database(DashboardsTableName)
            .update({
                deleted_at: null,
                deleted_by_user_uuid: null,
            })
            .where('dashboard_uuid', dashboardUuid);

        // Cascade: restore dashboard-scoped charts that were cascade-deleted by the same user
        if (dashboardRow.deleted_by_user_uuid) {
            await this.database(SavedChartsTableName)
                .update({
                    deleted_at: null,
                    deleted_by_user_uuid: null,
                })
                .where('dashboard_uuid', dashboardUuid)
                .whereNull('space_id')
                .where(
                    'deleted_by_user_uuid',
                    dashboardRow.deleted_by_user_uuid,
                );
            await restoreDashboardComposerCharts(
                this.database,
                dashboardUuid,
                dashboardRow.deleted_by_user_uuid,
            );
        }
    }

    async addVersion(
        dashboardUuid: string,
        version: DashboardVersionedFields,
        user: Pick<SessionUser, 'userUuid'>,
        projectUuid: string,
        tx?: Knex.Transaction,
        agentIdentity: AgentIdentityClaim | null = null,
        onVersionCreated?: OnContentVersionCreated,
    ): Promise<DashboardDAO> {
        const db = tx || this.database;
        const [dashboard] = await db(DashboardsTableName)
            .select(['dashboard_id'])
            .where('dashboard_uuid', dashboardUuid)
            .whereNull('deleted_at')
            .limit(1);
        if (!dashboard) {
            throw new NotFoundError('Dashboard not found');
        }

        const doWork = async (trx: Knex.Transaction) => {
            const versionUuid = await DashboardModel.createVersion(
                trx,
                dashboard.dashboard_id,
                {
                    ...version,
                    tabs: version.tabs || [],
                    updatedByUser: user,
                },
                agentIdentity,
            );
            await onVersionCreated?.(trx, versionUuid, dashboardUuid);
        };

        if (tx) {
            await doWork(tx);
        } else {
            await this.database.transaction(async (trx) => doWork(trx));
        }

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'dashboard', uuid: dashboardUuid }],
            source: 'DashboardModel.addVersion',
            trx: tx,
        });

        // In the caller's transaction, which may hold the dashboard locked
        return this.getByIdOrSlug(dashboardUuid, undefined, tx);
    }

    /**
     * Charts created inside this dashboard whose latest version snapshots the
     * given custom metric — the only charts a registry edit may rewrite.
     * Single query so the write-through doesn't fan out over every chart.
     */
    async getDashboardOwnedChartsUsingMetric(
        dashboardUuid: string,
        metricTable: string,
        metricName: string,
    ): Promise<{ uuid: string; name: string }[]> {
        const { rows } = await this.database.raw<{
            rows: { saved_query_uuid: string; name: string }[];
        }>(
            `
            WITH latest_versions AS (
                SELECT DISTINCT ON (v.saved_query_id)
                    v.saved_query_id,
                    v.saved_queries_version_id
                FROM :versionsTable: v
                JOIN :chartsTable: sq ON sq.saved_query_id = v.saved_query_id
                WHERE sq.dashboard_uuid = :dashboardUuid
                    AND sq.deleted_at IS NULL
                ORDER BY v.saved_query_id, v.created_at DESC
            )
            SELECT sq.saved_query_uuid, sq.name
            FROM latest_versions lv
            JOIN :chartsTable: sq ON sq.saved_query_id = lv.saved_query_id
            JOIN :metricsTable: m
                ON m.saved_queries_version_id = lv.saved_queries_version_id
            WHERE m.name = :metricName AND m.table = :metricTable
            `,
            {
                versionsTable: SavedChartVersionsTableName,
                chartsTable: SavedChartsTableName,
                metricsTable: SavedChartAdditionalMetricTableName,
                dashboardUuid,
                metricName,
                metricTable,
            },
        );
        return rows.map((row) => ({
            uuid: row.saved_query_uuid,
            name: row.name,
        }));
    }

    /**
     * Rewrites the latest version's config in place. Used by the registry
     * edit write-through, which must not duplicate tiles/filters the way a
     * full addVersion would.
     */
    async updateLatestVersionConfig(
        dashboardUuid: string,
        config: DashboardConfig,
        tx?: Knex.Transaction,
    ): Promise<void> {
        const db = tx ?? this.database;
        const latest = await db(DashboardVersionsTableName)
            .leftJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .select(
                `${DashboardVersionsTableName}.dashboard_version_id`,
                `${DashboardsTableName}.project_uuid`,
            )
            .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .orderBy(`${DashboardVersionsTableName}.created_at`, 'desc')
            .first();
        if (!latest) {
            throw new NotFoundError('Dashboard version not found');
        }
        await db(DashboardVersionsTableName)
            .update({ config })
            .where('dashboard_version_id', latest.dashboard_version_id);

        await this.boltSearchService.index({
            projectUuid: latest.project_uuid,
            items: [{ kind: 'dashboard', uuid: dashboardUuid }],
            source: 'DashboardModel.updateLatestVersionConfig',
            trx: tx,
        });
    }

    /*
    backend will only delete orphans if, and only if, they do not belong to any tile.
    This means that version reverting will now work for charts created within the dashboard,
    even if they get removed from the tile in the next dashboard version save.
    */
    async getOrphanedCharts(
        dashboardUuid: string,
    ): Promise<Pick<SavedChart, 'uuid'>[]> {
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
            .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`);

        const orphanedCharts = await this.database(SavedChartsTableName)
            .select(`saved_query_uuid`)
            .where(`${SavedChartsTableName}.dashboard_uuid`, dashboardUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .whereNotIn(`saved_query_id`, getChartsInTilesQuery);

        return orphanedCharts.map((chart) => ({
            uuid: chart.saved_query_uuid,
        }));
    }

    /**
     * Check if a specific chart exists in the latest version of a specific dashboard within a project
     */
    async savedChartExistsInDashboard(
        projectUuid: string,
        dashboardUuid: string,
        chartUuid: string,
    ): Promise<boolean> {
        const cteName = 'latest_dashboard_version_cte';

        const result = await this.database
            .with(cteName, (qb) => {
                void qb
                    .select({
                        dashboard_uuid: `${DashboardsTableName}.dashboard_uuid`,
                        dashboard_version_id: this.database.raw(
                            `MAX(${DashboardVersionsTableName}.dashboard_version_id)`,
                        ),
                    })
                    .from(DashboardsTableName)
                    .innerJoin(
                        DashboardVersionsTableName,
                        `${DashboardsTableName}.dashboard_id`,
                        `${DashboardVersionsTableName}.dashboard_id`,
                    )
                    .innerJoin(
                        SpaceTableName,
                        `${DashboardsTableName}.space_id`,
                        `${SpaceTableName}.space_id`,
                    )
                    .innerJoin(
                        ProjectTableName,
                        `${SpaceTableName}.project_id`,
                        `${ProjectTableName}.project_id`,
                    )
                    .where(
                        `${DashboardsTableName}.dashboard_uuid`,
                        dashboardUuid,
                    )
                    .where(`${ProjectTableName}.project_uuid`, projectUuid)
                    .whereNull(`${DashboardsTableName}.deleted_at`)
                    .groupBy(`${DashboardsTableName}.dashboard_uuid`);
            })
            .select<
                {
                    dashboard_uuid: string;
                }[]
            >(`${cteName}.dashboard_uuid`)
            .from(cteName)
            .innerJoin(
                DashboardTileChartTableName,
                `${cteName}.dashboard_version_id`,
                `${DashboardTileChartTableName}.dashboard_version_id`,
            )
            .innerJoin(SavedChartsTableName, function savedChartsJoin() {
                this.on(
                    `${DashboardTileChartTableName}.saved_chart_id`,
                    '=',
                    `${SavedChartsTableName}.saved_query_id`,
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .where(`${SavedChartsTableName}.saved_query_uuid`, chartUuid)
            .first();

        return !!result;
    }

    async savedSqlChartExistsInDashboard(
        projectUuid: string,
        dashboardUuid: string,
        savedSqlUuid: string,
    ): Promise<boolean> {
        const cteName = 'latest_dashboard_version_cte';

        const result = await this.database
            .with(cteName, (qb) => {
                void qb
                    .select({
                        dashboard_uuid: `${DashboardsTableName}.dashboard_uuid`,
                        dashboard_version_id: this.database.raw(
                            `MAX(${DashboardVersionsTableName}.dashboard_version_id)`,
                        ),
                    })
                    .from(DashboardsTableName)
                    .innerJoin(
                        DashboardVersionsTableName,
                        `${DashboardsTableName}.dashboard_id`,
                        `${DashboardVersionsTableName}.dashboard_id`,
                    )
                    .innerJoin(
                        SpaceTableName,
                        `${DashboardsTableName}.space_id`,
                        `${SpaceTableName}.space_id`,
                    )
                    .innerJoin(
                        ProjectTableName,
                        `${SpaceTableName}.project_id`,
                        `${ProjectTableName}.project_id`,
                    )
                    .where(
                        `${DashboardsTableName}.dashboard_uuid`,
                        dashboardUuid,
                    )
                    .where(`${ProjectTableName}.project_uuid`, projectUuid)
                    .whereNull(`${DashboardsTableName}.deleted_at`)
                    .groupBy(`${DashboardsTableName}.dashboard_uuid`);
            })
            .select<
                {
                    dashboard_uuid: string;
                }[]
            >(`${cteName}.dashboard_uuid`)
            .from(cteName)
            .innerJoin(
                DashboardTileSqlChartTableName,
                `${cteName}.dashboard_version_id`,
                `${DashboardTileSqlChartTableName}.dashboard_version_id`,
            )
            .innerJoin(SavedSqlTableName, function savedSqlJoin() {
                this.on(
                    `${DashboardTileSqlChartTableName}.saved_sql_uuid`,
                    '=',
                    `${SavedSqlTableName}.saved_sql_uuid`,
                ).andOnNull(`${SavedSqlTableName}.deleted_at`);
            })
            .where(`${SavedSqlTableName}.saved_sql_uuid`, savedSqlUuid)
            .first();

        return !!result;
    }

    async findInfoForDbtExposures(projectUuid: string): Promise<
        Array<
            Pick<DashboardDAO, 'uuid' | 'name' | 'description'> &
                Pick<LightdashUser, 'firstName' | 'lastName'> & {
                    chartUuids: string[] | null;
                }
        >
    > {
        return this.database
            .table(DashboardsTableName)
            .leftJoin(
                DashboardVersionsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .leftJoin(
                DashboardTileChartTableName,
                `${DashboardTileChartTableName}.dashboard_version_id`,
                `${DashboardVersionsTableName}.dashboard_version_id`,
            )
            .leftJoin(SavedChartsTableName, function savedChartsJoin() {
                this.on(
                    `${DashboardTileChartTableName}.saved_chart_id`,
                    '=',
                    `${SavedChartsTableName}.saved_query_id`,
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .leftJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${DashboardVersionsTableName}.updated_by_user_uuid`,
            )
            .innerJoin(
                ProjectTableName,
                `${SpaceTableName}.project_id`,
                `${ProjectTableName}.project_id`,
            )
            .select({
                uuid: `${DashboardsTableName}.dashboard_uuid`,
                name: `${DashboardsTableName}.name`,
                description: `${DashboardsTableName}.description`,
                firstName: `${UserTableName}.first_name`,
                lastName: `${UserTableName}.last_name`,
                chartUuids: this.database.raw(
                    `ARRAY_AGG(DISTINCT ${SavedChartsTableName}.saved_query_uuid) FILTER (WHERE ${SavedChartsTableName}.saved_query_uuid IS NOT NULL)`,
                ),
            })
            .orderBy([
                {
                    column: `${DashboardVersionsTableName}.dashboard_id`,
                },
                {
                    column: `${DashboardVersionsTableName}.created_at`,
                    order: 'desc',
                },
            ])
            .groupBy(
                `${DashboardsTableName}.dashboard_uuid`,
                `${DashboardsTableName}.name`,
                `${DashboardsTableName}.description`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${DashboardVersionsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.created_at`,
            )
            .distinctOn(`${DashboardVersionsTableName}.dashboard_id`)
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`);
    }

    async getVersionSummaryByUuid(
        dashboardUuid: string,
        versionUuid: string,
    ): Promise<DashboardVersionSummary> {
        type VersionSummaryRow = {
            agent_identity: StoredAgentIdentityClaim | null;
            dashboard_uuid: string;
            dashboard_version_uuid: string;
            created_at: Date;
            user_uuid: string | null;
            first_name: string | null;
            last_name: string | null;
        };

        const row = await this.database(DashboardVersionsTableName)
            .innerJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${DashboardVersionsTableName}.updated_by_user_uuid`,
            )
            .select<VersionSummaryRow[]>(
                `${DashboardsTableName}.dashboard_uuid`,
                `${DashboardVersionsTableName}.dashboard_version_uuid`,
                `${DashboardVersionsTableName}.created_at`,
                `${DashboardVersionsTableName}.agent_identity`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
            )
            .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .where(
                `${DashboardVersionsTableName}.dashboard_version_uuid`,
                versionUuid,
            )
            .first();

        if (!row) {
            throw new NotFoundError('Dashboard version not found');
        }

        return {
            agentIdentity: normalizeAgentIdentityClaim(row.agent_identity),
            dashboardUuid: row.dashboard_uuid,
            versionUuid: row.dashboard_version_uuid,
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

    async getLatestVersionSummaries(
        dashboardUuid: string,
    ): Promise<DashboardVersionSummary[]> {
        type VersionSummaryRow = {
            agent_identity: StoredAgentIdentityClaim | null;
            dashboard_uuid: string;
            dashboard_version_uuid: string;
            created_at: Date;
            user_uuid: string | null;
            first_name: string | null;
            last_name: string | null;
        };

        const versions = await this.database(DashboardVersionsTableName)
            .innerJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${DashboardVersionsTableName}.updated_by_user_uuid`,
            )
            .select<VersionSummaryRow[]>(
                `${DashboardsTableName}.dashboard_uuid`,
                `${DashboardVersionsTableName}.dashboard_version_uuid`,
                `${DashboardVersionsTableName}.created_at`,
                `${DashboardVersionsTableName}.agent_identity`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
            )
            .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .orderBy(`${DashboardVersionsTableName}.created_at`, 'desc');

        const mapRow = (row: VersionSummaryRow): DashboardVersionSummary => ({
            agentIdentity: normalizeAgentIdentityClaim(row.agent_identity),
            dashboardUuid: row.dashboard_uuid,
            versionUuid: row.dashboard_version_uuid,
            createdAt: row.created_at,
            createdBy: row.user_uuid
                ? {
                      userUuid: row.user_uuid,
                      firstName: row.first_name ?? '',
                      lastName: row.last_name ?? '',
                  }
                : null,
        });

        return versions.map(mapRow);
    }

    async getVersionByUuid(
        dashboardUuid: string,
        versionUuid: string,
    ): Promise<DashboardDAO> {
        const query = this.database(DashboardsTableName)
            .leftJoin(
                DashboardVersionsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .leftJoin(
                UserTableName,
                `${DashboardVersionsTableName}.updated_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .leftJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .leftJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .leftJoin(
                PinnedDashboardTableName,
                `${PinnedDashboardTableName}.dashboard_uuid`,
                `${DashboardsTableName}.dashboard_uuid`,
            )
            .leftJoin(
                PinnedListTableName,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedDashboardTableName}.pinned_list_uuid`,
            )
            .leftJoin(
                `${UserTableName} as owner_user`,
                `${DashboardsTableName}.owner_user_uuid`,
                'owner_user.user_uuid',
            )
            .leftJoin(
                `${EmailTableName} as owner_email`,
                function ownerEmailJoin() {
                    this.on(
                        'owner_email.user_id',
                        '=',
                        'owner_user.user_id',
                    ).andOnVal('owner_email.is_primary', true);
                },
            )
            .select<
                (GetDashboardQuery & {
                    space_uuid: string;
                    space_name: string;
                    color_palette_uuid: string | null;
                })[]
            >([
                `${ProjectTableName}.project_uuid`,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardsTableName}.dashboard_uuid`,
                `${DashboardsTableName}.name`,
                `${DashboardsTableName}.description`,
                `${DashboardsTableName}.slug`,
                `${DashboardVersionsTableName}.dashboard_version_id`,
                `${DashboardVersionsTableName}.dashboard_version_uuid`,
                `${DashboardVersionsTableName}.created_at`,
                `${DashboardVersionsTableName}.config`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${OrganizationTableName}.organization_uuid`,
                `${SpaceTableName}.space_uuid`,
                `${SpaceTableName}.name as space_name`,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedDashboardTableName}.order`,
                `${DashboardsTableName}.views_count`,
                `${DashboardsTableName}.first_viewed_at`,
                `${DashboardsTableName}.color_palette_uuid`,
                `${DashboardsTableName}.owner_user_uuid`,
                'owner_user.first_name as owner_first_name',
                'owner_user.last_name as owner_last_name',
                'owner_email.email as owner_email',
            ])
            .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .andWhere(
                `${DashboardVersionsTableName}.dashboard_version_uuid`,
                versionUuid,
            )
            .limit(1);

        const [dashboard] = await query;

        if (!dashboard) {
            throw new NotFoundError('Dashboard version not found');
        }

        const [view] = await this.database(DashboardViewsTableName)
            .select('*')
            .orderBy(`${DashboardViewsTableName}.created_at`, 'desc')
            .where(`dashboard_version_id`, dashboard.dashboard_version_id);

        const tiles = await this.database(DashboardTilesTableName)
            .select<
                {
                    x_offset: number;
                    y_offset: number;
                    type: DashboardTileTypes;
                    width: number;
                    height: number;
                    dashboard_tile_uuid: string;
                    saved_query_uuid: string | null;
                    saved_sql_uuid: string | null;
                    url: string | null;
                    content: string | null;
                    text: string | null;
                    hide_title: boolean | null;
                    hide_frame: boolean | null;
                    show_divider: boolean | null;
                    heading_config: DbHeadingTileConfig | null;
                    title: string | null;
                    views_count: string;
                    first_viewed_at: Date | null;
                    belongs_to_dashboard: boolean;
                    name: string | null;
                    last_version_chart_kind: string | null;
                    tab_uuid: string;
                    chart_slug: string;
                    app_uuid: string | null;
                    app_slug: string | null;
                    data_app_deleted_at: Date | null;
                    composer_chart_uuid: string | null;
                }[]
            >(
                `${DashboardTilesTableName}.x_offset`,
                `${DashboardTilesTableName}.y_offset`,
                `${DashboardTilesTableName}.type`,
                `${DashboardTilesTableName}.width`,
                `${DashboardTilesTableName}.height`,
                `${DashboardTilesTableName}.dashboard_tile_uuid`,
                `${DashboardTilesTableName}.tab_uuid`,
                `${SavedChartsTableName}.saved_query_uuid`,
                this.database.raw(
                    ` COALESCE(
                        ${SavedChartsTableName}.name,
                        ${SavedSqlTableName}.name,
                        ${ComposerChartsTableName}.name
                    ) AS name`,
                ),
                this.database.raw(
                    ` COALESCE(
                        ${SavedChartsTableName}.slug,
                        ${SavedSqlTableName}.slug,
                        ${ComposerChartsTableName}.slug
                    ) AS chart_slug`,
                ),
                `${SavedChartsTableName}.last_version_chart_kind`,
                `${DashboardTileSqlChartTableName}.saved_sql_uuid`,
                this.database.raw(
                    `${SavedChartsTableName}.dashboard_uuid IS NOT NULL AS belongs_to_dashboard`,
                ),
                this.database.raw(
                    `COALESCE(
                        ${DashboardTileChartTableName}.title,
                        ${DashboardTileLoomsTableName}.title,
                        ${DashboardTileMarkdownsTableName}.title,
                        ${DashboardTileSqlChartTableName}.title,
                        ${DashboardTileDataAppsTableName}.title,
                        ${DashboardTileComposerChartsTableName}.title
                    ) AS title`,
                ),
                this.database.raw(
                    `COALESCE(
                        ${DashboardTileLoomsTableName}.hide_title,
                        ${DashboardTileChartTableName}.hide_title,
                        ${DashboardTileSqlChartTableName}.hide_title,
                        ${DashboardTileDataAppsTableName}.hide_title,
                        ${DashboardTileComposerChartsTableName}.hide_title
                    ) AS hide_title`,
                ),
                `${DashboardTileLoomsTableName}.url`,
                `${DashboardTileMarkdownsTableName}.content`,
                `${DashboardTileMarkdownsTableName}.hide_frame`,
                `${DashboardTileHeadingsTableName}.text`,
                `${DashboardTileHeadingsTableName}.show_divider`,
                `${DashboardTileHeadingsTableName}.config AS heading_config`,
                `${DashboardTileDataAppsTableName}.app_uuid`,
                `${DashboardTileComposerChartsTableName}.composer_chart_uuid`,
                this.database.raw(`${AppsTableName}.slug AS app_slug`),
                this.database.raw(
                    `${AppsTableName}.deleted_at AS data_app_deleted_at`,
                ),
            )
            .leftJoin(DashboardTileChartTableName, function chartsJoin() {
                this.on(
                    `${DashboardTileChartTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileChartTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(DashboardTileSqlChartTableName, function sqlChartsJoin() {
                this.on(
                    `${DashboardTileSqlChartTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileSqlChartTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(DashboardTileLoomsTableName, function loomsJoin() {
                this.on(
                    `${DashboardTileLoomsTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileLoomsTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(DashboardTileMarkdownsTableName, function markdownJoin() {
                this.on(
                    `${DashboardTileMarkdownsTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileMarkdownsTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(DashboardTileHeadingsTableName, function headingsJoin() {
                this.on(
                    `${DashboardTileHeadingsTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileHeadingsTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(
                SavedSqlTableName,
                `${DashboardTileSqlChartTableName}.saved_sql_uuid`,
                `${SavedSqlTableName}.saved_sql_uuid`,
            )
            .leftJoin(
                SavedChartsTableName,
                `${DashboardTileChartTableName}.saved_chart_id`,
                `${SavedChartsTableName}.saved_query_id`,
            )
            .leftJoin(DashboardTileDataAppsTableName, function dataAppsJoin() {
                this.on(
                    `${DashboardTileDataAppsTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                );
                this.andOn(
                    `${DashboardTileDataAppsTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .leftJoin(
                AppsTableName,
                `${DashboardTileDataAppsTableName}.app_uuid`,
                `${AppsTableName}.app_id`,
            )
            .leftJoin(DashboardTileComposerChartsTableName, onComposerChartTile)
            .leftJoin(ComposerChartsTableName, onNonDeletedComposerChart)
            .where(
                `${DashboardTilesTableName}.dashboard_version_id`,
                dashboard.dashboard_version_id,
            )
            .orderBy([
                { column: `${DashboardTilesTableName}.y_offset` },
                { column: `${DashboardTilesTableName}.x_offset` },
                { column: `${DashboardTilesTableName}.tab_uuid` },
                {
                    column: `${DashboardTilesTableName}.dashboard_tile_uuid`,
                },
            ]);

        const tabs = await this.database(DashboardTabsTableName)
            .select<DashboardTab[]>(
                `${DashboardTabsTableName}.name`,
                `${DashboardTabsTableName}.uuid`,
                `${DashboardTabsTableName}.order`,
                `${DashboardTabsTableName}.hidden`,
            )
            .where(
                `${DashboardTabsTableName}.dashboard_version_id`,
                dashboard.dashboard_version_id,
            )
            .andWhere(
                `${DashboardTabsTableName}.dashboard_id`,
                dashboard.dashboard_id,
            );

        // A version may have no dashboard_views row (e.g. legacy or partially
        // written data). Guard the backfill — the return below already defaults
        // `filters` when `view` is absent.
        if (view?.filters) {
            view.filters.tableCalculations =
                view.filters.tableCalculations || [];
        }

        const verification =
            (await this.contentVerificationModel?.getByContent(
                ContentType.DASHBOARD,
                dashboard.dashboard_uuid,
            )) ?? null;

        return {
            organizationUuid: dashboard.organization_uuid,
            projectUuid: dashboard.project_uuid,
            dashboardVersionId: dashboard.dashboard_version_id,
            versionUuid: dashboard.dashboard_version_uuid,
            uuid: dashboard.dashboard_uuid,
            name: dashboard.name,
            verification,
            description: dashboard.description,
            updatedAt: dashboard.created_at,
            pinnedListUuid: dashboard.pinned_list_uuid,
            pinnedListOrder: dashboard.order,
            tiles: tiles.map(
                ({
                    type,
                    height,
                    width,
                    x_offset,
                    y_offset,
                    dashboard_tile_uuid,
                    saved_query_uuid,
                    saved_sql_uuid,
                    title,
                    hide_title,
                    url,
                    content,
                    hide_frame,
                    show_divider,
                    heading_config,
                    text,
                    belongs_to_dashboard,
                    name,
                    last_version_chart_kind,
                    tab_uuid,
                    chart_slug,
                    app_uuid,
                    app_slug,
                    data_app_deleted_at,
                    composer_chart_uuid,
                }) => {
                    const base: Omit<
                        DashboardDAO['tiles'][number],
                        'type' | 'properties'
                    > = {
                        uuid: dashboard_tile_uuid,
                        x: x_offset,
                        y: y_offset,
                        h: height,
                        w: width,
                        tabUuid: tab_uuid,
                    };

                    const commonProperties = {
                        title: title ?? '',
                        hideTitle: hide_title ?? false,
                    };
                    switch (type) {
                        case DashboardTileTypes.SAVED_CHART:
                            return <DashboardChartTile>{
                                ...base,
                                type: DashboardTileTypes.SAVED_CHART,
                                properties: {
                                    ...commonProperties,
                                    savedChartUuid: saved_query_uuid,
                                    belongsToDashboard: belongs_to_dashboard,
                                    chartName: name,
                                    chartSlug: chart_slug,
                                    lastVersionChartKind:
                                        last_version_chart_kind,
                                },
                            };
                        case DashboardTileTypes.MARKDOWN:
                            return <DashboardMarkdownTile>{
                                ...base,
                                type: DashboardTileTypes.MARKDOWN,
                                properties: {
                                    ...commonProperties,
                                    content: sanitizeMarkdownTileContent(
                                        content || '',
                                    ),
                                    hideFrame: hide_frame ?? false,
                                },
                            };
                        case DashboardTileTypes.LOOM:
                            return <DashboardLoomTile>{
                                ...base,
                                type: DashboardTileTypes.LOOM,
                                properties: {
                                    ...commonProperties,
                                    url: url || '',
                                },
                            };
                        case DashboardTileTypes.SQL_CHART:
                            return <DashboardSqlChartTile>{
                                ...base,
                                type: DashboardTileTypes.SQL_CHART,
                                properties: {
                                    ...commonProperties,
                                    chartName: name,
                                    savedSqlUuid: saved_sql_uuid,
                                    chartSlug: chart_slug,
                                },
                            };
                        case DashboardTileTypes.HEADING:
                            return <DashboardHeadingTile>{
                                ...base,
                                type: DashboardTileTypes.HEADING,
                                properties: {
                                    text: text || '',
                                    showDivider: show_divider ?? false,
                                    ...fromDbHeadingTileConfig(heading_config),
                                },
                            };
                        case DashboardTileTypes.DATA_APP:
                            return <DashboardDataAppTile>{
                                ...base,
                                type: DashboardTileTypes.DATA_APP,
                                properties: {
                                    ...commonProperties,
                                    appUuid: app_uuid ?? '',
                                    appSlug: app_slug ?? null,
                                    appDeletedAt:
                                        data_app_deleted_at?.toISOString() ??
                                        null,
                                },
                            };
                        case DashboardTileTypes.COMPOSER_CHART:
                            return toComposerChartTile(base, {
                                title,
                                hide_title,
                                composer_chart_uuid,
                                name,
                                chart_slug,
                            });
                        default: {
                            return assertUnreachable(
                                type,
                                new UnexpectedServerError(
                                    `Dashboard tile type "${type}" not recognised`,
                                ),
                            );
                        }
                    }
                },
            ),
            tabs,
            filters: view?.filters || {
                dimensions: [],
                metrics: [],
                tableCalculations: [],
            },
            parameters: view?.parameters || undefined,
            spaceUuid: dashboard.space_uuid,
            spaceName: dashboard.space_name,
            views: dashboard.views_count,
            firstViewedAt: dashboard.first_viewed_at,
            updatedByUser: {
                userUuid: dashboard.user_uuid,
                firstName: dashboard.first_name,
                lastName: dashboard.last_name,
            },
            slug: dashboard.slug,
            config: dashboard?.config,
            colorPaletteUuid: dashboard.color_palette_uuid ?? null,
            owner: dashboard.owner_user_uuid
                ? {
                      userUuid: dashboard.owner_user_uuid,
                      firstName: dashboard.owner_first_name ?? '',
                      lastName: dashboard.owner_last_name ?? '',
                      email: dashboard.owner_email,
                  }
                : null,
        };
    }

    async moveToSpace(
        {
            projectUuid,
            itemUuid: dashboardUuid,
            targetSpaceUuid,
        }: {
            projectUuid: string;
            itemUuid: string;
            targetSpaceUuid: string;
        },
        { tx = this.database }: { tx?: Knex } = {},
    ): Promise<void> {
        const space = await tx(SpaceTableName)
            .select('space_id')
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${SpaceTableName}.space_uuid`, targetSpaceUuid)
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .first();

        if (!space) {
            throw new NotFoundError('Space not found');
        }

        const updateCount = await tx(DashboardsTableName)
            .update({
                project_uuid: projectUuid,
                space_id: space.space_id,
            })
            .where('dashboard_uuid', dashboardUuid)
            .whereIn(
                'space_id',
                tx(SpaceTableName)
                    .select(`${SpaceTableName}.space_id`)
                    .innerJoin(
                        ProjectTableName,
                        `${ProjectTableName}.project_id`,
                        `${SpaceTableName}.project_id`,
                    )
                    .where(`${ProjectTableName}.project_uuid`, projectUuid),
            )
            .whereNull('deleted_at');

        if (updateCount !== 1) {
            throw new Error('Failed to move dashboard to space');
        }

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'dashboard', uuid: dashboardUuid }],
            source: 'DashboardModel.moveToSpace',
            trx: tx,
        });
    }
}
