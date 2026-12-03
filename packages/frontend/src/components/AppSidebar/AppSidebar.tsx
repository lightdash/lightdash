import { AppShell, Box, Tooltip, UnstyledButton } from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import { IconSearch } from '@tabler/icons-react';
import { Fragment, useMemo, useState, type FC } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAskAiSidebarItem } from '../../ee/features/aiCopilot/hooks/useAskAiSidebarItem';
import { SidebarSetupGuide } from '../../ee/features/homepageBuilder/blocks/setupGuide/SidebarSetupGuide';
import { MobileSignInDisclosureContext } from '../../features/mobile/mobileSignInDisclosure';
import { MobileSignInMenu } from '../../features/mobile/MobileSignInMenu';
import Omnibar from '../../features/omnibar';
import { useFavorites } from '../../hooks/favorites/useFavorites';
import useApp from '../../providers/App/useApp';
import useFullscreen from '../../providers/Fullscreen/useFullscreen';
import MantineIcon from '../common/MantineIcon';
import { getActiveFavoriteUuid } from '../NavBar/favoriteItems';
import HeadwayMenuItem from '../NavBar/HeadwayMenuItem';
import { NavBarLogo } from '../NavBar/NavBarLogo';
import { NavBarPortalContext } from '../NavBar/NavBarPortalContext';
import { NavLayoutContext } from '../NavBar/NavLayoutContext';
import { NotificationsMenu } from '../NavBar/NotificationsMenu';
import ProjectCredentialsSwitcher from '../NavBar/ProjectCredentialsSwitcher';
import ProjectSwitcher from '../NavBar/ProjectSwitcher';
import UserMenu from '../NavBar/UserMenu';
import classes from './AppSidebar.module.css';
import {
    APP_SIDEBAR_ID,
    getActiveAppSidebarItem,
    getAppSidebarItemUrl,
} from './appSidebarNavigation';
import { SidebarFavorites } from './SidebarFavorites';
import { SidebarLearnCard } from './SidebarLearnCard';
import { SidebarMenuTrigger } from './SidebarMenuTrigger';
import { SidebarNavLink } from './SidebarNavLink';
import { SidebarSection } from './SidebarSection';
import { SidebarSettingsLink } from './SidebarSettingsLink';
import { SidebarShortcutHint } from './SidebarShortcutHint';
import {
    formatSidebarShortcutLabel,
    SIDEBAR_ITEM_SHORTCUTS,
    SIDEBAR_SHORTCUTS,
    toSidebarHotkeyItem,
    useSidebarShortcutLabel,
} from './sidebarShortcuts';
import { useAppSidebarSections } from './useAppSidebarSections';
import { useFoldAnimation } from './useFoldAnimation';
import { useRelocationAnimation } from './useRelocationAnimation';
import { useSidebarShortcutHints } from './useSidebarShortcutHints';

type Props = {
    projectUuid: string | undefined;
    projectUrlIdentifier: string | undefined;
    isCollapsed: boolean;
    isFoldedByPage: boolean;
};

