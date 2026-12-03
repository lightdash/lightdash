import {
    VIZ_DEFAULT_AGGREGATION,
    type DashboardFilters,
    type ParametersValuesMap,
    type PivotChartData,
    type QueryExecutionContext,
    type ResultColumns,
    type RunPivotQuery,
    type SortField,
    type SqlRunnerField,
    type SqlRunnerPivotQueryBody,
    type SqlRunnerQuery,
    type VizColumn,
    type VizSortBy,
} from '@lightdash/common';
import { type LightdashApi } from '../../api';
import { getVizIndexTypeFromSqlRunnerFieldType } from './BaseResultsRunner';
import {
    executeDashboardSqlChartPivotQuery,
    executeEmbedDashboardSqlChartPivotQuery,
    executeSqlChartPivotQuery,
    executeSqlPivotQuery,
} from './executeQuery';

// TODO: REMOVE THIS - temporary mapping logic - also needs access to fields :(
const convertSqlRunnerQueryToSqlRunnerPivotQuery = (
    query: SqlRunnerQuery,
    fields: SqlRunnerField[],
): Pick<
    SqlRunnerPivotQueryBody,
    'indexColumn' | 'groupByColumns' | 'valuesColumns'
> => {
    const indexReference = query.pivot?.index[0];
    const index = fields.find((field) => field.name === indexReference);
    const values = query.pivot?.values.map((value) => {
        const customMetric = query.customMetrics?.find(
            (metric) => metric.name === value,
        );

        // This should never be true
        if (!customMetric || customMetric.baseDimension === undefined) {
            throw new Error(
                'Unexpected error: incorrect pivot configuration, no metric',
            );
        }
        return {
            name: customMetric.baseDimension,
            aggregation: customMetric.aggType,
        };
    });
    const groupBy = query.pivot?.on.map((on) => {
        const f = fields.find((field) => field.name === on);
        if (!f) {
            throw new Error(
                'Unexpected error: incorrect pivot configuration, invalid groupBy',
            );
        }
        return f;
    });

    // An index is optional: charts that aggregate every row into a single
    // value (big number) pivot on values alone.
    if (indexReference !== undefined && index === undefined) {
        throw new Error(
            'Unexpected error: incorrect pivot configuration, invalid index',
        );
    }
    if (values === undefined || values.length === 0) {
        throw new Error('Unexpected error: incorrect pivot configuration');
    }
    return {
        indexColumn: index && {
            reference: index.name,
            type: getVizIndexTypeFromSqlRunnerFieldType(index.type),
        },
        valuesColumns: values.map((value) => ({
            reference: value.name,
            aggregation: value.aggregation ?? VIZ_DEFAULT_AGGREGATION,
        })),
        groupByColumns: groupBy?.map((f) => ({ reference: f.name })),
    };
};
// TEMPORARY
export const getPivotQueryFunctionForSqlQuery = (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        limit,
        sortBy,
        sql,
        fields,
        context,
        parameters,
        warehouseConnectionUuid,
    }: {
        projectUuid: string;
        limit?: number;
        sql: string;
        sortBy?: VizSortBy[];
        fields: SqlRunnerField[];
        context?: QueryExecutionContext;
        parameters: ParametersValuesMap;
        warehouseConnectionUuid?: string | null;
    },
): RunPivotQuery => {
    return async (query: SqlRunnerQuery) => {
        if (!query.pivot?.values.length) {
            return {
                queryUuid: undefined,
                results: [],
                indexColumn: undefined,
                valuesColumns: [],
                columns: [],
                fileUrl: undefined,
                columnCount: undefined,
            };
        }

        const { indexColumn, valuesColumns, groupByColumns } =
            convertSqlRunnerQueryToSqlRunnerPivotQuery(query, fields);

        const pivotResults = await executeSqlPivotQuery(
            lightdashApi,
            projectUuid,
            {
                context,
                limit,
                sql,
                pivotConfiguration: {
                    indexColumn,
                    valuesColumns,
                    groupByColumns,
                    sortBy,
                },
                parameters,
                ...(warehouseConnectionUuid === undefined
                    ? {}
                    : { warehouseConnectionUuid }),
            },
        );

        const columns: VizColumn[] = Object.keys(pivotResults.columns).map(
            (field) => ({
                reference: field,
            }),
        );

        return {
            queryUuid: pivotResults.queryUuid,
            fileUrl: pivotResults.fileUrl,
            results: pivotResults.results,
            indexColumn: pivotResults.indexColumn,
            valuesColumns: pivotResults.valuesColumns,
            columns,
            columnCount: pivotResults.columnCount,
        };
    };
};

