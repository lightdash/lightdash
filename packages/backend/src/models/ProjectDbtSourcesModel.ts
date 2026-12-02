import {
    AlreadyExistsError,
    CreateProjectDbtSource,
    DbtProjectConfig,
    DbtProjectType,
    NotFoundError,
    ParameterError,
    ProjectDbtSource,
    UnexpectedServerError,
    UpdateProjectDbtSource,
} from '@lightdash/common';
import { Knex } from 'knex';
import { DatabaseError } from 'pg';
import {
    DbProjectDbtSource,
    ProjectDbtSourcesTableName,
} from '../database/entities/projectDbtSources';
import { ProjectTableName } from '../database/entities/projects';
import { EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { normalizeStoredDbtConnection } from './ProjectModel/normalizeStoredDbtConnection';

const PG_UNIQUE_VIOLATION = '23505';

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
    async getSources(projectUuid: string): Promise<ProjectDbtSource[]> {
        const rows = await this.database(ProjectDbtSourcesTableName)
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

    async copySources(
        sourceProjectUuid: string,
        targetProjectUuid: string,
    ): Promise<void> {
        const sources = await this.database(ProjectDbtSourcesTableName)
            .select(
                'name',
                'is_primary',
                'precedence',
                'dbt_connection_type',
                'dbt_connection',
                'warehouse_database',
                'warehouse_schema',
            )
            .where('project_uuid', sourceProjectUuid)
            .where('is_primary', false);

        if (sources.length === 0) {
            return;
        }

        await this.database(ProjectDbtSourcesTableName).insert(
            sources.map((source) => ({
                project_uuid: targetProjectUuid,
                name: source.name,
                is_primary: source.is_primary,
                precedence: source.precedence,
                dbt_connection_type: source.dbt_connection_type,
                dbt_connection: source.dbt_connection,
                warehouse_database: source.warehouse_database,
                warehouse_schema: source.warehouse_schema,
            })),
        );
    }

    async getSource(projectDbtSourceUuid: string): Promise<ProjectDbtSource> {
        const row = await this.database(ProjectDbtSourcesTableName)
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
    ): Promise<ProjectDbtSource> {
        try {
            const [row] = await this.database(ProjectDbtSourcesTableName)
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
    ): Promise<ProjectDbtSource> {
        let row: DbProjectDbtSource | undefined;
        try {
            [row] = await this.database(ProjectDbtSourcesTableName)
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

    async deleteSource(projectDbtSourceUuid: string): Promise<void> {
        const row = await this.database(ProjectDbtSourcesTableName)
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
        await this.database(ProjectDbtSourcesTableName)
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
            `INSERT INTO ${ProjectDbtSourcesTableName} AS sources (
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
                COALESCE(dbt_source_uuid, project_uuid),
                project_uuid,
                dbt_source_name,
                TRUE,
                0,
                dbt_connection_type,
                dbt_connection,
                NULL,
                NULL
            FROM ${ProjectTableName}
            WHERE project_uuid = ? AND dbt_connection IS NOT NULL
                AND dbt_connection_type IS DISTINCT FROM ?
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
    ): Promise<void> {
        const sources = await this.database<DbBoundProjectDbtSource>(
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
                'warehouse_connection_uuid',
            )
            .where('project_uuid', sourceProjectUuid)
            .where('is_primary', false);
        if (sources.length === 0) {
            return;
        }
        const rows = sources.map((source) => {
            const warehouseConnectionUuid =
                source.warehouse_connection_uuid === null
                    ? null
                    : warehouseConnectionUuidMap.get(
                          source.warehouse_connection_uuid,
                      );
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
                warehouse_connection_uuid: warehouseConnectionUuid,
            };
        });
        await this.database<DbBoundProjectDbtSource>(
            ProjectDbtSourcesTableName,
        ).insert(rows);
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
            await trx<DbBoundProjectDbtSource>(ProjectDbtSourcesTableName)
                .where('project_uuid', targetProjectUuid)
                .where('is_primary', true)
                .update({
                    warehouse_connection_uuid: previewBinding,
                    updated_at: new Date(),
                });
        });
    }
}
