import { type Explore } from '@lightdash/common';
import prometheus from 'prom-client';
import { BoltSearchService, countExploreIndexRows } from './BoltSearchService';

const PROJECT_UUID = 'project-uuid';

const counterValue = async (
    name: string,
    labels: Record<string, string>,
): Promise<number> => {
    // A histogram exposes its total as `<name>_sum`
    const metricName = name.replace(/_sum$/, '');
    const metric = await prometheus.register.getSingleMetric(metricName)?.get();
    const match = metric?.values.find(
        (value) =>
            ((value as { metricName?: string }).metricName ?? name) === name &&
            Object.entries(labels).every(
                ([label, expected]) => value.labels[label] === expected,
            ),
    );
    return match?.value ?? 0;
};

describe('BoltSearchService', () => {
    const service = new BoltSearchService();

    beforeEach(() => {
        prometheus.register.resetMetrics();
    });

    it('counts an index call, its items and its rows', async () => {
        await service.index({
            projectUuid: PROJECT_UUID,
            items: [
                { kind: 'dashboard', uuid: 'a' },
                { kind: 'chart', uuid: 'b' },
                { kind: 'chart', uuid: 'c' },
            ],
            source: 'Test.index',
        });

        expect(
            await counterValue('lightdash_bolt_search_index_calls_total', {
                method: 'index',
                source: 'Test.index',
                scope: 'items',
                in_trx: 'false',
            }),
        ).toBe(1);
        expect(
            await counterValue('lightdash_bolt_search_index_items_total', {
                method: 'index',
                kind: 'chart',
            }),
        ).toBe(2);
        expect(
            await counterValue('lightdash_bolt_search_index_rows_sum', {
                method: 'index',
                source: 'Test.index',
            }),
        ).toBe(3);
    });

    it('marks a call made inside a transaction', async () => {
        await service.index({
            projectUuid: PROJECT_UUID,
            items: [{ kind: 'space', uuid: 'a' }],
            source: 'Test.trx',
            trx: { isTransaction: true } as never,
        });

        expect(
            await counterValue('lightdash_bolt_search_index_calls_total', {
                source: 'Test.trx',
                in_trx: 'true',
            }),
        ).toBe(1);
    });

    it('does not count the plain connection as a transaction', async () => {
        await service.index({
            projectUuid: PROJECT_UUID,
            items: [{ kind: 'space', uuid: 'a' }],
            source: 'Test.connection',
            trx: {} as never,
        });

        expect(
            await counterValue('lightdash_bolt_search_index_calls_total', {
                source: 'Test.connection',
                in_trx: 'false',
            }),
        ).toBe(1);
    });

    it.each([
        [{ items: [{ kind: 'chart' as const, uuid: 'a' }] }, 'items'],
        [{ kinds: ['explore' as const, 'field' as const] }, 'kinds'],
        [{}, 'project'],
    ])('records the scope of indexAsync %#', async (args, scope) => {
        await service.indexAsync({
            projectUuid: PROJECT_UUID,
            source: 'Test.async',
            ...args,
        });

        expect(
            await counterValue('lightdash_bolt_search_index_calls_total', {
                method: 'indexAsync',
                source: 'Test.async',
                scope,
            }),
        ).toBe(1);
    });

    it('records the rows a whole-project call reports', async () => {
        await service.indexAsync({
            projectUuid: PROJECT_UUID,
            kinds: ['explore', 'field'],
            source: 'Test.rows',
            rows: 42,
        });

        expect(
            await counterValue('lightdash_bolt_search_index_rows_sum', {
                method: 'indexAsync',
                source: 'Test.rows',
            }),
        ).toBe(42);
    });

    it('never throws', async () => {
        await expect(
            service.index({
                projectUuid: PROJECT_UUID,
                items: null as never,
                source: 'Test.broken',
            }),
        ).resolves.toBeUndefined();

        await expect(
            service.indexAsync(undefined as never),
        ).resolves.toBeUndefined();
    });

    it('keeps recording after the registry is cleared', async () => {
        await service.index({
            items: [{ kind: 'space', uuid: 'a' }],
            source: 'Test.cleared',
        });

        prometheus.register.clear();

        await service.index({
            items: [{ kind: 'space', uuid: 'a' }],
            source: 'Test.cleared',
        });

        expect(
            await counterValue('lightdash_bolt_search_index_calls_total', {
                source: 'Test.cleared',
            }),
        ).toBe(1);
    });
});

describe('countExploreIndexRows', () => {
    it('counts one row per explore and one per field of each table', () => {
        const explores = [
            {
                name: 'orders',
                tables: {
                    orders: {
                        dimensions: { id: {}, status: {} },
                        metrics: { count: {} },
                    },
                    customers: { dimensions: { id: {} }, metrics: {} },
                },
            },
            { name: 'broken', errors: [] },
        ] as unknown as Explore[];

        expect(countExploreIndexRows(explores)).toBe(6);
    });

    it('counts an explore it cannot read as one row', () => {
        const explores = [
            { name: 'null table', tables: { orders: null } },
            null,
        ] as unknown as Explore[];

        expect(countExploreIndexRows(explores)).toBe(2);
    });
});