export const getSqlChartPivotChartData = async (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        savedSqlUuid,
        limit,
        context,
        parameters,
    }: {
        projectUuid: string;
        savedSqlUuid: string;
        limit?: number;
        context?: QueryExecutionContext;
        parameters?: ParametersValuesMap;
    },
): Promise<
    PivotChartData & {
        queryUuid: string;
        originalColumns: ResultColumns;
        usedParametersValues: ParametersValuesMap;
    }
> => {
    const pivotResults = await executeSqlChartPivotQuery(
        lightdashApi,
        projectUuid,
        {
            savedSqlUuid,
            context,
            limit,
            parameters,
        },
    );

    const columns: VizColumn[] = Object.keys(pivotResults.columns).map(
        (field) => ({
            reference: field,
        }),
    );

    return {
        ...pivotResults,
        columns,
    };
};

export const getDashboardSqlChartPivotChartData = async (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        dashboardUuid,
        tileUuid,
        savedSqlUuid,
        limit,
        dashboardFilters,
        dashboardSorts,
        context,
        parameters,
        excludedParameterKeys,
        invalidateCache,
    }: {
        projectUuid: string;
        dashboardUuid: string;
        tileUuid: string;
        savedSqlUuid: string;
        limit?: number;
        dashboardFilters: DashboardFilters;
        dashboardSorts: SortField[]; // TODO: check if dashboardSorts is needed, seems to be unused
        context?: QueryExecutionContext;
        parameters?: ParametersValuesMap;
        excludedParameterKeys?: string[];
        invalidateCache?: boolean;
    },
): Promise<
    PivotChartData & {
        queryUuid: string;
        originalColumns: ResultColumns;
        usedParametersValues: ParametersValuesMap;
    }
> => {
    const pivotResults = await executeDashboardSqlChartPivotQuery(
        lightdashApi,
        projectUuid,
        {
            dashboardUuid,
            tileUuid,
            savedSqlUuid,
            context,
            dashboardFilters,
            dashboardSorts,
            limit,
            parameters,
            excludedParameterKeys,
            invalidateCache,
        },
    );

    const columns: VizColumn[] = Object.keys(pivotResults.columns).map(
        (field) => ({
            reference: field,
        }),
    );

    return {
        ...pivotResults,
        columns,
    };
};

export const getEmbedDashboardSqlChartPivotChartData = async (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        tileUuid,
        limit,
        dashboardFilters,
        dashboardSorts,
        parameters,
        excludedParameterKeys,
        invalidateCache,
    }: {
        projectUuid: string;
        tileUuid: string;
        limit?: number;
        dashboardFilters: DashboardFilters;
        dashboardSorts: SortField[];
        parameters?: ParametersValuesMap;
        excludedParameterKeys?: string[];
        invalidateCache?: boolean;
    },
): Promise<
    PivotChartData & {
        queryUuid: string;
        originalColumns: ResultColumns;
        usedParametersValues: ParametersValuesMap;
    }
> => {
    const pivotResults = await executeEmbedDashboardSqlChartPivotQuery(
        lightdashApi,
        projectUuid,
        {
            tileUuid,
            dashboardFilters,
            dashboardSorts,
            limit,
            parameters,
            excludedParameterKeys,
            invalidateCache,
        },
    );

    const columns: VizColumn[] = Object.keys(pivotResults.columns).map(
        (field) => ({
            reference: field,
        }),
    );

    return {
        ...pivotResults,
        columns,
    };
};
