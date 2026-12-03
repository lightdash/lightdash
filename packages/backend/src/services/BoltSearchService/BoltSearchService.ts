import { type Explore, type ExploreError } from '@lightdash/common';
import { Knex } from 'knex';
import prometheus from 'prom-client';
import Logger from '../../logging/logger';

export type BoltSearchContentKind =
    | 'space'
    | 'dashboard'
    | 'chart'
    | 'sql_chart'
    | 'composer_chart'
    | 'data_app'
    | 'document';

export type BoltSearchKind = BoltSearchContentKind | 'explore' | 'field';

export type BoltSearchItem = {
    kind: BoltSearchContentKind;
    uuid: string;
};

/** index: rebuild these items now. Done when it returns. */
export type BoltSearchIndexArgs = {
    projectUuid: string;
    items: BoltSearchItem[];
    /** Call site, for example 'DashboardModel.addVersion'. */
    source: string;
    /** The caller's connection. Counted as in a transaction only when it is one. */
    trx?: Knex;
};

/** indexAsync, form 1: rebuild these items in a job. */
export type BoltSearchIndexItemsAsyncArgs = {
    projectUuid: string;
    items: BoltSearchItem[];
    source: string;
    kinds?: never;
    rows?: never;
};

/** indexAsync, form 2: rebuild the whole project, or only some kinds. */
export type BoltSearchIndexProjectAsyncArgs = {
    projectUuid: string;
    /** Left out means every kind. */
    kinds?: BoltSearchKind[];
    source: string;
    /** Index rows this would write, when the caller already holds the count. */
    rows?: number;
    items?: never;
};

export type BoltSearchIndexAsyncArgs =
    | BoltSearchIndexItemsAsyncArgs
    | BoltSearchIndexProjectAsyncArgs;

type BoltSearchMethod = 'index' | 'indexAsync';

type BoltSearchScope = 'items' | 'kinds' | 'project';

const LARGE_CALL_ROWS = 100;

const ROWS_BUCKETS = [1, 2, 5, 10, 50, 100, 500, 1000, 5000, 10000, 50000];

type BoltSearchMetrics = {
    calls: prometheus.Counter<'method' | 'source' | 'scope' | 'in_trx'>;
    items: prometheus.Counter<'method' | 'kind'>;
    rows: prometheus.Histogram<'method' | 'source'>;
};

let metrics: BoltSearchMetrics | undefined;

// Metrics live on the default registry, so they are created once per process
// however many instances of the service exist.
const getMetrics = (): BoltSearchMetrics => {
    if (!metrics) {
        metrics = {
            calls: new prometheus.Counter({
                name: 'lightdash_bolt_search_index_calls_total',
                help: 'Calls to the Bolt search indexer',
                labelNames: ['method', 'source', 'scope', 'in_trx'],
            }),
            items: new prometheus.Counter({
                name: 'lightdash_bolt_search_index_items_total',
                help: 'Items passed to the Bolt search indexer',
                labelNames: ['method', 'kind'],
            }),
            rows: new prometheus.Histogram({
                name: 'lightdash_bolt_search_index_rows',
                help: 'Index rows one call to the Bolt search indexer would write',
                labelNames: ['method', 'source'],
                buckets: ROWS_BUCKETS,
            }),
        };
    }
    return metrics;
};

/** One row per explore, plus one per field of each of its tables. */
export const countExploreIndexRows = (
    explores: (Explore | ExploreError)[],
): number =>
    explores.reduce(
        (total, explore) =>
            total +
            1 +
            Object.values(explore.tables ?? {}).reduce(
                (fields, table) =>
                    fields +
                    Object.keys(table.dimensions ?? {}).length +
                    Object.keys(table.metrics ?? {}).length,
                0,
            ),
        0,
    );

type BoltSearchCall = {
    method: BoltSearchMethod;
    projectUuid: string;
    source: string;
    scope: BoltSearchScope;
    inTrx: boolean;
    items: BoltSearchItem[];
    kinds: BoltSearchKind[];
    /** Reported by the caller. Item calls count their own list. */
    rows: number | undefined;
};

/**
 * Bolt search: one index behind the omnibar, the agent and the MCP tools.
 *
 * It only records what it is asked to index. There is no index table yet, so
 * nothing is written and nothing is read.
 */
export class BoltSearchService {
    /** Rebuilds the listed items. Never throws. */
    // eslint-disable-next-line class-methods-use-this
    async index(args: BoltSearchIndexArgs): Promise<void> {
        BoltSearchService.record({
            method: 'index',
            projectUuid: args.projectUuid,
            source: args.source,
            scope: 'items',
            inTrx: args.trx?.isTransaction === true,
            items: args.items,
            kinds: [],
            rows: undefined,
        });
    }

    /** Adds a job and returns. Never throws. */
    // eslint-disable-next-line class-methods-use-this
    async indexAsync(args: BoltSearchIndexAsyncArgs): Promise<void> {
        if (args.items !== undefined) {
            BoltSearchService.record({
                method: 'indexAsync',
                projectUuid: args.projectUuid,
                source: args.source,
                scope: 'items',
                inTrx: false,
                items: args.items,
                kinds: [],
                rows: undefined,
            });
            return;
        }
        BoltSearchService.record({
            method: 'indexAsync',
            projectUuid: args.projectUuid,
            source: args.source,
            scope: args.kinds === undefined ? 'project' : 'kinds',
            inTrx: false,
            items: [],
            kinds: args.kinds ?? [],
            rows: args.rows,
        });
    }

    private static record(call: BoltSearchCall): void {
        try {
            const { calls, items, rows } = getMetrics();
            calls.inc({
                method: call.method,
                source: call.source,
                scope: call.scope,
                in_trx: call.inTrx ? 'true' : 'false',
            });
            call.items.forEach((item) => {
                items.inc({ method: call.method, kind: item.kind });
            });
            const callRows =
                call.scope === 'items' ? call.items.length : call.rows;
            if (callRows !== undefined) {
                rows.observe(
                    { method: call.method, source: call.source },
                    callRows,
                );
            }
            const isLarge =
                call.method === 'indexAsync' ||
                (callRows ?? 0) >= LARGE_CALL_ROWS;
            if (isLarge) {
                const kinds =
                    call.scope === 'items'
                        ? [...new Set(call.items.map((item) => item.kind))]
                        : call.kinds;
                Logger.info(
                    `Bolt search: ${call.method} from ${call.source} for project ${call.projectUuid} (scope ${call.scope}, kinds ${kinds.join(',') || 'all'}, rows ${callRows ?? 'unknown'})`,
                );
            }
        } catch (error) {
            Logger.warn(`Bolt search: could not record a call: ${error}`);
        }
    }
}
