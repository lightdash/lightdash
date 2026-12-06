import { DimensionType } from '@lightdash/common';
import * as ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { type StorageFile } from '../system';
import { CSV_FORMAT } from './csv';
import { findStorageFormat } from './format';
import { STORAGE_FORMATS } from './index';
import { XLSX_FORMAT } from './xlsx';

const file = (name: string): StorageFile => ({
    id: name,
    name,
    kind: 'file',
    parentId: null,
    version: 'v1',
});

const workbookBytes = async (
    build: (workbook: ExcelJS.Workbook) => void,
): Promise<Buffer> => {
    const workbook = new ExcelJS.Workbook();
    build(workbook);
    return Buffer.from(await workbook.xlsx.writeBuffer());
};

describe('storage formats', () => {
    it('picks the reader by file name or type', () => {
        expect(
            findStorageFormat(STORAGE_FORMATS, { name: 'a.CSV' })?.label,
        ).toBe('CSV');
        expect(
            findStorageFormat(STORAGE_FORMATS, { name: 'a.xlsx' })?.label,
        ).toBe('Excel workbook');
        expect(
            findStorageFormat(STORAGE_FORMATS, {
                name: 'export',
                mimeType: 'text/csv',
            })?.label,
        ).toBe('CSV');
        expect(
            findStorageFormat(STORAGE_FORMATS, { name: 'notes.pdf' }),
        ).toBeUndefined();
    });

    it('reads a CSV as one table, typing each column from every row', async () => {
        const read = await CSV_FORMAT.read(
            file('orders.csv'),
            Buffer.from(
                'order_id,Region,Amount,Placed,Paid\n1,EU,3.5,2026-01-02,true\n2,US,4,2026-01-03,false\n',
            ),
        );

        expect(read.skipped).toEqual([]);
        expect(read.tables).toHaveLength(1);
        const [table] = read.tables;
        expect(table.sheetId).toBe('');
        expect(table.sheetName).toBeNull();
        expect(table.columns).toEqual([
            { name: 'order_id', type: DimensionType.NUMBER },
            { name: 'Region', type: DimensionType.STRING },
            { name: 'Amount', type: DimensionType.NUMBER },
            { name: 'Placed', type: DimensionType.DATE },
            { name: 'Paid', type: DimensionType.BOOLEAN },
        ]);
        expect(table.rows).toHaveLength(2);
        expect(table.rows[0].slice(0, 3)).toEqual([1, 'EU', 3.5]);
    });

    it('skips an empty CSV', async () => {
        const read = await CSV_FORMAT.read(file('empty.csv'), Buffer.from(''));

        expect(read).toEqual({
            tables: [],
            skipped: [{ sheetName: null, reason: 'The file is empty' }],
        });
    });

    it('reads a workbook of three sheets as three tables keyed by sheet id', async () => {
        const bytes = await workbookBytes((workbook) => {
            const sales = workbook.addWorksheet('Sales');
            sales.addRow(['Region', 'Amount', 'Day', 'Won']);
            sales.addRow(['EU', 3, new Date(Date.UTC(2026, 0, 2)), true]);
            sales.addRow(['US', 4.5, new Date(Date.UTC(2026, 0, 3)), false]);
            const targets = workbook.addWorksheet('Targets');
            targets.addRow(['Region', 'Target']);
            targets.addRow(['EU', { formula: '1+2', result: 3 }]);
            const notes = workbook.addWorksheet('Notes');
            notes.addRow(['Note']);
            notes.addRow([
                { richText: [{ text: 'Hello ' }, { text: 'there' }] },
            ]);
        });

        const read = await XLSX_FORMAT.read(file('plan.xlsx'), bytes);

        expect(
            read.tables.map(({ sheetId, sheetName, columns }) => ({
                sheetId,
                sheetName,
                columns,
            })),
        ).toEqual([
            {
                sheetId: '1',
                sheetName: 'Sales',
                columns: [
                    { name: 'Region', type: DimensionType.STRING },
                    { name: 'Amount', type: DimensionType.NUMBER },
                    { name: 'Day', type: DimensionType.DATE },
                    { name: 'Won', type: DimensionType.BOOLEAN },
                ],
            },
            {
                sheetId: '2',
                sheetName: 'Targets',
                columns: [
                    { name: 'Region', type: DimensionType.STRING },
                    { name: 'Target', type: DimensionType.NUMBER },
                ],
            },
            {
                sheetId: '3',
                sheetName: 'Notes',
                columns: [{ name: 'Note', type: DimensionType.STRING }],
            },
        ]);
        expect(read.tables[1].rows).toEqual([['EU', 3]]);
        expect(read.tables[2].rows).toEqual([['Hello there']]);
    });

    it('keeps the sheet id when a sheet is renamed', async () => {
        const bytes = await workbookBytes((workbook) => {
            workbook.addWorksheet('First').addRow(['A']);
            const second = workbook.addWorksheet('Second');
            second.addRow(['B']);
            second.name = 'Renamed';
        });

        const read = await XLSX_FORMAT.read(file('plan.xlsx'), bytes);

        expect(
            read.tables.map(({ sheetId, sheetName }) => [sheetId, sheetName]),
        ).toEqual([
            ['1', 'First'],
            ['2', 'Renamed'],
        ]);
    });

    it('lists an empty sheet and a hidden sheet as skipped', async () => {
        const bytes = await workbookBytes((workbook) => {
            workbook.addWorksheet('Data').addRow(['A']);
            workbook.addWorksheet('Empty');
            const hidden = workbook.addWorksheet('Helper');
            hidden.addRow(['B']);
            hidden.state = 'hidden';
        });

        const read = await XLSX_FORMAT.read(file('plan.xlsx'), bytes);

        expect(read.tables.map(({ sheetName }) => sheetName)).toEqual(['Data']);
        expect(read.skipped).toEqual([
            { sheetName: 'Empty', reason: 'The sheet is empty' },
            { sheetName: 'Helper', reason: 'The sheet is hidden' },
        ]);
    });

    it('names a column without a header by its position', async () => {
        const bytes = await workbookBytes((workbook) => {
            const sheet = workbook.addWorksheet('Data');
            sheet.addRow(['Region', null, 'Amount']);
            sheet.addRow(['EU', 'x', 1]);
        });

        const read = await XLSX_FORMAT.read(file('plan.xlsx'), bytes);

        expect(read.tables[0].columns.map(({ name }) => name)).toEqual([
            'Region',
            'Column 2',
            'Amount',
        ]);
    });

    it('gives repeated headers a suffix, as DuckDB does for a CSV', async () => {
        const bytes = await workbookBytes((workbook) => {
            const sheet = workbook.addWorksheet('Data');
            sheet.addRow(['Amount', 'Amount', 'Amount_1', null, 'Column 4']);
            sheet.addRow([1, 2, 3, 4, 5]);
        });

        const read = await XLSX_FORMAT.read(file('plan.xlsx'), bytes);

        expect(read.tables[0].columns.map(({ name }) => name)).toEqual([
            'Amount',
            'Amount_2',
            'Amount_1',
            'Column 4',
            'Column 4_1',
        ]);
    });
});
