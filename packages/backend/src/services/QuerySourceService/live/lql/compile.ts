import {
    CustomDimensionType,
    DimensionType,
    FilterOperator,
    getCustomMetricType,
    getDimensions,
    getItemId,
    getMetrics,
    isAndFilterGroup,
    isFilterRule,
    MetricType,
    timeFrameConfigs,
    TimeFrames,
    type AdditionalMetric,
    type CompiledDimension,
    type CompiledMetric,
    type CustomSqlDimension,
    type Explore,
    type FilterGroup,
    type FilterGroupItem,
    type FilterRule,
    type MetricQuery,
    type SortField,
} from '@lightdash/common';
import { findLqlField, getLqlFields, type LqlFields } from './fields';
import {
    getLqlLiteral,
    LqlUnsupportedError,
    type LqlColumnRef,
    type LqlExpression,
    type LqlFunction,
    type LqlSelect,
} from './tree';

/** The schema SQL reads live source tables from: `SELECT ... FROM live.<table>`. */
export const LIVE_SQL_SCHEMA = 'live';

/** The ad-hoc metric `COUNT(*)` compiles to before it reads as the table's Count. */
export const LQL_ROW_COUNT_METRIC = 'lql_row_count';

type Field =
    | { kind: 'dimension'; field: CompiledDimension }
    | { kind: 'metric'; field: CompiledMetric };

/** A column of the result: the field it reads, and the name SQL gave it. */
type Column = { fieldId: string; kind: Field['kind']; name: string };

type Context = {
    explore: Explore;
    /** Visible fields of the explore, by lower-cased field id. */
    fields: Map<string, Field>;
    /** The same fields by the names SQL may call them. */
    names: LqlFields;
    /** Names a column reference may qualify itself with. */
    tableNames: Set<string>;
    additionalMetrics: AdditionalMetric[];
    customDimensions: CustomSqlDimension[];
    nextFilterId: () => string;
    /** Set on a Reports table, whose rows are the vendor's totals at the GROUP BY grain. */
    reports: LqlReports | undefined;
};

/**
 * A Reports table in SQL: GROUP BY sets the grain the vendor is asked for,
 * so each group is one of the vendor's rows and a bare column is its value
 * at that grain. SUM, MIN and MAX over an additive column read that same
 * value (the regroup step sums it when the vendor can't serve the grain
 * itself); any other aggregate would combine values that don't combine.
 */
export type LqlReports = {
    isAdditive: (metric: CompiledMetric) => boolean;
    /** The first day of the vendor's own week columns; null when its settings decide. */
    weekStart: 'monday' | 'sunday' | null;
};

/** Aggregates a Reports table runs: one value per group, so each is the column itself. */
const REPORTS_AGGREGATES = new Set(['sum']);

const MIN_MAX: Record<string, string> = { min: 'smallest', max: 'largest' };

const refuse = (message: string): never => {
    throw new LqlUnsupportedError(message);
};

/** DuckDB's date part names, as the explore's time frame dimensions. */
const DATE_TRUNC_FRAMES: Record<string, TimeFrames> = {
    year: TimeFrames.YEAR,
    quarter: TimeFrames.QUARTER,
    month: TimeFrames.MONTH,
    week: TimeFrames.WEEK,
    day: TimeFrames.DAY,
    hour: TimeFrames.HOUR,
    minute: TimeFrames.MINUTE,
};

const DATE_PART_FRAMES: Record<string, TimeFrames> = {
    year: TimeFrames.YEAR_NUM,
    quarter: TimeFrames.QUARTER_NUM,
    month: TimeFrames.MONTH_NUM,
    day: TimeFrames.DAY_OF_MONTH_NUM,
    hour: TimeFrames.HOUR_OF_DAY_NUM,
};

/** Aggregates over one dimension column, as the metric type they compute. */
const DIMENSION_AGGREGATES: Record<string, MetricType> = {
    sum: MetricType.SUM,
    min: MetricType.MIN,
    max: MetricType.MAX,
    avg: MetricType.AVERAGE,
    count: MetricType.COUNT,
    median: MetricType.MEDIAN,
};

/** Aggregates over a metric column read as the metric itself, at the query's grain. */
const METRIC_PASSTHROUGH = new Set(['sum', 'min', 'max', 'avg']);

const getFields = (explore: Explore): Map<string, Field> =>
    new Map<string, Field>([
        ...getDimensions(explore)
            .filter(({ hidden }) => !hidden)
            .map((field): [string, Field] => [
                getItemId(field).toLowerCase(),
                { kind: 'dimension', field },
            ]),
        ...getMetrics(explore)
            .filter(({ hidden }) => !hidden)
            .map((field): [string, Field] => [
                getItemId(field).toLowerCase(),
                { kind: 'metric', field },
            ]),
    ]);

