import { SupportedDbtAdapter } from '../types/dbt';

/**
 * What each warehouse's SQL supports, for the clauses the query builders
 * assemble. This is the one place to declare a dialect difference; the render
 * functions below turn a declaration into SQL.
 */
export type SqlDialect = {
    /** `LIMIT n OFFSET m`, or `OFFSET m ROWS FETCH NEXT n ROWS ONLY` after an ORDER BY */
    rowLimit: 'limit' | 'offsetFetch';
    /** Group by select position (`GROUP BY 1,2`), or repeat each expression */
    groupBy: 'position' | 'expression';
    /** `NULLS FIRST`/`NULLS LAST`, or a leading sort key that flags nulls */
    nullOrdering: 'nullsClause' | 'sortKey';
    booleanLiterals: { true: string; false: string };
    /** A predicate that keeps every row */
    noOpPredicate: string;
};

const STANDARD_DIALECT: SqlDialect = {
    rowLimit: 'limit',
    groupBy: 'position',
    nullOrdering: 'nullsClause',
    booleanLiterals: { true: 'true', false: 'false' },
    noOpPredicate: 'true',
};

const TRANSACT_SQL_DIALECT: SqlDialect = {
    rowLimit: 'offsetFetch',
    groupBy: 'expression',
    nullOrdering: 'sortKey',
    booleanLiterals: { true: '1', false: '0' },
    noOpPredicate: '1=1',
};

export const SQL_DIALECTS: Record<SupportedDbtAdapter, SqlDialect> = {
    [SupportedDbtAdapter.BIGQUERY]: STANDARD_DIALECT,
    [SupportedDbtAdapter.DATABRICKS]: STANDARD_DIALECT,
    [SupportedDbtAdapter.SPARK]: STANDARD_DIALECT,
    [SupportedDbtAdapter.SNOWFLAKE]: STANDARD_DIALECT,
    [SupportedDbtAdapter.REDSHIFT]: STANDARD_DIALECT,
    [SupportedDbtAdapter.POSTGRES]: STANDARD_DIALECT,
    [SupportedDbtAdapter.TRINO]: STANDARD_DIALECT,
    [SupportedDbtAdapter.CLICKHOUSE]: STANDARD_DIALECT,
    [SupportedDbtAdapter.ATHENA]: STANDARD_DIALECT,
    [SupportedDbtAdapter.DUCKDB]: STANDARD_DIALECT,
    [SupportedDbtAdapter.FABRIC]: TRANSACT_SQL_DIALECT,
};

export const getSqlDialect = (adapterType: SupportedDbtAdapter): SqlDialect =>
    SQL_DIALECTS[adapterType];

// OFFSET/FETCH needs an ORDER BY; this one sorts by nothing
const NO_ORDER_SQL = 'ORDER BY (SELECT NULL)';

/** Row limit clause. `hasOrderBy` says whether the query already has an ORDER BY. */
export const getLimitSql = (
    adapterType: SupportedDbtAdapter,
    limit: number,
    { offset, hasOrderBy }: { offset?: number; hasOrderBy: boolean },
): string => {
    switch (getSqlDialect(adapterType).rowLimit) {
        case 'offsetFetch': {
            const fetch = `OFFSET ${offset ?? 0} ROWS FETCH NEXT ${limit} ROWS ONLY`;
            return hasOrderBy ? fetch : `${NO_ORDER_SQL} ${fetch}`;
        }
        case 'limit':
        default:
            return offset
                ? `LIMIT ${limit} OFFSET ${offset}`
                : `LIMIT ${limit}`;
    }
};

/**
 * GROUP BY for the leading select columns, given their expressions in select
 * order.
 */
export const getGroupBySql = (
    adapterType: SupportedDbtAdapter,
    expressions: string[],
    positionSeparator: string = ',',
): string | undefined => {
    if (expressions.length === 0) return undefined;
    switch (getSqlDialect(adapterType).groupBy) {
        case 'expression':
            return `GROUP BY ${expressions.join(', ')}`;
        case 'position':
        default:
            return `GROUP BY ${expressions
                .map((_, i) => i + 1)
                .join(positionSeparator)}`;
    }
};

/**
 * One ORDER BY term with its null placement. `sortSql` is the term with its
 * direction (`"a" DESC`); `sortKey` is the expression whose nulls are placed.
 */
export const getOrderBySql = (
    adapterType: SupportedDbtAdapter,
    {
        sortKey,
        sortSql,
        nullsFirst,
    }: { sortKey: string; sortSql: string; nullsFirst: boolean | undefined },
): string => {
    if (nullsFirst === undefined) return sortSql;
    switch (getSqlDialect(adapterType).nullOrdering) {
        case 'sortKey': {
            const [whenNull, otherwise] = nullsFirst ? [0, 1] : [1, 0];
            return `CASE WHEN ${sortKey} IS NULL THEN ${whenNull} ELSE ${otherwise} END, ${sortSql}`;
        }
        case 'nullsClause':
        default:
            return `${sortSql}${nullsFirst ? ' NULLS FIRST' : ' NULLS LAST'}`;
    }
};

export const getBooleanLiteralSql = (
    adapterType: SupportedDbtAdapter,
    value: boolean,
): string =>
    getSqlDialect(adapterType).booleanLiterals[value ? 'true' : 'false'];
