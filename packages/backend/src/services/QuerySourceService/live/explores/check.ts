import {
    MetricType,
    ParameterError,
    ParseError,
    type LightdashModel,
} from '@lightdash/common';
import { parseLightdashModel } from '@lightdash/common/lightdash/loader';
import { parse } from 'yaml';
import {
    type LiveCatalogColumn,
    type LiveCatalogTable,
} from '../catalog/catalog';
import { type LiveIntegrationKind } from '../spec/types';
import {
    formatDialect,
    getYamlDialect,
    isVendorDialect,
    type LiveNativeFields,
} from './dialect';

/**
 * The save check for a live source's stored model YAML. A stored model
 * reads only its catalog table's columns, under the names it had, and on a
 * Reports table each metric over one column agrees with how its column
 * regroups:
 *
 * - `sum` or `count` only over a column that adds up
 * - anything else only over a vendor-only column
 *
 * Any other field is custom SQL the local step runs: it reads columns as
 * `${TABLE}.<column>` and fields as `${field}`. A dimension reads columns
 * and dimensions; a metric of type count, count_distinct, sum, min, max or
 * average aggregates columns and dimensions; a metric of type number,
 * string, date, timestamp or boolean computes from other metrics.
 *
 * A column the catalog dropped stays in the YAML, missing upstream, as long
 * as the file it replaces read it too.
 *
 * A field with `dialect` set to the integration's own language, such as
 * `hogql`, is the vendor's to run as written: it reads what the vendor
 * reads, and only the integration's own check applies.
 */

/** What a field reads: a catalog column, or for a metric, two metrics divided. */
type FieldSource =
    | { kind: 'column'; column: string }
    | { kind: 'ratio'; numerator: string; denominator: string };

type ModelField = {
    name: string;
    role: 'dimension' | 'metric';
    source: FieldSource | null;
    sql: string | undefined;
    metricType?: MetricType;
    /** The language `sql` is in, as the YAML says it; absent for LQL. */
    dialect?: string;
};

const COLUMN_SQL = /^\$\{TABLE\}\.([A-Za-z0-9_]+)$/;
const RATIO_SQL =
    /^\$\{([A-Za-z0-9_]+)\}\s*\/\s*(?:NULLIF\(\s*\$\{([A-Za-z0-9_]+)\}\s*,\s*0\s*\)|\$\{([A-Za-z0-9_]+)\})$/i;

const toSource = (
    sql: string,
    role: ModelField['role'],
): FieldSource | null => {
    const column = COLUMN_SQL.exec(sql.trim());
    if (column) return { kind: 'column', column: column[1] };
    const ratio = role === 'metric' ? RATIO_SQL.exec(sql.trim()) : null;
    return ratio
        ? {
              kind: 'ratio',
              numerator: ratio[1],
              denominator: ratio[2] ?? ratio[3],
          }
        : null;
};

/** A field in the vendor's language reads nothing Lightdash resolves. */
const toField = (field: ModelField): ModelField =>
    isVendorDialect(field) ? { ...field, source: null } : field;

/** Every field of a model with what it reads; null when its SQL is neither form. */
const toFields = (model: LightdashModel): ModelField[] =>
    [
        ...model.dimensions.flatMap((dimension): ModelField[] => [
            {
                name: dimension.name,
                role: 'dimension',
                sql: dimension.sql,
                source: toSource(dimension.sql, 'dimension'),
                dialect: dimension.dialect,
            },
            // A metric on a dimension without SQL of its own reads the
            // dimension's column, in the dimension's language
            ...Object.entries(dimension.metrics ?? {}).map(
                ([name, metric]): ModelField => ({
                    name,
                    role: 'metric',
                    sql: metric.sql ?? dimension.sql,
                    source: toSource(metric.sql ?? dimension.sql, 'metric'),
                    metricType: metric.type,
                    dialect:
                        metric.dialect ??
                        (metric.sql === undefined
                            ? dimension.dialect
                            : undefined),
                }),
            ),
        ]),
        ...Object.entries(model.metrics ?? {}).map(
            ([name, metric]): ModelField => ({
                name,
                role: 'metric',
                sql: metric.sql,
                source: metric.sql ? toSource(metric.sql, 'metric') : null,
                metricType: metric.type,
                dialect: metric.dialect,
            }),
        ),
    ].map(toField);

