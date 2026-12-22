import {
    interpolateUiString,
    isComposerQueryToolName,
    isDbtWriteToolName,
    type EmbedAiAgentActivity,
    type AiAgentToolCall,
    type AiAgentToolName,
    type AiAgentToolResult,
    type AiMcpServer,
    type AiWritebackStep,
    isToolName,
} from '@lightdash/common';
import {
    Box,
    Collapse,
    Group,
    Stack,
    Text,
    UnstyledButton,
} from '@mantine/core';
import {
    IconChevronRight,
    IconNotes,
    type Icon as TablerIconType,
} from '@tabler/icons-react';
import { Fragment, useContext, useState, type FC, type ReactNode } from 'react';
import { AiMarkdown } from '../../../../../../components/common/AiMarkdown';
import MantineIcon from '../../../../../../components/common/MantineIcon';
import { type ComposerQueryNodeStatus } from '../../../../../../features/composerCharts/lineage/composerNodeStatus';
import { useUiStrings } from '../../../../../providers/Embed/useUiStrings';
import { type StepProgressMessage } from '../../../store/aiAgentThreadStreamSlice';
import { TypingDots, WorkingLabel } from '../TypingDots';
import { AgentStepGroups } from './AgentStepGroups';
import { ToolCallDescription } from './descriptions/ToolCallDescription';
import { DiscoverFieldsTrace, type TraceEntry } from './DiscoverFieldsTrace';
import styles from './LiveActivityCard.module.css';
import { parseAgentStep } from './parseAgentStep';
import { type SqlApprovalThread } from './SqlApprovalActions';
import { InStudioChatContext } from './studioChatContext';
import { ToolCallChip } from './ToolCallChip';
import { ToolCallIcon } from './ToolCallIcon';
import { ToolCallRow } from './ToolCallRow';
import { getActivityStepLabels } from './utils/activityStepLabels';
import {
    getComposerNodeReads,
    getComposerQueryNodes,
    isWarehouseSqlNode,
} from './utils/composerQueryNodes';
import { getActivityTitle } from './utils/getActivityTitle';
import { getToolCallChipLabel } from './utils/getToolCallChipLabel';
import { getToolCallDisplayMessage } from './utils/getToolCallDisplayMessage';
import {
    getMcpServerForToolName,
    getMcpToolDisplayMetadata,
    getMcpToolDisplayName,
} from './utils/mcpToolDisplay';
import { stripMarkdown } from './utils/stripMarkdown';
import { isToolCallSettled } from './utils/toolCallFailure';
import { type ToolCallGroupDisplay } from './utils/toolCallGrouping';
import { type ToolCallSummary } from './utils/types';

export type LiveActivityToolGroup = {
    toolName: AiAgentToolName;
    calls: ToolCallSummary[];
    keyId: string;
    display?: ToolCallGroupDisplay;
};

type Props = {
    toolGroups: LiveActivityToolGroup[];
    isLive: boolean;
    /**
     * Tool results keyed by toolCallId. Used to surface optional extras
     * inline with the call (e.g. the discoverFields subagent's internal
     * trace renders below the parent row).
     */
    toolResults?: AiAgentToolResult[];
    /** All tool calls for the message. Used to resolve subagent children via parentToolCallId. */
    toolCalls?: AiAgentToolCall[];
    mcpServers?: AiMcpServer[];
    /**
     * In-flight status events emitted across the stream (e.g. "Starting
     * sandbox", "Cloning project", "Committing changes" for editDbtProject).
     * Each carries the tool it belongs to so the inline row can be scoped to
     * the active tool — a concurrently running tool's progress (e.g. a
     * `findFields` query fired alongside the writeback) must not surface under
     * the writeback header. Latest matching entry is shown as a single
     * replacing row. Empty when no tool has fired a progress event yet.
     */
    stepProgressMessages?: StepProgressMessage[];
    /** runSql / composer / SQL chart calls awaiting a decision; approval renders inline under the SQL. */
    approval?: SqlApprovalThread & {
        pendingToolCallIds: string[];
        decidedToolCallIds: string[];
    };
    /** Rendered as the first item of the card body. */
    reasoning?: { texts: string[]; isLive: boolean };
    /** Rendered as the last item of the card body, e.g. results the steps produced. */
    extra?: ReactNode;
};

const REASONING_PREVIEW_LENGTH = 140;

const TOOLS_WITHOUT_PREVIEW = new Set<string>(['runSql', 'runSavedChart']);

// Built-in tools whose ToolCallDescription returns an empty fragment.
// Listing them lets the latest-description Box opt out entirely, instead
// of rendering an empty wrapper that animates an empty area open/closed
// when the user expands the card. Keep this in sync with the empty cases
// in ToolCallDescription.tsx — discoverFields is intentionally excluded
// because it has no description string but does render a subagent trace.
const TOOLS_WITHOUT_LATEST_DESCRIPTION = new Set<string>([
    'listDataAppThemes',
    'listDataAppConnections',
    'listKnowledgeDocuments',
    'listProjects',
    'getProjectInfo',
    'generateHashes',
    'generateUuids',
    'loadSkill',
    'loadProjectContext',
    'editDbtProject',
    'write',
    'runSavedChart',
]);

