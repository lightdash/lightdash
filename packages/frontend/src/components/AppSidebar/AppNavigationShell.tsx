import { AppShell, useAppShellResize } from '@mantine/core';
import { useLocalStorage, useMediaQuery } from '@mantine/hooks';
import { clamp } from 'es-toolkit/compat';
import { type FC, type ReactNode } from 'react';
import useFullscreen from '../../providers/Fullscreen/useFullscreen';
import { PAGE_SCROLLER_ID } from '../../utils/pageScroller';
import {
    APP_ASIDE_MAX_WIDTH,
    APP_ASIDE_MIN_WIDTH,
    APP_ASIDE_WIDTH,
    APP_PREVIEW_GUTTER_HEIGHT,
    APP_SIDEBAR_COLLAPSE_THRESHOLD,
    APP_SIDEBAR_MAX_WIDTH,
    APP_SIDEBAR_MIN_WIDTH,
    APP_SIDEBAR_NARROW_WINDOW_QUERY,
    APP_SIDEBAR_RAIL_WIDTH,
    APP_SIDEBAR_WIDTH,
} from '../common/Page/constants';
import NavBar from '../NavBar';
import { NavBarRoot } from '../NavBar/NavBarRoot';
import { SharedSignInExpiryListener } from '../NavBar/SharedSignInExpiryListener';
import { useNavBarState } from '../NavBar/useNavBarState';
import { APP_ASIDE_HOST_ID, APP_ASIDE_ID, useIsAppAsideOpen } from './appAside';
import { AppSidebar } from './AppSidebar';
import classes from './AppSidebar.module.css';
import { useFoldAppSidebar } from './appSidebarFold';
import { APP_SIDEBAR_ID } from './appSidebarNavigation';
import { DashboardChartGutter } from './DashboardChartGutter';
import { ImpersonationNotch } from './ImpersonationNotch';
import { useAppSidebarCollapse } from './useAppSidebarCollapse';
import {
    useEndDashboardChartTaskOnLeave,
    useShowsDashboardChartNotice,
} from './useDashboardChartNotice';
import { useIsLeftNavigationShown } from './useIsLeftNavigationShown';
import { WorkspaceNoticeGutter } from './WorkspaceNoticeGutter';

const APP_SIDEBAR_WIDTH_STORAGE_KEY = 'app-sidebar:width';

const APP_ASIDE_WIDTH_STORAGE_KEY = 'app-aside:width';

const APP_ASIDE_RESIZE_OPTIONS = {
    min: APP_ASIDE_MIN_WIDTH,
    max: APP_ASIDE_MAX_WIDTH,
    label: 'Resize panel',
};

const APP_SIDEBAR_RESIZE_OPTIONS = {
    min: APP_SIDEBAR_MIN_WIDTH,
    max: APP_SIDEBAR_MAX_WIDTH,
    collapseThreshold: APP_SIDEBAR_COLLAPSE_THRESHOLD,
    label: 'Resize sidebar',
};

// A drag leaves the resize edge focused, and the next key press would then
// show its focus line until something else takes focus.
const blurResizeEdge = () => {
    const focused = document.activeElement;
    if (
        focused instanceof HTMLElement &&
        focused.getAttribute('role') === 'separator' &&
        focused.closest(`#${APP_SIDEBAR_ID}, #${APP_ASIDE_ID}`) !== null
    ) {
        focused.blur();
    }
};