const getFieldId = ({ field }: Field) => getItemId(field);

/** A column reference as the field it reads, by plain name or field id: `col`, `t.col` or `live.t.col`. */
const resolveColumn = (ctx: Context, ref: LqlColumnRef): Field => {
    const names = ref.column_names;
    const column = names[names.length - 1];
    const qualifier = names.slice(0, -1).map((name) => name.toLowerCase());
    const isOwnTable =
        qualifier.length === 0 ||
        (qualifier.length === 1 && ctx.tableNames.has(qualifier[0])) ||
        (qualifier.length === 2 &&
            qualifier[0] === LIVE_SQL_SCHEMA &&
            qualifier[1] === ctx.explore.name.toLowerCase());
    if (!isOwnTable) {
        return refuse(
            `"${names.join('.')}" doesn't name a column of ${ctx.explore.label}`,
        );
    }
    const field = findLqlField(ctx.names, column);
    return (
        (field && ctx.fields.get(getItemId(field).toLowerCase())) ??
        refuse(`"${column}" isn't a column of ${ctx.explore.label}`)
    );
};

/** How a message names an expression it can't run. */
const describe = (node: LqlExpression): string => {
    switch (node.class) {
        case 'COLUMN_REF':
            return node.column_names.join('.');
        case 'FUNCTION':
            return node.is_operator
                ? `the ${node.function_name} operator`
                : `${node.function_name.toUpperCase()}()`;
        case 'CASE':
            return 'CASE';
        case 'CAST':
            return 'CAST';
        case 'CONSTANT':
            return 'a constant';
        default:
            return node.type.toLowerCase().replace(/_/g, ' ');
    }
};

const isCountStar = (node: LqlFunction) =>
    !node.distinct &&
    ((node.function_name === 'count_star' && node.children.length === 0) ||
        (node.function_name === 'count' &&
            node.children.length === 1 &&
            node.children[0].class === 'CONSTANT' &&
            !node.children[0].value.is_null));

const addRowCount = (ctx: Context): Column => {
    const metric: AdditionalMetric = {
        name: LQL_ROW_COUNT_METRIC,
        table: ctx.explore.baseTable,
        sql: '*',
        type: MetricType.COUNT,
    };
    const fieldId = getItemId(metric);
    if (!ctx.additionalMetrics.some((each) => getItemId(each) === fieldId)) {
        ctx.additionalMetrics.push(metric);
    }
    return { fieldId, kind: 'metric', name: 'count' };
};

/** An aggregate over one dimension column, as an ad-hoc metric of the explore. */
const addDimensionAggregate = (
    ctx: Context,
    node: LqlFunction,
    dimension: CompiledDimension,
): Column => {
    const name = node.function_name.toLowerCase();
    const type = node.distinct
        ? MetricType.COUNT_DISTINCT
        : DIMENSION_AGGREGATES[name];
    if (node.distinct && name !== 'count') {
        return refuse(`${name.toUpperCase()}(DISTINCT ...) isn't supported`);
    }
    if (!getCustomMetricType(dimension.type as DimensionType).includes(type)) {
        return refuse(
            `${name.toUpperCase()}(${dimension.name}) isn't defined for a ${dimension.type} column`,
        );
    }
    const metric: AdditionalMetric = {
        name: `${dimension.name}_lql_${type}`,
        table: dimension.table,
        sql: `\${${dimension.table}.${dimension.name}}`,
        type,
        baseDimensionName: dimension.name,
    };
    const fieldId = getItemId(metric);
    if (!ctx.additionalMetrics.some((each) => getItemId(each) === fieldId)) {
        ctx.additionalMetrics.push(metric);
    }
    return { fieldId, kind: 'metric', name };
};