const MCP_SUMMARY_ICON_LIMIT = 4;

const getMcpSummaryIcons = (
    toolGroups: LiveActivityToolGroup[],
    mcpServers?: AiMcpServer[],
) => {
    const seen = new Set<string>();

    return toolGroups.flatMap((group) => {
        if (isToolName(group.toolName)) return [];

        const linkedMcpServer =
            group.calls.find((toolCall) => toolCall.mcpServer)?.mcpServer ??
            undefined;
        const mcpServer =
            linkedMcpServer ??
            getMcpServerForToolName(group.toolName, mcpServers);
        const metadata = getMcpToolDisplayMetadata(group.toolName, mcpServer);
        const key = mcpServer?.uuid ?? metadata.label;

        if (seen.has(key)) return [];
        seen.add(key);

        return [{ toolName: group.toolName, mcpServer, key }];
    });
};

const McpSummaryIconStack: FC<{
    toolGroups: LiveActivityToolGroup[];
    mcpServers?: AiMcpServer[];
}> = ({ toolGroups, mcpServers }) => {
    const icons = getMcpSummaryIcons(toolGroups, mcpServers);
    if (icons.length === 0) return null;

    const visibleIcons = icons.slice(0, MCP_SUMMARY_ICON_LIMIT);
    const overflow = icons.length - visibleIcons.length;

    return (
        <Group gap={0} wrap="nowrap" className={styles.mcpSummaryIconStack}>
            {visibleIcons.map((icon, idx) => (
                <ToolCallIcon
                    key={icon.key}
                    toolName={icon.toolName}
                    mcpServer={icon.mcpServer}
                    className={styles.mcpSummaryIcon}
                    style={
                        {
                            '--mcp-summary-icon-z-index':
                                visibleIcons.length - idx,
                        } as React.CSSProperties
                    }
                />
            ))}
            {overflow > 0 && (
                <Box className={styles.mcpSummaryOverflow}>+{overflow}</Box>
            )}
        </Group>
    );
};

export const ReasoningHistoryRow: FC<{
    texts: string[];
    isLive: boolean;
    /** Row identity overrides so other surfaces (e.g. data-app builds) can
     *  reuse the collapsed-history pattern for non-reasoning content. */
    icon?: TablerIconType;
    label?: string;
    /** Leads with the shimmering "Working" label, for the turn's live header. */
    showWorking?: boolean;
}> = ({
    texts,
    isLive,
    icon = IconNotes,
    label = 'Reasoning',
    showWorking = false,
}) => {
    const [open, setOpen] = useState(false);
    const combined = texts.join('\n\n');
    // While streaming, the preview is the *latest* reasoning chunk (it rolls
    // forward as the agent produces new thoughts). Once persisted, we just
    // show the start of the combined text. We strip markdown syntax so the
    // single-line preview doesn't show raw `###` / `**` etc.
    const previewSource = isLive ? (texts[texts.length - 1] ?? '') : combined;
    const previewClean = stripMarkdown(previewSource);
    const preview = previewClean.slice(0, REASONING_PREVIEW_LENGTH);
    const hasOverflow = previewClean.length > REASONING_PREVIEW_LENGTH;

    return (
        <Box className={styles.reasoningRow} data-live={isLive}>
            <UnstyledButton
                w="100%"
                onClick={() => setOpen((prev) => !prev)}
                aria-expanded={open}
                className={styles.reasoningHeader}
            >
                <Group gap={8} align="center" wrap="nowrap">
                    {showWorking ? (
                        <Box data-tour-status="true">
                            <WorkingLabel />
                        </Box>
                    ) : (
                        <>
                            <MantineIcon
                                icon={icon}
                                size={13}
                                stroke={1.6}
                                className={styles.reasoningIcon}
                            />
                            <Text size="xs" className={styles.reasoningLabel}>
                                {label}
                            </Text>
                        </>
                    )}
                    <Text
                        size="xs"
                        c="dimmed"
                        truncate
                        fs="italic"
                        className={styles.reasoningPreview}
                    >
                        {preview}
                        {hasOverflow ? '…' : ''}
                    </Text>
                    <MantineIcon
                        icon={IconChevronRight}
                        size={11}
                        stroke={1.6}
                        className={`${styles.chevron} ${open ? styles.chevronOpen : ''}`}
                    />
                </Group>
            </UnstyledButton>
            <Collapse
                expanded={open}
                transitionDuration={240}
                transitionTimingFunction="cubic-bezier(0.16, 1, 0.3, 1)"
            >
                <AiMarkdown className={styles.reasoningBody}>
                    {combined}
                </AiMarkdown>
            </Collapse>
        </Box>
    );
};

