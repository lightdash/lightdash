import {
    assertUnreachable,
    AuthorizationError,
    BinType,
    CompiledCustomSqlDimension,
    CompiledDimension,
    CompiledExploreJoin,
    CompiledMetric,
    CompileError,
    convertFieldRefToFieldId,
    CustomBinDimension,
    CustomDimension,
    DbtModelJoinType,
    Dimension,
    DimensionType,
    Explore,
    FieldId,
    FieldReferenceError,
    findTablesWithMetricInflation,
    flattenFilterGroup,
    ForbiddenError,
    getCustomGroupOrderSql,
    getCustomGroupSelectSql,
    getCustomRangeSelectSql,
    getDateDimension,
    getDimensionMapFromTables,
    getFixedWidthBinSelectSql,
    getIntrinsicUserAttributeRegex,
    getItemId,
    getJoinedTables,
    getLimitSql,
    getSqlDialect,
    getSqlForTruncatedDate,
    getUserAttributeRegex,
    IntrinsicUserAttributes,
    isCompiledCustomSqlDimension,
    isInflationProofMetric,
    isSqlTableCalculation,
    JoinRelationship,
    lightdashVariablePattern,
    markBracesAsData,
    MAX_FIXED_NUMBER_BINS,
    MetricQuery,
    MetricType,
    NestedTableProvenance,
    parseAllReferences,
    QueryWarning,
    quoteFieldReference,
    SupportedDbtAdapter,
    TableCalculation,
    TableCalculationTotalMode,
    TableCalculationType,
    unmarkBraces,
    UserAttributeValueMap,
    WeekDay,
    type EscapedParameterValue,
    type FindTablesWithMetricInflationArgs,
    type WarehouseSqlBuilder,
} from '@lightdash/common';
import { isArray } from 'es-toolkit/compat';
import { hasUserAttribute } from '../../services/UserAttributesService/UserAttributeUtils';
import { isMetadataStatement } from './sqlScript';

export {
    findTablesWithMetricInflation,
    getJoinedTables,
    isInflationProofMetric,
};

export type TotalQueryKind =
    | 'grandTotal'
    | 'columnTotal'
    | 'rowTotal'
    | 'columnSubtotal'
    | 'rowSubtotal';

/**
 * Turns a source query into a totals query for the given grain. Consumed by
 * `TotalQueryBuilder` (to collapse the query) and `MetricQueryBuilder` (to
 * derive what to compute on top of the embedded source rows).
 */
export type TotalConfiguration = {
    kind: TotalQueryKind;
    // Required for subtotal kinds; undefined for every other kind.
    subtotalDimensions: string[] | undefined;
};

// Metric / table-calc filters compile to a post-aggregation WHERE at the
// source row grain, so a collapsed totals query cannot apply them directly.
export const hasBlockingTotalFilters = (metricQuery: MetricQuery): boolean => {
    const hasMetricFilters =
        !!metricQuery.filters.metrics &&
        flattenFilterGroup(metricQuery.filters.metrics).length > 0;
    const hasTableCalculationFilters =
        !!metricQuery.filters.tableCalculations &&
        flattenFilterGroup(metricQuery.filters.tableCalculations).length > 0;

    return hasMetricFilters || hasTableCalculationFilters;
};

// Calcs whose total is the SUM of their row-level values over the source
// result rows (totalMode 'sum_of_rows') rather than the calc re-applied to
// the collapsed totals row.
export const getSumOfRowsTableCalculations = (
    metricQuery: MetricQuery,
): TableCalculation[] =>
    metricQuery.tableCalculations.filter(
        (calc) =>
            calc.totalMode === TableCalculationTotalMode.SUM_OF_ROWS &&
            (!calc.type || calc.type === TableCalculationType.NUMBER),
    );

export const getDimensionFromId = ({
    dimId,
    dimensions,
    dimensionsWithoutAccess,
    adapterType,
    startOfWeek,
    timezone,
    columnTimezone,
}: {
    dimId: FieldId;
    dimensions: Record<string, CompiledDimension>;
    dimensionsWithoutAccess?: Record<string, CompiledDimension>;
    adapterType: SupportedDbtAdapter;
    startOfWeek: WeekDay | null | undefined;
    timezone?: string;
    columnTimezone?: string;
}): CompiledDimension => {
    const dimension = dimensions[dimId];

    if (!dimension) {
        const { baseDimensionId, newTimeFrame } = getDateDimension(dimId);

        if (baseDimensionId) {
            const baseField = getDimensionFromId({
                dimId: baseDimensionId,
                dimensions,
                dimensionsWithoutAccess,
                adapterType,
                startOfWeek,
                timezone,
                columnTimezone,
            });
            if (baseField && newTimeFrame) {
                const effectiveTimezone = baseField.skipTimezoneConversion
                    ? undefined
                    : timezone;
                return {
                    ...baseField,
                    compiledSql: getSqlForTruncatedDate(
                        adapterType,
                        newTimeFrame,
                        baseField.compiledSql,
                        baseField.type,
                        startOfWeek,
                        effectiveTimezone,
                        columnTimezone,
                        baseField.timestampDomain,
                    ),
                    timeInterval: newTimeFrame,
                };
            }
        }

        // At this point, we couldn't find the dimension with the given id
        // it is possible that the it references a dimension that the user doesn't have access to
        if (dimensionsWithoutAccess && dimensionsWithoutAccess[dimId]) {
            throw new AuthorizationError(
                "You don't have authorization to access this explore",
            );
        }
        throw new FieldReferenceError(
            `Tried to reference dimension with unknown field id: ${dimId}`,
        );
    }
    return dimension;
};

export const getDimensionFromFilterTargetId = ({
    filterTargetId,
    dimensions,
    dimensionsWithoutAccess,
    compiledCustomDimensions,
    adapterType,
    startOfWeek,
}: {
    filterTargetId: FieldId;
    dimensions: Record<string, CompiledDimension>;
    dimensionsWithoutAccess?: Record<string, CompiledDimension>;
    compiledCustomDimensions: CompiledCustomSqlDimension[];
    adapterType: SupportedDbtAdapter;
    startOfWeek: WeekDay | null | undefined;
}): CompiledDimension | CompiledCustomSqlDimension => {
    const dim = compiledCustomDimensions.find(
        (cd) => getItemId(cd) === filterTargetId,
    );
    if (dim && isCompiledCustomSqlDimension(dim)) {
        return dim;
    }
    return getDimensionFromId({
        dimId: filterTargetId,
        dimensions,
        dimensionsWithoutAccess,
        adapterType,
        startOfWeek,
    });
};

