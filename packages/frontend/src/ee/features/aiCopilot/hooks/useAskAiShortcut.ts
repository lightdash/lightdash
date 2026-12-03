import { useLocation, useNavigate } from 'react-router';
import { getActiveAppSidebarItem } from '../../../../components/AppSidebar/appSidebarNavigation';
import { useAskAiAgentAction } from '../components/AskAiAgentMenuItem/useAskAiAgentAction';
import { requestAiComposerFocus } from '../components/ChatElements/composerFocusRequest';
import { useIsLauncherHidden } from '../components/Launcher/useIsLauncherHidden';
import { store as aiAgentStore } from '../store';

type Args = {
    projectUuid: string | undefined;
    askAiUrl: string;
};

/**
 * What the Ask AI shortcut does: the panel beside content that can be asked
 * about, and the Ask AI page everywhere else.
 */
export const useAskAiShortcut = ({ projectUuid, askAiUrl }: Args) => {
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const isOnAskAiPage = getActiveAppSidebarItem(pathname) === 'askAi';
    const isLauncherHidden = useIsLauncherHidden();
    const { canAsk, handleClick } = useAskAiAgentAction({
        projectUuid,
        clickedFrom: 'keyboard_shortcut',
    });

    return () => {
        const launcher = aiAgentStore.getState().aiAgentLauncher;
        // That button answers the shortcut itself, with the page's content.
        if (launcher.hasPageAskAiButton) return;

        const isContentPage = [
            launcher.currentDashboard,
            launcher.currentDataApp,
            launcher.currentDocument,
        ].some((content) => content?.projectUuid === projectUuid);
        // A panel left open on another page is still where the asking is.
        const isPanelOpen = launcher.mode === 'panel-open';
        if (canAsk && !isLauncherHidden && (isContentPage || isPanelOpen)) {
            handleClick();
            requestAiComposerFocus();
            return;
        }
        if (isOnAskAiPage && requestAiComposerFocus()) return;
        void navigate(askAiUrl);
    };
};