/** `date_trunc('month', col)` or `date_part('year', col)`: the explore's time frame of `col`. */
const resolveDatePart = (ctx: Context, node: LqlFunction): Column | null => {
    const name = node.function_name.toLowerCase();
    const frames =
        // eslint-disable-next-line no-nested-ternary
        name === 'date_trunc'
            ? DATE_TRUNC_FRAMES
            : name === 'date_part'
              ? DATE_PART_FRAMES
              : null;
    if (!frames || node.children.length !== 2) return null;
    const [partNode, source] = node.children;
    const part = getLqlLiteral(partNode);
    if (typeof part !== 'string' || source.class !== 'COLUMN_REF') return null;
    const frame = frames[part.toLowerCase()];
    if (!frame) {
        return refuse(
            `${name.toUpperCase()}('${part}', ...) isn't supported on live tables. Select the field's own ${part} column instead`,
        );
    }
    const resolved = resolveColumn(ctx, source);
    const { field } = resolved;
    if (
        resolved.kind !== 'dimension' ||
        (field.type !== DimensionType.DATE &&
            field.type !== DimensionType.TIMESTAMP)
    ) {
        return refuse(
            `${name.toUpperCase()}() reads a date or timestamp, and ${getFieldId(resolved)} isn't one`,
        );
    }
    if (
        field.type === DimensionType.DATE &&
        [
            TimeFrames.HOUR,
            TimeFrames.MINUTE,
            TimeFrames.HOUR_OF_DAY_NUM,
        ].includes(frame)
    ) {
        return refuse(`${getFieldId(resolved)} is a date, with no time of day`);
    }
    const base = resolved.field.timeIntervalBaseDimensionName ?? field.name;
    const match = [...ctx.fields.values()].find(
        (each) =>
            each.kind === 'dimension' &&
            each.field.table === field.table &&
            each.field.timeIntervalBaseDimensionName === base &&
            each.field.timeInterval === frame,
    );
    // DuckDB's weeks start on Monday: a week is the vendor's own only when
    // its weeks start then too, and is never computed here
    if (frame === TimeFrames.WEEK) {
        if (!match) {
            return refuse(
                `${ctx.explore.label} has no week column to read DATE_TRUNC('week', ...) from`,
            );
        }
        if (ctx.reports?.weekStart !== 'monday') {
            return refuse(
                `${ctx.explore.label}'s weeks may not start on Monday, as DATE_TRUNC('week', ...) does. Select ${getFieldId(match)} for its own weeks`,
            );
        }
    }
    if (match) return { fieldId: getFieldId(match), kind: 'dimension', name };
    // No time frame of its own: a custom dimension, as the model compiler writes one
    const config = timeFrameConfigs[frame];
    const dimension: CustomSqlDimension = {
        id: `${field.table}_${field.name}_lql_${frame.toLowerCase()}`,
        name: `${field.name}_lql_${frame.toLowerCase()}`,
        table: field.table,
        type: CustomDimensionType.SQL,
        sql: config.getSql(
            ctx.explore.targetDatabase,
            frame,
            `\${${field.table}.${field.name}}`,
            field.type,
        ),
        dimensionType: config.getDimensionType(field.type),
    };
    if (!ctx.customDimensions.some(({ id }) => id === dimension.id)) {
        ctx.customDimensions.push(dimension);
    }
    return { fieldId: dimension.id, kind: 'dimension', name };
};

/** An aggregate on a Reports table, as the vendor column it reads; null when it isn't one. */
const resolveReportsAggregate = (
    ctx: Context,
    reports: LqlReports,
    node: LqlFunction,
): Column | null => {
    const { label } = ctx.explore;
    if (isCountStar(node)) {
        return refuse(
            `COUNT(*) has no rows to count on ${label}: each row is the vendor's total at the GROUP BY grain. Select one of its columns, such as a count the vendor reports`,
        );
    }
    const name = node.function_name.toLowerCase();
    if (!(name in DIMENSION_AGGREGATES) || node.children.length !== 1) {
        return null;
    }
    const [argument] = node.children;
    const expression = (column: string) =>
        `${name.toUpperCase()}(${node.distinct ? 'DISTINCT ' : ''}${column})`;
    if (argument.class !== 'COLUMN_REF') {
        return refuse(
            `${expression(describe(argument))} isn't supported on live tables. Aggregate one column`,
        );
    }
    const column = argument.column_names.join('.');
    const resolved = resolveColumn(ctx, argument);
    if (node.distinct || !(REPORTS_AGGREGATES.has(name) || name in MIN_MAX)) {
        return refuse(
            `${expression(column)} would recombine the vendor's values at the GROUP BY grain, which don't combine that way. Use SUM over an additive column, or select ${column} under GROUP BY for the vendor's value`,
        );
    }
    if (resolved.kind === 'dimension') {
        return refuse(
            `${expression(column)} aggregates ${column}, which isn't a vendor total. Group by ${column} instead`,
        );
    }
    if (name in MIN_MAX) {
        return refuse(
            `${expression(column)} would read each group's total, not its ${MIN_MAX[name]}: Reports columns are already totals per group. Use SUM(${column}) or select ${column}`,
        );
    }
    if (!reports.isAdditive(resolved.field)) {
        return refuse(
            `${expression(column)} combines ${column} across rows, and ${column} isn't additive. Select ${column} without an aggregate for the vendor's value at the GROUP BY grain`,
        );
    }
    return {
        fieldId: getFieldId(resolved),
        kind: 'metric',
        name: getFieldId(resolved),
    };
};

