// Checks a live Microsoft Fabric warehouse against the Transact-SQL the
// query builder emits. Read-only: every statement is a SELECT.
//
//   FABRIC_HOST=xxxx.datawarehouse.fabric.microsoft.com FABRIC_DATABASE=... \
//   FABRIC_TENANT_ID=... FABRIC_CLIENT_ID=... FABRIC_CLIENT_SECRET=... \
//   pnpm -F backend exec tsx ../warehouses/scripts/fabricProbe.ts
import { FabricAuthenticationType, WarehouseTypes } from '@lightdash/common';
import { WINDOWS_TIME_ZONES } from '../../common/src/utils/windowsTimeZones';
import { FabricWarehouseClient } from '../src/warehouseClients/FabricWarehouseClient';

const required = (name: string): string => {
    const value = process.env[name];
    if (!value) throw new Error(`Set ${name}`);
    return value;
};

const client = new FabricWarehouseClient({
    type: WarehouseTypes.FABRIC,
    host: required('FABRIC_HOST'),
    port: Number(process.env.FABRIC_PORT ?? 1433),
    database: required('FABRIC_DATABASE'),
    schema: process.env.FABRIC_SCHEMA ?? 'dbo',
    authenticationType: FabricAuthenticationType.SERVICE_PRINCIPAL,
    tenantId: required('FABRIC_TENANT_ID'),
    clientId: required('FABRIC_CLIENT_ID'),
    clientSecret: required('FABRIC_CLIENT_SECRET'),
});

const ROWS = `(SELECT * FROM (VALUES
    (1, 'a', CAST('2024-03-10 06:30:00' AS datetime2(6)), 10, CAST(1 AS bit)),
    (2, 'a', CAST('2024-11-03 05:30:00' AS datetime2(6)), 3, CAST(0 AS bit)),
    (3, 'b', CAST('2024-07-01 12:00:00' AS datetime2(6)), NULL, CAST(1 AS bit))
) AS t(id, grp, ts, amount, flag))`;

