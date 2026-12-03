import { type AgentIdentityClaim } from '@lightdash/common';
import {
    AllVizChartConfig,
    ConflictError,
    ContentReviewContentType,
    CreateSqlChart,
    generateSlug,
    normalizeAgentIdentityClaim,
    NotFoundError,
    ParameterError,
    ResolvedProjectColorPalette,
    SpaceSummary,
    SqlChart,
    UpdateSqlChart,
} from '@lightdash/common';
import { Knex } from 'knex';
import { DatabaseError } from 'pg';
import { LightdashConfig } from '../config/parseConfig';
import { DashboardsTableName } from '../database/entities/dashboards';
import { resolveColorPalette } from '../database/entities/organizationColorPalettes';
import {
    DbOrganization,
    OrganizationTableName,
} from '../database/entities/organizations';
import { DbProject, ProjectTableName } from '../database/entities/projects';
import {
    DbSavedSql,
    DbSavedSqlVersion,
    SavedSqlTableName,
    SavedSqlVersionsTableName,
} from '../database/entities/savedSql';
import { DbSpace, SpaceTableName } from '../database/entities/spaces';
import { UserTableName } from '../database/entities/users';
import { BoltSearchService } from '../services/BoltSearchService/BoltSearchService';
import {
    acquireProjectSlugLock,
    generateUniqueSlugScopedToProject,
} from '../utils/SlugUtils';
import { cancelPendingContentReviewRequests } from './ContentReviewRequestModel';
import { storedVersionAgentIdentity } from './ContentVersionIdentity';
import { type OnContentVersionCreated } from './OnContentVersionCreated';

export type SqlChartConnectionBinding = {
    kind: 'connection';
    warehouseConnectionUuid: string | null;
};

export type SqlChartVersionBinding =
    | SqlChartConnectionBinding
    | { kind: 'latest' };

const isProjectSlugUniqueViolation = (error: unknown): boolean =>
    error instanceof DatabaseError &&
    error.code === '23505' &&
    error.constraint === 'saved_sql_project_uuid_slug_unique';

type SelectSavedSql = Pick<
    DbSavedSql,
    | 'saved_sql_uuid'
    | 'name'
    | 'description'
    | 'slug'
    | 'dashboard_uuid'
    | 'created_at'
    | 'last_version_updated_at'
    | 'views_count'
    | 'first_viewed_at'
    | 'last_viewed_at'
> &
    Pick<
        DbSavedSqlVersion,
        | 'saved_sql_version_uuid'
        | 'sql'
        | 'limit'
        | 'config'
        | 'chart_kind'
        | 'agent_identity'
    > & {
        warehouse_connection_uuid: string | null;
    } & Pick<DbSpace, 'space_uuid' | 'path'> &
    Pick<DbProject, 'project_uuid'> & {
        project_name: string;
        project_type: DbProject['project_type'];
    } & Pick<DbOrganization, 'organization_uuid'> & {
        updated_at: Date;
        spaceName: string;
        space_inherit_parent_permissions: boolean;
        dashboardName: string | null;
        created_by_user_uuid: string | null;
        created_by_user_first_name: string | null;
        created_by_user_last_name: string | null;
        last_version_updated_by_user_uuid: string | null;
        last_version_updated_by_user_first_name: string | null;
        last_version_updated_by_user_last_name: string | null;
    };

export class SavedSqlModel {
    private database: Knex;

    private lightdashConfig: LightdashConfig;

    private readonly boltSearchService: BoltSearchService;

    constructor(args: {
        database: Knex;
        lightdashConfig: LightdashConfig;
        boltSearchService?: BoltSearchService;
    }) {
        this.database = args.database;
        this.lightdashConfig = args.lightdashConfig;
        this.boltSearchService =
            args.boltSearchService ?? new BoltSearchService();
    }

    /**
     * SQL charts inherit-only — call `resolveColorPalette` without
     * `chartUuid` so the cascade skips the chart-level branch and seeds
     * from the dashboard / space.
     */
    async resolveColorPalette(args: {
        projectUuid: string;
        dashboardUuid?: string;
        spaceUuid?: string;
    }): Promise<ResolvedProjectColorPalette> {
        return resolveColorPalette({
            ...args,
            database: this.database,
            lightdashConfig: this.lightdashConfig,
        });
    }

