import { isEqual } from 'es-toolkit/compat';
import {
    ConditionalFormattingColorApplyTo,
    type ConditionalFormattingConfig,
    type ConditionalFormattingMinMaxMap,
    type ConditionalFormattingRowFields,
    type ConditionalFormattingTextStyle,
} from '../types/conditionalFormatting';
import { isDimension, type ItemsMap } from '../types/field';
import { type PivotData } from '../types/pivot';
import { type ResultValue } from '../types/results';
import { isHexCodeColor } from '../utils/colors';
import {
    getConditionalFormattingColor,
    getConditionalFormattingConfig,
    getConditionalFormattingTextStyle,
    getPivotRowContextKey,
    getRowConditionalFormattingColor,
    getRowConditionalFormattingConfig,
    type GetColorFromRangeFunction,
} from '../utils/conditionalFormatting';
import { getItemId } from '../utils/item';

// Shared by the pivot table and the pivoted XLSX export so a cell is coloured
// the same on screen and in the file.

type GetField = (fieldId: string) => ItemsMap[string] | undefined;

type PivotFormattingData = Pick<
    PivotData,
    | 'pivotConfig'
    | 'headerValues'
    | 'indexValues'
    | 'dataValues'
    | 'hiddenContextValues'
>;

export type PivotHeaderInfo = Record<string, ResultValue>;

/** A rendered column of a pivot table: its field, type and pivot context. */
export type PivotConditionalFormattingColumn = {
    item: ItemsMap[string] | undefined;
    columnType: string | undefined;
    headerInfo: PivotHeaderInfo | undefined;
};

export type PivotCellConditionalFormatting = {
    cellConfig: ConditionalFormattingConfig | undefined;
    textConfig: ConditionalFormattingConfig | undefined;
    backgroundColor: string | undefined;
    color: string | undefined;
    textStyle: ConditionalFormattingTextStyle | undefined;
};

/** The pivoted dimension values of each `retrofitData.pivotColumnInfo` column. */
export const getPivotColumnsHeaderInfo = (
    data: Pick<PivotData, 'indexValueTypes' | 'headerValues'>,
): PivotHeaderInfo[] => {
    const indexPlaceholders = Array<PivotHeaderInfo>(
        data.indexValueTypes.length,
    ).fill({});
    const headerPlaceholders = Array<PivotHeaderInfo>(
        data.headerValues.length,
    ).fill({});

    const headerInfoForColumns = data.headerValues.reduce<PivotHeaderInfo[]>(
        (acc, headerRow) =>
            headerRow.map((headerColValue, headerColIndex) =>
                'value' in headerColValue
                    ? {
                          ...acc[headerColIndex],
                          [headerColValue.fieldId]: headerColValue.value,
                      }
                    : acc[headerColIndex],
            ),
        headerPlaceholders,
    );

    return [...indexPlaceholders, ...headerInfoForColumns];
};

/** The metric a data or row-total cell shows; other cells keep their column's field. */
export const getPivotCellItem = ({
    data,
    columnType,
    columnItem,
    metricFieldId,
    isDataRow,
    getField,
}: {
    data: Pick<PivotData, 'pivotConfig'>;
    columnType: string | undefined;
    columnItem: ItemsMap[string] | undefined;
    metricFieldId: string | undefined;
    isDataRow: boolean;
    getField: GetField;
}): ItemsMap[string] | undefined => {
    const isRowTotal = columnType === 'rowTotal';
    const isDataColumn =
        columnType !== 'indexValue' && columnType !== 'label' && !isRowTotal;

    if (
        data.pivotConfig.metricsAsRows &&
        (isDataColumn || isRowTotal) &&
        metricFieldId
    ) {
        return getField(metricFieldId);
    }
    if (columnItem && isDimension(columnItem) && isDataRow) {
        return metricFieldId ? getField(metricFieldId) : columnItem;
    }
    return columnItem;
};

/** The metric shown by a data row in metrics-as-rows mode. */
export const getPivotRowMetricFieldId = (
    data: Pick<PivotData, 'indexValues'>,
    dataRowIndex: number,
): string | undefined =>
    data.indexValues[dataRowIndex]?.find(
        (indexValue) => indexValue.type === 'label',
    )?.fieldId;

