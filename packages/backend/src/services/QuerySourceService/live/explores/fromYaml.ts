import {
    friendlyName,
    MetricType,
    type ApiSourceMetricAggregation,
    type DimensionType,
    type LightdashModel,
    type LightdashModelDimension,
    type LightdashModelMetric,
    type TimeFrames,
} from '@lightdash/common';
import {
    type LiveCatalogColumn,
    type LiveCatalogTable,
} from '../catalog/catalog';
import { type LiveIntegrationKind } from '../spec/types';
import {
    type LiveDimensionDefinition,
    type LiveExploreDefinition,
    type LiveMetricDefinition,
} from './definition';
import {
    getYamlDialect,
    isVendorDialect,
    type LiveNativeFields,
} from './dialect';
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
 *   the catalog has a column that is that ratio
 * - any other field, and a second field over a column another field reads,
 *   is local: the local step computes it from the fields it names.
 *   A column it reads through `${TABLE}` is read through the field over
 *   it, the generated one, hidden, when the YAML has none
 * - a metric regroups as its column does, never as its `type` says
 * - a field whose column the catalog dropped stays, missing upstream, so
 *   queries using it refuse naming the column
 * - the table's rules (date range, size limits, columns that clash) come
 *   from the catalog, over whichever fields read their columns. The date
 *   every query filters by stays, as generated, when the YAML leaves it out
 * - a field in the integration's own language (`dialect: hogql`) goes to
 *   the vendor as written, and never to the local step; one in any other
 *   language is left out (the save check refuses it)
 */