export const AppSidebar: FC<Props> = ({
    projectUuid,
    projectUrlIdentifier,
    isCollapsed,
    isFoldedByPage,
}) => {
    const { pathname } = useLocation();
    const { data: favorites } = useFavorites(projectUuid);
    const activeFavoriteUuid = getActiveFavoriteUuid(pathname, favorites ?? []);
    // A favorite names the page more precisely than the list it belongs to.
    // The rail hides favorites, so there the list keeps the highlight.
    const activeItem =
        activeFavoriteUuid === null || isCollapsed
            ? getActiveAppSidebarItem(pathname)
            : null;
    const sections = useAppSidebarSections({
        projectUuid,
        projectUrlIdentifier,
    });
    const { health } = useApp();
    const isHeadwayEnabled = health.data?.headway?.enabled === true;
    const footerRef = useRelocationAnimation<HTMLDivElement>(isCollapsed);
    const topRef = useRelocationAnimation<HTMLDivElement>(isCollapsed);
    const fold = useFoldAnimation(isFoldedByPage);
    const searchShortcut = formatSidebarShortcutLabel(
        useSidebarShortcutLabel(SIDEBAR_SHORTCUTS.search),
    );
    const { isFullscreen } = useFullscreen();
    const navigate = useNavigate();
    const askAi = useAskAiSidebarItem({
        projectUuid,
        askAiUrl:
            projectUuid && projectUrlIdentifier
                ? getAppSidebarItemUrl('askAi', {
                      projectUuid,
                      projectUrlIdentifier,
                  })
                : '/',
    });
    useSidebarShortcutHints();
    useHotkeys(
        sections
            .flatMap((section) => section.items)
            .map((item) =>
                toSidebarHotkeyItem(
                    SIDEBAR_ITEM_SHORTCUTS[item.key],
                    item.key === 'askAi'
                        ? askAi.onShortcut
                        : () => {
                              item.onClick?.();
                              void navigate(item.to);
                          },
                ),
            ),
    );
    const homeUrl = projectUrlIdentifier
        ? `/projects/${projectUrlIdentifier}/home`
        : '/';

    const navLayout = useMemo(
        () => ({
            layout: 'sidebar' as const,
            isCollapsed,
            Trigger: SidebarMenuTrigger,
        }),
        [isCollapsed],
    );
    const [isMobileSignInOpen, setIsMobileSignInOpen] = useState(false);
    const mobileSignIn = useMemo(
        () => ({
            opened: isMobileSignInOpen,
            setOpened: setIsMobileSignInOpen,
        }),
        [isMobileSignInOpen],
    );

    return (
        // The top navbar's forced-dark subtree is not on screen here, so
        // every menu opens on the page instead.
        <NavBarPortalContext.Provider value="body">
            <NavLayoutContext.Provider value={navLayout}>
                <AppShell.Navbar
                    ref={fold.sidebar}
                    id={APP_SIDEBAR_ID}
                    aria-label="Main navigation"
                    className={classes.sidebar}
                    withBorder={false}
                    data-collapsed={isCollapsed}
                >
                    <Box
                        ref={fold.cover}
                        className={classes.foldAwayCover}
                        aria-hidden
                    />
                    {/* Fullscreen slides the sidebar away, edge and all. */}
                    {!isFullscreen && (
                        <SidebarShortcutHint
                            shortcut={SIDEBAR_SHORTCUTS.toggleSidebar}
                            placement="edge"
                        />
                    )}
                    <Box ref={fold.content} className={classes.content}>
                        <Box ref={topRef} className={classes.top}>
                            <Box className={classes.header}>
                                <UnstyledButton
                                    component={Link}
                                    to={homeUrl}
                                    aria-label="Home"
                                    className={classes.logo}
                                >
                                    <NavBarLogo />
                                </UnstyledButton>
                                {!isCollapsed && (
                                    <ProjectSwitcher portalTarget={null} />
                                )}
                                <ProjectCredentialsSwitcher />
                                {projectUuid && (
                                    <Omnibar
                                        projectUuid={projectUuid}
                                        // The rail has no room beside the logo, so
                                        // search is a row there.
                                        renderTarget={(onOpen) =>
                                            isCollapsed ? (
                                                <SidebarNavLink
                                                    component="button"
                                                    type="button"
                                                    tooltip={`Search (${searchShortcut})`}
                                                    isTooltipShown
                                                    isActive={false}
                                                    shortcut={
                                                        SIDEBAR_SHORTCUTS.search
                                                    }
                                                    label="Search"
                                                    aria-label="Search content and settings"
                                                    data-relocation-key="search"
                                                    className={
                                                        classes.searchRow
                                                    }
                                                    leftSection={
                                                        <MantineIcon
                                                            icon={IconSearch}
                                                        />
                                                    }
                                                    onClick={onOpen}
                                                />
                                            ) : (
                                                <Tooltip
                                                    label={`Search (${searchShortcut})`}
                                                    position="bottom"
                                                >
                                                    <UnstyledButton
                                                        aria-label="Search content and settings"
                                                        data-relocation-key="search"
                                                        className={
                                                            classes.searchTrigger
                                                        }
                                                        onClick={onOpen}
                                                    >
                                                        <MantineIcon
                                                            icon={IconSearch}
                                                        />
                                                        <SidebarShortcutHint
                                                            shortcut={
                                                                SIDEBAR_SHORTCUTS.search
                                                            }
                                                            placement="control"
                                                        />
                                                    </UnstyledButton>
                                                </Tooltip>
                                            )
                                        }
                                    />
                                )}
                            </Box>
                        </Box>
                        <Box className={classes.scroll} data-tour="nav-sidebar">
                            {sections.map((section) => (
                                <Fragment key={section.key}>
                                    <SidebarSection
                                        sectionKey={section.key}
                                        label={section.label}
                                        isSidebarCollapsed={isCollapsed}
                                        items={section.items.map((item) => ({
                                            key: item.key,
                                            isActive: item.key === activeItem,
                                            animatesIn: false,
                                            element: (
                                                <SidebarNavLink
                                                    component={Link}
                                                    to={item.to}
                                                    tooltip={item.label}
                                                    isTooltipShown={isCollapsed}
                                                    isActive={
                                                        item.key === activeItem
                                                    }
                                                    shortcut={
                                                        SIDEBAR_ITEM_SHORTCUTS[
                                                            item.key
                                                        ]
                                                    }
                                                    label={item.label}
                                                    leftSection={item.icon}
                                                    rightSection={item.status}
                                                    onClick={
                                                        item.key === 'askAi'
                                                            ? askAi.onClick
                                                            : (item.onClick ??
                                                              undefined)
                                                    }
                                                    data-tour-nav={item.tourNav}
                                                />
                                            ),
                                        }))}
                                    />
                                    {section.key === 'main' &&
                                        projectUuid &&
                                        projectUrlIdentifier && (
                                            <SidebarFavorites
                                                favorites={favorites}
                                                projectUuid={projectUuid}
                                                projectUrlIdentifier={
                                                    projectUrlIdentifier
                                                }
                                                isSidebarCollapsed={isCollapsed}
                                                activeFavoriteUuid={
                                                    activeFavoriteUuid
                                                }
                                            />
                                        )}
                                </Fragment>
                            ))}
                        </Box>
                        <MobileSignInDisclosureContext.Provider
                            value={mobileSignIn}
                        >
                            <Box ref={footerRef} className={classes.footer}>
                                {projectUuid && (
                                    <SidebarSetupGuide
                                        projectUuid={projectUuid}
                                        isSidebarCollapsed={isCollapsed}
                                        fallback={
                                            <SidebarLearnCard
                                                projectUuid={projectUuid}
                                                isSidebarCollapsed={isCollapsed}
                                            />
                                        }
                                    />
                                )}
                                <SidebarSettingsLink
                                    isSidebarCollapsed={isCollapsed}
                                />
                                <Box className={classes.account}>
                                    <MobileSignInMenu
                                        sourceProjectUuid={projectUuid ?? null}
                                    />
                                    <UserMenu />
                                    {isHeadwayEnabled && projectUuid && (
                                        <HeadwayMenuItem
                                            projectUuid={projectUuid}
                                        />
                                    )}
                                    {projectUuid && (
                                        <NotificationsMenu
                                            projectUuid={projectUuid}
                                        />
                                    )}
                                </Box>
                            </Box>
                        </MobileSignInDisclosureContext.Provider>
                    </Box>
                </AppShell.Navbar>
            </NavLayoutContext.Provider>
        </NavBarPortalContext.Provider>
    );
};