/** An aggregate expression or a field, as a result column; null when it is neither. */
const resolveColumnExpression = (
    ctx: Context,
    node: LqlExpression,
): Column | null => {
    if (node.class === 'COLUMN_REF') {
        const resolved = resolveColumn(ctx, node);
        return {
            fieldId: getFieldId(resolved),
            kind: resolved.kind,
            name: node.column_names[node.column_names.length - 1],
        };
    }
    if (node.class !== 'FUNCTION' || node.is_operator) return null;
    if (ctx.reports) {
        const reportsColumn = resolveReportsAggregate(ctx, ctx.reports, node);
        if (reportsColumn) return reportsColumn;
    }
    if (isCountStar(node)) return addRowCount(ctx);
    const name = node.function_name.toLowerCase();
    if (name in DIMENSION_AGGREGATES && node.children.length === 1) {
        const [argument] = node.children;
        if (argument.class !== 'COLUMN_REF') {
            return refuse(
                `${name.toUpperCase()}() over ${describe(argument)} isn't supported on live tables. Aggregate one column`,
            );
        }
        const resolved = resolveColumn(ctx, argument);
        if (resolved.kind === 'metric') {
            if (METRIC_PASSTHROUGH.has(name) && !node.distinct) {
                return {
                    fieldId: getFieldId(resolved),
                    kind: 'metric',
                    name: getFieldId(resolved),
                };
            }
            return refuse(
                `${name.toUpperCase()}(${argument.column_names.join('.')}) aggregates a metric, which is already a total`,
            );
        }
        return addDimensionAggregate(ctx, node, resolved.field);
    }
    return resolveDatePart(ctx, node);
};

const COMPARISON_OPERATORS: Record<
    string,
    { operator: FilterOperator; flipped: FilterOperator }
> = {
    COMPARE_EQUAL: {
        operator: FilterOperator.EQUALS,
        flipped: FilterOperator.EQUALS,
    },
    COMPARE_NOTEQUAL: {
        operator: FilterOperator.NOT_EQUALS,
        flipped: FilterOperator.NOT_EQUALS,
    },
    COMPARE_LESSTHAN: {
        operator: FilterOperator.LESS_THAN,
        flipped: FilterOperator.GREATER_THAN,
    },
    COMPARE_LESSTHANOREQUALTO: {
        operator: FilterOperator.LESS_THAN_OR_EQUAL,
        flipped: FilterOperator.GREATER_THAN_OR_EQUAL,
    },
    COMPARE_GREATERTHAN: {
        operator: FilterOperator.GREATER_THAN,
        flipped: FilterOperator.LESS_THAN,
    },
    COMPARE_GREATERTHANOREQUALTO: {
        operator: FilterOperator.GREATER_THAN_OR_EQUAL,
        flipped: FilterOperator.LESS_THAN_OR_EQUAL,
    },
};

const NEGATED: Partial<Record<FilterOperator, FilterOperator>> = {
    [FilterOperator.EQUALS]: FilterOperator.NOT_EQUALS,
    [FilterOperator.NOT_EQUALS]: FilterOperator.EQUALS,
    [FilterOperator.INCLUDE]: FilterOperator.NOT_INCLUDE,
    [FilterOperator.NOT_INCLUDE]: FilterOperator.INCLUDE,
    [FilterOperator.NULL]: FilterOperator.NOT_NULL,
    [FilterOperator.NOT_NULL]: FilterOperator.NULL,
    [FilterOperator.LESS_THAN]: FilterOperator.GREATER_THAN_OR_EQUAL,
    [FilterOperator.LESS_THAN_OR_EQUAL]: FilterOperator.GREATER_THAN,
    [FilterOperator.GREATER_THAN]: FilterOperator.LESS_THAN_OR_EQUAL,
    [FilterOperator.GREATER_THAN_OR_EQUAL]: FilterOperator.LESS_THAN,
};

/** DuckDB's LIKE functions: `~~` is LIKE, `~~*` ILIKE, `!` negates. */
const LIKE_FUNCTIONS: Record<
    string,
    { negated: boolean; caseSensitive: boolean }
> = {
    '~~': { negated: false, caseSensitive: true },
    '!~~': { negated: true, caseSensitive: true },
    '~~*': { negated: false, caseSensitive: false },
    '!~~*': { negated: true, caseSensitive: false },
};

/** A LIKE pattern as a string filter: only `%x%`, `x%`, `%x` and `x` have one. */
const toLikeRule = (
    pattern: string,
    negated: boolean,
): { operator: FilterOperator; value: string } => {
    const inner = pattern.replace(/^%|%$/g, '');
    if (inner.includes('%') || inner.includes('_')) {
        return refuse(
            `LIKE '${pattern}' isn't supported on live tables. Use '%text%', 'text%', '%text' or 'text'`,
        );
    }
    const starts = pattern.startsWith('%');
    const ends = pattern.endsWith('%');
    if (starts && ends) {
        return {
            operator: negated
                ? FilterOperator.NOT_INCLUDE
                : FilterOperator.INCLUDE,
            value: inner,
        };
    }
    if (negated && (starts || ends)) {
        return refuse(
            `NOT LIKE '${pattern}' isn't supported on live tables. Use NOT LIKE '%text%'`,
        );
    }
    if (ends) return { operator: FilterOperator.STARTS_WITH, value: inner };
    if (starts) return { operator: FilterOperator.ENDS_WITH, value: inner };
    return {
        operator: negated ? FilterOperator.NOT_EQUALS : FilterOperator.EQUALS,
        value: inner,
    };
};

