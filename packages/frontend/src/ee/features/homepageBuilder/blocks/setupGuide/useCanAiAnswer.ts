import { useLiveSources } from '../../../../../features/liveSources/hooks/useLiveSources';
import { useLiveSourcesAvailability } from '../../../../../features/liveSources/hooks/useLiveSourcesAvailability';
import { type RecommendedActionsState } from '../useRecommendedActions';

// Live sources compile into explores, so AI can answer before a warehouse
export const useCanAiAnswer = (
    projectUuid: string,
    actions: RecommendedActionsState,
) => {
    const { isAvailable } = useLiveSourcesAvailability();
    const connections = useLiveSources(isAvailable ? projectUuid : undefined);
    return {
        isLoading: connections.isInitialLoading,
        canAnswer:
            actions.statuses['connect-warehouse'].isComplete ||
            (connections.data ?? []).length > 0,
    };
};
