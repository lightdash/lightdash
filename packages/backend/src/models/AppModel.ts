import {
    AlreadyExistsError,
    APP_VERSION_CANCELLED_BY_USER,
    ChartType,
    ConflictError,
    DATA_APP_VIZ_TEMPLATE,
    DEFAULT_DATA_APP_CLAUDE_MODEL,
    DEFAULT_DATA_APP_VIZ_LIST_SORT,
    generateSlug,
    normalizeAgentIdentityClaim,
    NotFoundError,
    ProjectType,
    type AgentIdentityClaim,
    type AppThreadOrigin,
    type AppVersionDependencies,
    type AppVersionResources,
    type AppVersionStatusHistoryEntryKind,
    type ChartConfig,
    type DataAppActivityFilters,
    type DataAppCodingAgent,
    type DataAppCodingAgentSessionUsage,
    type DataAppGenerationUsage,
    type DataAppVizListSort,
    type DataAppVizPreview,
    type DataAppVizSchema,
    type DataAppVizsFilter,
    type KnexPaginateArgs,
    type KnexPaginatedData,
    type MyAppsSortBy,
    type PersistedDataAppDataReferences,
} from '@lightdash/common';
import { Knex } from 'knex';
import { validate as isValidUuid, v4 as uuidv4 } from 'uuid';
import {
    APP_VERSION_TERMINAL_STATUSES,
    AppsTableName,
    AppThreadsTableName,
    AppVersionsTableName,
    isAppVersionInProgress,
    type AppVersionStatus,
    type DbApp,
    type DbAppActivityRow,
    type DbAppThread,
    type DbAppVersion,
    type DbAppVersionWithThread,
} from '../database/entities/apps';
import { AppSlugMappingsTableName } from '../database/entities/appSlugMappings';
import {
    DashboardsTableName,
    DashboardTileDataAppsTableName,
    DashboardTilesTableName,
    DashboardVersionsTableName,
} from '../database/entities/dashboards';
import { OrganizationTableName } from '../database/entities/organizations';
import { PinnedAppTableName } from '../database/entities/pinnedList';
import { ProjectTableName } from '../database/entities/projects';
import {
    SavedChartsTableName,
    SavedChartVersionsTableName,
} from '../database/entities/savedCharts';
import { SpaceTableName } from '../database/entities/spaces';
import { UserTableName } from '../database/entities/users';
import KnexPaginate from '../database/pagination';
import { BoltSearchService } from '../services/BoltSearchService/BoltSearchService';
import {
    acquireProjectSlugLock,
    generateUniqueSlugScopedToProject,
    MAX_SLUG_ALIAS_LENGTH,
} from '../utils/SlugUtils';
import { type OnContentVersionCreated } from './OnContentVersionCreated';
import { getFullTextSearchFilterSql } from './SearchModel/utils/search';

type AppModelArguments = {
    database: Knex;
    // Coding agent stamped on new threads; deployment-wide setting.
    dataAppCodingAgent?: DataAppCodingAgent;
    boltSearchService?: BoltSearchService;
};

export type CreateAppThreadArgs = {
    appUuid: string;
    origin: AppThreadOrigin;
    // Ask AI thread the app was created from; null for every other origin.
    aiThreadUuid: string | null;
    createdByUserUuid: string;
};

// Extra columns `joinVersionThreads` selects to resolve a version's thread.
type ThreadJoinColumns = {
    version_thread_number: number | null;
    first_thread_uuid: string | null;
};

type VersionRowWithThreadJoin = Pick<
    DbAppVersion,
    'app_id' | 'app_thread_uuid'
> &
    ThreadJoinColumns;

/** A null `app_thread_uuid` reads back as thread 1; `threadOneUuid` covers an app with no thread row yet. */
const resolveVersionThread = <T extends VersionRowWithThreadJoin>(
    {
        version_thread_number: versionThreadNumber,
        first_thread_uuid: firstThreadUuid,
        ...row
    }: T,
    threadOneUuid: string,
): Omit<T, keyof ThreadJoinColumns> & {
    app_thread_uuid: string;
    thread_number: number;
} => ({
    ...row,
    app_thread_uuid: row.app_thread_uuid ?? firstThreadUuid ?? threadOneUuid,
    thread_number: versionThreadNumber ?? 1,
});

export type PreviewChartVizBindingMapping = {
    sourceAppUuid: string;
    previewAppUuid: string;
    previewAppVersion: number;
};

export type DbDataAppVizWithLatestReadyVersion = DbApp & {
    viz_schema: DataAppVizSchema;
    latest_ready_version: number;
};

const AppSlugSequence = 'apps_slug_sequence';

type AppWithOrgAndPin = DbApp & {
    organization_uuid: string;
    pinned_list_uuid: string | null;
    pinned_list_order: number | null;
};

/**
 * Resolves which app owns a slug in a project: the canonical `apps.slug`
 * holder first, then a historical alias left behind by a rename. Includes
 * soft-deleted apps so callers can distinguish "renamed" from "deleted".
 * Mirrors `getDashboardSlugOwner`.
 */
const getAppSlugOwner = async (
    database: Knex,
    projectUuid: string,
    slug: string,
): Promise<Pick<DbApp, 'app_id' | 'deleted_at'> | undefined> => {
    const canonicalOwner = await database(AppsTableName)
        .where(`${AppsTableName}.project_uuid`, projectUuid)
        .where(`${AppsTableName}.slug`, slug)
        .select(`${AppsTableName}.app_id`, `${AppsTableName}.deleted_at`)
        .first();
    if (canonicalOwner) return canonicalOwner;

    return database(AppSlugMappingsTableName)
        .innerJoin(
            AppsTableName,
            `${AppsTableName}.app_id`,
            `${AppSlugMappingsTableName}.app_id`,
        )
        .where(`${AppSlugMappingsTableName}.project_uuid`, projectUuid)
        .where(`${AppsTableName}.project_uuid`, projectUuid)
        .where(`${AppSlugMappingsTableName}.slug`, slug)
        .select(`${AppsTableName}.app_id`, `${AppsTableName}.deleted_at`)
        .first();
};

export class AppModel {
    private readonly database: Knex;

    private readonly dataAppCodingAgent: DataAppCodingAgent;

    private readonly boltSearchService: BoltSearchService;

    constructor(args: AppModelArguments) {
        this.database = args.database;
        this.dataAppCodingAgent = args.dataAppCodingAgent ?? 'claude';
        this.boltSearchService =
            args.boltSearchService ?? new BoltSearchService();
    }

    async runInTransaction<T>(
        fn: (trx: Knex.Transaction) => Promise<T>,
    ): Promise<T> {
        return this.database.transaction(fn);
    }

    async createWithVersion(
        app: Pick<DbApp, 'project_uuid' | 'created_by_user_uuid'> &
            Partial<
                Pick<
                    DbApp,
                    | 'app_id'
                    | 'slug'
                    | 'name'
                    | 'description'
                    | 'template'
                    | 'icon'
                    | 'space_uuid'
                    | 'design_uuid'
                    | 'registry_slug'
                    | 'registry_url'
                    | 'origin_app_uuid'
                    | 'origin_app_version'
                >
            >,
        version: Pick<DbAppVersion, 'version' | 'prompt'>,
        status: AppVersionStatus,
        resources?: AppVersionResources,
        dependencies?: AppVersionDependencies,
        vizSchema?: DataAppVizSchema,
        // forceSlug (as-code upload round-trip): use app.slug verbatim and
        // fail loudly on a conflict, so re-uploads stay idempotent instead of
        // silently minting suffixed duplicates. Default: app.slug is a base
        // hint — normalized and dedupe-suffixed (duplication derives copies'
        // slugs from the source slug this way).
        opts?: {
            forceSlug?: boolean;
            registryVersion?: string;
            vizPreview?: DataAppVizPreview | null;
            // Defaults to a builder-originated thread 1.
            thread?: Pick<CreateAppThreadArgs, 'origin' | 'aiThreadUuid'>;
        },
        agentIdentity: AgentIdentityClaim | null = null,
        onVersionCreated?: OnContentVersionCreated,
        externalTrx?: Knex.Transaction,
    ): Promise<{ app: DbApp; version: DbAppVersion; thread: DbAppThread }> {
        const run = async (trx: Knex.Transaction) => {
            const appId = app.app_id ?? uuidv4();
            let slug: string;
            if (opts?.forceSlug && app.slug !== undefined) {
                // Serialize racing creates on the same (project, slug), then
                // check for a holder — including soft-deleted apps, which
                // still occupy the unique constraint.
                await acquireProjectSlugLock(trx, app.project_uuid, app.slug);
                const slugHolder = await trx(AppsTableName)
                    .where({ project_uuid: app.project_uuid, slug: app.slug })
                    .first();
                if (slugHolder) {
                    throw new AlreadyExistsError(
                        `A data app with slug "${app.slug}" already exists in this project (it may be soft-deleted). Re-run the upload to append, or restore/permanently delete the conflicting app.`,
                    );
                }
                const aliasHolder = await trx(AppSlugMappingsTableName)
                    .where({ project_uuid: app.project_uuid, slug: app.slug })
                    .first();
                if (aliasHolder) {
                    throw new AlreadyExistsError(
                        `Slug "${app.slug}" is a historical alias of a renamed data app in this project. Choose a different slug.`,
                    );
                }
                slug = app.slug;
            } else {
                const appName = app.name ?? '';
                const hasSlugName = /[a-z0-9]/i.test(appName);
                const slugSource =
                    app.slug ??
                    (hasSlugName
                        ? appName
                        : (
                              await trx.raw<{
                                  rows: Array<{ slug: string }>;
                              }>(`SELECT 'app-' || nextval(?)::text AS slug`, [
                                  AppSlugSequence,
                              ])
                          ).rows[0].slug);
                const baseSlug = generateSlug(slugSource).slice(0, 255);
                await acquireProjectSlugLock(trx, app.project_uuid, baseSlug);
                slug = await generateUniqueSlugScopedToProject(
                    trx,
                    app.project_uuid,
                    AppsTableName,
                    baseSlug,
                );
            }
            const [appRow] = await trx(AppsTableName)
                .insert({
                    ...app,
                    app_id: appId,
                    slug,
                })
                .returning('*');
            const thread = await this.insertThread(trx, {
                appUuid: appRow.app_id,
                origin: opts?.thread?.origin ?? 'builder',
                aiThreadUuid: opts?.thread?.aiThreadUuid ?? null,
                createdByUserUuid: appRow.created_by_user_uuid,
                threadNumber: 1,
            });
            const [versionRow] = await trx(AppVersionsTableName)
                .insert({
                    ...version,
                    agent_identity: agentIdentity,
                    app_id: appRow.app_id,
                    app_thread_uuid: thread.app_thread_uuid,
                    status,
                    created_by_user_uuid: appRow.created_by_user_uuid,
                    ...(resources
                        ? {
                              resources: JSON.stringify(
                                  resources,
                              ) as unknown as AppVersionResources,
                          }
                        : {}),
                    ...(dependencies
                        ? {
                              dependencies: JSON.stringify(
                                  dependencies,
                              ) as unknown as AppVersionDependencies,
                          }
                        : {}),
                    ...(vizSchema
                        ? {
                              viz_schema: JSON.stringify(
                                  vizSchema,
                              ) as unknown as DataAppVizSchema,
                          }
                        : {}),
                    registry_version: opts?.registryVersion ?? null,
                    viz_preview: opts?.vizPreview
                        ? (JSON.stringify(
                              opts.vizPreview,
                          ) as unknown as DataAppVizPreview)
                        : null,
                })
                .returning('*');
            await onVersionCreated?.(
                trx,
                versionRow.app_version_id,
                appRow.app_id,
            );

            await this.boltSearchService.index({
                projectUuid: appRow.project_uuid,
                items: [{ kind: 'data_app', uuid: appRow.app_id }],
                source: 'AppModel.createWithVersion',
                trx,
            });

            return { app: appRow, version: versionRow, thread };
        };

        return externalTrx ? run(externalTrx) : this.database.transaction(run);
    }