const getWrapChars = (wrapChar: string): [string, string] => {
    switch (wrapChar) {
        case '(':
        case ')':
            return ['(', ')'];
        case '':
            return ['', ''];
        default:
            return ['', ''];
    }
};

export const markValueAsData = (
    escapedValue: string,
    isLiveParameter: (name: string) => boolean,
): string =>
    markBracesAsData(escapedValue).replace(
        /\$\{\0((?:lightdash|ld)\.parameters\.(\w+(?:\.\w+)?))\}/g,
        (marked, reference: string, name: string) =>
            isLiveParameter(name) ? `\${${reference}}` : marked,
    );

/** A builder whose escaped strings are inert to later template passes. */
export const withValuesMarkedAsData = (
    sqlBuilder: WarehouseSqlBuilder,
    isLiveParameter: (name: string) => boolean = () => false,
): WarehouseSqlBuilder => {
    const markedSqlBuilder: WarehouseSqlBuilder = Object.create(sqlBuilder);
    markedSqlBuilder.escapeString = (value) =>
        markValueAsData(sqlBuilder.escapeString(value), isLiveParameter);
    return markedSqlBuilder;
};

export const replaceLightdashValues = (
    regex: RegExp,
    sql: string,
    valuesMap: Record<string, EscapedParameterValue>,
    quoteChar: string | '',
    wrapChar: string | '',
    {
        // Default to true since that's the current behavior for user attributes
        throwOnMissing = true,
        // ! This is only for error messages so we can reuse the same function for user attributes and parameters
        replacementName = 'user attribute',
        cast,
        escapeString,
        // Keys whose empty-string value is a legitimate value (substituted as quoted empty)
        // rather than treated as missing. Used for reserved params like date_zoom.
        allowEmptyKeys = new Set<string>(),
    }: {
        throwOnMissing?: boolean;
        replacementName?: 'user attribute' | 'parameter';
        cast?: 'DATE';
        escapeString?: (value: string) => string;
        allowEmptyKeys?: Set<string>;
    } = {},
): {
    replacedSql: string;
    references: Set<string>;
    missingReferences: Set<string>;
} => {
    const [leftWrap, rightWrap] = getWrapChars(wrapChar);
    const references = new Set<string>();
    const missingReferences = new Set<string>();

    // Single pass, so references inside substituted values are never expanded
    const replacedUserAttributesSql = sql.replace(
        regex,
        (placeholder: string, attribute: string) => {
            const attributeValues = valuesMap[attribute];
            references.add(attribute);

            if (attributeValues === undefined) {
                missingReferences.add(attribute);
                if (!throwOnMissing) return placeholder;
                throw new ForbiddenError(
                    `Missing ${replacementName} "${attribute}": "${unmarkBraces(sql)}"`,
                );
            }

            const isEmptyArray =
                isArray(attributeValues) && attributeValues.length === 0;
            const isEmptyString =
                typeof attributeValues === 'string' &&
                attributeValues.length === 0;
            // An empty string is a valid value for allow-listed keys (e.g. reserved
            // params): fall through to substitute it as a quoted empty value.
            const emptyIsAllowed =
                isEmptyString && allowEmptyKeys.has(attribute);
            if ((isEmptyArray || isEmptyString) && !emptyIsAllowed) {
                missingReferences.add(attribute);
                if (!throwOnMissing) return placeholder;
                throw new ForbiddenError(
                    `Invalid or missing ${replacementName} "${attribute}": "${unmarkBraces(sql)}"`,
                );
            }

            const escape = escapeString ?? ((value: string) => value);

            let valueString: string;
            if (isArray(attributeValues)) {
                valueString = attributeValues
                    .map((attributeValue) =>
                        typeof attributeValue === 'number'
                            ? String(attributeValue)
                            : `${quoteChar}${escape(attributeValue)}${quoteChar}`,
                    )
                    .join(', ');
            } else if (typeof attributeValues === 'number') {
                valueString = String(attributeValues);
            } else {
                const quotedValue = `${quoteChar}${escape(
                    attributeValues,
                )}${quoteChar}`;
                valueString =
                    cast === 'DATE'
                        ? `CAST(${quotedValue} AS DATE)`
                        : quotedValue;
            }

            return valueString;
        },
    );

    if (references.size === 0) {
        return { replacedSql: sql, references, missingReferences };
    }

    return {
        // NOTE: Wrap the replaced user attributes in parentheses to avoid issues with AND/OR operators
        replacedSql: `${leftWrap}${replacedUserAttributesSql}${rightWrap}`,
        references,
        missingReferences,
    };
};

export const replaceUserAttributes = (
    sql: string,
    intrinsicUserAttributes: IntrinsicUserAttributes,
    userAttributes: UserAttributeValueMap,
    quoteChar: string,
    wrapChar: string,
    escapeString: (value: string) => string,
): string => {
    // Replace user attributes in the SQL filter
    const { replacedSql: replacedSqlFilter } = replaceLightdashValues(
        getUserAttributeRegex(),
        sql,
        userAttributes,
        quoteChar,
        wrapChar,
        {
            // Hide references inside values from the intrinsic pass below
            escapeString: (value) =>
                escapeString(value).replaceAll('${', '$\0{'),
        },
    );

    // Replace intrinsic user attributes in the SQL filter
    const { replacedSql } = replaceLightdashValues(
        getIntrinsicUserAttributeRegex(),
        replacedSqlFilter,
        intrinsicUserAttributes,
        quoteChar,
        wrapChar,
        { escapeString },
    );

    return replacedSql.replaceAll('$\0{', '${');
};

export const replaceUserAttributesAsStrings = (
    sql: string,
    intrinsicUserAttributes: IntrinsicUserAttributes,
    userAttributes: UserAttributeValueMap,
    warehouseSqlBuilder: WarehouseSqlBuilder,
    opts?: { noWrap?: boolean },
) =>
    replaceUserAttributes(
        sql,
        intrinsicUserAttributes,
        userAttributes,
        warehouseSqlBuilder.getStringQuoteChar(),
        opts?.noWrap ? '' : '(',
        warehouseSqlBuilder.escapeString.bind(warehouseSqlBuilder),
    );

