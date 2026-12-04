import { MetricType } from '@lightdash/common';
import type { CompactedStreamColumn } from '../eventStream/types';
import type { SystemMetricDefinition } from './systemStreamMetrics';

export const searchSessionsColumns: CompactedStreamColumn[] = [
    ...[
        'org_id',
        'project_id',
        'user_id',
        'search_session_id',
        'normalized_query',
        'source',
        'abandoned_session_id',
        'opened_session_id',
        'zero_result_session_id',
        'zero_result_abandoned_session_id',
        'abandoned_user_id',
    ].map((name) => ({ name, type: 'VARCHAR' as const })),
    { name: 'result_count', type: 'INTEGER' },
    { name: 'result_opened', type: 'BOOLEAN' },
    { name: 'is_abandoned', type: 'BOOLEAN' },
    { name: 'has_no_results', type: 'BOOLEAN' },
    { name: 'event_ts', type: 'TIMESTAMP' },
];

// Group raw search events into one row per search session using the final
// executed query in that session and whether any result was opened in it.
export const searchSessionsSql = `(WITH latest_searches AS (
    SELECT org_id, project_id, user_id, search_session_id,
        normalized_query, source, result_count, event_ts
    FROM search_events
    WHERE event_name = 'project.search'
        AND search_session_id IS NOT NULL
        AND normalized_query IS NOT NULL
        AND TRIM(normalized_query) <> ''
    QUALIFY ROW_NUMBER() OVER (
        PARTITION BY org_id, search_session_id
        ORDER BY event_ts DESC
    ) = 1
), session_outcomes AS (
    SELECT org_id, search_session_id,
        BOOL_OR(event_name = 'search.result_opened') AS result_opened
    FROM search_events
    WHERE search_session_id IS NOT NULL
    GROUP BY org_id, search_session_id
)
SELECT
    ls.org_id,
    ls.project_id,
    ls.user_id,
    ls.search_session_id,
    ls.normalized_query,
    ls.source,
    ls.result_count,
    COALESCE(so.result_opened, false) AS result_opened,
    NOT COALESCE(so.result_opened, false) AS is_abandoned,
    ls.result_count = 0 AS has_no_results,
    ls.event_ts,
    CASE WHEN NOT COALESCE(so.result_opened, false) THEN ls.search_session_id END AS abandoned_session_id,
    CASE WHEN COALESCE(so.result_opened, false) THEN ls.search_session_id END AS opened_session_id,
    CASE WHEN ls.result_count = 0 THEN ls.search_session_id END AS zero_result_session_id,
    CASE WHEN NOT COALESCE(so.result_opened, false) AND ls.result_count = 0 THEN ls.search_session_id END AS zero_result_abandoned_session_id,
    CASE WHEN NOT COALESCE(so.result_opened, false) THEN ls.user_id END AS abandoned_user_id
FROM latest_searches ls
LEFT JOIN session_outcomes so
    ON so.org_id = ls.org_id AND so.search_session_id = ls.search_session_id)`;

export const searchSessionsMetrics: SystemMetricDefinition[] = [
    {
        name: 'total_searches',
        description:
            'Distinct global search sessions with a non-empty normalized query.',
        type: MetricType.COUNT,
        column: 'search_session_id',
    },
    {
        name: 'abandoned_searches',
        description:
            'Search sessions that ended without opening any result in the same session.',
        type: MetricType.COUNT,
        column: 'abandoned_session_id',
    },
    {
        name: 'opened_searches',
        description:
            'Search sessions where at least one search result was opened.',
        type: MetricType.COUNT,
        column: 'opened_session_id',
    },
    {
        name: 'zero_result_searches',
        description:
            'Search sessions whose final query returned zero matching items.',
        type: MetricType.COUNT,
        column: 'zero_result_session_id',
    },
    {
        name: 'zero_result_abandoned_searches',
        description:
            'Search sessions that returned zero matching items and ended without opening anything.',
        type: MetricType.COUNT,
        column: 'zero_result_abandoned_session_id',
    },
    {
        name: 'distinct_searchers',
        description: 'Distinct registered users who ran a search session.',
        type: MetricType.COUNT_DISTINCT,
        column: 'user_id',
    },
    {
        name: 'distinct_abandoned_searchers',
        description:
            'Distinct registered users who ended a search session without opening a result.',
        type: MetricType.COUNT_DISTINCT,
        column: 'abandoned_user_id',
    },
    {
        name: 'avg_result_count',
        description:
            'Average number of matching results returned for the final query of each search session.',
        type: MetricType.AVERAGE,
        column: 'result_count',
    },
];
