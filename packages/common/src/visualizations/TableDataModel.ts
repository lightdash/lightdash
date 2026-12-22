import { mapValues, omit } from 'es-toolkit/compat';
import { type AnyType } from '../types/any';
import { DimensionType } from '../types/field';
import { type RawResultRow } from '../types/results';
import { type ChartKind } from '../types/savedCharts';
import { type SqlRunnerQuery, type SqlRunnerSortBy } from '../types/sqlRunner';
import {
    type PivotChartData,
    type PivotTableData,
    type VizTableConfig,
    type VizTableDisplay,
    type VizTableHeaderSortConfig,
} from './types';
import type { IResultsRunner } from './types/IResultsRunner';

export class TableDataModel {
    private readonly resultsRunner: IResultsRunner;

    private readonly columnsConfig: VizTableConfig['columns'];

    constructor(args: {
        resultsRunner: IResultsRunner;
        columnsConfig?: VizTableConfig['columns'] | undefined;
    }) {
        this.resultsRunner = args.resultsRunner;
        if (
            !args.columnsConfig ||
            Object.keys(args.columnsConfig).length === 0
        ) {
            this.columnsConfig = this.getResultOptions().defaultColumnConfig;
            return;
        }

        const columnTypes = this.resultsRunner.getColumnTypes();
        this.columnsConfig = mapValues(args.columnsConfig, (column, key) =>
            column.formatOptions && columnTypes[key] !== DimensionType.NUMBER
                ? omit(column, ['formatOptions'])
                : column,
        );
    }

    private getColumns() {
        return this.resultsRunner.getColumnNames();
    }

    public getVisibleColumns() {
        return this.getColumns().filter((column) =>
            this.columnsConfig ? this.columnsConfig[column]?.visible : true,
        );
    }

    public getRows() {
        return this.resultsRunner.getRows();
    }

    public getRowsCount(): number {
        return this.getRows().length;
    }

    public getColumnsCount(): number {
        return this.getColumns().length;
    }

    static getTableHeaderSortConfig(
        columnNames: string[],
        query: SqlRunnerQuery,
    ): VizTableHeaderSortConfig {
        return columnNames.reduce<VizTableHeaderSortConfig>((acc, col) => {
            const sortBy = query.sortBy.find(
                (sort: SqlRunnerSortBy) => sort.name === col,
            );

            return {
                ...acc,
                [col]: {
                    direction: sortBy?.direction,
                },
            };
        }, {});
    }

    public getResultOptions() {
        const columns = this.getColumns().reduce<VizTableConfig['columns']>(
            (acc, key) => {
                const formatOptions = this.columnsConfig?.[key]?.formatOptions;
                return {
                    ...acc,
                    [key]: {
                        visible: this.columnsConfig?.[key]?.visible ?? true,
                        reference: key,
                        label: this.columnsConfig?.[key]?.label ?? key,
                        frozen: this.columnsConfig?.[key]?.frozen ?? false,
                        ...(formatOptions ? { formatOptions } : {}),
                    },
                };
            },
            {},
        );

        return { defaultColumnConfig: columns };
    }

    public getConfig() {
        return this.columnsConfig;
    }

    mergeConfig(chartKind: ChartKind.TABLE): VizTableConfig {
        return {
            type: chartKind,
            display: {},
            metadata: {
                version: 1,
            },
            columns: this.getResultOptions().defaultColumnConfig,
        };
    }

    // eslint-disable-next-line class-methods-use-this
    async getPivotedChartData(): Promise<PivotChartData> {
        // Not implemented in table yet
        return {
            queryUuid: undefined,
            columns: [],
            fileUrl: '',
            indexColumn: undefined,
            results: [],
            valuesColumns: [],
            columnCount: undefined,
        };
    }

    // eslint-disable-next-line class-methods-use-this
    getDataDownloadUrl(): string | undefined {
        // Not implemented in table yet
        return '';
    }

    getPivotedTableData(): PivotTableData | undefined {
        return {
            columns: this.getColumns(),
            rows: this.getRows(),
            columnTypes: this.resultsRunner.getColumnTypes(),
            columnsConfig: {},
        };
    }

    // eslint-disable-next-line class-methods-use-this
    getSpec(_display?: VizTableDisplay): {
        spec: Record<string, AnyType>;
        tableData: { columns: string[]; rows: RawResultRow[] } | undefined;
    } {
        return {
            spec: {
                columns: this.columnsConfig,
                visibleColumns: this.getVisibleColumns(),
            },
            tableData: undefined,
        };
    }
}