    private async lockApp(trx: Knex, appUuid: string): Promise<DbApp> {
        const app = await trx(AppsTableName)
            .where({ app_id: appUuid })
            .forUpdate()
            .first();
        if (!app) {
            throw new NotFoundError(`App not found: ${appUuid}`);
        }
        return app;
    }

    private async insertThread(
        trx: Knex,
        thread: CreateAppThreadArgs & { threadNumber: number },
    ): Promise<DbAppThread> {
        const [row] = await trx(AppThreadsTableName)
            .insert({
                app_id: thread.appUuid,
                thread_number: thread.threadNumber,
                origin: thread.origin,
                ai_thread_uuid: thread.aiThreadUuid,
                coding_agent: this.dataAppCodingAgent,
                created_by_user_uuid: thread.createdByUserUuid,
            })
            .returning('*');
        return row;
    }

    // Locks the app row so concurrent calls never share a thread number.
    async createThread(
        thread: CreateAppThreadArgs,
        trx?: Knex,
    ): Promise<DbAppThread> {
        return (trx ?? this.database).transaction(async (t) => {
            await this.lockApp(t, thread.appUuid);
            const max = await t(AppThreadsTableName)
                .where({ app_id: thread.appUuid })
                .max('thread_number as thread_number')
                .first<{ thread_number: number | null }>();
            return this.insertThread(t, {
                ...thread,
                threadNumber: (max?.thread_number ?? 0) + 1,
            });
        });
    }

    // Newest thread; an app written by a pod predating threads gets thread 1 here.
    async getCurrentThread(appUuid: string, trx?: Knex): Promise<DbAppThread> {
        const db = trx ?? this.database;
        const newestThread = (conn: Knex) =>
            conn(AppThreadsTableName)
                .where({ app_id: appUuid })
                .orderBy('thread_number', 'desc')
                .first();
        const current = await newestThread(db);
        if (current) return current;
        return db.transaction(async (t) => {
            const app = await this.lockApp(t, appUuid);
            const raced = await newestThread(t);
            if (raced) return raced;
            return this.insertThread(t, {
                appUuid,
                origin: 'builder',
                aiThreadUuid: null,
                createdByUserUuid: app.created_by_user_uuid,
                threadNumber: 1,
            });
        });
    }

    async findThreadByUuid(appThreadUuid: string): Promise<DbAppThread | null> {
        const row = await this.database(AppThreadsTableName)
            .where({ app_thread_uuid: appThreadUuid })
            .first();
        return row ?? null;
    }

    // Compare-and-set on the stored id so a stale writer can't clobber a newer one.
    async setThreadCodingAgentSessionId(
        appThreadUuid: string,
        args: { replacing: string | null; sessionId: string },
    ): Promise<boolean> {
        const updated = await this.database(AppThreadsTableName)
            .where({ app_thread_uuid: appThreadUuid })
            .whereRaw('coding_agent_session_id IS NOT DISTINCT FROM ?', [
                args.replacing,
            ])
            .update({ coding_agent_session_id: args.sessionId });
        return updated > 0;
    }

    // The CLI's running totals after a run on the thread's session; the next
    // run on it subtracts them to report only its own share.
    async setThreadCodingAgentSessionUsage(
        appThreadUuid: string,
        usage: DataAppCodingAgentSessionUsage,
    ): Promise<void> {
        await this.database(AppThreadsTableName)
            .where({ app_thread_uuid: appThreadUuid })
            .update({
                coding_agent_session_usage: JSON.stringify(
                    usage,
                ) as unknown as DataAppCodingAgentSessionUsage,
            });
    }

    // Joins a version's own thread and the app's thread 1 (`appIdColumn` names the app).
    private static joinVersionThreads(
        query: Knex.QueryBuilder,
        appIdColumn: string,
    ): Knex.QueryBuilder {
        return query
            .leftJoin(
                { version_thread: AppThreadsTableName },
                'version_thread.app_thread_uuid',
                `${AppVersionsTableName}.app_thread_uuid`,
            )
            .leftJoin(
                { first_thread: AppThreadsTableName },
                function firstThreadJoin() {
                    void this.on(
                        'first_thread.app_id',
                        '=',
                        appIdColumn,
                    ).andOnVal('first_thread.thread_number', '=', 1);
                },
            )
            .select(
                `${AppVersionsTableName}.*`,
                'version_thread.thread_number as version_thread_number',
                'first_thread.app_thread_uuid as first_thread_uuid',
            );
    }

    // Callers must qualify version columns in `where` clauses.
    private versionsWithThread(trx?: Knex): Knex.QueryBuilder {
        return AppModel.joinVersionThreads(
            (trx ?? this.database)(AppVersionsTableName),
            `${AppVersionsTableName}.app_id`,
        );
    }

    private async firstVersionWithThread(
        query: Knex.QueryBuilder,
    ): Promise<DbAppVersionWithThread | null> {
        const row: (DbAppVersion & ThreadJoinColumns) | undefined =
            await query.first();
        if (!row) return null;
        // An app with no thread row yet gets its thread 1 created here.
        const threadOneUuid =
            row.app_thread_uuid ??
            row.first_thread_uuid ??
            (await this.getCurrentThread(row.app_id)).app_thread_uuid;
        return resolveVersionThread(row, threadOneUuid);
    }

    /**
     * Cap on status_history entries per version. Snippet updates are
     * throttled to one per ~3s upstream, so normal builds stay well under
     * this; the cap only guards pathological runs (long retries against the
     * 55-min sandbox timeout) from growing the row without bound. Once hit,
     * new messages still update status_message but stop being recorded.
     */
    private static readonly MAX_STATUS_HISTORY_ENTRIES = 500;

    /** SQL expression appending one entry to status_history, respecting the cap. */
    private statusHistoryAppend(
        message: string,
        kind: AppVersionStatusHistoryEntryKind,
    ): DbAppVersion['status_history'] {
        return this.database.raw(
            `CASE WHEN jsonb_array_length(status_history) < ? THEN status_history || ?::jsonb ELSE status_history END`,
            [
                AppModel.MAX_STATUS_HISTORY_ENTRIES,
                JSON.stringify([
                    { message, timestamp: new Date().toISOString(), kind },
                ]),
            ],
        ) as unknown as DbAppVersion['status_history'];
    }

    /**
     * Record what the version's generation cost. Called once the pipeline
     * reaches a terminal state, on both the success and failure paths — a
     * generation that failed halfway still spent what it spent.
     *
     * Adds to any spend already recorded rather than replacing it. A version's
     * pipeline can run more than once: when a job is retried the resumed
     * `--continue` leg reports only its own usage, so overwriting would leave
     * the row showing the tail of the work instead of all of it. Accumulating
     * in SQL keeps it a single atomic statement, with no read-modify-write race
     * between concurrent legs.
     */
    async recordVersionGenerationUsage(
        appId: string,
        version: number,
        usage: DataAppGenerationUsage,
    ): Promise<void> {
        const sum = (field: keyof DataAppGenerationUsage) =>
            `COALESCE((generation_usage->>'${field}')::numeric, 0) + ?`;
        const costSql = usage.costUsd === null ? 'NULL' : sum('costUsd');
        await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .update({
                generation_usage: this.database.raw(
                    `jsonb_build_object(
                        'inputTokens', ${sum('inputTokens')},
                        'outputTokens', ${sum('outputTokens')},
                        'cacheReadInputTokens', ${sum('cacheReadInputTokens')},
                        'cacheCreationInputTokens', ${sum(
                            'cacheCreationInputTokens',
                        )},
                        'numTurns', ${sum('numTurns')},
                        'durationApiMs', ${sum('durationApiMs')},
                        'costUsd', ${costSql}
                    )`,
                    [
                        usage.inputTokens,
                        usage.outputTokens,
                        usage.cacheReadInputTokens,
                        usage.cacheCreationInputTokens,
                        usage.numTurns,
                        usage.durationApiMs,
                        ...(usage.costUsd === null ? [] : [usage.costUsd]),
                    ],
                ) as unknown as DataAppGenerationUsage,
            });
    }

    async updateVersionDataReferences(
        appId: string,
        version: number,
        dataReferences: PersistedDataAppDataReferences,
    ): Promise<void> {
        await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .update({
                data_references: JSON.stringify(
                    dataReferences,
                ) as unknown as PersistedDataAppDataReferences,
            });
    }

    /** Sets the snapshot once; later calls keep the first one. */
    async freezeVersionConsumerDataReferences(
        appId: string,
        version: number,
        dataReferences: PersistedDataAppDataReferences,
    ): Promise<void> {
        await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .whereNull('consumer_data_references')
            .update({
                consumer_data_references: JSON.stringify(
                    dataReferences,
                ) as unknown as PersistedDataAppDataReferences,
            });
    }

    async updateVersionStatus(
        appId: string,
        version: number,
        status: AppVersionStatus,
        error?: string | null,
        statusMessage?: string | null,
    ): Promise<void> {
        await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .update({
                status,
                error: error ?? null,
                status_message: statusMessage ?? null,
                status_updated_at: this.database.fn.now() as unknown as Date,
            });
    }

