import {
    BailReason,
    classifyReuse,
    getBailRank,
    getRuleCost,
    type NormalizedQuery,
    type ReuseRule,
    type ReuseStep,
} from './classify';

export const NO_CANDIDATE = 'no_candidate';

export type ReplayRow = {
    queryUuid: string;
    createdAt: Date;
    projectUuid: string;
    userUuid: string | null;
    context: string;
    cacheKey: string;
    cacheGeneration: number;
    // False for cache hits and pre-aggregate runs, which never reached the warehouse.
    ranOnWarehouse: boolean;
    hasResults: boolean;
    resultsExpireAt: Date | null;
    cacheInvalidatedAt: Date | null;
    warehouseMs: number;
    bytesBilled: number;
    query: NormalizedQuery;
};

type Candidate = {
    queryUuid: string;
    query: NormalizedQuery;
    lastSeenAt: Date;
    expiresAt: Date | null;
    invalidatedAt: Date | null;
    cacheGeneration: number;
    userUuids: Set<string>;
};

export type OutcomeStats = {
    outcome: string;
    derivable: boolean;
    queries: number;
    sameUserQueries: number;
    warehouseMs: number;
    bytesBilled: number;
    medianParentAgeSeconds: number | null;
    contexts: Record<string, number>;
    steps: Record<string, number>;
    examples: { queryUuid: string; parentQueryUuid: string | null }[];
};

export type ReplaySummary = {
    rowsRead: number;
    warehouseRuns: number;
    warehouseMs: number;
    bytesBilled: number;
    outcomes: OutcomeStats[];
};

type Accumulator = Omit<OutcomeStats, 'medianParentAgeSeconds'> & {
    parentAgesSeconds: number[];
};

type Match = {
    candidate: Candidate;
    rule: ReuseRule;
    steps: ReuseStep[];
    sameUser: boolean;
};

const median = (values: number[]): number | null => {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
};

export class ResultReuseReplay {
    private readonly pools = new Map<string, Map<string, Candidate>>();

    private readonly outcomes = new Map<string, Accumulator>();

    private rowsRead = 0;

    private warehouseRuns = 0;

    private warehouseMs = 0;

    private bytesBilled = 0;

    constructor(
        private readonly options: {
            // How long a result with no recorded expiry is assumed to stay reusable.
            windowMs: number;
            maxExamples: number;
        },
    ) {}

    private isAlive(candidate: Candidate, row: ReplayRow) {
        const now = row.createdAt.getTime();
        if (candidate.cacheGeneration !== row.cacheGeneration) return false;
        if (candidate.invalidatedAt && candidate.invalidatedAt.getTime() <= now)
            return false;
        return candidate.expiresAt
            ? candidate.expiresAt.getTime() > now
            : now - candidate.lastSeenAt.getTime() <= this.options.windowMs;
    }

    private record(row: ReplayRow, outcome: string, match: Match | null) {
        const stats = this.outcomes.get(outcome) ?? {
            outcome,
            derivable: match !== null,
            queries: 0,
            sameUserQueries: 0,
            warehouseMs: 0,
            bytesBilled: 0,
            parentAgesSeconds: [],
            contexts: {},
            steps: {},
            examples: [],
        };
        stats.queries += 1;
        stats.warehouseMs += row.warehouseMs;
        stats.bytesBilled += row.bytesBilled;
        stats.contexts[row.context] = (stats.contexts[row.context] ?? 0) + 1;
        if (match) {
            if (match.sameUser) stats.sameUserQueries += 1;
            stats.parentAgesSeconds.push(
                (row.createdAt.getTime() -
                    match.candidate.lastSeenAt.getTime()) /
                    1000,
            );
            match.steps.forEach((step) => {
                stats.steps[step] = (stats.steps[step] ?? 0) + 1;
            });
        }
        if (stats.examples.length < this.options.maxExamples) {
            stats.examples.push({
                queryUuid: row.queryUuid,
                parentQueryUuid: match?.candidate.queryUuid ?? null,
            });
        }
        this.outcomes.set(outcome, stats);
    }

    private classify(row: ReplayRow, pool: Map<string, Candidate>) {
        let best: Match | null = null;
        let closestBail: BailReason | null = null;

        pool.forEach((candidate, cacheKey) => {
            if (!this.isAlive(candidate, row)) {
                pool.delete(cacheKey);
                return;
            }
            const decision = classifyReuse(candidate.query, row.query);
            if (!decision.derivable) {
                if (
                    closestBail === null ||
                    getBailRank(decision.reason) > getBailRank(closestBail)
                ) {
                    closestBail = decision.reason;
                }
                return;
            }
            const match: Match = {
                candidate,
                rule: decision.rule,
                steps: decision.steps,
                sameUser:
                    row.userUuid !== null &&
                    candidate.userUuids.has(row.userUuid),
            };
            // Prefer a parent the same user produced, then the cheapest derivation.
            const isBetter =
                best === null ||
                (match.sameUser && !best.sameUser) ||
                (match.sameUser === best.sameUser &&
                    getRuleCost(match.rule) < getRuleCost(best.rule));
            if (isBetter) best = match;
        });

        return { best: best as Match | null, closestBail };
    }

    add(row: ReplayRow) {
        this.rowsRead += 1;
        const poolKey = `${row.projectUuid}|${row.query.exploreName}`;
        const pool = this.pools.get(poolKey) ?? new Map<string, Candidate>();
        this.pools.set(poolKey, pool);

        if (row.ranOnWarehouse) {
            this.warehouseRuns += 1;
            this.warehouseMs += row.warehouseMs;
            this.bytesBilled += row.bytesBilled;
            const { best, closestBail } = this.classify(row, pool);
            if (best) this.record(row, best.rule, best);
            else this.record(row, closestBail ?? NO_CANDIDATE, null);
        }

        // A totals result holds one summary row, so it cannot serve other queries.
        if (!row.hasResults || row.query.isTotal) return;
        const existing = pool.get(row.cacheKey);
        const userUuids = existing?.userUuids ?? new Set<string>();
        if (row.userUuid) userUuids.add(row.userUuid);
        pool.set(row.cacheKey, {
            queryUuid: existing?.queryUuid ?? row.queryUuid,
            query: row.query,
            lastSeenAt: row.createdAt,
            expiresAt: row.resultsExpireAt,
            invalidatedAt: row.cacheInvalidatedAt,
            cacheGeneration: row.cacheGeneration,
            userUuids,
        });
    }

    summarize(): ReplaySummary {
        return {
            rowsRead: this.rowsRead,
            warehouseRuns: this.warehouseRuns,
            warehouseMs: this.warehouseMs,
            bytesBilled: this.bytesBilled,
            outcomes: [...this.outcomes.values()]
                .map(({ parentAgesSeconds, ...stats }) => ({
                    ...stats,
                    medianParentAgeSeconds: median(parentAgesSeconds),
                }))
                .sort((a, b) => b.warehouseMs - a.warehouseMs),
        };
    }
}
