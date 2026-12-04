import { Button } from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import { useEffect, type FC } from 'react';
import {
    formatSidebarShortcutLabel,
    SIDEBAR_ITEM_SHORTCUTS,
    toSidebarHotkeyItem,
    useSidebarShortcutLabel,
} from '../../../../../components/AppSidebar/sidebarShortcuts';
import { useIsLeftNavigationShown } from '../../../../../components/AppSidebar/useIsLeftNavigationShown';
import { KeysHint } from '../../../../../components/common/Dashboard/ShortcutHint';
import { type AiAgentAskClickedSource } from '../../../../../providers/Tracking/types';
import { store as aiAgentStore } from '../../store';
import { setHasPageAskAiButton } from '../../store/aiAgentLauncherSlice';
import { AiAgentIcon } from '../AiAgentIcon';
import { requestAiComposerFocus } from '../ChatElements/composerFocusRequest';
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

    const shortcutLabel = useSidebarShortcutLabel(SIDEBAR_ITEM_SHORTCUTS.askAi);
    useHotkeys(
        isShown
            ? [
                  toSidebarHotkeyItem(SIDEBAR_ITEM_SHORTCUTS.askAi, () => {
                      handleClick();
                      requestAiComposerFocus();
                  }),
              ]
            : [],
    );

    if (!isShown) return null;

    return (
        <KeysHint
            keys={formatSidebarShortcutLabel(shortcutLabel)}
            position="corner"
        >
            <Button
                variant="subtle"
                size="xs"
                px="xs"
                leftSection={<AiAgentIcon size={14} />}
                onClick={handleClick}
            >
                Ask AI
            </Button>
        </KeysHint>
    );
};