const LatestRow: FC<{
    group: LiveActivityToolGroup;
    isLive: boolean;
    awaitingApproval: boolean;
    mcpServers?: AiMcpServer[];
    showCount: boolean;
    /** The open card already lists the step's targets. */
    hideTarget: boolean;
    fallbackLabel: string | null;
}> = ({
    group,
    isLive,
    awaitingApproval,
    mcpServers,
    showCount,
    hideTarget,
    fallbackLabel,
}) => {
    const builtInToolName = isToolName(group.toolName) ? group.toolName : null;
    const linkedMcpServer =
        group.calls.find((toolCall) => toolCall.mcpServer)?.mcpServer ??
        undefined;
    const mcpServer = builtInToolName
        ? undefined
        : (linkedMcpServer ??
          getMcpServerForToolName(group.toolName, mcpServers));
    const mcpDisplayMetadata = builtInToolName
        ? undefined
        : getMcpToolDisplayMetadata(group.toolName, mcpServer);
    const mcpToolDisplayName = builtInToolName
        ? null
        : getMcpToolDisplayName(group.toolName);
    const label =
        (builtInToolName
            ? getToolCallDisplayMessage({
                  toolName: builtInToolName,
                  calls: group.calls,
                  display: group.display,
                  status: isLive ? 'running' : 'done',
              })
            : null) ?? fallbackLabel;
    const isGrouped = group.calls.length > 1;
    const lastCall = group.calls[group.calls.length - 1];
    const lastBuiltInToolName = isToolName(lastCall.toolName)
        ? lastCall.toolName
        : builtInToolName;
    const chipLabels = [
        ...new Set(
            group.calls
                .map((call) =>
                    isToolName(call.toolName)
                        ? getToolCallChipLabel(call.toolName, call.toolArgs)
                        : null,
                )
                .filter((callLabel): callLabel is string => Boolean(callLabel)),
        ),
    ];
    const chipLabel = chipLabels.length ? chipLabels.join(', ') : null;
    const showPreview =
        !hideTarget &&
        chipLabel &&
        !TOOLS_WITHOUT_PREVIEW.has(lastBuiltInToolName ?? '');
    // Live turns lead with "Working"; the step reads as its current activity.
    const showWorking = isLive && !awaitingApproval;

    if (showWorking && label) {
        return (
            <Group
                gap={8}
                align="center"
                wrap="nowrap"
                className={styles.latestRow}
                data-live="true"
            >
                <WorkingLabel />
                <Text
                    size="xs"
                    className={styles.workingStep}
                    // Walkthrough: the product's own words for what the agent is doing.
                    data-tour-status="true"
                >
                    {label}
                </Text>
                {isGrouped && showCount && (
                    <Box className={styles.countBadge}>
                        {group.calls.length}
                    </Box>
                )}
                {showPreview && chipLabel && (
                    <Text size="xs" truncate className={styles.workingActivity}>
                        {chipLabel}
                    </Text>
                )}
            </Group>
        );
    }

    return (
        <Group
            gap={8}
            align="center"
            wrap="nowrap"
            className={styles.latestRow}
            data-live={isLive ? 'true' : 'false'}
        >
            {showWorking ? (
                <WorkingLabel />
            ) : (
                <Box className={styles.iconSwap} key={`icon-${group.toolName}`}>
                    <ToolCallIcon
                        toolName={group.toolName}
                        size={13}
                        stroke={1.7}
                        className={styles.latestIcon}
                        mcpServer={mcpServer}
                    />
                </Box>
            )}
            {label ? (
                <Text
                    size="xs"
                    className={styles.latestLabel}
                    data-tour-status={isLive ? 'true' : undefined}
                    key={`label-${group.toolName}-${isLive ? 'live' : 'done'}`}
                >
                    {label}
                </Text>
            ) : (
                <Group
                    gap={4}
                    wrap="nowrap"
                    className={styles.latestMcpLabel}
                    key={`label-${group.toolName}-${isLive ? 'live' : 'done'}`}
                >
                    <Text
                        size="xs"
                        className={styles.latestLabel}
                        data-working={showWorking || undefined}
                    >
                        Using {mcpDisplayMetadata?.label ?? 'MCP'}:
                    </Text>
                    <ToolCallChip
                        maxWidth={260}
                        variant="transparent"
                        px={0}
                        className={styles.latestMcpToolChip}
                    >
                        {mcpToolDisplayName}
                    </ToolCallChip>
                </Group>
            )}
            {isGrouped && showCount && (
                <Box
                    className={styles.countBadge}
                    key={`count-${group.calls.length}`}
                >
                    {group.calls.length}
                </Box>
            )}
            {awaitingApproval ? (
                <Text size="xs" className={styles.awaitingApproval}>
                    awaiting approval
                </Text>
            ) : (
                showPreview &&
                chipLabel && (
                    <Text
                        size="xs"
                        c="dimmed"
                        lineClamp={1}
                        className={styles.latestPreview}
                        key={`preview-${chipLabel}`}
                    >
                        {chipLabel}
                    </Text>
                )
            )}
        </Group>
    );
};