export const replaceUserAttributesRaw = (
    sql: string,
    intrinsicUserAttributes: IntrinsicUserAttributes,
    userAttributes: UserAttributeValueMap,
) =>
    // Raw replacement relies on a downstream compiler (e.g. the filter compiler)
    // to quote/escape the value, so it is not escaped here.
    replaceUserAttributes(
        sql,
        intrinsicUserAttributes,
        userAttributes,
        '',
        '',
        (value) => value,
    );

// A table-reference position (FROM/JOIN) cannot be quoted as a string literal,
// so escaping is not enough to neutralise a malicious value. Restrict it to
// identifier-safe characters and reject anything that could break out into
// structural SQL.
const assertSafeSqlIdentifierValue = (value: string): string => {
    if (!/^[A-Za-z0-9_.-]*$/.test(value)) {
        throw new ForbiddenError(
            `User attribute value "${value}" contains characters that are not allowed in a table reference`,
        );
    }
    return value;
};

export const replaceUserAttributesInSqlTable = (
    sql: string,
    intrinsicUserAttributes: IntrinsicUserAttributes,
    userAttributes: UserAttributeValueMap,
) =>
    replaceUserAttributes(
        sql,
        intrinsicUserAttributes,
        userAttributes,
        '',
        '',
        assertSafeSqlIdentifierValue,
    );

export const assertValidDimensionRequiredAttribute = (
    dimension: CompiledDimension,
    userAttributes: UserAttributeValueMap,
    field: string,
) => {
    // Throw error if user does not have the right requiredAttribute for this dimension
    if (dimension.requiredAttributes)
        Object.entries(dimension.requiredAttributes).map((attribute) => {
            const [attributeName, value] = attribute;
            let hasUserAttributeVal = false;

            if (typeof value === 'string') {
                hasUserAttributeVal = hasUserAttribute(
                    userAttributes,
                    attributeName,
                    value,
                );
            } else {
                hasUserAttributeVal = value.some((v) =>
                    hasUserAttribute(userAttributes, attributeName, v),
                );
            }

            if (!hasUserAttributeVal) {
                throw new ForbiddenError(
                    `Invalid or missing user attribute "${attribute}" on ${field}`,
                );
            }
            return undefined;
        });
};

export const getJoinType = (type: DbtModelJoinType = 'left') => {
    switch (type) {
        case 'inner':
            return 'INNER JOIN';
        case 'full':
            return 'FULL OUTER JOIN';
        case 'left':
            return 'LEFT OUTER JOIN';
        case 'right':
            return 'RIGHT OUTER JOIN';
        default:
            return assertUnreachable(type, `Unknown join type: ${type}`);
    }
};

export const sortMonthName = (fieldSql: string, descending: boolean) => `(
        CASE
            WHEN ${fieldSql} = 'January' THEN 1
            WHEN ${fieldSql} = 'February' THEN 2
            WHEN ${fieldSql} = 'March' THEN 3
            WHEN ${fieldSql} = 'April' THEN 4
            WHEN ${fieldSql} = 'May' THEN 5
            WHEN ${fieldSql} = 'June' THEN 6
            WHEN ${fieldSql} = 'July' THEN 7
            WHEN ${fieldSql} = 'August' THEN 8
            WHEN ${fieldSql} = 'September' THEN 9
            WHEN ${fieldSql} = 'October' THEN 10
            WHEN ${fieldSql} = 'November' THEN 11
            WHEN ${fieldSql} = 'December' THEN 12
            ELSE 0
        END
    )${descending ? ' DESC' : ''}`;
export const sortDayOfWeekName = (
    fieldSql: string,
    startOfWeek: WeekDay | null | undefined,
    descending: boolean,
) => {
    const calculateDayIndex = (dayNumber: number) => {
        if (startOfWeek === null || startOfWeek === undefined) return dayNumber; // startOfWeek can be 0, so don't do !startOfWeek
        return ((dayNumber + 7 - (startOfWeek + 2)) % 7) + 1;
    };
    return `(
        CASE
            WHEN ${fieldSql} = 'Sunday' THEN ${calculateDayIndex(1)}
            WHEN ${fieldSql} = 'Monday' THEN ${calculateDayIndex(2)}
            WHEN ${fieldSql} = 'Tuesday' THEN ${calculateDayIndex(3)}
            WHEN ${fieldSql} = 'Wednesday' THEN ${calculateDayIndex(4)}
            WHEN ${fieldSql} = 'Thursday' THEN ${calculateDayIndex(5)}
            WHEN ${fieldSql} = 'Friday' THEN ${calculateDayIndex(6)}
            WHEN ${fieldSql} = 'Saturday' THEN ${calculateDayIndex(7)}
            ELSE 0
        END
    )${descending ? ' DESC' : ''}`;
};
export const sortQuarterName = (fieldSql: string, descending: boolean) => `(
        CASE
            WHEN ${fieldSql} = 'Q1' THEN 1
            WHEN ${fieldSql} = 'Q2' THEN 2
            WHEN ${fieldSql} = 'Q3' THEN 3
            WHEN ${fieldSql} = 'Q4' THEN 4
            ELSE 0
        END
    )${descending ? ' DESC' : ''}`;
const ANSI_QUOTED = /'[^']*'|"[^"]*"/.source;
const BACKSLASH_QUOTED = /'(?:[^'\\]|\\[\s\S])*'|"(?:[^"\\]|\\[\s\S])*"|`[^`]*`/
    .source;
const DOLLAR_QUOTED = /(?<![\w$])\$(?<tag>\w*)\$[\s\S]*?\$\k<tag>\$/.source;
const RAW_QUOTED = /\b[rR]'[^']*'|\b[rR]"[^"]*"/.source;
const E_QUOTED = /\b[eE]'(?:[^'\\]|\\[\s\S])*'/.source;
const TRIPLE_QUOTED = /'''(?:[^\\]|\\[\s\S])*?'''|"""(?:[^\\]|\\[\s\S])*?"""/
    .source;