type Clause = 'WHERE' | 'HAVING';

/** A filter expression as filter rules; every rule reads a field of `kind`. */
const compileFilter = (
    ctx: Context,
    node: LqlExpression,
    clause: Clause,
): FilterGroupItem => {
    const target = (expression: LqlExpression): Column => {
        const column = resolveColumnExpression(ctx, expression);
        if (!column) {
            return refuse(
                `${clause} on ${describe(expression)} isn't supported on live tables. Filter a column against a value`,
            );
        }
        const expected = clause === 'WHERE' ? 'dimension' : 'metric';
        if (column.kind !== expected) {
            return refuse(
                clause === 'WHERE'
                    ? `WHERE can't filter the total ${column.fieldId}. Filter it in HAVING`
                    : `HAVING filters totals, and ${column.fieldId} isn't one. Filter it in WHERE`,
            );
        }
        return column;
    };
    const literal = (expression: LqlExpression) => {
        const value = getLqlLiteral(expression);
        if (value === undefined) {
            return refuse(
                `${clause} compares to ${describe(expression)}. Filters on live tables compare a column to a value`,
            );
        }
        if (value === null) {
            return refuse('= NULL is never true. Use IS NULL or IS NOT NULL');
        }
        return value;
    };
    const rule = (
        column: Column,
        operator: FilterOperator,
        values?: (string | number | boolean)[],
        caseSensitive?: boolean,
    ): FilterRule => ({
        id: ctx.nextFilterId(),
        target: { fieldId: column.fieldId },
        operator,
        ...(values ? { values } : {}),
        ...(caseSensitive === false ? { caseSensitive } : {}),
    });
    switch (node.class) {
        case 'CONJUNCTION': {
            const children = node.children.map((child) =>
                compileFilter(ctx, child, clause),
            );
            // A nested AND, such as BETWEEN's, joins the surrounding AND,
            // which sources without nested groups can still apply
            return node.type === 'CONJUNCTION_AND'
                ? {
                      id: ctx.nextFilterId(),
                      and: children.flatMap((child) =>
                          'and' in child ? child.and : [child],
                      ),
                  }
                : { id: ctx.nextFilterId(), or: children };
        }
        case 'COMPARISON': {
            const operators = COMPARISON_OPERATORS[node.type];
            if (!operators) {
                return refuse(
                    `${describe(node)} isn't supported on live tables`,
                );
            }
            const columnOnLeft =
                node.left.class !== 'CONSTANT' && node.left.class !== 'CAST';
            const [columnSide, valueSide] = columnOnLeft
                ? [node.left, node.right]
                : [node.right, node.left];
            return rule(
                target(columnSide),
                columnOnLeft ? operators.operator : operators.flipped,
                [literal(valueSide)],
            );
        }
        case 'OPERATOR': {
            const [first, ...rest] = node.children;
            switch (node.type) {
                case 'COMPARE_IN':
                case 'COMPARE_NOT_IN':
                    return rule(
                        target(first),
                        node.type === 'COMPARE_IN'
                            ? FilterOperator.EQUALS
                            : FilterOperator.NOT_EQUALS,
                        rest.map(literal),
                    );
                case 'OPERATOR_IS_NULL':
                    return rule(target(first), FilterOperator.NULL);
                case 'OPERATOR_IS_NOT_NULL':
                    return rule(target(first), FilterOperator.NOT_NULL);
                case 'OPERATOR_NOT': {
                    if (first.class === 'COLUMN_REF') {
                        return rule(target(first), FilterOperator.EQUALS, [
                            false,
                        ]);
                    }
                    if (first.class === 'BETWEEN') {
                        const column = target(first.input);
                        return {
                            id: ctx.nextFilterId(),
                            or: [
                                rule(column, FilterOperator.LESS_THAN, [
                                    literal(first.lower),
                                ]),
                                rule(column, FilterOperator.GREATER_THAN, [
                                    literal(first.upper),
                                ]),
                            ],
                        };
                    }
                    const inner = compileFilter(ctx, first, clause);
                    const negated =
                        'operator' in inner
                            ? NEGATED[inner.operator]
                            : undefined;
                    if (!('operator' in inner) || !negated) {
                        return refuse(
                            "NOT over this filter isn't supported on live tables. Write it without NOT, e.g. with != or NOT IN",
                        );
                    }
                    return { ...inner, operator: negated };
                }
                default:
                    return refuse(
                        `${describe(node)} isn't a filter live tables run`,
                    );
            }
        }
        case 'BETWEEN': {
            const column = target(node.input);
            return {
                id: ctx.nextFilterId(),
                and: [
                    rule(column, FilterOperator.GREATER_THAN_OR_EQUAL, [
                        literal(node.lower),
                    ]),
                    rule(column, FilterOperator.LESS_THAN_OR_EQUAL, [
                        literal(node.upper),
                    ]),
                ],
            };
        }
        case 'FUNCTION': {
            const like = LIKE_FUNCTIONS[node.function_name];
            if (like && node.children.length === 2) {
                const [value, pattern] = node.children;
                const text = literal(pattern);
                if (typeof text !== 'string') {
                    return refuse('LIKE patterns are text');
                }
                const { operator, value: match } = toLikeRule(
                    text,
                    like.negated,
                );
                return rule(
                    target(value),
                    operator,
                    [match],
                    like.caseSensitive,
                );
            }
            break;
        }
        case 'COLUMN_REF':
            return rule(target(node), FilterOperator.EQUALS, [true]);
        default:
            break;
    }
    return refuse(
        `${clause} on ${describe(node)} isn't supported on live tables. Filters compare a column to a value with =, !=, <, >, IN, LIKE, ILIKE, BETWEEN or IS NULL`,
    );
};