    /**
     * Update version status only if it is currently in progress.
     * Returns true if the update was applied, false if the version was
     * already in a terminal state (e.g. cancelled by the user).
     *
     * Stage messages for non-terminal transitions are also appended to the
     * status_history narration log. Terminal messages are not — the final
     * completion message lives in status_message and is rendered as the
     * assistant reply, not as part of the build narration.
     */
    async updateVersionStatusIfInProgress(
        appId: string,
        version: number,
        status: AppVersionStatus,
        error?: string | null,
        statusMessage?: string | null,
    ): Promise<boolean> {
        const updatedRows = await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .whereNotIn('status', [...APP_VERSION_TERMINAL_STATUSES])
            .update({
                status,
                error: error ?? null,
                status_message: statusMessage ?? null,
                ...(statusMessage && isAppVersionInProgress(status)
                    ? {
                          status_history: this.statusHistoryAppend(
                              statusMessage,
                              'stage',
                          ),
                      }
                    : {}),
                status_updated_at: this.database.fn.now() as unknown as Date,
            });
        return updatedRows > 0;
    }

    /**
     * Plain status_message setter with no in-progress guard — used by flows
     * that stamp a message on an already-terminal version (restore, promote,
     * duplicate). Build pipelines must use `recordBuildNarration` instead.
     */
    async updateStatusMessage(
        appId: string,
        version: number,
        statusMessage: string,
    ): Promise<void> {
        await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .update({
                status_message: statusMessage,
                status_updated_at: this.database.fn.now() as unknown as Date,
            });
    }

    /**
     * Record a live narration message for an in-progress build: overwrites
     * status_message and (when `kind` is non-null) appends to the
     * status_history log. `kind: null` is for transient placeholders (e.g.
     * "Thinking") that should show as the live status but aren't worth
     * keeping in the transcript. No-ops once the version reached a terminal
     * state, so a late fire-and-forget write from the generation stream
     * can't clobber the final completion message.
     */
    async recordBuildNarration(
        appId: string,
        version: number,
        statusMessage: string,
        kind: AppVersionStatusHistoryEntryKind | null,
    ): Promise<void> {
        await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .whereNotIn('status', [...APP_VERSION_TERMINAL_STATUSES])
            .update({
                status_message: statusMessage,
                ...(kind
                    ? {
                          status_history: this.statusHistoryAppend(
                              statusMessage,
                              kind,
                          ),
                      }
                    : {}),
                status_updated_at: this.database.fn.now() as unknown as Date,
            });
    }

    /**
     * Bump status_updated_at without changing any other fields, but only if
     * the version is still in progress. Used as a wall-clock heartbeat so
     * that releaseStaleLocks doesn't force-release a healthy job whose
     * current stage has gone quiet (e.g. Claude composing a single large
     * Write tool call). Returns true if the row was bumped.
     */
    async touchVersionIfInProgress(
        appId: string,
        version: number,
    ): Promise<boolean> {
        const updatedRows = await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .whereNotIn('status', [...APP_VERSION_TERMINAL_STATUSES])
            .update({
                status_updated_at: this.database.fn.now() as unknown as Date,
            });
        return updatedRows > 0;
    }

    async getVersionStatus(
        appId: string,
        version: number,
    ): Promise<AppVersionStatus> {
        const row = await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .select('status')
            .first();
        if (!row) {
            throw new NotFoundError(
                `App version not found: ${appId} v${version}`,
            );
        }
        return row.status;
    }

    async getApp(
        appId: string,
        projectUuid: string,
    ): Promise<AppWithOrgAndPin> {
        const row = await this.findApp(appId, projectUuid);
        if (!row) {
            throw new NotFoundError(`App not found: ${appId}`);
        }
        return row;
    }

