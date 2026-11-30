import { useLayoutEffect, useSyncExternalStore } from 'react';

// Lives outside React state: the page that asks for the fold is mounted
// below the shell that draws the sidebar.
let foldRequests = 0;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const getSnapshot = () => foldRequests > 0;

const changeFoldRequests = (delta: 1 | -1): void => {
    const wasFolded = getSnapshot();
    foldRequests += delta;
    if (wasFolded !== getSnapshot())
        listeners.forEach((listener) => listener());
};

/**
 * A page with a sidebar of its own folds the navigation to its rail for as
 * long as that sidebar is on screen. The person's own choice is left alone,
 * so it is back when the page is left.
 */
export const useFoldAppSidebar = (folds: boolean): void => {
    // Before paint, so a page opened directly never shows both sidebars.
    useLayoutEffect(() => {
        if (!folds) return undefined;
        changeFoldRequests(1);
        return () => changeFoldRequests(-1);
    }, [folds]);
};

export const useIsAppSidebarFolded = (): boolean =>
    useSyncExternalStore(subscribe, getSnapshot);