// Lookups below are cached per pivot so exporting every cell stays linear.
const dataColumnIndexCache = new WeakMap<
    PivotData['headerValues'],
    Map<string, number>
>();
const indexGroupCache = new WeakMap<
    PivotData['indexValues'],
    Map<string, number[]>
>();

const pivotValuesKey = (pairs: Array<[string, unknown]>) =>
    JSON.stringify(pairs);

/** The first data column whose pivoted values are the header info's. */
const findDataColumnIndex = (
    headerValues: PivotData['headerValues'],
    headerInfo: PivotHeaderInfo | undefined,
): number | undefined => {
    if (!headerInfo || headerValues.length === 0) return undefined;

    let columnIndexByKey = dataColumnIndexCache.get(headerValues);
    if (!columnIndexByKey) {
        columnIndexByKey = new Map();
        const numColumns = headerValues[0]?.length ?? 0;
        for (let colIdx = 0; colIdx < numColumns; colIdx += 1) {
            const key = pivotValuesKey(
                headerValues.flatMap((headerRow) => {
                    const headerCell = headerRow[colIdx];
                    return headerCell?.type === 'value'
                        ? [[headerCell.fieldId, headerCell.value?.raw]]
                        : [];
                }),
            );
            if (!columnIndexByKey.has(key)) columnIndexByKey.set(key, colIdx);
        }
        dataColumnIndexCache.set(headerValues, columnIndexByKey);
    }
    return columnIndexByKey.get(
        pivotValuesKey(
            Object.entries(headerInfo).map(([fieldId, value]) => [
                fieldId,
                value?.raw,
            ]),
        ),
    );
};

const buildRowFieldsFromHeaderInfo = (
    headerInfo: PivotHeaderInfo | undefined,
    getField: GetField,
): ConditionalFormattingRowFields => {
    if (!headerInfo) return {};

    return Object.entries(headerInfo).reduce<ConditionalFormattingRowFields>(
        (acc, [fieldId, resultValue]) => {
            const field = getField(fieldId);
            if (field && isDimension(field)) {
                acc[fieldId] = { field, value: resultValue?.raw };
            }
            return acc;
        },
        {},
    );
};

const getHiddenContextFields = (
    hiddenContextValues: NonNullable<PivotData['hiddenContextValues']>,
    dimValues: Record<string, unknown>,
    headerInfo: PivotHeaderInfo | undefined,
    getField: GetField,
): ConditionalFormattingRowFields => {
    const dimValuesForKey = { ...dimValues };
    if (headerInfo) {
        Object.entries(headerInfo).forEach(([fieldId, rv]) => {
            dimValuesForKey[fieldId] = rv?.raw;
        });
    }
    const hidden = hiddenContextValues[getPivotRowContextKey(dimValuesForKey)];
    if (!hidden) return {};
    return Object.entries(hidden).reduce<ConditionalFormattingRowFields>(
        (acc, [fieldId, resultValue]) => {
            const field = getField(fieldId);
            if (field) acc[fieldId] = { field, value: resultValue?.raw };
            return acc;
        },
        {},
    );
};

const extractIndexDimensions = (
    indexValueRow: PivotData['indexValues'][number],
): Array<{ fieldId: string; value: unknown }> =>
    indexValueRow
        .filter((v) => v.type === 'value')
        .map((v) => ({
            fieldId: v.fieldId,
            value: 'value' in v ? v.value?.raw : undefined,
        }));

const indexDimensionsKey = (dims: ReturnType<typeof extractIndexDimensions>) =>
    pivotValuesKey(dims.map((dim) => [dim.fieldId, dim.value]));

/** The rows sharing a row's index dimension values, in row order. */
const getIndexGroupRows = (
    indexValues: PivotData['indexValues'],
    dims: ReturnType<typeof extractIndexDimensions>,
): number[] => {
    let rowsByKey = indexGroupCache.get(indexValues);
    if (!rowsByKey) {
        rowsByKey = new Map();
        for (let rowIdx = 0; rowIdx < indexValues.length; rowIdx += 1) {
            const key = indexDimensionsKey(
                extractIndexDimensions(indexValues[rowIdx]),
            );
            rowsByKey.set(key, [...(rowsByKey.get(key) ?? []), rowIdx]);
        }
        indexGroupCache.set(indexValues, rowsByKey);
    }
    return rowsByKey.get(indexDimensionsKey(dims)) ?? [];
};

