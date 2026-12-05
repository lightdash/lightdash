import {
    friendlyName,
    MetricType,
    type ApiSourceMetricAggregation,
    type DimensionType,
    type FilterOperator,
    type TimeFrames,
} from '@lightdash/common';
import {
    type LiveDimensionDefinition,
    type LiveExploreDefinition,
    type LiveMetricDefinition,
} from '../explores/definition';
import { type LiveIntegrationKind } from '../spec/types';

/**
 * An integration's catalog: the tables a live source offers, close to the
 * vendor's objects, with their columns and the rules for querying them. The
 * integration owns it; users never edit it. The planner and live query SQL
 * read it, and the semantic layer's default models sit over it: see
 * `buildLiveExploreDefinition`.
 */
export type LiveCatalog = {
    /** How the vendor answers: the integration's own kind. */
    kind: LiveIntegrationKind;
    tables: LiveCatalogTable[];
};

/**
 * One virtual table of a catalog. Its rules name columns by key; a Reports
 * table has rows only at the grain asked for.
 */
export type LiveCatalogTable = {
    /** The table's key: `sql_from` names it. Never rename it. */
    name: string;
    /** The vendor's stable id of the object it reads, when a request needs it. */
    apiName?: string;
    /** What the vendor calls the object, which a table's default model shows. */
    label?: string;
    /** The vendor's description of the object. */
    description?: string;
    /**
     * For a table read from a file in a storage system: the file, the
     * folder it sits in, the sheet inside it and the file's version at the
     * last Refresh. A Refresh compares neither the version nor the folder:
     * editing a file isn't a model change.
     */
    object?: LiveCatalogObject;
    columns: LiveCatalogColumn[];
    maxDimensions: number | null;
    maxMetrics: number | null;
    /** The date column a query without a date filter reads the last days of. */
    dateRange: { column: string; defaultDays: number } | null;
    incompatible: {
        columns: string[];
        with: string[];
        reason: string;
        /** Only selected columns clash; filtering on them is fine. */
        selectedOnly?: true;
    }[];
};

/** The file and sheet a storage table reads; see `LiveCatalogTable.object`. */
export type LiveCatalogObject = {
    id: string;
    parentId: string | null;
    sheetId: string;
    version: string;
};

/**
 * How a value the vendor computes regroups, with column keys: additive
 * values sum, a ratio recomputes from its two columns, and any other is the
 * vendor's value, fetched at the exact grain and never regrouped.
 */
export type LiveColumnRegroup = ApiSourceMetricAggregation;

/** A value whose rows sum: counts, totals, spend. */
export const ADDITIVE: LiveColumnRegroup = { aggregation: 'additive' };

/** A value the vendor computes over the whole grain, such as unique users. */
export const NON_ADDITIVE: LiveColumnRegroup = { aggregation: 'non_additive' };

/** A value recomputed from two columns, by key: `ratio('clicks', 'impressions')`. */
export const ratio = (
    numerator: string,
    denominator: string,
): LiveColumnRegroup => ({ aggregation: 'ratio', numerator, denominator });

export type LiveCatalogColumn = {
    /**
     * The column key: the vendor's key with only mechanical normalization
     * (`toLiveColumnKey`). Models and live query SQL reference it, so never
     * rename it.
     */
    key: string;
    /** The vendor's own key the column maps from, which requests use. */
    vendorKey: string;
    /** What the vendor calls the column, which a table's default model shows. */
    label?: string;
    /** The vendor's description of the column. */
    description?: string;
    /** The vendor's own name for the column's type, such as `currency`. */
    vendorType?: string;
    /** A column the vendor adds to every object, not one the workspace made. */
    system?: boolean;
    /** For a column of options: each stored value and the label the vendor shows, in the vendor's order. */
    options?: { value: string; label: string }[];
    /** The column holds several values at once, as a multi-select does. */
    multiple?: boolean;
    /**
     * For a column the vendor derives from another: that column's key
     * (the key it would have, when the table has no column of it), and
     * what this one is of it, such as its `sum`, its `label` or the `name`
     * of the record it refers to.
     */
    derived?: { from: string; as: string };
    type: DimensionType;
    /** Filters the vendor applies to the column itself. */
    filterOperators: FilterOperator[];
    /** For SQL APIs: the vendor expression, when it isn't the vendor key. */
    sql?: string;
    /** A coarser grain of a date column the vendor groups by itself. */
    grain?: { column: string; grain: TimeFrames };
    /** For a value the vendor computes: how it regroups. Absent: the vendor's value. */
    regroup?: LiveColumnRegroup;
};

/**
 * A column key from a vendor key, by mechanical normalization only: case
 * to snake_case and separators to `_`. `createdAt` → `created_at`,
 * `customEvent:plan` → `custom_event_plan`, `Deal Stage` → `deal_stage`.
 */
