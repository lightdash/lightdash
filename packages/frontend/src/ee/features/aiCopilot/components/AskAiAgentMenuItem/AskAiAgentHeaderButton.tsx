import { Button } from '@mantine/core';
import { useEffect, type FC } from 'react';
import { useIsLeftNavigationShown } from '../../../../../components/AppSidebar/useIsLeftNavigationShown';
import { type AiAgentAskClickedSource } from '../../../../../providers/Tracking/types';
import { store as aiAgentStore } from '../../store';
import { setHasPageAskAiButton } from '../../store/aiAgentLauncherSlice';
import { AiAgentIcon } from '../AiAgentIcon';
import { useAskAiAgentAction } from './useAskAiAgentAction';

type Props = {
    projectUuid: string | undefined;
    chartUuid?: string;
    sqlChartUuid?: string;
    dashboardUuid?: string;
    dataAppUuid?: string;
    documentUuid?: string;
    clickedFrom: AiAgentAskClickedSource;
};

/**
 * Labelled page-header button that asks the AI agent about this content in
 * the launcher panel. While it is on screen it stands in for the floating
 * launcher's own Ask AI button.
 * Renders nothing without the left navigation, when AI agents are not
 * enabled, the user lacks permission, or no default agent can be resolved.
 */
export const AskAiAgentHeaderButton: FC<Props> = (props) => {
    const isLeftNavigationShown = useIsLeftNavigationShown();
    const { canAsk, handleClick } = useAskAiAgentAction(props);
    const isShown = isLeftNavigationShown && canAsk;

    useEffect(() => {
        if (!isShown) return undefined;
        aiAgentStore.dispatch(setHasPageAskAiButton(true));
        return () => {
            aiAgentStore.dispatch(setHasPageAskAiButton(false));
        };
    }, [isShown]);

    if (!isShown) return null;

    return (
        <Button
            variant="subtle"
            size="xs"
            px="xs"
            leftSection={<AiAgentIcon size={14} />}
            onClick={handleClick}
        >
            Ask AI
        </Button>
    );
};
