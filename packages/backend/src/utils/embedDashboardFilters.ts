import { subject, type Ability } from '@casl/ability';
import {
    FilterInteractivityValues,
    getFilterInteractivityValue,
    getItemId,
    isFilterInteractivityEnabled,
    isFilterLockedOnTab,
    isParameterAllowedInEmbed,
    stripOverridesForLockedFiltersOnTab,
    type AnonymousAccount,
    type DashboardDAO,
    type DashboardFilterInteractivityOptions,
    type DashboardFilterRule,
    type DashboardFilters,
    type ParameterDefinitions,
} from '@lightdash/common';

// With 'some' interactivity, saved filters outside allowedFilters can't be changed or removed
const getRestrictedFilterIds = (
    savedFilters: DashboardFilters,
    interactivity: DashboardFilterInteractivityOptions,
): Set<string> => {
    if (
        getFilterInteractivityValue(interactivity.enabled) !==
        FilterInteractivityValues.some
    ) {
        return new Set();
    }
    const allowedIds = new Set(interactivity.allowedFilters ?? []);
    return new Set(
        [
            ...savedFilters.dimensions,
            ...savedFilters.metrics,
            ...savedFilters.tableCalculations,
        ]
            .map(({ id }) => id)
            .filter((id) => !allowedIds.has(id)),
    );
};

export const getEffectiveEmbedDashboardFilters = (
    dashboard: Pick<DashboardDAO, 'filters' | 'tiles' | 'tabs'>,
    tileUuid: string,
    interactivity: DashboardFilterInteractivityOptions | undefined,
    requestFilters: DashboardFilters | undefined,
) => {
    const savedFilters = dashboard.filters ?? {
        dimensions: [],
        metrics: [],
        tableCalculations: [],
    };
    const tileTabUuid =
        dashboard.tiles.find((tile) => tile.uuid === tileUuid)?.tabUuid ??
        undefined;
    if (
        !requestFilters ||
        !interactivity ||
        !isFilterInteractivityEnabled(interactivity)
    ) {
        return { filters: savedFilters, droppedCount: 0, tileTabUuid };
    }

    const hasTabs = (dashboard.tabs?.length ?? 0) > 0;
    const { filters: unlockedOverrides, droppedCount: droppedLockedCount } =
        stripOverridesForLockedFiltersOnTab(
            savedFilters,
            requestFilters,
            tileTabUuid,
            hasTabs,
        );
    const restrictedIds = getRestrictedFilterIds(savedFilters, interactivity);
    let droppedRestrictedCount = 0;
    const withoutRestricted = (rules: DashboardFilterRule[]) =>
        rules.filter((rule) => {
            if (!restrictedIds.has(rule.id)) return true;
            droppedRestrictedCount += 1;
            return false;
        });
    const safeOverrides: DashboardFilters = {
        dimensions: withoutRestricted(unlockedOverrides.dimensions),
        metrics: withoutRestricted(unlockedOverrides.metrics),
        tableCalculations: withoutRestricted(
            unlockedOverrides.tableCalculations,
        ),
    };
    const keepEnforcedRules = (rules: DashboardFilterRule[]) =>
        rules.filter(
            (rule) =>
                isFilterLockedOnTab(rule, tileTabUuid, hasTabs) ||
                restrictedIds.has(rule.id),
        );

    return {
        filters: {
            dimensions: [
                ...keepEnforcedRules(savedFilters.dimensions),
                ...safeOverrides.dimensions,
            ],
            metrics: [
                ...keepEnforcedRules(savedFilters.metrics),
                ...safeOverrides.metrics,
            ],
            tableCalculations: [
                ...keepEnforcedRules(savedFilters.tableCalculations),
                ...safeOverrides.tableCalculations,
            ],
        },
        droppedCount: droppedLockedCount + droppedRestrictedCount,
        tileTabUuid,
    };
};

/** Filter value search needs filter interactivity, unless the viewer can already query the project's explores */
export const canSearchEmbedDashboardFilterValues = (
    account: AnonymousAccount,
    ability: Pick<Ability, 'can'>,
    projectUuid: string,
): boolean =>
    !!isFilterInteractivityEnabled(account.access.filtering) ||
    ability.can(
        'view',
        subject('Explore', {
            organizationUuid: account.organization.organizationUuid,
            projectUuid,
        }),
    );

/** Whether the field supplies options for a parameter the embed viewer may change */
export const isEmbedParameterOptionsField = (
    account: AnonymousAccount,
    parameterDefinitions: ParameterDefinitions,
    table: string,
    fieldId: string,
): boolean =>
    Object.entries(parameterDefinitions).some(
        ([name, { options_from_dimension: optionsFrom }]) =>
            optionsFrom !== undefined &&
            optionsFrom.model === table &&
            getItemId({
                table: optionsFrom.model,
                name: optionsFrom.dimension,
            }) === fieldId &&
            isParameterAllowedInEmbed(account.access.parameters, name),
    );
