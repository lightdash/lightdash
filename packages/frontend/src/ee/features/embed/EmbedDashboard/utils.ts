import {
    getItemId,
    matchFieldByTypeAndName,
    type DashboardFieldTarget,
    type DashboardFilterableField,
    type DashboardFilterRule,
    type DashboardFilters,
    type FilterOperator,
    type DashboardAvailableFiltersTile,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { v4 as uuidv4 } from 'uuid';
import { hasSavedFilterValueChanged } from '../../../../features/dashboardFilters/FilterConfiguration/utils';
import { type SdkFilter } from './types';

export const canUseEmbeddedChartBuilder = ({
    canWriteDashboard,
    canCreateSavedChart,
    canExplore,
}: {
    canWriteDashboard: boolean;
    canCreateSavedChart: boolean;
    canExplore: boolean;
}): boolean => canWriteDashboard && canCreateSavedChart && canExplore;

export const haveSdkFiltersChanged = (
    appliedFilters: SdkFilter[] | undefined,
    currentFilters: SdkFilter[] | undefined,
): boolean => !isEqual(appliedFilters, currentFilters);

/**
 * Whether SDK filter conversion should be deferred until the data needed to
 * build cross-explore tileTargets is available.
 *
 * The available-filters query is `enabled: savedChartUuidsAndTileUuids.length > 0`,
 * which means React Query reports `isInitialLoading: false` for the whole
 * window between provider mount and dashboard tile metadata arriving — even
 * though no fetch has happened yet. Gating SDK filter conversion on that
 * loading flag therefore lets the converter fire too early on a cold load,
 * with `filterableFieldsByTileUuid` undefined, producing `tileTargets: {}`
 * and silently dropping the filter from any tile on a different explore.
 */
export const shouldDeferSdkFilters = (
    savedChartUuidsAndTileUuids: DashboardAvailableFiltersTile[] | undefined,
    filterableFieldsByTileUuid:
        | Record<string, DashboardFilterableField[] | undefined>
        | undefined,
): boolean => {
    if (savedChartUuidsAndTileUuids === undefined) return true;
    if (savedChartUuidsAndTileUuids.length === 0) return false;
    return filterableFieldsByTileUuid === undefined;
};

/**
 * Build tileTargets for an SDK filter by matching fields across all tiles.
 *
 * First finds the "source" field (exact table+name match) to learn its type,
 * then maps across all tiles by type+name — so tiles using a different explore
 * that has the same field name on a different table will still get the filter.
 */
const buildSdkFilterTileTargets = (
    filter: SdkFilter,
    filterableFieldsByTileUuid: Record<
        string,
        DashboardFilterableField[] | undefined
    >,
): Record<string, DashboardFieldTarget> => {
    const sourceField = Object.values(filterableFieldsByTileUuid)
        .flat()
        .find(
            (f) =>
                f !== undefined &&
                f.table === filter.model &&
                f.name === filter.field,
        );

    if (!sourceField) return {};

    const matchesByTypeAndName = matchFieldByTypeAndName(sourceField);

    return Object.entries(filterableFieldsByTileUuid).reduce<
        Record<string, DashboardFieldTarget>
    >((acc, [tileUuid, availableFilters]) => {
        if (!availableFilters) return acc;

        const matchingField = availableFilters.find(matchesByTypeAndName);
        if (!matchingField) return acc;

        acc[tileUuid] = {
            fieldId: getItemId(matchingField),
            tableName: matchingField.table,
        };
        return acc;
    }, {});
};

export const convertSdkFilterToDashboardFilter = (
    filter: SdkFilter,
    filterableFieldsByTileUuid?: Record<
        string,
        DashboardFilterableField[] | undefined
    >,
): DashboardFilterRule => {
    const fieldId = getItemId({
        table: filter.model,
        name: filter.field,
    });

    const tileTargets = filterableFieldsByTileUuid
        ? buildSdkFilterTileTargets(filter, filterableFieldsByTileUuid)
        : {};

    return {
        id: uuidv4(),
        label: filter.field,
        target: {
            fieldId,
            tableName: filter.model,
        },
        operator: filter.operator as FilterOperator,
        values: Array.isArray(filter.value) ? filter.value : [filter.value],
        tileTargets,
    };
};

// Carry only viewer values across a reload. The latest definition owns labels,
// targets and locks; untouched filters follow their new defaults.
export const mergeSdkFilterValues = (
    current: DashboardFilters,
    overrides: DashboardFilters,
    previous: DashboardFilters | null,
): DashboardFilters => {
    const restore = (category: keyof DashboardFilters) =>
        current[category].map((rule) => {
            const match = overrides[category].find(
                ({ id, target }) =>
                    id === rule.id &&
                    target.fieldId === rule.target.fieldId &&
                    target.tableName === rule.target.tableName,
            );
            if (!match) return rule;
            if (previous) {
                const original = previous[category].find(
                    ({ id }) => id === rule.id,
                );
                if (!original || !hasSavedFilterValueChanged(original, match))
                    return rule;
            }
            const { operator, values, settings, includeNull, disabled } = match;
            const restored = {
                ...rule,
                operator,
                values,
                settings,
                includeNull,
                disabled: rule.required ? rule.disabled : disabled,
            };
            return hasSavedFilterValueChanged(rule, restored) ? restored : rule;
        });
    return {
        dimensions: restore('dimensions'),
        metrics: restore('metrics'),
        tableCalculations: restore('tableCalculations'),
    };
};
