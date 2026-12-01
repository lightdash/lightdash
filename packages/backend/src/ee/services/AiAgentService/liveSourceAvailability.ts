import type { AgentUnavailableLiveSourceReason } from '../ai/types/aiAgent';

/** Why a live data source is closed to an agent's user, or null when it's open. Unverified users come first: their access can't be judged. */
export const getUnavailableLiveSourceReason = ({
    isUserVerified,
    canUse,
    isTagged,
}: {
    isUserVerified: boolean;
    canUse: boolean;
    isTagged: boolean;
}): AgentUnavailableLiveSourceReason | null => {
    if (!isUserVerified) return 'unverified_user';
    if (!canUse) return 'no_access';
    if (!isTagged) return 'agent_tags';
    return null;
};