type YamlField = {
    name: string;
    sql: string;
    label?: string;
    description?: string;
    groups?: string[];
    aiHint?: string;
    hidden?: boolean;
    dialect?: string;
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
    metric: LightdashModelMetric,
    sql: string,
    dialect: string | undefined,
): YamlMetric => ({
    name,
    sql,
    dialect,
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
    dialect: dimension.dialect,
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

/** Metric types the local step aggregates from the rows' values. */
const AGGREGATE_TYPES: string[] = [
    MetricType.COUNT,
    MetricType.COUNT_DISTINCT,
    MetricType.SUM,
    MetricType.MIN,
    MetricType.MAX,
    MetricType.AVERAGE,
];

/** Metric types the local step computes from other metrics' values. */
const COMPUTED_TYPES: string[] = [
    MetricType.NUMBER,
    MetricType.STRING,
    MetricType.DATE,
    MetricType.TIMESTAMP,
    MetricType.BOOLEAN,
];

const TABLE_REF = /\$\{\s*TABLE\s*\}\.([A-Za-z0-9_]+)/g;
const FIELD_REF = /\$\{\s*([A-Za-z0-9_]+)\s*\}/g;

/** The field names a local field's SQL references. */
export const getLocalReferences = (sql: string): string[] => [
    ...new Set([...sql.matchAll(FIELD_REF)].map(([, name]) => name)),
];

/**
 * The fields of a stored model the local step computes: fields that
 * aren't one vendor column, and fields over a column another field reads.
 * Their SQL reads columns through the vendor fields over them; a field
 * whose SQL names a field the explore lacks, or a type the local step
 * can't compute, is left out (the save check refuses both).
 */
const buildLocalFields = ({
    model,
    yamlMetrics,
    columns,
    generated,
    vendorDimensions,
    vendorMetrics,
}: {
    model: LightdashModel;
    yamlMetrics: YamlMetric[];
    columns: ReadonlyMap<string, LiveCatalogColumn>;
    generated: LiveExploreDefinition;
    vendorDimensions: LiveDimensionDefinition[];
    vendorMetrics: LiveMetricDefinition[];
}): {
    dimensions: LiveDimensionDefinition[];
    metrics: LiveMetricDefinition[];
} => {
    const vendorNames = new Set(
        [...vendorDimensions, ...vendorMetrics].map(({ name }) => name),
    );
    const dimensionCandidates = model.dimensions.filter(
        (dimension) => !vendorNames.has(dimension.name),
    );
    const metricCandidates = yamlMetrics.filter(
        (metric) =>
            !vendorNames.has(metric.name) &&
            (AGGREGATE_TYPES.includes(metric.type) ||
                COMPUTED_TYPES.includes(metric.type)),
    );
    const taken = new Set([
        ...vendorNames,
        ...dimensionCandidates.map(({ name }) => name),
        ...metricCandidates.map(({ name }) => name),
    ]);

    // A column the local SQL reads, through a field over it: one the
    // YAML has, or else the generated one, hidden
    const helpers: (LiveDimensionDefinition | LiveMetricDefinition)[] = [];
    const helperDimensions: LiveDimensionDefinition[] = [];
    const helperMetrics: LiveMetricDefinition[] = [];
    const fieldReading = (
        key: string,
    ): { name: string } | { missing: string } | null => {
        const existing =
            vendorDimensions.find(
                ({ column, timeInterval }) => column === key && !timeInterval,
            ) ??
            vendorMetrics.find(({ column }) => column === key) ??
            helpers.find(({ column }) => column === key);
        if (existing) {
            return existing.missingUpstream !== undefined
                ? { missing: key }
                : { name: existing.name };
        }
        if (!columns.has(key)) return { missing: key };
        const generatedDimension = generated.dimensions.find(
            ({ column, timeInterval }) => column === key && !timeInterval,
        );
        const generatedMetric = generated.metrics.find(
            ({ column }) => column === key,
        );
        const helper = generatedDimension ?? generatedMetric;
        if (!helper || taken.has(helper.name)) return null;
        taken.add(helper.name);
        helpers.push(helper);
        if (generatedDimension) {
            helperDimensions.push({ ...generatedDimension, hidden: true });
        } else if (generatedMetric) {
            helperMetrics.push({ ...generatedMetric, hidden: true });
        }
        return { name: helper.name };
    };
    /** The SQL over fields, or why it can't read its columns. */
    const toFieldSql = (
        sql: string,
    ): { sql: string; missingUpstream?: string } | null => {
        let missingUpstream: string | undefined;
        let unreadable = false;
        const rewritten = sql.replace(TABLE_REF, (whole, key: string) => {
            const reading = fieldReading(key);
            if (reading === null) {
                unreadable = true;
                return whole;
            }
            if ('missing' in reading) {
                missingUpstream = missingUpstream ?? reading.missing;
                return whole;
            }
            return `\${${reading.name}}`;
        });
        if (unreadable) return null;
        return missingUpstream === undefined
            ? { sql: rewritten }
            : { sql: rewritten, missingUpstream };
    };
    const toLocal = <F extends YamlField>(field: F) => {
        const fieldSql = toFieldSql(field.sql);
        if (!fieldSql) return null;
        return compact({
            name: field.name,
            apiName: field.name,
            label: field.label ?? friendlyName(field.name),
            description: field.description,
            filterOperators: [],
            aiHint: field.aiHint,
            groups: field.groups,
            hidden: field.hidden || undefined,
            missingUpstream: fieldSql.missingUpstream,
            local: { sql: fieldSql.sql },
        });
    };
    const dimensions = dimensionCandidates.flatMap(
        (dimension): LiveDimensionDefinition[] => {
            const field = toLocal(toYamlDimension(dimension));
            return field
                ? [
                      {
                          ...field,
                          type: (dimension.type ?? 'string') as DimensionType,
                      },
                  ]
                : [];
        },
    );
    const metrics = metricCandidates.flatMap(
        (metric): LiveMetricDefinition[] => {
            const field = toLocal(metric);
            return field
                ? [
                      compact({
                          ...field,
                          type: metric.type,
                          format: metric.format,
                      }),
                  ]
                : [];
        },
    );

    // Leaves out fields naming a field the explore lacks, and the fields
    // naming those, until every reference resolves
    const resolve = (
        kept: (LiveDimensionDefinition | LiveMetricDefinition)[],
    ): Set<string> => {
        const names = new Set([
            ...vendorNames,
            ...helpers.map(({ name }) => name),
            ...kept.map(({ name }) => name),
        ]);
        const next = kept.filter(({ local: field }) =>
            getLocalReferences(field?.sql ?? '').every((name) =>
                names.has(name),
            ),
        );
        return next.length === kept.length
            ? new Set(next.map(({ name }) => name))
            : resolve(next);
    };
    const resolved = resolve([...dimensions, ...metrics]);
    // A local field over a field missing upstream is missing too
    const missingOf = new Map<string, string>(
        [...vendorDimensions, ...vendorMetrics, ...dimensions, ...metrics]
            .filter(({ missingUpstream }) => missingUpstream !== undefined)
            .map(({ name, missingUpstream }) => [name, missingUpstream!]),
    );
    const withMissing = <
        F extends LiveDimensionDefinition | LiveMetricDefinition,
    >(
        field: F,
        seen = new Set<string>(),
    ): string | undefined => {
        if (missingOf.has(field.name)) return missingOf.get(field.name);
        if (!field.local || seen.has(field.name)) return undefined;
        seen.add(field.name);
        return getLocalReferences(field.local.sql)
            .map((name) => {
                const referenced = [...dimensions, ...metrics].find(
                    (each) => each.name === name,
                );
                return referenced
                    ? withMissing(referenced, seen)
                    : missingOf.get(name);
            })
            .find((missing) => missing !== undefined);
    };
    const finish = <F extends LiveDimensionDefinition | LiveMetricDefinition>(
        fields: F[],
    ): F[] =>
        fields
            .filter(({ name }) => resolved.has(name))
            .map((field) => {
                const missingUpstream = withMissing(field);
                return missingUpstream === undefined
                    ? field
                    : { ...field, missingUpstream };
            });
    return {
        dimensions: [...helperDimensions, ...finish(dimensions)],
        metrics: [...helperMetrics, ...finish(metrics)],
    };
};

/**
 * A field the vendor computes from an expression in its own language: the
 * request reads it as written (`sql`), or as the field's API name.
 */
const toNativeField = <F extends YamlField>(
    field: F,
    nativeFields: LiveNativeFields,
) =>
    compact({
        name: field.name,
        apiName: nativeFields.as === 'apiName' ? field.sql.trim() : field.name,
        label: field.label ?? friendlyName(field.name),
        description: field.description,
        filterOperators: [],
        sql: nativeFields.as === 'sql' ? field.sql : undefined,
        aiHint: field.aiHint,
        groups: field.groups,
        hidden: field.hidden || undefined,
        dialect: nativeFields.dialect,
    });

export const buildStoredLiveExploreDefinition = ({
    model: storedModel,
    kind,
    table,
    generated,
    nativeFields,
}: {
    /** The stored model, already checked against the catalog when saved. */
    model: LightdashModel;
    /** How the vendor answers: a Records metric is computed from records. */
    kind: LiveIntegrationKind;
    table: LiveCatalogTable;
    /** The generated definition of the same model, before edits. */
    generated: LiveExploreDefinition;
    /** The integration's own language, when its YAML fields may use it. */
    nativeFields?: LiveNativeFields;
}): LiveExploreDefinition => {
    const isNative = (field: { dialect?: string }) =>
        nativeFields !== undefined &&
        getYamlDialect(field) === nativeFields.dialect;
    // Everything below reads LQL fields; the vendor's own come last
    const model: LightdashModel = {
        ...storedModel,
        dimensions: storedModel.dimensions.filter(
            (dimension) => !isVendorDialect(dimension),
        ),
    };
    const nativeDimensions: LiveDimensionDefinition[] = nativeFields
        ? storedModel.dimensions.filter(isNative).map((dimension) => ({
              ...toNativeField(toYamlDimension(dimension), nativeFields),
              type: dimension.type as DimensionType,
          }))
        : [];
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

    const allMetrics: YamlMetric[] = [
        ...storedModel.dimensions.flatMap((dimension) =>
            Object.entries(dimension.metrics ?? {}).map(([name, metric]) =>
                // Without SQL of its own, a metric reads the dimension's
                toYamlMetric(
                    name,
                    metric,
                    metric.sql ?? dimension.sql,
                    metric.dialect ??
                        (metric.sql === undefined
                            ? dimension.dialect
                            : undefined),
                ),
            ),
        ),
        ...Object.entries(model.metrics ?? {}).map(([name, metric]) =>
            toYamlMetric(name, metric, metric.sql ?? '', metric.dialect),
        ),
    ];
    const yamlMetrics = allMetrics.filter((metric) => !isVendorDialect(metric));
    const nativeMetrics: LiveMetricDefinition[] = nativeFields
        ? allMetrics.filter(isNative).map((metric) =>
              compact({
                  ...toNativeField(metric, nativeFields),
                  type: metric.type,
                  format: metric.format,
              }),
          )
        : [];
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
            // Not a vendor column: computed in the local step, later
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
    // local step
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
        // A Records metric of a SQL function reads its column's records,
        // as the dimension over it does: the local step aggregates them
        if (
            kind === 'records' &&
            'type' in field &&
            AGGREGATE_TYPES.includes(field.type)
        ) {
            return true;
        }
        if (claimed.has(field.column)) return false;
        claimed.add(field.column);
        return true;
    };
    const vendorDimensions = [
        ...[...dimensions, ...required].filter(isOwnColumn),
        ...nativeDimensions,
    ];
    const ownMetrics = [...vendorMetrics.filter(isOwnColumn), ...nativeMetrics];
    const local = buildLocalFields({
        model,
        yamlMetrics,
        columns,
        generated,
        vendorDimensions,
        vendorMetrics: ownMetrics,
    });
    const allDimensions = [...vendorDimensions, ...local.dimensions];
    const metrics = [...ownMetrics, ...local.metrics];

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
