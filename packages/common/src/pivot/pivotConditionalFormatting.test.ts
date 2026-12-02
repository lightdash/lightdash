import {
    ConditionalFormattingColorApplyTo,
    type ConditionalFormattingConfig,
} from '../types/conditionalFormatting';
import { type ItemsMap } from '../types/field';
import { FilterOperator } from '../types/filter';
import type { ResultRow } from '../types/results';
import { createColorFromRange } from '../utils/colors';
import { getConditionalFormattingMinMaxMapFromRows } from '../utils/conditionalFormatting';
import {
    buildWarehouseRowTotals,
    pivotResultsAsData,
    type PivotResultsDataCell,
} from './pivotQueryResults';
import {
    getFieldMock,
    SQL_PIVOT_DETAILS,
    SQL_PIVOTED_ROWS,
} from './pivotQueryResults.mock';

const RED = '#e03131';
const REVENUE = 'payments_total_revenue';
const AMOUNT = 'orders_total_order_amount';

const itemMap: ItemsMap = Object.fromEntries(
    ['payments_payment_method', 'orders_order_date_year', REVENUE, AMOUNT].map(
        (id) => [id, getFieldMock(id)!],
    ),
);

const greaterThan = (
    fieldId: string,
    value: number,
    applyTo = ConditionalFormattingColorApplyTo.CELL,
    color = RED,
): ConditionalFormattingConfig => ({
    target: { fieldId },
    color,
    applyTo,
    rules: [
        { id: 'rule', operator: FilterOperator.GREATER_THAN, values: [value] },
    ],
});

const pivotConfig = {
    pivotDimensions: ['payments_payment_method'],
    metricsAsRows: false,
    columnOrder: ['payments_payment_method', 'orders_order_date_year', REVENUE],
};

const exportData = ({
    conditionalFormattings,
    rows = SQL_PIVOTED_ROWS,
    pivotDetails = SQL_PIVOT_DETAILS,
    ...overrides
}: Partial<Parameters<typeof pivotResultsAsData>[0]> & {
    conditionalFormattings: ConditionalFormattingConfig[];
}) =>
    pivotResultsAsData({
        pivotConfig,
        rows,
        itemMap,
        customLabels: undefined,
        onlyRaw: false,
        pivotDetails,
        conditionalFormatting: {
            conditionalFormattings,
            minMaxMap: getConditionalFormattingMinMaxMapFromRows({
                fieldIds: new Set([REVENUE]),
                itemsMap: itemMap,
                rows,
                pivotValuesColumns: pivotDetails.valuesColumns,
                isColumnVisible: () => true,
            }),
            getColorFromRange: createColorFromRange(),
            // Like polished, throws for a string that is not a colour
            getReadableColor: (backgroundColor) => {
                if (backgroundColor.startsWith('var(')) {
                    throw new Error('Not a colour');
                }
                return `text-on-${backgroundColor}`;
            },
        },
        ...overrides,
    });

const fills = (row: PivotResultsDataCell[]) =>
    row.map((cell) => cell.style?.backgroundColor ?? null);