    static convertSelectSavedSql(row: SelectSavedSql): Omit<
        SqlChart,
        'space' | 'resolvedColorPalette' | 'agentIdentity'
    > & {
        [storedVersionAgentIdentity]: AgentIdentityClaim | null;
        space: Pick<SpaceSummary, 'uuid' | 'name'>;
    } {
        return {
            savedSqlUuid: row.saved_sql_uuid,
            [storedVersionAgentIdentity]: normalizeAgentIdentityClaim(
                row.agent_identity,
            ),
            name: row.name,
            description: row.description,
            slug: row.slug,
            createdAt: row.created_at,
            createdBy: row.created_by_user_uuid
                ? {
                      userUuid: row.created_by_user_uuid,
                      firstName: row.created_by_user_first_name ?? '',
                      lastName: row.created_by_user_last_name ?? '',
                  }
                : null,
            lastUpdatedAt: row.last_version_updated_at,
            lastUpdatedBy: row.last_version_updated_by_user_uuid
                ? {
                      userUuid: row.last_version_updated_by_user_uuid,
                      firstName:
                          row.last_version_updated_by_user_first_name ?? '',
                      lastName:
                          row.last_version_updated_by_user_last_name ?? '',
                  }
                : null,
            sql: row.sql,
            limit: row.limit,
            config: row.config as SqlChart['config'],
            chartKind: row.chart_kind,
            warehouseConnectionUuid: row.warehouse_connection_uuid,
            space: {
                uuid: row.space_uuid,
                name: row.spaceName,
            },
            project: {
                projectUuid: row.project_uuid,
                name: row.project_name,
                type: row.project_type,
            },
            dashboard: row.dashboard_uuid
                ? {
                      uuid: row.dashboard_uuid,
                      name: row.dashboardName ?? '',
                  }
                : null,
            organization: {
                organizationUuid: row.organization_uuid,
            },
            views: row.views_count,
            firstViewedAt: row.first_viewed_at || new Date(),
            lastViewedAt: row.last_viewed_at || new Date(),
        };
    }

