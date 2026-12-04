import {
    hasLightdashUserContextVariableReference,
    type CompiledDimension,
    type CompiledMetric,
    type CompiledTable,
    type Explore,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';

const readsUserContext = (sql: string | undefined) =>
    sql !== undefined && hasLightdashUserContextVariableReference(sql);

const userContextSqlChanged = (
    saved: string | undefined,
    compiled: string | undefined,
) =>
    (readsUserContext(saved) || readsUserContext(compiled)) &&
    saved !== compiled;

const fieldRuleChanges = (
    tableName: string,
    saved: Record<string, CompiledDimension | CompiledMetric>,
    compiled: Record<string, CompiledDimension | CompiledMetric>,
): string[] =>
    Object.entries(saved).flatMap(([fieldName, savedField]) => {
        const compiledField = compiled[fieldName];
        if (savedField === undefined || compiledField === undefined) return [];
        const id = `field "${tableName}.${fieldName}"`;
        return [
            ...(isEqual(
                savedField.requiredAttributes,
                compiledField.requiredAttributes,
            )
                ? []
                : [`required attributes of ${id}`]),
            ...(isEqual(savedField.anyAttributes, compiledField.anyAttributes)
                ? []
                : [`any attributes of ${id}`]),
            ...(userContextSqlChanged(
                savedField.compiledSql,
                compiledField.compiledSql,
            )
                ? [`user attribute SQL of ${id}`]
                : []),
        ];
    });

const tableRuleChanges = (
    saved: CompiledTable,
    compiled: CompiledTable,
): string[] => {
    const id = `table "${saved.name}"`;
    return [
        ...(isEqual(saved.requiredAttributes, compiled.requiredAttributes)
            ? []
            : [`required attributes of ${id}`]),
        ...(isEqual(saved.anyAttributes, compiled.anyAttributes)
            ? []
            : [`any attributes of ${id}`]),
        ...(saved.sqlWhere === compiled.sqlWhere &&
        saved.uncompiledSqlWhere === compiled.uncompiledSqlWhere
            ? []
            : [`SQL filter of ${id}`]),
        ...(isEqual(saved.requiredFilters, compiled.requiredFilters)
            ? []
            : [`required and default filters of ${id}`]),
        ...(saved.sqlTable === compiled.sqlTable ? [] : [`SQL of ${id}`]),
    ];
};

export const accessRuleChanges = (
    saved: Explore,
    compiled: Explore,
): string[] => {
    if (saved.baseTable !== compiled.baseTable) return ['base table'];
    const tableChanges = Object.entries(saved.tables).flatMap(
        ([tableName, savedTable]) => {
            const compiledTable = compiled.tables[tableName];
            if (savedTable === undefined || compiledTable === undefined)
                return [];
            return [
                ...tableRuleChanges(savedTable, compiledTable),
                ...fieldRuleChanges(
                    tableName,
                    savedTable.dimensions ?? {},
                    compiledTable.dimensions ?? {},
                ),
                ...fieldRuleChanges(
                    tableName,
                    savedTable.metrics ?? {},
                    compiledTable.metrics ?? {},
                ),
            ];
        },
    );
    const joinChanges = saved.joinedTables.flatMap((savedJoin) => {
        const compiledJoin = compiled.joinedTables.find(
            (join) => join.table === savedJoin.table,
        );
        return compiledJoin !== undefined &&
            userContextSqlChanged(
                savedJoin.compiledSqlOn,
                compiledJoin.compiledSqlOn,
            )
            ? [`join condition of "${savedJoin.table}"`]
            : [];
    });
    return [...tableChanges, ...joinChanges];
};
