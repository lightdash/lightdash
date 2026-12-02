import { type ItemsMap } from '../types/field';
import type { ResultRow } from '../types/results';
import { getConditionalFormattingMinMaxMapFromRows } from '../utils/conditionalFormatting';
import { getFieldMock } from './pivotQueryResults.mock';

const REVENUE = 'payments_total_revenue';
const AMOUNT = 'orders_total_order_amount';

const itemMap: ItemsMap = Object.fromEntries(
    ['payments_payment_method', 'orders_order_date_year', REVENUE, AMOUNT].map(
        (id) => [id, getFieldMock(id)!],
    ),
);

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
