import { SupportedDbtAdapter } from '../types/dbt';

/**
 * Clause-level differences between warehouse SQL dialects. The query builders
 * call these instead of writing LIMIT, GROUP BY positions or NULLS FIRST/LAST
 * inline, because Transact-SQL (Microsoft Fabric) accepts none of the three.
 */
export const isTransactSqlAdapter = (adapterType: SupportedDbtAdapter) =>
    adapterType === SupportedDbtAdapter.FABRIC;

// OFFSET/FETCH needs an ORDER BY; this one sorts by nothing
export const TRANSACT_SQL_NO_ORDER = 'ORDER BY (SELECT NULL)';

export const getLimitSql = (
    adapterType: SupportedDbtAdapter,
    limit: number,
    { offset, hasOrderBy }: { offset?: number; hasOrderBy: boolean },
): string => {
    if (isTransactSqlAdapter(adapterType)) {
        const fetch = `OFFSET ${offset ?? 0} ROWS FETCH NEXT ${limit} ROWS ONLY`;
        return hasOrderBy ? fetch : `${TRANSACT_SQL_NO_ORDER} ${fetch}`;
    }
    return offset ? `LIMIT ${limit} OFFSET ${offset}` : `LIMIT ${limit}`;
};

const SELECT_ALIAS_REGEX = /\s+AS\s+("[^"]*"|`[^`]*`|\[[^\]]*\]|\w+)\s*$/i;

/** `  expr AS "alias"` → `expr` */
export const stripSelectAlias = (select: string): string =>
    select.replace(SELECT_ALIAS_REGEX, '').trim();

/**
 * GROUP BY for a list of `expr AS alias` selects. Most warehouses group by
 * select position; Transact-SQL has to repeat the expressions.
 */
export const getGroupBySql = (
    adapterType: SupportedDbtAdapter,
    selects: string[],
    positionSeparator: string = ',',
): string | undefined => {
    if (selects.length === 0) return undefined;
    if (isTransactSqlAdapter(adapterType)) {
        return `GROUP BY ${selects.map(stripSelectAlias).join(', ')}`;
    }
    return `GROUP BY ${selects.map((_, i) => i + 1).join(positionSeparator)}`;
};

/**
 * One ORDER BY term. Transact-SQL has no NULLS FIRST/LAST, so an explicit
 * placement becomes a leading CASE sort key.
 */
export const getOrderBySql = (
    adapterType: SupportedDbtAdapter,
    expression: string,
    {
        descending,
        nullsFirst,
    }: { descending: boolean; nullsFirst: boolean | undefined },
): string => {
    const direction = descending ? ' DESC' : '';
    if (nullsFirst === undefined) return `${expression}${direction}`;
    if (isTransactSqlAdapter(adapterType)) {
        const [whenNull, otherwise] = nullsFirst ? [0, 1] : [1, 0];
        return `CASE WHEN ${expression} IS NULL THEN ${whenNull} ELSE ${otherwise} END, ${expression}${direction}`;
    }
    return `${expression}${direction}${
        nullsFirst ? ' NULLS FIRST' : ' NULLS LAST'
    }`;
};