const BACKSLASH_BACKTICK_QUOTED = /`(?:[^`\\]|\\[\s\S])*`/.source;

const getQuotedPattern = (adapterType: SupportedDbtAdapter): string => {
    switch (adapterType) {
        case SupportedDbtAdapter.POSTGRES:
        case SupportedDbtAdapter.DUCKDB:
            return `${E_QUOTED}|${DOLLAR_QUOTED}|${ANSI_QUOTED}`;
        case SupportedDbtAdapter.TRINO:
        case SupportedDbtAdapter.ATHENA:
        case SupportedDbtAdapter.FABRIC:
            return ANSI_QUOTED;
        case SupportedDbtAdapter.BIGQUERY:
            return `${TRIPLE_QUOTED}|${BACKSLASH_BACKTICK_QUOTED}|${BACKSLASH_QUOTED}`;
        case SupportedDbtAdapter.DATABRICKS:
        case SupportedDbtAdapter.SPARK:
            return `${RAW_QUOTED}|${BACKSLASH_QUOTED}`;
        case SupportedDbtAdapter.SNOWFLAKE:
        case SupportedDbtAdapter.REDSHIFT:
            return `${DOLLAR_QUOTED}|${BACKSLASH_QUOTED}`;
        case SupportedDbtAdapter.CLICKHOUSE:
            return `${DOLLAR_QUOTED}|${BACKSLASH_BACKTICK_QUOTED}|${BACKSLASH_QUOTED}`;
        default:
            return assertUnreachable(adapterType, 'Unknown adapter type');
    }
};

const DASH_COMMENT = /--.*$/.source;
// `//` can also be part of an unquoted Snowflake stage path
const SLASH_COMMENT = /(?<!@\S{0,256})\/\/.*$/.source;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//.source;
const NESTED_BLOCK_COMMENT =
    /\/\*(?:(?!\/\*|\*\/)[\s\S]|\/\*(?:(?!\/\*|\*\/)[\s\S])*\*\/)*\*\//.source;

const getCommentPattern = (adapterType: SupportedDbtAdapter): string => {
    switch (adapterType) {
        case SupportedDbtAdapter.POSTGRES:
        case SupportedDbtAdapter.DUCKDB:
        case SupportedDbtAdapter.REDSHIFT:
        case SupportedDbtAdapter.DATABRICKS:
        case SupportedDbtAdapter.SPARK:
        case SupportedDbtAdapter.FABRIC:
            return `${DASH_COMMENT}|${NESTED_BLOCK_COMMENT}`;
        case SupportedDbtAdapter.CLICKHOUSE:
            return `${DASH_COMMENT}|${SLASH_COMMENT}|#[ !].*$|${NESTED_BLOCK_COMMENT}`;
        case SupportedDbtAdapter.SNOWFLAKE:
            return `${DASH_COMMENT}|${SLASH_COMMENT}|${BLOCK_COMMENT}`;
        case SupportedDbtAdapter.BIGQUERY:
            return `${DASH_COMMENT}|#.*$|${BLOCK_COMMENT}`;
        case SupportedDbtAdapter.TRINO:
        case SupportedDbtAdapter.ATHENA:
            return `${DASH_COMMENT}|${BLOCK_COMMENT}`;
        default:
            return assertUnreachable(adapterType, 'Unknown adapter type');
    }
};

// Remove comments, leaving comment-like text inside quotes untouched
export const removeComments = (
    sql: string,
    adapterType: SupportedDbtAdapter,
): string =>
    sql
        .trim()
        .replace(
            new RegExp(
                `(${getQuotedPattern(adapterType)})|${getCommentPattern(adapterType)}`,
                'gm',
            ),
            (_match, quoted: string | undefined) => quoted ?? '',
        );
// Remove trailing semicolon
export const removeTrailingSemicolon = (sql: string): string =>
    sql.trim().replace(/;+$/g, '').trim();

// Replace strings with placeholders and return the placeholders
const replaceStringsWithPlaceholders = (
    sql: string,
    adapterType: SupportedDbtAdapter,
): { sqlWithoutStrings: string; placeholders: string[] } => {
    const stringRegex = new RegExp(getQuotedPattern(adapterType), 'g');
    const placeholders: string[] = [];
    let index = 0;
    const sqlWithoutStrings = sql.replace(stringRegex, (match) => {
        placeholders.push(match);
        // eslint-disable-next-line no-plusplus
        return `__string_placeholder_${index++}__`;
    });
    return { sqlWithoutStrings, placeholders };
};

// Restore strings from placeholders
const restoreStringsFromPlaceholders = (
    sql: string,
    placeholders: string[],
): string =>
    sql.replace(
        /__string_placeholder_(\d+)__/g,
        (_, p1) => placeholders[Number(p1)],
    );

export interface LimitOffsetClause {
    limit: number;
    offset?: number;
}

// Extract the outer limit and offset clauses from a SQL query
export const extractOuterLimitOffsetFromSQL = (
    sql: string,
    adapterType: SupportedDbtAdapter,
): LimitOffsetClause | undefined => {
    let s = sql.trim();
    // remove comments
    s = removeComments(s, adapterType);
    // replace strings with placeholders
    const { sqlWithoutStrings } = replaceStringsWithPlaceholders(
        s,
        adapterType,
    );
    // match both LIMIT and optional OFFSET in any order
    const limitOffsetRegex =
        /\b(?:(?:limit\s+(\d+)(?:\s+offset\s+(\d+))?)|(?:offset\s+(\d+)\s+limit\s+(\d+)))\s*(?:;|\s*$)/gi;
    const matches = [...sqlWithoutStrings.matchAll(limitOffsetRegex)];
    if (matches.length > 0) {
        const lastMatch = matches[matches.length - 1];
        // If LIMIT comes first
        if (lastMatch[1] !== undefined) {
            return {
                limit: parseInt(lastMatch[1], 10),
                offset: lastMatch[2] ? parseInt(lastMatch[2], 10) : undefined,
            };
        }
        // If OFFSET comes first
        if (lastMatch[3] !== undefined) {
            return {
                limit: parseInt(lastMatch[4], 10),
                offset: parseInt(lastMatch[3], 10),
            };
        }
    }
    return undefined;
};