const headerInfoKey = (headerInfo: PivotHeaderInfo | undefined) =>
    JSON.stringify(headerInfo ?? null);

/** What every row shares for the cells of one pivot context. */
type PivotContext = {
    headerInfo: PivotHeaderInfo | undefined;
    pivotedDimensionFields: ConditionalFormattingRowFields;
    /** Index cells and the cells of this pivot context, left to right. */
    cells: Array<{
        position: number;
        item: ItemsMap[string];
        itemId: string;
    }>;
    /** Metrics as rows: the data column holding this context's values. */
    dataColumnIndex: number | undefined;
};

// The columns are fixed for a table, so each pivot context is resolved once.
const createPivotContexts = (
    data: PivotFormattingData,
    columns: PivotConditionalFormattingColumn[],
    getField: GetField,
) => {
    const indexPositions: number[] = [];
    const positionsByKey = new Map<string, number[]>();
    columns.forEach((column, position) => {
        if (!column.item) return;
        if (column.columnType === 'indexValue') indexPositions.push(position);
        const key = headerInfoKey(column.headerInfo);
        positionsByKey.set(key, [...(positionsByKey.get(key) ?? []), position]);
    });

    const contexts = new Map<PivotHeaderInfo | undefined, PivotContext>();
    return (headerInfo: PivotHeaderInfo | undefined): PivotContext => {
        let context = contexts.get(headerInfo);
        if (!context) {
            const sameContextPositions = (
                positionsByKey.get(headerInfoKey(headerInfo)) ?? []
            ).filter((position) =>
                isEqual(columns[position].headerInfo, headerInfo),
            );
            context = {
                headerInfo,
                pivotedDimensionFields: buildRowFieldsFromHeaderInfo(
                    headerInfo,
                    getField,
                ),
                cells: [
                    ...new Set([...indexPositions, ...sameContextPositions]),
                ]
                    .sort((a, b) => a - b)
                    .flatMap((position) => {
                        const { item } = columns[position];
                        return item
                            ? [{ position, item, itemId: getItemId(item) }]
                            : [];
                    }),
                dataColumnIndex: data.pivotConfig.metricsAsRows
                    ? findDataColumnIndex(data.headerValues, headerInfo)
                    : undefined,
            };
            contexts.set(headerInfo, context);
        }
        return context;
    };
};

// Metrics as columns: a cell's row is the index dimensions plus the cells of its pivot column.
const buildRowFieldsFromCells = (
    data: PivotFormattingData,
    values: unknown[],
    context: PivotContext,
    getField: GetField,
): ConditionalFormattingRowFields => {
    const cellFields: ConditionalFormattingRowFields = {};
    context.cells.forEach(({ position, item, itemId }) => {
        cellFields[itemId] = { field: item, value: values[position] };
    });
    if (!data.hiddenContextValues) {
        return { ...context.pivotedDimensionFields, ...cellFields };
    }

    const dimValues: Record<string, unknown> = {};
    Object.values(cellFields).forEach(({ field, value }) => {
        if (isDimension(field)) dimValues[getItemId(field)] = value;
    });
    return {
        ...context.pivotedDimensionFields,
        ...cellFields,
        ...getHiddenContextFields(
            data.hiddenContextValues,
            dimValues,
            context.headerInfo,
            getField,
        ),
    };
};

