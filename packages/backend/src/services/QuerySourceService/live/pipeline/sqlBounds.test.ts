import { DuckDBConnection } from '@duckdb/node-api';
import { DimensionType } from '@lightdash/common';
import { LIVE_SQL_FETCH_TABLE } from '../lql/split';
import { withLiveSql } from './sql';
import { runLiveSqlLocalStep } from './sqlQuery';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('live local SQL bounds', () => {
    it('pushes the display limit into a CTE self-join before JavaScript conversion', async () => {
        const stream = vi.spyOn(
            DuckDBConnection.prototype,
            'streamAndReadUntil',
        );
        const result = await runLiveSqlLocalStep({
            local: {
                fieldIds: [],
                prepare: [],
                sql: `WITH src AS (SELECT id FROM ${LIVE_SQL_FETCH_TABLE})
                    SELECT a.id AS left_id, b.id AS right_id
                    FROM src AS a CROSS JOIN src AS b
                    CROSS JOIN range(10000) AS r(n)`,
            },
            rows: {
                rows: [{ id: 'one' }, { id: 'two' }],
                columns: {
                    id: { reference: 'id', type: DimensionType.STRING },
                },
            },
            limit: 1,
            label: 'synthetic live table',
        });

        expect(result.rows).toHaveLength(1);
        const boundedCall = stream.mock.calls.find(([sql]) =>
            sql.includes('CROSS JOIN'),
        );
        expect(boundedCall?.[0]).toContain('LIMIT 1');
        expect(boundedCall?.[1]).toBe(1);
    });

    it('refuses a result whose conversion passes the execution deadline', async () => {
        vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValue(30_001);

        await expect(
            withLiveSql({}, (session) =>
                session.run('SELECT 1 AS converted', 1),
            ),
        ).rejects.toThrow('over 30 seconds');
    });
});
