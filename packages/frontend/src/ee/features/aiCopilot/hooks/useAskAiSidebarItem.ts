import { assertUnreachable } from '@lightdash/common';
import { type MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { getActiveAppSidebarItem } from '../../../../components/AppSidebar/appSidebarNavigation';
import { useAskAiAgentAction } from '../components/AskAiAgentMenuItem/useAskAiAgentAction';
import { requestAiComposerFocus } from '../components/ChatElements/composerFocusRequest';
import { useIsLauncherHidden } from '../components/Launcher/useIsLauncherHidden';
import { store as aiAgentStore } from '../store';
import { closePanel } from '../store/aiAgentLauncherSlice';

type Args = {
    projectUuid: string | undefined;
    askAiUrl: string;
};

type AskAiTrigger = 'shortcut' | 'click';

type AskAiOutcome =
    | 'leave-to-page-button'
    | 'open-panel'
    | 'close-panel'
    | 'focus-composer'
    | 'go-to-page';

/**
 * What asking from the sidebar does: the panel wherever a page can show it,
 * and the Ask AI page everywhere else. A click on the row closes a panel that
 * is already open; the shortcut returns to its composer.
 */
export const resolveAskAi = ({
    trigger,
    hasPageAskAiButton,
    canOpenPanel,
    isPanelOpen,
    isOnAskAiPage,
}: {
    trigger: AskAiTrigger;
    hasPageAskAiButton: boolean;
    canOpenPanel: boolean;
    isPanelOpen: boolean;
    isOnAskAiPage: boolean;
}): AskAiOutcome => {
    // That button answers the shortcut itself, with the page's content.
    if (trigger === 'shortcut' && hasPageAskAiButton) {
        return 'leave-to-page-button';
    }
    if (canOpenPanel) {
        return trigger === 'click' && isPanelOpen
            ? 'close-panel'
            : 'open-panel';
    }
    if (trigger === 'shortcut' && isOnAskAiPage) return 'focus-composer';
    return 'go-to-page';
};

const isPlainClick = (event: MouseEvent): boolean =>
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey;

export const useAskAiSidebarItem = ({ projectUuid, askAiUrl }: Args) => {
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const isOnAskAiPage = getActiveAppSidebarItem(pathname) === 'askAi';
    const isLauncherHidden = useIsLauncherHidden();
    const fromShortcut = useAskAiAgentAction({
        projectUuid,
        clickedFrom: 'keyboard_shortcut',
    });
    const fromClick = useAskAiAgentAction({
        projectUuid,
        clickedFrom: 'sidebar',
    });

    const ask = (trigger: AskAiTrigger): AskAiOutcome => {
        const action = trigger === 'click' ? fromClick : fromShortcut;
        const launcher = aiAgentStore.getState().aiAgentLauncher;
        const outcome = resolveAskAi({
            trigger,
            hasPageAskAiButton: launcher.hasPageAskAiButton,
            canOpenPanel: action.canAsk && !isLauncherHidden,
            isPanelOpen: launcher.mode === 'panel-open',
            isOnAskAiPage,
        });
        switch (outcome) {
            case 'open-panel':
                action.handleClick();
                requestAiComposerFocus();
                return outcome;
            case 'close-panel':
                aiAgentStore.dispatch(closePanel());
                return outcome;
            case 'focus-composer':
                if (!requestAiComposerFocus()) void navigate(askAiUrl);
                return outcome;
            case 'go-to-page':
                // The row is a link: a click follows it by itself.
                if (trigger === 'shortcut') void navigate(askAiUrl);
                return outcome;
            case 'leave-to-page-button':
                return outcome;
            default:
                return assertUnreachable(outcome, 'Unknown Ask AI outcome');
        }
    };

    return {
        onShortcut: () => {
            ask('shortcut');
        },
        // A modified click still opens the Ask AI page, in a new tab or window.
        onClick: (event: MouseEvent<HTMLAnchorElement>) => {
            if (!isPlainClick(event)) return;
            if (ask('click') !== 'go-to-page') event.preventDefault();
        },
    };
};