// Metrics as rows: a cell's row is every metric row sharing its index dimensions.
const createMetricsAsRowsRowFields = (
    data: PivotFormattingData,
    dataRowIndex: number,
    getField: GetField,
) => {
    const currentIndexDims = extractIndexDimensions(
        data.indexValues[dataRowIndex] ?? [],
    );
    const rowDimensionFields =
        currentIndexDims.reduce<ConditionalFormattingRowFields>((acc, dim) => {
            const field = getField(dim.fieldId);
            if (field && isDimension(field)) {
                acc[dim.fieldId] = { field, value: dim.value };
            }
            return acc;
        }, {});
    const metricRows = getIndexGroupRows(data.indexValues, currentIndexDims);

    return (context: PivotContext): ConditionalFormattingRowFields => {
        const { dataColumnIndex } = context;
        if (dataColumnIndex === undefined) return {};

        const metricFields = metricRows.reduce<ConditionalFormattingRowFields>(
            (acc, metricRowIdx) => {
                const labelEntry = data.indexValues[metricRowIdx].find(
                    (v) => v.type === 'label',
                );
                if (!labelEntry) return acc;

                const metricId = labelEntry.fieldId;
                const field = getField(metricId);
                const metricValue =
                    data.dataValues[metricRowIdx]?.[dataColumnIndex];
                if (field && !isDimension(field)) {
                    acc[metricId] = { field, value: metricValue?.raw };
                }
                return acc;
            },
            {},
        );

        return {
            ...context.pivotedDimensionFields,
            ...rowDimensionFields,
            ...metricFields,
            ...(data.hiddenContextValues
                ? getHiddenContextFields(
                      data.hiddenContextValues,
                      Object.fromEntries(
                          Object.entries(rowDimensionFields).map(
                              ([fieldId, { value }]) => [fieldId, value],
                          ),
                      ),
                      context.headerInfo,
                      getField,
                  )
                : {}),
        };
    };
};

/**
 * A cell's own rules win; without one the row rule's fill applies. Text
 * without its own colour takes the readable colour for the fill.
 */
const getPivotCellConditionalFormatting = ({
    item,
    value,
    rowFields,
    row,
    conditionalFormattings,
    minMaxMap,
    getColorFromRange,
    getTextColorOnFill,
}: {
    item: ItemsMap[string] | undefined;
    value: unknown;
    rowFields: ConditionalFormattingRowFields;
    row: {
        backgroundColor: string | null;
        config: ConditionalFormattingConfig | undefined;
    };
    conditionalFormattings: ConditionalFormattingConfig[];
    minMaxMap: ConditionalFormattingMinMaxMap | undefined;
    getColorFromRange: GetColorFromRangeFunction;
    getTextColorOnFill: (backgroundColor: string) => string | undefined;
}): PivotCellConditionalFormatting => {
    const configFor = (applyTo: ConditionalFormattingColorApplyTo) =>
        getConditionalFormattingConfig({
            field: item,
            value,
            minMaxMap,
            conditionalFormattings,
            rowFields,
            applyTo,
        });
    const cellConfig = configFor(ConditionalFormattingColorApplyTo.CELL);
    const textConfig = configFor(ConditionalFormattingColorApplyTo.TEXT);
    const colorFor = (config: ConditionalFormattingConfig | undefined) =>
        getConditionalFormattingColor({
            field: item,
            value,
            config,
            minMaxMap,
            getColorFromRange,
        });
    const cellResult = colorFor(cellConfig);
    const textResult = colorFor(textConfig);
    const textStyle = getConditionalFormattingTextStyle([
        cellConfig,
        textConfig,
        row.config,
    ]);
    const rowBackgroundColor = row.backgroundColor ?? undefined;

    if (!cellResult && !textResult) {
        return {
            cellConfig,
            textConfig,
            backgroundColor: rowBackgroundColor,
            color: rowBackgroundColor
                ? getTextColorOnFill(rowBackgroundColor)
                : undefined,
            textStyle,
        };
    }

    const backgroundColor =
        cellResult && isHexCodeColor(cellResult.color)
            ? cellResult.color
            : rowBackgroundColor;
    let color: string | undefined;
    if (textResult && isHexCodeColor(textResult.color)) {
        color = textResult.color;
    } else if (backgroundColor) {
        color = getTextColorOnFill(backgroundColor);
    }
    return { cellConfig, textConfig, backgroundColor, color, textStyle };
};

const NO_FORMATTING: PivotCellConditionalFormatting = Object.freeze({
    cellConfig: undefined,
    textConfig: undefined,
    backgroundColor: undefined,
    color: undefined,
    textStyle: undefined,
});

