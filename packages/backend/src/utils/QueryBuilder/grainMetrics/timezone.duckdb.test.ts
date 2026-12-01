import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { type Explore } from '@lightdash/common';
import { composeSql, metricQuery } from './fixture';
import { exploresFromYaml } from './seedProject';

const MODEL = `
models:
  - name: tz_balances
    meta:
      primary_key: balance_id
    columns:
      - name: balance_id
        meta:
          dimension:
            type: number
      - name: recorded_at
        meta:
          dimension:
            type: timestamp
            time_intervals: [DAY]
      - name: balance
        meta:
          dimension:
            type: number
          metrics:
            closing_balance:
              type: sum
              semi_additive:
                time_dimension: recorded_at
`;

// A semi-additive metric grouped by a day in the query's timezone picks the
// last timestamp inside each local day.
describe('semi-additive metrics with a timestamp and a query timezone', () => {
    let instance: DuckDBInstance;
    let db: DuckDBConnection;
    let explore: Explore;

    beforeAll(async () => {
        instance = await DuckDBInstance.create(':memory:', { threads: '1' });
        db = await instance.connect();
        await db.run(`
            SET TimeZone = 'UTC';
            CREATE TABLE tz_balances AS SELECT * FROM (VALUES
                (1, TIMESTAMPTZ '2024-01-01 23:00:00+00', 100),
                (2, TIMESTAMPTZ '2024-01-02 03:00:00+00', 120),
                (3, TIMESTAMPTZ '2024-01-02 15:00:00+00', 130)
            ) t(balance_id, recorded_at, balance);
        `);
        explore = (await exploresFromYaml(MODEL)).tz_balances;
    });

    afterAll(() => {
        db.closeSync();
        instance.closeSync();
    });

    const closingByDay = async (timezone: string) => {
        const sql = composeSql(
            explore,
            metricQuery({
                exploreName: 'tz_balances',
                dimensions: ['tz_balances_recorded_at_day'],
                metrics: ['tz_balances_closing_balance'],
            }),
            { timezone, useTimezoneAwareDateTrunc: true },
        );
        const rows = (
            await db.runAndReadAll(sql)
        ).getRowObjectsJson() as Record<string, unknown>[];
        return rows
            .map((row) => [
                String(row.tz_balances_recorded_at_day).slice(0, 10),
                Number(row.tz_balances_closing_balance),
            ])
            .sort();
    };

    it('uses UTC days for a UTC query', async () => {
        expect(await closingByDay('UTC')).toEqual([
            ['2024-01-01', 100],
            ['2024-01-02', 130],
        ]);
    });

    it('uses local days for a query in another timezone', async () => {
        // 03:00 UTC on Jan 2 is 22:00 on Jan 1 in New York.
        expect(await closingByDay('America/New_York')).toEqual([
            ['2024-01-01', 120],
            ['2024-01-02', 130],
        ]);
    });
});
