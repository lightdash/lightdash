import { ActionIcon, Divider, Group, Tooltip } from '@mantine/core';
import {
    IconCirclePlus,
    IconSettings,
    IconShare2,
    IconWindowMinimize,
} from '@tabler/icons-react';
import { type FC, type ReactNode } from 'react';
import { Link } from 'react-router';
import MantineIcon from '../../../../../components/common/MantineIcon';
import { useAgentMaxWidth } from '../../hooks/useAgentMaxWidth';
import { useAgentSettingsLinkState } from '../../utils/agentSettingsNavigation';
import styles from './agentPageHeader.module.css';

type Props = {
    leftSection?: ReactNode;
    onMinimize?: () => void;
    onShare?: () => void;
    isSharing?: boolean;
    settingsHref?: string;
    newThreadHref?: string;
};

export const AgentPageHeader: FC<Props> = ({
    leftSection,
    onMinimize,
    onShare,
    isSharing,
    settingsHref,
    newThreadHref,
}) => {
    const settingsLinkState = useAgentSettingsLinkState();
    const isMobile = useAgentMaxWidth(768, {
        getInitialValueInEffect: false,
    });
    const showMinimize = Boolean(onMinimize) && !isMobile;
    const showSettings = Boolean(settingsHref) && !isMobile;
    const showNewThread = Boolean(newThreadHref) && !isMobile;
    const hasThreadActions = showNewThread || Boolean(onShare) || showMinimize;

    return (
        <Group
            align="center"
            justify="space-between"
            wrap="nowrap"
            className={styles.root}
        >
            <Group gap="sm" wrap="nowrap" miw={0}>
                {!isMobile && leftSection}
            </Group>
            <Group gap={2} wrap="nowrap" className={styles.actions}>
                {showSettings && settingsHref && (
                    <Tooltip label="Agent settings" position="bottom">
                        <ActionIcon
                            component={Link}
                            className={styles.threadAction}
                            to={settingsHref}
                            state={settingsLinkState}
                            aria-label="Agent settings"
                            // Anchor for scope walkthroughs (data-tour-via)
                            data-tour-anchor="agent-settings"
                            data-tour-hint="Open the agent's settings"
                        >
                            <MantineIcon
                                icon={IconSettings}
                                size={16}
                                stroke={1.8}
                            />
                        </ActionIcon>
                    </Tooltip>
                )}
                {showSettings && hasThreadActions && (
                    <Divider
                        orientation="vertical"
                        className={styles.divider}
                    />
                )}
                {showNewThread && newThreadHref && (
                    <Tooltip label="New thread" position="bottom">
                        <ActionIcon
                            component={Link}
                            className={styles.threadAction}
                            to={newThreadHref}
                            aria-label="New thread"
                        >
                            <MantineIcon
                                icon={IconCirclePlus}
                                size={16}
                                stroke={1.8}
                            />
                        </ActionIcon>
                    </Tooltip>
                )}
                {onShare && (
                    <Tooltip label="Share thread" position="bottom">
                        <ActionIcon
                            className={styles.threadAction}
                            onClick={onShare}
                            loading={isSharing}
                            aria-label="Share thread"
                        >
                            <MantineIcon
                                icon={IconShare2}
                                size={16}
                                stroke={1.8}
                            />
                        </ActionIcon>
                    </Tooltip>
                )}
                {showMinimize && (
                    <Tooltip label="Minimize" position="bottom">
                        <ActionIcon
                            className={styles.threadAction}
                            onClick={onMinimize}
                            aria-label="Minimize"
                        >
                            <MantineIcon
                                icon={IconWindowMinimize}
                                size={16}
                                stroke={1.8}
                                className={styles.flippedIcon}
                            />
                        </ActionIcon>
                    </Tooltip>
                )}
            </Group>
        </Group>
    );
};
