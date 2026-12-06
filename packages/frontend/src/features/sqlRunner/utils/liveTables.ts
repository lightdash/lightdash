import { type LiveSqlColumn, type LiveSqlTable } from '@lightdash/common';
import { type TableRef } from './tableRows';

/** The schema SQL names live tables in: `live.<table>`. */
export const LIVE_SCHEMA = 'live';

const equalsIgnoreCase = (a: string, b: string) =>
    a.toLowerCase() === b.toLowerCase();

// A live table is active under the `live` database and schema, which no warehouse table pairs
export const toLiveTableRef = (table: string): TableRef => ({
    database: LIVE_SCHEMA,
    schema: LIVE_SCHEMA,
    table,
});

export const isLiveTableRef = ({
    database,
    schema,
}: {
    database: string | undefined;
    schema: string | undefined;
}): boolean => database === LIVE_SCHEMA && schema === LIVE_SCHEMA;

/** The live table a `live.<table>` path names, if it is one. */
export const findLiveTable = (
    liveTables: LiveSqlTable[],
    path: string[],
): LiveSqlTable | undefined => {
    const [schema, table] = path;
    if (path.length !== 2 || !equalsIgnoreCase(schema, LIVE_SCHEMA)) {
        return undefined;
    }
    return liveTables.find(({ name }) => equalsIgnoreCase(name, table));
};

/** The names SQL reads a column by: its plain name, when no other column shares it, and its field id. */
export const getLiveColumnNames = ({ name, fieldId }: LiveSqlColumn) =>
    name && name !== fieldId ? [name, fieldId] : [fieldId];
