import { chunk, sortBy } from 'es-toolkit/compat';
import { Knex } from 'knex';
import { DeprecatedRouteUsageTableName } from '../../database/entities/deprecatedRouteUsage';
import { type DeprecatedRouteUsageIncrement } from './deprecatedRouteUsageRecorder';

const UPSERT_BATCH_SIZE = 500;

const toDateString = (date: Date): string => date.toISOString().slice(0, 10);

type DeprecatedRouteUsageModelArguments = {
    database: Knex;
};

export class DeprecatedRouteUsageModel {
    private readonly database: Knex;

    constructor({ database }: DeprecatedRouteUsageModelArguments) {
        this.database = database;
    }

    /** Adds the counts to the daily rows, creating the rows that are missing. */
    async addUsage(increments: DeprecatedRouteUsageIncrement[]): Promise<void> {
        // Every process writes in the same order, so concurrent flushes cannot deadlock.
        const ordered = sortBy(increments, [
            'organizationUuid',
            'usageDate',
            'usageKey',
        ]);
        const table = DeprecatedRouteUsageTableName;
        // One transaction, so a failed flush stores nothing and can be retried whole.
        await this.database.transaction(async (trx) => {
            for (const batch of chunk(ordered, UPSERT_BATCH_SIZE)) {
                const rows = batch.map((increment) => ({
                    organization_uuid: increment.organizationUuid,
                    usage_date: increment.usageDate,
                    usage_key: increment.usageKey,
                    method: increment.method,
                    route_pattern: increment.routePattern,
                    project_uuid: increment.projectUuid,
                    auth_type: increment.authType,
                    user_uuid: increment.userUuid,
                    personal_access_token_uuid:
                        increment.personalAccessTokenUuid,
                    service_account_uuid: increment.serviceAccountUuid,
                    oauth_client_id: increment.oauthClientId,
                    request_method: increment.requestMethod,
                    credential_label: increment.credentialLabel,
                    client_version: increment.clientVersion,
                    user_agent: increment.userAgent,
                    deprecated_on: toDateString(increment.deprecatedOn),
                    remove_on: toDateString(increment.removeOn),
                    replacement_hint: increment.replacementHint,
                    call_count: increment.callCount,
                    first_seen_at: increment.firstSeenAt,
                    last_seen_at: increment.lastSeenAt,
                }));
                // eslint-disable-next-line no-await-in-loop
                await trx(table)
                    .insert(rows)
                    .onConflict([
                        'organization_uuid',
                        'usage_date',
                        'usage_key',
                    ])
                    .merge({
                        call_count: trx.raw(
                            '??.call_count + EXCLUDED.call_count',
                            [table],
                        ),
                        first_seen_at: trx.raw(
                            'LEAST(??.first_seen_at, EXCLUDED.first_seen_at)',
                            [table],
                        ),
                        last_seen_at: trx.raw(
                            'GREATEST(??.last_seen_at, EXCLUDED.last_seen_at)',
                            [table],
                        ),
                        credential_label: trx.raw(
                            'COALESCE(EXCLUDED.credential_label, ??.credential_label)',
                            [table],
                        ),
                        client_version: trx.raw(
                            'COALESCE(EXCLUDED.client_version, ??.client_version)',
                            [table],
                        ),
                        user_agent: trx.raw(
                            'COALESCE(EXCLUDED.user_agent, ??.user_agent)',
                            [table],
                        ),
                        deprecated_on: trx.raw('EXCLUDED.deprecated_on'),
                        remove_on: trx.raw('EXCLUDED.remove_on'),
                        replacement_hint: trx.raw('EXCLUDED.replacement_hint'),
                    });
            }
        });
    }

    /** Deletes the days before the retention window. Returns the rows deleted. */
    async deleteOlderThan(retentionDays: number, now: Date): Promise<number> {
        const cutoff = new Date(now);
        cutoff.setUTCDate(cutoff.getUTCDate() - retentionDays);
        return this.database(DeprecatedRouteUsageTableName)
            .where('usage_date', '<', toDateString(cutoff))
            .delete();
    }
}
