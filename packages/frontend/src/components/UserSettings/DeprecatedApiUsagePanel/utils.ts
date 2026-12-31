import {
    assertUnreachable,
    DEPRECATED_API_USAGE_SOON_WINDOW_DAYS,
    RequestMethod,
    type AuthType,
    type DeprecatedApiUsageClient,
    type DeprecatedApiUsageCredential,
    type DeprecatedApiUsageEndpoint,
    type DeprecatedApiUsageFilters,
    type DeprecatedApiUsageRemovalStatus,
    type DeprecatedApiUsageSort,
    type DeprecatedApiUsageSortField,
} from '@lightdash/common';
import { formatDistanceStrict } from 'date-fns';
import { type ContentTableSortingState } from '../../common/ContentTable';

// Rows fetched per request as the tables scroll.
export const PAGE_SIZE = 25;
export const DEFAULT_SORT: DeprecatedApiUsageSort = {
    field: 'calls',
    desc: true,
};

const SORT_FIELDS: DeprecatedApiUsageSortField[] = ['calls', 'lastSeen'];

export const toTableSorting = (
    sort: DeprecatedApiUsageSort,
): ContentTableSortingState => [{ id: sort.field, desc: sort.desc }];

/** Falls back to the default when the table clears its sort. */
export const fromTableSorting = (
    sorting: ContentTableSortingState,
): DeprecatedApiUsageSort => {
    const [first] = sorting;
    const field = SORT_FIELDS.find((item) => item === first?.id);
    return first && field ? { field, desc: first.desc } : DEFAULT_SORT;
};

/** Formats a `YYYY-MM-DD` day. */
export const formatDay = (day: string): string =>
    new Date(day).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
    });

// Same height the other settings tables use, so the table scrolls inside the page.
export const TABLE_MAX_HEIGHT = 'calc(100dvh - 420px)';
const DAY_MS = 24 * 60 * 60 * 1000;

export const EMPTY_FILTERS: DeprecatedApiUsageFilters = {
    search: '',
    removalStatuses: [],
    authTypes: [],
    projects: [],
    requestMethods: [],
};

export const REMOVAL_STATUS_LABELS: Record<
    DeprecatedApiUsageRemovalStatus,
    string
> = {
    overdue: 'Past removal date',
    soon: `Removed within ${DEPRECATED_API_USAGE_SOON_WINDOW_DAYS} days`,
    later: 'Removed later',
};

export const AUTH_TYPE_LABELS: Record<AuthType, string> = {
    pat: 'Personal access token',
    'service-account': 'Service account',
    oauth: 'OAuth app',
    jwt: 'Embed',
    session: 'Browser session',
};

/** `removeOn` is a `YYYY-MM-DD` day; the endpoint goes at the start of it, UTC. */
export const getRemovalStatus = (
    removeOn: string,
    now: Date,
): DeprecatedApiUsageRemovalStatus => {
    const daysLeft = (new Date(removeOn).getTime() - now.getTime()) / DAY_MS;
    if (daysLeft <= 0) return 'overdue';
    return daysLeft <= DEPRECATED_API_USAGE_SOON_WINDOW_DAYS ? 'soon' : 'later';
};

export const getRequestMethodLabel = (requestMethod: RequestMethod): string => {
    switch (requestMethod) {
        case RequestMethod.CLI:
            return 'CLI';
        case RequestMethod.CLI_CI:
            return 'CLI in CI';
        case RequestMethod.WEB_APP:
            return 'Web app';
        case RequestMethod.SDK:
            return 'SDK';
        case RequestMethod.GSHEETS_ADDON:
            return 'Google Sheets add-on';
        case RequestMethod.HEADLESS_BROWSER:
            return 'Scheduled delivery';
        case RequestMethod.BACKEND:
            return 'Server';
        case RequestMethod.DESKTOP:
            return 'Desktop app';
        case RequestMethod.UNKNOWN:
            return 'Script or other client';
        default:
            return assertUnreachable(requestMethod, 'Unknown request method');
    }
};

export const getCredentialName = (
    credential: Pick<
        DeprecatedApiUsageCredential,
        'authType' | 'label' | 'oauthClientName' | 'userName'
    >,
): string => {
    switch (credential.authType) {
        case 'pat':
        case 'service-account':
            return credential.label ?? 'Unnamed token';
        case 'oauth':
            return credential.oauthClientName ?? 'Unknown OAuth app';
        case 'jwt':
            return 'Embedded content';
        case 'session':
            return credential.userName ?? 'Unknown user';
        default:
            return assertUnreachable(credential.authType, 'Unknown auth type');
    }
};

/** An unrecognised client is best described by its user agent. */
export const getClientLabel = (client: DeprecatedApiUsageClient): string => {
    if (client.requestMethod === RequestMethod.UNKNOWN && client.userAgent) {
        return client.userAgent;
    }
    const label = getRequestMethodLabel(client.requestMethod);
    return client.clientVersion ? `${label} ${client.clientVersion}` : label;
};

/** `date` is an ISO timestamp. A call made after `now` was read counts as just made. */
export const formatLastSeen = (date: string, now: Date): string => {
    const seenAt = new Date(date);
    return formatDistanceStrict(seenAt > now ? now : seenAt, now, {
        addSuffix: true,
    });
};

export const getEndpointId = (endpoint: DeprecatedApiUsageEndpoint): string =>
    `${endpoint.method} ${endpoint.routePattern}`;

export type Trend =
    | { kind: 'new' }
    | { kind: 'flat' }
    | { kind: 'up' | 'down'; percent: number };

export const getTrend = (current: number, previous: number): Trend => {
    if (previous === 0)
        return current === 0 ? { kind: 'flat' } : { kind: 'new' };
    const percent = Math.round(((current - previous) / previous) * 100);
    if (percent === 0) return { kind: 'flat' };
    return { kind: percent > 0 ? 'up' : 'down', percent: Math.abs(percent) };
};

export const hasActiveFilters = (filters: DeprecatedApiUsageFilters): boolean =>
    filters.search.trim() !== '' ||
    filters.removalStatuses.length > 0 ||
    filters.authTypes.length > 0 ||
    filters.projects.length > 0 ||
    filters.requestMethods.length > 0;
