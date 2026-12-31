import {
    DEPRECATED_API_USAGE_NO_PROJECT,
    DEPRECATED_API_USAGE_SOON_WINDOW_DAYS,
    getDeprecatedApiUsageFixKind,
    isRequestMethod,
    UnexpectedDatabaseError,
    type AuthType,
    type DeprecatedApiUsageClient,
    type DeprecatedApiUsageCredential,
    type DeprecatedApiUsageCredentialCall,
    type DeprecatedApiUsageCredentialFix,
    type DeprecatedApiUsageEndpoint,
    type DeprecatedApiUsageFilterOptions,
    type DeprecatedApiUsageFilters,
    type DeprecatedApiUsageFixKind,
    type DeprecatedApiUsagePeriod,
    type DeprecatedApiUsageRemovalStatus,
    type DeprecatedApiUsageSort,
    type KnexPaginateArgs,
    type KnexPaginatedData,
    type RequestMethod,
} from '@lightdash/common';
import { chunk, sortBy } from 'es-toolkit/compat';
import { Knex } from 'knex';
import { DeprecatedRouteUsageTableName } from '../../database/entities/deprecatedRouteUsage';
import { EmailTableName } from '../../database/entities/emails';
import { OrganizationTableName } from '../../database/entities/organizations';
import { PersonalAccessTokenTableName } from '../../database/entities/personalAccessTokens';
import { ProjectTableName } from '../../database/entities/projects';
import { UserTableName } from '../../database/entities/users';
import KnexPaginate from '../../database/pagination';
import { type DeprecatedRouteUsageIncrement } from './deprecatedRouteUsageRecorder';

const UPSERT_BATCH_SIZE = 500;

/** Covers a monthly job and the 30 days admins are shown. */
export const DEPRECATED_ROUTE_USAGE_RETENTION_DAYS = 35;

// Only exists on instances that ran the enterprise migrations.
const SERVICE_ACCOUNTS_TABLE = 'service_accounts';
const OAUTH_CLIENTS_TABLE = 'oauth2_clients';

const MAX_FIX_CLIENTS = 5;

const toDateString = (date: Date): string => date.toISOString().slice(0, 10);

const addDays = (date: Date, days: number): Date => {
    const result = new Date(date);
    result.setUTCDate(result.getUTCDate() + days);
    return result;
};

/** The days before the period are compared with it only while they are still kept. */
const hasPreviousPeriod = (period: DeprecatedApiUsagePeriod): boolean =>
    period * 2 <= DEPRECATED_ROUTE_USAGE_RETENTION_DAYS;

const escapeLikeWildcards = (value: string): string =>
    value.replace(/[%_\\]/g, '\\$&');

export type DeprecatedApiUsageWindow = {
    organizationUuid: string;
    period: DeprecatedApiUsagePeriod;
    now: Date;
};

const AUTH_TYPES: Record<AuthType, true> = {
    session: true,
    pat: true,
    'service-account': true,
    oauth: true,
    jwt: true,
};

const isAuthType = (value: string): value is AuthType => value in AUTH_TYPES;

const REMOVAL_STATUSES: Record<DeprecatedApiUsageRemovalStatus, true> = {
    overdue: true,
    soon: true,
    later: true,
};

const isRemovalStatus = (
    value: string,
): value is DeprecatedApiUsageRemovalStatus => value in REMOVAL_STATUSES;

const toAuthType = (value: string): AuthType => {
    if (!isAuthType(value)) {
        throw new UnexpectedDatabaseError(
            `Unknown auth type in deprecated route usage: ${value}`,
        );
    }
    return value;
};

const toRequestMethod = (value: string): RequestMethod => {
    if (!isRequestMethod(value)) {
        throw new UnexpectedDatabaseError(
            `Unknown request method in deprecated route usage: ${value}`,
        );
    }
    return value;
};

type DbUsageClient = {
    request_method: string;
    client_version: string | null;
    user_agent: string | null;
};

type DbUsageEndpoint = {
    method: string;
    route_pattern: string;
    deprecated_on: string;
    remove_on: string;
    replacement_hint: string | null;
};

