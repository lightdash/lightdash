import { describe, expect, it } from 'vitest';
import { createApiTransport } from './apiTransport';

const readyPage = (metadata?: unknown) => ({
    status: 'ready',
    columns: {
        deals_stage: { reference: 'deals_stage', type: 'string' },
    },
    rows: [{ deals_stage: { value: { raw: 'won', formatted: 'won' } } }],
    totalResults: 1,
    nextPage: undefined,
    ...(metadata ? { metadata } : {}),
});

const run = async (page: ReturnType<typeof readyPage>) => {
    const adapter = async (method: string, path: string) =>
        method === 'POST' && path.endsWith('/query/chart')
            ? { queryUuid: 'q-1', metricQuery: {}, fields: {} }
            : page;
    const transport = createApiTransport(
        { apiKey: '', baseUrl: '', projectUuid: 'p-1' },
        adapter as never,
    );
    return transport.executeSavedChart({ chartUuid: 'chart-1' });
};

describe('a live data source result cut off at its row limit', () => {
    it('says so on the query result', async () => {
        const message =
            'Showing the first 1 rows, the most one HubSpot query can return. HubSpot has more: add filters to see the rest.';
        const result = await run(
            readyPage({
                liveResultNotices: [
                    { type: 'truncated', rowCount: 1, maxRows: 1, message },
                ],
            }),
        );
        expect(result.truncated).toEqual({ rowCount: 1, maxRows: 1, message });
    });

    it('is absent when the result is complete', async () => {
        expect((await run(readyPage())).truncated).toBeUndefined();
        expect(
            (await run(readyPage({ liveResultNotices: [] }))).truncated,
        ).toBeUndefined();
    });
});
