import { RequestMethod } from '@lightdash/common';
import {
    flushDeprecatedRouteUsage,
    MAX_BUFFERED_KEYS,
    recordDeprecatedRouteCall,
    restoreDeprecatedRouteUsage,
    type DeprecatedRouteCall,
} from './deprecatedRouteUsageRecorder';

const call: DeprecatedRouteCall = {
    organizationUuid: 'org-1',
    method: 'POST',
    routePattern: '/api/v1/projects/:projectUuid/sqlQuery',
    projectUuid: 'project-1',
    authType: 'pat',
    userUuid: 'user-1',
    personalAccessTokenUuid: 'pat-1',
    serviceAccountUuid: null,
    oauthClientId: null,
    requestMethod: RequestMethod.UNKNOWN,
    credentialLabel: 'ci export',
    clientVersion: null,
    userAgent: 'python-requests/2.31',
    deprecatedOn: new Date('2025-02-17T00:00:00Z'),
    removeOn: new Date('2025-05-17T00:00:00Z'),
    replacementHint: 'Use the v2 endpoint instead.',
};

describe('deprecatedRouteUsageRecorder', () => {
    beforeEach(() => {
        flushDeprecatedRouteUsage();
    });

    it('counts repeated calls of one caller on one route as one increment', () => {
        recordDeprecatedRouteCall(call, new Date('2026-12-11T10:00:00Z'));
        recordDeprecatedRouteCall(call, new Date('2026-12-11T10:05:00Z'));
        recordDeprecatedRouteCall(call, new Date('2026-12-11T10:09:00Z'));

        const { increments, droppedCalls } = flushDeprecatedRouteUsage();

        expect(droppedCalls).toBe(0);
        expect(increments).toHaveLength(1);
        expect(increments[0]).toMatchObject({
            ...call,
            usageDate: '2026-12-11',
            callCount: 3,
            firstSeenAt: new Date('2026-12-11T10:00:00Z'),
            lastSeenAt: new Date('2026-12-11T10:09:00Z'),
        });
    });

    it.each<[string, Partial<DeprecatedRouteCall>]>([
        ['organization', { organizationUuid: 'org-2' }],
        ['method', { method: 'GET' }],
        ['route', { routePattern: '/api/v1/saved/:chartUuid/results' }],
        ['project', { projectUuid: null }],
        ['authentication type', { authType: 'session' }],
        ['user', { userUuid: 'user-2' }],
        ['personal access token', { personalAccessTokenUuid: 'pat-2' }],
        ['service account', { serviceAccountUuid: 'sa-1' }],
        ['oauth client', { oauthClientId: 'client-1' }],
        ['request method', { requestMethod: RequestMethod.CLI }],
    ])('keeps a separate increment per %s', (_, difference) => {
        const now = new Date('2026-12-11T10:00:00Z');
        recordDeprecatedRouteCall(call, now);
        recordDeprecatedRouteCall({ ...call, ...difference }, now);

        const { increments } = flushDeprecatedRouteUsage();

        expect(increments).toHaveLength(2);
        expect(new Set(increments.map((i) => i.usageKey)).size).toBe(
            'organizationUuid' in difference ? 1 : 2,
        );
    });

    it('keeps calls on either side of midnight UTC on their own day', () => {
        recordDeprecatedRouteCall(call, new Date('2026-12-11T23:59:59Z'));
        recordDeprecatedRouteCall(call, new Date('2026-12-12T00:00:01Z'));

        const { increments } = flushDeprecatedRouteUsage();

        expect(increments.map((i) => [i.usageDate, i.callCount])).toEqual([
            ['2026-12-11', 1],
            ['2026-12-12', 1],
        ]);
    });

    it('keeps the last client details seen, without losing them to a call that has none', () => {
        recordDeprecatedRouteCall(
            { ...call, clientVersion: '0.3405.0', userAgent: 'old agent' },
            new Date('2026-12-11T10:00:00Z'),
        );
        recordDeprecatedRouteCall(
            { ...call, clientVersion: null, userAgent: 'new agent' },
            new Date('2026-12-11T11:00:00Z'),
        );

        const { increments } = flushDeprecatedRouteUsage();

        expect(increments[0]).toMatchObject({
            clientVersion: '0.3405.0',
            userAgent: 'new agent',
        });
    });

    it('empties the buffer on flush', () => {
        recordDeprecatedRouteCall(call, new Date('2026-12-11T10:00:00Z'));
        flushDeprecatedRouteUsage();

        expect(flushDeprecatedRouteUsage()).toEqual({
            increments: [],
            droppedCalls: 0,
        });
    });

    it('stops taking new callers when the buffer is full and reports what it dropped', () => {
        const now = new Date('2026-12-11T10:00:00Z');
        for (let i = 0; i < MAX_BUFFERED_KEYS; i += 1) {
            recordDeprecatedRouteCall({ ...call, userUuid: `user-${i}` }, now);
        }
        recordDeprecatedRouteCall({ ...call, userUuid: 'one-too-many' }, now);
        recordDeprecatedRouteCall({ ...call, userUuid: 'one-too-many' }, now);
        // A caller already in the buffer is still counted.
        recordDeprecatedRouteCall({ ...call, userUuid: 'user-0' }, now);

        const { increments, droppedCalls } = flushDeprecatedRouteUsage();

        expect(increments).toHaveLength(MAX_BUFFERED_KEYS);
        expect(droppedCalls).toBe(2);
        expect(increments.find((i) => i.userUuid === 'user-0')?.callCount).toBe(
            2,
        );
    });

    it('adds restored increments to the calls recorded since the flush', () => {
        recordDeprecatedRouteCall(call, new Date('2026-12-11T10:00:00Z'));
        recordDeprecatedRouteCall(call, new Date('2026-12-11T10:01:00Z'));
        const failed = flushDeprecatedRouteUsage().increments;
        recordDeprecatedRouteCall(call, new Date('2026-12-11T10:02:00Z'));

        restoreDeprecatedRouteUsage(failed);
        const { increments } = flushDeprecatedRouteUsage();

        expect(increments).toHaveLength(1);
        expect(increments[0]).toMatchObject({
            usageKey: failed[0].usageKey,
            callCount: 3,
            firstSeenAt: new Date('2026-12-11T10:00:00Z'),
            lastSeenAt: new Date('2026-12-11T10:02:00Z'),
        });
    });
});
