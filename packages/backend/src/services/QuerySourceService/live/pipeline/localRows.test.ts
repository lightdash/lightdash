import {
    ApiConnectorType,
    FilterOperator,
    getItemMap,
    type Explore,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { buildLiveExplores } from '../explores/build';
import { pylonIntegration } from '../integrations/pylon';
import { connectLiveSource } from '../liveSource.mock';
import { type LiveHttpResponse } from '../types';
import { runLiveLocalStepOnFetches } from './pipeline';
import { getSingleLiveFetch, planLiveQuery } from './plan';

// Synthetic fixtures only: never paste rows from a real Pylon workspace here.

const NOW = new Date('2026-11-23T12:00:00Z');
const PYLON_SOURCE = { connector: ApiConnectorType.PYLON } as const;

const ISSUES = (() => {
    const explore = buildLiveExplores({
        connectionUuid: '9b0c3f6e-0d0a-4c55-9a26-5e6d4b7c2a11',
        sourceName: 'pylon',
        name: 'pylon',
        apiSource: PYLON_SOURCE,
    }).find(({ name }) => name === 'pylon_issues');
    if (!explore) throw new Error('No Pylon issues explore');
    return explore;
})();

const field = (name: string) => `pylon_issues_${name}`;

const issue = (number: number, overrides: Record<string, unknown> = {}) => ({
    id: `issue-${number}`,
    number,
    title: `Issue ${number}`,
    link: `https://app.usepylon.com/issues?issueNumber=${number}`,
    body_html: '<p>Synthetic</p>',
    state: 'new',
    type: 'conversation',
    source: 'slack',
    is_issue_group: false,
    account: { id: 'acc-1' },
    assignee: { id: 'user-1', email: 'agent@example.com' },
    requester: null,
    team: null,
    tags: [],
    created_at: '2026-11-01T09:30:00Z',
    updated_at: '2026-11-02T10:00:00Z',
    first_response_time: '2026-11-01T10:00:00Z',
    first_response_seconds: 1_800,
    number_of_touches: 3,
    ...overrides,
});

const page = (data: unknown[]): LiveHttpResponse => ({
    status: 200,
    headers: {},
    body: {
        data,
        pagination: { cursor: '', has_next_page: false },
        request_id: 'request',
    },
});

const rule = (
    name: string,
    operator: FilterOperator,
    values: unknown[] = [],
): FilterRule => ({
    id: `${name}-${operator}`,
    target: { fieldId: field(name) },
    operator,
    values,
});

const query = (overrides: Partial<MetricQuery>): MetricQuery => ({
    exploreName: ISSUES.name,
    dimensions: [field('number')],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

/** Plans the query, runs its one fetch on Pylon and runs the local step. */
const runQuery = async (
    metricQuery: MetricQuery,
    ...responses: LiveHttpResponse[]
) => {
    const send = vi.fn();
    responses.forEach((response) => send.mockResolvedValueOnce(response));
    const source = connectLiveSource(pylonIntegration, PYLON_SOURCE, send);
    const pipeline = planLiveQuery({
        explore: ISSUES as Explore,
        metricQuery,
        timezone: 'UTC',
        now: NOW,
    });
    const fetch = getSingleLiveFetch(pipeline);
    const result = await source.run({
        query: fetch.query.payload.query,
        limit: fetch.query.limit!,
    });
    return {
        send,
        pipeline,
        rows: (
            await runLiveLocalStepOnFetches({
                pipeline,
                resultsByNodeId: { [fetch.query.nodeId]: result },
                fields: getItemMap(ISSUES),
                label: 'Pylon',
                maxRows: 9_999,
            })
        ).rows,
    };
};

describe('local step over rows the vendor sends', () => {
    it('filters first response on the minutes the column reports, counting only kept rows against the limit', async () => {
        const { send, pipeline, rows } = await runQuery(
            query({
                filters: {
                    dimensions: {
                        id: 'filters',
                        and: [
                            rule(
                                'first_response_minutes',
                                FilterOperator.GREATER_THAN,
                                [90],
                            ),
                        ],
                    },
                },
                limit: 2,
            }),
            page([
                issue(1, { first_response_seconds: 600 }),
                issue(2, { first_response_seconds: 7_200 }),
                issue(3, { first_response_time: null }),
                issue(4, { first_response_seconds: 9_000 }),
                issue(5, { first_response_seconds: 6_000 }),
            ]),
        );

        expect(pipeline.local).toMatchObject({
            kind: 'regroup',
            keepsRows: true,
        });
        // Every row the query may read, not the limit
        expect(send.mock.calls[0][0].body.limit).toBe(1_000);
        expect(rows).toEqual([
            { [field('number')]: 2 },
            { [field('number')]: 4 },
        ]);
    });

    it('applies null checks on the rows read, whatever Pylon returns', async () => {
        const { rows } = await runQuery(
            query({
                filters: {
                    dimensions: {
                        id: 'filters',
                        and: [
                            rule('account_id', FilterOperator.NULL),
                            rule('assignee_email', FilterOperator.NOT_NULL),
                        ],
                    },
                },
            }),
            page([
                issue(1),
                issue(2, { account: null }),
                issue(3, { account: null, assignee: null }),
            ]),
            // The assignee's email is read from the teammates
            {
                status: 200,
                headers: {},
                body: {
                    data: [{ id: 'user-1', email: 'agent@example.com' }],
                    request_id: 'request',
                },
            },
        );

        expect(rows).toEqual([{ [field('number')]: 2 }]);
    });

    it("sorts by a field Pylon can't sort by, keeping every row", async () => {
        const { pipeline, rows } = await runQuery(
            query({
                dimensions: [field('number'), field('title')],
                sorts: [{ fieldId: field('title'), descending: true }],
                limit: 3,
            }),
            page([
                issue(1),
                issue(2),
                // The same values twice stay two rows
                issue(2),
                issue(4),
            ]),
        );

        expect(pipeline.local).toMatchObject({ keepsRows: true });
        expect(rows.map((row) => row[field('number')])).toEqual([4, 2, 2]);
    });
});