export type PivotRowConditionalFormatting = {
    /** The fields a rule on a cell with this pivot context can read. */
    getRowFields: (
        headerInfo: PivotHeaderInfo | undefined,
    ) => ConditionalFormattingRowFields;
    getCell: (cell: {
        item: ItemsMap[string] | undefined;
        value: unknown;
        headerInfo: PivotHeaderInfo | undefined;
    }) => PivotCellConditionalFormatting;
};

/**
 * Conditional formatting for the rows of one pivot table. Build it once per
 * set of rendered columns, then call it with a row's values in column order
 * (dataRowIndex is null for rows that are not data rows, e.g. subtotals).
 * Row-scope rules are read in the pivot context of the row's first data column.
 */
export const createPivotConditionalFormatting = ({
    data,
    columns,
    getField,
    conditionalFormattings,
    minMaxMap,
    getColorFromRange,
    getReadableColor,
}: {
    data: PivotFormattingData;
    /** Every rendered column, left to right. */
    columns: PivotConditionalFormattingColumn[];
    getField: GetField;
    conditionalFormattings: ConditionalFormattingConfig[];
    minMaxMap: ConditionalFormattingMinMaxMap | undefined;
    getColorFromRange: GetColorFromRangeFunction;
    /** Text colour for a fill; may throw for a string that is not a colour. */
    getReadableColor: (backgroundColor: string) => string;
}): ((
    dataRowIndex: number | null,
    values: unknown[],
) => PivotRowConditionalFormatting) => {
    if (conditionalFormattings.length === 0) {
        const unformatted: PivotRowConditionalFormatting = {
            getRowFields: () => ({}),
            getCell: () => NO_FORMATTING,
        };
        return () => unformatted;
    }

    const getContext = createPivotContexts(data, columns, getField);
    const representative = columns.find(
        (column) =>
            column.columnType !== 'indexValue' &&
            column.columnType !== 'label' &&
            column.columnType !== 'rowTotal',
    );
    const textColorsOnFill = new Map<string, string | undefined>();
    const getTextColorOnFill = (backgroundColor: string) => {
        if (!textColorsOnFill.has(backgroundColor)) {
            let textColor: string | undefined;
            try {
                textColor = getReadableColor(backgroundColor);
            } catch {
                // Rules store any string; a fill that is not a colour (e.g. `var(--x)`) gets no text colour
                textColor = undefined;
            }
            textColorsOnFill.set(backgroundColor, textColor);
        }
        return textColorsOnFill.get(backgroundColor);
    };

    return (dataRowIndex, values) => {
        const fromCells = (context: PivotContext) =>
            buildRowFieldsFromCells(data, values, context, getField);
        const resolve =
            data.pivotConfig.metricsAsRows && dataRowIndex !== null
                ? createMetricsAsRowsRowFields(data, dataRowIndex, getField)
                : fromCells;
        const rowFieldsByHeaderInfo = new Map<
            PivotHeaderInfo | undefined,
            ConditionalFormattingRowFields
        >();
        const getRowFields = (headerInfo: PivotHeaderInfo | undefined) => {
            let rowFields = rowFieldsByHeaderInfo.get(headerInfo);
            if (!rowFields) {
                rowFields = resolve(getContext(headerInfo));
                rowFieldsByHeaderInfo.set(headerInfo, rowFields);
            }
            return rowFields;
        };

        const rowLevelFields = representative?.headerInfo
            ? getRowFields(representative.headerInfo)
            : fromCells(getContext(undefined));
        const row = {
            backgroundColor: getRowConditionalFormattingColor({
                conditionalFormattings,
                rowFields: rowLevelFields,
                minMaxMap,
            }),
            config: getRowConditionalFormattingConfig({
                conditionalFormattings,
                rowFields: rowLevelFields,
                minMaxMap,
            }),
        };

        return {
            getRowFields,
            getCell: ({ item, value, headerInfo }) =>
                getPivotCellConditionalFormatting({
                    item,
                    value,
                    rowFields: getRowFields(headerInfo),
                    row,
                    conditionalFormattings,
                    minMaxMap,
                    getColorFromRange,
                    getTextColorOnFill,
                }),
        };
    };
};