/**
 * Problems with `dialect`: a field may be LQL or in the integration's own
 * language, which the integration's check accepts.
 */
const getDialectProblems = (
    fields: ModelField[],
    integrationLabel: string,
    nativeFields: LiveNativeFields | undefined,
): string[] =>
    fields.filter(isVendorDialect).flatMap((field): string[] => {
        const label = `${field.role} "${field.name}"`;
        const dialect = getYamlDialect(field);
        if (nativeFields?.dialect !== dialect) {
            return [
                `${label} is in ${formatDialect(dialect)}, but ${integrationLabel} YAML is ${
                    nativeFields ? `lql or ${nativeFields.dialect}` : 'lql only'
                }`,
            ];
        }
        if (!field.sql?.trim()) {
            return [
                `${label} is in ${formatDialect(dialect)}, so it needs sql`,
            ];
        }
        const reason = nativeFields.check?.(field.sql);
        return reason
            ? [`${label} can't run on ${integrationLabel}: ${reason}`]
            : [];
    });

const readColumn = (field: ModelField): string | undefined =>
    field.source?.kind === 'column' ? field.source.column : undefined;

/** The fields whose column the catalog table no longer has, by name. */
export const getMissingUpstreamFields = (
    model: LightdashModel,
    table: LiveCatalogTable,
): string[] => {
    const columns = new Set(table.columns.map(({ key }) => key));
    return toFields(model)
        .filter((field) => {
            const column = readColumn(field);
            return column !== undefined && !columns.has(column);
        })
        .map(({ name }) => name);
};

const ADDITIVE_TYPES: string[] = [MetricType.SUM, MetricType.COUNT];

const describeRegroup = (column: LiveCatalogColumn): string => {
    switch (column.regroup?.aggregation) {
        case 'additive':
            return `column "${column.key}" adds up, so it allows sum or count`;
        case 'ratio':
            return `column "${column.key}" is a ratio of "${column.regroup.numerator}" and "${column.regroup.denominator}", so it allows only type number over the metrics of those two columns, \${a} / \${b}`;
        default:
            return `column "${column.key}" is the vendor's value and doesn't add up, so it allows any type but sum or count`;
    }
};

/** Reports problems: a metric that disagrees with how its column regroups. */
const getRegroupProblems = (
    fields: ModelField[],
    columns: ReadonlyMap<string, LiveCatalogColumn>,
): string[] => {
    const metrics = new Map(
        fields
            .filter(({ role }) => role === 'metric')
            .map((field) => [field.name, field]),
    );
    return [...metrics.values()].flatMap((metric): string[] => {
        const { source } = metric;
        if (source?.kind !== 'column') return [];
        const column = columns.get(source.column);
        if (!column) return [];
        const isAdditiveType = ADDITIVE_TYPES.includes(metric.metricType ?? '');
        const agrees =
            column.regroup?.aggregation === 'additive'
                ? isAdditiveType
                : column.regroup?.aggregation !== 'ratio' && !isAdditiveType;
        return agrees
            ? []
            : [
                  `metric "${metric.name}" is type ${metric.metricType}, but ${describeRegroup(column)}`,
              ];
    });
};

const TABLE_REF = /\$\{\s*TABLE\s*\}\.([A-Za-z0-9_]+)/g;
const REF = /\$\{\s*([A-Za-z0-9_.]+)\s*\}/g;

/** The catalog columns SQL reads as `${TABLE}.<column>`. */
const getTableColumns = (sql: string): string[] => [
    ...new Set([...sql.matchAll(TABLE_REF)].map(([, column]) => column)),
];

/** The fields SQL reads as `${field}`, leaving out `${TABLE}`. */
const getFieldRefs = (sql: string): string[] => [
    ...new Set(
        [...sql.replace(TABLE_REF, '').matchAll(REF)]
            .map(([, name]) => name)
            .filter((name) => name !== 'TABLE'),
    ),
];

const AGGREGATE_TYPES: string[] = [
    MetricType.COUNT,
    MetricType.COUNT_DISTINCT,
    MetricType.SUM,
    MetricType.MIN,
    MetricType.MAX,
    MetricType.AVERAGE,
];

const COMPUTED_TYPES: string[] = [
    MetricType.NUMBER,
    MetricType.STRING,
    MetricType.DATE,
    MetricType.TIMESTAMP,
    MetricType.BOOLEAN,
];