export const toLiveColumnKey = (vendorKey: string): string =>
    vendorKey
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '');

/**
 * Column keys for vendor keys, in order: each normalized, and one that an
 * earlier key (or a `taken` one) has gets the first free numeric suffix,
 * `deal_stage_2`.
 */
export const toUniqueLiveColumnKeys = (
    vendorKeys: readonly string[],
    taken: Iterable<string> = [],
): string[] => {
    const used = new Set(taken);
    return vendorKeys.map((vendorKey) => {
        const base = toLiveColumnKey(vendorKey) || 'column';
        let key = base;
        for (let suffix = 2; used.has(key); suffix += 1) {
            key = `${base}_${suffix}`;
        }
        used.add(key);
        return key;
    });
};

/** Drops absent arguments, so a declaration holds only what was written. */
const compact = <T extends object>(value: T): T =>
    Object.fromEntries(
        Object.entries(value).filter(([, nested]) => nested !== undefined),
    ) as T;

/**
 * Declares a catalog column. Its key is the vendor key normalized, unless
 * the column is curated (`key` given), as in HubSpot's `pipeline_stages`.
 */
export const column = ({
    vendorKey,
    key,
    ...rest
}: Omit<LiveCatalogColumn, 'key'> & { key?: string }): LiveCatalogColumn =>
    compact({ key: key ?? toLiveColumnKey(vendorKey), vendorKey, ...rest });

type LiveModelFieldBase = {
    /** Stable within the model: saved charts reference it forever. Defaults to the column key. */
    name?: string;
    /** The key of the catalog column the field reads. */
    column: string;
    label: string;
    description?: string;
    /** Guidance only the AI agent reads; an admin's hint replaces it. */
    aiHint?: string;
    /** Display labels by stored value, for fields that show an option's label. */
    valueLabels?: Record<string, string>;
    groups?: string[];
    /** Absent, a source starts with the field in use. */
    onByDefault?: boolean;
};

export type LiveModelDimension = LiveModelFieldBase;

export type LiveModelMetric = LiveModelFieldBase & {
    type: MetricType;
    format?: string;
};

/**
 * A default model over one catalog table: how Lightdash presents it as an
 * explore. Users edit it; the catalog stays the integration's.
 */
export type LiveDefaultModel = {
    /** The model name: the explore is `<source prefix>_<name>`. Never rename it. */
    name: string;
    /** The catalog table the model reads. */
    table: string;
    label: string;
    description: string;
    aiHint?: string;
    /** Absent, a source starts with the explore on. */
    onByDefault?: boolean;
    dimensions: LiveModelDimension[];
    metrics: LiveModelMetric[];
};

/**
 * The explore definition of a default model over its catalog table: field
 * names and presentation from the model, vendor keys, types, filters,
 * regrouping and table rules from the catalog. Throws when the model reads
 * a column the table lacks, or a rule names a column no field reads: a
 * mistake in the integration.
 */
export const buildLiveExploreDefinition = (
    table: LiveCatalogTable,
    model: LiveDefaultModel,
): LiveExploreDefinition => {
    const fail = (message: string): never => {
        throw new Error(
            `Live model "${model.name}" over table "${table.name}": ${message}`,
        );
    };
    const columns = new Map(table.columns.map((col) => [col.key, col]));
    const getColumn = (key: string) =>
        columns.get(key) ?? fail(`no column "${key}"`);
    const fields = [...model.dimensions, ...model.metrics];
    const namesReading = (key: string) => {
        const names = fields
            .filter((field) => field.column === key)
            .map((field) => field.name ?? field.column);
        return names.length > 0 ? names : fail(`no field reads "${key}"`);
    };
    const nameReading = (key: string, among: LiveModelFieldBase[]): string => {
        const names = among
            .filter((field) => field.column === key)
            .map((field) => field.name ?? field.column);
        return names.length === 1
            ? names[0]
            : fail(`${names.length} fields read "${key}", expected one`);
    };
    const toFieldBase = (field: LiveModelFieldBase) => {
        const col = getColumn(field.column);
        return {
            name: field.name ?? col.key,
            apiName: col.vendorKey,
            column: col.key,
            label: field.label,
            description: field.description,
            filterOperators: col.filterOperators,
            aiHint: field.aiHint,
            sql: col.sql,
            valueLabels: field.valueLabels,
            groups: field.groups,
            onByDefault: field.onByDefault,
        };
    };
    const toAggregation = (
        regroup: LiveColumnRegroup | undefined,
    ): ApiSourceMetricAggregation | undefined =>
        regroup?.aggregation === 'ratio'
            ? {
                  aggregation: 'ratio',
                  numerator: nameReading(regroup.numerator, model.metrics),
                  denominator: nameReading(regroup.denominator, model.metrics),
              }
            : regroup;
    const dimensions = model.dimensions.map(
        (field): LiveDimensionDefinition => {
            const col = getColumn(field.column);
            return compact({
                ...toFieldBase(field),
                type: col.type,
                timeInterval: col.grain
                    ? {
                          base: nameReading(col.grain.column, model.dimensions),
                          grain: col.grain.grain,
                      }
                    : undefined,
            });
        },
    );
    const metrics = model.metrics.map((field): LiveMetricDefinition =>
        compact({
            ...toFieldBase(field),
            type: field.type,
            format: field.format,
            aggregation: toAggregation(getColumn(field.column).regroup),
        }),
    );
    return compact({
        name: model.name,
        table: table.name,
        apiName: table.apiName,
        onByDefault: model.onByDefault,
        label: model.label,
        description: model.description,
        aiHint: model.aiHint,
        maxDimensions: table.maxDimensions,
        maxMetrics: table.maxMetrics,
        dateRange: table.dateRange
            ? {
                  dimension: nameReading(
                      table.dateRange.column,
                      model.dimensions,
                  ),
                  defaultDays: table.dateRange.defaultDays,
              }
            : null,
        incompatible: table.incompatible.map((rule) =>
            compact({
                fields: rule.columns.flatMap(namesReading),
                with: rule.with.flatMap(namesReading),
                reason: rule.reason,
                selectedOnly: rule.selectedOnly,
            }),
        ),
        dimensions,
        metrics,
    });
};

