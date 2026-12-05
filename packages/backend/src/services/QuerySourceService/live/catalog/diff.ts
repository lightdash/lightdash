import {
    type LiveSourceCatalogChange,
    type LiveSourceCatalogColumnChange,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { stringify } from 'yaml';
import {
    type LiveCatalog,
    type LiveCatalogColumn,
    type LiveCatalogTable,
} from './catalog';

/** What a column or table holds that a person reads as one word, with its values shown when they are short. */
type Compared<T> = { key: keyof T; name: string; showValues?: true };

const COLUMN_PARTS: Compared<LiveCatalogColumn>[] = [
    { key: 'type', name: 'type', showValues: true },
    { key: 'vendorKey', name: 'vendor key', showValues: true },
    { key: 'vendorType', name: 'vendor type', showValues: true },
    { key: 'label', name: 'label', showValues: true },
    { key: 'description', name: 'description' },
    { key: 'options', name: 'options' },
    { key: 'multiple', name: 'multiple values' },
    { key: 'derived', name: 'derived from' },
    { key: 'filterOperators', name: 'filters' },
    { key: 'grain', name: 'grain' },
    { key: 'regroup', name: 'aggregation' },
    { key: 'system', name: 'system column' },
];

const TABLE_PARTS: Compared<LiveCatalogTable>[] = [
    { key: 'label', name: 'label', showValues: true },
    { key: 'apiName', name: 'vendor id', showValues: true },
    { key: 'description', name: 'description' },
    { key: 'maxDimensions', name: 'max dimensions', showValues: true },
    { key: 'maxMetrics', name: 'max metrics', showValues: true },
    { key: 'dateRange', name: 'date range' },
    { key: 'incompatible', name: 'incompatible columns' },
];

const isShown = (value: unknown) =>
    value !== undefined &&
    value !== null &&
    value !== false &&
    !(Array.isArray(value) && value.length === 0);

/** The parts a person compares, as snake_case YAML keys, leaving out what is unset. */
const toEntries = <T>(parts: Compared<T>[], item: T) =>
    Object.fromEntries(
        parts.flatMap(({ key, name }) =>
            isShown(item[key]) ? [[name.replaceAll(' ', '_'), item[key]]] : [],
        ),
    );

/** Filters follow from the type, so the YAML leaves them out. */
const SHOWN_COLUMN_PARTS = COLUMN_PARTS.filter(
    (part) => part.key !== 'filterOperators',
);

/** A table of the catalog as YAML, columns by key, for a before-and-after diff. */
const toCatalogYaml = (table: LiveCatalogTable): string =>
    stringify(
        {
            table: table.name,
            ...toEntries(TABLE_PARTS, table),
            columns: [...table.columns]
                .sort((a, b) => a.key.localeCompare(b.key))
                .map((column) => ({
                    key: column.key,
                    ...toEntries(SHOWN_COLUMN_PARTS, column),
                })),
        },
        { lineWidth: 0 },
    );

const showValue = (value: unknown) =>
    value === undefined || value === null ? 'none' : String(value);

/** `type: string → number`, or just the part's name when its values don't read in one line. */
const describeDifferences = <T>(
    parts: Compared<T>[],
    before: T,
    after: T,
): string[] =>
    parts.flatMap(({ key, name, showValues }) => {
        if (isEqual(before[key], after[key])) return [];
        return showValues
            ? [`${name}: ${showValue(before[key])} → ${showValue(after[key])}`]
            : [name];
    });

const diffColumns = (
    before: LiveCatalogColumn[],
    after: LiveCatalogColumn[],
): LiveSourceCatalogColumnChange[] => {
    const previous = new Map(before.map((column) => [column.key, column]));
    const next = new Map(after.map((column) => [column.key, column]));
    const keys = [...new Set([...previous.keys(), ...next.keys()])];
    return keys.flatMap((key): LiveSourceCatalogColumnChange[] => {
        const old = previous.get(key);
        const current = next.get(key);
        const label = current?.label ?? old?.label ?? key;
        if (!old) return [{ key, label, kind: 'added', details: [] }];
        if (!current) return [{ key, label, kind: 'removed', details: [] }];
        const details = describeDifferences(
            // A new type brings its own filters
            old.type === current.type
                ? COLUMN_PARTS
                : COLUMN_PARTS.filter((part) => part.key !== 'filterOperators'),
            old,
            current,
        );
        return details.length > 0
            ? [{ key, label, kind: 'changed', details }]
            : [];
    });
};

/**
 * What changed upstream between two states of a live source's catalog:
 * tables and columns new, gone or different. A Refresh reads it; models
 * are compared separately, since saved YAML keeps reading what it read.
 */
export const diffLiveCatalogs = (
    before: LiveCatalog,
    after: LiveCatalog,
): LiveSourceCatalogChange[] => {
    const previous = new Map(before.tables.map((table) => [table.name, table]));
    const next = new Map(after.tables.map((table) => [table.name, table]));
    const names = [...new Set([...previous.keys(), ...next.keys()])];
    return names.flatMap((table): LiveSourceCatalogChange[] => {
        const old = previous.get(table);
        const current = next.get(table);
        const label = current?.label ?? old?.label ?? table;
        if (!old || !current) {
            return [
                {
                    table,
                    label,
                    kind: old ? 'removed' : 'added',
                    details: [],
                    contentBefore: old ? toCatalogYaml(old) : null,
                    contentAfter: current ? toCatalogYaml(current) : null,
                    columns: diffColumns(
                        old?.columns ?? [],
                        current?.columns ?? [],
                    ),
                },
            ];
        }
        const details = describeDifferences(TABLE_PARTS, old, current);
        const columns = diffColumns(old.columns, current.columns);
        return details.length > 0 || columns.length > 0
            ? [
                  {
                      table,
                      label,
                      kind: 'changed',
                      details,
                      columns,
                      contentBefore: toCatalogYaml(old),
                      contentAfter: toCatalogYaml(current),
                  },
              ]
            : [];
    });
};
