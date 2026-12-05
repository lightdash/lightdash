import { DuckDBInstance } from '@duckdb/node-api';

/**
 * Parses only: DuckDB never runs the SQL it serializes, and this instance
 * holds no data and reads nothing else.
 */
const INSTANCE_OPTIONS = {
    threads: '1',
    memory_limit: '64MB',
    enable_external_access: 'false',
    autoinstall_known_extensions: 'false',
    autoload_known_extensions: 'false',
    allow_community_extensions: 'false',
    lock_configuration: 'true',
};

let parser: Promise<DuckDBInstance> | null = null;

const getParser = () => {
    parser ??= DuckDBInstance.create(':memory:', INSTANCE_OPTIONS).catch(
        (error) => {
            parser = null;
            throw error;
        },
    );
    return parser;
};

/** Why DuckDB couldn't parse a query, as its parser words it. */
export class LqlSyntaxError extends Error {}

/**
 * LQL as DuckDB's own parse tree (`json_serialize_sql`): untyped JSON that
 * `validateLqlStatement` narrows to the subset Lightdash reads.
 */
export const parseLql = async (sql: string): Promise<unknown> => {
    const connection = await (await getParser()).connect();
    try {
        const reader = await connection.runAndReadAll(
            'SELECT json_serialize_sql($sql::VARCHAR) AS tree',
            { sql },
        );
        const [row] = reader.getRowObjectsJS();
        const tree: unknown = JSON.parse(String(row?.tree));
        if (
            typeof tree === 'object' &&
            tree !== null &&
            'error' in tree &&
            tree.error === true
        ) {
            const message =
                'error_message' in tree ? String(tree.error_message) : '';
            throw new LqlSyntaxError(message || 'it doesn’t parse as SQL');
        }
        return tree;
    } finally {
        connection.closeSync();
    }
};