/**
 * Subagent UIMessage as carried inside the discoverFields tool's output:
 * `output.metadata.streamingMessage` during preliminary streaming and on the
 * final non-preliminary result that lands in `AiAgentToolResult.metadata`.
 */
type StreamingMessage = {
    parts: ReadonlyArray<{
        type: string;
        toolCallId?: string;
        input?: unknown;
    }>;
};

type DiscoverFieldsOutputMetadata = {
    streamingMessage?: StreamingMessage;
    /**
     * Legacy: pre-streaming trial wrote findExplores/findFields entries
     * directly to metadata.trace. Kept as a fallback so threads created
     * before the streaming switchover still nest correctly on reload.
     */
    trace?: TraceEntry[];
};

const extractDiscoverFieldsTraceFromStreamingMessage = (
    message: StreamingMessage | undefined,
): TraceEntry[] | null => {
    if (!message) return null;
    const entries: TraceEntry[] = [];
    const seenToolCallIds = new Set<string>();
    for (const part of message.parts) {
        if (
            part.type !== 'tool-findExplores' &&
            part.type !== 'tool-findFields'
        ) {
            continue;
        }
        if (!part.toolCallId) continue;
        if (seenToolCallIds.has(part.toolCallId)) continue;
        seenToolCallIds.add(part.toolCallId);
        entries.push({
            toolCallId: part.toolCallId,
            toolName:
                part.type === 'tool-findExplores'
                    ? 'findExplores'
                    : 'findFields',
            toolArgs: part.input ?? {},
        });
    }
    return entries.length > 0 ? entries : null;
};

const extractTraceFromChildren = (
    parentToolCallId: string,
    allToolCalls: AiAgentToolCall[] | undefined,
): TraceEntry[] | null => {
    if (!allToolCalls) return null;
    const children = allToolCalls.filter(
        (tc) =>
            tc.parentToolCallId === parentToolCallId &&
            (tc.toolName === 'findExplores' || tc.toolName === 'findFields'),
    );
    if (children.length === 0) return null;
    return children.map((tc) => ({
        toolCallId: tc.toolCallId,
        toolName: tc.toolName as 'findExplores' | 'findFields',
        toolArgs: tc.toolArgs,
    }));
};

const getDiscoverFieldsTrace = (
    toolResult: AiAgentToolResult | undefined,
    allToolCalls?: AiAgentToolCall[],
): TraceEntry[] | null => {
    if (!toolResult || toolResult.toolName !== 'discoverFields') return null;
    const fromFk = extractTraceFromChildren(
        toolResult.toolCallId,
        allToolCalls,
    );
    if (fromFk) return fromFk;
    const metadata = toolResult.metadata as
        | DiscoverFieldsOutputMetadata
        | undefined;
    const fromMessage = extractDiscoverFieldsTraceFromStreamingMessage(
        metadata?.streamingMessage,
    );
    if (fromMessage) return fromMessage;
    const legacy = metadata?.trace;
    return Array.isArray(legacy) && legacy.length > 0 ? legacy : null;
};

/**
 * Pulls the trace out of a live discoverFields tool call's preliminary
 * output. Source of truth during streaming, while the subagent is still
 * emitting findExplores/findFields parts and before the result lands in
 * AiAgentToolResult.metadata.
 */
const getDiscoverFieldsTraceFromCall = (
    call: ToolCallSummary,
): TraceEntry[] | null => {
    if (call.toolName !== 'discoverFields') return null;
    const output = call.toolOutput as
        | { metadata?: DiscoverFieldsOutputMetadata }
        | undefined;
    return extractDiscoverFieldsTraceFromStreamingMessage(
        output?.metadata?.streamingMessage,
    );
};

/**
 * Derive per-node execution statuses for a live composer pipeline from the
 * transient step-progress events the composer query tool emits
 * (progressId = `${toolCallId}:${nodeId}`). Nodes without an event yet show
 * as pending while the call is in flight, and flip to success wholesale when
 * the tool's final output lands successfully. Returns undefined for other
 * tools so persisted pipelines render without indicators.
 */
