import {
    RequestMethod,
    type DeprecatedApiUsageCredential,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    DEFAULT_SORT,
    EMPTY_FILTERS,
    formatDay,
    formatLastSeen,
    fromTableSorting,
    getClientLabel,
    getCredentialName,
    getRemovalStatus,
    getTrend,
    hasActiveFilters,
    toTableSorting,
} from './utils';

const NOW = new Date('2026-12-16T12:00:00Z');

const credential = (
    overrides: Partial<DeprecatedApiUsageCredential> = {},
): DeprecatedApiUsageCredential => ({
    credentialId: 'credential-1',
    authType: 'pat',
    label: 'ci deploy token',
    userName: 'Dana Okafor',
    userEmail: 'dana@example.com',
    oauthClientName: null,
    credentialExists: true,
    lastClient: {
        requestMethod: RequestMethod.CLI_CI,
        clientVersion: '0.3300.2',
        userAgent: null,
    },
    callCount: 10,
    previousPeriodCallCount: null,
    endpointCount: 1,
    lastSeenAt: NOW.toISOString(),
    ...overrides,
});

describe('getRemovalStatus', () => {
    it('is overdue on and after the removal date', () => {
        expect(getRemovalStatus('2026-12-16', NOW)).toBe('overdue');
        expect(getRemovalStatus('2025-05-17', NOW)).toBe('overdue');
    });

    it('is soon within 30 days and later after that', () => {
        expect(getRemovalStatus('2026-12-17', NOW)).toBe('soon');
        expect(getRemovalStatus('2027-01-15', NOW)).toBe('soon');
        expect(getRemovalStatus('2027-01-16', NOW)).toBe('later');
    });
});

describe('formatDay', () => {
    it('keeps the day whatever the time zone', () => {
        expect(formatDay('2027-01-15')).toBe('15 Jan 2027');
    });
});

describe('formatLastSeen', () => {
    const now = new Date('2026-12-16T12:00:00Z');

    it('measures back from now', () => {
        expect(formatLastSeen('2026-12-16T11:10:00Z', now)).toBe(
            '50 minutes ago',
        );
    });

    it('never reads as a time to come', () => {
        expect(formatLastSeen('2026-12-16T12:15:00Z', now)).toBe(
            '0 seconds ago',
        );
    });
});

describe('getTrend', () => {
    it('reports the change against the previous period', () => {
        expect(getTrend(150, 100)).toEqual({ kind: 'up', percent: 50 });
        expect(getTrend(50, 100)).toEqual({ kind: 'down', percent: 50 });
        expect(getTrend(100, 100)).toEqual({ kind: 'flat' });
    });

    it('calls usage new when there was none before', () => {
        expect(getTrend(5, 0)).toEqual({ kind: 'new' });
        expect(getTrend(0, 0)).toEqual({ kind: 'flat' });
    });
});

describe('getCredentialName', () => {
    it('names a token or service account by its description', () => {
        expect(getCredentialName(credential())).toBe('ci deploy token');
        expect(
            getCredentialName(
                credential({ authType: 'service-account', label: null }),
            ),
        ).toBe('Unnamed token');
    });

    it('names the other credentials by what they are', () => {
        expect(
            getCredentialName(
                credential({
                    authType: 'oauth',
                    oauthClientName: 'Ops portal',
                }),
            ),
        ).toBe('Ops portal');
        expect(getCredentialName(credential({ authType: 'session' }))).toBe(
            'Dana Okafor',
        );
        expect(getCredentialName(credential({ authType: 'jwt' }))).toBe(
            'Embedded content',
        );
    });
});

describe('getClientLabel', () => {
    it('shows the version a known client reported', () => {
        expect(getClientLabel(credential().lastClient)).toBe(
            'CLI in CI 0.3300.2',
        );
    });

    it('describes an unrecognised client by its user agent', () => {
        expect(
            getClientLabel({
                requestMethod: RequestMethod.UNKNOWN,
                clientVersion: null,
                userAgent: 'python-requests/2.31.0',
            }),
        ).toBe('python-requests/2.31.0');
        expect(
            getClientLabel({
                requestMethod: RequestMethod.UNKNOWN,
                clientVersion: null,
                userAgent: null,
            }),
        ).toBe('Script or other client');
    });
});

describe('hasActiveFilters', () => {
    it('ignores a blank search', () => {
        expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
        expect(hasActiveFilters({ ...EMPTY_FILTERS, search: '  ' })).toBe(
            false,
        );
        expect(hasActiveFilters({ ...EMPTY_FILTERS, authTypes: ['pat'] })).toBe(
            true,
        );
    });
});

describe('table sorting', () => {
    it('round-trips a sort and falls back to the default', () => {
        const sort = { field: 'lastSeen' as const, desc: false };
        expect(fromTableSorting(toTableSorting(sort))).toEqual(sort);
        expect(fromTableSorting([])).toEqual(DEFAULT_SORT);
        expect(fromTableSorting([{ id: 'unknown', desc: true }])).toEqual(
            DEFAULT_SORT,
        );
    });
});
