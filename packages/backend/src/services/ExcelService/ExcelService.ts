import {
    AnyType,
    ConditionalFormattingColorApplyTo,
    convertFormattedValue,
    createColorFromRange,
    DimensionType,
    DownloadFileType,
    formatItemValue,
    formatRawValue,
    formatRows,
    getCellUrls,
    getConditionalFormattingColor,
    getConditionalFormattingConfig,
    getConditionalFormattingMinMaxMapFromRows,
    getConditionalFormattingTextStyle,
    getErrorMessage,
    getExcelFormatExpression,
    getReadableTextColor,
    getRowConditionalFormattingColor,
    getRowConditionalFormattingConfig,
    getTemplatedUrlRowDependencies,
    isConditionalFormattingConfigWithColorRange,
    isDimension,
    isField,
    isNumber,
    isNumericItem,
    ItemsMap,
    PivotConfig,
    pivotResultsAsData,
    renderTemplatedUrl,
    ResultRow,
    shouldShiftItemTimezone,
    timeIntervalToExcelNumFmt,
    toExcelWallClockDate,
    toHexColor,
    UnexpectedServerError,
    type ConditionalFormattingConfig,
    type ConditionalFormattingMinMaxMap,
    type ConditionalFormattingRowFields,
    type Field,
    type GetColorFromRangeFunction,
    type PivotResultsCellStyle,
    type PivotResultsConditionalFormatting,
    type PivotResultsDataCell,
    type PivotRowTotalsByIndex,
    type PivotValuesColumn,
    type ReadyQueryResultsPage,
    type ResultValue,
} from '@lightdash/common';
import * as Excel from 'exceljs';
import fs from 'fs';
import moment from 'moment';
import os from 'os';
import path from 'path';
import { readableColor } from 'polished';
import { Readable, Writable } from 'stream';
import { transformAndExportResults } from '../../clients/Aws/transformAndExportResults';
import { type FileStorageClient } from '../../clients/FileStorage/FileStorageClient';
import { S3ResultsFileStorageClient } from '../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient';
import { LightdashConfig } from '../../config/parseConfig';
import Logger from '../../logging/logger';
import {
    generateGenericFileId,
    processFieldsForExport,
    streamJsonlData,
} from '../../utils/FileDownloadUtils/FileDownloadUtils';
import {
    prepareFlatPivotExport,
    unpivotResultsStream,
} from '../../utils/flatPivotExport';
import {
    interleaveSubtotalRows,
    type SubtotalExportLevel,
} from '../../utils/subtotalExport';
import { WorkbookExportHelper } from './WorkbookExportHelper';
import { createExcelWriteGuard } from './worksheetBackpressure';

const PNG_SIGNATURE = '89504e470d0a1a0a';

type TemplatedUrlRow = Record<string, Record<string, ResultValue>>;

type HyperlinkSheetState = {
    remaining: number;
    templateDependencies: Map<string, string[] | null>;
};

export class ExcelService {
    private static readonly EXCEL_ROW_LIMIT = 1_000_000;

    private static readonly EXCEL_MAX_OUTLINE_LEVEL = 7;

    // Screenshots come from a 1400px-wide viewport; shrink so the chart fits
    // a spreadsheet window without horizontal scrolling.
    private static readonly CHART_IMAGE_MAX_WIDTH_PX = 1000;

    // Excel rejects sheets with more than 65,530 hyperlinks
    private static readonly EXCEL_MAX_HYPERLINKS_PER_SHEET = 65_530;

    // Excel's per-link limit is 2,079 characters
    private static readonly EXCEL_MAX_HYPERLINK_LENGTH = 2_000;

    private static readonly HYPERLINK_FONT_ARGB = 'FF0563C1';

    private static isTzActive(
        timezone: string | undefined,
    ): timezone is string {
        return !!timezone && timezone !== 'UTC';
    }

    static convertToExcelDate(
        value: unknown,
        timezone?: string,
    ): Date | unknown {
        if (typeof value === 'string') {
            const dateValue = moment(value, moment.ISO_8601, true);
            if (dateValue.isValid()) {
                // Bare date strings (no 'T') skip the shift to keep calendar values.
                if (ExcelService.isTzActive(timezone) && value.includes('T')) {
                    return toExcelWallClockDate(value, timezone);
                }
                return dateValue.toDate();
            }
        }
        return value;
    }

    static generateFileId(
        fileName: string,
        truncated: boolean = false,
        time: moment.Moment = moment(),
    ): string {
        return generateGenericFileId({
            fileName,
            fileExtension: DownloadFileType.XLSX,
            truncated,
            time,
        });
    }

    static convertRowToExcel(
        row: Record<string, AnyType>,
        itemMap: ItemsMap,
        onlyRaw: boolean,
        sortedFieldIds: string[],
        timezone?: string,
    ): (string | number | Date | null)[] {
        return sortedFieldIds.map((fieldId) => {
            const rawValue = row[fieldId];

            if (onlyRaw) {
                const item = itemMap[fieldId];
                // GLITCH-452/503: a day-or-coarser DATE field's raw is a bare
                // YYYY-MM-DD in tz-aware mode (matching the API `raw`). Flag off
                // (no timezone) keeps the passthrough — byte-identical.
                return timezone &&
                    isField(item) &&
                    item.type === DimensionType.DATE
                    ? formatRawValue(item, rawValue, timezone)
                    : rawValue;
            }

            if (rawValue === null || rawValue === undefined) {
                return rawValue;
            }

            const item = itemMap[fieldId];
            const isItemField = isField(item);

            if (
                isItemField &&
                (item.type === DimensionType.DATE ||
                    item.type === DimensionType.TIMESTAMP)
            ) {
                if (
                    ExcelService.isTzActive(timezone) &&
                    shouldShiftItemTimezone(item)
                ) {
                    return toExcelWallClockDate(rawValue, timezone);
                }
                return moment(rawValue).toDate();
            }

            const stringValue = String(rawValue);

            // If the string value is empty, return the raw value
            if (stringValue.trim() === '') {
                return rawValue;
            }

            // Convert string numbers to actual numbers for Excel formatting
            // When there is a formatExpression, the formatting is applied at the column level
            // so we need to convert the raw value to a number
            // Known non-numeric fields keep their text (e.g. zero-padded codes)
            const numericValue = Number(stringValue);
            if (
                (!item || isNumericItem(item)) &&
                isNumber(rawValue) &&
                Number.isFinite(numericValue)
            ) {
                return numericValue;
            }

            // Otherwise, use standard Lightdash formatting as there won't be a format expression
            return formatItemValue(
                item,
                rawValue,
                undefined,
                undefined,
                timezone,
            );
        });
    }

