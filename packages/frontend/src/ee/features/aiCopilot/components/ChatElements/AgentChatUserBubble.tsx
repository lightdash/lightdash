import { type AiAgentMessageUser, type AiAgentUser } from '@lightdash/common';
import {
    Anchor,
    Badge,
    Box,
    Card,
    Group,
    Stack,
    Text,
    Tooltip,
} from '@mantine/core';
import { IconCode, IconWindowMaximize } from '@tabler/icons-react';
import MDEditor from '@uiw/react-md-editor';
import { format, parseISO } from 'date-fns';
import { useContext, type FC, type MouseEvent } from 'react';
import { Link, useParams } from 'react-router';
import MantineIcon from '../../../../../components/common/MantineIcon';
import { splitStudioChatCode } from '../../../../../features/semanticStudio/studioChatRefs';
import { useProjectUuid } from '../../../../../hooks/useProjectUuid';
import { useTimeAgo } from '../../../../../hooks/useTimeAgo';
import useApp from '../../../../../providers/App/useApp';
import useIsEmbedded from '../../../../providers/Embed/useIsEmbedded';
import { readDesignPrompt } from '../../../capture/buildDesignPrompt';
import { useEmbedAiAgentDashboardOpener } from '../../hooks/useEmbedAiAgentDashboardOpener';
import { useIsAiAgentNavigationDisabled } from '../../hooks/useIsAiAgentNavigationDisabled';
import { PinnedContextCard } from '../PinnedContextCard/PinnedContextCard';
import { PinnedReviewContextGroup } from '../PinnedContextCard/PinnedReviewEntityCard';
import { isReviewEntityItem } from '../PinnedContextCard/reviewEntityItem';
import { useAiThreadChartEdit } from '../ThreadChartEditor/useAiThreadChartEdit';
import styles from './AgentChatUserBubble.module.css';
import contentLinkStyles from './ContentLink.module.css';
import { ContentReferenceLink } from './ContentReferenceLink';
import {
    buildContentReferenceSegments,
    getPromptContextItemHref,
    getPromptContextItemKey,
} from './contentReferenceUtils';
import { SentDesignMark } from './SentDesignMark';
import { ThreadImageTileRow } from './ThreadImageCard';
import { ThreadImageReference } from './ThreadImageReference';
import { InStudioChatContext } from './ToolCalls/studioChatContext';
import { isPlainLeftClick } from './useDataAppPreviewLink';

type Props = {
    message: AiAgentMessageUser<AiAgentUser>;
    isActive?: boolean;
    // Explicit for routes where projectUuid isn't a URL param (the review
    // remediation workspace); falls back to params for the normal agent chat.
    projectUuid?: string;
    // Explicit for the docked launcher, where the route is the host page.
    agentUuid?: string;
};

const getVisibleUserName = (name: string) => {
    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.toLowerCase() === 'undefined undefined') {
        return null;
    }

    return trimmedName;
};