describe('pivot export conditional formatting', () => {
    it('colours the data cells and row totals the rule matches, never column totals', () => {
        const { dataRows } = exportData({
            conditionalFormattings: [greaterThan(REVENUE, 400)],
            pivotConfig: {
                ...pivotConfig,
                rowTotals: true,
                columnTotals: true,
            },
            warehouseRowTotals: buildWarehouseRowTotals(
                [
                    ['2025-01-01T00:00:00Z', 1746.77],
                    ['2024-01-01T00:00:00Z', 1189.6],
                    ['2023-01-01T00:00:00Z', 117.5],
                ].map(([year, total]) => ({
                    orders_order_date_year: {
                        value: { raw: year, formatted: String(year) },
                    },
                    [REVENUE]: {
                        value: { raw: total, formatted: String(total) },
                    },
                })),
                ['orders_order_date_year'],
            ),
            warehouseColumnTotals: Object.fromEntries(
                SQL_PIVOT_DETAILS.valuesColumns.map((column) => [
                    column.pivotColumnName,
                    1000,
                ]),
            ),
        });

        // [year, bank_transfer, coupon, credit_card, gift_card, Total]
        expect(dataRows.map(fills)).toEqual([
            [null, RED, null, RED, null, RED],
            [null, null, null, RED, null, RED],
            [null, null, null, null, null, null],
            [null, null, null, null, null, null],
        ]);
        expect(dataRows[0][1].style?.color).toBe(`text-on-${RED}`);
    });

    it('colours the cell under its header when no row dimension is shown', () => {
        const rows: ResultRow[] = [
            Object.fromEntries(
                Object.entries(SQL_PIVOTED_ROWS[0]).filter(
                    ([key]) => key !== 'orders_order_date_year',
                ),
            ),
        ];
        const { headers, dataRows } = exportData({
            conditionalFormattings: [greaterThan(REVENUE, 400)],
            rows,
            pivotDetails: { ...SQL_PIVOT_DETAILS, indexColumn: [] },
        });

        expect(headers[0]).toEqual([
            'Payment Method',
            'bank_transfer',
            'coupon',
            'credit_card',
            'gift_card',
        ]);
        expect(fills(dataRows[0])).toEqual([null, RED, null, RED, null]);
    });

    it('paints every cell of a row the row rule matches in its first pivot column', () => {
        const { dataRows } = exportData({
            conditionalFormattings: [
                greaterThan(
                    REVENUE,
                    400,
                    ConditionalFormattingColorApplyTo.ROW,
                ),
            ],
        });

        // Only 2025 has bank_transfer revenue above 400
        expect(dataRows.map(fills)).toEqual([
            [RED, RED, RED, RED, RED],
            [null, null, null, null, null],
            [null, null, null, null, null],
        ]);
    });

    it('formats metrics as rows by each row’s metric', () => {
        const pivotDetails = {
            ...SQL_PIVOT_DETAILS,
            valuesColumns: SQL_PIVOT_DETAILS.valuesColumns.flatMap(
                (column, columnIndex) => [
                    column,
                    {
                        ...column,
                        referenceField: AMOUNT,
                        pivotColumnName: `${AMOUNT}_${columnIndex}`,
                    },
                ],
            ),
        };
        const rows = SQL_PIVOTED_ROWS.map((row) => ({
            ...row,
            ...Object.fromEntries(
                SQL_PIVOT_DETAILS.valuesColumns.map((_, columnIndex) => [
                    `${AMOUNT}_${columnIndex}`,
                    { value: { raw: 5000, formatted: '5000' } },
                ]),
            ),
        }));

        const { dataRows } = exportData({
            conditionalFormattings: [greaterThan(REVENUE, 400)],
            rows,
            pivotDetails,
            pivotConfig: {
                ...pivotConfig,
                metricsAsRows: true,
                columnOrder: [...pivotConfig.columnOrder, AMOUNT],
            },
        });

        // [year, metric label, bank_transfer, coupon, credit_card, gift_card]
        expect(dataRows.slice(0, 2).map(fills)).toEqual([
            [null, null, RED, null, RED, null],
            [null, null, null, null, null, null],
        ]);
        expect(dataRows[0][1].formatted).toBe('Total Revenue');
        expect(dataRows[1][1].formatted).toBe('Order Amount');
    });

    it('spreads a colour range over the min and max of every pivot column', () => {
        const color = { start: '#ffffff', end: '#000000' };
        const { dataRows } = exportData({
            conditionalFormattings: [
                {
                    target: { fieldId: REVENUE },
                    color,
                    rule: { min: 'auto', max: 'auto' },
                },
            ],
        });

        // 780.06 is the largest value across all columns, 10.5 the smallest;
        // 493.78 tops only its own bank_transfer column
        expect(dataRows[0][1].style?.backgroundColor).toBe('#5f5f5f');
        expect(dataRows[0][3].style?.backgroundColor).toBe('#000');
    });

    it('gives cells that look alike one frozen style object and unstyled cells none', () => {
        const { dataRows } = exportData({
            conditionalFormattings: [
                {
                    ...greaterThan(REVENUE, 400),
                    textStyle: { bold: true },
                },
            ],
        });

        expect(dataRows[0][1].style).toBe(dataRows[0][3].style);
        expect(Object.isFrozen(dataRows[0][1].style)).toBe(true);
        expect(Object.isFrozen(dataRows[0][1].style?.textStyle)).toBe(true);
        expect(dataRows[0][2].style).toBeNull();
    });

    it.each([
        ['red', 'text-on-red'],
        ['hsl(65, 100%, 24.3%)', 'text-on-hsl(65, 100%, 24.3%)'],
        ['var(--chart-fill)', undefined],
    ])('fills a row coloured %s with text %s', (color, textColor) => {
        const { dataRows } = exportData({
            conditionalFormattings: [
                greaterThan(
                    REVENUE,
                    400,
                    ConditionalFormattingColorApplyTo.ROW,
                    color,
                ),
            ],
        });

        expect(dataRows[0][1].style).toEqual({
            backgroundColor: color,
            color: textColor,
            textStyle: undefined,
        });
    });

    it('leaves every cell unstyled without rules', () => {
        const { dataRows } = exportData({ conditionalFormattings: [] });

        expect(dataRows.flat().every((cell) => cell.style === null)).toBe(true);
    });
});

describe('getConditionalFormattingMinMaxMapFromRows', () => {
    it('handles more values than fit in one call’s arguments', () => {
        const rows: ResultRow[] = Array.from({ length: 200_000 }, (_, i) => ({
            [REVENUE]: { value: { raw: i, formatted: String(i) } },
        }));

        expect(
            getConditionalFormattingMinMaxMapFromRows({
                fieldIds: new Set([REVENUE]),
                itemsMap: itemMap,
                rows,
                pivotValuesColumns: undefined,
                isColumnVisible: () => true,
            }),
        ).toEqual({ [REVENUE]: { min: 0, max: 199_999 } });
    });
});

describe('getConditionalFormattingMinMaxMapFromRows field ids', () => {
    it('handles a field id shared with an object property', () => {
        const fieldId = 'constructor';
        expect(
            getConditionalFormattingMinMaxMapFromRows({
                fieldIds: new Set([fieldId]),
                itemsMap: { [fieldId]: itemMap[REVENUE] },
                rows: [10, 20].map((raw) => ({
                    [fieldId]: { value: { raw, formatted: String(raw) } },
                })),
                pivotValuesColumns: undefined,
                isColumnVisible: () => true,
            }),
        ).toEqual({ [fieldId]: { min: 10, max: 20 } });
    });
});
