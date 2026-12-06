import {
    getDimensions,
    getFilterRulesFromGroup,
    getItemId,
    getMetrics,
    type Explore,
    type FieldId,
    type MetricQuery,
} from '@lightdash/common';
import { findLqlField, getLqlFields } from './lql/fields';
import { getLqlColumnRefs, type LqlSelect } from './lql/tree';
import { refuseLiveQuery } from './query/refuse';

/** What a live query reads: the live tables it names and the fields it reads from them. */
export type LiveQueryReads = {
    tables: string[];
    fieldIds: FieldId[];
};

/** Namespaces of `${...}` references that aren't fields. */
const NOT_FIELDS = new Set(['lightdash', 'ld', 'parameters']);

/** `${table.field}` references in a custom field's SQL, as field ids. */
const getSqlReferences = (sql: string): FieldId[] =>
    [...sql.matchAll(/\$\{([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)\}/g)].flatMap(
        ([, table, field]) =>
            NOT_FIELDS.has(table) ? [] : [`${table}_${field}`],
    );

/**
 * The fields a metric query reads. Fields the query defines itself (custom
 * metrics, custom dimensions, table calculations) read the fields they are
 * built on instead.
 */
export const getMetricQueryReads = (
    metricQuery: MetricQuery,
): LiveQueryReads => {
    const defined = new Set([
        ...(metricQuery.additionalMetrics ?? []).map(getItemId),
        ...(metricQuery.customDimensions ?? []).map(({ id }) => id),
        ...metricQuery.tableCalculations.map(({ name }) => name),
    ]);
    const { dimensions, metrics, tableCalculations } = metricQuery.filters;
    const read = [
        ...metricQuery.dimensions,
        ...metricQuery.metrics,
        ...metricQuery.sorts.map(({ fieldId }) => fieldId),
        ...[dimensions, metrics, tableCalculations].flatMap((group) =>
            group
                ? getFilterRulesFromGroup(group).map(
                      ({ target }) => target.fieldId,
                  )
                : [],
        ),
        ...(metricQuery.additionalMetrics ?? []).flatMap((metric) => [
            ...(metric.baseDimensionName
                ? [`${metric.table}_${metric.baseDimensionName}`]
                : []),
            ...getSqlReferences(metric.sql),
        ]),
        ...(metricQuery.customDimensions ?? []).flatMap((dimension) =>
            'sql' in dimension
                ? getSqlReferences(dimension.sql)
                : [dimension.dimensionId],
        ),
    ];
    return {
        tables: [metricQuery.exploreName],
        fieldIds: [...new Set(read.filter((id) => !defined.has(id)))],
    };
};

/**
 * The tables and columns a validated LQL query reads on `explore`, the
 * table as the user may see it; columns are field ids, read from a plain
 * column name where the SQL uses one. A name no visible field has is read
 * as it is written, so it refuses like a column that doesn't exist. A bare
 * name the SELECT list gives a column with AS reads that column.
 */
export const getLqlReads = (
    select: LqlSelect,
    explore: Explore,
): LiveQueryReads => {
    const fields = getLqlFields(explore);
    const aliases = new Set(
        select.select_list.flatMap(({ alias }) =>
            alias ? [alias.toLowerCase()] : [],
        ),
    );
    // A name a field has reads that field, even where SQL also gives it with AS
    const toFieldIds = (names: string[]): string[] => {
        const name = names[names.length - 1];
        const field = findLqlField(fields, name);
        if (field) return [getItemId(field)];
        return names.length === 1 && aliases.has(name.toLowerCase())
            ? []
            : [name];
    };
    return {
        tables: [select.from_table.table_name],
        fieldIds: [
            ...new Set(
                getLqlColumnRefs(select).flatMap(({ column_names: names }) =>
                    toFieldIds(names),
                ),
            ),
        ],
    };
};

/**
 * The one step that applies permissions to a live query, whichever way it
 * was written (the explorer's metric query, or SQL's parse tree), before
 * the planner splits it. `explore` is the explore as this user may see it:
 * explore access and the source's access rule were checked building it,
 * and fields the user can't see are gone. A query reads only that table,
 * and only fields it still has; a field it can't see refuses exactly like a
 * field that doesn't exist, so a refusal names nothing hidden. Row filters
 * from user attributes can't reach a vendor's API, so a table with one
 * refuses rather than return rows the filter would drop.
 */
export const governLiveQuery = ({
    explore,
    reads,
}: {
    explore: Explore;
    reads: LiveQueryReads;
}): void => {
    const other = reads.tables.find(
        (table) => table.toLowerCase() !== explore.name.toLowerCase(),
    );
    if (other !== undefined) {
        throw refuseLiveQuery(
            'live_source.refused.unknown_field',
            `A live query reads one table, ${explore.label}, but this one also reads ${other}.`,
        );
    }
    const filtered = Object.values(explore.tables).find(
        ({ sqlWhere, uncompiledSqlWhere }) => sqlWhere || uncompiledSqlWhere,
    );
    if (filtered) {
        throw refuseLiveQuery(
            'live_source.refused.unknown_field',
            `${filtered.label} has a row filter, which ${explore.label} can't apply to its live source.`,
        );
    }
    // Permissions remove fields from the explore; hidden ones are still readable
    const visible = new Set(
        [...getDimensions(explore), ...getMetrics(explore)].map((field) =>
            getItemId(field).toLowerCase(),
        ),
    );
    const unknown = reads.fieldIds.find(
        (fieldId) => !visible.has(fieldId.toLowerCase()),
    );
    if (unknown !== undefined) {
        throw refuseLiveQuery(
            'live_source.refused.unknown_field',
            `"${unknown}" isn't a column of ${explore.label}.`,
        );
    }
};