// Remove the outermost limit and offset clauses from SQL
export const removeCommentsAndOuterLimitOffset = (
    sql: string,
    adapterType: SupportedDbtAdapter,
): string => {
    let s = sql.trim();
    // remove comments
    s = removeComments(s, adapterType);
    // replace strings with placeholders
    const { sqlWithoutStrings, placeholders } = replaceStringsWithPlaceholders(
        s,
        adapterType,
    );
    // remove either "LIMIT x OFFSET y" or "OFFSET y LIMIT x" at the end of the query
    const limitOffsetRegex =
        /(\b(?:(?:limit\s+\d+(?:\s+offset\s+\d+)?)|(?:offset\s+\d+\s+limit\s+\d+))\s*(?:;|\s*)?)$/i;
    let sqlWithoutLimit = sqlWithoutStrings
        .trim()
        .replace(limitOffsetRegex, '');
    // remove semicolon from the end of the query
    sqlWithoutLimit = sqlWithoutLimit.trim().replace(/;+$/g, '');
    // normalize multiple spaces to a single space
    sqlWithoutLimit = sqlWithoutLimit.replace(/\s+/g, ' ');
    // remove any trailing semicolons, including those preceded by whitespace
    sqlWithoutLimit = sqlWithoutLimit.replace(/\s*;+\s*$/g, '').trim();
    // restore strings
    return restoreStringsFromPlaceholders(sqlWithoutLimit, placeholders);
};

const TRANSACT_SQL_FETCH =
    /\boffset\s+(\d+)\s+rows?\s+fetch\s+(?:next|first)\s+(\d+)\s+rows?\s+only\s*$/i;

// Drops everything nested in parentheses: subqueries, CTE bodies, OVER (...)
const getOuterSql = (sqlWithoutStrings: string): string => {
    let depth = 0;
    let outer = '';
    for (const char of sqlWithoutStrings) {
        if (char === '(') depth += 1;
        else if (char === ')') depth = Math.max(0, depth - 1);
        else if (depth === 0) outer += char;
    }
    return outer;
};

// Transact-SQL limits with OFFSET/FETCH, which must follow an ORDER BY
const applyTransactSqlLimit = (
    sqlQuery: string,
    limit: number,
    adapterType: SupportedDbtAdapter,
): string => {
    const sql = removeComments(sqlQuery, adapterType)
        .trim()
        .replace(/;+$/g, '')
        .trim();
    const { sqlWithoutStrings, placeholders } = replaceStringsWithPlaceholders(
        sql,
        adapterType,
    );
    const existingFetch = sqlWithoutStrings.match(TRANSACT_SQL_FETCH);
    if (existingFetch) {
        const fetch = Math.min(Number(existingFetch[2]), limit);
        return restoreStringsFromPlaceholders(
            sqlWithoutStrings.replace(
                TRANSACT_SQL_FETCH,
                `OFFSET ${existingFetch[1]} ROWS FETCH NEXT ${fetch} ROWS ONLY`,
            ),
            placeholders,
        );
    }
    const outerSql = getOuterSql(sqlWithoutStrings);
    // TOP cannot be combined with OFFSET/FETCH, so a TOP query keeps its own limit
    if (/\bselect\s+(?:distinct\s+|all\s+)?top\b/i.test(outerSql)) {
        return sql;
    }
    const separator = sql.includes('--') ? '\n' : ' ';
    return `${sql}${separator}${getLimitSql(adapterType, limit, {
        hasOrderBy: /\border\s+by\b/i.test(outerSql),
    })}`;
};

// Apply a limit (and optional offset) to a SQL query
export const applyLimitToSqlQuery = ({
    sqlQuery,
    limit,
    adapterType,
}: {
    sqlQuery: string;
    limit: number | null | undefined;
    adapterType: SupportedDbtAdapter;
}): string => {
    // do nothing if limit is undefined or the statement can't take a limit
    if (limit === undefined || isMetadataStatement(sqlQuery)) {
        // strip any trailing semicolons and comments
        let sql = removeComments(sqlQuery, adapterType);
        sql = sql.trim().replace(/;+$/g, '');
        return sql.trim();
    }
    if (limit === null) {
        return removeCommentsAndOuterLimitOffset(sqlQuery, adapterType);
    }
    if (getSqlDialect(adapterType).rowLimit === 'offsetFetch') {
        return applyTransactSqlLimit(sqlQuery, limit, adapterType);
    }
    // get any existing outer limit and offset from the SQL query
    const existingLimitOffset = extractOuterLimitOffsetFromSQL(
        sqlQuery,
        adapterType,
    );
    // calculate the new limit
    const limitToAppend =
        existingLimitOffset?.limit !== undefined
            ? Math.min(existingLimitOffset.limit, limit)
            : limit;
    // remove comments and limit/offset clauses from the SQL query
    const sqlWithoutCommentsAndLimits = removeCommentsAndOuterLimitOffset(
        sqlQuery,
        adapterType,
    );
    // append the limit and offset (if any) to the SQL query
    // A remaining `--` may still be a comment, so keep it off the LIMIT line
    const separator = sqlWithoutCommentsAndLimits.includes('--') ? '\n' : ' ';
    let result = `${sqlWithoutCommentsAndLimits}${separator}LIMIT ${limitToAppend}`;
    if (existingLimitOffset?.offset !== undefined) {
        result += ` OFFSET ${existingLimitOffset.offset}`;
    }
    return result;
};

export const getCustomSqlDimensionSql = ({
    warehouseSqlBuilder,
    customDimensions,
}: {
    warehouseSqlBuilder: WarehouseSqlBuilder;
    customDimensions: CompiledCustomSqlDimension[] | undefined;
}):
    | {
          selects: Record<string, string>;
          // Each select's expression without its alias, keyed like `selects`
          selectExprs: Record<string, string>;
          tables: string[];
      }
    | undefined => {
    if (customDimensions === undefined || customDimensions.length === 0) {
        return undefined;
    }
    const fieldQuoteChar = warehouseSqlBuilder.getFieldQuoteChar();
    const selects: Record<string, string> = {};
    const selectExprs: Record<string, string> = {};

    customDimensions.forEach(({ id, compiledSql }) => {
        const quotedAlias = `${fieldQuoteChar}${id}${fieldQuoteChar}`;
        selectExprs[id] = `(${compiledSql})`;
        selects[id] = `  ${selectExprs[id]} AS ${quotedAlias}`;
    });

    return {
        selects,
        selectExprs,
        tables: customDimensions.flatMap((d) => d.tablesReferences),
    };
};

