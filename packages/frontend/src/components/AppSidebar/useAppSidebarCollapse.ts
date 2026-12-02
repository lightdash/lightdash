import { useHotkeys, useLocalStorage } from '@mantine/hooks';
import { useCallback, useState } from 'react';
import { useIsAppSidebarFolded } from './appSidebarFold';

const APP_SIDEBAR_COLLAPSED_STORAGE_KEY = 'app-sidebar:collapsed';
const APP_SIDEBAR_TOGGLE_HOTKEY = 'mod+B';

type AppSidebarCollapse = {
    isCollapsed: boolean;
    /** The page asked for the rail; the person's own choice is unchanged. */
    isFoldedByPage: boolean;
    setIsCollapsed: (collapsed: boolean) => void;
};

export const useAppSidebarCollapse = (): AppSidebarCollapse => {
    const [isCollapsedByChoice, setIsCollapsedByChoice] =
        useLocalStorage<boolean>({
            key: APP_SIDEBAR_COLLAPSED_STORAGE_KEY,
            defaultValue: false,
            getInitialValueInEffect: false,
        });
    const isFoldedByPage = useIsAppSidebarFolded();
    // Opening the sidebar on a page that folds it lasts for that visit only.
    const [isOpenedOverFold, setIsOpenedOverFold] = useState(false);
    if (!isFoldedByPage && isOpenedOverFold) setIsOpenedOverFold(false);

    const isCollapsed = isFoldedByPage
        ? !isOpenedOverFold
        : isCollapsedByChoice;

    const setIsCollapsed = useCallback(
        (collapsed: boolean) =>
            isFoldedByPage
                ? setIsOpenedOverFold(!collapsed)
                : setIsCollapsedByChoice(collapsed),
        [isFoldedByPage, setIsCollapsedByChoice],
    );

    useHotkeys([
        [APP_SIDEBAR_TOGGLE_HOTKEY, () => setIsCollapsed(!isCollapsed)],
    ]);

    return { isCollapsed, isFoldedByPage, setIsCollapsed };
};