    /** Renders a URL template to an absolute http(s) link Excel can store. */
    private static renderHyperlink(
        template: string,
        value: ResultValue,
        row: TemplatedUrlRow,
    ): string | undefined {
        try {
            const parsed = new URL(renderTemplatedUrl(template, value, row));
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                return undefined;
            }
            return parsed.href.length <= ExcelService.EXCEL_MAX_HYPERLINK_LENGTH
                ? parsed.href
                : undefined;
        } catch {
            return undefined;
        }
    }

    private static createHyperlinkSheetState(): HyperlinkSheetState {
        return {
            remaining: ExcelService.EXCEL_MAX_HYPERLINKS_PER_SHEET,
            templateDependencies: new Map(),
        };
    }

    /** Field ids a template's `row.*` references need, or null if invalid. */
    private static getTemplateDependencies(
        template: string,
        state: HyperlinkSheetState,
    ): string[] | null {
        const cached = state.templateDependencies.get(template);
        if (cached !== undefined) return cached;
        let dependencies: string[] | null;
        try {
            dependencies = getTemplatedUrlRowDependencies(template);
        } catch {
            dependencies = null;
        }
        state.templateDependencies.set(template, dependencies);
        return dependencies;
    }

    /**
     * Links a string cell, keeping its text. Numbers and dates are never
     * linked because exceljs can only store a hyperlink on a string cell.
     */
    private static setCellHyperlink(
        excelCell: Excel.Cell,
        hyperlink: string,
        state: HyperlinkSheetState,
    ): void {
        if (typeof excelCell.value !== 'string') return;
        // eslint-disable-next-line no-param-reassign
        excelCell.value = { text: excelCell.value, hyperlink };
        // eslint-disable-next-line no-param-reassign
        excelCell.font = {
            ...excelCell.font,
            color: { argb: ExcelService.HYPERLINK_FONT_ARGB },
            underline: true,
        };
        // eslint-disable-next-line no-param-reassign
        state.remaining -= 1;
    }

    /**
     * Turns string cells of fields with `urls` into Excel hyperlinks using
     * the first configured url, until the sheet's hyperlink cap is reached.
     */
    private static applyHyperlinksToRow({
        excelRow,
        parsedRow,
        fields,
        sortedFieldIds,
        onlyRaw,
        timezone,
        state,
    }: {
        excelRow: Excel.Row;
        parsedRow: Record<string, unknown>;
        fields: ItemsMap;
        sortedFieldIds: string[];
        onlyRaw: boolean;
        timezone?: string;
        state: HyperlinkSheetState;
    }): void {
        const formatValue = (item: Field, raw: unknown): ResultValue => ({
            raw,
            formatted: formatItemValue(
                item,
                raw,
                undefined,
                undefined,
                timezone,
            ),
        });
        sortedFieldIds.forEach((fieldId, colIndex) => {
            if (state.remaining <= 0) return;
            const item = fields[fieldId];
            const raw = parsedRow[fieldId];
            if (raw === null || raw === undefined || !isField(item)) return;
            const excelCell = excelRow.getCell(colIndex + 1);
            if (typeof excelCell.value !== 'string') return;
            const urls = getCellUrls(item.urls, raw);
            if (urls.length === 0) return;
            const template = urls[0].url;
            const dependencies = ExcelService.getTemplateDependencies(
                template,
                state,
            );
            if (dependencies === null) return;
            const row = dependencies.reduce<TemplatedUrlRow>(
                (acc, dependencyId) => {
                    const dependency = fields[dependencyId];
                    if (!isField(dependency) || !(dependencyId in parsedRow)) {
                        return acc;
                    }
                    acc[dependency.table] = acc[dependency.table] ?? {};
                    acc[dependency.table][dependency.name] = formatValue(
                        dependency,
                        parsedRow[dependencyId],
                    );
                    return acc;
                },
                {},
            );
            // Non-raw string cells already hold the formatted value
            const value = onlyRaw
                ? formatValue(item, raw)
                : { raw, formatted: excelCell.value };
            const hyperlink = ExcelService.renderHyperlink(
                template,
                value,
                row,
            );
            if (hyperlink) {
                ExcelService.setCellHyperlink(excelCell, hyperlink, state);
            }
        });
    }

    private static applyPivotHyperlinks(
        excelRow: Excel.Row,
        pivotRow: PivotResultsDataCell[],
        itemMap: ItemsMap,
        state: HyperlinkSheetState,
    ): void {
        let row: TemplatedUrlRow | undefined;
        pivotRow.forEach((cell, colIndex) => {
            if (state.remaining <= 0) return;
            if (cell.raw === null || cell.raw === undefined) return;
            const item = itemMap[cell.itemId ?? cell.fieldId];
            if (!isField(item)) return;
            const excelCell = excelRow.getCell(colIndex + 1);
            if (typeof excelCell.value !== 'string') return;
            const urls = getCellUrls(item.urls, cell.raw);
            if (urls.length === 0) return;
            row =
                row ??
                pivotRow.reduce<TemplatedUrlRow>((acc, rowCell) => {
                    const rowItem = itemMap[rowCell.itemId ?? rowCell.fieldId];
                    if (
                        !isField(rowItem) ||
                        rowCell.raw === null ||
                        rowCell.raw === undefined
                    ) {
                        return acc;
                    }
                    acc[rowItem.table] = acc[rowItem.table] ?? {};
                    acc[rowItem.table][rowItem.name] = {
                        raw: rowCell.raw,
                        formatted: rowCell.formatted,
                    };
                    return acc;
                }, {});
            const hyperlink = ExcelService.renderHyperlink(
                urls[0].url,
                { raw: cell.raw, formatted: cell.formatted },
                row,
            );
            if (hyperlink) {
                ExcelService.setCellHyperlink(excelCell, hyperlink, state);
            }
        });
    }

    private static convertPivotCellToExcel(
        cell: PivotResultsDataCell,
        itemMap: ItemsMap,
        onlyRaw: boolean,
    ): string | number {
        const item = itemMap[cell.itemId ?? cell.fieldId];
        if (
            !onlyRaw &&
            isNumericItem(item) &&
            cell.raw !== null &&
            cell.raw !== undefined &&
            String(cell.raw).trim() !== '' &&
            isNumber(cell.raw)
        ) {
            return Number(cell.raw);
        }

        return cell.formatted;
    }

    private static applyPivotNumberFormats(
        excelRow: Excel.Row,
        pivotRow: PivotResultsDataCell[],
        itemMap: ItemsMap,
        onlyRaw: boolean,
    ) {
        if (onlyRaw) return;

        pivotRow.forEach((cell, colIndex) => {
            const excelCell = excelRow.getCell(colIndex + 1);
            if (typeof excelCell.value !== 'number') return;

            const formatExpression = getExcelFormatExpression(
                itemMap[cell.itemId ?? cell.fieldId],
            );

            if (formatExpression) {
                excelCell.numFmt = formatExpression;
            }
        });
    }

    /**
     * Converts a CSS colour into the 'AARRGGBB' ARGB string exceljs expects.
     * Returns undefined when the string is not a colour, e.g. `var(--x)`.
     */
    private static colorToArgb(color: string | undefined): string | undefined {
        const hexColor = color ? toHexColor(color) : undefined;
        if (!hexColor) return undefined;

        let hex = hexColor.slice(1);
        if (hex.length === 3) {
            hex = hex
                .split('')
                .map((c) => c + c)
                .join('');
        }
        if (hex.length === 6) {
            return `FF${hex.toUpperCase()}`;
        }
        if (hex.length === 8) {
            // colorjs.io emits #RRGGBBAA; Excel ARGB wants the alpha first
            return `${hex.slice(6, 8)}${hex.slice(0, 6)}`.toUpperCase();
        }
        return undefined;
    }

    /**
     * Streams the results file once to compute the min/max of every field
     * targeted by a color-range conditional formatting rule that uses 'auto'
     * bounds. Mirrors the table renderer's minMaxMap so exported color-scale
     * fills match the UI. Returns an empty map when no scan is needed.
     */
    private static async buildConditionalFormattingMinMaxMap({
        resultsStream,
        fields,
        conditionalFormattings,
    }: {
        resultsStream: Readable;
        fields: ItemsMap;
        conditionalFormattings: ConditionalFormattingConfig[];
    }): Promise<ConditionalFormattingMinMaxMap> {
        const needsScan = conditionalFormattings.some(
            (config) =>
                isConditionalFormattingConfigWithColorRange(config) &&
                (config.rule.min === 'auto' || config.rule.max === 'auto'),
        );

        if (!needsScan) {
            resultsStream.destroy();
            return {};
        }

        const numericTargets = [
            ...new Set(
                conditionalFormattings
                    .map((config) => config.target?.fieldId)
                    .filter((fieldId): fieldId is string => !!fieldId),
            ),
        ].filter((fieldId) => isNumericItem(fields[fieldId]));

        if (numericTargets.length === 0) {
            resultsStream.destroy();
            return {};
        }

        const accumulators = new Map<
            string,
            { min: number; max: number; hasValue: boolean }
        >();
        numericTargets.forEach((fieldId) =>
            accumulators.set(fieldId, {
                min: Infinity,
                max: -Infinity,
                hasValue: false,
            }),
        );

        await streamJsonlData<void>({
            readStream: resultsStream,
            onRow: (parsedRow: Record<string, unknown>) => {
                numericTargets.forEach((fieldId) => {
                    const rawValue = parsedRow[fieldId];
                    if (
                        rawValue === undefined ||
                        rawValue === null ||
                        rawValue === ''
                    ) {
                        return;
                    }

                    const numValue = Number(rawValue);
                    if (Number.isNaN(numValue)) return;

                    const converted = convertFormattedValue(
                        numValue,
                        fields[fieldId],
                    );
                    if (typeof converted !== 'number') return;

                    const acc = accumulators.get(fieldId)!;
                    acc.hasValue = true;
                    if (converted < acc.min) acc.min = converted;
                    if (converted > acc.max) acc.max = converted;
                });
            },
            maxLines: ExcelService.EXCEL_ROW_LIMIT,
        });

        const minMaxMap: ConditionalFormattingMinMaxMap = {};
        accumulators.forEach((acc, fieldId) => {
            if (acc.hasValue) {
                minMaxMap[fieldId] = { min: acc.min, max: acc.max };
            }
        });
        return minMaxMap;
    }

    /**
     * Applies the chart's conditional formatting (background fills, text colour
     * and text styling) to a single worksheet row, mirroring the results table.
     * Handles single-color and color-range rules across cell/text/row scopes.
     */
    private static applyConditionalFormattingToRow({
        excelRow,
        parsedRow,
        fields,
        sortedFieldIds,
        conditionalFormattings,
        minMaxMap,
        colorFromRange,
    }: {
        excelRow: Excel.Row;
        parsedRow: Record<string, unknown>;
        fields: ItemsMap;
        sortedFieldIds: string[];
        conditionalFormattings: ConditionalFormattingConfig[];
        minMaxMap: ConditionalFormattingMinMaxMap;
        colorFromRange: GetColorFromRangeFunction;
    }): void {
        const rowFields: ConditionalFormattingRowFields = {};
        Object.keys(fields).forEach((fieldId) => {
            if (fieldId in parsedRow) {
                rowFields[fieldId] = {
                    field: fields[fieldId],
                    value: parsedRow[fieldId],
                };
            }
        });

        const rowColor = getRowConditionalFormattingColor({
            conditionalFormattings,
            rowFields,
            minMaxMap,
        });
        const rowConfig = getRowConditionalFormattingConfig({
            conditionalFormattings,
            rowFields,
            minMaxMap,
        });

        sortedFieldIds.forEach((fieldId, colIndex) => {
            const field = fields[fieldId];
            const value = parsedRow[fieldId];

            const cellConfig = getConditionalFormattingConfig({
                field,
                value,
                minMaxMap,
                conditionalFormattings,
                rowFields,
                applyTo: ConditionalFormattingColorApplyTo.CELL,
            });
            const textConfig = getConditionalFormattingConfig({
                field,
                value,
                minMaxMap,
                conditionalFormattings,
                rowFields,
                applyTo: ConditionalFormattingColorApplyTo.TEXT,
            });

            const cellResult = getConditionalFormattingColor({
                field,
                value,
                minMaxMap,
                config: cellConfig,
                getColorFromRange: colorFromRange,
            });
            const textResult = getConditionalFormattingColor({
                field,
                value,
                minMaxMap,
                config: textConfig,
                getColorFromRange: colorFromRange,
            });

            const backgroundColor = cellResult?.color ?? rowColor ?? undefined;

            let fontColor: string | undefined;
            if (textResult) {
                fontColor = textResult.color;
            } else if (cellResult) {
                fontColor = getReadableTextColor(cellResult.color);
            } else if (rowColor) {
                fontColor = getReadableTextColor(rowColor);
            }

            const textStyle = getConditionalFormattingTextStyle([
                cellConfig,
                textConfig,
                rowConfig,
            ]);

            ExcelService.applyConditionalStyleToCell(
                excelRow.getCell(colIndex + 1),
                { backgroundColor, color: fontColor, textStyle },
            );
        });
    }

    private static applyConditionalStyleToCell(
        cell: Excel.Cell,
        { backgroundColor, color, textStyle }: PivotResultsCellStyle,
    ): void {
        const bgArgb = ExcelService.colorToArgb(backgroundColor);
        if (bgArgb) {
            // eslint-disable-next-line no-param-reassign
            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: bgArgb },
            };
        }

        const fontArgb = ExcelService.colorToArgb(color);
        if (fontArgb || textStyle) {
            // eslint-disable-next-line no-param-reassign
            cell.font = {
                ...cell.font,
                ...(fontArgb ? { color: { argb: fontArgb } } : {}),
                ...(textStyle?.bold ? { bold: true } : {}),
                ...(textStyle?.italic ? { italic: true } : {}),
                ...(textStyle?.underline ? { underline: true } : {}),
            };
        }
    }

    /**
     * Writes pivot cell styles. Cells with the same style and number format
     * share one exceljs style object, which exceljs registers once.
     */
    private static createPivotConditionalStyleWriter() {
        const sharedStyles = new Map<
            PivotResultsCellStyle,
            Map<string, Partial<Excel.Style>>
        >();
        return (excelRow: Excel.Row, pivotRow: PivotResultsDataCell[]) => {
            pivotRow.forEach((pivotCell, colIndex) => {
                const { style } = pivotCell;
                if (!style) return;
                const cell = excelRow.getCell(colIndex + 1);
                // A hyperlink's font is merged per cell
                if (cell.font || cell.fill) {
                    ExcelService.applyConditionalStyleToCell(cell, style);
                    return;
                }
                let byFormat = sharedStyles.get(style);
                if (!byFormat) {
                    byFormat = new Map();
                    sharedStyles.set(style, byFormat);
                }
                const key = `${cell.numFmt ?? ''}\u0000${cell.type}`;
                const shared = byFormat.get(key);
                if (shared) {
                    // eslint-disable-next-line no-param-reassign
                    cell.style = shared;
                } else {
                    ExcelService.applyConditionalStyleToCell(cell, style);
                    byFormat.set(key, cell.style);
                }
            });
        };
    }

    /** What `pivotResultsAsData` needs to colour cells as the pivot table does. */
    private static getPivotConditionalFormatting({
        conditionalFormattings,
        rows,
        itemMap,
        pivotDetails,
        hiddenFields,
    }: {
        conditionalFormattings: ConditionalFormattingConfig[];
        rows: ResultRow[];
        itemMap: ItemsMap;
        pivotDetails: NonNullable<ReadyQueryResultsPage['pivotDetails']>;
        hiddenFields: string[];
    }): PivotResultsConditionalFormatting | undefined {
        if (conditionalFormattings.length === 0) return undefined;
        return {
            conditionalFormattings,
            minMaxMap: getConditionalFormattingMinMaxMapFromRows({
                fieldIds: new Set(
                    conditionalFormattings.flatMap((config) =>
                        config.target ? [config.target.fieldId] : [],
                    ),
                ),
                itemsMap: itemMap,
                rows,
                pivotValuesColumns: pivotDetails.valuesColumns,
                isColumnVisible: (fieldId) => !hiddenFields.includes(fieldId),
            }),
            getColorFromRange: createColorFromRange(),
            // The pivot table picks its text colour with polished
            getReadableColor: readableColor,
        };
    }

    static async downloadPivotTableXlsx({
        rows,
        itemMap,
        pivotConfig,
        onlyRaw,
        customLabels,
        pivotDetails,
        warehouseRowTotals,
        warehouseColumnTotals,
        warehouseGrandTotals,
        enableImprovedExcelDates = false,
        timezone,
        conditionalFormattings = [],
        hiddenFields = [],
    }: {
        rows: Record<string, AnyType>[];
        itemMap: ItemsMap;
        pivotConfig: PivotConfig;
        onlyRaw: boolean;
        customLabels: Record<string, string> | undefined;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        warehouseRowTotals?: PivotRowTotalsByIndex;
        warehouseColumnTotals?: Record<string, number>;
        warehouseGrandTotals?: Record<string, number>;
        enableImprovedExcelDates?: boolean;
        timezone?: string;
        conditionalFormattings?: ConditionalFormattingConfig[];
        // Hidden fields are left out of colour-range min/max, as on screen
        hiddenFields?: string[];
    }): Promise<Excel.Buffer> {
        if (!pivotDetails) {
            throw new UnexpectedServerError(
                'Cannot export pivot table XLSX without SQL pivot details',
            );
        }

        const pivotValuesColumnsMap = Object.fromEntries(
            pivotDetails.valuesColumns?.map((column) => [
                column.pivotColumnName,
                column,
            ]) ?? [],
        );
        const formattedRows = formatRows(
            rows,
            itemMap,
            pivotValuesColumnsMap,
            undefined,
            timezone,
        );
        const conditionalFormatting =
            ExcelService.getPivotConditionalFormatting({
                conditionalFormattings,
                rows: formattedRows,
                itemMap,
                pivotDetails,
                hiddenFields,
            });

        if (!enableImprovedExcelDates) {
            return ExcelService.downloadPivotTableXlsxLegacy({
                formattedRows,
                itemMap,
                pivotConfig,
                onlyRaw,
                customLabels,
                pivotDetails,
                warehouseRowTotals,
                warehouseColumnTotals,
                warehouseGrandTotals,
                timezone,
                conditionalFormatting,
            });
        }

        const pivotData = pivotResultsAsData({
            pivotConfig,
            rows: formattedRows,
            itemMap,
            customLabels,
            onlyRaw,
            pivotDetails,
            warehouseRowTotals,
            warehouseColumnTotals,
            warehouseGrandTotals,
            conditionalFormatting,
        });

        // Build date column metadata: for each data column, determine if
        // it's a date/timestamp dimension and what Excel numFmt to apply.
        const dateColumnFormats = new Map<
            number,
            {
                numFmt: string;
                shouldShift: boolean;
            }
        >();
        if (!onlyRaw) {
            const tzActive = ExcelService.isTzActive(timezone);
            pivotData.fieldIds.forEach((fieldId, colIndex) => {
                const field = itemMap[fieldId];
                if (
                    field &&
                    isField(field) &&
                    isDimension(field) &&
                    (field.type === DimensionType.DATE ||
                        field.type === DimensionType.TIMESTAMP)
                ) {
                    const numFmt = timeIntervalToExcelNumFmt(
                        field.timeInterval,
                        field.type,
                    );
                    if (numFmt) {
                        const offset = pivotData.hasIndex ? 0 : 1;
                        dateColumnFormats.set(colIndex + offset, {
                            numFmt,
                            shouldShift:
                                tzActive && shouldShiftItemTimezone(field),
                        });
                    }
                }
            });
        }

        const workbook = new Excel.Workbook();
        const worksheet = workbook.addWorksheet('Pivot Table');
        const hyperlinkState = ExcelService.createHyperlinkSheetState();
        const applyConditionalStyles =
            ExcelService.createPivotConditionalStyleWriter();

        // Add header rows
        pivotData.headers.forEach((row, rowIndex) => {
            worksheet.addRow(row);

            if (rowIndex === 0) {
                const headerRow = worksheet.getRow(1);
                headerRow.font = { bold: true };
                headerRow.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FFE0E0E0' },
                };
            }
        });

        // Add data rows with native date/number values and Excel formats.
        pivotData.dataRows.forEach((row) => {
            const excelRow = row.map((cell, colIndex) => {
                const dateFmt = dateColumnFormats.get(colIndex);
                if (
                    dateFmt &&
                    cell.raw != null &&
                    cell.raw !== '' &&
                    typeof cell.raw === 'string'
                ) {
                    const m = moment.utc(cell.raw);
                    if (m.isValid()) {
                        return dateFmt.shouldShift && timezone
                            ? toExcelWallClockDate(cell.raw, timezone)
                            : m.toDate();
                    }
                }
                return ExcelService.convertPivotCellToExcel(
                    cell,
                    itemMap,
                    onlyRaw,
                );
            });
            const wsRow = worksheet.addRow(excelRow);

            ExcelService.applyPivotNumberFormats(wsRow, row, itemMap, onlyRaw);

            // Apply numFmt to date cells in this row
            dateColumnFormats.forEach(({ numFmt }, colIndex) => {
                const cell = wsRow.getCell(colIndex + 1); // 1-indexed
                if (cell.value instanceof Date) {
                    cell.numFmt = numFmt;
                }
            });

            ExcelService.applyPivotHyperlinks(
                wsRow,
                row,
                itemMap,
                hyperlinkState,
            );
            applyConditionalStyles(wsRow, row);
        });

        // Auto-adjust column widths
        const allRows = [
            ...pivotData.headers,
            ...pivotData.dataRows.map((row) => row.map((c) => c.formatted)),
        ];
        worksheet.columns.forEach((column, index) => {
            if (column) {
                let maxLength = 0;
                allRows.forEach((row) => {
                    if (
                        row[index] &&
                        row[index].toString().length > maxLength
                    ) {
                        maxLength = row[index].toString().length;
                    }
                });
                // eslint-disable-next-line no-param-reassign
                column.width = Math.min(Math.max(maxLength + 2, 10), 50);
            }
        });

        // Write to buffer
        return workbook.xlsx.writeBuffer();
    }

    private static async downloadPivotTableXlsxLegacy({
        formattedRows,
        itemMap,
        pivotConfig,
        onlyRaw,
        customLabels,
        pivotDetails,
        warehouseRowTotals,
        warehouseColumnTotals,
        warehouseGrandTotals,
        timezone,
        conditionalFormatting,
    }: {
        formattedRows: ResultRow[];
        itemMap: ItemsMap;
        pivotConfig: PivotConfig;
        onlyRaw: boolean;
        customLabels: Record<string, string> | undefined;
        pivotDetails: NonNullable<ReadyQueryResultsPage['pivotDetails']>;
        warehouseRowTotals?: PivotRowTotalsByIndex;
        warehouseColumnTotals?: Record<string, number>;
        warehouseGrandTotals?: Record<string, number>;
        timezone?: string;
        conditionalFormatting: PivotResultsConditionalFormatting | undefined;
    }): Promise<Excel.Buffer> {
        const pivotData = pivotResultsAsData({
            pivotConfig,
            rows: formattedRows,
            itemMap,
            customLabels,
            onlyRaw,
            pivotDetails,
            warehouseRowTotals,
            warehouseColumnTotals,
            warehouseGrandTotals,
            conditionalFormatting,
        });
        const csvResults = [
            ...pivotData.headers,
            ...pivotData.dataRows.map((row) =>
                row.map((cell) => cell.formatted),
            ),
        ];

        const workbook = new Excel.Workbook();
        const worksheet = workbook.addWorksheet('Pivot Table');
        const hyperlinkState = ExcelService.createHyperlinkSheetState();
        const applyConditionalStyles =
            ExcelService.createPivotConditionalStyleWriter();

        csvResults.forEach((row, index) => {
            const pivotRow =
                pivotData.dataRows[index - pivotData.headers.length];
            const rowValues = pivotRow
                ? pivotRow.map((cell) =>
                      ExcelService.convertPivotCellToExcel(
                          cell,
                          itemMap,
                          onlyRaw,
                      ),
                  )
                : row;
            const excelRow = rowValues.map((value) =>
                ExcelService.convertToExcelDate(value, timezone),
            );
            const wsRow = worksheet.addRow(excelRow);

            if (pivotRow) {
                ExcelService.applyPivotNumberFormats(
                    wsRow,
                    pivotRow,
                    itemMap,
                    onlyRaw,
                );
                ExcelService.applyPivotHyperlinks(
                    wsRow,
                    pivotRow,
                    itemMap,
                    hyperlinkState,
                );
                applyConditionalStyles(wsRow, pivotRow);
            }

            if (index === 0) {
                const headerRow = worksheet.getRow(1);
                headerRow.font = { bold: true };
                headerRow.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FFE0E0E0' },
                };
            }
        });

        worksheet.columns.forEach((column, index) => {
            if (column) {
                let maxLength = 0;
                csvResults.forEach((row) => {
                    if (
                        row[index] &&
                        row[index].toString().length > maxLength
                    ) {
                        maxLength = row[index].toString().length;
                    }
                });
                // eslint-disable-next-line no-param-reassign
                column.width = Math.min(Math.max(maxLength + 2, 10), 50);
            }
        });

        return workbook.xlsx.writeBuffer();
    }

    /**
     * Downloads pivot table XLSX from async query results file
     * Handles loading data from JSONL storage file and generating pivot Excel file
     */
    static async downloadAsyncPivotTableXlsx({
        resultsFileName,
        fields,
        resultsStorageClient,
        exportsStorageClient,
        lightdashConfig,
        options,
        pivotDetails,
        warehouseRowTotals,
        warehouseColumnTotals,
        warehouseGrandTotals,
        timezone,
        csvCellsLimit,
    }: {
        resultsFileName: string;
        fields: ItemsMap;
        resultsStorageClient: S3ResultsFileStorageClient;
        exportsStorageClient: FileStorageClient;
        lightdashConfig: LightdashConfig;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        warehouseRowTotals?: PivotRowTotalsByIndex;
        warehouseColumnTotals?: Record<string, number>;
        warehouseGrandTotals?: Record<string, number>;
        options: {
            onlyRaw: boolean;
            showTableNames: boolean;
            customLabels: Record<string, string>;
            columnOrder: string[];
            hiddenFields: string[];
            pivotConfig: PivotConfig;
            attachmentDownloadName?: string;
            conditionalFormattings: ConditionalFormattingConfig[];
        };
        timezone?: string;
        // Per-org export limit resolved by the caller; falls back to the
        // instance default when not provided.
        csvCellsLimit?: number;
    }): Promise<{ fileUrl: string; truncated: boolean; s3Key: string }> {
        const { onlyRaw, customLabels, pivotConfig, attachmentDownloadName } =
            options;

        // Load rows from the results file using shared streaming utility
        // For pivot tables, we need to use csvCellsLimit to prevent memory issues
        const readStream =
            await resultsStorageClient.getDownloadStream(resultsFileName);

        const fieldCount = Object.keys(fields).length;
        const cellsLimit =
            csvCellsLimit ?? lightdashConfig.query?.csvCellsLimit ?? 100000;

        // Use standard csvCellsLimit calculation - same as original downloadPivotTableCsv
        const maxRows = Math.floor(cellsLimit / fieldCount);

        const { results: rows, truncated } = await streamJsonlData<
            Record<string, unknown>
        >({
            readStream,
            onRow: (parsedRow: Record<string, unknown>) => parsedRow, // Just collect all rows
            maxLines: maxRows, // Use standard csvCellsLimit logic
        });

        if (rows.length === 0) {
            throw new Error('No data found in results file');
        }

        if (truncated) {
            Logger.warn(
                `Pivot Excel export truncated: loaded ${rows.length} rows (csvCellsLimit: ${cellsLimit}, fieldCount: ${fieldCount})`,
            );
        }

        const fileName = attachmentDownloadName || `pivot-${resultsFileName}`;
        const formattedFileName = ExcelService.generateFileId(
            fileName,
            truncated,
        );

        const excelBuffer = await ExcelService.downloadPivotTableXlsx({
            rows,
            itemMap: fields,
            pivotConfig,
            onlyRaw,
            customLabels,
            pivotDetails,
            warehouseRowTotals,
            warehouseColumnTotals,
            warehouseGrandTotals,
            enableImprovedExcelDates: lightdashConfig.enableImprovedExcelDates,
            timezone,
            conditionalFormattings: options.conditionalFormattings,
            hiddenFields: options.hiddenFields,
        });

        // Upload the Excel buffer to exports bucket using cross-bucket transform
        return transformAndExportResults(
            resultsFileName,
            formattedFileName,
            async (_, writeStream: Writable) => {
                // We already have the buffer, so just write it directly
                writeStream.write(Buffer.from(excelBuffer));
                writeStream.end();
                return { truncated };
            },
            {
                resultsStorageClient,
                exportsStorageClient,
            },
            {
                fileType: DownloadFileType.XLSX,
                attachmentDownloadName: attachmentDownloadName
                    ? `${attachmentDownloadName}.xlsx`
                    : undefined,
            },
        );
    }

    /** Pixel size from a PNG header; null when the buffer is not a PNG. */
    static getPngDimensions(
        buffer: Buffer,
    ): { width: number; height: number } | null {
        if (
            buffer.length < 24 ||
            buffer.subarray(0, 8).toString('hex') !== PNG_SIGNATURE
        ) {
            return null;
        }
        return {
            width: buffer.readUInt32BE(16),
            height: buffer.readUInt32BE(20),
        };
    }

    /**
     * Single-sheet workbook whose only content is the rendered chart image,
     * anchored at A1 and scaled down to CHART_IMAGE_MAX_WIDTH_PX.
     */
    static async buildChartImageWorkbook({
        imageBuffer,
        sheetName,
    }: {
        imageBuffer: Buffer;
        sheetName: string;
    }): Promise<Excel.Buffer> {
        const dimensions = ExcelService.getPngDimensions(imageBuffer);
        if (!dimensions) {
            throw new UnexpectedServerError(
                'Chart image is not a PNG and cannot be embedded in XLSX',
            );
        }
        const scale = Math.min(
            1,
            ExcelService.CHART_IMAGE_MAX_WIDTH_PX / dimensions.width,
        );

        const workbook = new Excel.Workbook();
        const worksheet = workbook.addWorksheet(
            WorkbookExportHelper.getWorksheetName(sheetName, new Set()),
        );
        const imageId = workbook.addImage({
            base64: imageBuffer.toString('base64'),
            extension: 'png',
        });
        worksheet.addImage(imageId, {
            tl: { col: 0, row: 0 },
            ext: {
                width: Math.round(dimensions.width * scale),
                height: Math.round(dimensions.height * scale),
            },
        });
        return workbook.xlsx.writeBuffer();
    }

    /**
     * Uploads a chart-image workbook to the exports bucket. Mirrors the
     * return shape of the data exports so callers treat both the same way.
     */
    static async downloadChartImageXlsx({
        imageBuffer,
        chartName,
        exportsStorageClient,
        attachmentDownloadName,
    }: {
        imageBuffer: Buffer;
        chartName: string;
        exportsStorageClient: FileStorageClient;
        attachmentDownloadName?: string;
    }): Promise<{ fileUrl: string; truncated: boolean; s3Key: string }> {
        const excelBuffer = await ExcelService.buildChartImageWorkbook({
            imageBuffer,
            sheetName: chartName,
        });
        const s3Key = ExcelService.generateFileId(
            attachmentDownloadName || chartName,
        );
        const tempFilePath = ExcelService.createTempFilePath('chart-image');
        try {
            await fs.promises.writeFile(tempFilePath, Buffer.from(excelBuffer));
            const fileUrl = await exportsStorageClient.uploadExcel(
                fs.createReadStream(tempFilePath),
                s3Key,
                attachmentDownloadName
                    ? `${attachmentDownloadName}.xlsx`
                    : undefined,
            );
            return { fileUrl, truncated: false, s3Key };
        } finally {
            ExcelService.cleanupTempFile(tempFilePath);
        }
    }

    // Helper method to create temporary file path
    private static createTempFilePath(prefix: string): string {
        return path.join(
            os.tmpdir(),
            `lightdash-excel-${prefix}-${Date.now()}-${Math.random()
                .toString(36)
                .substring(2, 11)}.xlsx`,
        );
    }

    // Helper method to clean up temporary files
    private static cleanupTempFile(tempFilePath: string): void {
        fs.unlink(tempFilePath, (err: NodeJS.ErrnoException | null) => {
            if (err) {
                Logger.warn(`Could not delete temp file: ${err.message}`);
            }
        });
    }

    // Helper method to stream JSONL data to Excel temp file
    private static async streamJsonlToExcelFile(
        resultsStream: Readable,
        tempFilePath: string,
        headers: string[],
        fields: ItemsMap,
        onlyRaw: boolean,
        sortedFieldIds: string[],
        timezone?: string,
        conditionalFormattings?: ConditionalFormattingConfig[],
        minMaxMap?: ConditionalFormattingMinMaxMap,
        columnTotals?: Record<string, number>,
        subtotalLevels?: SubtotalExportLevel[],
    ): Promise<{ truncated: boolean }> {
        // Use the same approach as our working tests - direct filename instead of stream
        const workbook = new Excel.stream.xlsx.WorkbookWriter({
            filename: tempFilePath,
            useStyles: true,
            // Inline strings avoid buffering a shared-strings table that
            // exceeds V8's max string length (~512MB) on large exports.
            useSharedStrings: false,
        });
        // Subtotal rows are outline summaries, so each group expands in Excel
        const worksheet = workbook.addWorksheet(
            'Sheet1',
            subtotalLevels?.length
                ? {
                      properties: {
                          outlineLevelRow: Math.min(
                              subtotalLevels.length,
                              ExcelService.EXCEL_MAX_OUTLINE_LEVEL,
                          ),
                          outlineProperties: {
                              summaryBelow: false,
                              summaryRight: false,
                          },
                      },
                  }
                : undefined,
        );

        // Set up columns with formatting
        worksheet.columns = headers.map((header, index) => {
            const fieldId = sortedFieldIds[index];
            const item = fields[fieldId];
            const formatExpression = getExcelFormatExpression(item);

            const column: Partial<Excel.Column> = {
                header,
                key: `col_${index}`,
                width: 15,
            };

            // Apply number formatting at column level if available
            if (formatExpression && !onlyRaw) {
                column.style = { numFmt: formatExpression };
            }

            return column;
        });

        const writeGuard = createExcelWriteGuard(workbook, worksheet);
        const hyperlinkState = ExcelService.createHyperlinkSheetState();
        const colorFromRange = createColorFromRange();
        const writeRow = (
            parsedRow: Record<string, unknown>,
            lineCount: number,
            isSubtotal: boolean,
            outlineLevel: number,
        ) => {
            const rowData = ExcelService.convertRowToExcel(
                parsedRow,
                fields,
                onlyRaw,
                sortedFieldIds,
                timezone,
            );

            if (!Array.isArray(rowData) || rowData.length === 0) {
                Logger.warn(`Invalid row data on row ${lineCount}, skipping`);
                return;
            }

            const rowObject: Record<string, string | number | Date | null> = {};
            rowData.forEach((value, colIndex) => {
                rowObject[`col_${colIndex}`] = value;
            });

            const row = worksheet.addRow(rowObject);

            if (subtotalLevels?.length) {
                // Groups start collapsed, and stay so when a parent is expanded
                row.outlineLevel = Math.min(
                    outlineLevel,
                    ExcelService.EXCEL_MAX_OUTLINE_LEVEL,
                );
                row.hidden = outlineLevel > 0;
                // exceljs derives `collapsed` from the sheet outline level instead
                Object.defineProperty(row, 'collapsed', { value: isSubtotal });
            }

            if (isSubtotal) {
                row.font = { bold: true };
            } else {
                ExcelService.applyHyperlinksToRow({
                    excelRow: row,
                    parsedRow,
                    fields,
                    sortedFieldIds,
                    onlyRaw,
                    timezone,
                    state: hyperlinkState,
                });
                if (conditionalFormattings?.length) {
                    ExcelService.applyConditionalFormattingToRow({
                        excelRow: row,
                        parsedRow,
                        fields,
                        sortedFieldIds,
                        conditionalFormattings,
                        minMaxMap: minMaxMap ?? {},
                        colorFromRange,
                    });
                }
            }

            row.commit();
        };

        // Subtotal rows sit above their group, so rows are held back and regrouped
        const bufferedRows: Record<string, unknown>[] = [];
        const { truncated } = await streamJsonlData<void>({
            readStream: resultsStream,
            onRow: (parsedRow: Record<string, unknown>, lineCount: number) => {
                if (subtotalLevels?.length) {
                    bufferedRows.push(parsedRow);
                    return undefined;
                }
                writeRow(parsedRow, lineCount, false, 0);
                return writeGuard.waitForDrain();
            },
            maxLines: ExcelService.EXCEL_ROW_LIMIT,
        });

        if (subtotalLevels?.length) {
            interleaveSubtotalRows(bufferedRows, subtotalLevels).forEach(
                ({ kind, depth, row }, index) =>
                    writeRow(row, index + 1, kind === 'subtotal', depth),
            );
        }

        if (columnTotals && Object.keys(columnTotals).length > 0) {
            const totalsRow: Record<string, string | number> = {};
            sortedFieldIds.forEach((fieldId, colIndex) => {
                const total = columnTotals[fieldId];
                if (total !== undefined) {
                    totalsRow[`col_${colIndex}`] = total;
                }
            });
            // Label the row like the table footer does, as long as the first
            // column has no total of its own to show.
            if (totalsRow.col_0 === undefined) {
                totalsRow.col_0 = 'Total';
            }
            worksheet.addRow(totalsRow).commit();
        }

        // Commit Excel to temp file; a failed output would never finish it
        worksheet.commit();
        await Promise.race([workbook.commit(), writeGuard.failed]);

        return { truncated };
    }

    /**
     * Direct Excel export using streaming to minimize memory usage
     * Processes JSONL data row-by-row and streams directly to S3
     */
    static async downloadAsyncExcelDirectly(
        resultsFileName: string,
        fields: ItemsMap,
        clients: {
            resultsStorageClient: S3ResultsFileStorageClient;
            exportsStorageClient: FileStorageClient;
        },
        options: {
            onlyRaw?: boolean;
            showTableNames?: boolean;
            customLabels?: Record<string, string>;
            columnOrder?: string[];
            hiddenFields?: string[];
            attachmentDownloadName?: string;
            conditionalFormattings?: ConditionalFormattingConfig[];
            // Warehouse-computed totals appended as a final row, keyed by field id
            columnTotals?: Record<string, number>;
            // Warehouse-computed subtotals, one row above each group
            subtotalLevels?: SubtotalExportLevel[];
            pivotValuesColumns?: PivotValuesColumn[];
        } = {},
        timezone?: string,
    ): Promise<{ fileUrl: string; truncated: boolean; s3Key: string }> {
        // Handle column ordering and filtering
        const {
            onlyRaw = false,
            showTableNames = false,
            customLabels = {},
            columnOrder = [],
            hiddenFields = [],
            attachmentDownloadName,
            conditionalFormattings,
            columnTotals,
            subtotalLevels,
            pivotValuesColumns,
        } = options;

        const { resultsStorageClient, exportsStorageClient } = clients;

        const exportConfig = pivotValuesColumns
            ? prepareFlatPivotExport({
                  fields,
                  pivotValuesColumns,
                  columnOrder,
                  hiddenFields,
                  customLabels,
                  conditionalFormattings,
                  columnTotals,
              })
            : {
                  fields,
                  pivotValuesColumns: undefined,
                  columnOrder,
                  hiddenFields,
                  customLabels,
                  conditionalFormattings,
                  columnTotals,
              };

        const { sortedFieldIds, headers } = processFieldsForExport(
            exportConfig.fields,
            {
                showTableNames,
                customLabels: exportConfig.customLabels,
                columnOrder: exportConfig.columnOrder,
                hiddenFields: exportConfig.hiddenFields,
            },
        );

        const getResultsStream = async () => {
            const stream =
                await resultsStorageClient.getDownloadStream(resultsFileName);
            return exportConfig.pivotValuesColumns
                ? unpivotResultsStream(stream, exportConfig.pivotValuesColumns)
                : stream;
        };

        // Create temporary file
        const tempFilePath = ExcelService.createTempFilePath('direct');

        try {
            // Step 1: When conditional formatting needs color-range min/max,
            // scan the results once with a dedicated stream (it is consumed).
            let minMaxMap: ConditionalFormattingMinMaxMap = {};
            if (conditionalFormattings?.length) {
                const scanStream = await getResultsStream();
                minMaxMap =
                    await ExcelService.buildConditionalFormattingMinMaxMap({
                        resultsStream: scanStream,
                        fields: exportConfig.fields,
                        conditionalFormattings:
                            exportConfig.conditionalFormattings ?? [],
                    });
            }

            // Step 2: Get source stream
            const resultsStream = await getResultsStream();

            // Step 3: Stream JSONL data to Excel temp file
            const { truncated } = await ExcelService.streamJsonlToExcelFile(
                resultsStream,
                tempFilePath,
                headers,
                exportConfig.fields,
                onlyRaw,
                sortedFieldIds,
                timezone,
                exportConfig.conditionalFormattings,
                minMaxMap,
                exportConfig.columnTotals,
                exportConfig.pivotValuesColumns ? undefined : subtotalLevels,
            );

            // Generate filename with truncated flag
            const formattedFileName = ExcelService.generateFileId(
                resultsFileName,
                truncated,
            );

            // Step 3: Upload temp file to exports bucket (not results bucket)
            const fileStream = fs.createReadStream(tempFilePath);
            const fileUrl = await exportsStorageClient.uploadExcel(
                fileStream,
                formattedFileName,
                attachmentDownloadName
                    ? `${attachmentDownloadName}.xlsx`
                    : undefined,
            );

            return {
                fileUrl,
                truncated,
                s3Key: formattedFileName,
            };
        } catch (error) {
            Logger.error(
                `Direct Excel export failed: ${getErrorMessage(error)}`,
            );
            throw error;
        } finally {
            // Always clean up temp file, regardless of success or failure
            ExcelService.cleanupTempFile(tempFilePath);
        }
    }
}