    /**
     * Shared joins/select for the app + its organization + its pinned-list
     * placement, underlying `findApp`, `findAppBySlug`, and
     * `findAppByUuidOrSlug`. Callers add their own where-clauses.
     */
    private appWithOrgAndPinQuery() {
        return this.database(AppsTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_uuid`,
                `${AppsTableName}.project_uuid`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .leftJoin(
                PinnedAppTableName,
                `${PinnedAppTableName}.app_uuid`,
                `${AppsTableName}.app_id`,
            )
            .select<AppWithOrgAndPin[]>(
                `${AppsTableName}.*`,
                `${OrganizationTableName}.organization_uuid`,
                `${PinnedAppTableName}.pinned_list_uuid`,
                `${PinnedAppTableName}.order as pinned_list_order`,
            );
    }

    async findAppByUuid(appId: string): Promise<
        | (DbApp & {
              organization_uuid: string;
          })
        | undefined
    > {
        return this.database(AppsTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_uuid`,
                `${AppsTableName}.project_uuid`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .where(`${AppsTableName}.app_id`, appId)
            .whereNull(`${AppsTableName}.deleted_at`)
            .select<
                (DbApp & {
                    organization_uuid: string;
                })[]
            >(
                `${AppsTableName}.*`,
                `${OrganizationTableName}.organization_uuid`,
            )
            .first();
    }

    async findApp(
        appId: string,
        projectUuid: string,
    ): Promise<AppWithOrgAndPin | undefined> {
        return this.appWithOrgAndPinQuery()
            .where(`${AppsTableName}.app_id`, appId)
            .andWhere(`${AppsTableName}.project_uuid`, projectUuid)
            .whereNull(`${AppsTableName}.deleted_at`)
            .first();
    }

    async findAppBySlug(
        projectUuid: string,
        slug: string,
    ): Promise<AppWithOrgAndPin | undefined> {
        const canonical = await this.appWithOrgAndPinQuery()
            .where(`${AppsTableName}.slug`, slug)
            .andWhere(`${AppsTableName}.project_uuid`, projectUuid)
            .whereNull(`${AppsTableName}.deleted_at`)
            .first();
        if (canonical) return canonical;

        // Historical alias left behind by a rename: old links and stale
        // as-code checkouts keep resolving to the renamed app.
        return this.findAppByAliasSlug(projectUuid, slug);
    }

    async hasAppSlug(projectUuid: string, slug: string): Promise<boolean> {
        const app = await this.database(AppsTableName)
            .select('app_id')
            .where({ project_uuid: projectUuid, slug })
            .first();
        if (app !== undefined) return true;
        const alias = await this.database(AppSlugMappingsTableName)
            .select('app_id')
            .where({ project_uuid: projectUuid, slug })
            .first();
        return alias !== undefined;
    }

    /** Batch slug→uuid resolution for content-as-code dashboard tiles. */
    async findAppsBySlugs(
        projectUuid: string,
        slugs: string[],
        options: { dataAppVizsFilter?: DataAppVizsFilter } = {},
    ): Promise<Pick<DbApp, 'app_id' | 'slug'>[]> {
        if (slugs.length === 0) return [];
        const query = this.database(AppsTableName)
            .select('app_id', 'slug')
            .where('project_uuid', projectUuid)
            .whereIn('slug', slugs)
            .whereNull('deleted_at');
        AppModel.applyDataAppVizsFilter(query, options.dataAppVizsFilter);
        const canonicalRows: Pick<DbApp, 'app_id' | 'slug'>[] = await query;

        // Historical aliases: return the queried alias as `slug` so callers'
        // slug-keyed maps resolve references written before a rename.
        const unmatched = slugs.filter(
            (slug) => !canonicalRows.some((row) => row.slug === slug),
        );
        if (unmatched.length === 0) return canonicalRows;
        const aliasQuery = this.database(AppSlugMappingsTableName)
            .innerJoin(
                AppsTableName,
                `${AppsTableName}.app_id`,
                `${AppSlugMappingsTableName}.app_id`,
            )
            .select(
                `${AppsTableName}.app_id`,
                `${AppSlugMappingsTableName}.slug`,
            )
            .where(`${AppSlugMappingsTableName}.project_uuid`, projectUuid)
            .where(`${AppsTableName}.project_uuid`, projectUuid)
            .whereIn(`${AppSlugMappingsTableName}.slug`, unmatched)
            .whereNull(`${AppsTableName}.deleted_at`);
        AppModel.applyDataAppVizsFilter(aliasQuery, options.dataAppVizsFilter);
        const aliasRows: Pick<DbApp, 'app_id' | 'slug'>[] = await aliasQuery;
        return [...canonicalRows, ...aliasRows];
    }

    /** Batch uuid filter, for legacy content-as-code tiles that predate app slugs. */
    async findAppsByUuids(
        projectUuid: string,
        appUuids: string[],
        options: { dataAppVizsFilter?: DataAppVizsFilter } = {},
    ): Promise<Pick<DbApp, 'app_id' | 'slug'>[]> {
        if (appUuids.length === 0) return [];
        const query = this.database(AppsTableName)
            .select('app_id', 'slug')
            .where('project_uuid', projectUuid)
            .whereIn('app_id', appUuids)
            .whereNull('deleted_at');
        AppModel.applyDataAppVizsFilter(query, options.dataAppVizsFilter);
        return query;
    }

    /**
     * Resolve an app by uuid or slug. A value that parses as a UUID may
     * still be a slug (slugs aren't guaranteed non-uuid-shaped), so
     * uuid-shaped input matches either column; non-uuid input matches slug
     * only. Mirrors `DashboardModel.getByIdOrSlug`'s resolution.
     */
    async findAppByUuidOrSlug(
        projectUuid: string,
        appUuidOrSlug: string,
    ): Promise<AppWithOrgAndPin | undefined> {
        const query = this.appWithOrgAndPinQuery()
            .andWhere(`${AppsTableName}.project_uuid`, projectUuid)
            .whereNull(`${AppsTableName}.deleted_at`);
        if (isValidUuid(appUuidOrSlug)) {
            void query.where((builder) => {
                void builder
                    .where(`${AppsTableName}.app_id`, appUuidOrSlug)
                    .orWhere(`${AppsTableName}.slug`, appUuidOrSlug);
            });
        } else {
            void query.where(`${AppsTableName}.slug`, appUuidOrSlug);
        }
        const direct = await query.first();
        if (direct) return direct;

        // Historical alias left behind by a rename: old slug links keep
        // resolving to the renamed app.
        return this.findAppByAliasSlug(projectUuid, appUuidOrSlug);
    }

    private async findAppByAliasSlug(
        projectUuid: string,
        slug: string,
    ): Promise<AppWithOrgAndPin | undefined> {
        const alias = await this.database(AppSlugMappingsTableName)
            .select('app_id')
            .where({ project_uuid: projectUuid, slug })
            .first();
        if (!alias) return undefined;
        return this.appWithOrgAndPinQuery()
            .where(`${AppsTableName}.app_id`, alias.app_id)
            .andWhere(`${AppsTableName}.project_uuid`, projectUuid)
            .whereNull(`${AppsTableName}.deleted_at`)
            .first();
    }

    async renameSlug(
        {
            projectUuid,
            appUuid,
            from,
            to,
        }: {
            projectUuid: string;
            appUuid: string;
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

            const sourceOwner = await getAppSlugOwner(trx, projectUuid, from);
            if (
                !sourceOwner ||
                sourceOwner.deleted_at ||
                sourceOwner.app_id !== appUuid
            ) {
                throw new NotFoundError(`Data app slug "${from}" not found`);
            }

            const app = await trx(AppsTableName)
                .where(`${AppsTableName}.project_uuid`, projectUuid)
                .where(`${AppsTableName}.app_id`, appUuid)
                .whereNull(`${AppsTableName}.deleted_at`)
                .select(`${AppsTableName}.slug`)
                .first();
            if (!app) {
                throw new NotFoundError(`Data app slug "${from}" not found`);
            }

            if (app.slug === to) {
                return;
            }

            if (app.slug !== from) {
                throw new ConflictError(
                    `Data app slug "${from}" is a historical alias. Use the current slug "${app.slug}" as the source`,
                );
            }

            const targetOwner = await getAppSlugOwner(trx, projectUuid, to);
            if (targetOwner && targetOwner.app_id !== appUuid) {
                throw new ConflictError(
                    `Data app slug "${to}" is already in use in this project`,
                );
            }

            const targetIsAlias = targetOwner !== undefined;
            if (targetIsAlias) {
                await trx(AppSlugMappingsTableName)
                    .where('project_uuid', projectUuid)
                    .where('app_id', appUuid)
                    .where('slug', to)
                    .delete();
            }

            if (app.slug.length <= MAX_SLUG_ALIAS_LENGTH) {
                await trx(AppSlugMappingsTableName).insert({
                    project_uuid: projectUuid,
                    app_id: appUuid,
                    slug: app.slug,
                });
            }

            const updated = await trx(AppsTableName)
                .where('project_uuid', projectUuid)
                .where('app_id', appUuid)
                .where('slug', app.slug)
                .whereNull('deleted_at')
                .update({ slug: to });
            if (updated !== 1) {
                throw new ConflictError(
                    `Data app slug "${app.slug}" changed while it was being renamed`,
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
            items: [{ kind: 'data_app', uuid: appUuid }],
            source: 'AppModel.renameSlug',
            trx: transaction,
        });
    }

    async getAppByUuidOrSlug(
        projectUuid: string,
        appUuidOrSlug: string,
    ): Promise<AppWithOrgAndPin> {
        const row = await this.findAppByUuidOrSlug(projectUuid, appUuidOrSlug);
        if (!row) {
            throw new NotFoundError(`App not found: ${appUuidOrSlug}`);
        }
        return row;
    }

    /** Versions that declared custom dependencies, newest first. */
    async getVersionsWithDependencies(
        appId: string,
    ): Promise<Pick<DbAppVersion, 'version' | 'dependencies'>[]> {
        return this.database(AppVersionsTableName)
            .select('version', 'dependencies')
            .where('app_id', appId)
            .whereNotNull('dependencies')
            .orderBy('version', 'desc');
    }

    async getVersion(
        appId: string,
        version: number,
    ): Promise<DbAppVersionWithThread | null> {
        return this.firstVersionWithThread(
            this.versionsWithThread().where({
                [`${AppVersionsTableName}.app_id`]: appId,
                [`${AppVersionsTableName}.version`]: version,
            }),
        );
    }

    async getLatestVersion(
        appId: string,
        trx?: Knex,
    ): Promise<DbAppVersionWithThread | null> {
        return this.firstVersionWithThread(
            this.versionsWithThread(trx)
                .where(`${AppVersionsTableName}.app_id`, appId)
                .orderBy(`${AppVersionsTableName}.version`, 'desc'),
        );
    }

    async countVersions(appId: string): Promise<number> {
        const [row] = await this.database(AppVersionsTableName)
            .where({ app_id: appId })
            .count<{ count: string }[]>({ count: '*' });
        return parseInt(row.count, 10);
    }

    /** null when the creator's user row is gone (hard-deleted user). */
    async findAppCreator(appId: string): Promise<{
        userUuid: string;
        firstName: string;
        lastName: string;
    } | null> {
        const row = await this.database(AppsTableName)
            .innerJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${AppsTableName}.created_by_user_uuid`,
            )
            .where(`${AppsTableName}.app_id`, appId)
            .select({
                userUuid: `${UserTableName}.user_uuid`,
                firstName: `${UserTableName}.first_name`,
                lastName: `${UserTableName}.last_name`,
            })
            .first();
        return row ?? null;
    }

    async getLatestReadyVersion(
        appId: string,
    ): Promise<DbAppVersionWithThread | null> {
        return this.firstVersionWithThread(
            this.versionsWithThread()
                .where({
                    [`${AppVersionsTableName}.app_id`]: appId,
                    [`${AppVersionsTableName}.status`]: 'ready',
                })
                .orderBy(`${AppVersionsTableName}.version`, 'desc'),
        );
    }

    async hasAnyVersionThumbnail(appId: string): Promise<boolean> {
        const row = await this.database(AppVersionsTableName)
            .where({ app_id: appId })
            .whereNotNull('thumbnail_captured_at')
            .first('app_version_id');
        return row !== undefined;
    }

    /**
     * Records that a version has a manual thumbnail; returns false when the
     * version does not exist.
     */
    async setVersionThumbnail(
        appId: string,
        version: number,
    ): Promise<boolean> {
        const updatedRows = await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .update({
                thumbnail_captured_at:
                    this.database.fn.now() as unknown as Date,
                thumbnail_is_manual: true,
            });
        return updatedRows > 0;
    }

    async clearVersionThumbnail(appId: string, version: number): Promise<void> {
        await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .update({
                thumbnail_captured_at: null,
                thumbnail_is_manual: null,
            });
    }

    async getLatestRenderableDataAppVizVersion(
        appId: string,
    ): Promise<DbAppVersionWithThread | null> {
        return this.firstVersionWithThread(
            this.versionsWithThread()
                .where({
                    [`${AppVersionsTableName}.app_id`]: appId,
                    [`${AppVersionsTableName}.status`]: 'ready',
                })
                .whereNotNull(`${AppVersionsTableName}.viz_schema`)
                .orderBy(`${AppVersionsTableName}.version`, 'desc'),
        );
    }

    /**
     * Whether any version between the latest ready version and `beforeVersion`
     * (both exclusive) was cancelled by the user. The persistent Claude session
     * of a resumed sandbox still ends with a cancelled instruction until a
     * later generation supersedes it, so the pipeline uses this to decide
     * whether to disavow that instruction in the next prompt.
     */
    async hasCancelledVersionSinceLastReady(
        appId: string,
        beforeVersion: number,
    ): Promise<boolean> {
        const lastReady = await this.database(AppVersionsTableName)
            .where({ app_id: appId, status: 'ready' })
            .max('version as version')
            .first<{ version: number | null }>();
        const cancelled = await this.database(AppVersionsTableName)
            .where({
                app_id: appId,
                status: 'error',
                error: APP_VERSION_CANCELLED_BY_USER,
            })
            .andWhere('version', '>', lastReady?.version ?? 0)
            .andWhere('version', '<', beforeVersion)
            .select('version')
            .first();
        return cancelled !== undefined;
    }

    // Thread 1 predates threads, so its legacy versions carry a null thread uuid.
    private versionsInThread(thread: {
        app_id: string;
        app_thread_uuid: string;
        thread_number: number;
    }) {
        return this.database(AppVersionsTableName)
            .where('app_id', thread.app_id)
            .andWhere((q) => {
                void q.where('app_thread_uuid', thread.app_thread_uuid);
                if (thread.thread_number === 1) {
                    void q.orWhereNull('app_thread_uuid');
                }
            });
    }

    // Newest terminal version before `beforeVersion` in the same thread; the
    // compaction trigger's input. Thread-scoped so a cleared context starts clean.
    async findPreviousFinishedVersionInThread(
        appThreadUuid: string,
        beforeVersion: number,
    ): Promise<{
        version: number;
        generationUsage: DataAppGenerationUsage | null;
    } | null> {
        const thread = await this.findThreadByUuid(appThreadUuid);
        if (!thread) return null;
        const row = await this.versionsInThread(thread)
            .whereIn('status', [...APP_VERSION_TERMINAL_STATUSES])
            .andWhere('version', '<', beforeVersion)
            .orderBy('version', 'desc')
            .select('version', 'generation_usage')
            .first();
        if (!row) return null;
        return { version: row.version, generationUsage: row.generation_usage };
    }

    // Whether a version other than `excludeVersion` ran the agent in this thread.
    // Thread 1 predates narration, so any other version counts there.
    async threadHasVersionThatReachedCodingAgent(
        appThreadUuid: string,
        excludeVersion: number | null,
    ): Promise<boolean> {
        const thread = await this.findThreadByUuid(appThreadUuid);
        if (!thread) return false;
        const isThreadOne = thread.thread_number === 1;
        const row = await this.versionsInThread(thread)
            .modify((q) => {
                if (excludeVersion !== null) {
                    void q.whereNot('version', excludeVersion);
                }
                if (!isThreadOne) {
                    void q.whereRaw(
                        `(status_history @> '[{"kind":"thinking"}]'::jsonb OR status_history @> '[{"kind":"tool"}]'::jsonb)`,
                    );
                }
            })
            .select('version')
            .first();
        return row !== undefined;
    }

    async appImageExists(appId: string, imageId: string): Promise<boolean> {
        const row = await this.database(AppVersionsTableName)
            .where('app_id', appId)
            .whereRaw(`resources->'images' @> ?::jsonb`, [
                JSON.stringify([{ imageId }]),
            ])
            .select(this.database.raw('1'))
            .first();
        return !!row;
    }

    /** Appends to the app's current thread unless `appThreadUuid` is given. */
    async createVersion(
        appId: string,
        version: Pick<DbAppVersion, 'version' | 'prompt'>,
        status: AppVersionStatus,
        createdByUserUuid: string,
        resources?: AppVersionResources,
        dependencies?: AppVersionDependencies,
        vizSchema?: DataAppVizSchema,
        opts?: {
            registryVersion?: string;
            appThreadUuid?: string;
            vizPreview?: DataAppVizPreview | null;
        },
        agentIdentity: AgentIdentityClaim | null = null,
        trx?: Knex,
    ): Promise<DbAppVersion> {
        const db = trx ?? this.database;
        const appThreadUuid =
            opts?.appThreadUuid ??
            (await this.getCurrentThread(appId, trx)).app_thread_uuid;
        const [row] = await db(AppVersionsTableName)
            .insert({
                ...version,
                agent_identity: agentIdentity,
                app_id: appId,
                app_thread_uuid: appThreadUuid,
                status,
                created_by_user_uuid: createdByUserUuid,
                registry_version: opts?.registryVersion ?? null,
                viz_preview: opts?.vizPreview
                    ? (JSON.stringify(
                          opts.vizPreview,
                      ) as unknown as DataAppVizPreview)
                    : null,
                ...(resources
                    ? {
                          resources: JSON.stringify(
                              resources,
                          ) as unknown as AppVersionResources,
                      }
                    : {}),
                ...(dependencies
                    ? {
                          dependencies: JSON.stringify(
                              dependencies,
                          ) as unknown as AppVersionDependencies,
                      }
                    : {}),
                ...(vizSchema
                    ? {
                          viz_schema: JSON.stringify(
                              vizSchema,
                          ) as unknown as DataAppVizSchema,
                      }
                    : {}),
            })
            .returning('*');
        return row;
    }

    async getAppWithVersions(
        appId: string,
        projectUuid: string,
        opts: { beforeVersion?: number; limit?: number } = {},
    ): Promise<{
        name: string;
        description: string;
        icon: string | null;
        addAnalysisDismissedAt: Date | null;
        createdByUserUuid: string;
        organizationUuid: string;
        spaceUuid: string | null;
        spaceName: string | null;
        template: DbApp['template'];
        pinnedListUuid: string | null;
        pinnedListOrder: number | null;
        slug: string;
        viewsCount: number;
        currentThread: DbAppThread;
        versions: (DbAppVersionWithThread & {
            created_by_user_first_name: string | null;
            created_by_user_last_name: string | null;
        })[];
        hasMore: boolean;
        registrySlug: string | null;
    }> {
        const limit = opts.limit ?? 20;
        const currentThread = await this.getCurrentThread(appId);
        const query = this.database(AppsTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_uuid`,
                `${AppsTableName}.project_uuid`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .leftJoin(
                AppVersionsTableName,
                `${AppsTableName}.app_id`,
                `${AppVersionsTableName}.app_id`,
            )
            // LEFT JOIN: surfaces the version author's display name to the
            // chat UI. We don't filter `is_internal` / `is_active` because
            // service accounts cannot create app versions today; if a row's
            // user is hard-deleted the join misses and the service layer
            // collapses `createdByUser` to null.
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${AppVersionsTableName}.created_by_user_uuid`,
            )
            .modify((q) =>
                AppModel.joinVersionThreads(q, `${AppsTableName}.app_id`),
            )
            .leftJoin(
                PinnedAppTableName,
                `${PinnedAppTableName}.app_uuid`,
                `${AppsTableName}.app_id`,
            )
            .leftJoin(SpaceTableName, function spaceJoin() {
                void this.on(
                    `${SpaceTableName}.space_uuid`,
                    '=',
                    `${AppsTableName}.space_uuid`,
                ).andOnNull(`${SpaceTableName}.deleted_at`);
            })
            .where(`${AppsTableName}.app_id`, appId)
            .andWhere(`${AppsTableName}.project_uuid`, projectUuid)
            .whereNull(`${AppsTableName}.deleted_at`)
            .select(
                `${AppsTableName}.name`,
                `${AppsTableName}.description`,
                `${AppsTableName}.icon`,
                `${AppsTableName}.add_analysis_dismissed_at`,
                // Aliased: `app_versions.*` already has the version author's uuid.
                `${AppsTableName}.created_by_user_uuid as app_created_by_user_uuid`,
                `${AppsTableName}.space_uuid`,
                `${SpaceTableName}.name as space_name`,
                `${AppsTableName}.template`,
                `${AppsTableName}.slug`,
                `${AppsTableName}.views_count`,
                `${AppsTableName}.registry_slug`,
                `${OrganizationTableName}.organization_uuid`,
                `${PinnedAppTableName}.pinned_list_uuid`,
                `${PinnedAppTableName}.order as pinned_list_order`,
                `${UserTableName}.first_name as created_by_user_first_name`,
                `${UserTableName}.last_name as created_by_user_last_name`,
            )
            .orderBy(`${AppVersionsTableName}.version`, 'desc')
            .limit(limit + 1);

        if (opts.beforeVersion !== undefined) {
            void query.where(
                `${AppVersionsTableName}.version`,
                '<',
                opts.beforeVersion,
            );
        }

        const rows: ((DbAppVersion | Record<string, null>) &
            ThreadJoinColumns & {
                name: string;
                description: string;
                icon: string | null;
                add_analysis_dismissed_at: Date | null;
                app_created_by_user_uuid: string;
                space_uuid: string | null;
                space_name: string | null;
                template: DbApp['template'];
                slug: string;
                views_count: number;
                registry_slug: string | null;
                organization_uuid: string;
                pinned_list_uuid: string | null;
                pinned_list_order: number | null;
                created_by_user_first_name: string | null;
                created_by_user_last_name: string | null;
            })[] = await query;

        // Left join: if app doesn't exist, zero rows → 404
        if (rows.length === 0) {
            throw new NotFoundError(`App not found: ${appId}`);
        }

        // App-level fields come from every row (same values); grab from first
        const {
            name,
            description,
            icon,
            add_analysis_dismissed_at: addAnalysisDismissedAt,
            app_created_by_user_uuid: createdByUserUuid,
            space_uuid: spaceUuid,
            space_name: spaceName,
            template,
            slug,
            views_count: viewsCount,
            registry_slug: registrySlug,
            organization_uuid: organizationUuid,
            pinned_list_uuid: pinnedListUuid,
            pinned_list_order: pinnedListOrder,
        } = rows[0];

        // If app exists but no versions match, we get one row with all nulls
        const versions = rows.filter(
            (
                r,
            ): r is DbAppVersion &
                ThreadJoinColumns & {
                    name: string;
                    description: string;
                    icon: string | null;
                    add_analysis_dismissed_at: Date | null;
                    app_created_by_user_uuid: string;
                    space_uuid: string | null;
                    space_name: string | null;
                    template: DbApp['template'];
                    slug: string;
                    views_count: number;
                    registry_slug: string | null;
                    organization_uuid: string;
                    pinned_list_uuid: string | null;
                    pinned_list_order: number | null;
                    created_by_user_first_name: string | null;
                    created_by_user_last_name: string | null;
                } => r.version !== null,
        );
        const hasMore = versions.length > limit;
        return {
            name,
            description,
            icon,
            addAnalysisDismissedAt,
            createdByUserUuid,
            organizationUuid,
            spaceUuid,
            spaceName,
            template,
            slug,
            viewsCount,
            pinnedListUuid,
            pinnedListOrder,
            currentThread,
            // getCurrentThread above created thread 1 if it was missing.
            versions: versions.slice(0, limit).map((v) => ({
                ...resolveVersionThread(v, currentThread.app_thread_uuid),
                agent_identity: normalizeAgentIdentityClaim(v.agent_identity),
            })),
            hasMore,
            registrySlug,
        };
    }

    async updateApp(
        appId: string,
        projectUuid: string,
        update: Partial<Pick<DbApp, 'name' | 'description' | 'icon'>>,
    ): Promise<DbApp> {
        const [row] = await this.database(AppsTableName)
            .where({ app_id: appId, project_uuid: projectUuid })
            .whereNull('deleted_at')
            .update(update)
            .returning('*');
        if (!row) {
            throw new NotFoundError(`App not found: ${appId}`);
        }

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'data_app', uuid: appId }],
            source: 'AppModel.updateApp',
        });

        return row;
    }

    /** Idempotent: re-dismissing refreshes the timestamp, which is harmless. */
    async dismissAddAnalysisOffer(
        appId: string,
        projectUuid: string,
    ): Promise<void> {
        const count = await this.database(AppsTableName)
            .where({ app_id: appId, project_uuid: projectUuid })
            .whereNull('deleted_at')
            .update({ add_analysis_dismissed_at: new Date() });
        if (count === 0) {
            throw new NotFoundError(`App not found: ${appId}`);
        }
    }

    async updateDesignUuid(
        appId: string,
        projectUuid: string,
        designUuid: string | null,
    ): Promise<DbApp> {
        const [row] = await this.database(AppsTableName)
            .where({ app_id: appId, project_uuid: projectUuid })
            .whereNull('deleted_at')
            .update({ design_uuid: designUuid })
            .returning('*');
        if (!row) {
            throw new NotFoundError(`App not found: ${appId}`);
        }
        return row;
    }

    /**
     * Record that a preview app has been promoted into a production app. The
     * link lives on the preview (source) row so one production app can be the
     * upstream of many preview apps. Setting it is idempotent — re-promoting
     * the same preview app just rewrites the same value.
     */
    async setUpstreamAppUuid(
        appId: string,
        upstreamAppUuid: string,
        trx?: Knex,
    ): Promise<void> {
        const db = trx ?? this.database;
        await db(AppsTableName)
            .where({ app_id: appId })
            .update({ upstream_app_uuid: upstreamAppUuid });
    }

    /**
     * Narrows an apps query by template: 'exclude' drops custom chart types
     * (data_app_viz), 'only' keeps just them. NULL templates ("Custom" and
     * pre-template apps) count as data apps.
     */
    static applyDataAppVizsFilter(
        query: Knex.QueryBuilder,
        dataAppVizsFilter: DataAppVizsFilter | undefined,
    ): void {
        if (dataAppVizsFilter === 'exclude') {
            void query.where((templateFilter) => {
                void templateFilter
                    .whereNot(
                        `${AppsTableName}.template`,
                        DATA_APP_VIZ_TEMPLATE,
                    )
                    .orWhereNull(`${AppsTableName}.template`);
            });
        } else if (dataAppVizsFilter === 'only') {
            void query.where(
                `${AppsTableName}.template`,
                DATA_APP_VIZ_TEMPLATE,
            );
        }
    }

    /**
     * List every non-deleted app in a project. Used by preview duplication to
     * mirror the upstream project's apps into a freshly created preview
     * (unfiltered), and by the project apps listing endpoint (filtered).
     */
    async listAppsByProject(
        projectUuid: string,
        options: { dataAppVizsFilter?: DataAppVizsFilter } = {},
    ): Promise<DbApp[]> {
        const query = this.database(AppsTableName)
            .where({ project_uuid: projectUuid })
            .whereNull('deleted_at')
            .select('*');
        AppModel.applyDataAppVizsFilter(query, options.dataAppVizsFilter);
        return query;
    }

    // Derived table of each app's latest ready version number, for joining the
    // latest ready version's schema onto a data app viz.
    private latestReadyVersions() {
        return this.database(AppVersionsTableName)
            .select('app_id')
            .max({ version: 'version' })
            .where('status', 'ready')
            .groupBy('app_id')
            .as('lrv');
    }

    private joinLatestReadyVersion(
        query: Knex.QueryBuilder,
    ): Knex.QueryBuilder {
        return query
            .leftJoin(
                this.latestReadyVersions(),
                `${AppsTableName}.app_id`,
                'lrv.app_id',
            )
            .leftJoin(AppVersionsTableName, function joinVersion() {
                this.on(
                    `${AppsTableName}.app_id`,
                    `${AppVersionsTableName}.app_id`,
                ).andOn('lrv.version', `${AppVersionsTableName}.version`);
            });
    }

    async findAppsForValidation(
        projectUuid: string,
    ): Promise<
        Array<
            Pick<DbApp, 'app_id' | 'name'> &
                Pick<DbAppVersion, 'data_references'>
        >
    > {
        const query = this.joinLatestReadyVersion(this.database(AppsTableName))
            .where(`${AppsTableName}.project_uuid`, projectUuid)
            .whereNull(`${AppsTableName}.deleted_at`)
            .whereNotNull(`${AppVersionsTableName}.app_version_id`)
            .select(
                `${AppsTableName}.app_id`,
                `${AppsTableName}.name`,
                `${AppVersionsTableName}.data_references`,
            );
        // Chart types don't run queries of their own (fields arrive via the
        // host chart's binding), so validating them as data apps would only
        // report a broken viz as a broken *app*.
        AppModel.applyDataAppVizsFilter(query, 'exclude');
        return query;
    }

    /**
     * A page of the project's bindable data app vizs — only those whose latest
     * ready version has generated a schema, so pagination counts are exact.
     */
    async listDataAppVisualizations(
        projectUuid: string,
        paginateArgs?: KnexPaginateArgs,
        search?: string,
        sort: DataAppVizListSort = DEFAULT_DATA_APP_VIZ_LIST_SORT,
    ): Promise<KnexPaginatedData<DbDataAppVizWithLatestReadyVersion[]>> {
        const query = this.joinLatestReadyVersion(this.database(AppsTableName))
            .where({
                [`${AppsTableName}.project_uuid`]: projectUuid,
                [`${AppsTableName}.template`]: DATA_APP_VIZ_TEMPLATE,
            })
            .whereNull(`${AppsTableName}.deleted_at`)
            .whereNotNull(`${AppVersionsTableName}.viz_schema`)
            .select<DbDataAppVizWithLatestReadyVersion[]>(
                `${AppsTableName}.*`,
                `${AppVersionsTableName}.viz_schema`,
                this.database.ref('lrv.version').as('latest_ready_version'),
            );
        const sortColumn: Record<DataAppVizListSort['sortBy'], string> = {
            createdAt: 'created_at',
            name: 'name',
        };
        // Trailing app_id keeps the order stable when the sort column has
        // ties, so paginated results don't skip or repeat rows.
        void query.orderBy([
            {
                column: `${AppsTableName}.${sortColumn[sort.sortBy]}`,
                order: sort.sortDirection,
            },
            { column: `${AppsTableName}.app_id`, order: 'asc' },
        ]);
        if (search) {
            void query.whereRaw(
                getFullTextSearchFilterSql({
                    database: this.database,
                    searchVectorColumn: `${AppsTableName}.search_vector`,
                    searchQuery: search,
                }),
            );
        }
        return KnexPaginate.paginate(query, paginateArgs);
    }

    /** Registry-installed apps in the project, with their latest ready registry version. */
    async listRegistryInstalledApps(projectUuid: string): Promise<
        Array<{
            app_id: string;
            slug: string;
            registry_slug: string;
            latest_ready_registry_version: string | null;
            created_by_user_uuid: string | null;
        }>
    > {
        return this.joinLatestReadyVersion(this.database(AppsTableName))
            .where(`${AppsTableName}.project_uuid`, projectUuid)
            .whereNotNull(`${AppsTableName}.registry_slug`)
            .whereNull(`${AppsTableName}.deleted_at`)
            .orderBy(`${AppsTableName}.created_at`)
            .select<
                Array<{
                    app_id: string;
                    slug: string;
                    registry_slug: string;
                    latest_ready_registry_version: string | null;
                    created_by_user_uuid: string | null;
                }>
            >(
                `${AppsTableName}.app_id`,
                `${AppsTableName}.slug`,
                `${AppsTableName}.registry_slug`,
                `${AppsTableName}.created_by_user_uuid`,
                this.database
                    .ref(`${AppVersionsTableName}.registry_version`)
                    .as('latest_ready_registry_version'),
            );
    }

    /**
     * Newest soft-deleted registry install of this slug in the project — the
     * revive target when the chart type is reinstalled from the library.
     * Shaped like a `listRegistryInstalledApps` row.
     */
    async findNewestDeletedRegistryApp(
        projectUuid: string,
        registrySlug: string,
    ): Promise<
        | {
              app_id: string;
              slug: string;
              registry_slug: string;
              latest_ready_registry_version: string | null;
              created_by_user_uuid: string | null;
          }
        | undefined
    > {
        return this.joinLatestReadyVersion(this.database(AppsTableName))
            .where(`${AppsTableName}.project_uuid`, projectUuid)
            .andWhere(`${AppsTableName}.registry_slug`, registrySlug)
            .whereNotNull(`${AppsTableName}.deleted_at`)
            .orderBy(`${AppsTableName}.deleted_at`, 'desc')
            .select<
                Array<{
                    app_id: string;
                    slug: string;
                    registry_slug: string;
                    latest_ready_registry_version: string | null;
                    created_by_user_uuid: string | null;
                }>
            >(
                `${AppsTableName}.app_id`,
                `${AppsTableName}.slug`,
                `${AppsTableName}.registry_slug`,
                `${AppsTableName}.created_by_user_uuid`,
                this.database
                    .ref(`${AppVersionsTableName}.registry_version`)
                    .as('latest_ready_registry_version'),
            )
            .first();
    }

    /**
     * A single data app viz by its project-scoped slug, with its latest ready
     * schema. Undefined when the slug is not a schema-bearing data app viz.
     */
    async findDataAppVisualizationBySlug(
        projectUuid: string,
        slug: string,
    ): Promise<DbDataAppVizWithLatestReadyVersion | undefined> {
        return this.joinLatestReadyVersion(this.database(AppsTableName))
            .where({
                [`${AppsTableName}.project_uuid`]: projectUuid,
                [`${AppsTableName}.template`]: DATA_APP_VIZ_TEMPLATE,
                [`${AppsTableName}.slug`]: slug,
            })
            .whereNull(`${AppsTableName}.deleted_at`)
            .whereNotNull(`${AppVersionsTableName}.viz_schema`)
            .select<DbDataAppVizWithLatestReadyVersion[]>(
                `${AppsTableName}.*`,
                `${AppVersionsTableName}.viz_schema`,
                this.database.ref('lrv.version').as('latest_ready_version'),
            )
            .first();
    }

    /**
     * Fetch a single data app viz by id, with its organization uuid (for the
     * view permission check) and latest schema. Undefined when the id is not a
     * data app viz in this project.
     */
    async findVisualizationApp(
        dataAppVizUuid: string,
        projectUuid: string,
    ): Promise<
        | (DbApp & {
              organization_uuid: string;
              viz_schema: DataAppVizSchema | null;
          })
        | undefined
    > {
        return this.joinLatestReadyVersion(this.database(AppsTableName))
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_uuid`,
                `${AppsTableName}.project_uuid`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .where(`${AppsTableName}.app_id`, dataAppVizUuid)
            .andWhere(`${AppsTableName}.project_uuid`, projectUuid)
            .andWhere(`${AppsTableName}.template`, DATA_APP_VIZ_TEMPLATE)
            .whereNull(`${AppsTableName}.deleted_at`)
            .select<
                (DbApp & {
                    organization_uuid: string;
                    viz_schema: DataAppVizSchema | null;
                })[]
            >(
                `${AppsTableName}.*`,
                `${OrganizationTableName}.organization_uuid`,
                `${AppVersionsTableName}.viz_schema`,
            )
            .first();
    }

    // Persist the schema generated for a data app viz on its version row.
    async setSchema(
        appId: string,
        version: number,
        schema: DataAppVizSchema,
    ): Promise<void> {
        await this.database(AppVersionsTableName)
            .where({ app_id: appId, version })
            .update({
                viz_schema: JSON.stringify(
                    schema,
                ) as unknown as DataAppVizSchema,
            });
    }

    /**
     * Repoint a preview project's data-app dashboard tiles from the source
     * (upstream) apps they were copied with onto the preview's own duplicated
     * apps. The update is scoped to dashboards living in the preview project so
     * the upstream project's tiles — which carry the same `app_uuid` — are
     * never touched.
     */
    async remapPreviewDashboardTileApps(
        previewProjectUuid: string,
        mappings: { sourceAppUuid: string; previewAppUuid: string }[],
    ): Promise<void> {
        if (mappings.length === 0) {
            return;
        }
        const previewVersionIds = this.database(DashboardVersionsTableName)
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
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, previewProjectUuid)
            .select(`${DashboardVersionsTableName}.dashboard_version_id`);

        /* eslint-disable no-await-in-loop */
        for (const { sourceAppUuid, previewAppUuid } of mappings) {
            await this.database(DashboardTileDataAppsTableName)
                .where('app_uuid', sourceAppUuid)
                .whereIn('dashboard_version_id', previewVersionIds.clone())
                .update({ app_uuid: previewAppUuid });
        }
        /* eslint-enable no-await-in-loop */
    }

    /**
     * Repoint a preview project's DATA_APP_VIZ chart configs from the source
     * (upstream) chart types they were copied with onto the preview's own
     * duplicated ones. Covers both space charts and dashboard-scoped charts;
     * scoped to the preview project so upstream charts — which carry the same
     * dataAppVizUuid — are never touched.
     */
    async remapPreviewChartVizBindings(
        previewProjectUuid: string,
        mappings: PreviewChartVizBindingMapping[],
    ): Promise<void> {
        if (mappings.length === 0) {
            return;
        }
        const spaceChartIds = this.database(SavedChartsTableName)
            .innerJoin(
                SpaceTableName,
                `${SpaceTableName}.space_id`,
                `${SavedChartsTableName}.space_id`,
            )
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, previewProjectUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .select(`${SavedChartsTableName}.saved_query_id`);
        const dashboardChartIds = this.database(SavedChartsTableName)
            .innerJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_uuid`,
                `${SavedChartsTableName}.dashboard_uuid`,
            )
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
            .where(`${ProjectTableName}.project_uuid`, previewProjectUuid)
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .select(`${SavedChartsTableName}.saved_query_id`);
        const [spaceCharts, dashboardCharts] = await Promise.all([
            spaceChartIds,
            dashboardChartIds,
        ]);
        const previewChartIds = [
            ...new Set(
                [...spaceCharts, ...dashboardCharts].map(
                    (row) => row.saved_query_id,
                ),
            ),
        ];
        if (previewChartIds.length === 0) {
            return;
        }

        // Narrow by the indexed chart id first: chart_type and chart_config
        // are unindexed, so filtering the whole table on them is a full scan.
        const candidates = await this.database(SavedChartVersionsTableName)
            .select<
                {
                    saved_queries_version_id: number;
                    source_app_uuid: string | null;
                }[]
            >(
                'saved_queries_version_id',
                this.database.raw(
                    `chart_config->>'dataAppVizUuid' as source_app_uuid`,
                ),
            )
            .whereRaw('?? = ANY(?::int[])', ['saved_query_id', previewChartIds])
            .where('chart_type', ChartType.DATA_APP_VIZ);
        const versionIdsBySourceApp = candidates.reduce<Map<string, number[]>>(
            (acc, { saved_queries_version_id, source_app_uuid }) => {
                if (source_app_uuid === null) {
                    return acc;
                }
                const ids = acc.get(source_app_uuid) ?? [];
                ids.push(saved_queries_version_id);
                acc.set(source_app_uuid, ids);
                return acc;
            },
            new Map(),
        );

        /* eslint-disable no-await-in-loop */
        for (const {
            sourceAppUuid,
            previewAppUuid,
            previewAppVersion,
        } of mappings) {
            const versionIds = versionIdsBySourceApp.get(sourceAppUuid);
            if (versionIds) {
                await this.database(SavedChartVersionsTableName)
                    .whereRaw('?? = ANY(?::int[])', [
                        'saved_queries_version_id',
                        versionIds,
                    ])
                    .update({
                        chart_config: this.database.raw(
                            `jsonb_set(
                                jsonb_set(chart_config, '{dataAppVizUuid}', to_jsonb(?::text)),
                                '{dataAppVizVersion}',
                                to_jsonb(?::integer),
                                true
                            )`,
                            [previewAppUuid, previewAppVersion],
                        ) as unknown as ChartConfig['config'],
                    });
            }
        }
        /* eslint-enable no-await-in-loop */
    }

    /**
     * Sync the metadata of an existing production app from its preview source
     * during a follow-up promotion. Only touches the fields promotion owns —
     * versions are appended separately, the link and ownership stay put.
     */
    async syncPromotedApp(
        appId: string,
        update: Pick<
            DbApp,
            'name' | 'description' | 'icon' | 'space_uuid' | 'design_uuid'
        >,
        trx?: Knex,
    ): Promise<DbApp> {
        const db = trx ?? this.database;
        const [row] = await db(AppsTableName)
            .where({ app_id: appId })
            .whereNull('deleted_at')
            .update(update)
            .returning('*');
        if (!row) {
            throw new NotFoundError(`App not found: ${appId}`);
        }

        await this.boltSearchService.index({
            projectUuid: row.project_uuid,
            items: [{ kind: 'data_app', uuid: appId }],
            source: 'AppModel.syncPromotedApp',
            trx,
        });

        return row;
    }

    /**
     * Atomically set auto-generated metadata for fields that are still unset.
     * When the generated name wins the race, replace the temporary app-N slug
     * with a unique slug derived from that name.
     */
    async setMetadataIfUnset(
        appId: string,
        projectUuid: string,
        metadata: { name: string; description: string; icon?: string | null },
    ): Promise<DbApp> {
        return this.database.transaction(async (trx) => {
            const app = await trx(AppsTableName)
                .where({ app_id: appId, project_uuid: projectUuid })
                .whereNull('deleted_at')
                .forUpdate()
                .first();
            if (!app) {
                throw new NotFoundError(`App not found: ${appId}`);
            }

            const update: Partial<
                Pick<DbApp, 'name' | 'description' | 'slug' | 'icon'>
            > = {
                description: trx.raw(
                    `CASE WHEN ${AppsTableName}.description = '' THEN ? ELSE ${AppsTableName}.description END`,
                    [metadata.description],
                ) as unknown as string,
            };

            // An icon the author already chose is never overwritten.
            if (metadata.icon !== undefined && app.icon === null) {
                update.icon = metadata.icon;
            }

            if (app.name === '') {
                const baseSlug = generateSlug(metadata.name).slice(0, 255);
                let { slug } = app;
                if (baseSlug !== app.slug) {
                    await acquireProjectSlugLock(trx, projectUuid, baseSlug);
                    slug = await generateUniqueSlugScopedToProject(
                        trx,
                        projectUuid,
                        AppsTableName,
                        baseSlug,
                    );
                }
                update.name = metadata.name;
                update.slug = slug;
            }

            const [row] = await trx(AppsTableName)
                .where({ app_id: appId, project_uuid: projectUuid })
                .whereNull('deleted_at')
                .update(update)
                .returning('*');
            if (!row) {
                throw new NotFoundError(`App not found: ${appId}`);
            }

            await this.boltSearchService.index({
                projectUuid,
                items: [{ kind: 'data_app', uuid: appId }],
                source: 'AppModel.setMetadataIfUnset',
                trx,
            });

            return row;
        });
    }

    async moveToSpace(
        {
            appId,
            projectUuid,
            targetSpaceUuid,
        }: {
            appId: string;
            projectUuid: string;
            targetSpaceUuid: string;
        },
        { tx = this.database }: { tx?: Knex } = {},
    ): Promise<void> {
        const space = await tx(SpaceTableName)
            .select(`${SpaceTableName}.space_uuid`)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${SpaceTableName}.space_uuid`, targetSpaceUuid)
            .andWhere(`${ProjectTableName}.project_uuid`, projectUuid)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .first();
        if (!space) {
            throw new NotFoundError('Space not found');
        }

        const updated = await tx(AppsTableName)
            .where({ app_id: appId, project_uuid: projectUuid })
            .whereNull('deleted_at')
            .update({ space_uuid: targetSpaceUuid });
        if (updated === 0) {
            throw new NotFoundError(`App not found: ${appId}`);
        }

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'data_app', uuid: appId }],
            source: 'AppModel.moveToSpace',
            trx: tx,
        });
    }

    async listMyApps(
        userUuid: string,
        paginateArgs?: KnexPaginateArgs,
        options: {
            excludePreviewProjects?: boolean;
            projectUuids?: string[];
            search?: string;
            sortBy?: MyAppsSortBy;
        } = {},
    ): Promise<
        KnexPaginatedData<
            {
                app: DbApp;
                projectName: string;
                spaceName: string | null;
                lastVersion: Pick<DbAppVersion, 'version' | 'status'> | null;
            }[]
        >
    > {
        const latestVersions = this.database(AppVersionsTableName)
            .select('app_id')
            .max('version as version')
            .groupBy('app_id')
            .as('lv');

        const query = this.database(AppsTableName)
            .leftJoin(latestVersions, `${AppsTableName}.app_id`, 'lv.app_id')
            .leftJoin(AppVersionsTableName, function joinVersions() {
                this.on(
                    `${AppsTableName}.app_id`,
                    `${AppVersionsTableName}.app_id`,
                ).andOn('lv.version', `${AppVersionsTableName}.version`);
            })
            .innerJoin(
                ProjectTableName,
                `${AppsTableName}.project_uuid`,
                `${ProjectTableName}.project_uuid`,
            )
            .leftJoin(SpaceTableName, function joinSpaces() {
                this.on(
                    `${AppsTableName}.space_uuid`,
                    `${SpaceTableName}.space_uuid`,
                ).andOnNull(`${SpaceTableName}.deleted_at`);
            })
            .where(`${AppsTableName}.created_by_user_uuid`, userUuid)
            .whereNull(`${AppsTableName}.deleted_at`)
            // Vizs (custom chart types) are not offered on app surfaces.
            .modify((queryBuilder) => {
                AppModel.applyDataAppVizsFilter(queryBuilder, 'exclude');
            })
            .modify((queryBuilder) => {
                if (options.excludePreviewProjects ?? true) {
                    void queryBuilder.whereNot(
                        `${ProjectTableName}.project_type`,
                        ProjectType.PREVIEW,
                    );
                }

                if (options.projectUuids?.length) {
                    void queryBuilder.whereIn(
                        `${AppsTableName}.project_uuid`,
                        options.projectUuids,
                    );
                }

                const search = options.search?.trim();
                if (search) {
                    void queryBuilder.where((searchQueryBuilder) => {
                        void searchQueryBuilder
                            .whereILike(`${AppsTableName}.name`, `%${search}%`)
                            .orWhereILike(
                                `${ProjectTableName}.name`,
                                `%${search}%`,
                            )
                            .orWhereILike(
                                `${SpaceTableName}.name`,
                                `%${search}%`,
                            );
                    });
                }
            })
            .select(
                `${AppsTableName}.*`,
                `${ProjectTableName}.name as project_name`,
                `${SpaceTableName}.name as space_name`,
                `${AppVersionsTableName}.version as last_version`,
                `${AppVersionsTableName}.status as last_version_status`,
            );

        if (options.sortBy === 'latestActivity') {
            void query.orderByRaw('COALESCE(??, ??, ??) DESC', [
                `${AppVersionsTableName}.status_updated_at`,
                `${AppVersionsTableName}.created_at`,
                `${AppsTableName}.created_at`,
            ]);
        } else {
            void query.orderBy(`${AppsTableName}.created_at`, 'desc');
        }
        void query.orderBy(`${AppsTableName}.app_id`, 'asc');

        const result = await KnexPaginate.paginate(query, paginateArgs);

        type RowWithVersion = DbApp & {
            project_name: string;
            space_name: string | null;
            last_version: number | null;
            last_version_status: string | null;
        };

        const rows = result.data as unknown as RowWithVersion[];

        return {
            data: rows.map(
                ({
                    project_name,
                    space_name,
                    last_version,
                    last_version_status,
                    ...app
                }) => ({
                    app,
                    projectName: project_name,
                    spaceName: space_name,
                    lastVersion: last_version
                        ? {
                              version: last_version,
                              status: last_version_status as AppVersionStatus,
                          }
                        : null,
                }),
            ),
            pagination: result.pagination,
        };
    }

    /**
     * A page of every data app generation across the organization, newest
     * first. One row per `app_versions` row, so it covers new apps, iterations,
     * and failed generations alike.
     *
     * Deliberately does NOT filter `apps.deleted_at`: this is an audit trail,
     * and deleting an app must not erase the record of who generated what.
     */
    async getOrganizationActivity(
        organizationUuid: string,
        paginateArgs?: KnexPaginateArgs,
        filters?: DataAppActivityFilters,
    ): Promise<KnexPaginatedData<DbAppActivityRow[]>> {
        const query = this.database(AppVersionsTableName)
            .innerJoin(
                AppsTableName,
                `${AppsTableName}.app_id`,
                `${AppVersionsTableName}.app_id`,
            )
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_uuid`,
                `${AppsTableName}.project_uuid`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            // LEFT JOIN so a hard-deleted author doesn't drop their generations
            // from the log; the service collapses the missing row to null.
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${AppVersionsTableName}.created_by_user_uuid`,
            )
            .where(
                `${OrganizationTableName}.organization_uuid`,
                organizationUuid,
            )
            .modify((queryBuilder) => {
                if (filters?.projectUuids?.length) {
                    void queryBuilder.whereIn(
                        `${AppsTableName}.project_uuid`,
                        filters.projectUuids,
                    );
                }
                if (filters?.userUuids?.length) {
                    void queryBuilder.whereIn(
                        `${AppVersionsTableName}.created_by_user_uuid`,
                        filters.userUuids,
                    );
                }
                if (filters?.models?.length) {
                    const { models } = filters;
                    void queryBuilder.whereRaw(
                        `COALESCE(${AppVersionsTableName}.resources->>'codexModel', ${AppVersionsTableName}.resources->>'claudeModel', ?) IN (${models
                            .map(() => '?')
                            .join(', ')})`,
                        [DEFAULT_DATA_APP_CLAUDE_MODEL, ...models],
                    );
                }
                if (filters?.dateFrom) {
                    void queryBuilder.where(
                        `${AppVersionsTableName}.created_at`,
                        '>=',
                        filters.dateFrom,
                    );
                }
                if (filters?.dateTo) {
                    void queryBuilder.where(
                        `${AppVersionsTableName}.created_at`,
                        '<=',
                        filters.dateTo,
                    );
                }
                AppModel.applyDataAppVizsFilter(
                    queryBuilder,
                    filters?.dataAppVizsFilter,
                );
            })
            .select<DbAppActivityRow[]>(
                `${AppVersionsTableName}.app_id`,
                `${AppVersionsTableName}.version`,
                `${AppVersionsTableName}.prompt`,
                `${AppVersionsTableName}.status`,
                `${AppVersionsTableName}.resources`,
                `${AppVersionsTableName}.generation_usage`,
                `${AppVersionsTableName}.created_at`,
                `${AppVersionsTableName}.created_by_user_uuid`,
                `${AppsTableName}.name as app_name`,
                `${AppsTableName}.template as app_template`,
                `${AppsTableName}.deleted_at as app_deleted_at`,
                `${AppsTableName}.project_uuid`,
                `${ProjectTableName}.name as project_name`,
                `${UserTableName}.first_name as created_by_user_first_name`,
                `${UserTableName}.last_name as created_by_user_last_name`,
            )
            // app_id/version tie-break keeps pagination stable when two
            // generations share a timestamp.
            .orderBy([
                { column: `${AppVersionsTableName}.created_at`, order: 'desc' },
                { column: `${AppVersionsTableName}.app_id`, order: 'asc' },
                { column: `${AppVersionsTableName}.version`, order: 'desc' },
            ]);

        return KnexPaginate.paginate(query, paginateArgs);
    }

    async softDelete(
        appId: string,
        projectUuid: string,
        deletedByUserUuid: string,
    ): Promise<void> {
        const updated = await this.database(AppsTableName)
            .where({ app_id: appId, project_uuid: projectUuid })
            .whereNull('deleted_at')
            .update({
                deleted_at: this.database.fn.now() as unknown as Date,
                deleted_by_user_uuid: deletedByUserUuid,
            });
        if (updated === 0) {
            throw new NotFoundError(`App not found: ${appId}`);
        }
    }

    async permanentDelete(appId: string, projectUuid: string): Promise<void> {
        // app_versions rows cascade via FK (ON DELETE CASCADE).
        const deleted = await this.database(AppsTableName)
            .where({ app_id: appId, project_uuid: projectUuid })
            .delete();
        if (deleted === 0) {
            throw new NotFoundError(`App not found: ${appId}`);
        }

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'data_app', uuid: appId }],
            source: 'AppModel.permanentDelete',
        });
    }

    /**
     * Fetch an app regardless of soft-delete state. Used by restore and by
     * cascading permanent-delete (where the app row is already soft-deleted
     * from a prior cascade step).
     */
    async getAppIncludingDeleted(
        appId: string,
        projectUuid: string,
    ): Promise<DbApp & { organization_uuid: string }> {
        const row = await this.database(AppsTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_uuid`,
                `${AppsTableName}.project_uuid`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .where(`${AppsTableName}.app_id`, appId)
            .andWhere(`${AppsTableName}.project_uuid`, projectUuid)
            .select<(DbApp & { organization_uuid: string })[]>(
                `${AppsTableName}.*`,
                `${OrganizationTableName}.organization_uuid`,
            )
            .first();
        if (!row) {
            throw new NotFoundError(`App not found: ${appId}`);
        }
        return row;
    }

    async restore(appId: string, projectUuid: string): Promise<void> {
        const updated = await this.database(AppsTableName)
            .where({ app_id: appId, project_uuid: projectUuid })
            .whereNotNull('deleted_at')
            .update({
                deleted_at: null,
                deleted_by_user_uuid: null,
            });
        if (updated === 0) {
            throw new NotFoundError(`Deleted app not found: ${appId}`);
        }
    }

    async updateSandboxUuid(
        appId: string,
        sandboxUuid: string | null,
    ): Promise<void> {
        await this.database(AppsTableName)
            .where({ app_id: appId })
            .update({ sandbox_id: sandboxUuid });
    }

    /** Nulls `sandbox_id` only while it still points at `sandboxUuid`, so a concurrent prompt's new sandbox is not unlinked. */
    async clearSandboxUuidIfCurrent(
        appId: string,
        sandboxUuid: string,
    ): Promise<void> {
        await this.database(AppsTableName)
            .where({ app_id: appId, sandbox_id: sandboxUuid })
            .update({ sandbox_id: null });
    }

    /**
     * Returns candidate dashboard UUIDs whose latest version contains a tile
     * referencing `appUuid`. Old versions are intentionally ignored.
     */
    async findDashboardsContainingApp(
        appUuid: string,
        projectUuid: string,
        dashboardUuids: string[],
    ): Promise<string[]> {
        if (dashboardUuids.length === 0) return [];

        const latestVersionsCte = 'latest_dashboard_versions';
        const rows = await this.database
            .with(latestVersionsCte, (qb) => {
                void qb
                    .select({
                        dashboard_uuid: `${DashboardsTableName}.dashboard_uuid`,
                        dashboard_version_id: this.database.raw(
                            `MAX(${DashboardVersionsTableName}.dashboard_version_id)`,
                        ),
                    })
                    .from(DashboardsTableName)
                    .innerJoin(SpaceTableName, function joinSpaces() {
                        this.on(
                            `${DashboardsTableName}.space_id`,
                            '=',
                            `${SpaceTableName}.space_id`,
                        ).andOnNull(`${SpaceTableName}.deleted_at`);
                    })
                    .innerJoin(
                        ProjectTableName,
                        `${SpaceTableName}.project_id`,
                        `${ProjectTableName}.project_id`,
                    )
                    .innerJoin(
                        DashboardVersionsTableName,
                        `${DashboardsTableName}.dashboard_id`,
                        `${DashboardVersionsTableName}.dashboard_id`,
                    )
                    .where(`${ProjectTableName}.project_uuid`, projectUuid)
                    .whereIn(
                        `${DashboardsTableName}.dashboard_uuid`,
                        dashboardUuids,
                    )
                    .whereNull(`${DashboardsTableName}.deleted_at`)
                    .groupBy(`${DashboardsTableName}.dashboard_uuid`);
            })
            .select<{ dashboard_uuid: string }[]>(
                `${latestVersionsCte}.dashboard_uuid`,
            )
            .distinct()
            .from(latestVersionsCte)
            .innerJoin(
                DashboardTilesTableName,
                `${DashboardTilesTableName}.dashboard_version_id`,
                `${latestVersionsCte}.dashboard_version_id`,
            )
            .innerJoin(DashboardTileDataAppsTableName, function joinTiles() {
                this.on(
                    `${DashboardTileDataAppsTableName}.dashboard_tile_uuid`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_tile_uuid`,
                ).andOn(
                    `${DashboardTileDataAppsTableName}.dashboard_version_id`,
                    '=',
                    `${DashboardTilesTableName}.dashboard_version_id`,
                );
            })
            .where(`${DashboardTileDataAppsTableName}.app_uuid`, appUuid);

        return rows.map((r) => r.dashboard_uuid);
    }

    /**
     * Release graphile locks on appGeneratePipeline jobs whose corresponding
     * app_version has not advanced within `threshold` — the previous worker
     * is presumed dead. Released jobs are picked up on the next poll and
     * resumed from their last completed stage.
     *
     * Returns the number of jobs released.
     */
    async releaseStaleLocks(
        terminalStatuses: readonly string[],
        threshold: string,
    ): Promise<number> {
        const result = await this.database.raw<{ rowCount: number }>(
            `UPDATE graphile_worker.jobs j
             SET locked_at = NULL, locked_by = NULL, run_at = now()
             FROM app_versions v
             WHERE j.task_identifier = 'appGeneratePipeline'
               AND j.locked_at IS NOT NULL
               AND v.app_id = (j.payload->>'appUuid')::uuid
               AND v.version = (j.payload->>'version')::int
               AND v.status <> ALL(?::text[])
               AND v.status_updated_at < now() - ?::interval`,
            [[...terminalStatuses], threshold],
        );
        return result.rowCount ?? 0;
    }

    /**
     * Error out `pending` versions that have sat past `threshold` with no
     * live graphile job behind them. A version only reaches `pending`
     * legitimately for the milliseconds between its insert and its job's
     * insert; anything older with no job (or only an exhausted one) was
     * orphaned by a failed request and would otherwise hold a build slot
     * forever. A job is live when it is locked by a worker or has attempts
     * remaining: graphile-worker bumps `attempts` at lock time, so a job on
     * its final attempt has attempts == max_attempts while it runs. Queued-
     * but-waiting builds have a live job and are left alone.
     */
    async failOrphanedPendingVersions(threshold: string): Promise<number> {
        const result = await this.database.raw<{ rowCount: number }>(
            `UPDATE app_versions v
             SET status = 'error',
                 error = ?,
                 status_message = ?,
                 status_updated_at = now()
             WHERE v.status = 'pending'
               AND COALESCE(v.status_updated_at, v.created_at) < now() - ?::interval
               AND NOT EXISTS (
                   SELECT 1
                   FROM graphile_worker.jobs j
                   WHERE j.task_identifier IN ('appGeneratePipeline', 'appBuildFromSource')
                     AND (j.locked_at IS NOT NULL OR j.attempts < j.max_attempts)
                     AND (j.payload->>'appUuid')::uuid = v.app_id
                     AND (j.payload->>'version')::int = v.version
               )`,
            [
                'No build job was queued for this version; released by the stale-version sweep.',
                'Build never started',
                threshold,
            ],
        );
        return result.rowCount ?? 0;
    }

    async countInProgressVersionsForProject(
        projectUuid: string,
    ): Promise<number> {
        const [row] = await this.database(AppVersionsTableName)
            .join(
                AppsTableName,
                `${AppsTableName}.app_id`,
                `${AppVersionsTableName}.app_id`,
            )
            .where(`${AppsTableName}.project_uuid`, projectUuid)
            .whereNull(`${AppsTableName}.deleted_at`)
            .whereNotIn('status', [...APP_VERSION_TERMINAL_STATUSES])
            .count<{ count: string }[]>({ count: '*' });
        return parseInt(row.count, 10);
    }
}
