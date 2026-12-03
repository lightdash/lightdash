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
    /** Pass it when the method already holds it. Never look it up. */
    projectUuid?: string;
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
    trx?: Knex;
    kinds?: never;
    rows?: never;
};

/** indexAsync, form 2: rebuild the whole project, or only some kinds. */
export type BoltSearchIndexProjectAsyncArgs = {
    projectUuid: string;
    /** Left out means every kind. */
    kinds?: BoltSearchKind[];
    source: string;
    trx?: Knex;
    /** Index rows this would write, when the caller already holds the count. */
    rows?: number;
    items?: never;
};

export type BoltSearchIndexAsyncArgs =
    | BoltSearchIndexItemsAsyncArgs
    | BoltSearchIndexProjectAsyncArgs;

type BoltSearchMethod = 'index' | 'indexAsync';

type BoltSearchScope = 'items' | 'kinds' | 'project';

type BoltSearchCall = {
    method: BoltSearchMethod;
    projectUuid: string | undefined;
    source: string;
    scope: BoltSearchScope;
    trx: Knex | undefined;
    items: BoltSearchItem[];
    kinds: BoltSearchKind[];
    /** Reported by the caller. Item calls count their own list. */
    rows: number | undefined;
};

const LARGE_CALL_ROWS = 100;

const ROWS_BUCKETS = [1, 2, 5, 10, 50, 100, 500, 1000, 5000, 10000, 50000];

const CALLS_METRIC = 'lightdash_bolt_search_index_calls_total';
const ITEMS_METRIC = 'lightdash_bolt_search_index_items_total';
const ROWS_METRIC = 'lightdash_bolt_search_index_rows';
// Metrics live on the default registry and are looked up by name on every
// call, so a cleared registry or a second copy of this module still works.
const getCallsCounter = () =>
    (prometheus.register.getSingleMetric(CALLS_METRIC) as
        | prometheus.Counter
        | undefined) ??
    new prometheus.Counter({
        name: CALLS_METRIC,
        help: 'Calls to the Bolt search indexer',
        labelNames: ['method', 'source', 'scope', 'in_trx'],
    });

const getItemsCounter = () =>
    (prometheus.register.getSingleMetric(ITEMS_METRIC) as
        | prometheus.Counter
        | undefined) ??
    new prometheus.Counter({
        name: ITEMS_METRIC,
        help: 'Items passed to the Bolt search indexer',
        labelNames: ['method', 'kind'],
    });

const getRowsHistogram = () =>
    (prometheus.register.getSingleMetric(ROWS_METRIC) as
        | prometheus.Histogram
        | undefined) ??
    new prometheus.Histogram({
        name: ROWS_METRIC,
        help: 'Index rows one call to the Bolt search indexer would write',
        labelNames: ['method', 'source'],
        buckets: ROWS_BUCKETS,
    });

/**
 * One row per explore, plus one per field of each of its tables.
 * Never throws: an explore it cannot read counts as one row.
 */
export const countExploreIndexRows = (
    explores: (Explore | ExploreError)[],
): number => {
    let rows = 0;

    explores.forEach((explore) => {
        rows += 1;

        Object.values(explore?.tables ?? {}).forEach((table) => {
            rows += Object.keys(table?.dimensions ?? {}).length;
            rows += Object.keys(table?.metrics ?? {}).length;
        });
    });

    return rows;
};

const getScope = (args: BoltSearchIndexAsyncArgs): BoltSearchScope => {
    if (args.items !== undefined) return 'items';
    if (args.kinds !== undefined) return 'kinds';
    return 'project';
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
        BoltSearchService.record(() => ({
            method: 'index',
            projectUuid: args.projectUuid,
            source: args.source,
            scope: 'items',
            trx: args.trx,
            items: args.items,
            kinds: [],
            rows: undefined,
        }));
    }

    /** Adds a job and returns. Never throws. */
    // eslint-disable-next-line class-methods-use-this
    async indexAsync(args: BoltSearchIndexAsyncArgs): Promise<void> {
        BoltSearchService.record(() => ({
            method: 'indexAsync',
            projectUuid: args.projectUuid,
            source: args.source,
            scope: getScope(args),
            trx: args.trx,
            items: args.items ?? [],
            kinds: args.kinds ?? [],
            rows: args.rows,
        }));
    }

    /** Takes a builder so that reading bad arguments is caught too. */
    private static record(buildCall: () => BoltSearchCall): void {
        try {
            const call = buildCall();

            const rows = call.scope === 'items' ? call.items.length : call.rows;

            getCallsCounter().inc({
                method: call.method,
                source: call.source,
                scope: call.scope,
                in_trx: call.trx?.isTransaction === true ? 'true' : 'false',
            });

            call.items.forEach((item) => {
                getItemsCounter().inc({
                    method: call.method,
                    kind: item.kind,
                });
            });

            if (rows !== undefined) {
                getRowsHistogram().observe(
                    { method: call.method, source: call.source },
                    rows,
                );
            }

            const isLarge =
                call.method === 'indexAsync' ||
                (rows !== undefined && rows >= LARGE_CALL_ROWS);

            if (isLarge) BoltSearchService.log(call, rows);
        } catch (error) {
            Logger.warn(`Bolt search: could not record a call: ${error}`);
        }
    }

    private static log(call: BoltSearchCall, rows: number | undefined): void {
        const kinds =
            call.scope === 'items'
                ? [...new Set(call.items.map((item) => item.kind))]
                : call.kinds;

        const details = [
            `scope ${call.scope}`,
            `kinds ${kinds.join(',') || 'all'}`,
            `rows ${rows ?? 'unknown'}`,
        ].join(', ');

        Logger.info(
            `Bolt search: ${call.method} from ${call.source} for project ${call.projectUuid ?? 'unknown'} (${details})`,
        );
    }
}
