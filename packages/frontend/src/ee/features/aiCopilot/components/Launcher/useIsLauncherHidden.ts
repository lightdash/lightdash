import { useMatches } from 'react-router';
import { useIsLeftNavigationShown } from '../../../../../components/AppSidebar/useIsLeftNavigationShown';

type LauncherRouteHandle = {
    hideAILauncher?: boolean;
    hideAILauncherInEditMode?: boolean;
};

// Routes opt out of the launcher by setting `handle: { hideAILauncher: true }`
// on their RouteObject; the flag is inherited by all child routes.
// `hideAILauncherInEditMode` opts out only while the route's `:mode` is `edit`,
// and only with the left navigation.
export const useIsLauncherHidden = () => {
    const matches = useMatches();
    const isLeftNavigationShown = useIsLeftNavigationShown();
    const handles = matches.map(
        (m) => m.handle as LauncherRouteHandle | undefined,
    );
    const isEditing = matches.some((m) => m.params.mode === 'edit');
    return (
        handles.some((handle) => handle?.hideAILauncher) ||
        (isLeftNavigationShown &&
            isEditing &&
            handles.some((handle) => handle?.hideAILauncherInEditMode))
    );
};