export const getCustomBinDimensionSql = ({
    warehouseSqlBuilder,
    explore,
    customDimensions,
    intrinsicUserAttributes,
    userAttributes = {},
}: {
    warehouseSqlBuilder: WarehouseSqlBuilder;
    explore: Explore;
    customDimensions: CustomBinDimension[] | undefined;
    intrinsicUserAttributes: IntrinsicUserAttributes;
    userAttributes: UserAttributeValueMap | undefined;
}):
    | {
          ctes: string[];
          join: string | undefined;
          tables: string[];
          selects: Record<string, string>;
          // Bare bin-label expressions (no AS alias), keyed by dimension id,
          // for use outside a SELECT list (e.g. join conditions).
          exprs: Record<string, string>;
          // Every select's expression without its alias, keyed like `selects`
          selectExprs: Record<string, string>;
      }
    | undefined => {
    const startOfWeek = warehouseSqlBuilder.getStartOfWeek();

    const fieldQuoteChar = warehouseSqlBuilder.getFieldQuoteChar();
    if (customDimensions === undefined || customDimensions.length === 0)
        return undefined;

    customDimensions.forEach((customDimension) => {
        if (
            customDimension.binType === BinType.FIXED_NUMBER &&
            (!Number.isInteger(customDimension.binNumber) ||
                customDimension.binNumber < 1 ||
                customDimension.binNumber > MAX_FIXED_NUMBER_BINS)
        ) {
            throw new CompileError(
                `Invalid bin number for custom dimension "${customDimension.name}": must be a whole number between 1 and ${MAX_FIXED_NUMBER_BINS}.`,
            );
        }
    });

    const adapterType: SupportedDbtAdapter =
        warehouseSqlBuilder.getAdapterType();

    const getCteReference = (customDimension: CustomDimension) =>
        quoteFieldReference(
            `${getItemId(customDimension)}_cte`,
            fieldQuoteChar,
            adapterType,
        );
    const dimensions = getDimensionMapFromTables(explore.tables);
    const dimensionsWithoutAccess = getDimensionMapFromTables(
        explore.unfilteredTables ?? {},
    );
    const ctes = customDimensions.reduce<string[]>((acc, customDimension) => {
        switch (customDimension.binType) {
            case BinType.FIXED_WIDTH:
            case BinType.CUSTOM_RANGE:
            case BinType.CUSTOM_GROUP:
                // No need for cte
                return acc;
            case BinType.FIXED_NUMBER:
                const dimension = getDimensionFromId({
                    dimId: customDimension.dimensionId,
                    dimensions,
                    dimensionsWithoutAccess,
                    adapterType,
                    startOfWeek,
                });
                const baseTable = replaceUserAttributesInSqlTable(
                    explore.tables[customDimension.table].sqlTable,
                    intrinsicUserAttributes,
                    userAttributes,
                );
                const cte = ` ${getCteReference(customDimension)} AS (
                    SELECT
                        FLOOR(MIN(${dimension.compiledSql})) AS min_id,
                        CEIL(MAX(${dimension.compiledSql})) AS max_id,
                        FLOOR((MAX(${dimension.compiledSql}) - MIN(${
                            dimension.compiledSql
                        })) / ${customDimension.binNumber}) AS bin_width
                    FROM ${baseTable} AS ${fieldQuoteChar}${
                        customDimension.table
                    }${fieldQuoteChar}
                )`;

                return [...acc, cte];
            default:
                return assertUnreachable(
                    customDimension,
                    `Unknown bin type on cte`,
                );
        }
    }, []);

    const joins = customDimensions.reduce<string[]>((acc, customDimension) => {
        switch (customDimension.binType) {
            case BinType.CUSTOM_RANGE:
            case BinType.FIXED_WIDTH:
            case BinType.CUSTOM_GROUP:
                // No need for cte
                return acc;
            case BinType.FIXED_NUMBER:
                return [...acc, getCteReference(customDimension)];
            default:
                return assertUnreachable(
                    customDimension,
                    `Unknown bin type on join`,
                );
        }
    }, []);

    const tables: string[] = [];
    const selects: Record<string, string> = {};
    const exprs: Record<string, string> = {};
    const selectExprs: Record<string, string> = {};

    customDimensions.forEach((customDimension) => {
        const dimension = getDimensionFromId({
            dimId: customDimension.dimensionId,
            dimensions,
            dimensionsWithoutAccess,
            adapterType,
            startOfWeek,
        });
        // Check required attribute permission for parent dimension
        assertValidDimensionRequiredAttribute(
            dimension,
            userAttributes,
            `custom dimension: "${customDimension.name}"`,
        );
        tables.push(...(dimension.tablesReferences || [customDimension.table]));

        const dimensionId = getItemId(customDimension);
        const orderDimensionId = `${dimensionId}_order`;
        const quotedDimensionName = `${fieldQuoteChar}${dimensionId}${fieldQuoteChar}`;
        const quotedDimensionOrder = `${fieldQuoteChar}${orderDimensionId}${fieldQuoteChar}`;
        const cte = `${getCteReference(customDimension)}`;

        // Always generate the `_order` column alongside the bin dimension label.
        // Table calculation templates reference `{field}_order` for ORDER BY/PARTITION BY
        // regardless of whether the bin dimension has a query-level sort.
        const quoteChar = warehouseSqlBuilder.getStringQuoteChar();
        const dash = `${quoteChar} - ${quoteChar}`;

        switch (customDimension.binType) {
            case BinType.FIXED_WIDTH:
                const width = customDimension.binWidth;
                const widthBinExpr = getFixedWidthBinSelectSql({
                    binWidth: customDimension.binWidth,
                    baseDimensionSql: dimension.compiledSql,
                    warehouseSqlBuilder,
                });

                exprs[dimensionId] = widthBinExpr;
                selects[dimensionId] =
                    `${widthBinExpr} AS ${quotedDimensionName}`;

                selectExprs[dimensionId] = widthBinExpr;
                selectExprs[orderDimensionId] =
                    `FLOOR(${dimension.compiledSql} / ${width}) * ${width}`;
                selects[orderDimensionId] =
                    `${selectExprs[orderDimensionId]} AS ${quotedDimensionOrder}`;
                break;
            case BinType.FIXED_NUMBER:
                if (customDimension.binNumber <= 1) {
                    // Edge case, bin number with only one bucket does not need a CASE statement
                    const singleBinExpr = warehouseSqlBuilder.concatString(
                        `${cte}.min_id`,
                        dash,
                        `${cte}.max_id`,
                    );
                    exprs[dimensionId] = singleBinExpr;
                    selectExprs[dimensionId] = singleBinExpr;
                    selects[dimensionId] =
                        `${singleBinExpr} AS ${quotedDimensionName}`;
                    break;
                }

                const binWidth = `${cte}.bin_width`;

                const from = (i: number) =>
                    `${cte}.min_id + ${binWidth} * ${i}`;
                const to = (i: number) =>
                    `${cte}.min_id + ${binWidth} * ${i + 1}`;

                const binWhens = Array.from(
                    Array(customDimension.binNumber).keys(),
                ).map((i) => {
                    if (i !== customDimension.binNumber - 1) {
                        return `WHEN ${dimension.compiledSql} >= ${from(
                            i,
                        )} AND ${dimension.compiledSql} < ${to(
                            i,
                        )} THEN ${warehouseSqlBuilder.concatString(
                            from(i),
                            dash,
                            to(i),
                        )}`;
                    }
                    return `ELSE ${warehouseSqlBuilder.concatString(
                        from(i),
                        dash,
                        `${cte}.max_id`,
                    )}`;
                });

                // Add a NULL case for when the dimension is NULL, returning null as the value so it get's correctly formated with the symbol ∅
                const whens = [
                    `WHEN ${dimension.compiledSql} IS NULL THEN NULL`,
                    ...binWhens,
                ];

                const binCaseExpr = `CASE
                    ${whens.join('\n')}
                    END`;
                exprs[dimensionId] = binCaseExpr;
                selects[dimensionId] = `${binCaseExpr}
                    AS ${quotedDimensionName}`;

                const sortBinWhens = Array.from(
                    Array(customDimension.binNumber).keys(),
                ).map((i) => {
                    if (i !== customDimension.binNumber - 1) {
                        return `WHEN ${dimension.compiledSql} >= ${from(
                            i,
                        )} AND ${dimension.compiledSql} < ${to(i)} THEN ${i}`;
                    }
                    return `ELSE ${i}`;
                });

                const sortWhens = [
                    `WHEN ${dimension.compiledSql} IS NULL THEN ${customDimension.binNumber}`,
                    ...sortBinWhens,
                ];

                selectExprs[dimensionId] = binCaseExpr;
                selectExprs[orderDimensionId] = `CASE
                        ${sortWhens.join('\n')}
                        END`;
                selects[orderDimensionId] = `${selectExprs[orderDimensionId]}
                        AS ${quotedDimensionOrder}`;
                break;
            case BinType.CUSTOM_RANGE:
                const customRangeExpr = getCustomRangeSelectSql({
                    binRanges: customDimension.customRange,
                    baseDimensionSql: dimension.compiledSql,
                    warehouseSqlBuilder,
                });

                exprs[dimensionId] = customRangeExpr;
                selects[dimensionId] =
                    `${customRangeExpr} AS ${quotedDimensionName}`;

                const sortedRangeWhens = customDimension.customRange.map(
                    (range, i) => {
                        if (range.from === undefined) {
                            return `WHEN ${dimension.compiledSql} < ${range.to} THEN ${i}`;
                        }
                        if (range.to === undefined) {
                            return `ELSE ${i}`;
                        }

                        return `WHEN ${dimension.compiledSql} >= ${range.from} AND ${dimension.compiledSql} < ${range.to} THEN ${i}`;
                    },
                );

                const sortedWhens = [
                    `WHEN ${dimension.compiledSql} IS NULL THEN ${customDimension.customRange.length}`,
                    ...sortedRangeWhens,
                ];

                selectExprs[dimensionId] = customRangeExpr;
                selectExprs[orderDimensionId] = `CASE
                    ${sortedWhens.join('\n')}
                    END`;
                selects[orderDimensionId] = `${selectExprs[orderDimensionId]}
                    AS ${quotedDimensionOrder}`;
                break;

            case BinType.CUSTOM_GROUP:
                const binGroups = customDimension.customGroups.map((group) => ({
                    ...group,
                    name: markBracesAsData(group.name),
                    values: group.values.map((rule) => ({
                        ...rule,
                        value: markBracesAsData(rule.value),
                    })),
                }));
                const customGroupExpr = getCustomGroupSelectSql({
                    binGroups,
                    baseDimensionSql: dimension.compiledSql,
                    warehouseSqlBuilder,
                });
                exprs[dimensionId] = customGroupExpr;
                selects[dimensionId] =
                    `${customGroupExpr} AS ${quotedDimensionName}`;

                selectExprs[dimensionId] = customGroupExpr;
                selectExprs[orderDimensionId] = getCustomGroupOrderSql({
                    binGroups,
                    baseDimensionSql: dimension.compiledSql,
                    warehouseSqlBuilder,
                });
                selects[orderDimensionId] =
                    `${selectExprs[orderDimensionId]} AS ${quotedDimensionOrder}`;
                break;

            default:
                assertUnreachable(
                    customDimension,
                    `Unknown bin type on select`,
                );
        }
    });

    return {
        ctes,
        join: joins.length > 0 ? `CROSS JOIN ${joins.join(',\n')}` : undefined,
        tables: [...new Set(tables)],
        selects,
        exprs,
        selectExprs,
    };
};

