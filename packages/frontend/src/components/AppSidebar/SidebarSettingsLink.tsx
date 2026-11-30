import { Box } from '@mantine/core';
import { IconSettings } from '@tabler/icons-react';
import { type FC } from 'react';
import { Link, useLocation } from 'react-router';
import { useSettingsDestinations } from '../../hooks/settings/useSettingsDestinations';
import MantineIcon from '../common/MantineIcon';
import classes from './AppSidebar.module.css';
import { SidebarNavLink } from './SidebarNavLink';

type Props = {
    isSidebarCollapsed: boolean;
};

/**
 * Settings is one page with its own list of every section, so the sidebar
 * goes straight to it: the project's settings when the person has any,
 * since those follow the project they are in.
 */
export const SidebarSettingsLink: FC<Props> = ({ isSidebarCollapsed }) => {
    const { pathname } = useLocation();
    const { projectSettingsUrl, organizationSettingsUrl } =
        useSettingsDestinations();
    const settingsUrl = projectSettingsUrl ?? organizationSettingsUrl;

    if (settingsUrl === null) return null;

    return (
        <SidebarNavLink
            component={Link}
            to={settingsUrl}
            tooltip="Settings"
            isTooltipShown={isSidebarCollapsed}
            isActive={pathname.startsWith('/generalSettings')}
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
