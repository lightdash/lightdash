import { type LiveSource } from '@lightdash/common';
import { useLiveSources } from './hooks/useLiveSources';
import { useLiveSourceActions } from './liveSourceActions';

/** The listed live source behind a source id, for those who manage it. */
export const useManagedLiveSource = (
    projectUuid: string,
    connectionUuid: string | undefined,
): LiveSource | null => {
    const actions = useLiveSourceActions();
    const { data } = useLiveSources(
        actions && connectionUuid ? projectUuid : undefined,
    );
    const connection = data?.find(
        (candidate) => candidate.externalConnectionUuid === connectionUuid,
    );
    return actions && connection ? connection : null;
};