type FindMetricInflationWarningsProps = FindTablesWithMetricInflationArgs & {
    metrics: Pick<CompiledMetric, 'name' | 'table' | 'type' | 'label'>[]; // metrics in query
};

/**
 * Time-of-day operations that silently no-op once a day-or-coarser date
 * dimension is cast to a real DATE (GLITCH-452). The reference is stripped
 * before matching, so this only catches ops the user wrote, not field names.
 * Kept tight on purpose: day-or-coarser math (intervals in days/weeks/months,
 * comparisons, datediff) is unaffected and must not warn.
 */
const SUB_DAY_TABLE_CALC_PATTERN =
    /\b(?:hours?|minutes?|seconds?|milliseconds?|microseconds?|epoch)\b|::\s*(?:timestamp|datetime)|\b(?:timestamp|datetime)_trunc\b|\bas\s+(?:timestamp|datetime)\b/i;

/**
 * Warns when a SQL table calculation applies a sub-day / time-of-day operation
 * to a day-or-coarser date dimension that has been cast to a real DATE under
 * timezone support. The cast drops the time component, so these ops produce
 * wrong results — the user should reference the raw timestamp dimension.
 */
export const findDateGrainTableCalcWarnings = ({
    tableCalculations,
    dimensions,
    useTimezoneAwareDateTrunc,
}: {
    tableCalculations: TableCalculation[];
    dimensions: Record<
        string,
        Pick<
            CompiledDimension,
            'type' | 'timeIntervalBaseDimensionType' | 'label'
        >
    >;
    useTimezoneAwareDateTrunc: boolean;
}): QueryWarning[] => {
    if (!useTimezoneAwareDateTrunc) {
        return [];
    }

    const warnings: QueryWarning[] = [];

    tableCalculations.forEach((calc) => {
        if (!isSqlTableCalculation(calc)) {
            return;
        }

        const refs = (calc.sql.match(lightdashVariablePattern) ?? []).map(
            (match) => match.slice(2, -1), // strip ${ and }
        );

        const castDateFieldIds = [
            ...new Set(
                refs
                    .map((ref) => {
                        // A ref is either an already-resolved field id or a
                        // "table.field" reference that needs converting.
                        if (dimensions[ref]) {
                            return ref;
                        }
                        try {
                            return convertFieldRefToFieldId(ref);
                        } catch {
                            return null;
                        }
                    })
                    .filter((fieldId): fieldId is string => {
                        const dim = fieldId ? dimensions[fieldId] : undefined;
                        // type DATE + TIMESTAMP base = a day-or-coarser trunc
                        // that GLITCH-452 collapses to a real DATE.
                        return (
                            !!dim &&
                            dim.type === DimensionType.DATE &&
                            dim.timeIntervalBaseDimensionType ===
                                DimensionType.TIMESTAMP
                        );
                    }),
            ),
        ];

        if (castDateFieldIds.length === 0) {
            return;
        }

        // Match time-of-day ops on the user-written SQL only (refs stripped).
        const userSql = calc.sql.replace(lightdashVariablePattern, ' ');
        if (!SUB_DAY_TABLE_CALC_PATTERN.test(userSql)) {
            return;
        }

        const labels = castDateFieldIds
            .map((fieldId) => dimensions[fieldId]?.label ?? fieldId)
            .join(', ');

        warnings.push({
            message: `Table calculation "${
                calc.displayName || calc.name
            }" applies a time-of-day operation to date field(s) ${labels}, which are truncated to whole dates when timezone support is enabled. The time component is dropped, so the result may be incorrect — reference the raw timestamp dimension instead.`,
            fields: castDateFieldIds,
        });
    });

    return warnings;
};

