import type { Explore } from '../types/explore';
import {
    convertFieldRefToFieldId,
    isCustomBinDimension,
    type FieldId,
} from '../types/field';
import { isJoinModelRequiredFilter } from '../types/filter';
import type { LightdashProjectParameter } from '../types/lightdashProjectConfig';
import type { SemanticLayerSourceQuery } from '../types/querySources';
import { getTotalFilterRules } from '../utils/filters';
import { getItemId } from '../utils/item';
import { getJoinedTables } from './joinInflation';
import { getParameterReferences } from './parameters';
import { parseAllReferences } from './references';

export type QueryParameterScope = Pick<
    SemanticLayerSourceQuery,
    | 'dimensions'
    | 'metrics'
    | 'filters'
    | 'additionalMetrics'
    | 'customDimensions'
    | 'tableCalculations'
>;

/**
 * Parameter names a query's compiled SQL can depend on: the fields it selects,
 * filters and derives from, the model's required filters, the base table's
 * sql_where, the sql_from of every table it touches, and the joins bringing them in.
 */
export const getQueryParameterReferences = (
    explore: Pick<Explore, 'baseTable' | 'tables' | 'joinedTables'>,
    {
        dimensions,
        metrics,
        filters,
        additionalMetrics = [],
        customDimensions = [],
        tableCalculations = [],
    }: QueryParameterScope,
): string[] => {
    const references = new Set<string>();
    const fieldIds = new Set<FieldId>([
        ...dimensions,
        ...metrics,
        ...getTotalFilterRules(filters ?? {}).map(
            (rule) => rule.target.fieldId,
        ),
    ]);
    const tableNames = new Set([explore.baseTable]);
    const addSql = (sql: string, table: string) => {
        getParameterReferences(sql).forEach((name) => references.add(name));
        parseAllReferences(sql, table).forEach(({ refTable, refName }) => {
            tableNames.add(refTable);
            fieldIds.add(getItemId({ table: refTable, name: refName }));
        });
    };

    const baseTable = explore.tables[explore.baseTable];
    if (baseTable?.uncompiledSqlWhere) {
        addSql(baseTable.uncompiledSqlWhere, explore.baseTable);
    }
    // Join required filters always join their table; only enforced ones add WHERE SQL.
    baseTable?.requiredFilters?.forEach((filter) => {
        const table = isJoinModelRequiredFilter(filter)
            ? filter.target.tableName
            : explore.baseTable;
        tableNames.add(table);
        if (filter.required === false) return;
        fieldIds.add(convertFieldRefToFieldId(filter.target.fieldRef, table));
    });

    customDimensions
        .filter((dimension) => fieldIds.has(dimension.id))
        .forEach((dimension) => {
            if (isCustomBinDimension(dimension)) {
                fieldIds.add(dimension.dimensionId);
            } else {
                addSql(dimension.sql, dimension.table);
            }
        });
    additionalMetrics
        .filter((metric) => fieldIds.has(getItemId(metric)))
        .forEach((metric) => {
            addSql(metric.sql, metric.table);
            if (metric.baseDimensionName) {
                fieldIds.add(
                    getItemId({
                        table: metric.table,
                        name: metric.baseDimensionName,
                    }),
                );
            }
            if (metric.baseMetricId) fieldIds.add(metric.baseMetricId);
            if (metric.timeDimensionId) fieldIds.add(metric.timeDimensionId);
            metric.filters?.forEach((filter) =>
                fieldIds.add(
                    convertFieldRefToFieldId(
                        filter.target.fieldRef,
                        metric.table,
                    ),
                ),
            );
        });
    tableCalculations.forEach((calculation) => {
        if ('sql' in calculation) {
            getParameterReferences(calculation.sql).forEach((name) =>
                references.add(name),
            );
        }
    });

    Object.values(explore.tables).forEach((table) => {
        [
            ...Object.values(table.dimensions),
            ...Object.values(table.metrics),
        ].forEach((field) => {
            if (!fieldIds.has(getItemId(field))) return;
            field.parameterReferences?.forEach((name) => references.add(name));
            tableNames.add(field.table);
            field.tablesReferences?.forEach((name) => tableNames.add(name));
        });
    });
    explore.joinedTables
        .filter((join) => join.always)
        .forEach((join) => tableNames.add(join.table));
    getJoinedTables(explore, [...tableNames]).forEach((name) =>
        tableNames.add(name),
    );

    explore.joinedTables
        .filter((join) => tableNames.has(join.table))
        .forEach((join) =>
            join.parameterReferences?.forEach((name) => references.add(name)),
        );
    // Only the base table's sql_where is applied; every joined table's sql_from is.
    baseTable?.parameterReferences?.forEach((name) => references.add(name));
    tableNames.forEach((name) => {
        const table = explore.tables[name];
        if (!table?.sqlTable) return;
        getParameterReferences(table.sqlTable).forEach((reference) =>
            references.add(reference),
        );
    });
    return [...references];
};

type DataDefaultSourceExplore = Pick<
    Explore,
    'name' | 'baseTable' | 'tables' | 'joinedTables'
>;

const getDataDefaultSources = (
    explore: DataDefaultSourceExplore,
    definitions: Record<string, LightdashProjectParameter>,
) =>
    Object.entries(definitions).flatMap(([name, definition]) =>
        definition.default_from_dimension?.model === explore.name
            ? [{ name, source: definition.default_from_dimension }]
            : [],
    );

const getDataDefaultLookupReferences = (
    explore: DataDefaultSourceExplore,
    source: NonNullable<LightdashProjectParameter['default_from_dimension']>,
): string[] =>
    getQueryParameterReferences(explore, {
        dimensions: [
            getItemId({ table: source.model, name: source.dimension }),
        ],
        metrics: [],
        filters: {},
    });

// Data defaults reading this explore whose lookup SQL references the parameter itself, so they can't resolve
export const getCircularDataDefaultParameters = (
    explore: DataDefaultSourceExplore,
    definitions: Record<string, LightdashProjectParameter>,
): string[] =>
    getDataDefaultSources(explore, definitions)
        .filter(({ name, source }) =>
            getDataDefaultLookupReferences(explore, source).includes(name),
        )
        .map(({ name }) => name);

// Data defaults whose lookup SQL references another data default: lookups never chain
export const getChainedDataDefaultParameters = (
    explore: DataDefaultSourceExplore,
    definitions: Record<string, LightdashProjectParameter>,
): string[] =>
    getDataDefaultSources(explore, definitions)
        .filter(({ name, source }) =>
            getDataDefaultLookupReferences(explore, source).some(
                (reference) =>
                    reference !== name &&
                    definitions[reference]?.default_from_dimension !==
                        undefined,
            ),
        )
        .map(({ name }) => name);

/** Parameters whose `default_from_dimension` reads this explore's base table but a dimension it doesn't have */
export const getMissingDataDefaultDimensionParameters = (
    explore: DataDefaultSourceExplore,
    definitions: Record<string, LightdashProjectParameter>,
): string[] =>
    getDataDefaultSources(explore, definitions)
        .filter(
            ({ source }) =>
                source.model === explore.baseTable &&
                !explore.tables[explore.baseTable]?.dimensions[
                    source.dimension
                ],
        )
        .map(({ name }) => name);
