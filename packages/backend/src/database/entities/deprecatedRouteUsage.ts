import { Knex } from 'knex';

export const DeprecatedRouteUsageTableName = 'deprecated_route_usage';

export type DbDeprecatedRouteUsage = {
    deprecated_route_usage_uuid: string;
    organization_uuid: string;
    usage_date: Date;
    usage_key: string;
    method: string;
    route_pattern: string;
    project_uuid: string | null;
    auth_type: string;
    user_uuid: string | null;
    personal_access_token_uuid: string | null;
    service_account_uuid: string | null;
    oauth_client_id: string | null;
    request_method: string;
    credential_label: string | null;
    client_version: string | null;
    user_agent: string | null;
    deprecated_on: Date;
    remove_on: Date;
    replacement_hint: string | null;
    // bigint, returned by pg as a string
    call_count: string;
    first_seen_at: Date;
    last_seen_at: Date;
};

type CreateDbDeprecatedRouteUsage = Omit<
    DbDeprecatedRouteUsage,
    | 'deprecated_route_usage_uuid'
    | 'usage_date'
    | 'deprecated_on'
    | 'remove_on'
    | 'call_count'
> & {
    // `YYYY-MM-DD`
    usage_date: string;
    deprecated_on: string;
    remove_on: string;
    call_count: number;
};

export type DeprecatedRouteUsageTable = Knex.CompositeTableType<
    DbDeprecatedRouteUsage,
    CreateDbDeprecatedRouteUsage
>;