const SidebarShell: FC<{ children: ReactNode }> = ({ children }) => {
    const { isFullscreen } = useFullscreen();
    const {
        activeProjectUuid,
        projectUrlIdentifier,
        isLoadingActiveProject,
        isImpersonating,
        notice,
    } = useNavBarState();
    // Editing or creating a chart for a dashboard is a task with a way out,
    // which outranks what kind of project this is. Only viewing one is not.
    useEndDashboardChartTaskOnLeave();
    const showsDashboardChartNotice = useShowsDashboardChartNotice();
    // Impersonation can run alongside either, so it marks the page itself.
    const hasGutter =
        showsDashboardChartNotice || notice !== null || isImpersonating;
    // Impersonation and sample data change what the whole page means, so the
    // page itself is outlined; impersonation's mark wins when both apply.
    const pageOutline = isImpersonating
        ? 'impersonation'
        : !showsDashboardChartNotice && notice?.type === 'sampleData'
          ? 'sample-data'
          : 'none';
    const isNarrowWindow = useMediaQuery(
        APP_SIDEBAR_NARROW_WINDOW_QUERY,
        false,
        { getInitialValueInEffect: false },
    );
    useFoldAppSidebar(isNarrowWindow);
    const { isCollapsed, isFoldedByPage, setIsCollapsed } =
        useAppSidebarCollapse();
    const [storedWidth, setStoredWidth] = useLocalStorage<number>({
        key: APP_SIDEBAR_WIDTH_STORAGE_KEY,
        defaultValue: APP_SIDEBAR_WIDTH,
        getInitialValueInEffect: false,
    });
    const expandedWidth = clamp(
        storedWidth,
        APP_SIDEBAR_MIN_WIDTH,
        APP_SIDEBAR_MAX_WIDTH,
    );
    const isAsideOpen = useIsAppAsideOpen() && !isFullscreen;
    const [storedAsideWidth, setStoredAsideWidth] = useLocalStorage<number>({
        key: APP_ASIDE_WIDTH_STORAGE_KEY,
        defaultValue: APP_ASIDE_WIDTH,
        getInitialValueInEffect: false,
    });
    const asideWidth = clamp(
        storedAsideWidth,
        APP_ASIDE_MIN_WIDTH,
        APP_ASIDE_MAX_WIDTH,
    );
    const resize = useAppShellResize({
        navbar: APP_SIDEBAR_RESIZE_OPTIONS,
        aside: APP_ASIDE_RESIZE_OPTIONS,
        onResizeEnd: ({ navbar, aside }) => {
            // A drag that ends in the rail keeps the last expanded width.
            if (navbar !== undefined && !isCollapsed) setStoredWidth(navbar);
            if (aside !== undefined) setStoredAsideWidth(aside);
            // The widths live in storage; a size kept by the controller
            // would override the rail's.
            resize.navbar.reset();
            resize.aside.reset();
        },
        onCollapseChange: (section, collapsed) => {
            if (section === 'navbar') setIsCollapsed(collapsed);
        },
    });

    return (
        <AppShell
            className={classes.shell}
            data-left-navigation
            data-sidebar-collapsed={isCollapsed}
            data-rounded-page={!isFullscreen}
            // A preview is named in a gutter above the page only, so the
            // sidebar runs the full height beside it.
            layout={hasGutter ? 'alt' : 'default'}
            data-page-outline={pageOutline}
            onPointerUpCapture={blurResizeEdge}
            classNames={{ resizeHandle: classes.resizeHandle }}
            // The sidebar never turns into Mantine's full-width mobile
            // navbar: phone-width windows keep the top navbar.
            navbar={{
                width: isCollapsed ? APP_SIDEBAR_RAIL_WIDTH : expandedWidth,
                breakpoint: 0,
                collapsed: { desktop: isFullscreen, mobile: isFullscreen },
            }}
            aside={{
                width: asideWidth,
                breakpoint: 0,
                collapsed: { desktop: !isAsideOpen, mobile: !isAsideOpen },
            }}
            header={{ height: hasGutter ? APP_PREVIEW_GUTTER_HEIGHT : 0 }}
            // Animating the offset would re-measure every chart on each frame.
            transitionDuration={0}
            resize={resize}
        >
            <AppShell.Header withBorder={false} className={classes.gutter}>
                {showsDashboardChartNotice ? (
                    <DashboardChartGutter projectUuid={activeProjectUuid} />
                ) : (
                    notice && (
                        <WorkspaceNoticeGutter
                            notice={notice}
                            isSidebarCollapsed={isCollapsed}
                        />
                    )
                )}
                {isImpersonating && <ImpersonationNotch />}
                {/* Portalled navbar overlays still look for this root. */}
                <NavBarRoot
                    hasVisibleFixedNavbar={false}
                    hasBanner={isImpersonating || notice !== null}
                >
                    <SharedSignInExpiryListener />
                </NavBarRoot>
            </AppShell.Header>
            <AppSidebar
                projectUuid={
                    isLoadingActiveProject ? undefined : activeProjectUuid
                }
                projectUrlIdentifier={projectUrlIdentifier}
                isCollapsed={isCollapsed}
                isFoldedByPage={isFoldedByPage}
            />
            <AppShell.Main id={PAGE_SCROLLER_ID} className={classes.main}>
                {children}
            </AppShell.Main>
            <AppShell.Aside
                id={APP_ASIDE_ID}
                className={classes.aside}
                data-open={isAsideOpen}
            >
                {/* Filled from outside the shell; see appAside. */}
                <div id={APP_ASIDE_HOST_ID} className={classes.asideHost} />
            </AppShell.Aside>
        </AppShell>
    );
};

type Props = {
    isNavBarFixed: boolean;
    children: ReactNode;
};

export const AppNavigationShell: FC<Props> = ({ isNavBarFixed, children }) => {
    const showSidebar = useIsLeftNavigationShown();

    if (showSidebar) return <SidebarShell>{children}</SidebarShell>;

    return (
        <>
            <NavBar isFixed={isNavBarFixed} />
            {children}
        </>
    );
};