const CHECKS: Array<{ name: string; sql: string }> = [
    { name: 'connect', sql: 'SELECT 1 AS ok' },
    {
        name: 'row limit: OFFSET/FETCH',
        sql: `SELECT id FROM ${ROWS} AS r ORDER BY id OFFSET 0 ROWS FETCH NEXT 2 ROWS ONLY`,
    },
    {
        name: 'row limit without a sort: ORDER BY (SELECT NULL)',
        sql: `SELECT id FROM ${ROWS} AS r ORDER BY (SELECT NULL) OFFSET 0 ROWS FETCH NEXT 2 ROWS ONLY`,
    },
    {
        name: 'group by expression, null placement by sort key, in a CTE chain',
        sql: `WITH metrics AS (
    SELECT DATETRUNC(month, ts) AS "month", SUM(amount) AS "total"
    FROM ${ROWS} AS r GROUP BY DATETRUNC(month, ts)
)
SELECT * FROM metrics
ORDER BY CASE WHEN "total" IS NULL THEN 1 ELSE 0 END, "total" DESC
OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY`,
    },
    {
        name: 'date truncation: iso_week, quarter, sub-day',
        sql: `SELECT DATETRUNC(iso_week, ts) AS w, DATETRUNC(quarter, ts) AS q, DATETRUNC(hour, ts) AS h,
    DATEADD(day, 6, DATETRUNC(iso_week, DATEADD(day, -6, ts))) AS sunday_week FROM ${ROWS} AS r`,
    },
    {
        name: 'date parts and names',
        sql: `SELECT DATEPART(iso_week, ts) AS wn, DATEPART(dayofyear, ts) AS doy, DATENAME(weekday, ts) AS dn,
    DATENAME(month, ts) AS mn, CONCAT('Q', DATEPART(quarter, ts)) AS qn,
    DATEDIFF(day, DATETRUNC(iso_week, ts), ts) AS iso_day FROM ${ROWS} AS r`,
    },
    {
        name: 'timezone: AT TIME ZONE round trip on datetime2',
        sql: `SELECT CAST((DATETRUNC(day, CAST((ts) AT TIME ZONE 'UTC' AT TIME ZONE 'Eastern Standard Time' AS datetime2(6)))) AT TIME ZONE 'Eastern Standard Time' AT TIME ZONE 'UTC' AS datetime2(6)) AS day_ny FROM ${ROWS} AS r`,
    },
    {
        name: 'percentile and median',
        sql: `SELECT APPROX_PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY amount) AS median FROM ${ROWS} AS r`,
    },
    {
        name: 'boolean filters as bit comparisons',
        sql: `SELECT COUNT(*) AS n FROM ${ROWS} AS r WHERE flag = 1 AND 1=1`,
    },
    {
        name: 'string filters',
        sql: `SELECT COUNT(*) AS n FROM ${ROWS} AS r WHERE LOWER(grp) LIKE LOWER('%A%') AND grp IN ('a', 'b')`,
    },
    {
        name: 'formula: division, average, rounding, strings',
        sql: `SELECT (CAST(amount AS FLOAT) / NULLIF(id, 0)) AS d, ROUND(amount, 0) AS r0, CEILING(amount) AS c,
    LEN(grp) AS l, CHARINDEX('a', grp) AS p, CONCAT(grp, '') AS s, GREATEST(id, amount) AS g, LEAST(id, amount) AS le,
    EOMONTH(ts) AS eom, CAST(GETDATE() AS DATE) AS today, DATEPART(YEAR, ts) AS y,
    CASE WHEN (amount > id) THEN 1 WHEN NOT (amount > id) THEN 0 END AS b
FROM ${ROWS} AS r`,
    },
    {
        name: 'formula: aggregates and windows',
        sql: `SELECT AVG(CAST(amount AS FLOAT)) OVER () AS a, SUM(amount) OVER () AS s,
    ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS rn,
    LAG(amount, 1, 0) OVER (ORDER BY id ASC) AS prev,
    SUM(amount) OVER (ORDER BY id ASC ROWS UNBOUNDED PRECEDING) AS running
FROM ${ROWS} AS r`,
    },
    {
        name: 'formula: week difference',
        sql: `SELECT (DATEDIFF(day, DATETRUNC(iso_week, ts), DATETRUNC(iso_week, GETDATE())) / 7) AS weeks FROM ${ROWS} AS r`,
    },
];

const run = async () => {
    let failed = 0;
    for (const check of CHECKS) {
        try {
            // eslint-disable-next-line no-await-in-loop
            const { rows } = await client.runQuery(check.sql);
            console.log(`ok    ${check.name}  ${JSON.stringify(rows[0])}`);
        } catch (error) {
            failed += 1;
            console.log(`FAIL  ${check.name}\n      ${String(error)}`);
        }
    }

    try {
        const { rows } = await client.runQuery(
            'SELECT name FROM sys.time_zone_info',
        );
        const known = new Set(rows.map((row) => String(row.name)));
        const missing = Object.keys(WINDOWS_TIME_ZONES).filter(
            (name) => !known.has(name),
        );
        if (missing.length > 0) {
            failed += 1;
            console.log(
                `FAIL  time zone names unknown to this warehouse: ${missing.join(', ')}`,
            );
        } else {
            console.log(`ok    all ${known.size} time zone names known`);
        }
    } catch (error) {
        failed += 1;
        console.log(`FAIL  sys.time_zone_info\n      ${String(error)}`);
    }

    try {
        const tables = await client.getAllTables();
        console.log(`ok    getAllTables returned ${tables.length} tables`);
    } catch (error) {
        failed += 1;
        console.log(`FAIL  getAllTables\n      ${String(error)}`);
    }

    console.log(failed === 0 ? '\nall checks passed' : `\n${failed} failed`);
    process.exit(failed === 0 ? 0 : 1);
};

void run();
