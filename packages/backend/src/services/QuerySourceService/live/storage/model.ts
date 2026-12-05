import { DimensionType, MetricType } from '@lightdash/common';
import {
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveModelMetric,
} from '../catalog/catalog';

/**
 * The key of the column every storage table has for counting its rows. A
 * file's own column of that name takes a suffix.
 */
export const STORAGE_ROWS_KEY = 'rows';

/** The row count metric's name. */
export const STORAGE_ROW_COUNT_METRIC = 'row_count';

/** The column that counts a storage table's rows: no file column, a 1 per row. */
export const STORAGE_ROWS_COLUMN: LiveCatalogColumn = {
    key: STORAGE_ROWS_KEY,
    vendorKey: '',
    label: 'Rows',
    type: DimensionType.NUMBER,
    filterOperators: [],
    sql: '1',
};

/** Whether a catalog column is one of the file's, rather than the row counter. */
export const isStorageFileColumn = ({ key, vendorKey }: LiveCatalogColumn) =>
    !(key === STORAGE_ROWS_KEY && vendorKey === '');

/**
 * A storage table's starting model: a dimension per file column, a row
 * count, and a sum and an average per numeric column. Field names come
 * from column keys, so renaming the file or sheet changes labels only.
 */
export const toStorageStartingModel = (
    model: LiveDefaultModel,
    table: LiveCatalogTable,
): LiveDefaultModel => {
    const columns = table.columns.filter(isStorageFileColumn);
    const dimensions = model.dimensions.filter(
        ({ column }) => column !== STORAGE_ROWS_KEY,
    );
    // Metric names stay clear of dimension names: both are field ids
    const names = new Set(
        dimensions.map((field) => field.name ?? field.column),
    );
    const toName = (name: string) => {
        const [free] = toUniqueLiveColumnKeys([name], names);
        names.add(free);
        return free;
    };
    const rowCount: LiveModelMetric = {
        name: toName(STORAGE_ROW_COUNT_METRIC),
        column: STORAGE_ROWS_KEY,
        label: 'Row count',
        description: `Rows in ${model.label}`,
        type: MetricType.COUNT,
    };
    const numeric = columns
        .filter(({ type }) => type === DimensionType.NUMBER)
        .flatMap(({ key, label }): LiveModelMetric[] => [
            {
                name: toName(`${key}_sum`),
                column: key,
                label: `Sum of ${label ?? key}`,
                type: MetricType.SUM,
            },
            {
                name: toName(`${key}_avg`),
                column: key,
                label: `Average of ${label ?? key}`,
                type: MetricType.AVERAGE,
            },
        ]);
    return {
        ...model,
        dimensions,
        metrics: [...model.metrics, rowCount, ...numeric],
    };
};
