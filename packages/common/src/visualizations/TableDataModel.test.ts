import { CustomFormatType, DimensionType } from '../types/field';
import { ChartKind } from '../types/savedCharts';
import { TableDataModel } from './TableDataModel';
import { type IResultsRunner } from './types/IResultsRunner';

const resultsRunner: IResultsRunner = {
    getColumnNames: () => ['payment_method', 'total_amount'],
    getColumnTypes: () => ({
        payment_method: DimensionType.STRING,
        total_amount: DimensionType.NUMBER,
    }),
    getRows: () => [
        {
            payment_method: 'credit_card',
            total_amount: 100,
        },
    ],
    getPivotedVisualizationData: async () => ({
        queryUuid: undefined,
        columns: [],
        fileUrl: '',
        indexColumn: undefined,
        results: [],
        valuesColumns: [],
        columnCount: undefined,
    }),
    getPivotQueryDimensions: () => [],
    getPivotQueryMetrics: () => [],
    getPivotQueryCustomMetrics: () => [],
};

describe('TableDataModel', () => {
    it('shows result columns when column config is undefined', () => {
        const model = new TableDataModel({ resultsRunner });

        expect(model.getVisibleColumns()).toEqual([
            'payment_method',
            'total_amount',
        ]);
    });

    it('shows result columns when saved column config is empty', () => {
        const model = new TableDataModel({
            resultsRunner,
            columnsConfig: {},
        });

        expect(model.getVisibleColumns()).toEqual([
            'payment_method',
            'total_amount',
        ]);
    });

    it('respects explicit hidden columns', () => {
        const model = new TableDataModel({
            resultsRunner,
            columnsConfig: {
                payment_method: {
                    reference: 'payment_method',
                    label: 'Payment method',
                    visible: true,
                    frozen: false,
                },
                total_amount: {
                    reference: 'total_amount',
                    label: 'Total amount',
                    visible: false,
                    frozen: false,
                },
            },
        });

        expect(model.getVisibleColumns()).toEqual(['payment_method']);
    });

    it('drops the number format when a query returns text under the same alias', () => {
        const columnsConfig = new TableDataModel({ resultsRunner }).getConfig();
        columnsConfig.total_amount.formatOptions = {
            type: CustomFormatType.PERCENT,
        };
        const model = new TableDataModel({
            resultsRunner: {
                ...resultsRunner,
                getColumnTypes: () => ({
                    ...resultsRunner.getColumnTypes(),
                    total_amount: DimensionType.STRING,
                }),
            },
            columnsConfig,
        });

        expect(model.getConfig().total_amount).not.toHaveProperty(
            'formatOptions',
        );
        expect(
            model.mergeConfig(ChartKind.TABLE).columns.total_amount,
        ).not.toHaveProperty('formatOptions');
        expect(columnsConfig.total_amount.formatOptions).toBeDefined();
    });

    it('keeps column format options when merging config', () => {
        const formatOptions = {
            type: CustomFormatType.CURRENCY,
            currency: 'USD',
            round: 2,
        };
        const model = new TableDataModel({
            resultsRunner,
            columnsConfig: {
                payment_method: {
                    reference: 'payment_method',
                    label: 'Payment method',
                    visible: true,
                    frozen: false,
                },
                total_amount: {
                    reference: 'total_amount',
                    label: 'Total amount',
                    visible: true,
                    frozen: false,
                    formatOptions,
                },
            },
        });

        const { columns } = model.mergeConfig(ChartKind.TABLE);

        expect(columns.total_amount.formatOptions).toEqual(formatOptions);
        expect(columns.payment_method).not.toHaveProperty('formatOptions');
    });
});