const toFilterGroup = (
    ctx: Context,
    node: LqlExpression | null,
    clause: Clause,
): FilterGroup | undefined => {
    if (!node) return undefined;
    const compiled = compileFilter(ctx, node, clause);
    return 'and' in compiled
        ? compiled
        : { id: ctx.nextFilterId(), and: [compiled] };
};

/** A positive whole number literal, such as a LIMIT or an ORDER BY position. */
const getPosition = (node: LqlExpression): number | null => {
    const value = getLqlLiteral(node);
    return node.class === 'CONSTANT' &&
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0
        ? value
        : null;
};

/** The visible fields of the explore's own table, in order. */
const getOwnFields = (ctx: Context) =>
    [...ctx.fields.values()].filter(
        ({ field }) => field.table === ctx.explore.baseTable,
    );

/**
 * The SELECT list's columns, in order. `*` is every visible column of a
 * table of records, by its plain name, one row per record; a Reports table
 * has no rows to list, so it refuses. Without `rows`, every visible field.
 */
const compileSelectList = (
    ctx: Context,
    select: LqlSelect,
    rows: boolean,
): Column[] =>
    select.select_list.flatMap((node): Column[] => {
        if (node.class === 'STAR') {
            if (
                node.relation_name &&
                !ctx.tableNames.has(node.relation_name.toLowerCase())
            ) {
                return refuse(`"${node.relation_name}.*" names another table`);
            }
            if (ctx.reports) {
                return refuse(
                    `SELECT * has no rows to list on ${ctx.explore.label}: each row is the vendor's total at the GROUP BY grain. Select the columns to read from ${getOwnFields(
                        ctx,
                    )
                        .map(({ field }) => field.name)
                        .join(', ')}`,
                );
            }
            if (rows) {
                return getOwnFields(ctx)
                    .filter(({ kind }) => kind === 'dimension')
                    .map((field) => ({
                        fieldId: getFieldId(field),
                        kind: field.kind,
                        name: field.field.name,
                    }));
            }
            return [...ctx.fields.values()].map((field) => ({
                fieldId: getFieldId(field),
                kind: field.kind,
                name: getFieldId(field),
            }));
        }
        const column =
            resolveColumnExpression(ctx, node) ??
            refuse(
                `${describe(node)} isn't a column of ${ctx.explore.label}. Expressions over columns aren't supported on live tables`,
            );
        return [{ ...column, name: node.alias || column.name }];
    });

/** The SELECT list's column a bare name in GROUP BY or ORDER BY names, such as an AS name. */
const findNamedColumn = (columns: Column[], node: LqlExpression) => {
    if (node.class !== 'COLUMN_REF' || node.column_names.length !== 1) {
        return undefined;
    }
    const name = node.column_names[0].toLowerCase();
    return columns.find((column) => column.name.toLowerCase() === name);
};

/**
 * A GROUP BY or ORDER BY item: a position in the SELECT list, a name it
 * gives with AS, or a column of it. As in DuckDB, ORDER BY reads a name
 * given with AS before a column, and GROUP BY a column before a name.
 */