type DbUsageCredential = DbUsageClient & {
    credential_id: string;
    auth_type: string;
    credential_label: string | null;
    user_name: string | null;
    user_email: string | null;
    oauth_client_name: string | null;
    credential_exists: boolean | null;
    call_count: string;
    previous_call_count: string;
    endpoint_count: string;
    last_seen_at: Date;
};

type DbUsageCredentialCall = DbUsageClient &
    DbUsageEndpoint & {
        project_uuid: string | null;
        project_name: string | null;
        call_count: string;
        previous_call_count: string;
        last_seen_at: Date;
    };

type DbUsageFixClient = DbUsageClient & {
    call_count: string;
    method_call_count: string;
};

type DbUsageFixEndpoint = DbUsageEndpoint & { request_method: string };

type DbUsageFilterOption = {
    facet: 'removalStatus' | 'authType' | 'requestMethod' | 'project';
    value: string | null;
    label: string | null;
    credential_count: string;
};

const toClient = (row: DbUsageClient): DeprecatedApiUsageClient => ({
    requestMethod: toRequestMethod(row.request_method),
    clientVersion: row.client_version,
    userAgent: row.user_agent,
});

const toEndpoint = (row: DbUsageEndpoint): DeprecatedApiUsageEndpoint => ({
    method: row.method,
    routePattern: row.route_pattern,
    deprecatedOn: row.deprecated_on,
    removeOn: row.remove_on,
    replacementHint: row.replacement_hint,
});

const CURRENT_CALLS = 'sum(call_count) filter (where is_current)';
const PREVIOUS_CALLS =
    'coalesce(sum(call_count) filter (where not is_current), 0)';
const LAST_SEEN = 'max(last_seen_at) filter (where is_current)';

type DeprecatedRouteUsageModelArguments = {
    database: Knex;
};

export class DeprecatedRouteUsageModel {
    private readonly database: Knex;

    private serviceAccountsTable: Promise<boolean> | null = null;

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

    /** Looked up once: knex runs a schema builder again on every await. */
    private hasServiceAccounts(): Promise<boolean> {
        if (this.serviceAccountsTable) return this.serviceAccountsTable;
        const lookup = Promise.resolve(
            this.database.schema.hasTable(SERVICE_ACCOUNTS_TABLE),
        );
        this.serviceAccountsTable = lookup;
        // A failed lookup is tried again on the next call.
        lookup.catch(() => {
            if (this.serviceAccountsTable === lookup) {
                this.serviceAccountsTable = null;
            }
        });
        return lookup;
    }