export const UserBubble: FC<Props> = ({
    message,
    isActive = false,
    projectUuid: projectUuidProp,
    agentUuid: agentUuidProp,
}) => {
    const isEmbed = useIsEmbedded();
    const isStudio = useContext(InStudioChatContext);
    const { agentUuid: paramsAgentUuid } = useParams();
    const paramsProjectUuid = useProjectUuid();
    const projectUuid = projectUuidProp ?? paramsProjectUuid;
    const agentUuid = agentUuidProp ?? paramsAgentUuid;
    const openChartEditor = useAiThreadChartEdit();
    const openEmbedDashboard = useEmbedAiAgentDashboardOpener(projectUuid);
    const navigationDisabled = useIsAiAgentNavigationDisabled();
    const timeAgo = useTimeAgo(message.createdAt);
    const name = getVisibleUserName(message.user.name);
    const app = useApp();
    const showUserName =
        !!name && app.user?.data?.userUuid !== message.user.uuid;
    // A message sent with Design Mode marks shows the words the user gave it.
    const designPrompt = readDesignPrompt(message.message);
    const { text, code } = splitStudioChatCode(
        designPrompt
            ? [designPrompt.said.join(' '), designPrompt.typed]
                  .filter((part) => part !== '')
                  .join('\n\n')
            : message.message,
    );
    const designMarks = designPrompt?.chips ?? [];
    // A marked tile's chart rides along as context; its mark already names it.
    const markedTiles = new Set(
        designMarks.flatMap((mark) => (mark.tile ? [mark.tile] : [])),
    );
    const isEmptyMessage = text.trim().length === 0;
    const { matchedKeys, segments } = buildContentReferenceSegments(
        text,
        message.context,
    );
    const hasInlineReferences = segments.some(
        (segment) => segment.type === 'reference',
    );
    const remainingContext = message.context.filter((item) => {
        if (!hasInlineReferences) return true;
        return !matchedKeys.has(getPromptContextItemKey(item));
    });
    // Review entities share one quiet grouped card; everything else stays a chip.
    const reviewContext = remainingContext.filter(isReviewEntityItem);
    // Images sit under the bubble; every other reference stays a chip above it.
    const images = remainingContext.flatMap((item) =>
        item.type === 'thread_image' ? [item] : [],
    );
    const chipContext = remainingContext.filter(
        (item) => item.type !== 'thread_image',
    );
    const otherContext = chipContext.filter(
        (item) =>
            !isReviewEntityItem(item) &&
            !(
                item.type === 'chart' &&
                typeof item.displayName === 'string' &&
                markedTiles.has(item.displayName)
            ),
    );

    return (
        <Stack
            gap={2}
            className={styles.bubble}
            bg={isActive ? 'ldGray.0' : 'transparent'}
            data-message-id={`user-${message.uuid}`}
        >
            <Stack gap={0} align="flex-end">
                {showUserName ? (
                    <Text size="sm" c="dimmed" fw={600}>
                        {name}
                    </Text>
                ) : null}
                <Tooltip label={format(parseISO(message.createdAt), 'PPpp')}>
                    {isEmbed || isStudio ? (
                        // The permalink opens the Ask AI thread view, which embeds and Studio do not use.
                        <Text
                            c="dimmed"
                            fz="xs"
                            className={styles.timestamp}
                            data-pinned={showUserName || undefined}
                        >
                            {timeAgo}
                        </Text>
                    ) : (
                        <Anchor
                            component={Link}
                            c="dimmed"
                            fz="xs"
                            className={styles.timestamp}
                            data-pinned={showUserName || undefined}
                            to={`/projects/${projectUuid}/ai-agents/${agentUuid}/threads/${message.threadUuid}/messages/${message.uuid}`}
                        >
                            {timeAgo}
                        </Anchor>
                    )}
                </Tooltip>
            </Stack>

            {designMarks.length > 0 && (
                <Group gap={4} justify="flex-end">
                    {designMarks.map((mark) => (
                        <SentDesignMark
                            key={mark.number}
                            number={mark.number}
                            label={mark.label}
                        />
                    ))}
                </Group>
            )}

            {(otherContext.length > 0 || reviewContext.length > 0) &&
                projectUuid && (
                    <Stack
                        gap="xs"
                        align="flex-end"
                        className={styles.contextGroup}
                    >
                        {otherContext.length > 0 && (
                            <Group
                                gap={2}
                                wrap="wrap"
                                justify="flex-end"
                                className={contentLinkStyles.quietLinks}
                            >
                                {otherContext.map((item, idx) => (
                                    <PinnedContextCard
                                        key={`${getPromptContextItemKey(item)}-${idx}`}
                                        item={item}
                                        projectUuid={projectUuid}
                                        previewScope={
                                            agentUuid
                                                ? {
                                                      messageUuid: message.uuid,
                                                      threadUuid:
                                                          message.threadUuid,
                                                      agentUuid,
                                                  }
                                                : null
                                        }
                                    />
                                ))}
                            </Group>
                        )}
                        {reviewContext.length > 0 && (
                            <PinnedReviewContextGroup items={reviewContext} />
                        )}
                    </Stack>
                )}

            {code.length > 0 && (
                <Group gap={4} justify="flex-end">
                    {code.map((ref) => (
                        <Badge
                            key={`${ref.path}:${ref.from}-${ref.to}`}
                            variant="default"
                            radius="sm"
                            tt="none"
                            fw={500}
                            title={ref.path}
                            leftSection={
                                <MantineIcon icon={IconCode} size={12} />
                            }
                        >
                            {ref.path.split('/').pop()} {ref.from}-{ref.to}
                        </Badge>
                    ))}
                </Group>
            )}

            {isEmptyMessage && code.length > 0 ? null : (
                <Card
                    pos="relative"
                    radius="lg"
                    py="xs"
                    px="md"
                    withBorder={false}
                    className={`${styles.messageCard} ${
                        isEmptyMessage ? styles.emptyMessageCard : ''
                    }`}
                >
                    {isEmptyMessage ? (
                        <Text size="xs" fs="italic" c="dimmed">
                            No message
                        </Text>
                    ) : hasInlineReferences && projectUuid ? (
                        <Box
                            className={`${styles.markdown} ${styles.messageText}`}
                        >
                            {segments.map((segment, idx) => {
                                if (segment.type === 'text') {
                                    return (
                                        <MDEditor.Markdown
                                            key={`text-${idx}`}
                                            source={segment.text}
                                            className={`${styles.markdown} ${styles.inlineMarkdown}`}
                                        />
                                    );
                                }
                                // File/repository (and thread) references have no
                                // in-app destination — only show the arrow and link
                                // affordance when there is somewhere to navigate to.
                                // Inside an embed only dashboards have a route;
                                // every other reference is static there.
                                const embedDashboardUuid =
                                    openEmbedDashboard &&
                                    !navigationDisabled &&
                                    segment.item.type === 'dashboard'
                                        ? segment.item.dashboardUuid
                                        : null;
                                const href =
                                    openEmbedDashboard || navigationDisabled
                                        ? null
                                        : getPromptContextItemHref(
                                              segment.item,
                                              projectUuid,
                                          );
                                // Chart references open the in-place editor when
                                // the host provides one; the href keeps modified
                                // clicks (new tab) working.
                                const chartUuid =
                                    segment.item.type === 'chart'
                                        ? segment.item.chartUuid
                                        : null;
                                const anchorId = embedDashboardUuid
                                    ? `user-${message.uuid}-dashboard-${embedDashboardUuid}`
                                    : null;
                                const handleClick =
                                    openEmbedDashboard && embedDashboardUuid
                                        ? () =>
                                              openEmbedDashboard(
                                                  embedDashboardUuid,
                                                  anchorId,
                                              )
                                        : !openEmbedDashboard &&
                                            chartUuid &&
                                            openChartEditor
                                          ? (
                                                e: MouseEvent<HTMLAnchorElement>,
                                            ) => {
                                                if (!isPlainLeftClick(e))
                                                    return;
                                                e.preventDefault();
                                                openChartEditor(chartUuid);
                                            }
                                          : undefined;
                                return (
                                    <ContentReferenceLink
                                        key={`${segment.key}-${idx}`}
                                        chartKind={
                                            segment.item.type === 'chart'
                                                ? (segment.item.chartKind ??
                                                  undefined)
                                                : undefined
                                        }
                                        kind={segment.item.type}
                                        data-chat-anchor={anchorId ?? undefined}
                                        onClick={handleClick}
                                        rel={href ? 'noreferrer' : undefined}
                                        target={href ? '_blank' : undefined}
                                        to={href ?? undefined}
                                        showArrow={
                                            href !== null ||
                                            embedDashboardUuid !== null
                                        }
                                        trailingIcon={
                                            handleClick && !embedDashboardUuid
                                                ? IconWindowMaximize
                                                : undefined
                                        }
                                    >
                                        {segment.item.type === 'skill'
                                            ? segment.item.name
                                            : segment.label}
                                    </ContentReferenceLink>
                                );
                            })}
                        </Box>
                    ) : (
                        <MDEditor.Markdown
                            source={text}
                            className={styles.markdown}
                        />
                    )}
                </Card>
            )}

            {images.length > 0 && (
                <Box mt={6} className={styles.contextGroup}>
                    <ThreadImageTileRow>
                        {images.map((item) => (
                            <ThreadImageReference
                                key={item.fileUuid}
                                item={item}
                            />
                        ))}
                    </ThreadImageTileRow>
                </Box>
            )}

            {message.steers.length > 0 && (
                <Stack gap={4} align="flex-end">
                    {message.steers.map((steer) => (
                        <Card
                            key={steer.uuid}
                            radius="md"
                            py={4}
                            px="xs"
                            className={styles.steerCard}
                        >
                            <MDEditor.Markdown
                                source={steer.message}
                                className={`${styles.markdown} ${styles.steerMarkdown}`}
                            />
                        </Card>
                    ))}
                </Stack>
            )}
        </Stack>
    );
};
