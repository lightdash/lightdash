import { subject } from '@casl/ability';
import { LightdashMode } from '@lightdash/common';
import { Button, getDefaultZIndex, Menu } from '@mantine/core';
import { useClipboard } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import {
    IconBook,
    IconHelp,
    IconMessages,
    IconRoad,
    IconSos,
    IconUsers,
} from '@tabler/icons-react';
import { type FC } from 'react';
import { Link } from 'react-router';
import { useIntercom } from 'react-use-intercom';
import { LearnMenuItem } from '../../features/learn/LearnLink';
import useHealth from '../../hooks/health/useHealth';
import useApp from '../../providers/App/useApp';
import SupportDrawerContent from '../../providers/SupportDrawer/SupportDrawerContent';
import LargeMenuItem from '../common/LargeMenuItem';
import MantineIcon from '../common/MantineIcon';
import { Z_INDEX_FLOATING } from '../common/Page/constants';
import classes from './HelpMenu.module.css';
import { useNavBarMenuProps } from './NavBarPortalContext';
import { useNavLayout, useNavTriggerMenuProps } from './NavLayoutContext';

/** Everything Help offers, as the items of whichever menu holds it. */
const HelpMenuItems: FC = () => {
    const { layout } = useNavLayout();
    const isInSidebar = layout === 'sidebar';
    const health = useHealth();
    const { user } = useApp();
    const canViewRoadmap = user.data?.ability.can(
        'view',
        subject('Roadmap', {
            organizationUuid: user.data.organizationUuid,
        }),
    );
    const isCloudCustomer = health.data?.mode === LightdashMode.CLOUD_BETA;
    const isDevelopment = health.data?.mode === LightdashMode.DEV;

    const { show: showIntercom } = useIntercom();

    const version = health.data?.version;
    const clipboard = useClipboard({ timeout: 1500 });

    return (
        <>
            {isInSidebar && <LearnMenuItem />}

            <LargeMenuItem
                component="a"
                href="https://docs.lightdash.com/"
                target="_blank"
                title="Ask the docs"
                description="Chat with the Lightdash docs AI assistant"
                icon={IconBook}
            />

            {canViewRoadmap && (
                <LargeMenuItem
                    component={Link}
                    to="/generalSettings/roadmap"
                    title="Roadmap"
                    description="Explore what we're building and track feature requests"
                    icon={IconRoad}
                />
            )}

            {isCloudCustomer && (
                <LargeMenuItem
                    onClick={() => {
                        // @ts-ignore
                        if (window.Pylon) {
                            // @ts-ignore
                            window.Pylon('show');
                        } else {
                            showIntercom();
                        }
                    }}
                    title="Talk to support"
                    description="Drop us a message with product questions or feedback"
                    icon={IconMessages}
                />
            )}

            <LargeMenuItem
                component="a"
                href="https://join.slack.com/t/lightdash-community/shared_invite/zt-2wgtavou8-VRhwXI%7EQbjCAHQs0WBac3w"
                target="_blank"
                title="Join the Slack community"
                description="Get advice share best practices with other users."
                icon={IconUsers}
            />

            {(isCloudCustomer || isDevelopment) && (
                <LargeMenuItem
                    component="a"
                    onClick={() => {
                        modals.open({
                            id: 'support-drawer',
                            title: 'Share with Lightdash Support',
                            size: 'lg',
                            children: <SupportDrawerContent />,
                            yOffset: 100,
                            zIndex: Z_INDEX_FLOATING,
                        });
                    }}
                    title="Report an issue"
                    description="Share a detailed report with Lightdash support"
                    icon={IconSos}
                />
            )}

            {isInSidebar && version && (
                <>
                    <Menu.Divider />
                    <Menu.Item
                        closeMenuOnClick={false}
                        fz="xs"
                        c="dimmed"
                        aria-label={`Copy version ${version}`}
                        onClick={() => clipboard.copy(version)}
                    >
                        {clipboard.copied
                            ? 'Copied to clipboard'
                            : `Version ${version}`}
                    </Menu.Item>
                </>
            )}
        </>
    );
};

/** Help as one entry of the sidebar's account menu, opening its own items. */
export const HelpSubMenu: FC = () => {
    const helpMenuUrl = useHealth().data?.helpMenuUrl;

    if (helpMenuUrl) {
        return (
            <Menu.Item
                role="menuitem"
                component="a"
                href={helpMenuUrl}
                target="_blank"
                rel="noopener noreferrer"
                leftSection={<MantineIcon icon={IconHelp} />}
            >
                Help
            </Menu.Item>
        );
    }

    return (
        <Menu.Sub>
            <Menu.Sub.Target>
                <Menu.Sub.Item
                    leftSection={<MantineIcon icon={IconHelp} />}
                    // Navigation anchor for scope walkthroughs (data-tour-via)
                    data-tour-nav="help"
                    data-tour-hint="Open Help"
                >
                    Help
                </Menu.Sub.Item>
            </Menu.Sub.Target>
            <Menu.Sub.Dropdown className={classes.softIcons}>
                <HelpMenuItems />
            </Menu.Sub.Dropdown>
        </Menu.Sub>
    );
};

const HelpMenu: FC<{ withLabel?: boolean }> = ({ withLabel = false }) => {
    const menuProps = useNavBarMenuProps();
    const triggerMenuProps = useNavTriggerMenuProps();
    const { Trigger } = useNavLayout();
    const helpMenuUrl = useHealth().data?.helpMenuUrl;

    // If helpMenuUrl is set, render a button that opens the URL in a new tab
    if (helpMenuUrl) {
        return (
            <Button
                aria-label="Help"
                variant="default"
                size="xs"
                component="a"
                href={helpMenuUrl}
                target="_blank"
                rel="noopener noreferrer"
            >
                <MantineIcon icon={IconHelp} />
                {withLabel && ' Help'}
            </Button>
        );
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
                    icon={<MantineIcon icon={IconHelp} />}
                    label="Help"
                    hasIndicator={false}
                    badge={null}
                />
            </Menu.Target>

            <Menu.Dropdown>
                <HelpMenuItems />
            </Menu.Dropdown>
        </Menu>
    );
};

export default HelpMenu;
