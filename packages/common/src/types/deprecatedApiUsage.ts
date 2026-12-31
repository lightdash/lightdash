import assertUnreachable from '../utils/assertUnreachable';
import { RequestMethod } from './api';
import { type AuthType } from './auth';
import { type KnexPaginatedData } from './knex-paginate';

/** Days of usage a list covers, ending today (UTC). */
export type DeprecatedApiUsagePeriod = 7 | 30;

/** How close an endpoint is to its removal date. */
export type DeprecatedApiUsageRemovalStatus = 'overdue' | 'soon' | 'later';

/** An endpoint removed within this many days counts as `soon`. */
export const DEPRECATED_API_USAGE_SOON_WINDOW_DAYS = 30;

/** Stands for "no project" in the project filter. */
export const DEPRECATED_API_USAGE_NO_PROJECT = 'none';

export const DEPRECATED_API_USAGE_MAX_PAGE_SIZE = 100;

export type DeprecatedApiUsageSortField = 'calls' | 'lastSeen';

export type DeprecatedApiUsageSort = {
    field: DeprecatedApiUsageSortField;
    desc: boolean;
};

export type DeprecatedApiUsageFilters = {
    search: string;
    removalStatuses: DeprecatedApiUsageRemovalStatus[];
    authTypes: AuthType[];
    /** Project uuids, plus `none` for calls outside any project. */
    projects: string[];
    requestMethods: RequestMethod[];
};

export type DeprecatedApiUsageClient = {
    requestMethod: RequestMethod;
    /** Version the CLI or SDK reported. */
    clientVersion: string | null;
    userAgent: string | null;
};

export type DeprecatedApiUsageCredential = {
    /** Identifies the credential in the other usage endpoints. */
    credentialId: string;
    authType: AuthType;
    /** Token or service account description. */
    label: string | null;
    /** The person the credential acts as. Null for service accounts and embeds. */
    userName: string | null;
    userEmail: string | null;
    oauthClientName: string | null;
    /** False once the token or service account was deleted; null when it cannot be checked. */
    credentialExists: boolean | null;
    /** The client that made the most recent call. */
    lastClient: DeprecatedApiUsageClient;
    callCount: number;
    /** Calls in the period before this one; null when that is not kept. */
    previousPeriodCallCount: number | null;
    /** Distinct deprecated endpoints called. */
    endpointCount: number;
    /** ISO timestamp */
    lastSeenAt: string;
};

export type DeprecatedApiUsageEndpoint = {
    method: string;
    /** With `{placeholders}`, e.g. `/api/v1/projects/{projectUuid}/sqlQuery` */
    routePattern: string;
    /** `YYYY-MM-DD` */
    deprecatedOn: string;
    /** `YYYY-MM-DD` */
    removeOn: string;
    replacementHint: string | null;
};

/** One endpoint a credential called, from one project with one client. */
export type DeprecatedApiUsageCredentialCall = {
    endpoint: DeprecatedApiUsageEndpoint;
    projectUuid: string | null;
    /** Null when there is no project, or it is not in this organization any more. */
    projectName: string | null;
    client: DeprecatedApiUsageClient;
    callCount: number;
    /** Calls in the period before this one; null when that is not kept. */
    previousPeriodCallCount: number | null;
    /** ISO timestamp */
    lastSeenAt: string;
};

/** How a caller gets off a deprecated endpoint depends on what makes the call. */
export type DeprecatedApiUsageFixKind = 'cli' | 'sdk' | 'script' | 'builtIn';

export const getDeprecatedApiUsageFixKind = (
    requestMethod: RequestMethod,
): DeprecatedApiUsageFixKind => {
    switch (requestMethod) {
        case RequestMethod.CLI:
        case RequestMethod.CLI_CI:
            return 'cli';
        case RequestMethod.SDK:
            return 'sdk';
        case RequestMethod.UNKNOWN:
            return 'script';
        case RequestMethod.WEB_APP:
        case RequestMethod.GSHEETS_ADDON:
        case RequestMethod.HEADLESS_BROWSER:
        case RequestMethod.BACKEND:
        case RequestMethod.DESKTOP:
            return 'builtIn';
        default:
            return assertUnreachable(requestMethod, 'Unknown request method');
    }
};

/** The calls one credential made with one kind of client. */
export type DeprecatedApiUsageCredentialFix = {
    kind: DeprecatedApiUsageFixKind;
    callCount: number;
    /** The clients of this kind that made the most calls, busiest first. */
    clients: DeprecatedApiUsageClient[];
    endpoints: DeprecatedApiUsageEndpoint[];
};

export type DeprecatedApiUsageFilterOption<T> = {
    value: T;
    /** Credentials with at least one matching call in the period. */
    credentialCount: number;
};

export type DeprecatedApiUsageProjectFilterOption = {
    /** Null for calls outside any project. */
    projectUuid: string | null;
    projectName: string | null;
    credentialCount: number;
};

/** The values the usage lists can be filtered by, for one period. */
export type DeprecatedApiUsageFilterOptions = {
    removalStatuses: DeprecatedApiUsageFilterOption<DeprecatedApiUsageRemovalStatus>[];
    authTypes: DeprecatedApiUsageFilterOption<AuthType>[];
    requestMethods: DeprecatedApiUsageFilterOption<RequestMethod>[];
    projects: DeprecatedApiUsageProjectFilterOption[];
};

export type ApiDeprecatedApiUsageCredentialsResponse = {
    status: 'ok';
    results: KnexPaginatedData<DeprecatedApiUsageCredential[]>;
};

export type ApiDeprecatedApiUsageCredentialCallsResponse = {
    status: 'ok';
    results: KnexPaginatedData<DeprecatedApiUsageCredentialCall[]>;
};

export type ApiDeprecatedApiUsageCredentialFixesResponse = {
    status: 'ok';
    results: DeprecatedApiUsageCredentialFix[];
};

export type ApiDeprecatedApiUsageFilterOptionsResponse = {
    status: 'ok';
    results: DeprecatedApiUsageFilterOptions;
};
