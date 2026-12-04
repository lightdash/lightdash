import type { AiUsageEvent } from '../aiUsage';
import type {
    AiAgentPromptCreatedEvent,
    AiAgentRequestLifecycleEvent,
    AiAgentStepCompletedEvent,
    AiAgentToolCallCompletedEvent,
    DownloadCsv,
    McpToolCallEvent,
    ProjectSearchEvent,
    QueryCompletedEvent,
    SearchResultOpenedEvent,
} from '../LightdashAnalytics';
import {
    agentRequestEventsColumns,
    agentRequestEventsProjections,
} from './agentRequestEventsStream';
import {
    agentStepsCompactedColumns,
    agentStepsProjections,
} from './agentStepsStream';
import { aiUsageCompactedColumns, aiUsageProjections } from './aiUsageStream';
import {
    contentViewsColumns,
    contentViewsProjections,
    type ContentViewEvent,
} from './contentViewsStream';
import {
    dataAppEventsCompactedColumns,
    dataAppEventsProjections,
    type DataAppStreamEvent,
} from './dataAppEventsStream';
import {
    embedViewEventsColumns,
    projectEmbedView,
} from './embedViewEventsStream';
import {
    exportEventsCompactedColumns,
    exportEventsProjections,
} from './exportEventsStream';
import {
    mcpToolCallsColumns,
    mcpToolCallsProjections,
} from './mcpToolCallsStream';
import type { ProjectionResult, StreamName } from './projection';
import {
    queryEventsCompactedColumns,
    queryEventsProjections,
} from './queryEventsStream';
import {
    searchEventsColumns,
    searchEventsProjections,
} from './searchEventsStream';
import type { CompactedStreamColumn } from './types';

/**
 * Union of every analytics event projected into a usage event stream.
 * Adding a new stream/event = add the event type here and a projection entry
 * below; nothing else needs to change.
 */
export type ProjectedEvent =
    | ContentViewEvent
    | QueryCompletedEvent
    | AiUsageEvent
    | AiAgentPromptCreatedEvent
    | AiAgentRequestLifecycleEvent
    | AiAgentStepCompletedEvent
    | AiAgentToolCallCompletedEvent
    | DataAppStreamEvent
    | DownloadCsv
    | McpToolCallEvent
    | ProjectSearchEvent
    | SearchResultOpenedEvent;

export type EventStreamRegistry = {
    [E in ProjectedEvent as E['event']]: (
        payload: E,
    ) => ProjectionResult | ProjectionResult[];
};

/**
 * Allowlist of analytics events pushed into the usage event stream. Events
 * not present here are ignored by the sink.
 */
export const eventStreamRegistry: EventStreamRegistry = {
    ...agentRequestEventsProjections,
    ...contentViewsProjections,
    'embed_dashboard.viewed': (payload) => [
        contentViewsProjections['embed_dashboard.viewed'](payload),
        projectEmbedView(payload),
    ],
    ...queryEventsProjections,
    ...aiUsageProjections,
    ...agentStepsProjections,
    ...dataAppEventsProjections,
    ...exportEventsProjections,
    ...mcpToolCallsProjections,
    ...searchEventsProjections,
};

/**
 * Typed parquet schema per stream, used by the nightly compaction job.
 * Streams found in the raw zone without an entry here are skipped (their raw
 * files are never deleted).
 */
export const compactedStreamSchemas: Record<
    StreamName,
    CompactedStreamColumn[]
> = {
    agent_request_events: agentRequestEventsColumns,
    content_views: contentViewsColumns,
    embed_view_events: embedViewEventsColumns,
    query_events: queryEventsCompactedColumns,
    ai_usage: aiUsageCompactedColumns,
    agent_steps: agentStepsCompactedColumns,
    data_app_events: dataAppEventsCompactedColumns,
    export_events: exportEventsCompactedColumns,
    mcp_tool_calls: mcpToolCallsColumns,
    search_events: searchEventsColumns,
};

export const getCompactedStreamColumns = (
    stream: string,
): CompactedStreamColumn[] | null =>
    stream in compactedStreamSchemas
        ? compactedStreamSchemas[stream as StreamName]
        : null;
