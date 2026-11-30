import { useEffect, useRef } from 'react';
import useTracking from '../../../../../providers/Tracking/useTracking';
import { EventName } from '../../../../../types/Events';
import { type SetupGuideRow } from './setupGuideModel';
import { type SetupGuideState } from './useSetupGuide';

export const rowProperties = (row: SetupGuideRow, projectUuid: string) => ({
    surface: 'setup_guide' as const,
    projectId: projectUuid,
    rowId: row.id,
    actionKey: row.actionKey,
});

type SkipState = Pick<
    SetupGuideState,
    'skipAction' | 'skipRow' | 'restoreAction' | 'restoreRow'
>;

export const useSetupGuideRowActions = (
    projectUuid: string,
    guide: SkipState,
) => {
    const { track } = useTracking();
    return {
        onSkip: (row: SetupGuideRow) => {
            if (row.actionKey) {
                guide.skipAction(row.actionKey);
            } else {
                guide.skipRow(row.id);
            }
            track({
                name: EventName.HOMEPAGE_RECOMMENDED_ACTION_SKIPPED,
                properties: {
                    ...rowProperties(row, projectUuid),
                    choice: null,
                },
            });
        },
        onRestore: (row: SetupGuideRow) => {
            if (row.actionKey) {
                guide.restoreAction(row.actionKey);
            } else {
                guide.restoreRow(row.id);
            }
            track({
                name: EventName.HOMEPAGE_RECOMMENDED_ACTION_RESTORED,
                properties: {
                    ...rowProperties(row, projectUuid),
                    choice: null,
                },
            });
        },
    };
};

/** Reports the checklist once per mount, the first time it is on screen. */
export const useTrackSetupGuideImpression = ({
    projectUuid,
    isShown,
    completed,
    total,
    isMinimized,
}: {
    projectUuid: string;
    isShown: boolean;
    completed: number;
    total: number;
    isMinimized: boolean;
}) => {
    const { track } = useTracking();
    const hasTrackedImpression = useRef(false);
    useEffect(() => {
        if (!isShown || hasTrackedImpression.current) return;
        hasTrackedImpression.current = true;
        track({
            name: EventName.HOMEPAGE_RECOMMENDED_ACTION_IMPRESSION,
            properties: {
                surface: 'setup_guide',
                projectId: projectUuid,
                rowId: null,
                actionKey: null,
                choice: null,
                completedCount: completed,
                totalCount: total,
                isMinimized,
            },
        });
    }, [isShown, track, projectUuid, completed, total, isMinimized]);
};
