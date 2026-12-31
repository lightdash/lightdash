import { SupportedDbtAdapter } from '../types/dbt';
import { ParameterError } from '../types/errors';
import {
    DuckdbConnectionType,
    WarehouseTypes,
    type WarehouseCredentials,
} from '../types/projects';
import type {
    UnnestSql,
    UnnestSqlArgs,
    WarehouseSqlBuilder,
} from '../types/warehouse';
import { VizAggregationOptions } from '../visualizations/types';
import assertUnreachable from './assertUnreachable';

// Snowflake's own domains, as listed by snowflake-sdk
export const SNOWFLAKE_HOST_SUFFIXES: readonly string[] = [
    '.snowflakecomputing.com',
    '.snowflakecomputing.cn',
    '.snowflakecomputing.mil',
];

export type ConnectionDefaults = {
    database: string | undefined;
    schema: string | undefined;
};

const nonEmpty = (value: string | undefined): string | undefined =>
    value || undefined;

export const getConnectionDefaults = (
    credentials: WarehouseCredentials,
): ConnectionDefaults => {
    switch (credentials.type) {
        case WarehouseTypes.POSTGRES:
        case WarehouseTypes.REDSHIFT:
        case WarehouseTypes.TRINO:
            return {
                database: nonEmpty(credentials.dbname),
                schema: nonEmpty(credentials.schema),
            };
        case WarehouseTypes.SNOWFLAKE:
        case WarehouseTypes.ATHENA:
        case WarehouseTypes.FABRIC:
            return {
                database: nonEmpty(credentials.database),
                schema: nonEmpty(credentials.schema),
            };
        case WarehouseTypes.BIGQUERY:
            return {
                database: nonEmpty(credentials.project),
                schema: nonEmpty(credentials.dataset),
            };
        case WarehouseTypes.DATABRICKS:
            return {
                database: nonEmpty(credentials.catalog),
                schema: nonEmpty(credentials.database),
            };
        case WarehouseTypes.CLICKHOUSE:
            return {
                database: undefined,
                schema: nonEmpty(credentials.schema),
            };
        case WarehouseTypes.DUCKDB:
            if (credentials.connectionType === DuckdbConnectionType.DUCKLAKE) {
                return {
                    database: nonEmpty(credentials.catalogAlias) ?? 'ducklake',
                    schema: nonEmpty(credentials.schema),
                };
            }
            if (
                credentials.connectionType === DuckdbConnectionType.EMBEDDED ||
                credentials.connectionType === DuckdbConnectionType.ANALYTICS
            ) {
                return {
                    database: undefined,
                    schema: nonEmpty(credentials.schema),
                };
            }
            return {
                database: nonEmpty(credentials.database),
                schema: nonEmpty(credentials.schema),
            };
        default:
            return assertUnreachable(
                credentials,
                'Unknown warehouse type when getting connection defaults',
            );
    }
};

// `NULL = NULL` is NULL in standard SQL, which silently drops rows in JOINs.
export const defaultNullSafeEqualSql = (left: string, right: string): string =>
    `(${left} = ${right} OR (${left} IS NULL AND ${right} IS NULL))`;

// UNNEST yields the element itself, so the alias addresses it directly.
export const getBigqueryUnnestSql = ({
    parentElementSql,
    columnSegment,
    alias,
}: UnnestSqlArgs): UnnestSql => ({
    fromSql: `UNNEST(${parentElementSql}.${columnSegment}) AS \`${alias}\` WITH OFFSET AS \`${alias}__offset\``,
    elementSql: `\`${alias}\``,
    offsetSql: `\`${alias}__offset\``,
    joinCondition: 'TRUE',
});

// posexplode_outer yields a (pos, col) row; the element lives in `col`. Any
// ON clause, even ON TRUE, makes Databricks plan the lateral join as a hash
// join plus shuffle instead of a single generate, so the join carries none.
export const getDatabricksUnnestSql = ({
    parentElementSql,
    columnSegment,
    alias,
}: UnnestSqlArgs): UnnestSql => ({
    fromSql: `LATERAL posexplode_outer(${parentElementSql}.${columnSegment}) AS \`${alias}\`(\`${alias}__offset\`, col)`,
    elementSql: `\`${alias}\`.col`,
    offsetSql: `\`${alias}__offset\``,
    joinCondition: null,
});

