import type { AgentUnavailableLiveSourceReason } from '../ai/types/aiAgent';

/**
 * Why a live data source is closed to an agent's user, or null when it's open.
 * Agent tags come first because they don't depend on the user, so signing in or
 * getting access wouldn't help. Unverified users come next: their access can't be judged.
 */
export const getUnavailableLiveSourceReason = ({
    isUserVerified,
    canUse,
    isTagged,
}: {
    isUserVerified: boolean;
    canUse: boolean;
    isTagged: boolean;
}): AgentUnavailableLiveSourceReason | null => {
    if (!isTagged) return 'agent_tags';
    if (!isUserVerified) return 'unverified_user';
    if (!canUse) return 'no_access';
    return null;
};
