import { Box } from '@mantine/core';
import { IconSettings } from '@tabler/icons-react';
import { type FC } from 'react';
import { Link, useLocation } from 'react-router';
import { isScopeTourRunning } from '../../features/scopeTours/isScopeTourRunning';
import { useSettingsDestinations } from '../../hooks/settings/useSettingsDestinations';
import useApp from '../../providers/App/useApp';
import MantineIcon from '../common/MantineIcon';
import { SETTINGS_SEARCH_FOCUS_STATE } from '../Settings/settingsSearchFocus';
import classes from './AppSidebar.module.css';
import { SidebarNavLink } from './SidebarNavLink';

type Props = {
    isSidebarCollapsed: boolean;
};

/**
 * Settings is one page listing every section, so the sidebar has a single
 * way in: its search.
 */
export const SidebarSettingsLink: FC<Props> = ({ isSidebarCollapsed }) => {
    const { pathname } = useLocation();
    const { user } = useApp();
    const { projectSettingsUrl } = useSettingsDestinations();

    if (!user.data?.isSetupComplete) return null;

    return (
        <SidebarNavLink
            component={Link}
            to={
                // A lesson runs inside one project, and only a project's
                // own settings pages say which.
                isScopeTourRunning() && projectSettingsUrl
                    ? projectSettingsUrl
                    : '/generalSettings/profile'
            }
            state={SETTINGS_SEARCH_FOCUS_STATE}
            tooltip="Settings"
            isTooltipShown={isSidebarCollapsed}
            isActive={pathname.startsWith('/generalSettings')}
            shortcut={null}
            label="Settings"
            leftSection={
                <Box className={classes.triggerIcon}>
                    <MantineIcon icon={IconSettings} />
                </Box>
            }
            data-testid="settings-menu"
            // Navigation anchor for scope walkthroughs (data-tour-via)
            data-tour-nav="settings"
            data-tour-hint="Click Settings"
        />
    );
};
