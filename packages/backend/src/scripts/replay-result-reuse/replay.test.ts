import { QueryExecutionContext, type MetricQuery } from '@lightdash/common';
import { BailReason, normalizeQuery, ReuseStep } from './classify';
import { NO_CANDIDATE, ResultReuseReplay, type ReplayRow } from './replay';

const baseQuery: MetricQuery = {
    exploreName: 'orders',
    dimensions: ['orders_status'],
    metrics: ['orders_revenue'],
    filters: {},
    sorts: [{ fieldId: 'orders_revenue', descending: true }],
    limit: 500,
    tableCalculations: [],
};

const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes));

let sequence = 0;
const row = (
    minutes: number,
    metricQuery: Partial<MetricQuery>,
    overrides: Partial<ReplayRow> = {},
): ReplayRow => {
    sequence += 1;
    const query = normalizeQuery({
        metricQuery: { ...baseQuery, ...metricQuery },
        fields: {},
        usedParameters: {},
        dateZoom: null,
        isPivoted: false,
        context: QueryExecutionContext.EXPLORE,
        totalRowCount: 10,
    });
    if (!query) throw new Error('Query did not normalize');
    return {
        queryUuid: `query-${sequence}`,
        createdAt: at(minutes),
        projectUuid: 'project',
        userUuid: 'user-a',
        context: QueryExecutionContext.EXPLORE,
        cacheKey: `key-${sequence}`,
        cacheGeneration: 1,
        ranOnWarehouse: true,
        hasResults: true,
        resultsExpireAt: null,
        cacheInvalidatedAt: null,
        warehouseMs: 1000,
        bytesBilled: 100,
        query,
        ...overrides,
    };
};

const flipped = { sorts: [{ fieldId: 'orders_revenue', descending: false }] };

const replayOf = (rows: ReplayRow[]) => {
    const replay = new ResultReuseReplay({
        windowMs: 60 * 60 * 1000,
        maxExamples: 2,
    });
    rows.forEach((r) => replay.add(r));
    return replay.summarize();
};

describe('ResultReuseReplay', () => {
    it('attributes a sort change to the earlier result', () => {
        const summary = replayOf([row(0, {}), row(5, flipped)]);
        expect(summary.warehouseRuns).toBe(2);
        expect(summary.outcomes).toEqual([
            expect.objectContaining({
                outcome: NO_CANDIDATE,
                queries: 1,
                derivable: false,
            }),
            expect.objectContaining({
                outcome: ReuseStep.SORT,
                queries: 1,
                sameUserQueries: 1,
                warehouseMs: 1000,
                medianParentAgeSeconds: 300,
            }),
        ]);
    });

    it('flags a parent produced by another user', () => {
        const summary = replayOf([
            row(0, {}),
            row(5, flipped, { userUuid: 'user-b' }),
        ]);
        expect(
            summary.outcomes.find((o) => o.outcome === ReuseStep.SORT),
        ).toMatchObject({ queries: 1, sameUserQueries: 0 });
    });

    it('does not reuse an expired, invalidated or outdated result', () => {
        const expired = replayOf([row(0, {}), row(90, flipped)]);
        const invalidated = replayOf([
            row(0, {}, { cacheInvalidatedAt: at(2) }),
            row(5, flipped),
        ]);
        const outdated = replayOf([
            row(0, {}),
            row(5, flipped, { cacheGeneration: 2 }),
        ]);
        [expired, invalidated, outdated].forEach((summary) => {
            expect(summary.outcomes).toHaveLength(1);
            expect(summary.outcomes[0]).toMatchObject({
                outcome: NO_CANDIDATE,
                queries: 2,
            });
        });
    });

    it('keeps a result reusable while cache hits keep reading it', () => {
        const parent = row(0, {});
        const hit = { ...parent, createdAt: at(50), ranOnWarehouse: false };
        const summary = replayOf([parent, hit, row(90, flipped)]);
        expect(summary.warehouseRuns).toBe(2);
        expect(
            summary.outcomes.find((o) => o.outcome === ReuseStep.SORT),
        ).toMatchObject({ queries: 1 });
    });

    it('reports the blocker of the closest candidate', () => {
        const summary = replayOf([
            row(0, {}),
            row(5, { metrics: ['orders_revenue', 'orders_count'] }),
        ]);
        expect(
            summary.outcomes.find(
                (o) => o.outcome === BailReason.METRIC_NOT_IN_PARENT,
            ),
        ).toMatchObject({ queries: 1, derivable: false });
    });
});