const resolveListItem = (
    ctx: Context,
    columns: Column[],
    node: LqlExpression,
    clause: 'GROUP BY' | 'ORDER BY',
): Column => {
    const position = getPosition(node);
    if (position !== null) {
        return (
            columns[position - 1] ??
            refuse(`${clause} ${position} isn't a position in the SELECT list`)
        );
    }
    const named = findNamedColumn(columns, node);
    if (named && clause === 'ORDER BY') return named;
    const resolveColumnItem = () => {
        try {
            return resolveColumnExpression(ctx, node);
        } catch (e) {
            if (named && e instanceof LqlUnsupportedError) return named;
            throw e;
        }
    };
    const column =
        resolveColumnItem() ??
        refuse(`${clause} on ${describe(node)} isn't supported on live tables`);
    if (!columns.some(({ fieldId }) => fieldId === column.fieldId)) {
        return refuse(
            `${clause} ${column.fieldId} isn't in the SELECT list. Select it too`,
        );
    }
    return column;
};

const toContext = (
    explore: Explore,
    from: LqlSelect['from_table'],
    reports?: LqlReports,
): Context => {
    let filterId = 0;
    return {
        explore,
        fields: getFields(explore),
        names: getLqlFields(explore),
        tableNames: new Set(
            [from.table_name, from.alias]
                .filter(Boolean)
                .map((name) => name.toLowerCase()),
        ),
        additionalMetrics: [],
        customDimensions: [],
        nextFilterId: () => {
            filterId += 1;
            return `lql_${filterId}`;
        },
        reports,
    };
};

/**
 * One condition of a WHERE clause on a live table as a filter on its
 * dimensions. Throws `LqlUnsupportedError` when no filter says the same.
 */
export const compileLqlWhere = (
    node: LqlExpression,
    explore: Explore,
    from: LqlSelect['from_table'],
): FilterGroupItem => compileFilter(toContext(explore, from), node, 'WHERE');

/** A compiled SELECT: its metric query, and the column each item of its SELECT list is. */
export type LqlCompiledSelect = {
    metricQuery: MetricQuery;
    /** The result's columns in order: the field each reads, and its name in SQL. */
    columns: { fieldId: string; name: string }[];
    /**
     * The live query must return every row it matches, refusing past the
     * source's cap: the SELECT has no LIMIT, or one above the cap. False
     * when its LIMIT is within the cap, so its first rows are the answer.
     */
    readsEveryRow: boolean;
};

export type LqlCompileOptions = {
    /** The most rows the source's live query reads. */
    maxRows: number;
    /** Set on a Reports table, whose rows are the vendor's totals. */
    reports?: LqlReports;
    /**
     * Set on a Records or SQL-kind table, whose rows are records: whether
     * the vendor answers a query without metrics with one row per record,
     * as it lists them, rather than one per group of its dimensions.
     */
    listsRecords?: (metricQuery: MetricQuery) => boolean;
};

/**
 * A validated LQL SELECT on one live table as a metric query over the
 * explore as the user may see it, with the columns it returns: a column is a
 * visible field, by field id. Grouping is always by every selected
 * dimension; on a Reports table (`reports`) that sets the grain the vendor
 * is asked for. Throws `LqlUnsupportedError` naming the first part a metric
 * query can't hold.
 */
export const compileLqlSelect = (
    select: LqlSelect,
    explore: Explore,
    { maxRows, reports, listsRecords }: LqlCompileOptions,
): LqlCompiledSelect => {
    const ctx = toContext(explore, select.from_table, reports);
    const columns = compileSelectList(ctx, select, listsRecords !== undefined);
    const duplicate = columns.find(
        ({ fieldId }, index) =>
            columns.findIndex((column) => column.fieldId === fieldId) !== index,
    );
    if (duplicate) {
        refuse(
            `it selects ${duplicate.fieldId} twice. Select each column once`,
        );
    }
    if (select.aggregate_handling === 'STANDARD_HANDLING') {
        select.group_expressions.forEach((node) => {
            const column = resolveListItem(ctx, columns, node, 'GROUP BY');
            if (column.kind !== 'dimension') {
                refuse(`GROUP BY ${column.fieldId} groups by a total`);
            }
        });
    }
    const sorts = select.modifiers.flatMap((modifier): SortField[] =>
        modifier.type === 'ORDER_MODIFIER'
            ? modifier.orders.map((order) => ({
                  fieldId: resolveListItem(
                      ctx,
                      columns,
                      order.expression,
                      'ORDER BY',
                  ).fieldId,
                  descending: order.type === 'DESCENDING',
                  ...(order.null_order === 'ORDER_DEFAULT'
                      ? {}
                      : { nullsFirst: order.null_order === 'NULLS FIRST' }),
              }))
            : [],
    );
    const limitNode = select.modifiers.find(
        (modifier) => modifier.type === 'LIMIT_MODIFIER',
    );
    const written =
        limitNode?.type === 'LIMIT_MODIFIER' && limitNode.limit
            ? (getPosition(limitNode.limit) ??
              refuse('LIMIT is a whole number on live tables'))
            : null;
    // Without a LIMIT within the cap, every row it matches, as on any path
    const readsEveryRow = written === null || written > maxRows;
    const limit = readsEveryRow ? maxRows : written;
    const dimensions = columns.flatMap(({ fieldId, kind }) =>
        kind === 'dimension' ? [fieldId] : [],
    );
    const metrics = columns.flatMap(({ fieldId, kind }) =>
        kind === 'metric' ? [fieldId] : [],
    );
    const dimensionFilters = toFilterGroup(ctx, select.where_clause, 'WHERE');
    const metricFilters = toFilterGroup(ctx, select.having, 'HAVING');
    const metricQuery: MetricQuery = {
        exploreName: explore.name,
        dimensions,
        metrics,
        filters: {
            ...(dimensionFilters ? { dimensions: dimensionFilters } : {}),
            ...(metricFilters ? { metrics: metricFilters } : {}),
        },
        sorts,
        limit,
        tableCalculations: [],
        additionalMetrics: ctx.additionalMetrics,
        ...(ctx.customDimensions.length > 0
            ? { customDimensions: ctx.customDimensions }
            : {}),
    };
    // On a table of records, a SELECT without totals is one row per record,
    // grouped only by GROUP BY; the vendor's grain must match
    if (
        listsRecords &&
        metrics.length === 0 &&
        ctx.additionalMetrics.length === 0
    ) {
        const grouped =
            select.aggregate_handling === 'FORCE_AGGREGATES' ||
            select.group_expressions.length > 0;
        if (grouped === listsRecords(metricQuery)) {
            refuse(
                grouped
                    ? `${explore.label} lists its records one by one, so DuckDB groups them`
                    : `${explore.label} returns its rows grouped, so DuckDB reads them one per record`,
            );
        }
    }
    return {
        metricQuery,
        columns: columns.map(({ fieldId, name }) => ({ fieldId, name })),
        readsEveryRow,
    };
};