/** Problems with custom SQL: what each kind of field may read, and loops. */
const getCustomSqlProblems = (
    model: LightdashModel,
    fields: ModelField[],
): string[] => {
    // The vendor runs fields in its own language as written
    const custom = fields.filter(
        (field) => field.source?.kind !== 'column' && !isVendorDialect(field),
    );
    const dimensionNames = new Set([
        ...model.dimensions.map(({ name }) => name),
        // A date's coarser grains are fields too
        ...model.dimensions.flatMap((dimension) =>
            Array.isArray(dimension.time_intervals)
                ? dimension.time_intervals.map(
                      (grain) => `${dimension.name}_${grain.toLowerCase()}`,
                  )
                : [],
        ),
    ]);
    const metricNames = new Set(
        fields.filter(({ role }) => role === 'metric').map(({ name }) => name),
    );
    const problems = custom.flatMap((field): string[] => {
        const sql = field.sql ?? '';
        const refs = getFieldRefs(sql);
        const label = `${field.role} "${field.name}"`;
        const unknown = refs
            .filter((ref) => !dimensionNames.has(ref) && !metricNames.has(ref))
            .map((ref) =>
                ref.includes('.')
                    ? `${label} reads "${ref}" from another table, which a live source model can't`
                    : `${label} reads "${ref}", which the model doesn't have`,
            );
        const readsMetric = refs.some((ref) => metricNames.has(ref));
        if (field.role === 'dimension') {
            return [
                ...unknown,
                ...(readsMetric
                    ? [
                          `${label} reads a metric, but a dimension reads only columns and dimensions`,
                      ]
                    : []),
            ];
        }
        const type = field.metricType ?? '';
        if (AGGREGATE_TYPES.includes(type)) {
            return [
                ...unknown,
                ...(readsMetric
                    ? [
                          `${label} is type ${type}, so it aggregates columns and dimensions, not metrics`,
                      ]
                    : []),
            ];
        }
        if (COMPUTED_TYPES.includes(type)) {
            return [
                ...unknown,
                ...(getTableColumns(sql).length > 0
                    ? [
                          `${label} is type ${type}, so it computes from metrics as \${metric}, not from columns`,
                      ]
                    : []),
            ];
        }
        return [
            `${label} is type ${type}, which a live source can't compute; use ${[...AGGREGATE_TYPES, ...COMPUTED_TYPES].join(', ')}`,
        ];
    });
    // A field that reads itself, however indirectly, can't be computed
    const refsOf = new Map(
        custom.map((field) => [field.name, getFieldRefs(field.sql ?? '')]),
    );
    const loops = custom
        .filter((field) => {
            const visit = (name: string, seen: Set<string>): boolean =>
                (refsOf.get(name) ?? []).some(
                    (ref) =>
                        ref === field.name ||
                        (!seen.has(ref) && visit(ref, new Set([...seen, ref]))),
                );
            return visit(field.name, new Set([field.name]));
        })
        .map(({ role, name }) => `${role} "${name}" reads itself`);
    return [...problems, ...loops];
};

const JOIN_ON =
    /^\s*\$\{\s*(\w+)\.(\w+)\s*\}\s*=\s*\$\{\s*(\w+)\.(\w+)\s*\}\s*$/;

/**
 * Problems with joins: each names another model of the live source, by its
 * explore name, and matches a dimension of this model with a field of it,
 * `${this.field} = ${other.field}`, as the local step joins rows.
 */
const getJoinProblems = (
    model: LightdashModel,
    exploreName: string,
    joinable: string[] | undefined,
): string[] =>
    (model.joins ?? []).flatMap((join): string[] => {
        const label = `join "${join.join}"`;
        if (join.join === exploreName)
            return [`${label} joins the model to itself`];
        if (joinable && !joinable.includes(join.join)) {
            return [
                `${label} must name another model of this live source${
                    joinable.length > 0 ? `: ${joinable.join(', ')}` : ''
                }`,
            ];
        }
        if (join.alias !== undefined || join.fields !== undefined) {
            return [`${label} can't have alias or fields on a live source`];
        }
        const match = JOIN_ON.exec(join.sql_on ?? '');
        const sides = match
            ? [
                  { table: match[1], name: match[2] },
                  { table: match[3], name: match[4] },
              ]
            : [];
        const own = sides.find(({ table }) => table === exploreName);
        const other = sides.find(({ table }) => table === join.join);
        if (!own || !other) {
            return [
                `${label} must match a field of each model, as \${${exploreName}.<field>} = \${${join.join}.<field>}`,
            ];
        }
        return model.dimensions.some(({ name }) => name === own.name)
            ? []
            : [`${label} matches "${own.name}", which the model doesn't have`];
    });