const getComposerNodeStatuses = (
    call: ToolCallSummary,
    stepProgressMessages: StepProgressMessage[],
    awaitingApproval: boolean,
): Record<string, ComposerQueryNodeStatus> | undefined => {
    if (!isComposerQueryToolName(call.toolName)) return undefined;
    const queries = getComposerQueryNodes(call.toolArgs);
    const nodeIds = queries.map((query) => query.nodeId);
    const sqlNodeIds = new Set(
        queries.filter(isWarehouseSqlNode).map((query) => query.nodeId),
    );
    if (nodeIds.length === 0) return undefined;

    const progressIdPrefix = `${call.toolCallId}:`;
    const eventStatuses = new Map<string, ComposerQueryNodeStatus>();
    for (const event of stepProgressMessages) {
        if (!event.toolName || !isComposerQueryToolName(event.toolName))
            continue;
        if (
            !event.progressId?.startsWith(progressIdPrefix) ||
            !event.progressStatus
        )
            continue;
        const nodeId = event.progressId.slice(progressIdPrefix.length);
        if (event.progressStatus === 'in_progress') {
            eventStatuses.set(nodeId, { status: 'running' });
        } else if (event.progressStatus === 'complete') {
            eventStatuses.set(nodeId, { status: 'success' });
        } else {
            eventStatuses.set(nodeId, { status: 'error' });
        }
    }

    const output = call.toolOutput as
        | { metadata?: { status?: string } }
        | undefined;
    const outputStatus = output?.metadata?.status;

    const statuses = Object.fromEntries(
        nodeIds.flatMap((nodeId): [string, ComposerQueryNodeStatus][] => {
            const fromEvent = eventStatuses.get(nodeId);
            // Failures show no indicator: the agent retries on its own.
            if (
                fromEvent?.status === 'error' ||
                (outputStatus === 'error' && fromEvent?.status === 'running')
            )
                return [];
            if (fromEvent) return [[nodeId, fromEvent]];
            if (awaitingApproval && sqlNodeIds.has(nodeId))
                return [[nodeId, { status: 'awaiting_approval' }]];
            if (outputStatus === 'success')
                return [[nodeId, { status: 'success' }]];
            if (output === undefined) return [[nodeId, { status: 'pending' }]];
            return [];
        }),
    );
    // Every node is submitted as running at once; one still waiting on its inputs is queued.
    for (const query of queries) {
        if (statuses[query.nodeId]?.status !== 'running') continue;
        const isWaiting = getComposerNodeReads(query).some(
            (readId) =>
                statuses[readId] !== undefined &&
                statuses[readId].status !== 'success',
        );
        if (isWaiting) statuses[query.nodeId] = { status: 'pending' };
    }
    return statuses;
};

/**
 * Render the subagent's live trace outside the activity card's collapse
 * so users see findExplores / findFields rows appear under the
 * "Discovering fields" header without having to expand the card.
 *
 * Returns null when there's nothing to render (no live tool, the latest
 * isn't discoverFields, an SQL approval is pending, or no trace entries
 * have landed yet). Today this is discoverFields-only; if a second
 * streaming tool wants the same UX, lift the toolName check into a
 * registration map.
 */
const renderInlineLiveTrace = (params: {
    latest: LiveActivityToolGroup | null;
    isLive: boolean;
}): React.ReactNode => {
    const { latest, isLive } = params;
    if (!isLive || !latest) return null;
    if (latest.toolName !== 'discoverFields') return null;
    const trace = latest.calls
        .map((tc) => getDiscoverFieldsTraceFromCall(tc))
        .find((t) => t && t.length > 0);
    if (!trace) return null;
    return (
        <Box className={styles.liveTrace}>
            <DiscoverFieldsTrace trace={trace} />
        </Box>
    );
};

const getComposerProgress = (
    calls: ToolCallSummary[],
    stepProgressMessages: StepProgressMessage[],
    pendingApprovalIds: string[],
): { done: number; total: number } | null => {
    const total = calls.reduce(
        (sum, call) => sum + getComposerQueryNodes(call.toolArgs).length,
        0,
    );
    if (total < 2) return null;
    const done = calls
        .flatMap((call) =>
            Object.values(
                getComposerNodeStatuses(
                    call,
                    stepProgressMessages,
                    pendingApprovalIds.includes(call.toolCallId),
                ) ?? {},
            ),
        )
        .filter((status) => status.status === 'success').length;
    return { done, total };
};