/** What an integration says of a scanned table's model, over its default. */
export type LiveModelNotes = Partial<
    Pick<LiveDefaultModel, 'label' | 'description' | 'aiHint' | 'onByDefault'>
>;

/**
 * What an integration says of a scanned column's field, over its default.
 * The field's name is never its to say: it is the column key.
 */
export type LiveFieldNotes = Partial<
    Pick<
        LiveModelMetric,
        | 'label'
        | 'description'
        | 'aiHint'
        | 'onByDefault'
        | 'groups'
        | 'type'
        | 'format'
    >
>;

export type LiveColumnDescriber = (
    column: LiveCatalogColumn,
    table: LiveCatalogTable,
) => LiveFieldNotes;

export type LiveTableDescriber = (table: LiveCatalogTable) => LiveModelNotes;

/**
 * Default fields for columns of a catalog table: a dimension per column
 * and a metric per value the vendor computes, named by the column key and
 * labelled and described as the catalog has them. A system column starts
 * off. `describe` adds what the integration says of a column.
 */
export const toLiveDefaultFields = (
    table: LiveCatalogTable,
    columns: readonly LiveCatalogColumn[] = table.columns,
    describe?: LiveColumnDescriber,
): { dimensions: LiveModelDimension[]; metrics: LiveModelMetric[] } => {
    const toField = (col: LiveCatalogColumn) => {
        const { type, format, ...notes } = describe?.(col, table) ?? {};
        return {
            field: compact({
                column: col.key,
                label: col.label ?? friendlyName(col.key),
                description: col.description,
                valueLabels: col.options
                    ? Object.fromEntries(
                          col.options.map(({ value, label }) => [value, label]),
                      )
                    : undefined,
                onByDefault: col.system ? false : undefined,
                ...compact(notes),
            }),
            metric: compact({ type: type ?? MetricType.NUMBER, format }),
        };
    };
    return {
        dimensions: columns
            .filter((col) => !col.regroup)
            .map((col) => toField(col).field),
        metrics: columns
            .filter((col) => col.regroup)
            .map(toField)
            .map(({ field, metric }) => ({ ...field, ...metric })),
    };
};

/**
 * A scanned table's default model: named like the table, with its columns'
 * default fields, labelled and described as the catalog has it. The
 * describers add what the integration says of the table and its columns.
 */
export const toLiveDefaultModel = (
    table: LiveCatalogTable,
    describe: { table?: LiveTableDescriber; column?: LiveColumnDescriber } = {},
): LiveDefaultModel => {
    const label = table.label ?? friendlyName(table.name);
    return {
        name: table.name,
        table: table.name,
        label,
        description: table.description ?? label,
        ...compact(describe.table?.(table) ?? {}),
        ...toLiveDefaultFields(table, table.columns, describe.column),
    };
};

/** The explore definitions of default models, each over its catalog table. */
export const buildLiveExploreDefinitions = (
    catalog: Pick<LiveCatalog, 'tables'>,
    models: readonly LiveDefaultModel[],
): LiveExploreDefinition[] =>
    models.map((model) => {
        const table = catalog.tables.find(({ name }) => name === model.table);
        if (!table) {
            throw new Error(
                `Live model "${model.name}" reads table "${model.table}", which the catalog lacks`,
            );
        }
        return buildLiveExploreDefinition(table, model);
    });
