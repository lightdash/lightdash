import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import {
    ApiSourceCallsTableName,
    ExternalConnectionsTableName,
} from '../database/entities/externalConnections';
import { LiveSourceModel, parseApiSourceSchemaScan } from './LiveSourceModel';

const PROJECT_UUID = '00000000-0000-0000-0000-000000000001';
const CONNECTION_UUID = '00000000-0000-0000-0000-000000000010';

describe('LiveSourceModel', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new LiveSourceModel({
        database: database as unknown as Knex,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    describe('getApiSourceUsage', () => {
        it('sums usage per connection and rounds the median of calls that reached the integration', async () => {
            tracker.on.select(ApiSourceCallsTableName).responseOnce([
                {
                    external_connection_uuid: CONNECTION_UUID,
                    queries: '15',
                    api_calls: '12',
                    cache_hits: '3',
                    response_bytes: '4096',
                    median_duration_ms: 842.5,
                },
                {
                    external_connection_uuid: 'conn-reused-only',
                    queries: '5',
                    api_calls: '0',
                    cache_hits: '5',
                    response_bytes: null,
                    median_duration_ms: null,
                },
            ]);

            const since = new Date('2026-10-21T00:00:00Z');
            const usage = await model.getApiSourceUsage(PROJECT_UUID, since);

            expect(tracker.history.select[0].sql).toContain(
                '"created_at" >= $2',
            );
            expect(tracker.history.select[0].bindings).toContain(since);

            expect(tracker.history.select[0].sql).toContain(
                'percentile_cont(0.5) within group (order by duration_ms) filter (where api_calls > 0)',
            );
            expect(tracker.history.select[0].sql).toContain(
                'count(*) as queries',
            );
            expect(tracker.history.select[0].sql).toContain(
                'count(*) filter (where cache_hit) as cache_hits',
            );
            expect(usage).toEqual([
                {
                    externalConnectionUuid: CONNECTION_UUID,
                    queries: 15,
                    apiCalls: 12,
                    cacheHits: 3,
                    responseBytes: 4096,
                    medianDurationMs: 843,
                },
                {
                    externalConnectionUuid: 'conn-reused-only',
                    queries: 5,
                    apiCalls: 0,
                    cacheHits: 5,
                    responseBytes: 0,
                    medianDurationMs: null,
                },
            ]);
        });
    });

    describe('cleanupApiSourceCalls', () => {
        const cutoff = new Date('2026-10-21T00:00:00Z');
        const OTHER_CONNECTION_UUID = 'conn-2';
        const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

        /** A call log the mocked deletes act on, as Postgres would. */
        const seedCallLog = () => {
            const rows = [
                ...['2026-10-01', '2026-10-02', '2026-10-03'].map((d) => ({
                    connection: CONNECTION_UUID,
                    createdAt: day(d),
                })),
                { connection: CONNECTION_UUID, createdAt: day('2026-11-01') },
                {
                    connection: OTHER_CONNECTION_UUID,
                    createdAt: day('2026-10-05'),
                },
                {
                    connection: OTHER_CONNECTION_UUID,
                    createdAt: day('2026-11-02'),
                },
            ];
            tracker.on
                .select(ExternalConnectionsTableName)
                .responseOnce([
                    { external_connection_uuid: CONNECTION_UUID },
                    { external_connection_uuid: OTHER_CONNECTION_UUID },
                ]);
            tracker.on.delete(ApiSourceCallsTableName).response((query) => {
                const [connection, before, limit] = query.bindings as [
                    string,
                    Date,
                    number,
                ];
                const expired = rows
                    .filter(
                        (row) =>
                            row.connection === connection &&
                            row.createdAt < before,
                    )
                    .slice(0, limit);
                expired.forEach((row) => rows.splice(rows.indexOf(row), 1));
                return expired.length;
            });
            return rows;
        };

        it('deletes rows older than the cutoff per source, in batches, and keeps newer ones', async () => {
            const rows = seedCallLog();

            const result = await model.cleanupApiSourceCalls(cutoff, {
                batchSize: 2,
                delayMs: 0,
                maxBatches: 10,
            });

            expect(result).toEqual({
                totalDeleted: 4,
                batchCount: 3,
                completed: true,
            });
            expect(rows).toEqual([
                { connection: CONNECTION_UUID, createdAt: day('2026-11-01') },
                {
                    connection: OTHER_CONNECTION_UUID,
                    createdAt: day('2026-11-02'),
                },
            ]);
            expect(tracker.history.delete[0].sql).toContain(
                '"external_connection_uuid" = $1 and "created_at" < $2',
            );
        });

        it('stops at the batch cap with expired rows left', async () => {
            const rows = seedCallLog();

            const result = await model.cleanupApiSourceCalls(cutoff, {
                batchSize: 2,
                delayMs: 0,
                maxBatches: 1,
            });

            expect(result).toEqual({
                totalDeleted: 2,
                batchCount: 1,
                completed: false,
            });
            expect(rows).toHaveLength(4);
        });
    });
});

describe('parseApiSourceSchemaScan', () => {
    const requestedAt = new Date('2026-11-04T10:00:00.000Z');

    it('keeps a recent pending scan pending', () => {
        expect(
            parseApiSourceSchemaScan(
                { status: 'pending', requestedAt: requestedAt.toISOString() },
                new Date(requestedAt.getTime() + 60 * 1000),
            ),
        ).toEqual({ status: 'pending', requestedAt });
    });

    it('reports a pending scan that outlived its worker as failed', () => {
        expect(
            parseApiSourceSchemaScan(
                { status: 'pending', requestedAt: requestedAt.toISOString() },
                new Date(requestedAt.getTime() + 60 * 60 * 1000),
            ),
        ).toEqual({
            status: 'failed',
            scannedAt: requestedAt,
            error: 'The schema scan did not finish',
        });
    });
});