const ActivityCard: FC<Props & { labelsOnly?: boolean }> = ({
    labelsOnly = false,
    toolGroups,
    isLive,
    toolResults,
    toolCalls,
    mcpServers,
    stepProgressMessages = [],
    approval,
    reasoning,
    extra,
}) => {
    const getUiString = useUiStrings();
    const quiet = useContext(InStudioChatContext);
    const latestGroup =
        toolGroups.length > 0 ? toolGroups[toolGroups.length - 1] : undefined;
    const pendingApprovalIds = approval?.pendingToolCallIds ?? [];
    const hasPendingApproval = pendingApprovalIds.length > 0;
    // A call waiting on approval keeps the card "live" so its SQL is reachable.
    const isActive = isLive || hasPendingApproval;

    // A decided call's SQL was already reviewed, so its group can collapse.
    const decidedApprovalIds = approval?.decidedToolCallIds ?? [];
    const approvalDecided =
        latestGroup?.calls.some((call) =>
            decidedApprovalIds.includes(call.toolCallId),
        ) ?? false;

    // runSql expands by default; composer only while active (the artifact panel
    // shows the pipeline once done). A user toggle wins until expandKey changes.
    const isComposerQueryGroup =
        latestGroup !== undefined &&
        isComposerQueryToolName(latestGroup.toolName);
    // A narrow panel lists the steps while they run and folds them to one line once done.
    const defaultExpanded =
        !labelsOnly &&
        (hasPendingApproval ||
            (quiet
                ? isActive
                : !approvalDecided &&
                  (latestGroup?.toolName === 'runSql' ||
                      (isActive && isComposerQueryGroup))));
    const expandKey = `${latestGroup?.keyId ?? ''}:${latestGroup?.toolName ?? ''}:${
        isComposerQueryGroup ? isActive : ''
    }:${approvalDecided}`;
    const [userToggle, setUserToggle] = useState<{
        key: string;
        value: boolean;
    } | null>(null);
    const userExpanded =
        userToggle?.key === expandKey ? userToggle.value : null;
    const setUserExpanded = (value: boolean) =>
        setUserToggle({ key: expandKey, value });

    const hasReasoning = (reasoning?.texts.length ?? 0) > 0;

    if (toolGroups.length === 0) {
        if (!reasoning || !hasReasoning) return extra ? <>{extra}</> : null;
        return (
            <Box
                className={styles.card}
                data-live={reasoning.isLive ? 'true' : 'false'}
                data-reasoning-only="true"
            >
                <ReasoningHistoryRow
                    texts={reasoning.texts}
                    isLive={reasoning.isLive}
                    showWorking={reasoning.isLive}
                />
            </Box>
        );
    }

    // After streaming the header is a *summary title* rather than the latest
    // row, so every tool group (including the last) belongs in the expandable
    // body so its description (e.g. SQL) stays reachable.
    const showSummaryHeader = !isActive;
    const isGroupAwaitingApproval = (group: LiveActivityToolGroup) =>
        group.calls.some((call) =>
            pendingApprovalIds.includes(call.toolCallId),
        );
    // A call fired alongside a gated one can land after it; the gated one still leads.
    const latest = showSummaryHeader
        ? null
        : (toolGroups.findLast(isGroupAwaitingApproval) ??
          toolGroups[toolGroups.length - 1]);
    const latestAwaitingApproval =
        latest !== null && isGroupAwaitingApproval(latest);
    const totalCalls = toolGroups.reduce(
        (sum, group) => sum + group.calls.length,
        0,
    );
    // Pending calls share one parent, so a card stays mounted when the lead changes.
    const leadGroups = latest
        ? toolGroups.filter(
              (group) => group === latest || isGroupAwaitingApproval(group),
          )
        : [];
    const olderGroups = toolGroups.filter(
        (group) => !leadGroups.includes(group),
    );
    // Only a group the approval lead moved ahead of can still be running in the history.
    const isRunningBehindLead = (group: LiveActivityToolGroup) =>
        latest !== null &&
        toolGroups.indexOf(group) > toolGroups.indexOf(latest) &&
        group.calls.some((call) => !isToolCallSettled(call, toolResults));
    const olderCount = olderGroups.reduce(
        (sum, group) => sum + group.calls.length,
        0,
    );
    const hasExpandableBody = olderCount > 0 || hasReasoning;
    // Auto-expand while approval is pending so the user sees it immediately.
    const expanded =
        latestAwaitingApproval || (userExpanded ?? defaultExpanded);

    const latestNeedsExpandedBody =
        !labelsOnly &&
        (latest?.toolName === 'runSql' ||
            (latest !== null && isComposerQueryToolName(latest.toolName)) ||
            latestAwaitingApproval);
    const showBody = expanded && (hasExpandableBody || latestNeedsExpandedBody);
    // While a step runs, earlier steps show only once the user opens the card.
    const earlierOpen =
        latest === null || userExpanded === true || (quiet && isActive);
    const stepLabels = getActivityStepLabels({ totalCalls }, getUiString);
    const composerProgress =
        !labelsOnly &&
        latest &&
        isActive &&
        isComposerQueryToolName(latest.toolName)
            ? getComposerProgress(
                  latest.calls,
                  stepProgressMessages,
                  pendingApprovalIds,
              )
            : null;
    const summary =
        latest === null ? getActivityTitle(toolGroups, toolResults) : null;
    const getHeaderMeta = () => {
        if (
            composerProgress &&
            composerProgress.done < composerProgress.total
        ) {
            return interpolateUiString(
                getUiString('aiAgent.activity.queryProgress'),
                composerProgress,
            );
        }
        // "Working" already marks a live step; the step number adds noise.
        if (latest) {
            return isActive && !latestAwaitingApproval
                ? null
                : stepLabels.running;
        }
        return stepLabels.finished;
    };
    const headerMeta = getHeaderMeta();
    const stepLabel = (count: number) =>
        interpolateUiString(getUiString('aiAgent.activity.step'), { count });

    const renderCallDescriptions = (group: LiveActivityToolGroup) => {
        if (!isToolName(group.toolName)) return null;
        const renderableCalls = group.calls
            .map((tc) => {
                const callBuiltInToolName = isToolName(tc.toolName)
                    ? tc.toolName
                    : null;
                if (!callBuiltInToolName) return null;
                const hasNoDescription =
                    TOOLS_WITHOUT_LATEST_DESCRIPTION.has(callBuiltInToolName);
                const trace =
                    callBuiltInToolName === 'discoverFields'
                        ? (getDiscoverFieldsTraceFromCall(tc) ??
                          getDiscoverFieldsTrace(
                              toolResults?.find(
                                  (r) => r.toolCallId === tc.toolCallId,
                              ),
                              toolCalls,
                          ))
                        : null;
                // Skip the wrapper entirely when there's nothing to show,
                // otherwise expanding the card animates an empty box open/closed.
                if (hasNoDescription && !trace) return null;
                const awaitingApproval = pendingApprovalIds.includes(
                    tc.toolCallId,
                );
                return (
                    <Box
                        key={tc.toolCallId}
                        className={styles.latestDescription}
                    >
                        {!hasNoDescription && (
                            <ToolCallDescription
                                toolName={callBuiltInToolName}
                                toolCall={tc}
                                toolResult={toolResults?.find(
                                    (result) =>
                                        result.toolCallId === tc.toolCallId,
                                )}
                                composerNodeStatuses={
                                    isActive
                                        ? getComposerNodeStatuses(
                                              tc,
                                              stepProgressMessages,
                                              awaitingApproval,
                                          )
                                        : undefined
                                }
                                approval={
                                    awaitingApproval && approval
                                        ? {
                                              ...approval,
                                              toolCallId: tc.toolCallId,
                                          }
                                        : undefined
                                }
                            />
                        )}
                        {trace && <DiscoverFieldsTrace trace={trace} />}
                    </Box>
                );
            })
            .filter((node) => node !== null);
        if (renderableCalls.length === 0) return null;
        return <Stack gap={4}>{renderableCalls}</Stack>;
    };

    return (
        <Box
            className={styles.card}
            data-live={isLive ? 'true' : 'false'}
            data-expanded={expanded ? 'true' : 'false'}
        >
            <UnstyledButton
                w="100%"
                onClick={() => setUserExpanded(!expanded)}
                aria-expanded={expanded}
                className={styles.header}
                disabled={!hasExpandableBody && !latestNeedsExpandedBody}
            >
                <Group gap={6} align="center" wrap="nowrap">
                    <Box className={styles.latestSlot}>
                        {summary ? (
                            (() => {
                                const SummaryIcon = summary.icon;
                                return (
                                    <Group
                                        gap={8}
                                        align="center"
                                        wrap="nowrap"
                                        className={styles.latestRow}
                                    >
                                        <MantineIcon
                                            icon={SummaryIcon}
                                            size={13}
                                            stroke={1.6}
                                            className={styles.latestIcon}
                                        />
                                        <Text
                                            size="xs"
                                            className={styles.latestLabel}
                                        >
                                            {summary.title}
                                        </Text>
                                        {!labelsOnly && (
                                            <McpSummaryIconStack
                                                toolGroups={toolGroups}
                                                mcpServers={mcpServers}
                                            />
                                        )}
                                    </Group>
                                );
                            })()
                        ) : latest ? (
                            <LatestRow
                                group={latest}
                                isLive={isActive}
                                awaitingApproval={latestAwaitingApproval}
                                mcpServers={mcpServers}
                                showCount={composerProgress === null}
                                hideTarget={showBody || labelsOnly}
                                fallbackLabel={
                                    labelsOnly
                                        ? stepLabel(toolGroups.length)
                                        : null
                                }
                            />
                        ) : null}
                    </Box>
                    {headerMeta && (
                        <Text size="xs" className={styles.counter}>
                            {headerMeta}
                        </Text>
                    )}
                    {(hasExpandableBody || latestNeedsExpandedBody) && (
                        <MantineIcon
                            icon={IconChevronRight}
                            size={11}
                            stroke={1.6}
                            className={`${styles.chevron} ${
                                expanded ? styles.chevronOpen : ''
                            }`}
                        />
                    )}
                </Group>
            </UnstyledButton>
            {!labelsOnly && renderInlineLiveTrace({ latest, isLive })}
            {isLive &&
                latest &&
                isDbtWriteToolName(latest.toolName) &&
                (() => {
                    // Live grouped step rows for the writeback tool: parse the
                    // streamed progress strings back into structured steps so
                    // they render (and group) the same way as the persisted
                    // steps once the run completes.
                    const liveSteps = stepProgressMessages
                        .filter(
                            (m) =>
                                m.toolName !== null &&
                                isDbtWriteToolName(m.toolName),
                        )
                        .map((m) => parseAgentStep(m.message));
                    if (liveSteps.length === 0) return null;
                    return (
                        <Box className={styles.liveStepProgress}>
                            <AgentStepGroups steps={liveSteps} />
                        </Box>
                    );
                })()}
            <Collapse
                expanded={showBody}
                transitionDuration={260}
                transitionTimingFunction="cubic-bezier(0.16, 1, 0.3, 1)"
            >
                <Stack gap={6} className={styles.history}>
                    {latest === null && reasoning && hasReasoning && (
                        <ReasoningHistoryRow
                            texts={reasoning.texts}
                            isLive={reasoning.isLive}
                        />
                    )}
                    {latest && earlierOpen && reasoning && hasReasoning && (
                        <ReasoningHistoryRow
                            texts={reasoning.texts}
                            isLive={reasoning.isLive}
                        />
                    )}
                    {olderGroups.length > 0 && earlierOpen && (
                        <Stack gap={2}>
                            {olderGroups.map((group, index) => {
                                if (labelsOnly) {
                                    return (
                                        <ToolCallRow
                                            key={group.keyId}
                                            toolName={group.toolName}
                                            toolCalls={group.calls}
                                            toolResults={toolResults}
                                            display={group.display}
                                            summaryLabel={stepLabel(index + 1)}
                                        />
                                    );
                                }
                                const groupTrace =
                                    group.toolName === 'discoverFields'
                                        ? group.calls
                                              .map(
                                                  (tc) =>
                                                      getDiscoverFieldsTraceFromCall(
                                                          tc,
                                                      ) ??
                                                      getDiscoverFieldsTrace(
                                                          toolResults?.find(
                                                              (r) =>
                                                                  r.toolCallId ===
                                                                  tc.toolCallId,
                                                          ),
                                                          toolCalls,
                                                      ),
                                              )
                                              .find((t) => t && t.length > 0)
                                        : null;
                                // Adapt the writeback tool's persisted, generic
                                // step actions into grouped step rows. The
                                // adaptation lives here (the orchestrator),
                                // never in the generic row/step components.
                                const groupSteps = isDbtWriteToolName(
                                    group.toolName,
                                )
                                    ? group.calls.flatMap((tc) => {
                                          const meta = toolResults?.find(
                                              (r) =>
                                                  r.toolCallId ===
                                                  tc.toolCallId,
                                          )?.metadata as
                                              | {
                                                    steps?: AiWritebackStep[];
                                                }
                                              | undefined;
                                          return meta?.steps ?? [];
                                      })
                                    : [];
                                return (
                                    <Box key={group.keyId}>
                                        <ToolCallRow
                                            toolName={group.toolName}
                                            toolCalls={group.calls}
                                            display={group.display}
                                            status={
                                                isRunningBehindLead(group)
                                                    ? 'running'
                                                    : 'done'
                                            }
                                            toolResults={toolResults}
                                            mcpServers={mcpServers}
                                            extraBody={(() => {
                                                if (groupSteps.length > 0) {
                                                    return (
                                                        <AgentStepGroups
                                                            steps={groupSteps}
                                                        />
                                                    );
                                                }
                                                return groupTrace ? (
                                                    <DiscoverFieldsTrace
                                                        trace={groupTrace}
                                                    />
                                                ) : undefined;
                                            })()}
                                        />
                                    </Box>
                                );
                            })}
                        </Stack>
                    )}
                    {!labelsOnly &&
                        leadGroups.map((group) => (
                            <Fragment key={group.keyId}>
                                {renderCallDescriptions(group)}
                            </Fragment>
                        ))}
                    {extra}
                </Stack>
            </Collapse>
        </Box>
    );
};

export const LiveActivityCard: FC<
    Props & { agentActivity?: EmbedAiAgentActivity }
> = ({ agentActivity = 'full', ...props }) => {
    if (agentActivity === 'full') return <ActivityCard {...props} />;

    const { toolGroups, approval, isLive, toolResults } = props;
    // A required decision must stay actionable without exposing unrelated steps.
    if (approval?.pendingToolCallIds.length) {
        const pendingGroups = toolGroups
            .map((group) => ({
                ...group,
                calls: group.calls.filter((call) =>
                    approval.pendingToolCallIds.includes(call.toolCallId),
                ),
            }))
            .filter((group) => group.calls.length > 0);
        return (
            <ActivityCard
                toolGroups={pendingGroups}
                approval={approval}
                isLive={isLive}
            />
        );
    }
    if (agentActivity === 'hidden') return isLive ? <TypingDots /> : null;
    if (!toolGroups.length) return null;
    return (
        <ActivityCard
            labelsOnly
            toolGroups={toolGroups}
            isLive={isLive}
            toolResults={toolResults}
        />
    );
};