    /**
     * The organization's daily rows for the period and, when it is still kept,
     * the period before. Every row carries who the credential is and the
     * latest facts of its endpoint.
     */
    private usageRows(
        { organizationUuid, period, now }: DeprecatedApiUsageWindow,
        hasServiceAccounts: boolean,
    ): Knex.Raw {
        const today = toDateString(now);
        const currentStart = toDateString(addDays(now, 1 - period));
        const firstDay = hasPreviousPeriod(period)
            ? toDateString(addDays(now, 1 - period * 2))
            : currentStart;
        const soonUntil = toDateString(
            addDays(now, DEPRECATED_API_USAGE_SOON_WINDOW_DAYS),
        );
        return this.database.raw(
            `
            SELECT
                usage_rows.*,
                CASE
                    WHEN usage_rows.remove_on <= ?::date THEN 'overdue'
                    WHEN usage_rows.remove_on <= ?::date THEN 'soon'
                    ELSE 'later'
                END AS removal_status
            FROM (
                SELECT
                    u.deprecated_route_usage_uuid AS usage_uuid,
                    u.usage_date >= ?::date AS is_current,
                    md5(concat_ws(
                        ':',
                        u.auth_type,
                        CASE u.auth_type
                            WHEN 'pat' THEN coalesce(u.personal_access_token_uuid, u.user_uuid)::text
                            WHEN 'service-account' THEN u.service_account_uuid::text
                            WHEN 'oauth' THEN concat_ws(':', u.oauth_client_id, u.user_uuid)
                            WHEN 'session' THEN u.user_uuid::text
                        END
                    )) AS credential_id,
                    u.auth_type,
                    coalesce(
                        u.credential_label,
                        pat.description
                        ${hasServiceAccounts ? ', service_account.description' : ''}
                    ) AS credential_label,
                    nullif(trim(concat(owner.first_name, ' ', owner.last_name)), '') AS user_name,
                    email.email AS user_email,
                    coalesce(oauth_client.client_name, u.oauth_client_id) AS oauth_client_name,
                    CASE
                        WHEN u.personal_access_token_uuid IS NOT NULL
                            THEN pat.personal_access_token_uuid IS NOT NULL
                        WHEN u.service_account_uuid IS NOT NULL
                            THEN ${hasServiceAccounts ? 'service_account.service_account_uuid IS NOT NULL' : 'NULL::boolean'}
                        WHEN oauth_client.client_id IS NOT NULL THEN TRUE
                    END AS credential_exists,
                    u.method,
                    regexp_replace(u.route_pattern, ':(\\w+)', '{\\1}', 'g') AS route_pattern,
                    first_value(u.deprecated_on) OVER endpoint_rows AS deprecated_on,
                    first_value(u.remove_on) OVER endpoint_rows AS remove_on,
                    first_value(u.replacement_hint) OVER endpoint_rows AS replacement_hint,
                    u.project_uuid,
                    project.name AS project_name,
                    u.request_method,
                    u.client_version,
                    u.user_agent,
                    u.call_count,
                    u.last_seen_at
                FROM ${DeprecatedRouteUsageTableName} u
                INNER JOIN ${OrganizationTableName} organization
                    ON organization.organization_uuid = u.organization_uuid
                LEFT JOIN ${UserTableName} owner ON owner.user_uuid = u.user_uuid
                LEFT JOIN ${EmailTableName} email
                    ON email.user_id = owner.user_id AND email.is_primary
                -- A caller can send any project uuid, so only this organization's are named.
                LEFT JOIN ${ProjectTableName} project
                    ON project.project_uuid = u.project_uuid
                    AND project.organization_id = organization.organization_id
                LEFT JOIN ${PersonalAccessTokenTableName} pat
                    ON pat.personal_access_token_uuid = u.personal_access_token_uuid
                ${
                    hasServiceAccounts
                        ? `LEFT JOIN ${SERVICE_ACCOUNTS_TABLE} service_account
                    ON service_account.service_account_uuid = u.service_account_uuid
                    AND service_account.organization_uuid = u.organization_uuid`
                        : ''
                }
                LEFT JOIN ${OAUTH_CLIENTS_TABLE} oauth_client
                    ON oauth_client.client_id = u.oauth_client_id
                    AND coalesce(oauth_client.organization_uuid, u.organization_uuid) = u.organization_uuid
                WHERE u.organization_uuid = ?
                    AND u.usage_date BETWEEN ?::date AND ?::date
                WINDOW endpoint_rows AS (
                    PARTITION BY u.method, u.route_pattern
                    ORDER BY u.usage_date DESC, u.last_seen_at DESC
                )
            ) usage_rows
            `,
            [today, soonUntil, currentStart, organizationUuid, firstDay, today],
        );
    }

    private static applyFilters(
        query: Knex.QueryBuilder,
        filters: DeprecatedApiUsageFilters,
    ): void {
        if (filters.removalStatuses.length > 0) {
            void query.whereIn('removal_status', filters.removalStatuses);
        }
        if (filters.authTypes.length > 0) {
            void query.whereIn('auth_type', filters.authTypes);
        }
        if (filters.requestMethods.length > 0) {
            void query.whereIn('request_method', filters.requestMethods);
        }
        if (filters.projects.length > 0) {
            const projectUuids = filters.projects.filter(
                (project) => project !== DEPRECATED_API_USAGE_NO_PROJECT,
            );
            void query.where((builder) => {
                void builder.whereRaw('project_uuid::text = ANY(?)', [
                    projectUuids,
                ]);
                if (projectUuids.length < filters.projects.length) {
                    void builder.orWhereNull('project_uuid');
                }
            });
        }
        const search = filters.search.trim();
        if (search !== '') {
            void query.whereRaw(
                `concat_ws(' ', credential_label, oauth_client_name, user_name, user_email, project_name, client_version, user_agent, method, route_pattern, replacement_hint) ILIKE ?`,
                [`%${escapeLikeWildcards(search)}%`],
            );
        }
    }