/**
 * @deprecated use WarehouseSqlBuilder.getFieldQuoteChar instead
 * @param warehouseType
 */
export const getFieldQuoteChar = (
    warehouseType: WarehouseTypes | undefined,
) => {
    if (warehouseType) {
        switch (warehouseType) {
            case WarehouseTypes.BIGQUERY:
            case WarehouseTypes.DATABRICKS:
                return '`';
            case WarehouseTypes.SNOWFLAKE:
            case WarehouseTypes.REDSHIFT:
            case WarehouseTypes.POSTGRES:
            case WarehouseTypes.TRINO:
            case WarehouseTypes.CLICKHOUSE:
            case WarehouseTypes.ATHENA:
            case WarehouseTypes.DUCKDB:
            case WarehouseTypes.FABRIC:
                return '"';
            default:
                return assertUnreachable(
                    warehouseType,
                    `Unknown warehouse type ${warehouseType}`,
                );
        }
    }
    return '"';
};

export const quoteFieldReference = (
    reference: string,
    fieldQuoteChar: string,
    adapterType?: SupportedDbtAdapter | WarehouseTypes,
): string => {
    if (
        fieldQuoteChar === '`' &&
        adapterType === SupportedDbtAdapter.BIGQUERY
    ) {
        return `\`${reference.replace(/\\/g, '\\\\').replace(/`/g, '\\`')}\``;
    }

    return `${fieldQuoteChar}${reference
        .split(fieldQuoteChar)
        .join(`${fieldQuoteChar}${fieldQuoteChar}`)}${fieldQuoteChar}`;
};

export const getAggregatedField = (
    warehouseSqlBuilder: WarehouseSqlBuilder,
    aggregation: VizAggregationOptions,
    reference: string,
): string => {
    if (!Object.values(VizAggregationOptions).includes(aggregation)) {
        throw new ParameterError(
            `Invalid visualization aggregation: ${aggregation}`,
        );
    }

    const adapterType = warehouseSqlBuilder.getAdapterType();
    const q = warehouseSqlBuilder.getFieldQuoteChar();
    const quotedReference = quoteFieldReference(reference, q, adapterType);
    switch (adapterType) {
        case SupportedDbtAdapter.BIGQUERY:
        case SupportedDbtAdapter.DATABRICKS:
        case SupportedDbtAdapter.SPARK:
        case SupportedDbtAdapter.SNOWFLAKE:
        case SupportedDbtAdapter.REDSHIFT:
        case SupportedDbtAdapter.TRINO:
        case SupportedDbtAdapter.ATHENA:
        case SupportedDbtAdapter.DUCKDB:
            const aggregationFunction =
                aggregation === VizAggregationOptions.ANY
                    ? 'ANY_VALUE'
                    : aggregation;
            return `${aggregationFunction}(${quotedReference})`;

        case SupportedDbtAdapter.POSTGRES:
            if (aggregation === VizAggregationOptions.ANY) {
                // ANY_VALUE on Postgres is only available from version v16+
                return `(ARRAY_AGG(${quotedReference}))[1]`;
            }
            break;
        case SupportedDbtAdapter.CLICKHOUSE:
            if (aggregation === VizAggregationOptions.ANY) {
                // ClickHouse uses any() function for ANY_VALUE equivalent
                return `any(${quotedReference})`;
            }
            break;
        case SupportedDbtAdapter.FABRIC:
            if (aggregation === VizAggregationOptions.ANY) {
                // T-SQL has no ANY_VALUE; MAX picks one value per group
                return `MAX(${quotedReference})`;
            }
            break;
        default:
            return assertUnreachable(
                adapterType,
                `Unknown warehouse type ${adapterType}`,
            );
    }
    return `${aggregation}(${quotedReference})`;
};