    async find(options: {
        uuid?: string;
        slugs?: string[];
        projectUuid?: string;
        deleted?: boolean;
    }) {
        // Lateral top-1 keeps the planner from hashing every version row;
        // the version uuid tiebreak matches getLatestVersionWarehouseConnectionUuid.
        return this.database
            .from(SavedSqlTableName)
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SavedSqlTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .innerJoin(SpaceTableName, function spaceJoin() {
                this.on(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${DashboardsTableName}.space_id`,
                ).orOn(
                    `${SpaceTableName}.space_uuid`,
                    '=',
                    `${SavedSqlTableName}.space_uuid`,
                );
            })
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
            .joinRaw(
                `INNER JOIN LATERAL (
                    SELECT * FROM ?? AS latest_version
                    WHERE latest_version.saved_sql_uuid = ??
                    ORDER BY latest_version.created_at DESC, latest_version.saved_sql_version_uuid DESC
                    LIMIT 1
                ) AS ?? ON TRUE`,
                [
                    SavedSqlVersionsTableName,
                    `${SavedSqlTableName}.saved_sql_uuid`,
                    SavedSqlVersionsTableName,
                ],
            )
            .leftJoin(
                `${UserTableName} as createdByUser`,
                `${SavedSqlTableName}.created_by_user_uuid`,
                `createdByUser.user_uuid`,
            )
            .leftJoin(
                `${UserTableName} as updatedByUser`,
                `${SavedSqlTableName}.last_version_updated_by_user_uuid`,
                `updatedByUser.user_uuid`,
            )
            .select<SelectSavedSql[]>([
                `${ProjectTableName}.project_uuid`,
                `${ProjectTableName}.name as project_name`,
                `${ProjectTableName}.project_type`,
                `${SavedSqlTableName}.saved_sql_uuid`,
                `${SavedSqlTableName}.name`,
                `${SavedSqlTableName}.description`,
                `${SavedSqlTableName}.dashboard_uuid`,
                `${SavedSqlTableName}.created_at`,
                `${SavedSqlTableName}.slug`,
                `${SavedSqlTableName}.last_version_updated_at`,
                `${SavedSqlTableName}.views_count`,
                `${SavedSqlTableName}.first_viewed_at`,
                `${SavedSqlTableName}.last_viewed_at`,
                `${DashboardsTableName}.name as dashboardName`,
                `${SavedSqlVersionsTableName}.saved_sql_version_uuid`,
                `${SavedSqlVersionsTableName}.agent_identity`,
                `${SavedSqlVersionsTableName}.sql`,
                `${SavedSqlVersionsTableName}.limit`,
                `${SavedSqlVersionsTableName}.config`,
                `${SavedSqlVersionsTableName}.chart_kind`,
                `${SavedSqlVersionsTableName}.warehouse_connection_uuid`,
                `${OrganizationTableName}.organization_uuid`,
                `createdByUser.user_uuid as created_by_user_uuid`,
                `createdByUser.first_name as created_by_user_first_name`,
                `createdByUser.last_name as created_by_user_last_name`,
                `updatedByUser.user_uuid as last_version_updated_by_user_uuid`,
                `updatedByUser.first_name as last_version_updated_by_user_first_name`,
                `updatedByUser.last_name as last_version_updated_by_user_last_name`,
                `${SpaceTableName}.space_uuid`,
                `${SpaceTableName}.name as spaceName`,
                `${SpaceTableName}.inherit_parent_permissions as space_inherit_parent_permissions`,
                `${SpaceTableName}.path`,
            ])
            .where((builder) => {
                if (options.deleted) {
                    void builder.whereNotNull(
                        `${SavedSqlTableName}.deleted_at`,
                    );
                } else {
                    void builder.whereNull(`${SavedSqlTableName}.deleted_at`);
                }

                if (options.uuid) {
                    void builder.where(
                        `${SavedSqlTableName}.saved_sql_uuid`,
                        options.uuid,
                    );
                }

                if (options.slugs && options.slugs.length > 0) {
                    void builder.whereIn(
                        `${SavedSqlTableName}.slug`,
                        options.slugs,
                    );
                }

                if (options.projectUuid) {
                    void builder.where(
                        `${ProjectTableName}.project_uuid`,
                        options.projectUuid,
                    );
                }
            })
            .orderBy(`${SavedSqlVersionsTableName}.created_at`, 'desc');
    }

    async getBySlug(
        projectUuid: string,
        slug: string,
        options?: { deleted?: boolean },
    ) {
        const results = await this.find({
            slugs: [slug],
            projectUuid,
            deleted: options?.deleted,
        });
        const [result] = results;
        if (!result) {
            throw new NotFoundError('Saved sql not found');
        }
        return SavedSqlModel.convertSelectSavedSql(result);
    }

    async getByUuid(
        uuid: string,
        options?: { projectUuid?: string; deleted?: boolean },
    ) {
        const results = await this.find({ uuid, ...options });
        const [result] = results;
        if (!result) {
            throw new NotFoundError('Saved sql not found');
        }
        return SavedSqlModel.convertSelectSavedSql(result);
    }

    private static async getLatestVersionWarehouseConnectionUuid(
        trx: Knex,
        savedSqlUuid: string,
    ): Promise<string | null> {
        const latestVersion = await trx(SavedSqlVersionsTableName)
            .where('saved_sql_uuid', savedSqlUuid)
            .orderBy([
                { column: 'created_at', order: 'desc' },
                { column: 'saved_sql_version_uuid', order: 'desc' },
            ])
            .first<{ warehouse_connection_uuid: string | null } | undefined>(
                'warehouse_connection_uuid',
            );
        return latestVersion?.warehouse_connection_uuid ?? null;
    }

    static async createVersion(
        trx: Knex,
        data: {
            savedSqlUuid: string;
            userUuid: string;
            config: AllVizChartConfig;
            sql: string;
            limit: number;
            binding?: SqlChartVersionBinding;
            agentIdentity: AgentIdentityClaim | null;
        },
    ): Promise<string> {
        const warehouseConnectionUuid =
            data.binding?.kind === 'latest'
                ? await SavedSqlModel.getLatestVersionWarehouseConnectionUuid(
                      trx,
                      data.savedSqlUuid,
                  )
                : data.binding?.warehouseConnectionUuid;
        if (warehouseConnectionUuid) {
            const connection = await trx('warehouse_connections')
                .innerJoin(
                    SavedSqlTableName,
                    `${SavedSqlTableName}.project_uuid`,
                    'warehouse_connections.project_uuid',
                )
                .where(`${SavedSqlTableName}.saved_sql_uuid`, data.savedSqlUuid)
                .where(
                    'warehouse_connections.warehouse_connection_uuid',
                    warehouseConnectionUuid,
                )
                .first('warehouse_connections.warehouse_connection_uuid');
            if (!connection) {
                throw new ParameterError(
                    `Connection not found in this project: ${warehouseConnectionUuid}`,
                );
            }
        }
        const [{ saved_sql_version_uuid: savedSqlVersionUuid }] = await trx(
            SavedSqlVersionsTableName,
        ).insert(
            {
                agent_identity: data.agentIdentity,
                saved_sql_uuid: data.savedSqlUuid,
                sql: data.sql,
                limit: data.limit,
                config: data.config,
                chart_kind: data.config.type,
                created_by_user_uuid: data.userUuid,
                ...(warehouseConnectionUuid === undefined
                    ? {}
                    : { warehouse_connection_uuid: warehouseConnectionUuid }),
            },
            ['saved_sql_version_uuid'],
        );
        await trx(SavedSqlTableName)
            .update({
                last_version_chart_kind: data.config.type,
                last_version_updated_at: new Date(),
                last_version_updated_by_user_uuid: data.userUuid,
            })
            .where('saved_sql_uuid', data.savedSqlUuid);
        return savedSqlVersionUuid;
    }

    async create(
        userUuid: string,
        projectUuid: string,
        data: CreateSqlChart,
        binding?: SqlChartConnectionBinding,
        // 'unique' treats data.slug as a base and appends -1, -2… on conflict.
        { slugMode }: { slugMode: 'exact' | 'unique' } = { slugMode: 'exact' },
        agentIdentity: AgentIdentityClaim | null = null,
        onVersionCreated?: OnContentVersionCreated,
    ): Promise<{
        savedSqlUuid: string;
        slug: string;
        savedSqlVersionUuid: string;
    }> {
        return this.database
            .transaction(async (trx) => {
                let finalSlug = data.slug;
                const baseSlug = finalSlug ?? generateSlug(data.name);
                await acquireProjectSlugLock(
                    trx,
                    projectUuid,
                    `saved-sql:${baseSlug}`,
                );
                if (finalSlug === undefined || slugMode === 'unique') {
                    finalSlug = await generateUniqueSlugScopedToProject(
                        trx,
                        projectUuid,
                        SavedSqlTableName,
                        baseSlug,
                    );
                }

                const [{ saved_sql_uuid: savedSqlUuid, slug }] = await trx(
                    SavedSqlTableName,
                ).insert(
                    {
                        slug: finalSlug,
                        name: data.name,
                        description: data.description,
                        created_by_user_uuid: userUuid,
                        project_uuid: projectUuid,
                        space_uuid: data.spaceUuid,
                        dashboard_uuid: null, // TODO: if we start using dashboard_uuid, implement cascade soft delete in DashboardModel (like saved_queries)
                    },
                    ['saved_sql_uuid', 'slug'],
                );
                const savedSqlVersionUuid = await SavedSqlModel.createVersion(
                    trx,
                    {
                        savedSqlUuid,
                        userUuid,
                        config: data.config,
                        sql: data.sql,
                        limit: data.limit,
                        binding,
                        agentIdentity,
                    },
                );
                await onVersionCreated?.(
                    trx,
                    savedSqlVersionUuid,
                    savedSqlUuid,
                );
                await this.boltSearchService.index({
                    projectUuid,
                    items: [{ kind: 'sql_chart', uuid: savedSqlUuid }],
                    source: 'SavedSqlModel.create',
                    trx,
                });
                return { savedSqlUuid, slug, savedSqlVersionUuid };
            })
            .catch((error: unknown) => {
                if (!isProjectSlugUniqueViolation(error)) throw error;
                throw new ConflictError(
                    `SQL chart slug "${data.slug ?? generateSlug(data.name)}" is already in use in this project`,
                );
            });
    }

    async update(
        data: {
            userUuid: string;
            savedSqlUuid: string;
            sqlChart: UpdateSqlChart;
        },
        binding?: SqlChartVersionBinding,
        agentIdentity: AgentIdentityClaim | null = null,
        onVersionCreated?: OnContentVersionCreated,
    ): Promise<{ savedSqlUuid: string; savedSqlVersionUuid: string | null }> {
        return this.database.transaction(async (trx) => {
            if (data.sqlChart.unversionedData) {
                await trx(SavedSqlTableName)
                    .update({
                        name: data.sqlChart.unversionedData.name,
                        description: data.sqlChart.unversionedData.description,
                        space_uuid: data.sqlChart.unversionedData.spaceUuid,
                    })
                    .where('saved_sql_uuid', data.savedSqlUuid);
            }

            let savedSqlVersionUuid: string | null = null;
            if (data.sqlChart.versionedData) {
                savedSqlVersionUuid = await SavedSqlModel.createVersion(trx, {
                    savedSqlUuid: data.savedSqlUuid,
                    userUuid: data.userUuid,
                    config: data.sqlChart.versionedData.config,
                    sql: data.sqlChart.versionedData.sql,
                    limit: data.sqlChart.versionedData.limit,
                    binding,
                    agentIdentity,
                });
            }

            await onVersionCreated?.(
                trx,
                savedSqlVersionUuid,
                data.savedSqlUuid,
            );
            const savedSql = await trx(SavedSqlTableName)
                .select('project_uuid')
                .where('saved_sql_uuid', data.savedSqlUuid)
                .first();
            if (savedSql) {
                await this.boltSearchService.index({
                    projectUuid: savedSql.project_uuid,
                    items: [{ kind: 'sql_chart', uuid: data.savedSqlUuid }],
                    source: 'SavedSqlModel.update',
                    trx,
                });
            }
            return { savedSqlUuid: data.savedSqlUuid, savedSqlVersionUuid };
        });
    }

    async delete(uuid: string) {
        const [deleted] = await this.database(SavedSqlTableName)
            .where('saved_sql_uuid', uuid)
            .delete(['project_uuid']);
        if (deleted) {
            await this.boltSearchService.index({
                projectUuid: deleted.project_uuid,
                items: [{ kind: 'sql_chart', uuid }],
                source: 'SavedSqlModel.delete',
            });
        }
    }

    async softDelete(savedSqlUuid: string, userUuid: string): Promise<void> {
        const updateCount = await this.database(SavedSqlTableName)
            .update({
                deleted_at: new Date(),
                deleted_by_user_uuid: userUuid,
            })
            .where('saved_sql_uuid', savedSqlUuid)
            .whereNull('deleted_at');
        if (updateCount !== 1) {
            throw new NotFoundError('Saved sql not found');
        }
        await cancelPendingContentReviewRequests(
            this.database,
            ContentReviewContentType.SQL_CHART,
            [savedSqlUuid],
        );
    }

    async restore(savedSqlUuid: string): Promise<void> {
        const updateCount = await this.database(SavedSqlTableName)
            .update({
                deleted_at: null,
                deleted_by_user_uuid: null,
            })
            .where('saved_sql_uuid', savedSqlUuid)
            .whereNotNull('deleted_at');
        if (updateCount !== 1) {
            throw new NotFoundError('Saved sql not found');
        }
    }

    async permanentDelete(savedSqlUuid: string): Promise<void> {
        const [deleted] = await this.database(SavedSqlTableName)
            .where('saved_sql_uuid', savedSqlUuid)
            .delete(['project_uuid']);
        if (deleted) {
            await this.boltSearchService.index({
                projectUuid: deleted.project_uuid,
                items: [{ kind: 'sql_chart', uuid: savedSqlUuid }],
                source: 'SavedSqlModel.permanentDelete',
            });
        }
    }

    async moveToSpace(
        {
            projectUuid,
            itemUuid: savedSqlUuid,
            targetSpaceUuid,
        }: {
            projectUuid: string;
            itemUuid: string;
            targetSpaceUuid: string | null;
        },
        { tx = this.database }: { tx?: Knex } = {},
    ): Promise<void> {
        if (targetSpaceUuid === null) {
            throw new Error('Cannot move saved sql chart out of a space');
        }

        const updateCount = await tx(SavedSqlTableName)
            .update({ space_uuid: targetSpaceUuid })
            .where('saved_sql_uuid', savedSqlUuid)
            .where('project_uuid', projectUuid);

        if (updateCount !== 1) {
            throw new Error('Failed to move saved sql to space');
        }
        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'sql_chart', uuid: savedSqlUuid }],
            source: 'SavedSqlModel.moveToSpace',
            trx: tx,
        });
    }
}