const UNSUPPORTED_KEYS = ['explores', 'additional_dimensions'] as const;

/**
 * Parses and checks YAML saved for one model of a live source. Returns the
 * model, or throws a ParameterError listing every problem.
 */
export const checkLiveSourceModelYaml = ({
    yaml,
    exploreName,
    sourceName,
    kind,
    table,
    current,
    joinable,
    integrationLabel = 'This live source',
    nativeFields,
}: {
    yaml: string;
    /** The model's explore name, which saved charts use. */
    exploreName: string;
    /** The live source's name in the project. */
    sourceName: string;
    kind: LiveIntegrationKind;
    /** The catalog table the model reads. */
    table: LiveCatalogTable;
    /** The model the YAML replaces: the stored one, or else the generated one. */
    current: LightdashModel;
    /** The explore names of the source's other models, which joins may name. */
    joinable?: string[];
    /** The integration, as problems name it. */
    integrationLabel?: string;
    /** The integration's own language, when its YAML fields may use it. */
    nativeFields?: LiveNativeFields;
}): LightdashModel => {
    const fail = (problems: string[]): never => {
        throw new ParameterError(
            `This YAML can't be saved: ${problems.join('; ')}`,
        );
    };
    let model: LightdashModel;
    try {
        model = parseLightdashModel(parse(yaml), `${exploreName}.yml`);
    } catch (error) {
        return fail([
            error instanceof ParseError || error instanceof Error
                ? error.message
                : 'it is not valid YAML',
        ]);
    }

    const problems: string[] = [];
    if (model.name !== exploreName) {
        problems.push(
            `the model is named "${model.name}", but it must stay "${exploreName}", which saved charts use`,
        );
    }
    if (model.live_source !== sourceName) {
        problems.push(`live_source must be "${sourceName}"`);
    }
    if (model.sql_from !== table.name) {
        problems.push(`sql_from must be "${table.name}"`);
    }
    UNSUPPORTED_KEYS.forEach((key) => {
        if (model[key] !== undefined) {
            problems.push(`a live source model can't have ${key}`);
        }
    });
    model.dimensions.forEach((dimension) => {
        if (dimension.additional_dimensions !== undefined) {
            problems.push(
                `dimension "${dimension.name}" can't have additional_dimensions in a live source model`,
            );
        }
    });

    const fields = toFields(model);
    const currentFields = toFields(current);
    const columns = new Map(table.columns.map((col) => [col.key, col]));
    const readBefore = new Set(
        currentFields.map(readColumn).filter((col) => col !== undefined),
    );
    problems.push(
        ...getDialectProblems(fields, integrationLabel, nativeFields),
    );
    fields.forEach((field) => {
        if (isVendorDialect(field)) return;
        // A column dropped upstream may stay while the replaced file read it
        getTableColumns(field.sql ?? '').forEach((column) => {
            if (!columns.has(column) && !readBefore.has(column)) {
                problems.push(
                    `${field.role} "${field.name}" reads "${column}", which table "${table.name}" doesn't have`,
                );
            }
        });
    });
    problems.push(...getCustomSqlProblems(model, fields));

    // A field gone while another of its kind reads its column was renamed
    const names = new Set(fields.map(({ name, role }) => `${role}:${name}`));
    currentFields.forEach((before) => {
        const column = readColumn(before);
        if (!column || names.has(`${before.role}:${before.name}`)) return;
        const renamed = fields.find(
            (field) =>
                field.role === before.role && readColumn(field) === column,
        );
        if (renamed) {
            problems.push(
                `${before.role} "${before.name}" is renamed to "${renamed.name}", but field names stay as they are, since saved charts use them`,
            );
        }
    });

    problems.push(...getJoinProblems(model, exploreName, joinable));
    if (kind === 'reports') {
        problems.push(...getRegroupProblems(fields, columns));
    }
    return problems.length > 0 ? fail(problems) : model;
};
