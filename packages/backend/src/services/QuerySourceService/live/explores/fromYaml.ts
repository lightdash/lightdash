import {
    friendlyName,
    type ApiSourceMetricAggregation,
    type DbtColumnLightdashMetric,
    type DimensionType,
    type LightdashModel,
    type LightdashModelDimension,
    type TimeFrames,
} from '@lightdash/common';
import {
    type LiveCatalogColumn,
    type LiveCatalogTable,
} from '../catalog/catalog';
import {
    type LiveDimensionDefinition,
    type LiveExploreDefinition,
    type LiveMetricDefinition,
} from './definition';
import { getRequiredFieldNames } from './fields';

/**
 * The explore definition of a live source model's stored YAML, over its
 * catalog table. The YAML says which fields there are and how they show;
 * the catalog says what each column is and how the vendor reads it:
 *
 * - a field reading `${TABLE}.<column key>` goes to the vendor. A field the
 *   generated model has under the same name, over the same column, keeps
 *   what the generated one knows the YAML doesn't hold (grain labels);
 *   value labels come from the column's options
 * - a ratio metric, `${a} / ${b}` over two metrics, goes to the vendor when
 *   the catalog has a column that is that ratio. Any other field that isn't
 *   a plain column is left out for now
 * - a metric regroups as its column does, never as its `type` says
 * - a field whose column the catalog dropped stays, missing upstream, so
 *   queries using it refuse naming the column
 * - the table's rules (date range, size limits, columns that clash) come
 *   from the catalog, over whichever fields read their columns. The date
 *   every query filters by stays, as generated, when the YAML leaves it out
 */

type YamlField = {
    name: string;
    sql: string;
    label?: string;
    description?: string;
    groups?: string[];
    aiHint?: string;
    hidden?: boolean;
};

type YamlMetric = YamlField & {
    type: LiveMetricDefinition['type'];
    format?: string;
};

const COLUMN_SQL = /^\$\{TABLE\}\.([A-Za-z0-9_]+)$/;
const RATIO_SQL =
    /^\$\{([A-Za-z0-9_]+)\}\s*\/\s*(?:NULLIF\(\s*\$\{([A-Za-z0-9_]+)\}\s*,\s*0\s*\)|\$\{([A-Za-z0-9_]+)\})$/i;

const readColumn = (sql: string): string | undefined =>
    COLUMN_SQL.exec(sql.trim())?.[1];

const readRatio = (
    sql: string,
): { numerator: string; denominator: string } | undefined => {
    const ratio = RATIO_SQL.exec(sql.trim());
    return ratio
        ? { numerator: ratio[1], denominator: ratio[2] ?? ratio[3] }
        : undefined;
};

const toGroups = (
    groups: string | string[] | undefined,
    groupLabel: string | undefined,
): string[] | undefined => {
    if (Array.isArray(groups)) return groups.length > 0 ? groups : undefined;
    if (groups) return [groups];
    return groupLabel ? [groupLabel] : undefined;
};

const toHint = (hint: string | string[] | undefined): string | undefined =>
    Array.isArray(hint) ? hint.join('\n') || undefined : hint || undefined;

const toYamlMetric = (
    name: string,
    metric: DbtColumnLightdashMetric,
    sql: string,
): YamlMetric => ({
    name,
    sql,
    type: metric.type,
    label: metric.label,
    description: metric.description,
    format: typeof metric.format === 'string' ? metric.format : undefined,
    groups: toGroups(metric.groups, metric.group_label),
    aiHint: toHint(metric.ai_hint),
    hidden: metric.hidden,
});

const toYamlDimension = (dimension: LightdashModelDimension): YamlField => ({
    name: dimension.name,
    sql: dimension.sql,
    label: dimension.label,
    description: dimension.description,
    groups: toGroups(dimension.groups, dimension.group_label),
    aiHint: toHint(dimension.ai_hint),
    hidden: dimension.hidden,
});

/** The coarser grains a date dimension lists, as Lightdash names them. */
const toTimeIntervals = (dimension: LightdashModelDimension): TimeFrames[] =>
    Array.isArray(dimension.time_intervals)
        ? dimension.time_intervals.map(
              (grain) => grain.toUpperCase() as TimeFrames,
          )
        : [];

/** Leaves out absent values, so a definition holds only what is set. */
const compact = <T extends object>(value: T): T =>
    Object.fromEntries(
        Object.entries(value).filter(([, nested]) => nested !== undefined),
    ) as T;