/**
 * Analyzes joins and metrics to identify potential metric inflation issues.
 */
export const findMetricInflationWarnings = ({
    tables,
    possibleJoins,
    baseTable,
    joinedTables,
    metrics,
}: FindMetricInflationWarningsProps): QueryWarning[] => {
    // Early return if empty joins or metrics
    if (metrics.length === 0 || joinedTables.size === 0) {
        return [];
    }

    // Find tables that potentially have metric inflation and tables without relationship value
    const {
        tablesWithMetricInflation,
        joinWithoutRelationship,
        tablesWithoutPrimaryKey,
    } = findTablesWithMetricInflation({
        baseTable,
        joinedTables,
        possibleJoins,
        tables,
    });

    // Find what metrics belong to those tables
    const metricsWithInflation = metrics.filter(
        (metric) =>
            tablesWithMetricInflation.has(metric.table) &&
            !isInflationProofMetric(metric.type),
    );

    // Generate warnings
    const warnings: QueryWarning[] = [];
    joinWithoutRelationship.forEach((table) => {
        warnings.push({
            message: `Join **"${table}"** is missing a join relationship type. This can prevent data duplication in joins. [Read more](https://docs.lightdash.com/references/joins#sql-fanouts)`,
            tables: [table],
        });
    });
    tablesWithoutPrimaryKey.forEach((table) => {
        warnings.push({
            message: `Table **"${table}"** is missing a primary key definition. This can prevent data duplication in joins. [Read more](https://docs.lightdash.com/references/tables#defining-primary-keys)`,
            tables: [table],
        });
    });
    metricsWithInflation.forEach((metric) => {
        warnings.push({
            message: `Metric **"${metric.label}"** could be inflated due to join relationships. [Read more](https://docs.lightdash.com/references/joins#metric-inflation-in-sql-joins)`,
            fields: [getItemId(metric)],
            tables: [metric.table],
        });
    });
    return warnings;
};

type FindUnnestCrossProductWarningsProps = {
    tables: {
        [tableName: string]: {
            nestedFrom?: Pick<
                NestedTableProvenance,
                'parentTable' | 'columnPath'
            >;
        };
    };
    joinedTables: Set<string>;
};

const getUnnestAncestors = (
    tables: FindUnnestCrossProductWarningsProps['tables'],
    tableName: string,
    visited: Set<string> = new Set(),
): string[] => {
    const parent = tables[tableName]?.nestedFrom?.parentTable;
    if (parent === undefined || visited.has(parent)) {
        return [];
    }
    return [parent, ...getUnnestAncestors(tables, parent, visited.add(parent))];
};

/**
 * Unnested tables that are not on one ancestry chain pair every element of
 * one array with every element of the other, so the row count multiplies.
 */
export const findUnnestCrossProductWarnings = ({
    tables,
    joinedTables,
}: FindUnnestCrossProductWarningsProps): QueryWarning[] => {
    const unnestedTables = Array.from(joinedTables).filter(
        (tableName) => tables[tableName]?.nestedFrom !== undefined,
    );
    const ancestors = new Set(
        unnestedTables.flatMap((tableName) =>
            getUnnestAncestors(tables, tableName),
        ),
    );
    const independentTables = unnestedTables.filter(
        (tableName) => !ancestors.has(tableName),
    );
    if (independentTables.length < 2) {
        return [];
    }
    const quoted = independentTables.map((tableName) => `**"${tableName}"**`);
    const tableList = `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}`;
    return [
        {
            message: `Repeated columns ${tableList} are unnested together, so each row pairs their elements and metrics can be inflated. [Read more](https://docs.lightdash.com/references/joins#sql-fanouts)`,
            tables: independentTables,
        },
    ];
};
