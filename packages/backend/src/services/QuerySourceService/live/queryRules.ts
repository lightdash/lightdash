import {
    LIVE_INTEGRATION_CATALOG,
    type ApiSourceExplore,
    type ApiSourceIncompatibility,
    type FieldId,
    type FilterOperator,
} from '@lightdash/common';
import { getLiveIntegration } from './registry';

/**
 * The rules a live data source explore's queries must follow, published once
 * for the AI agent and MCP clients so they build queries the integration
 * accepts instead of learning them from refusals.
 */
export type LiveQueryRules = {
    /** The integration, as agents call it. */
    integration: string;
    /** Most rows one query returns. */
    maxRows: number;
    /** Filter operators each field accepts; empty when it can't be filtered. */
    filterOperators: Record<FieldId, FilterOperator[]>;
    /** Fields the integration can't return in the same query. */
    incompatible: ApiSourceIncompatibility[];
};

/**
 * A live explore's query rules. With `fieldIds`, only those fields and the
 * combinations that involve one of them.
 */
export const getLiveQueryRules = (
    apiSource: ApiSourceExplore,
    fieldIds?: FieldId[],
): LiveQueryRules => {
    const isWanted = (fieldId: FieldId) =>
        !fieldIds || fieldIds.includes(fieldId);
    return {
        integration: LIVE_INTEGRATION_CATALOG[apiSource.integration].agentLabel,
        maxRows: getLiveIntegration(apiSource.integration).query.limits.maxRows,
        filterOperators: Object.fromEntries(
            Object.entries(apiSource.fields)
                .filter(([fieldId]) => isWanted(fieldId))
                .map(([fieldId, rule]) => [fieldId, rule.filterOperators]),
        ),
        incompatible: apiSource.incompatible.filter(
            (incompatibility) =>
                !fieldIds ||
                [...incompatibility.fields, ...incompatibility.with].some(
                    isWanted,
                ),
        ),
    };
};
