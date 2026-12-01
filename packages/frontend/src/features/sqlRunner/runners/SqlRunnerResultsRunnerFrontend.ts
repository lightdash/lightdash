import {
    assertUnreachable,
    DimensionType,
    FieldType,
    QueryExecutionContext,
    SqlRunnerFieldType,
    type ParametersValuesMap,
    type PivotChartData,
    type RawResultRow,
    type ResultColumns,
    type SqlRunnerField,
    type VizColumn,
    type VizSortBy,
} from '@lightdash/common';
import { type LightdashApi } from '../../../api';
import { BaseResultsRunner } from '../../queryRunner/BaseResultsRunner';
import { getPivotQueryFunctionForSqlQuery } from '../../queryRunner/sqlRunnerPivotQueries';

const getSqlRunnerFieldTypeFromDimensionType = (
    type: DimensionType,
): SqlRunnerFieldType => {
    switch (type) {
        case DimensionType.STRING:
            return SqlRunnerFieldType.STRING;
        case DimensionType.NUMBER:
            return SqlRunnerFieldType.NUMBER;
        case DimensionType.BOOLEAN:
            return SqlRunnerFieldType.BOOLEAN;
        case DimensionType.DATE:
        case DimensionType.TIMESTAMP:
            return SqlRunnerFieldType.TIME;
        default:
            return assertUnreachable(type, `Unknown field type: ${type}`);
    }
};

const getColumnTypes = (
    columns: Pick<VizColumn, 'reference' | 'type'>[],
): Record<string, DimensionType> =>
    Object.fromEntries(
        columns.flatMap((column) =>
            column.type ? [[column.reference, column.type]] : [],
        ),
    );

export class SqlRunnerResultsRunnerFrontend extends BaseResultsRunner {
    constructor({
        columns,
        rows,
        projectUuid,
        limit,
        sql,
        sortBy,
        parameters,
        warehouseConnectionUuid,
        lightdashApi,
    }: {
        columns: VizColumn[];
        rows: RawResultRow[];
        projectUuid: string;
        limit?: number;
        sql: string;
        sortBy?: VizSortBy[];
        parameters: ParametersValuesMap;
        warehouseConnectionUuid?: string | null;
        lightdashApi: LightdashApi;
    }) {
        const fields: SqlRunnerField[] = columns.map((column) => ({
            kind: FieldType.DIMENSION,
            name: column.reference,
            type: getSqlRunnerFieldTypeFromDimensionType(
                column.type || DimensionType.STRING,
            ),
            visible: true,
            label: column.reference,
            // TODO: why are these required?
            availableGranularities: [],
            availableOperators: [],
        }));
        super({
            fields,
            rows,
            projectUuid,
            columnNames: fields.map((field) => field.name),
            columnTypes: getColumnTypes(columns),
            runPivotQuery: getPivotQueryFunctionForSqlQuery(lightdashApi, {
                projectUuid,
                limit,
                sql,
                fields,
                sortBy,
                context: QueryExecutionContext.SQL_RUNNER,
                parameters,
                warehouseConnectionUuid,
            }),
        });
    }
}

export class SqlChartResultsRunner extends BaseResultsRunner {
    constructor({
        pivotChartData,
        originalColumns,
    }: {
        pivotChartData: PivotChartData;
        originalColumns: ResultColumns;
    }) {
        const fields: SqlRunnerField[] = Object.values(originalColumns).map(
            (column) => ({
                kind: FieldType.DIMENSION,
                name: column.reference,
                type: getSqlRunnerFieldTypeFromDimensionType(
                    column.type || DimensionType.STRING,
                ),
                visible: true,
                label: column.reference,
                // TODO: why are these required?
                availableGranularities: [],
                availableOperators: [],
            }),
        );
        super({
            fields,
            rows: pivotChartData.results,
            columnNames: fields.map((field) => field.name),
            columnTypes: getColumnTypes(Object.values(originalColumns)),
            runPivotQuery: async () => pivotChartData,
        });
    }
}