    /**
     * Starts a query over `usage` (every row) and `filtered` (the rows the
     * filters keep). Not async: awaiting a query runs it.
     */
    private usageQuery(
        window: DeprecatedApiUsageWindow,
        hasServiceAccounts: boolean,
        filters: DeprecatedApiUsageFilters | null,
    ): Knex.QueryBuilder {
        const query = this.database
            .queryBuilder()
            .with('usage', this.usageRows(window, hasServiceAccounts));
        if (!filters) return query;
        return query.with('filtered', (builder) => {
            void builder.select('*').from('usage');
            DeprecatedRouteUsageModel.applyFilters(builder, filters);
        });
    }

    /** The credentials that called a deprecated endpoint in the period, one page. */
    async findCredentials(
        window: DeprecatedApiUsageWindow,
        filters: DeprecatedApiUsageFilters,
        sort: DeprecatedApiUsageSort,
        paginateArgs: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<DeprecatedApiUsageCredential[]>> {
        const comparesPeriods = hasPreviousPeriod(window.period);
        const query: Knex.QueryBuilder = this.usageQuery(
            window,
            await this.hasServiceAccounts(),
            filters,
        )
            .with('totals', (builder: Knex.QueryBuilder) => {
                void builder
                    .select({
                        credential_id: 'credential_id',
                        call_count: this.database.raw(CURRENT_CALLS),
                        previous_call_count: this.database.raw(PREVIOUS_CALLS),
                        endpoint_count: this.database.raw(
                            'count(distinct (method, route_pattern)) filter (where is_current)',
                        ),
                        last_seen_at: this.database.raw(LAST_SEEN),
                    })
                    .from('filtered')
                    .groupBy('credential_id')
                    .havingRaw(`${CURRENT_CALLS} > 0`);
            })
            // Who the credential is, as of its most recent call.
            .with('latest', (builder: Knex.QueryBuilder) => {
                void builder
                    .distinctOn('credential_id')
                    .select(
                        'credential_id',
                        'auth_type',
                        'credential_label',
                        'user_name',
                        'user_email',
                        'oauth_client_name',
                        'credential_exists',
                        'request_method',
                        'client_version',
                        'user_agent',
                    )
                    .from('filtered')
                    .where('is_current', true)
                    .orderBy([
                        'credential_id',
                        { column: 'last_seen_at', order: 'desc' },
                        'usage_uuid',
                    ]);
            })
            .select('latest.*', {
                call_count: 'totals.call_count',
                previous_call_count: 'totals.previous_call_count',
                endpoint_count: 'totals.endpoint_count',
                last_seen_at: 'totals.last_seen_at',
            })
            .from('totals')
            .innerJoin('latest', 'latest.credential_id', 'totals.credential_id')
            .orderBy([
                {
                    column:
                        sort.field === 'calls'
                            ? 'totals.call_count'
                            : 'totals.last_seen_at',
                    order: sort.desc ? 'desc' : 'asc',
                },
                'totals.credential_id',
            ]);
        const { data, pagination } = await KnexPaginate.paginate<
            {},
            DbUsageCredential[]
        >(query, paginateArgs);
        return {
            data: data.map((row): DeprecatedApiUsageCredential => ({
                credentialId: row.credential_id,
                authType: toAuthType(row.auth_type),
                label: row.credential_label,
                userName: row.user_name,
                userEmail: row.user_email,
                oauthClientName: row.oauth_client_name,
                credentialExists: row.credential_exists,
                lastClient: toClient(row),
                callCount: Number(row.call_count),
                previousPeriodCallCount: comparesPeriods
                    ? Number(row.previous_call_count)
                    : null,
                endpointCount: Number(row.endpoint_count),
                lastSeenAt: row.last_seen_at.toISOString(),
            })),
            pagination,
        };
    }

    /** The deprecated endpoints one credential called in the period, one page. */
    async findCredentialCalls(
        window: DeprecatedApiUsageWindow,
        credentialId: string,
        filters: DeprecatedApiUsageFilters,
        paginateArgs: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<DeprecatedApiUsageCredentialCall[]>> {
        const comparesPeriods = hasPreviousPeriod(window.period);
        const groupColumns = [
            'method',
            'route_pattern',
            'project_uuid',
            'request_method',
            'client_version',
            'user_agent',
        ];
        const query: Knex.QueryBuilder = this.usageQuery(
            window,
            await this.hasServiceAccounts(),
            filters,
        )
            .select(groupColumns)
            .select({
                // The same on every row of an endpoint or project.
                deprecated_on: this.database.raw(
                    `to_char(max(deprecated_on), 'YYYY-MM-DD')`,
                ),
                remove_on: this.database.raw(
                    `to_char(max(remove_on), 'YYYY-MM-DD')`,
                ),
                replacement_hint: this.database.raw('max(replacement_hint)'),
                project_name: this.database.raw('max(project_name)'),
                call_count: this.database.raw(CURRENT_CALLS),
                previous_call_count: this.database.raw(PREVIOUS_CALLS),
                last_seen_at: this.database.raw(LAST_SEEN),
            })
            .from('filtered')
            .where('credential_id', credentialId)
            .groupBy(groupColumns)
            .havingRaw(`${CURRENT_CALLS} > 0`)
            .orderBy([
                { column: 'call_count', order: 'desc' },
                ...groupColumns,
            ]);
        const { data, pagination } = await KnexPaginate.paginate<
            {},
            DbUsageCredentialCall[]
        >(query, paginateArgs);
        return {
            data: data.map((row): DeprecatedApiUsageCredentialCall => ({
                endpoint: toEndpoint(row),
                projectUuid: row.project_uuid,
                projectName: row.project_name,
                client: toClient(row),
                callCount: Number(row.call_count),
                previousPeriodCallCount: comparesPeriods
                    ? Number(row.previous_call_count)
                    : null,
                lastSeenAt: row.last_seen_at.toISOString(),
            })),
            pagination,
        };
    }

    /**
     * What one credential called in the period, by the kind of client that
     * made the calls. Ignores the list filters: a fix covers every call.
     */
    async getCredentialFixes(
        window: DeprecatedApiUsageWindow,
        credentialId: string,
    ): Promise<DeprecatedApiUsageCredentialFix[]> {
        const hasServiceAccounts = await this.hasServiceAccounts();
        const [clients, endpoints]: [DbUsageFixClient[], DbUsageFixEndpoint[]] =
            await Promise.all([
                // The busiest clients of each request method are enough to find those of each kind.
                this.usageQuery(window, hasServiceAccounts, null)
                    .with('clients', (builder: Knex.QueryBuilder) => {
                        void builder
                            .select(
                                'request_method',
                                'client_version',
                                'user_agent',
                            )
                            .sum({ call_count: 'call_count' })
                            .from('usage')
                            .where('is_current', true)
                            .where('credential_id', credentialId)
                            .groupBy(
                                'request_method',
                                'client_version',
                                'user_agent',
                            );
                    })
                    .with('ranked', (builder: Knex.QueryBuilder) => {
                        void builder
                            .select('clients.*', {
                                position: this.database.raw(
                                    'row_number() over (partition by request_method order by call_count desc, client_version, user_agent)',
                                ),
                                method_call_count: this.database.raw(
                                    'sum(call_count) over (partition by request_method)',
                                ),
                            })
                            .from('clients');
                    })
                    .select(
                        'request_method',
                        'client_version',
                        'user_agent',
                        'call_count',
                        'method_call_count',
                    )
                    .from('ranked')
                    .where('position', '<=', MAX_FIX_CLIENTS)
                    .orderBy([
                        { column: 'call_count', order: 'desc' },
                        'request_method',
                        'position',
                    ]),
                this.usageQuery(window, hasServiceAccounts, null)
                    .distinct()
                    .select({
                        request_method: 'request_method',
                        method: 'method',
                        route_pattern: 'route_pattern',
                        deprecated_on: this.database.raw(
                            `to_char(deprecated_on, 'YYYY-MM-DD')`,
                        ),
                        remove_on: this.database.raw(
                            `to_char(remove_on, 'YYYY-MM-DD')`,
                        ),
                        replacement_hint: 'replacement_hint',
                    })
                    .from('usage')
                    .where('is_current', true)
                    .where('credential_id', credentialId)
                    .orderBy(['remove_on', 'method', 'route_pattern']),
            ]);

        const kinds = new Map<
            DeprecatedApiUsageFixKind,
            DeprecatedApiUsageCredentialFix
        >();
        const countedMethods = new Set<string>();
        const getFix = (requestMethod: string) => {
            const kind = getDeprecatedApiUsageFixKind(
                toRequestMethod(requestMethod),
            );
            const fix = kinds.get(kind) ?? {
                kind,
                callCount: 0,
                clients: [],
                endpoints: [],
            };
            kinds.set(kind, fix);
            return fix;
        };
        clients.forEach((row) => {
            const fix = getFix(row.request_method);
            if (!countedMethods.has(row.request_method)) {
                countedMethods.add(row.request_method);
                fix.callCount += Number(row.method_call_count);
            }
            if (fix.clients.length < MAX_FIX_CLIENTS) {
                fix.clients.push(toClient(row));
            }
        });
        endpoints.forEach((row) => {
            const fix = getFix(row.request_method);
            const isListed = fix.endpoints.some(
                (endpoint) =>
                    endpoint.method === row.method &&
                    endpoint.routePattern === row.route_pattern,
            );
            if (!isListed) fix.endpoints.push(toEndpoint(row));
        });
        return sortBy([...kinds.values()], (fix) => -fix.callCount);
    }

    /** The values the period's usage can be filtered by, with how many credentials match each. */
    async getFilterOptions(
        window: DeprecatedApiUsageWindow,
    ): Promise<DeprecatedApiUsageFilterOptions> {
        const facet = (
            name: DbUsageFilterOption['facet'],
            column: string,
            label: string,
        ) =>
            this.database
                .select({
                    facet: this.database.raw('?::text', [name]),
                    value: this.database.raw(`${column}::text`),
                    label: this.database.raw(`${label}::text`),
                    credential_count: this.database.raw(
                        'count(distinct credential_id)',
                    ),
                })
                .from('usage')
                .where('is_current', true)
                .groupBy(column);
        const rows: DbUsageFilterOption[] = await this.usageQuery(
            window,
            await this.hasServiceAccounts(),
            null,
        )
            .select('*')
            .from(
                this.database
                    .unionAll([
                        facet('removalStatus', 'removal_status', 'NULL'),
                        facet('authType', 'auth_type', 'NULL'),
                        facet('requestMethod', 'request_method', 'NULL'),
                        facet('project', 'project_uuid', 'max(project_name)'),
                    ])
                    .as('options'),
            )
            .orderBy([
                'facet',
                { column: 'label', nulls: 'first' },
                { column: 'value', nulls: 'first' },
            ]);

        const options: DeprecatedApiUsageFilterOptions = {
            removalStatuses: [],
            authTypes: [],
            requestMethods: [],
            projects: [],
        };
        rows.forEach(({ facet: name, value, label, ...row }) => {
            const credentialCount = Number(row.credential_count);
            if (name === 'project') {
                options.projects.push({
                    projectUuid: value,
                    projectName: label,
                    credentialCount,
                });
            } else if (value === null) {
                throw new UnexpectedDatabaseError(
                    `Deprecated route usage has no ${name}`,
                );
            } else if (name === 'removalStatus') {
                if (!isRemovalStatus(value)) {
                    throw new UnexpectedDatabaseError(
                        `Unknown removal status: ${value}`,
                    );
                }
                options.removalStatuses.push({ value, credentialCount });
            } else if (name === 'authType') {
                options.authTypes.push({
                    value: toAuthType(value),
                    credentialCount,
                });
            } else {
                options.requestMethods.push({
                    value: toRequestMethod(value),
                    credentialCount,
                });
            }
        });
        return options;
    }
}
