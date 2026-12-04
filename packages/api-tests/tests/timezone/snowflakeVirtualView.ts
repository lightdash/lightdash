import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiClient, Body } from '../../helpers/api-client';
import { login } from '../../helpers/auth';
import { hasSnowflakeCredentials } from '../../helpers/projects';
import {
    TIMEZONE_SNOWFLAKE_PROJECT,
    useSharedWarehouseProject,
} from '../../helpers/shared-projects';
import { updateDataTimezone } from '../../helpers/timezone-test';

/**
 * Snowflake virtual view timestamps with a data timezone (Asia/Tokyo).
 *
 * The same two moments stored as TIMESTAMP_TZ, TIMESTAMP_LTZ and as Tokyo
 * wall-clock TIMESTAMP_NTZ:
 *   report         2026-10-27 10:37 +09:00 = 2026-10-27 01:37 UTC
 *   near_midnight  2026-10-27 07:30 +09:00 = 2026-10-26 22:30 UTC
 * All three types must give the same instants and day buckets, like a dbt
 * explore does.
 */

const VIEW = 'tz_snowflake_virtual_view';
const VIEW_SQL = `SELECT 'report' AS label, '2026-10-27 10:37:00 +09:00'::TIMESTAMP_TZ AS created_at_tz, '2026-10-27 10:37:00 +09:00'::TIMESTAMP_LTZ AS created_at_ltz, '2026-10-27 10:37:00'::TIMESTAMP_NTZ AS created_at_ntz
UNION ALL
SELECT 'near_midnight', '2026-10-27 07:30:00 +09:00'::TIMESTAMP_TZ, '2026-10-27 07:30:00 +09:00'::TIMESTAMP_LTZ, '2026-10-27 07:30:00'::TIMESTAMP_NTZ`;
const COLUMNS = ['CREATED_AT_TZ', 'CREATED_AT_LTZ', 'CREATED_AT_NTZ'];
const LABEL = `${VIEW}_LABEL`;
// Cold Snowflake queries can exceed a short poll window.
const MAX_ATTEMPTS = 120;

type Row = Record<string, { value: { raw: string } }>;

const runQuery = async (
    client: ApiClient,
    projectUuid: string,
    {
        field,
        timezone,
        filters = {},
    }: {
        field: string;
        timezone: string;
        filters?: Record<string, unknown>;
    },
): Promise<Record<string, string>> => {
    const start = await client.post<Body<{ queryUuid: string }>>(
        `/api/v2/projects/${projectUuid}/query/metric-query`,
        {
            query: {
                exploreName: VIEW,
                dimensions: [LABEL, field],
                metrics: [],
                filters,
                sorts: [{ fieldId: LABEL, descending: true }],
                limit: 10,
                tableCalculations: [],
                timezone,
            },
        },
    );
    const { queryUuid } = start.body.results;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const poll = await client.get<
            Body<{ status: string; rows: Row[]; error?: string }>
        >(
            `/api/v2/projects/${projectUuid}/query/${queryUuid}?page=1&pageSize=10`,
        );
        const { status, rows, error } = poll.body.results;
        if (status === 'ready') {
            return Object.fromEntries(
                rows.map((row) => [row[LABEL].value.raw, row[field].value.raw]),
            );
        }
        if (status === 'error') throw new Error(`Query failed: ${error}`);
        await new Promise((resolve) => {
            setTimeout(resolve, 500);
        });
    }
    throw new Error('Query timed out');
};

const filterOn = (fieldId: string, operator: string, value: string) => ({
    dimensions: {
        id: 'root',
        and: [{ id: 'filter', target: { fieldId }, operator, values: [value] }],
    },
});

describe.skipIf(!hasSnowflakeCredentials())(
    'Data timezone — Snowflake virtual view timestamps',
    () => {
        let admin: ApiClient;
        let projectUuid: string;

        beforeAll(async () => {
            admin = await login();
            projectUuid = await useSharedWarehouseProject(
                admin,
                TIMEZONE_SNOWFLAKE_PROJECT,
            );
            await updateDataTimezone(admin, 'Asia/Tokyo', projectUuid);
            await admin.post(
                `/api/v1/projects/${projectUuid}/sqlRunner/virtual-view`,
                {
                    name: VIEW,
                    sql: VIEW_SQL,
                    columns: [
                        { reference: 'LABEL', type: 'string' },
                        ...COLUMNS.map((reference) => ({
                            reference,
                            type: 'timestamp',
                        })),
                    ],
                },
            );
        }, 420_000);

        afterAll(async () => {
            await admin.delete(
                `/api/v1/projects/${projectUuid}/sqlRunner/virtual-view/${VIEW}`,
                { failOnStatusCode: false },
            );
            await updateDataTimezone(admin, undefined, projectUuid);
        });

        it.each(COLUMNS)(
            '%s: raw values are the stored instants',
            async (column) => {
                const rows = await runQuery(admin, projectUuid, {
                    field: `${VIEW}_${column}`,
                    timezone: 'America/New_York',
                });
                expect(
                    Object.fromEntries(
                        Object.entries(rows).map(([label, raw]) => [
                            label,
                            new Date(raw).toISOString(),
                        ]),
                    ),
                ).toEqual({
                    report: '2026-10-27T01:37:00.000Z',
                    near_midnight: '2026-10-26T22:30:00.000Z',
                });
            },
        );

        it.each(
            COLUMNS.flatMap((column) =>
                [
                    {
                        timezone: 'Asia/Tokyo',
                        report: '2026-10-27',
                        nearMidnight: '2026-10-27',
                    },
                    {
                        timezone: 'America/New_York',
                        report: '2026-10-26',
                        nearMidnight: '2026-10-26',
                    },
                    {
                        timezone: 'UTC',
                        report: '2026-10-27',
                        nearMidnight: '2026-10-26',
                    },
                ].map((expected) => ({ column, ...expected })),
            ),
        )(
            '$column: day buckets in $timezone',
            async ({ column, timezone, report, nearMidnight }) => {
                const rows = await runQuery(admin, projectUuid, {
                    field: `${VIEW}_${column}_day`,
                    timezone,
                });
                expect(rows).toEqual({ report, near_midnight: nearMidnight });
            },
        );

        it.each(COLUMNS)(
            '%s: filters use the same instants as the select',
            async (column) => {
                const dayField = `${VIEW}_${column}_day`;
                const byDay = await runQuery(admin, projectUuid, {
                    field: dayField,
                    timezone: 'America/New_York',
                    filters: filterOn(dayField, 'equals', '2026-10-26'),
                });
                expect(Object.keys(byDay).sort()).toEqual([
                    'near_midnight',
                    'report',
                ]);

                const rawField = `${VIEW}_${column}`;
                const byInstant = await runQuery(admin, projectUuid, {
                    field: rawField,
                    timezone: 'UTC',
                    filters: filterOn(
                        rawField,
                        'greaterThan',
                        '2026-10-27T00:00:00Z',
                    ),
                });
                expect(Object.keys(byInstant)).toEqual(['report']);
            },
        );
    },
);