/** What SQL compiles `COUNT(*)` to: an ad-hoc count of rows. */
const isRowCount = (metric: AdditionalMetric) =>
    metric.name === LQL_ROW_COUNT_METRIC &&
    metric.type === MetricType.COUNT &&
    metric.sql === '*';

const renameFilterTargets = (
    group: FilterGroup,
    rename: (fieldId: string) => string,
): FilterGroup => {
    const renameItem = (item: FilterGroupItem): FilterGroupItem =>
        isFilterRule(item)
            ? { ...item, target: { fieldId: rename(item.target.fieldId) } }
            : renameFilterTargets(item, rename);
    return isAndFilterGroup(group)
        ? { ...group, and: group.and.map(renameItem) }
        : { ...group, or: group.or.map(renameItem) };
};

/**
 * `COUNT(*)` reads as the table's own Count, which every live source
 * answers, rather than an ad-hoc metric most can't run. Tables without a
 * Count keep the ad-hoc one.
 */
export const toLqlTableCount = (
    explore: Explore,
    compiled: LqlCompiledSelect,
): LqlCompiledSelect => {
    const { metricQuery, columns } = compiled;
    const rowCount = metricQuery.additionalMetrics?.find(isRowCount);
    const count = Object.values(
        explore.tables[explore.baseTable]?.metrics ?? {},
    ).find(({ name, type }) => name === 'count' && type === MetricType.COUNT);
    if (!rowCount || !count) return compiled;
    const from = getItemId(rowCount);
    const to = getItemId(count);
    const rename = (fieldId: string) => (fieldId === from ? to : fieldId);
    return {
        ...compiled,
        columns: columns.map((column) => ({
            ...column,
            fieldId: rename(column.fieldId),
        })),
        metricQuery: {
            ...metricQuery,
            metrics: [...new Set(metricQuery.metrics.map(rename))],
            sorts: metricQuery.sorts.map((sort) => ({
                ...sort,
                fieldId: rename(sort.fieldId),
            })),
            filters: {
                ...metricQuery.filters,
                ...(metricQuery.filters.metrics
                    ? {
                          metrics: renameFilterTargets(
                              metricQuery.filters.metrics,
                              rename,
                          ),
                      }
                    : {}),
            },
            additionalMetrics: metricQuery.additionalMetrics?.filter(
                (metric) => metric !== rowCount,
            ),
        },
    };
};

/**
 * The first total a metric query computes ad hoc that its source can't
 * compute itself, as SQL wrote it; null when it has none.
 */
export const getLqlLocalAggregate = (
    explore: Explore,
    metricQuery: MetricQuery,
): string | null => {
    const [aggregate] = metricQuery.additionalMetrics ?? [];
    if (
        !aggregate ||
        explore.apiSource?.capabilities?.pushdown.customMetrics === 'native'
    ) {
        return null;
    }
    if (isRowCount(aggregate)) return 'COUNT(*)';
    return aggregate.baseDimensionName
        ? `${aggregate.type.toUpperCase()}(${aggregate.baseDimensionName})`
        : aggregate.name;
};
