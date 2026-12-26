import { getParameterReferences, parameterRegex } from '../compiler/parameters';
import { isLightdashLiquidSql } from '../templating/liquidSql';

export const getUserAttributeRegex = () =>
    /\$\{(?:lightdash|ld)\.(?:attribute|attributes|attr)\.(\w+)\}/g;
export const getIntrinsicUserAttributeRegex = () =>
    /\$\{(?:lightdash|ld)\.user\.(\w+)\}/g;

/** Enough for filter values, where the query builder keeps Liquid as plain text. */
export const hasLightdashVariable = (sql: string): boolean =>
    [
        getUserAttributeRegex(),
        getIntrinsicUserAttributeRegex(),
        parameterRegex,
    ].some((regex) => sql.search(regex) !== -1);

/** Whether SQL depends on values only known when a query runs. */
export const hasLightdashRuntimeReference = (sql: string): boolean =>
    hasLightdashVariable(sql) ||
    getParameterReferences(sql).length > 0 ||
    isLightdashLiquidSql(sql);
