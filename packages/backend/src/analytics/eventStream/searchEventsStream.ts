import type {
    ProjectSearchEvent,
    SearchResultOpenedEvent,
} from '../LightdashAnalytics';
import { buildEnvelope, type ProjectionResult } from './projection';
import type { CompactedStreamColumn } from './types';

export const searchEventsColumns: CompactedStreamColumn[] = [
    ...['event_name', 'org_id', 'user_id'].map((name) => ({
        name,
        type: 'VARCHAR' as const,
    })),
    { name: 'event_ts', type: 'TIMESTAMP' },
    { name: 'schema_version', type: 'INTEGER' },
    ...[
        'project_id',
        'search_session_id',
        'normalized_query',
        'source',
        'result_type',
        'result_id',
    ].map((name) => ({ name, type: 'VARCHAR' as const })),
    { name: 'result_count', type: 'INTEGER' },
];

const projectSearchExecuted = (
    payload: ProjectSearchEvent,
): ProjectionResult => {
    const usage = payload.properties.usageSearch;
    if (
        !usage?.organizationId ||
        !usage.searchSessionId ||
        !usage.normalizedQuery
    ) {
        return null;
    }
    return {
        stream: 'search_events',
        row: {
            ...buildEnvelope(payload, usage.organizationId),
            project_id: payload.properties.projectId,
            search_session_id: usage.searchSessionId,
            normalized_query: usage.normalizedQuery,
            source: payload.properties.source,
            result_count: usage.resultCount,
            result_type: null,
            result_id: null,
        },
    };
};

const projectSearchResultOpened = (
    payload: SearchResultOpenedEvent,
): ProjectionResult => {
    const usage = payload.properties.usageSearch;
    if (!usage?.organizationId || !usage.searchSessionId) {
        return null;
    }
    return {
        stream: 'search_events',
        row: {
            ...buildEnvelope(payload, usage.organizationId),
            project_id: payload.properties.projectId,
            search_session_id: usage.searchSessionId,
            normalized_query: usage.normalizedQuery || null,
            source: payload.properties.source,
            result_count: null,
            result_type: payload.properties.resultType,
            result_id: payload.properties.resultId,
        },
    };
};

export const searchEventsProjections = {
    'project.search': projectSearchExecuted,
    'search.result_opened': projectSearchResultOpened,
};
