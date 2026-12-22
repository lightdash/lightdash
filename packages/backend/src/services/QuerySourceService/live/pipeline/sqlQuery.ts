import { DimensionType, type ResultColumns } from '@lightdash/common';
import { LIVE_SQL_FETCH_TABLE, type LiveSqlSplit } from '../lql/split';
import { refuseLiveQuery } from '../query/refuse';
import { toOrList, type LiveRows } from './pipeline';
import { toLiveSqlErrorMessage, withLiveSql } from './sql';

/**
 * Runs the local SQL of a split live SQL query over the live query's rows:
 * its prepare statements, then the user's SQL, in a DuckDB that reads only
 * those rows. Returns the first `limit` rows, keyed by the SQL's column
 * names. Grouped rows that add up to more than the source's cap refuse,
 * and a query DuckDB can't run refuses with its first error line.
 */
export const runLiveSqlLocalStep = async ({
    local,
    rows,
    limit,
    label,
}: {
    local: LiveSqlSplit['local'];
    rows: LiveRows;
    limit: number | undefined;
    label: string;
}): Promise<LiveRows> => {
    if (local.expand) {
        const { countColumn, maxRows, narrowBy } = local.expand;
        const total = rows.rows.reduce(
            (sum, row) => sum + (Number(row[countColumn]) || 0),
            0,
        );
        if (total > maxRows) {
            throw refuseLiveQuery(
                'live_source.refused.row_limit',
                `${label} has ${total.toLocaleString('en-US')} rows for this SQL to read, and SQL on a live table reads at most ${maxRows.toLocaleString('en-US')}.${
                    narrowBy.length > 0
                        ? ` Filter by ${toOrList(narrowBy)} to narrow it.`
                        : ''
                }`,
            );
        }
    }
    try {
        // Every column the SQL reads, even when the live query returned no rows
        const fetchColumns: ResultColumns = {
            ...Object.fromEntries(
                local.fieldIds.map((fieldId) => [
                    fieldId,
                    { reference: fieldId, type: DimensionType.STRING },
                ]),
            ),
            ...rows.columns,
        };
        return await withLiveSql(
            { [LIVE_SQL_FETCH_TABLE]: { ...rows, columns: fetchColumns } },
            async (session) => {
                await local.prepare.reduce(
                    (ran, statement) =>
                        ran.then(() => session.run(statement).then(() => {})),
                    Promise.resolve(),
                );
                const result = await session.run(local.sql, limit);
                const columns: ResultColumns = Object.fromEntries(
                    Object.entries(result.types).map(([name, type]) => [
                        name,
                        { reference: name, type },
                    ]),
                );
                return {
                    rows:
                        limit === undefined
                            ? result.rows
                            : result.rows.slice(0, limit),
                    columns,
                };
            },
        );
    } catch (error) {
        throw refuseLiveQuery(
            'live_source.refused.sql',
            `Can't run this SQL on ${label}: ${toLiveSqlErrorMessage(error)}.`,
        );
    }
};
