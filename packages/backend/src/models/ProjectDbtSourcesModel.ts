import {
    AlreadyExistsError,
    CreateProjectDbtSource,
    DbtProjectConfig,
    DbtProjectType,
    getLightdashYamlProjectNameSuffix,
    isUserManagedExplore,
    NotFoundError,
    ParameterError,
    PROJECT_DBT_SOURCE_NAME_MAX_LENGTH,
    ProjectDbtSource,
    UnexpectedServerError,
    UpdateProjectDbtSource,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { chunk } from 'es-toolkit/compat';
import { Knex } from 'knex';
import { DatabaseError } from 'pg';
import {
    ExploreNameAllocationsTableName,
    type DbExploreNameAllocation,
} from '../database/entities/exploreNameAllocations';
import {
    DbProjectDbtSource,
    ProjectDbtSourcesTableName,
} from '../database/entities/projectDbtSources';
import {
    CachedExploreTableName,
    ProjectTableName,
} from '../database/entities/projects';
import { EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { normalizeStoredDbtConnection } from './ProjectModel/normalizeStoredDbtConnection';
import { remapPreviewExplore } from './ProjectModel/remapPreviewExplore';

const PG_UNIQUE_VIOLATION = '23505';

export const PREVIEW_CANNOT_KEEP_FIRST_SOURCE_BINDING_MESSAGE =
    "A preview with no dbt connection of its own cannot keep the binding of the upstream project's first source to another warehouse connection. Bind the first source to the original connection in the upstream project settings, then create the preview again.";

export type BoundProjectDbtSource = ProjectDbtSource & {
    warehouseConnectionUuid: string | null;
};

type DbBoundProjectDbtSource = DbProjectDbtSource & {
    warehouse_connection_uuid: string | null;
};

type ProjectDbtSourcesModelArguments = {
    database: Knex;
    encryptionUtil: EncryptionUtil;
};

export type PreviewSourceCopyOptions = {
    copyExploreNames: true;
    copyCliExplores?: true;
    copyAllSourceExplores?: true;
};

/**
 * Data access for `project_dbt_sources` — the additional dbt sources connected
 * to a project beyond its primary `projects.dbt_connection` (PROD-7484). Rows
 * are returned ordered by precedence for both the sources list and merge fold.
 * The lowest precedence supplies manifest metadata and wins docs/macros unions;
 * model collisions fail separately. A primary row (`is_primary`) mirrors the
 * project's own connection and is left out of every additional-source read; a
 * project with no additional rows runs the single-source path unchanged (N=0
 * short-circuit).
 */
export class ProjectDbtSourcesModel {
    private readonly database: Knex;

    private readonly encryptionUtil: EncryptionUtil;

    constructor(args: ProjectDbtSourcesModelArguments) {
        this.database = args.database;
        this.encryptionUtil = args.encryptionUtil;
    }

    /**
     * Never throws: a source whose credentials cannot be decrypted (e.g. after
     * an encryption secret rotation) must not take down every other source in
     * the same list/compile — it is reported via `hasCredentialError` instead,
     * and the caller decides whether that source can be skipped (compiling,
     * listing) or must fail by name (editing, compiling only this source).
     */
    private tryDecryptConnection(encrypted: Buffer | null): {
        dbtConnection: DbtProjectConfig | null;
        hasCredentialError: boolean;
    } {
        if (!encrypted) {
            return { dbtConnection: null, hasCredentialError: false };
        }
        try {
            return {
                dbtConnection: normalizeStoredDbtConnection(
                    JSON.parse(
                        this.encryptionUtil.decrypt(encrypted),
                    ) as DbtProjectConfig,
                ),
                hasCredentialError: false,
            };
        } catch (e) {
            return { dbtConnection: null, hasCredentialError: true };
        }
    }

    private encryptConnection(
        connection: DbtProjectConfig | null | undefined,
    ): Buffer | null {
        if (!connection) {
            return null;
        }
        try {
            return this.encryptionUtil.encrypt(JSON.stringify(connection));
        } catch (e) {
            throw new UnexpectedServerError(
                'Could not save dbt source credentials',
            );
        }
    }

    private convertRow(row: DbProjectDbtSource): ProjectDbtSource {
        const { dbtConnection, hasCredentialError } = this.tryDecryptConnection(
            row.dbt_connection,
        );
        return {
            projectDbtSourceUuid: row.project_dbt_source_uuid,
            projectUuid: row.project_uuid,
            name: row.name,
            isPrimary: row.is_primary,
            precedence: row.precedence,
            dbtConnection,
            warehouseLocation: {
                database: row.warehouse_database,
                schema: row.warehouse_schema,
            },
            hasCredentialError,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        };
    }

    /**
     * All additional sources for a project, ordered by precedence then name
     * (the same order the merge fold uses). Empty when the project has none.
     */
    async getSources(
        projectUuid: string,
        database: Knex = this.database,
    ): Promise<ProjectDbtSource[]> {
        const rows = await database(ProjectDbtSourcesTableName)
            .where('project_uuid', projectUuid)
            .where('is_primary', false)
            .orderBy('precedence', 'asc')
            .orderBy('name', 'asc');
        return rows.map((row) => this.convertRow(row));
    }

    /**
     * Whether the project has any additional sources. Drives the N=0
     * short-circuit without decrypting connections.
     */
    async hasSources(projectUuid: string): Promise<boolean> {
        const row = await this.database(ProjectDbtSourcesTableName)
            .where('project_uuid', projectUuid)
            .where('is_primary', false)
            .first();
        return row !== undefined;
    }

    async hasServerCompiledSources(projectUuid: string): Promise<boolean> {
        const row = await this.database(ProjectDbtSourcesTableName)
            .where('project_uuid', projectUuid)
            .where('is_primary', false)
            .whereRaw('?? IS DISTINCT FROM ?', [
                'dbt_connection_type',
                DbtProjectType.NONE,
            ])
            .first();
        return row !== undefined;
    }

    async copySources(
        sourceProjectUuid: string,
        targetProjectUuid: string,
        options?: PreviewSourceCopyOptions,
    ): Promise<void> {
        await this.copyAdditionalSources(
            sourceProjectUuid,
            targetProjectUuid,
            options,
        );
    }

    private async copyAdditionalSources(
        sourceProjectUuid: string,
        targetProjectUuid: string,
        options: PreviewSourceCopyOptions | undefined,
        warehouseConnectionUuidMap?: ReadonlyMap<string, string>,
    ): Promise<void> {
        const copy = async (database: Knex) => {
            const sources = await database<DbBoundProjectDbtSource>(
                ProjectDbtSourcesTableName,
            )
                .select(
                    'name',
                    'is_primary',
                    'precedence',
                    'dbt_connection_type',
                    'dbt_connection',
                    'warehouse_database',
                    'warehouse_schema',
                    ...(warehouseConnectionUuidMap
                        ? ['warehouse_connection_uuid']
                        : []),
                    ...(options ? ['project_dbt_source_uuid'] : []),
                )
                .where('project_uuid', sourceProjectUuid)
                .where('is_primary', false);

            const rows = sources.map((source) => {
                const warehouseConnectionUuid =
                    warehouseConnectionUuidMap &&
                    source.warehouse_connection_uuid !== null
                        ? warehouseConnectionUuidMap.get(
                              source.warehouse_connection_uuid,
                          )
                        : null;
                if (warehouseConnectionUuid === undefined) {
                    throw new ParameterError(
                        `The copy has no connection for dbt source "${source.name}"`,
                    );
                }
                return {
                    project_uuid: targetProjectUuid,
                    name: source.name,
                    is_primary: source.is_primary,
                    precedence: source.precedence,
                    dbt_connection_type: source.dbt_connection_type,
                    dbt_connection: source.dbt_connection,
                    warehouse_database: source.warehouse_database,
                    warehouse_schema: source.warehouse_schema,
                    ...(warehouseConnectionUuidMap
                        ? { warehouse_connection_uuid: warehouseConnectionUuid }
                        : {}),
                };
            });
            const insert = database(ProjectDbtSourcesTableName).insert(rows);
            if (!options) {
                if (rows.length > 0) await insert;
                return;
            }
            const copiedSources =
                rows.length === 0
                    ? []
                    : await insert.returning([
                          'name',
                          'project_dbt_source_uuid',
                      ]);
            const upstreamSourceIds = new Map(
                sources.map(({ name, project_dbt_source_uuid }) => [
                    name,
                    project_dbt_source_uuid,
                ]),
            );
            const copiedSourceIds = new Map<string, string>(
                copiedSources.flatMap(({ name, project_dbt_source_uuid }) => {
                    const upstreamId = upstreamSourceIds.get(name);
                    return upstreamId
                        ? [[upstreamId, project_dbt_source_uuid]]
                        : [];
                }),
            );

            const allocations = await database<DbExploreNameAllocation>(
                ExploreNameAllocationsTableName,
            )
                .select(
                    'name',
                    'source_key',
                    'source_name',
                    'package_name',
                    'model_unique_id',
                    'model_name',
                    'is_reserved',
                )
                .where('project_uuid', sourceProjectUuid);
            const previewAllocations = allocations.flatMap((allocation) => {
                const sourceKey =
                    allocation.is_reserved ||
                    allocation.source_key === 'primary'
                        ? allocation.source_key
                        : copiedSourceIds.get(allocation.source_key);
                if (sourceKey === undefined) return [];
                const upstreamSuffix = getLightdashYamlProjectNameSuffix(
                    allocation.source_key,
                );
                const upstreamPackage = allocation.package_name;
                const modelPrefix = `model.${upstreamPackage}.`;
                const remapYamlPackage =
                    upstreamPackage.startsWith('lightdash_yaml_') &&
                    upstreamPackage.endsWith(upstreamSuffix) &&
                    allocation.model_unique_id.startsWith(modelPrefix);
                const previewPackage = remapYamlPackage
                    ? upstreamPackage.slice(0, -upstreamSuffix.length) +
                      getLightdashYamlProjectNameSuffix(sourceKey)
                    : upstreamPackage;
                return [
                    {
                        ...allocation,
                        project_uuid: targetProjectUuid,
                        source_key: sourceKey,
                        package_name: previewPackage,
                        model_unique_id: remapYamlPackage
                            ? `model.${previewPackage}.${allocation.model_unique_id.slice(modelPrefix.length)}`
                            : allocation.model_unique_id,
                    },
                ];
            });
            if (previewAllocations.length > 0)
                await database(ExploreNameAllocationsTableName).insert(
                    previewAllocations,
                );
            if (!options.copyCliExplores) return;

            const sourceUuids = sources
                .filter(
                    ({ dbt_connection_type }) =>
                        options.copyAllSourceExplores ||
                        dbt_connection_type === DbtProjectType.NONE,
                )
                .map(({ project_dbt_source_uuid }) => project_dbt_source_uuid);
            if (sourceUuids.length === 0) return;

            const projects = await database(ProjectTableName)
                .select('project_uuid', 'dbt_source_uuid')
                .whereIn('project_uuid', [
                    sourceProjectUuid,
                    targetProjectUuid,
                ]);
            const primarySourceId = (projectUuid: string) =>
                projects.find((project) => project.project_uuid === projectUuid)
                    ?.dbt_source_uuid ?? projectUuid;
            const upstreamPrimary = primarySourceId(sourceProjectUuid);
            copiedSourceIds.set(
                upstreamPrimary,
                primarySourceId(targetProjectUuid),
            );
            if (options.copyAllSourceExplores)
                sourceUuids.push(upstreamPrimary);

            const cached = await database(CachedExploreTableName)
                .select<
                    {
                        name: string;
                        table_names: string[];
                        explore: Explore | ExploreError;
                        warehouse_connection_uuid: string | null;
                    }[]
                >('name', 'table_names', 'explore', 'warehouse_connection_uuid')
                .where('project_uuid', sourceProjectUuid)
                .whereRaw(
                    `COALESCE(explore->'tables'->COALESCE(explore->>'baseTable', name)->>'dbtSourceUuid',
                        explore->>'dbtSourceUuid', explore->'dbtModelIdentity'->>'sourceUuid') = ANY(?::text[])`,
                    [sourceUuids],
                );
            if (cached.length === 0) return;

            const copiedExplores = cached.flatMap(
                ({ explore, warehouse_connection_uuid: binding, ...row }) => {
                    if (isUserManagedExplore(explore)) return [];
                    const remapped = remapPreviewExplore(
                        explore,
                        copiedSourceIds,
                    );
                    if (!remapped) return [];
                    const previewBinding =
                        binding === null
                            ? null
                            : warehouseConnectionUuidMap?.get(binding);
                    if (previewBinding === undefined)
                        throw new ParameterError(
                            `The preview has no warehouse connection for explore "${row.name}"`,
                        );
                    return [
                        {
                            ...row,
                            project_uuid: targetProjectUuid,
                            explore: remapped,
                            warehouse_connection_uuid: previewBinding,
                        },
                    ];
                },
            );
            await chunk(copiedExplores, 1000).reduce(
                async (previous, batch) => {
                    await previous;
                    await database(CachedExploreTableName).insert(batch);
                },
                Promise.resolve(),
            );
        };
        if (options) await this.database.transaction(copy);
        else await copy(this.database);
    }

    async getSource(
        projectDbtSourceUuid: string,
        database: Knex = this.database,
    ): Promise<ProjectDbtSource> {
        const row = await database(ProjectDbtSourcesTableName)
            .where('project_dbt_source_uuid', projectDbtSourceUuid)
            .where('is_primary', false)
            .first();
        if (!row) {
            throw new NotFoundError(
                `Cannot find dbt source with id: ${projectDbtSourceUuid}`,
            );
        }
        return this.convertRow(row);
    }

    async createSource(
        projectUuid: string,
        data: CreateProjectDbtSource,
        database: Knex = this.database,
    ): Promise<ProjectDbtSource> {
        try {
            const [row] = await database(ProjectDbtSourcesTableName)
                .insert({
                    project_uuid: projectUuid,
                    name: data.name,
                    is_primary: data.isPrimary,
                    precedence: data.precedence,
                    dbt_connection_type: data.dbtConnection?.type ?? null,
                    dbt_connection: this.encryptConnection(data.dbtConnection),
                    warehouse_database: data.warehouseLocation.database,
                    warehouse_schema: data.warehouseLocation.schema,
                })
                .returning('*');
            return this.convertRow(row);
        } catch (error) {
            if (
                error instanceof DatabaseError &&
                error.code === PG_UNIQUE_VIOLATION
            ) {
                throw new AlreadyExistsError(
                    `A dbt source named "${data.name}" already exists on this project`,
                );
            }
            throw error;
        }
    }

    async updateSource(
        projectDbtSourceUuid: string,
        data: UpdateProjectDbtSource,
        database: Knex = this.database,
    ): Promise<ProjectDbtSource> {
        let row: DbProjectDbtSource | undefined;
        try {
            [row] = await database(ProjectDbtSourcesTableName)
                .where('project_dbt_source_uuid', projectDbtSourceUuid)
                .where('is_primary', false)
                .update({
                    ...(data.name !== undefined ? { name: data.name } : {}),
                    ...(data.precedence !== undefined
                        ? { precedence: data.precedence }
                        : {}),
                    ...(data.dbtConnection !== undefined
                        ? {
                              dbt_connection_type:
                                  data.dbtConnection?.type ?? null,
                              dbt_connection: this.encryptConnection(
                                  data.dbtConnection,
                              ),
                          }
                        : {}),
                    ...(data.warehouseLocation !== undefined
                        ? {
                              warehouse_database:
                                  data.warehouseLocation.database,
                              warehouse_schema: data.warehouseLocation.schema,
                          }
                        : {}),
                    updated_at: new Date(),
                })
                .returning('*');
        } catch (error) {
            if (
                error instanceof DatabaseError &&
                error.code === PG_UNIQUE_VIOLATION &&
                data.name !== undefined
            ) {
                throw new AlreadyExistsError(
                    `A dbt source named "${data.name}" already exists on this project`,
                );
            }
            throw error;
        }
        if (!row) {
            throw new NotFoundError(
                `Cannot find dbt source with id: ${projectDbtSourceUuid}`,
            );
        }
        return this.convertRow(row);
    }

    async deleteSource(
        projectDbtSourceUuid: string,
        database: Knex = this.database,
    ): Promise<void> {
        const row = await database(ProjectDbtSourcesTableName)
            .select('is_primary')
            .where('project_dbt_source_uuid', projectDbtSourceUuid)
            .first();
        if (!row) {
            throw new NotFoundError(
                `Cannot find dbt source with id: ${projectDbtSourceUuid}`,
            );
        }
        if (row.is_primary) {
            throw new ParameterError(
                'Cannot delete the primary dbt source of a project',
            );
        }
        await database(ProjectDbtSourcesTableName)
            .where('project_dbt_source_uuid', projectDbtSourceUuid)
            .where('is_primary', false)
            .delete();
    }

    async getSourcesWithBindings(
        projectUuid: string,
    ): Promise<BoundProjectDbtSource[]> {
        const rows = await this.database<DbBoundProjectDbtSource>(
            ProjectDbtSourcesTableName,
        )
            .where('project_uuid', projectUuid)
            .where('is_primary', false)
            .orderBy('precedence', 'asc')
            .orderBy('name', 'asc');
        return rows.map((row) => ({
            ...this.convertRow(row),
            warehouseConnectionUuid: row.warehouse_connection_uuid,
        }));
    }

    async getAllSourcesWithBindings(
        projectUuid: string,
    ): Promise<BoundProjectDbtSource[]> {
        const rows = await this.database<DbBoundProjectDbtSource>(
            ProjectDbtSourcesTableName,
        )
            .where('project_uuid', projectUuid)
            .orderBy('precedence', 'asc')
            .orderBy('is_primary', 'desc')
            .orderBy('name', 'asc');
        return rows.map((row) => ({
            ...this.convertRow(row),
            warehouseConnectionUuid: row.warehouse_connection_uuid,
        }));
    }

    static async upsertPrimarySource(
        database: Knex,
        projectUuid: string,
    ): Promise<void> {
        await database.raw(
            `WITH project AS (
                SELECT
                    project_uuid,
                    COALESCE(dbt_source_uuid, project_uuid) AS source_uuid,
                    dbt_source_name,
                    dbt_connection_type,
                    dbt_connection
                FROM ${ProjectTableName}
                WHERE project_uuid = ? AND dbt_connection IS NOT NULL
                    AND dbt_connection_type IS DISTINCT FROM ?
            ), free_name AS (
                SELECT candidates.name
                FROM project
                CROSS JOIN LATERAL (
                    SELECT project.dbt_source_name AS name, 1 AS attempt
                    UNION ALL
                    SELECT RTRIM(LEFT(project.dbt_source_name, ${PROJECT_DBT_SOURCE_NAME_MAX_LENGTH} - LENGTH(attempt::text) - 1), '_') || '_' || attempt, attempt
                    FROM generate_series(2, 1000) AS attempt
                ) AS candidates
                WHERE NOT EXISTS (
                    SELECT 1 FROM ${ProjectDbtSourcesTableName} AS taken
                    WHERE taken.project_uuid = project.project_uuid
                        AND NOT taken.is_primary
                        AND taken.name = candidates.name
                )
                ORDER BY candidates.attempt
                LIMIT 1
            ), renamed AS (
                UPDATE ${ProjectTableName} SET dbt_source_name = free_name.name
                FROM project, free_name
                WHERE ${ProjectTableName}.project_uuid = project.project_uuid
                    AND ${ProjectTableName}.dbt_source_name IS DISTINCT FROM free_name.name
            )
            INSERT INTO ${ProjectDbtSourcesTableName} AS sources (
                project_dbt_source_uuid,
                project_uuid,
                name,
                is_primary,
                precedence,
                dbt_connection_type,
                dbt_connection,
                warehouse_database,
                warehouse_schema
            )
            SELECT
                project.source_uuid,
                project.project_uuid,
                free_name.name,
                TRUE,
                0,
                project.dbt_connection_type,
                project.dbt_connection,
                NULL,
                NULL
            FROM project CROSS JOIN free_name
            WHERE free_name.name IS NOT NULL
            ON CONFLICT (project_dbt_source_uuid) DO UPDATE SET
                name = EXCLUDED.name,
                dbt_connection_type = EXCLUDED.dbt_connection_type,
                dbt_connection = EXCLUDED.dbt_connection,
                updated_at = NOW()
            WHERE sources.project_uuid = EXCLUDED.project_uuid
                AND sources.is_primary
                AND (sources.name, sources.dbt_connection_type, sources.dbt_connection)
                    IS DISTINCT FROM
                    (EXCLUDED.name, EXCLUDED.dbt_connection_type, EXCLUDED.dbt_connection)`,
            [projectUuid, DbtProjectType.NONE],
        );
    }

    async syncPrimarySource(projectUuid: string): Promise<void> {
        await this.database(ProjectDbtSourcesTableName)
            .where('project_uuid', projectUuid)
            .where('is_primary', true)
            .whereExists(
                this.database(ProjectTableName)
                    .select(this.database.raw('1'))
                    .where('project_uuid', projectUuid)
                    .where('dbt_connection_type', DbtProjectType.NONE),
            )
            .delete();
        await ProjectDbtSourcesModel.upsertPrimarySource(
            this.database,
            projectUuid,
        );
    }

    async copySourcesWithConnectionMap(
        sourceProjectUuid: string,
        targetProjectUuid: string,
        warehouseConnectionUuidMap: ReadonlyMap<string, string>,
        options?: PreviewSourceCopyOptions,
    ): Promise<void> {
        await this.copyAdditionalSources(
            sourceProjectUuid,
            targetProjectUuid,
            options,
            warehouseConnectionUuidMap,
        );
    }

    async copyPrimarySourceBindingWithConnectionMap(
        sourceProjectUuid: string,
        targetProjectUuid: string,
        warehouseConnectionUuidMap: ReadonlyMap<string, string>,
    ): Promise<void> {
        const upstream = await this.database<DbBoundProjectDbtSource>(
            ProjectDbtSourcesTableName,
        )
            .select('warehouse_connection_uuid')
            .where('project_uuid', sourceProjectUuid)
            .where('is_primary', true)
            .first();
        const upstreamBinding = upstream?.warehouse_connection_uuid ?? null;
        const previewBinding =
            upstreamBinding === null
                ? undefined
                : warehouseConnectionUuidMap.get(upstreamBinding);
        if (previewBinding === undefined) {
            return;
        }
        await this.database.transaction(async (trx) => {
            await ProjectDbtSourcesModel.upsertPrimarySource(
                trx,
                targetProjectUuid,
            );
            const updated = await trx<DbBoundProjectDbtSource>(
                ProjectDbtSourcesTableName,
            )
                .where('project_uuid', targetProjectUuid)
                .where('is_primary', true)
                .update({
                    warehouse_connection_uuid: previewBinding,
                    updated_at: new Date(),
                });
            if (updated === 0) {
                throw new ParameterError(
                    PREVIEW_CANNOT_KEEP_FIRST_SOURCE_BINDING_MESSAGE,
                );
            }
        });
    }
}
