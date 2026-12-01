import { describe, expect, it } from 'vitest';
import { getUnavailableLiveSourceReason } from './liveSourceAvailability';

describe('getUnavailableLiveSourceReason', () => {
    it.each([
        ['open', true, true, true, null],
        [
            'closed to a user who cannot query it',
            true,
            false,
            true,
            'no_access',
        ],
        ['closed by agent tags', true, true, false, 'agent_tags'],
        ['blamed on access before tags', true, false, false, 'no_access'],
        [
            'closed to an unverified Slack user',
            false,
            true,
            true,
            'unverified_user',
        ],
    ] as const)(
        'a source is %s',
        (_case, isUserVerified, canUse, isTagged, reason) => {
            expect(
                getUnavailableLiveSourceReason({
                    isUserVerified,
                    canUse,
                    isTagged,
                }),
            ).toBe(reason);
        },
    );
});
