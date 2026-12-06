import {
    ApiConnectorType,
    NotFoundError,
    sleep,
    type ApiSourceSchemaScan,
    type ExternalConnectionApiSource,
    type ExternalConnectionApiUsage,
    type LiveSourceAccessRule,
    type LiveSourceCatalogChange,
    type LiveSourceModelChange,
    type LiveSourceModelChangeSource,
    type LiveSourceRateLimitSettings,
    type LiveSourceRefresh,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { UserTableName } from '../../database/entities/users';
import {
    pauseBetweenBatchesMs,
    type RetentionCleanupOptions,
    type RetentionCleanupResult,
} from '../../models/retentionCleanup';
import {
    type LiveSourceExploreEdits,
    type LiveSourceFieldEdits,
} from '../../services/QuerySourceService/live/explores/fields';
import {
    parseLiveSourceFieldState,
    type LiveSourceFieldState,
    type LiveSourceScan,
} from '../../services/QuerySourceService/live/explores/source';
import {
    parseLiveSourceStoredModels,
    type LiveSourceStoredModel,
    type LiveSourceStoredModels,
} from '../../services/QuerySourceService/live/explores/stored';
import {
    ApiSourceCallsTableName,
    ApiSourceRateBucketsTableName,
    ApiSourceRatePacingTableName,
    ApiSourceRateSlotsTableName,
    ExternalConnectionsTableName,
    type ApiSourceCallsTable,
} from '../database/entities/externalConnections';
import { LiveSourceModelChangesTableName } from '../database/entities/liveSourceModelChanges';
import { LiveSourceRefreshesTableName } from '../database/entities/liveSourceRefreshes';
import {
    parseApiSource,
    readLiveSourceAccessRule,
    readSourceDetails,
    readSourceName,
} from './liveSourceSettings';

type LiveSourceModelArguments = {
    database: Knex;
};

const apiSourceSchemaScanSchema = z.discriminatedUnion('status', [
    z.object({ status: z.literal('pending'), requestedAt: z.coerce.date() }),
    z.object({
        status: z.literal('ready'),
        scannedAt: z.coerce.date(),
        windowDays: z.number(),
        events: z.array(z.object({ name: z.string(), count: z.number() })),
        eventsTruncated: z.boolean(),
        propertyKeys: z.array(z.string()).nullable(),
    }),
    z.object({
        status: z.literal('failed'),
        scannedAt: z.coerce.date(),
        error: z.string(),
    }),
]);

export const API_SOURCE_SCHEMA_SCAN_TIMEOUT_MS = 5 * 60 * 1000;
// Leaves room for queue wait; a scan pending longer lost its worker
const STALE_PENDING_SCAN_MS = 3 * API_SOURCE_SCHEMA_SCAN_TIMEOUT_MS;

export const parseApiSourceSchemaScan = (
    value: unknown,
    now: Date = new Date(),
): ApiSourceSchemaScan | null => {
    if (value === null) return null;
    const parsed = apiSourceSchemaScanSchema.safeParse(value);
    if (!parsed.success) return null;
    const scan = parsed.data;
    if (
        scan.status === 'pending' &&
        now.getTime() - scan.requestedAt.getTime() > STALE_PENDING_SCAN_MS
    ) {
        return {
            status: 'failed',
            scannedAt: scan.requestedAt,
            error: 'The schema scan did not finish',
        };
    }
    return scan;
};

/**
 * What a source stored of its explores, saved together: its last Refresh,
 * the names the core gave, and the field and explore edits.
 */
export type LiveSourceEdits = {
    scan: LiveSourceScan | null;
    fields: LiveSourceFieldEdits;
    explores: LiveSourceExploreEdits;
};

/** A deleted live source, kept so a new one can reattach to its name. */
export type DeletedLiveSource = {
    externalConnectionUuid: string;
    name: string;
    deletedAt: Date;
    origin: string;
    apiSource: ExternalConnectionApiSource;
    sourceName: string | null;
    fieldEdits: LiveSourceFieldEdits;
    exploreEdits: LiveSourceExploreEdits;
    /** Its last scan, so the explores it added are known by name. */
    scan: LiveSourceScan | null;
    legacy: LiveSourceFieldState['legacy'];
    aiHint: string | null;
    targetLabel: string | null;
    accessRule: LiveSourceAccessRule | null;
    tags: string[];
};

// Whole milliseconds, so a refund can match the window it read back exactly.
const WINDOW_START = `date_trunc('milliseconds', now())`;
// Whether a bucket's window has closed, in the bucket upsert's terms.
const WINDOW_CLOSED = `b.window_started_at + :windowMs * interval '1 millisecond' <= now()`;

export type ApiSourceRateBucketLimit = {
    id: string;
    windowMs: number;
    capacity: number;
};

/** The window a call was charged in, so a refund hits that window only. */
export type ApiSourceRateWindow = { bucketId: string; windowStartedAt: Date };

/** `used` counts the window's calls, this one included. */
export type ApiSourceRateChargedWindow = ApiSourceRateWindow & {
    used: number;
};

export type ApiSourceRateCharge =
    | { charged: true; now: Date; windows: ApiSourceRateChargedWindow[] }
    | {
          charged: false;
          now: Date;
          bucketId: string;
          used: number;
          resumesAt: Date;
          /** The integration asked to slow down, rather than the bucket being full. */
          isHeldByVendor: boolean;
      };

export type ApiSourceRateTurn = { booked: boolean; turnAt: Date; now: Date };

/** A limit key's stored rate-limit state, as of the DB's `now`. */
export type ApiSourceRateUsageSnapshot = {
    now: Date;
    buckets: {
        bucketId: string;
        used: number;
        windowStartedAt: Date;
        limitedUntil: Date | null;
    }[];
    /** Slots held by calls still in flight. */
    runningCalls: number;
};

type FullBucketRow = {
    used: number;
    window_started_at: Date;
    limited_until: Date | null;
    now: Date;
};

/** Why a bucket refused a call, and when it takes calls again. */
const toBucketRefusal = (
    bucket: ApiSourceRateBucketLimit,
    row: FullBucketRow | undefined,
): Extract<ApiSourceRateCharge, { charged: false }> => {
    const now = row?.now ?? new Date();
    const windowEndsAt =
        (row?.window_started_at ?? now).getTime() + bucket.windowMs;
    const isFull =
        (row?.used ?? bucket.capacity) >= bucket.capacity &&
        windowEndsAt > now.getTime();
    const limitedUntil =
        row?.limited_until && row.limited_until > now
            ? row.limited_until.getTime()
            : null;
    return {
        charged: false,
        now,
        bucketId: bucket.id,
        used: row?.used ?? bucket.capacity,
        resumesAt: new Date(
            Math.max(isFull ? windowEndsAt : now.getTime(), limitedUntil ?? 0),
        ),
        isHeldByVendor: limitedUntil !== null,
    };
};
type QueuedTurnRow = { next_call_at: Date; now: Date };

/** Rolls back a charge that a full bucket refused. */
class BucketFull extends Error {
    constructor(
        readonly refusal: Extract<ApiSourceRateCharge, { charged: false }>,
    ) {
        super('Rate-limit bucket is full');
    }
}

/**
 * Owns all DB access for live sources: their names, settings, edits, models,
 * refreshes, rate-limit state, call log and schema scans.
 */
export class LiveSourceModel {
    private readonly database: Knex;

    constructor(args: LiveSourceModelArguments) {
        this.database = args.database;
    }

    /**
     * Gives a live source the first candidate no other source of the project
     * holds, once; a name already set is kept. Deleted sources keep holding
     * theirs, so charts on them can't start reading another target. The
     * project lock makes two sources named at the same time pick different
     * names. Null when every candidate is held.
     */
    async claimLiveSourceName(
        projectUuid: string,
        uuid: string,
        candidates: string[],
    ): Promise<string | null> {
        return this.database.transaction(async (trx) => {
            await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [
                `live_source_name:${projectUuid}`,
            ]);
            const rows = await trx(ExternalConnectionsTableName)
                .select('external_connection_uuid', 'api_source')
                .where('project_uuid', projectUuid)
                .whereNotNull('api_source');
            const current = rows.find(
                (row) => row.external_connection_uuid === uuid,
            );
            const currentName = readSourceName(current?.api_source);
            if (currentName) {
                return currentName;
            }
            const held = new Set(
                rows.flatMap((row) => {
                    const name = readSourceName(row.api_source);
                    return name ? [name] : [];
                }),
            );
            const sourceName =
                candidates.find((candidate) => !held.has(candidate)) ?? null;
            if (sourceName) {
                await trx(ExternalConnectionsTableName)
                    .where('external_connection_uuid', uuid)
                    .update({
                        api_source: trx.raw(
                            `jsonb_set(api_source, '{sourceName}', to_jsonb(?::text))`,
                            [sourceName],
                        ) as unknown as string,
                    });
            }
            return sourceName;
        });
    }

    /** Every explore prefix held in the project, by active or deleted sources. */
    async listHeldLiveSourceNames(
        projectUuid: string,
        exceptUuid: string | null,
    ): Promise<Set<string>> {
        const rows = await this.database(ExternalConnectionsTableName)
            .select('external_connection_uuid', 'api_source')
            .where('project_uuid', projectUuid)
            .whereNotNull('api_source');
        return new Set(
            rows.flatMap((row) => {
                const name = readSourceName(row.api_source);
                return name && row.external_connection_uuid !== exceptUuid
                    ? [name]
                    : [];
            }),
        );
    }

    /**
     * Moves a deleted source's name, and its field and explore edits when it
     * has any, to a new source. False when another active source holds the
     * name.
     */
    async reattachLiveSourceName(
        projectUuid: string,
        uuid: string,
        sourceName: string,
        fieldEdits: LiveSourceFieldEdits,
        exploreEdits: LiveSourceExploreEdits = {},
    ): Promise<boolean> {
        return this.database.transaction(async (trx) => {
            await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [
                `live_source_name:${projectUuid}`,
            ]);
            const rows = await trx(ExternalConnectionsTableName)
                .select('external_connection_uuid', 'api_source')
                .where('project_uuid', projectUuid)
                .whereNull('deleted_at')
                .whereNotNull('api_source');
            const isHeld = rows.some(
                (row) =>
                    row.external_connection_uuid !== uuid &&
                    readSourceName(row.api_source) === sourceName,
            );
            if (isHeld) {
                return false;
            }
            const withName = trx.raw(
                `jsonb_set(api_source, '{sourceName}', to_jsonb(?::text))`,
                [sourceName],
            );
            const withFields =
                Object.keys(fieldEdits).length > 0
                    ? trx.raw(`jsonb_set(?, '{fields}', ?::jsonb)`, [
                          withName,
                          JSON.stringify(fieldEdits),
                      ])
                    : withName;
            const withExplores =
                Object.keys(exploreEdits).length > 0
                    ? trx.raw(`jsonb_set(?, '{explores}', ?::jsonb)`, [
                          withFields,
                          JSON.stringify(exploreEdits),
                      ])
                    : withFields;
            await trx(ExternalConnectionsTableName)
                .where('external_connection_uuid', uuid)
                .update({
                    api_source: withExplores as unknown as string,
                });
            return true;
        });
    }

    /** Stores the name the connection picker showed for the source's target. */
    async saveLiveSourceTargetLabel(
        uuid: string,
        targetLabel: string,
    ): Promise<void> {
        await this.database(ExternalConnectionsTableName)
            .where('external_connection_uuid', uuid)
            .update({
                api_source: this.database.raw(
                    `api_source || jsonb_build_object('targetLabel', ?::text)`,
                    [targetLabel],
                ) as unknown as string,
            });
    }

    /** Gives a source a deleted twin's details, keeping any it already has. */
    async restoreLiveSourceDetails(
        uuid: string,
        details: {
            aiHint: string | null;
            targetLabel: string | null;
            accessRule: LiveSourceAccessRule | null;
            tags: string[];
        },
    ): Promise<void> {
        await this.database(ExternalConnectionsTableName)
            .where('external_connection_uuid', uuid)
            .update({
                api_source: this.database.raw(
                    `jsonb_strip_nulls(jsonb_build_object('aiHint', ?::text, 'targetLabel', ?::text, 'access', ?::jsonb, 'tags', ?::jsonb)) || api_source`,
                    [
                        details.aiHint,
                        details.targetLabel,
                        details.accessRule
                            ? JSON.stringify(details.accessRule)
                            : null,
                        details.tags.length
                            ? JSON.stringify(details.tags)
                            : null,
                    ],
                ) as unknown as string,
            });
    }

    /** Null lets everyone in the project query the source again. */
    async setLiveSourceAccessRule(
        uuid: string,
        rule: LiveSourceAccessRule | null,
    ): Promise<void> {
        await this.database(ExternalConnectionsTableName)
            .where('external_connection_uuid', uuid)
            .whereNotNull('api_source')
            .update({
                api_source: (rule
                    ? this.database.raw(
                          `jsonb_set(api_source, '{access}', ?::jsonb)`,
                          [JSON.stringify(rule)],
                      )
                    : this.database.raw(
                          `api_source - 'access'`,
                      )) as unknown as string,
            });
    }

    /** Null puts the source back on its integration's freshness window. */
    async setLiveSourceCacheTtl(
        uuid: string,
        ttlSeconds: number | null,
    ): Promise<void> {
        await this.database(ExternalConnectionsTableName)
            .where('external_connection_uuid', uuid)
            .whereNotNull('api_source')
            .update({
                api_source: this.database.raw(
                    `jsonb_set(api_source, '{cache}', COALESCE(api_source->'cache', '{}'::jsonb) || jsonb_build_object('ttlSeconds', ?::int))`,
                    [ttlSeconds],
                ) as unknown as string,
            });
    }

    /** Null puts the source back on its integration's rate limits. */
    async setLiveSourceRateLimits(
        uuid: string,
        settings: LiveSourceRateLimitSettings | null,
    ): Promise<void> {
        await this.database(ExternalConnectionsTableName)
            .where('external_connection_uuid', uuid)
            .whereNotNull('api_source')
            .update({
                api_source: (settings
                    ? this.database.raw(
                          `jsonb_set(api_source, '{rateLimits}', ?::jsonb)`,
                          [JSON.stringify(settings)],
                      )
                    : this.database.raw(
                          `api_source - 'rateLimits'`,
                      )) as unknown as string,
            });
    }

    /** Results fetched before `at` stop being reused, for everyone. */
    async purgeLiveSourceCache(uuid: string, at: Date): Promise<void> {
        await this.database(ExternalConnectionsTableName)
            .where('external_connection_uuid', uuid)
            .whereNotNull('api_source')
            .update({
                api_source: this.database.raw(
                    `jsonb_set(api_source, '{cache}', COALESCE(api_source->'cache', '{}'::jsonb) || jsonb_build_object('purgedAt', ?::text))`,
                    [at.toISOString()],
                ) as unknown as string,
            });
    }

    /** Every active live source, in any project, with the models it has switched off. */
    async listLiveSourceRefs(): Promise<
        {
            externalConnectionUuid: string;
            projectUuid: string;
            connector: ApiConnectorType;
            state: LiveSourceFieldState;
        }[]
    > {
        const rows = await this.database(ExternalConnectionsTableName)
            .where('connection_kind', 'live_source')
            .whereNull('deleted_at')
            .whereNotNull('api_source')
            .select<
                {
                    external_connection_uuid: string;
                    project_uuid: string;
                    connector: ApiConnectorType;
                    api_source: unknown;
                }[]
            >(
                'external_connection_uuid',
                'project_uuid',
                this.database.raw("api_source->>'connector' as connector"),
                'api_source',
            );
        return rows.map((row) => ({
            externalConnectionUuid: row.external_connection_uuid,
            projectUuid: row.project_uuid,
            connector: row.connector,
            state: parseLiveSourceFieldState(row.api_source),
        }));
    }

    /**
     * Runs a rebuild alone for this source, so a rebuild that read older
     * field edits can't overwrite one that read newer edits. The rebuild gets
     * the transaction holding the lock; pass `trx` to join an outer one.
     */
    async withLiveSourceBuildLock<T>(
        uuid: string,
        rebuild: (trx: Knex.Transaction) => Promise<T>,
        trx?: Knex.Transaction,
    ): Promise<T> {
        const run = async (lockTrx: Knex.Transaction) => {
            await lockTrx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [
                `live_source_build:${uuid}`,
            ]);
            return rebuild(lockTrx);
        };
        return trx ? run(trx) : this.database.transaction(run);
    }

    async getLiveSourceFieldState(
        uuid: string,
        trx: Knex = this.database,
    ): Promise<LiveSourceFieldState> {
        const row = await trx(ExternalConnectionsTableName)
            .select('api_source')
            .where('external_connection_uuid', uuid)
            .first();
        return parseLiveSourceFieldState(row?.api_source ?? null);
    }

    /**
     * Applies a Refresh's result or field and explore edits under a row
     * lock, so two writers never lose each other's changes. Returns what was
     * saved. A source last refreshed before explores were stored whole is
     * stored in the new shape on its first write. Pass `trx` to save with
     * other writes, such as the rebuild they cause.
     */
    async updateLiveSourceEdits(
        uuid: string,
        update: (
            current: LiveSourceEdits & {
                legacy: LiveSourceFieldState['legacy'];
            },
        ) => LiveSourceEdits,
        outerTrx?: Knex.Transaction,
    ): Promise<LiveSourceEdits> {
        const run = async (trx: Knex.Transaction) => {
            const row = await trx(ExternalConnectionsTableName)
                .select('api_source')
                .where('external_connection_uuid', uuid)
                .whereNull('deleted_at')
                .forUpdate()
                .first();
            if (!row?.api_source) {
                throw new NotFoundError('Live source not found');
            }
            const state = parseLiveSourceFieldState(row.api_source);
            const next = update({
                scan: state.scan,
                legacy: state.legacy,
                fields: state.fields,
                explores: state.explores,
            });
            await trx(ExternalConnectionsTableName)
                .where('external_connection_uuid', uuid)
                .update({
                    api_source: trx.raw(
                        `api_source || jsonb_build_object(${
                            next.scan ? "'scan', ?::jsonb, " : ''
                        }'fields', ?::jsonb, 'explores', ?::jsonb)`,
                        [
                            ...(next.scan ? [JSON.stringify(next.scan)] : []),
                            JSON.stringify(next.fields),
                            JSON.stringify(next.explores),
                        ],
                    ) as unknown as string,
                });
            return next;
        };
        return outerTrx ? run(outerTrx) : this.database.transaction(run);
    }

    async getLiveSourceStoredModels(
        uuid: string,
        trx: Knex = this.database,
    ): Promise<LiveSourceStoredModels> {
        const row = await trx(ExternalConnectionsTableName)
            .select('api_source')
            .where('external_connection_uuid', uuid)
            .first();
        return parseLiveSourceStoredModels(row?.api_source ?? null);
    }

    /**
     * Saves one model's YAML on the live source, or with null removes it so
     * the model uses the generated YAML again. Other models stay as they are.
     */
    async saveLiveSourceStoredModel(
        uuid: string,
        model: string,
        stored: LiveSourceStoredModel | null,
        trx: Knex = this.database,
    ): Promise<void> {
        const models = `COALESCE(api_source->'models', '{}'::jsonb)`;
        const count = await trx(ExternalConnectionsTableName)
            .where('external_connection_uuid', uuid)
            .whereNull('deleted_at')
            .whereNotNull('api_source')
            .update({
                api_source: (stored
                    ? trx.raw(
                          `jsonb_set(api_source, '{models}', ${models} || jsonb_build_object(?::text, ?::jsonb))`,
                          [model, JSON.stringify(stored)],
                      )
                    : trx.raw(
                          `jsonb_set(api_source, '{models}', ${models} - ?::text)`,
                          [model],
                      )) as unknown as string,
            });
        if (count === 0) {
            throw new NotFoundError('Live source not found');
        }
    }

    /**
     * Records the model files one Refresh, edit or upload of a live source
     * wrote, as one change set. Returns its uuid, or null when nothing changed.
     */
    async recordLiveSourceModelChanges({
        externalConnectionUuid,
        source,
        userUuid,
        changeSetUuid = randomUUID(),
        changes,
    }: {
        externalConnectionUuid: string;
        source: LiveSourceModelChangeSource;
        userUuid: string | null;
        /** Groups the files with something else that wrote them, as a Refresh does. */
        changeSetUuid?: string;
        changes: {
            model: string;
            contentBefore: string | null;
            contentAfter: string | null;
        }[];
    }): Promise<string | null> {
        const written = changes.filter(
            ({ contentBefore, contentAfter }) => contentBefore !== contentAfter,
        );
        if (written.length === 0) return null;
        await this.database(LiveSourceModelChangesTableName).insert(
            written.map(({ model, contentBefore, contentAfter }) => ({
                external_connection_uuid: externalConnectionUuid,
                change_set_uuid: changeSetUuid,
                model,
                source,
                content_before: contentBefore,
                content_after: contentAfter,
                created_by_user_uuid: userUuid,
            })),
        );
        return changeSetUuid;
    }

    /** Records what one Refresh found changed upstream. Returns its uuid. */
    async recordLiveSourceRefresh({
        externalConnectionUuid,
        userUuid,
        changes,
    }: {
        externalConnectionUuid: string;
        userUuid: string | null;
        changes: LiveSourceCatalogChange[];
    }): Promise<string> {
        const [row] = await this.database(LiveSourceRefreshesTableName)
            .insert({
                external_connection_uuid: externalConnectionUuid,
                changes: JSON.stringify(changes),
                created_by_user_uuid: userUuid,
            })
            .returning('live_source_refresh_uuid');
        return row.live_source_refresh_uuid;
    }

    /** The Refreshes that found a live source's catalog changed upstream, newest first. */
    async getLiveSourceRefreshes(
        externalConnectionUuid: string,
    ): Promise<LiveSourceRefresh[]> {
        const rows = await this.database(LiveSourceRefreshesTableName)
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${LiveSourceRefreshesTableName}.created_by_user_uuid`,
            )
            .select({
                refreshUuid: `${LiveSourceRefreshesTableName}.live_source_refresh_uuid`,
                createdAt: `${LiveSourceRefreshesTableName}.created_at`,
                changes: `${LiveSourceRefreshesTableName}.changes`,
                byUserUuid: `${UserTableName}.user_uuid`,
                firstName: `${UserTableName}.first_name`,
                lastName: `${UserTableName}.last_name`,
            })
            .where(
                `${LiveSourceRefreshesTableName}.external_connection_uuid`,
                externalConnectionUuid,
            )
            .orderBy(`${LiveSourceRefreshesTableName}.created_at`, 'desc');
        return rows.map((row) => ({
            refreshUuid: row.refreshUuid,
            createdAt: row.createdAt,
            changes: row.changes,
            by: row.byUserUuid
                ? `${row.firstName ?? ''} ${row.lastName ?? ''}`.trim()
                : null,
            byUserUuid: row.byUserUuid ?? null,
        }));
    }

    /** The changes to one model file of a live source, newest first. */
    async getLiveSourceModelHistory(
        externalConnectionUuid: string,
        model: string,
    ): Promise<LiveSourceModelChange[]> {
        const rows = await this.database(LiveSourceModelChangesTableName)
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${LiveSourceModelChangesTableName}.created_by_user_uuid`,
            )
            .select({
                changeSetUuid: `${LiveSourceModelChangesTableName}.change_set_uuid`,
                source: `${LiveSourceModelChangesTableName}.source`,
                createdAt: `${LiveSourceModelChangesTableName}.created_at`,
                contentBefore: `${LiveSourceModelChangesTableName}.content_before`,
                contentAfter: `${LiveSourceModelChangesTableName}.content_after`,
                byUserUuid: `${UserTableName}.user_uuid`,
                firstName: `${UserTableName}.first_name`,
                lastName: `${UserTableName}.last_name`,
            })
            .where(
                `${LiveSourceModelChangesTableName}.external_connection_uuid`,
                externalConnectionUuid,
            )
            .andWhere(`${LiveSourceModelChangesTableName}.model`, model)
            .orderBy(`${LiveSourceModelChangesTableName}.created_at`, 'desc');
        const changeSets = [...new Set(rows.map((row) => row.changeSetUuid))];
        const others =
            changeSets.length === 0
                ? []
                : await this.database(LiveSourceModelChangesTableName)
                      .select('change_set_uuid', 'model')
                      .whereIn('change_set_uuid', changeSets)
                      .andWhereNot('model', model)
                      .orderBy('model');
        return rows.map((row) => ({
            changeSetUuid: row.changeSetUuid,
            source: row.source,
            createdAt: row.createdAt,
            contentBefore: row.contentBefore,
            contentAfter: row.contentAfter,
            otherModels: others
                .filter(
                    ({ change_set_uuid: uuid }) => uuid === row.changeSetUuid,
                )
                .map((other) => other.model),
            by: row.byUserUuid
                ? `${row.firstName ?? ''} ${row.lastName ?? ''}`.trim()
                : null,
            byUserUuid: row.byUserUuid ?? null,
        }));
    }

    /** Deleted live sources of a project, most recently deleted first. */
    async listDeletedLiveSources(
        projectUuid: string,
    ): Promise<DeletedLiveSource[]> {
        const rows = await this.database(ExternalConnectionsTableName)
            .select(
                'external_connection_uuid',
                'name',
                'deleted_at',
                'origin',
                'api_source',
            )
            .where('project_uuid', projectUuid)
            .whereNotNull('deleted_at')
            .whereNotNull('api_source')
            .orderBy('deleted_at', 'desc');
        return rows.flatMap((row) => {
            const apiSource = parseApiSource(row.api_source);
            return apiSource
                ? [
                      {
                          externalConnectionUuid: row.external_connection_uuid,
                          name: row.name,
                          deletedAt: row.deleted_at as Date,
                          origin: row.origin,
                          apiSource,
                          sourceName: readSourceName(row.api_source),
                          fieldEdits: parseLiveSourceFieldState(row.api_source)
                              .fields,
                          exploreEdits: parseLiveSourceFieldState(
                              row.api_source,
                          ).explores,
                          scan: parseLiveSourceFieldState(row.api_source).scan,
                          legacy: parseLiveSourceFieldState(row.api_source)
                              .legacy,
                          ...readSourceDetails(row.api_source),
                          accessRule: readLiveSourceAccessRule(row.api_source),
                      },
                  ]
                : [];
        });
    }

    /**
     * Charges one call to every bucket, or to none. A bucket's window starts
     * at the first call after its previous window closed. Times are the
     * database's, so every server agrees on them.
     */
    async chargeApiSourceRateBuckets(
        limitKey: string,
        buckets: readonly ApiSourceRateBucketLimit[],
    ): Promise<ApiSourceRateCharge> {
        try {
            return await this.database.transaction(async (trx) => {
                const windows: ApiSourceRateChargedWindow[] = [];
                let now: Date | null = null;
                /* eslint-disable no-await-in-loop */
                for (const bucket of buckets) {
                    const { rows } = await trx.raw<{
                        rows: {
                            window_started_at: Date;
                            used: number;
                            now: Date;
                        }[];
                    }>(
                        `INSERT INTO ${ApiSourceRateBucketsTableName} AS b
                            (limit_key, bucket_id, window_started_at, used, updated_at)
                        VALUES (:limitKey, :bucketId, ${WINDOW_START}, 1, now())
                        ON CONFLICT (limit_key, bucket_id) DO UPDATE SET
                            window_started_at = CASE WHEN ${WINDOW_CLOSED} THEN ${WINDOW_START} ELSE b.window_started_at END,
                            used = CASE WHEN ${WINDOW_CLOSED} THEN 1 ELSE b.used + 1 END,
                            updated_at = now()
                        WHERE (${WINDOW_CLOSED} OR b.used < :capacity)
                            AND (b.limited_until IS NULL OR b.limited_until <= now())
                        RETURNING window_started_at, used, now() AS now`,
                        {
                            limitKey,
                            bucketId: bucket.id,
                            windowMs: bucket.windowMs,
                            capacity: bucket.capacity,
                        },
                    );
                    if (rows.length === 0) {
                        const {
                            rows: [full],
                        } = await trx.raw<{ rows: FullBucketRow[] }>(
                            `SELECT used, window_started_at, limited_until, now() AS now
                            FROM ${ApiSourceRateBucketsTableName}
                            WHERE limit_key = :limitKey AND bucket_id = :bucketId`,
                            { limitKey, bucketId: bucket.id },
                        );
                        throw new BucketFull(toBucketRefusal(bucket, full));
                    }
                    now = rows[0].now;
                    windows.push({
                        bucketId: bucket.id,
                        windowStartedAt: rows[0].window_started_at,
                        used: rows[0].used,
                    });
                }
                /* eslint-enable no-await-in-loop */
                return {
                    charged: true as const,
                    now: now ?? new Date(),
                    windows,
                };
            });
        } catch (error) {
            if (error instanceof BucketFull) return error.refusal;
            throw error;
        }
    }

    /**
     * Holds buckets after the integration said to slow down: calls charging
     * them wait until `resumesAt`, or the end of the bucket's window when the
     * integration didn't say. A hold only ever gets longer.
     */
    async holdApiSourceRateBuckets(
        limitKey: string,
        buckets: readonly Pick<ApiSourceRateBucketLimit, 'id' | 'windowMs'>[],
        resumesAt: Date | null,
    ): Promise<void> {
        await Promise.all(
            buckets.map((bucket) =>
                this.database.raw(
                    `UPDATE ${ApiSourceRateBucketsTableName}
                    SET limited_until = greatest(
                            coalesce(limited_until, now()),
                            coalesce(
                                CAST(:resumesAt AS timestamptz),
                                window_started_at + :windowMs * interval '1 millisecond'
                            )
                        ),
                        updated_at = now()
                    WHERE limit_key = :limitKey AND bucket_id = :bucketId`,
                    {
                        limitKey,
                        bucketId: bucket.id,
                        windowMs: bucket.windowMs,
                        resumesAt,
                    },
                ),
            ),
        );
    }

    /** Gives back a charge made in the same windows; a window that has since closed keeps it. */
    async refundApiSourceRateBuckets(
        limitKey: string,
        windows: readonly ApiSourceRateWindow[],
    ): Promise<void> {
        if (windows.length === 0) return;
        await this.database(ApiSourceRateBucketsTableName)
            .where('limit_key', limitKey)
            .andWhere('used', '>', 0)
            .andWhere((query) => {
                windows.forEach(({ bucketId, windowStartedAt }) => {
                    void query.orWhere({
                        bucket_id: bucketId,
                        window_started_at: windowStartedAt,
                    });
                });
            })
            .update({
                used: this.database.raw('used - 1') as unknown as number,
            });
    }

    /**
     * Books the next evenly spaced turn, `gapMs` after the last one, unless
     * it would come more than `maxWaitMs` from now. Turns go in the order
     * callers book them, across servers.
     */
    async bookApiSourceRateTurn(
        limitKey: string,
        gapMs: number,
        maxWaitMs: number,
    ): Promise<ApiSourceRateTurn> {
        const { rows } = await this.database.raw<{
            rows: { turn_at: Date; now: Date }[];
        }>(
            `INSERT INTO ${ApiSourceRatePacingTableName} AS p
                (limit_key, next_call_at, updated_at)
            VALUES (:limitKey, now() + :gapMs * interval '1 millisecond', now())
            ON CONFLICT (limit_key) DO UPDATE SET
                next_call_at = greatest(p.next_call_at, now()) + :gapMs * interval '1 millisecond',
                updated_at = now()
            WHERE greatest(p.next_call_at, now()) <= now() + :maxWaitMs * interval '1 millisecond'
            RETURNING next_call_at - :gapMs * interval '1 millisecond' AS turn_at, now() AS now`,
            { limitKey, gapMs, maxWaitMs },
        );
        if (rows.length > 0) {
            return { booked: true, turnAt: rows[0].turn_at, now: rows[0].now };
        }
        const {
            rows: [queued],
        } = await this.database.raw<{ rows: QueuedTurnRow[] }>(
            `SELECT next_call_at, now() AS now
            FROM ${ApiSourceRatePacingTableName}
            WHERE limit_key = :limitKey`,
            { limitKey },
        );
        return {
            booked: false,
            turnAt: queued?.next_call_at ?? new Date(),
            now: queued?.now ?? new Date(),
        };
    }

    /** Takes a free or expired slot out of `slots`, held for `holdMs`; false when all are held. */
    async tryTakeApiSourceRateSlot(
        limitKey: string,
        slots: number,
        leaseUuid: string,
        holdMs: number,
    ): Promise<boolean> {
        /* eslint-disable no-await-in-loop */
        for (let slot = 0; slot < slots; slot += 1) {
            // The count covers calls still holding higher slots from before the limit was lowered
            const { rows } = await this.database.raw<{ rows: unknown[] }>(
                `INSERT INTO ${ApiSourceRateSlotsTableName} AS s
                    (limit_key, slot, lease_uuid, expires_at, updated_at)
                SELECT :limitKey, CAST(:slot AS integer), CAST(:leaseUuid AS uuid), now() + :holdMs * interval '1 millisecond', now()
                WHERE (
                    SELECT count(*) FROM ${ApiSourceRateSlotsTableName}
                    WHERE limit_key = :limitKey AND expires_at >= now()
                ) < :slots
                ON CONFLICT (limit_key, slot) DO UPDATE SET
                    lease_uuid = EXCLUDED.lease_uuid,
                    expires_at = EXCLUDED.expires_at,
                    updated_at = now()
                WHERE s.expires_at < now()
                RETURNING slot`,
                { limitKey, slot, slots, leaseUuid, holdMs },
            );
            if (rows.length > 0) return true;
        }
        /* eslint-enable no-await-in-loop */
        return false;
    }

    async releaseApiSourceRateSlot(
        limitKey: string,
        leaseUuid: string,
    ): Promise<void> {
        await this.database(ApiSourceRateSlotsTableName)
            .where({ limit_key: limitKey, lease_uuid: leaseUuid })
            .delete();
    }

    /** A limit key's bucket rows and held slots, read with the DB's clock. */
    async getApiSourceRateUsage(
        limitKey: string,
    ): Promise<ApiSourceRateUsageSnapshot> {
        const { rows } = await this.database.raw<{
            rows: {
                now: Date;
                running_calls: number;
                buckets: {
                    bucket_id: string;
                    used: number;
                    window_started_at: string;
                    limited_until: string | null;
                }[];
            }[];
        }>(
            `SELECT now() AS now,
                (SELECT count(*)::int FROM ${ApiSourceRateSlotsTableName}
                    WHERE limit_key = :limitKey AND expires_at >= now()) AS running_calls,
                COALESCE((SELECT json_agg(json_build_object(
                        'bucket_id', bucket_id,
                        'used', used,
                        'window_started_at', window_started_at,
                        'limited_until', limited_until))
                    FROM ${ApiSourceRateBucketsTableName}
                    WHERE limit_key = :limitKey), '[]'::json) AS buckets`,
            { limitKey },
        );
        const [row] = rows;
        return {
            now: row.now,
            runningCalls: row.running_calls,
            buckets: row.buckets.map((bucket) => ({
                bucketId: bucket.bucket_id,
                used: bucket.used,
                windowStartedAt: new Date(bucket.window_started_at),
                limitedUntil: bucket.limited_until
                    ? new Date(bucket.limited_until)
                    : null,
            })),
        };
    }

    /** Forgets a bucket's window, so its next call opens a new one. */
    async deleteApiSourceRateBucket(
        limitKey: string,
        bucketId: string,
    ): Promise<void> {
        await this.database(ApiSourceRateBucketsTableName)
            .where({ limit_key: limitKey, bucket_id: bucketId })
            .delete();
    }

    /** Deletes rate-limit rows nothing has touched since `cutoff`. */
    async deleteApiSourceRateLimitsBefore(cutoff: Date): Promise<number> {
        const counts = await Promise.all(
            [
                ApiSourceRateBucketsTableName,
                ApiSourceRatePacingTableName,
                ApiSourceRateSlotsTableName,
            ].map((tableName) =>
                this.database(tableName)
                    .where('updated_at', '<', cutoff)
                    .delete(),
            ),
        );
        return counts.reduce((sum, count) => sum + count, 0);
    }

    async insertApiSourceCall(
        call: Knex.ResolveTableType<ApiSourceCallsTable, 'insert'>,
    ): Promise<void> {
        await this.database(ApiSourceCallsTableName).insert(call);
    }

    /**
     * Deletes call log rows older than the cutoff, one live source at a
     * time so each batch reads the (external_connection_uuid, created_at)
     * index. Stops at `maxBatches` across all sources.
     */
    async cleanupApiSourceCalls(
        cutoffDate: Date,
        options: RetentionCleanupOptions,
    ): Promise<RetentionCleanupResult> {
        const connections: { external_connection_uuid: string }[] =
            await this.database(ExternalConnectionsTableName).select(
                'external_connection_uuid',
            );
        let totalDeleted = 0;
        let batchCount = 0;
        for (const {
            external_connection_uuid: connectionUuid,
        } of connections) {
            for (;;) {
                if (batchCount >= options.maxBatches) {
                    return { totalDeleted, batchCount, completed: false };
                }
                const batchStartedAt = Date.now();
                // eslint-disable-next-line no-await-in-loop
                const deleted = await this.database(ApiSourceCallsTableName)
                    .whereIn(
                        'api_source_call_uuid',
                        this.database(ApiSourceCallsTableName)
                            .select('api_source_call_uuid')
                            .where('external_connection_uuid', connectionUuid)
                            .andWhere('created_at', '<', cutoffDate)
                            .limit(options.batchSize),
                    )
                    .delete();
                if (deleted === 0) break;
                totalDeleted += deleted;
                batchCount += 1;
                if (deleted < options.batchSize) break;
                // eslint-disable-next-line no-await-in-loop
                await sleep(
                    pauseBetweenBatchesMs(options, Date.now() - batchStartedAt),
                );
            }
        }
        return { totalDeleted, batchCount, completed: true };
    }

    /** API calls, response bytes and median fetch time per connection, over the logged queries since `since`. */
    async getApiSourceUsage(
        projectUuid: string,
        since: Date,
    ): Promise<Omit<ExternalConnectionApiUsage, 'windowDays'>[]> {
        const rows = await this.database(ApiSourceCallsTableName)
            .where('project_uuid', projectUuid)
            .andWhere('created_at', '>=', since)
            .groupBy('external_connection_uuid')
            .select<
                {
                    external_connection_uuid: string;
                    queries: string | null;
                    api_calls: string | null;
                    cache_hits: string | null;
                    response_bytes: string | null;
                    median_duration_ms: number | null;
                }[]
            >(
                'external_connection_uuid',
                this.database.raw('count(*) as queries'),
                this.database.raw('sum(api_calls) as api_calls'),
                this.database.raw(
                    'count(*) filter (where cache_hit) as cache_hits',
                ),
                this.database.raw('sum(response_bytes) as response_bytes'),
                // Reused results never reach the integration, so they'd drag the median to 0.
                this.database.raw(
                    'percentile_cont(0.5) within group (order by duration_ms) filter (where api_calls > 0) as median_duration_ms',
                ),
            );
        return rows.map((row) => ({
            externalConnectionUuid: row.external_connection_uuid,
            queries: Number(row.queries ?? 0),
            apiCalls: Number(row.api_calls ?? 0),
            cacheHits: Number(row.cache_hits ?? 0),
            responseBytes: Number(row.response_bytes ?? 0),
            medianDurationMs:
                row.median_duration_ms === null
                    ? null
                    : Math.round(Number(row.median_duration_ms)),
        }));
    }

    async setApiSourceSchema(
        connectionUuid: string,
        scan: ApiSourceSchemaScan,
    ): Promise<void> {
        await this.database(ExternalConnectionsTableName)
            .where('external_connection_uuid', connectionUuid)
            .update({ api_source_schema: JSON.stringify(scan) });
    }

    async getApiSourceSchemas(
        connectionUuids: string[],
    ): Promise<Map<string, ApiSourceSchemaScan | null>> {
        if (connectionUuids.length === 0) return new Map();
        const rows = await this.database(ExternalConnectionsTableName)
            .whereIn('external_connection_uuid', connectionUuids)
            .select('external_connection_uuid', 'api_source_schema');
        return new Map(
            rows.map((row) => [
                row.external_connection_uuid,
                parseApiSourceSchemaScan(row.api_source_schema),
            ]),
        );
    }
}
