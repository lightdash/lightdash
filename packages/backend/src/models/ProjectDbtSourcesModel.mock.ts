type RawQuery = { sql: string; bindings: unknown[] };

export const respondWithMatchingRows =
    <Row extends object>(rows: Row[]) =>
    (rawQuery: RawQuery): Row[] => {
        const columns = [...rawQuery.sql.matchAll(/"(\w+)" = (\?|\$\d+)/g)].map(
            (match) => match[1],
        );
        return rows.filter((row) =>
            columns.every(
                (column, index) =>
                    (row as Record<string, unknown>)[column] ===
                    rawQuery.bindings[index],
            ),
        );
    };
