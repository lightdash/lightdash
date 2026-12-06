import { DimensionType } from '@lightdash/common';
import * as ExcelJS from 'exceljs';
import {
    type StorageColumn,
    type StorageFileTable,
    type StorageFormat,
    type StorageSkippedSheet,
} from './format';

const XLSX_TYPE =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** A cell's value as it reads: a formula's result, a link's text, rich text joined. */
const toValue = (value: ExcelJS.CellValue): unknown => {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value;
    if (typeof value !== 'object') return value;
    if ('result' in value) {
        const { result } = value as { result?: unknown };
        return result instanceof Date ||
            typeof result !== 'object' ||
            result === null
            ? (result ?? null)
            : null;
    }
    if ('richText' in value) {
        return value.richText.map(({ text }) => text).join('');
    }
    if ('text' in value) return String(value.text);
    // An error such as #DIV/0! reads as no value
    if ('error' in value) return null;
    return null;
};

const isMidnight = (date: Date) =>
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0;

/** A column's type from its values: numbers, booleans and dates when every value is one, else text. */
const inferType = (values: unknown[]): DimensionType => {
    const present = values.filter(
        (value) => value !== null && value !== undefined && value !== '',
    );
    if (present.length === 0) return DimensionType.STRING;
    if (present.every((value) => typeof value === 'number')) {
        return DimensionType.NUMBER;
    }
    if (present.every((value) => typeof value === 'boolean')) {
        return DimensionType.BOOLEAN;
    }
    if (present.every((value) => value instanceof Date)) {
        return (present as Date[]).every(isMidnight)
            ? DimensionType.DATE
            : DimensionType.TIMESTAMP;
    }
    return DimensionType.STRING;
};

/** A header cell's text; a column with no header is named by its letter. */
const toHeader = (value: unknown, column: number): string => {
    const text =
        value instanceof Date
            ? value.toISOString()
            : String(value ?? '').trim();
    return text.length > 0 ? text : `Column ${column}`;
};

/** Repeated headers get `_1`, `_2`, …, as DuckDB names repeated CSV headers. */
const toUniqueHeaders = (headers: string[]): string[] => {
    const taken = new Set(headers);
    const seen = new Set<string>();
    return headers.map((header) => {
        if (!seen.has(header)) {
            seen.add(header);
            return header;
        }
        let suffix = 1;
        while (taken.has(`${header}_${suffix}`)) suffix += 1;
        const unique = `${header}_${suffix}`;
        taken.add(unique);
        return unique;
    });
};

const readSheet = (
    sheet: ExcelJS.Worksheet,
): StorageFileTable | StorageSkippedSheet => {
    const rows: unknown[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
        const values: unknown[] = [];
        for (let column = 1; column <= sheet.columnCount; column += 1) {
            values.push(toValue(row.getCell(column).value));
        }
        rows.push(values);
    });
    const [header, ...data] = rows;
    if (!header || header.every((value) => value === null || value === '')) {
        return { sheetName: sheet.name, reason: 'The sheet is empty' };
    }
    // Columns end at the last header cell; data past it has no name
    const width =
        header.length -
        [...header]
            .reverse()
            .findIndex((value) => value !== null && value !== '');
    const names = toUniqueHeaders(
        header
            .slice(0, width)
            .map((value, index) => toHeader(value, index + 1)),
    );
    const columns: StorageColumn[] = names.map((name, index) => ({
        name,
        type: inferType(data.map((row) => row[index])),
    }));
    return {
        sheetId: String(sheet.id),
        sheetName: sheet.name,
        columns,
        rows: data.map((row) => row.slice(0, width)),
    };
};

/**
 * Excel workbooks: one table per sheet, keyed by the sheet's id in the
 * workbook, so renaming a sheet keeps its table. The first row is the
 * header; an empty sheet is skipped.
 */
export const XLSX_FORMAT: StorageFormat = {
    label: 'Excel workbook',
    accepts: ({ name, mimeType }) =>
        /\.xlsx$/i.test(name) || mimeType === XLSX_TYPE,
    read: async (_file, bytes) => {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
        const read = workbook.worksheets.map(
            (sheet): StorageFileTable | StorageSkippedSheet =>
                sheet.state === 'hidden' || sheet.state === 'veryHidden'
                    ? { sheetName: sheet.name, reason: 'The sheet is hidden' }
                    : readSheet(sheet),
        );
        return {
            tables: read.filter(
                (table): table is StorageFileTable => 'sheetId' in table,
            ),
            skipped: read.filter(
                (table): table is StorageSkippedSheet => 'reason' in table,
            ),
        };
    },
};
