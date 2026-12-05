import {
    ForbiddenError,
    NotFoundError,
    ParameterError,
    SupportedDbtAdapter,
    UnexpectedServerError,
    WeekDay,
    type ApiConnectorType,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { compileMetricQuery } from '../../../../queryCompiler';
import { MetricQueryBuilder } from '../../../../utils/QueryBuilder/MetricQueryBuilder';
import { type LiveCompiledRequest } from '../explores/definition';
import { formatVendorDetail, readVendorDetail } from '../httpErrors';
import { ALL_PUSHDOWN_REFUSED } from '../integration';
import { type LiveQuery } from '../types';
import { STORAGE_FILTERS_BY_TYPE } from './catalog';

/** Weeks start on Monday, as in DuckDB's own `date_trunc('week', …)`. */
export const STORAGE_SQL_BUILDER = warehouseSqlBuilderFromType(
    SupportedDbtAdapter.DUCKDB,
    WeekDay.MONDAY,
);

/** Most rows one query of a storage table returns. */
export const STORAGE_MAX_QUERY_ROWS = 50_000;

/**
 * Compiles a metric query on a storage explore into one DuckDB query over
 * the table's object, with the SQL builder warehouse explores use. Columns
 * are renamed by position, since field ids can be any length.
 */
export const compileStorageQuery = ({
    explore,
    metricQuery,
    timezone,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    timezone: string;
}): LiveCompiledRequest => {
    const { query: selectSql } = new MetricQueryBuilder({
        explore,
        compiledMetricQuery: compileMetricQuery({
            explore,
            metricQuery,
            warehouseSqlBuilder: STORAGE_SQL_BUILDER,
            availableParameters: [],
        }),
        warehouseSqlBuilder: STORAGE_SQL_BUILDER,
        parameterDefinitions: {},
        intrinsicUserAttributes: {},
        timezone,
    }).compileQuery({ excludeOrderByAndLimit: true });
    const quote = STORAGE_SQL_BUILDER.getFieldQuoteChar();
    const fieldIds = [
        ...metricQuery.dimensions,
        ...metricQuery.metrics,
        ...(metricQuery.tableCalculations ?? []).map(({ name }) => name),
    ];
    const columnByFieldId = new Map(
        fieldIds.map((fieldId, index) => [fieldId, `c${index}`]),
    );
    const orderBy = metricQuery.sorts.flatMap(({ fieldId, descending }) => {
        const column = columnByFieldId.get(fieldId);
        return column ? [`${column} ${descending ? 'DESC' : 'ASC'}`] : [];
    });
    return {
        query: [
            `SELECT ${fieldIds
                .map(
                    (fieldId) =>
                        `${quote}${fieldId}${quote} AS ${columnByFieldId.get(fieldId)}`,
                )
                .join(', ')}`,
            `FROM (\n${selectSql}\n) AS live_query`,
            ...(orderBy.length > 0 ? [`ORDER BY ${orderBy.join(', ')}`] : []),
        ].join('\n'),
        fieldIdsByColumn: Object.fromEntries(
            [...columnByFieldId].map(([fieldId, column]) => [column, fieldId]),
        ),
    };
};

/** Reads one DuckDB query, dropping trailing semicolons. */
export const parseStorageQuery = (query: string): string => {
    const sql = query.trim().replace(/;+$/, '').trim();
    if (sql.length === 0) {
        throw new ParameterError('The query is empty');
    }
    return sql;
};

const STORAGE_DATE_FILTERS = STORAGE_FILTERS_BY_TYPE.date;
const STORAGE_METRIC_FILTERS = STORAGE_FILTERS_BY_TYPE.number;

/**
 * How every storage integration queries: SQL in DuckDB over an object of each
 * file, so filters, table calculations and custom fields all compile into
 * the query.
 */
export const defineStorageQuery = <C extends ApiConnectorType>(
    label: string,
): LiveQuery<C, string> => ({
    request: parseStorageQuery,
    compile: ({ explore, metricQuery, timezone }) =>
        compileStorageQuery({ explore, metricQuery, timezone }),
    run: async ({ request, limit, runtime }) => {
        if (!runtime.storage) {
            throw new UnexpectedServerError(
                `${label} sources need the storage runtime to run queries`,
            );
        }
        return runtime.storage.query({
            sql: request,
            limit: Math.min(limit, STORAGE_MAX_QUERY_ROWS),
        });
    },
    toError: ({ status, body }) => {
        // The vendor's own words say why, such as a Sheet too large to export
        const detail = formatVendorDetail(readVendorDetail(body));
        const withDetail = (sentence: string) =>
            detail ? `${sentence}: ${detail}` : sentence;
        if (status === 404) {
            return new NotFoundError(
                withDetail(
                    `${label} can't find the file or folder, or no longer shares it with this source`,
                ),
            );
        }
        if (status === 401 || status === 403) {
            return new ForbiddenError(
                withDetail(
                    `${label} refused to share the file with this source; check its sign-in can still read it`,
                ),
            );
        }
        return new UnexpectedServerError(
            withDetail(`${label} answered with status ${status}`),
        );
    },
    capabilities: {
        filters: {
            operators: {
                ...STORAGE_FILTERS_BY_TYPE,
                metric: STORAGE_METRIC_FILTERS,
            },
            multipleValues: true,
            or: true,
            nestedGroups: true,
        },
        metricFilters: true,
        dates: {
            rangeRequired: false,
            operators: STORAGE_DATE_FILTERS,
            grains: [],
            timezone: 'configurable',
        },
        pushdown: {
            ...ALL_PUSHDOWN_REFUSED,
            tableCalculations: 'native',
            customDimensions: 'native',
            customMetrics: 'native',
            periodOverPeriod: 'native',
        },
    },
    limits: {
        // Writing an object of a large workbook takes a while on its first query
        timeoutMs: 120_000,
        maxRows: STORAGE_MAX_QUERY_ROWS,
        concurrentCalls: 4,
        callsPerSecond: null,
        buckets: [],
    },
    warehouseSqlBuilder: STORAGE_SQL_BUILDER,
});