export const buildStoredLiveExploreDefinition = ({
    model,
    table,
    generated,
}: {
    /** The stored model, already checked against the catalog when saved. */
    model: LightdashModel;
    table: LiveCatalogTable;
    /** The generated definition of the same model, before edits. */
    generated: LiveExploreDefinition;
}): LiveExploreDefinition => {
    const columns = new Map(table.columns.map((col) => [col.key, col]));
    const generatedDimensions = new Map(
        generated.dimensions.map((field) => [field.name, field]),
    );
    const generatedMetrics = new Map(
        generated.metrics.map((field) => [field.name, field]),
    );
    const valueLabels = (col: LiveCatalogColumn | undefined) =>
        col?.options
            ? Object.fromEntries(
                  col.options.map(({ value, label }) => [value, label]),
              )
            : undefined;

    /** What a field over a catalog column (or one the catalog dropped) reads. */
    const toVendorField = <F extends YamlField>(
        field: F,
        key: string,
        fallback: LiveDimensionDefinition | LiveMetricDefinition | undefined,
    ) => {
        const col = columns.get(key);
        const same = fallback?.column === key ? fallback : undefined;
        return compact({
            name: field.name,
            apiName: col?.vendorKey ?? same?.apiName ?? key,
            column: key,
            label: field.label ?? same?.label ?? friendlyName(field.name),
            description: field.description ?? same?.description,
            filterOperators: col?.filterOperators ?? [],
            sql: col?.sql ?? (col ? undefined : same?.sql),
            aiHint: field.aiHint,
            valueLabels: valueLabels(col) ?? same?.valueLabels,
            groups: field.groups,
            hidden: field.hidden || undefined,
            missingUpstream: col ? undefined : key,
        });
    };

    // Dimensions, each date followed by the coarser grains it lists
    const listed = model.dimensions.flatMap(
        (dimension): LiveDimensionDefinition[] => {
            const key = readColumn(dimension.sql);
            if (key === undefined) return [];
            const col = columns.get(key);
            const base: LiveDimensionDefinition = {
                ...toVendorField(
                    toYamlDimension(dimension),
                    key,
                    generatedDimensions.get(dimension.name),
                ),
                type: col?.type ?? (dimension.type as DimensionType),
            };
            const grains = toTimeIntervals(dimension).flatMap(
                (grain): LiveDimensionDefinition[] => {
                    const grainColumn = table.columns.find(
                        (each) =>
                            each.grain?.column === key &&
                            each.grain.grain === grain,
                    );
                    if (!grainColumn) return [];
                    const name = `${dimension.name}_${grain.toLowerCase()}`;
                    const same = generatedDimensions.get(name);
                    const isSame = same?.column === grainColumn.key;
                    return [
                        {
                            ...toVendorField(
                                {
                                    name,
                                    sql: '',
                                    label: isSame
                                        ? same.label
                                        : `${base.label} ${friendlyName(grain.toLowerCase())}`,
                                    // The YAML has no place for a grain's own hint
                                    aiHint: isSame ? same.aiHint : undefined,
                                    hidden: base.hidden,
                                },
                                grainColumn.key,
                                same,
                            ),
                            type: grainColumn.type,
                        },
                    ];
                },
            );
            return [base, ...grains];
        },
    );
    // A grain column's field is a time interval of the field reading its
    // date, which may be itself: a date that is its own day
    const dimensions = listed.map((dimension): LiveDimensionDefinition => {
        const grain =
            dimension.column === undefined
                ? undefined
                : columns.get(dimension.column)?.grain;
        if (!grain) return dimension;
        const preferred = generatedDimensions.get(dimension.name)?.timeInterval
            ?.base;
        const bases = listed
            .filter(({ column }) => column === grain.column)
            .map(({ name }) => name);
        const base =
            bases.find((name) => name === preferred) ??
            bases.find((name) => dimension.name.startsWith(`${name}_`)) ??
            bases[0];
        return base === undefined
            ? dimension
            : { ...dimension, timeInterval: { base, grain: grain.grain } };
    });

    const yamlMetrics: YamlMetric[] = [
        ...model.dimensions.flatMap((dimension) =>
            Object.entries(dimension.metrics ?? {}).map(([name, metric]) =>
                toYamlMetric(name, metric, metric.sql ?? dimension.sql),
            ),
        ),
        ...Object.entries(model.metrics ?? {}).map(([name, metric]) =>
            toYamlMetric(name, metric, metric.sql ?? ''),
        ),
    ];
    const columnOf = new Map(
        yamlMetrics.flatMap((metric) => {
            const key = readColumn(metric.sql);
            return key === undefined ? [] : [[metric.name, key] as const];
        }),
    );
    /** The vendor column of a ratio over two metrics, if the catalog has one. */
    const findRatioColumn = (ratio: {
        numerator: string;
        denominator: string;
    }) =>
        table.columns.find(
            ({ regroup }) =>
                regroup?.aggregation === 'ratio' &&
                regroup.numerator === columnOf.get(ratio.numerator) &&
                regroup.denominator === columnOf.get(ratio.denominator),
        );
    /** The first metric reading a column: any one gives the vendor's values. */
    const metricReading = (key: string): string | undefined =>
        yamlMetrics.find((metric) => columnOf.get(metric.name) === key)?.name;
    // The catalog decides how a metric regroups, never its type
    const toRegroup = (
        col: LiveCatalogColumn | undefined,
    ): ApiSourceMetricAggregation | undefined => {
        if (col?.regroup?.aggregation !== 'ratio') return col?.regroup;
        const numerator = metricReading(col.regroup.numerator);
        const denominator = metricReading(col.regroup.denominator);
        return numerator && denominator
            ? { aggregation: 'ratio', numerator, denominator }
            : { aggregation: 'non_additive' };
    };

    const vendorMetrics = yamlMetrics.flatMap(
        (metric): LiveMetricDefinition[] => {
            const ratio = readRatio(metric.sql);
            const key = ratio
                ? findRatioColumn(ratio)?.key
                : readColumn(metric.sql);
            // Not a vendor column: computed in the composer step, later
            if (key === undefined) return [];
            const col = columns.get(key);
            return [
                compact({
                    ...toVendorField(
                        metric,
                        key,
                        generatedMetrics.get(metric.name),
                    ),
                    type: metric.type,
                    format: metric.format,
                    aggregation: ratio
                        ? {
                              aggregation: 'ratio' as const,
                              numerator: ratio.numerator,
                              denominator: ratio.denominator,
                          }
                        : toRegroup(col),
                }),
            ];
        },
    );

    // The date every query filters by stays, even when the YAML leaves it out
    const names = new Set(dimensions.map(({ name }) => name));
    const required = getRequiredFieldNames(generated)
        .filter((name) => !names.has(name))
        .flatMap((name) => generatedDimensions.get(name) ?? []);

    // The vendor answers each column once, so a field the generated model
    // lacks can't read a column another field reads; it waits for the
    // composer step
    const isGenerated = (
        field: LiveDimensionDefinition | LiveMetricDefinition,
    ) =>
        [...generated.dimensions, ...generated.metrics].some(
            ({ name, column }) =>
                name === field.name && column === field.column,
        );
    const claimed = new Set(
        [...dimensions, ...required, ...vendorMetrics]
            .filter(isGenerated)
            .map(({ column }) => column),
    );
    const isOwnColumn = (
        field: LiveDimensionDefinition | LiveMetricDefinition,
    ) => {
        if (isGenerated(field)) return true;
        if (claimed.has(field.column)) return false;
        claimed.add(field.column);
        return true;
    };
    const allDimensions = [...dimensions, ...required].filter(isOwnColumn);
    const metrics = vendorMetrics.filter(isOwnColumn);

    const fields = [...allDimensions, ...metrics].filter(
        ({ missingUpstream }) => missingUpstream === undefined,
    );
    const namesReading = (key: string) =>
        fields.filter((field) => field.column === key).map(({ name }) => name);
    const dateDimension = table.dateRange
        ? (namesReading(table.dateRange.column).find(
              (name) => name === generated.dateRange?.dimension,
          ) ?? namesReading(table.dateRange.column)[0])
        : undefined;

    return compact({
        ...generated,
        label: model.label ?? generated.label,
        description: model.description ?? generated.description,
        aiHint: undefined,
        maxDimensions: table.maxDimensions,
        maxMetrics: table.maxMetrics,
        dateRange:
            table.dateRange && dateDimension
                ? {
                      dimension: dateDimension,
                      defaultDays: table.dateRange.defaultDays,
                  }
                : null,
        incompatible: table.incompatible
            .map((rule) =>
                compact({
                    fields: rule.columns.flatMap(namesReading),
                    with: rule.with.flatMap(namesReading),
                    reason: rule.reason,
                    selectedOnly: rule.selectedOnly,
                }),
            )
            .filter((rule) => rule.fields.length > 0 && rule.with.length > 0),
        dimensions: allDimensions,
        metrics,
    });
};

/** The explore hints of a stored model, in order. */
export const getStoredLiveModelHints = (model: LightdashModel): string[] => {
    const hint = model.ai_hint;
    if (Array.isArray(hint)) return hint.filter(Boolean);
    return hint ? [hint] : [];
};
