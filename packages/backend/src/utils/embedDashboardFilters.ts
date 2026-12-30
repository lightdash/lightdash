import { subject, type Ability } from '@casl/ability';
import {
    assertUnreachable,
    canAddDashboardFiltersInEmbed,
    FilterInteractivityValues,
    getEmbedWriteSpaceUuids,
    getFilterInteractivityValue,
    getItemId,
    isFilterInteractivityEnabled,
    isFilterLockedOnTab,
    isFilterRule,
    isParameterAllowedInEmbed,
    stripOverridesForLockedFiltersOnTab,
    type AndFilterGroup,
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

export type EmbedFilterValueSearchScope =
    | 'anyField'
    | 'allowedFilterFields'
    | 'none';

/** Filter value search follows filter interactivity, unless the viewer can already query the project's explores */
export const getEmbedFilterValueSearchScope = (
    account: AnonymousAccount,
    ability: Pick<Ability, 'can'>,
    projectUuid: string,
): EmbedFilterValueSearchScope => {
    const { filtering } = account.access;
    const isInteractive = !!isFilterInteractivityEnabled(filtering);
    // Viewers who can't add filters only ever edit the allowed ones
    const isLimitedToAllowedFilters =
        !!filtering &&
        getFilterInteractivityValue(filtering.enabled) ===
            FilterInteractivityValues.some &&
        !canAddDashboardFiltersInEmbed(filtering);
    if (isInteractive && !isLimitedToAllowedFilters) return 'anyField';
    const canViewExplores = ability.can(
        'view',
        subject('Explore', {
            organizationUuid: account.organization.organizationUuid,
            projectUuid,
        }),
    );
    if (canViewExplores) return 'anyField';
    return isInteractive ? 'allowedFilterFields' : 'none';
};

type EmbedSearchDashboard = Pick<DashboardDAO, 'filters' | 'spaceUuid'>;

/** Whether the token's write actor can edit the dashboard, where the embed shows its filter editor */
const canEmbedEditDashboard = (
    account: AnonymousAccount,
    dashboard: EmbedSearchDashboard,
): boolean =>
    account.embedWriteContext?.canUpdateDashboard === true &&
    getEmbedWriteSpaceUuids(account.authentication.data.writeActions).includes(
        dashboard.spaceUuid,
    );

/** Whether the scope covers this field: any field, or only the ones allowed saved filters target */
export const canSearchEmbedFilterField = (
    scope: EmbedFilterValueSearchScope,
    account: AnonymousAccount,
    dashboard: EmbedSearchDashboard,
    fieldId: string,
): boolean => {
    switch (scope) {
        case 'anyField':
            return true;
        case 'none':
            return false;
        case 'allowedFilterFields': {
            // An editor adds saved filters on any field
            if (canEmbedEditDashboard(account, dashboard)) return true;
            const allowedIds = new Set(
                account.access.filtering?.allowedFilters ?? [],
            );
            return dashboard.filters.dimensions.some(
                (filter) =>
                    allowedIds.has(filter.id) &&
                    filter.target.fieldId === fieldId,
            );
        }
        default:
            return assertUnreachable(
                scope,
                'Unknown embed filter value search scope',
            );
    }
};

/** Sibling rules narrow a value search, so one on a field the token can't search would reveal its values */
export const getEmbedSearchSiblingFilters = (
    scope: EmbedFilterValueSearchScope,
    account: AnonymousAccount,
    dashboard: EmbedSearchDashboard,
    filters: AndFilterGroup | undefined,
): AndFilterGroup | undefined => {
    if (scope === 'anyField' || !filters || !Array.isArray(filters.and)) {
        return filters;
    }
    return {
        ...filters,
        and: filters.and.filter(
            (filter) =>
                isFilterRule(filter) &&
                canSearchEmbedFilterField(
                    scope,
                    account,
                    dashboard,
                    filter.target.fieldId,
                ),
        ),
    };
};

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
