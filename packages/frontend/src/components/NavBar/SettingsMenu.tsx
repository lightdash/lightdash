import { getDefaultZIndex, Menu } from '@mantine/core';
import {
    IconBuildingBank,
    IconDatabase,
    IconSettings,
} from '@tabler/icons-react';
import { type FC } from 'react';
import { Link } from 'react-router';
import { useSettingsDestinations } from '../../hooks/settings/useSettingsDestinations';
import MantineIcon from '../common/MantineIcon';
import { useNavBarMenuProps } from './NavBarPortalContext';
import { useNavLayout, useNavTriggerMenuProps } from './NavLayoutContext';

const SettingsMenu: FC<{ withLabel?: boolean }> = ({ withLabel = false }) => {
    const menuProps = useNavBarMenuProps();
    const triggerMenuProps = useNavTriggerMenuProps();
    const { Trigger } = useNavLayout();
    const { projectSettingsUrl, organizationSettingsUrl } =
        useSettingsDestinations();

    if (projectSettingsUrl === null && organizationSettingsUrl === null) {
        return null;
    }

    return (
        <Menu
            position="bottom-end"
            arrowOffset={16}
            offset={-2}
            zIndex={getDefaultZIndex('max')}
            {...menuProps}
            {...triggerMenuProps}
        >
            <Menu.Target>
                <Trigger
                    variant="row"
                    withLabel={withLabel}
                    icon={<MantineIcon icon={IconSettings} />}
                    label="Settings"
                    hasIndicator={false}
                    badge={null}
                    data-testid="settings-menu"
                    // Navigation anchor for scope walkthroughs (data-tour-via)
                    data-tour-nav="settings"
                    data-tour-hint="Click Settings"
                />
            </Menu.Target>

            <Menu.Dropdown>
                {projectSettingsUrl !== null && (
                    <Menu.Item
                        component={Link}
                        leftSection={<MantineIcon icon={IconDatabase} />}
                        to={projectSettingsUrl}
                        data-tour-nav="project-settings"
                        data-tour-hint="Open Project settings"
                    >
                        Project settings
                    </Menu.Item>
                )}

                {organizationSettingsUrl !== null && (
                    <Menu.Item
                        component={Link}
                        leftSection={<MantineIcon icon={IconBuildingBank} />}
                        to={organizationSettingsUrl}
                    >
                        Organization settings
                    </Menu.Item>
                )}
            </Menu.Dropdown>
        </Menu>
    );
};

export default SettingsMenu;
