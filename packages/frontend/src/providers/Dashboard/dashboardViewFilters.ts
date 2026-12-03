import {
    createDashboardFilterRuleFromField,
    isFilterLockedOnTab,
    type DashboardFilterRule,
    type DashboardFilters,
    type DashboardViewFilter,
    type FilterableDimension,
    type Metric,
} from '@lightdash/common';

type FilterUpdate = {
    index: number;
    isTemporary: boolean;
    filter: DashboardFilterRule;
};

export type DashboardViewFiltersPlan =
    | { ok: true; updates: FilterUpdate[]; additions: DashboardFilterRule[] }
    | { ok: false; error: string };

type PlanArgs = {
    requested: DashboardViewFilter[];
    savedFilters: DashboardFilters;
    temporaryFilters: DashboardFilters;
    fieldsById: Record<string, FilterableDimension>;
    fieldsByTileUuid: Record<
        string,
        (FilterableDimension | Metric)[] | undefined
    >;
    activeTabUuid: string | undefined;
    hasTabs: boolean;
};

const withRequest = (
    rule: DashboardFilterRule,
    { operator, values, settings }: DashboardViewFilter,
): DashboardFilterRule => ({
    ...rule,
    operator,
    values: values ?? undefined,
    settings: settings ?? undefined,
    disabled: false,
});

const findByField = (rules: DashboardFilterRule[], fieldId: string): number =>
    rules.findIndex(({ target }) => target.fieldId === fieldId);

/**
 * Works out how a viewer's filter request lands on the dashboard: a filter the
 * dashboard already has on the field is changed in place, any other field gets
 * a temporary filter. Nothing is applied when one of them cannot be.
 */
export const planDashboardViewFilters = ({
    requested,
    savedFilters,
    temporaryFilters,
    fieldsById,
    fieldsByTileUuid,
    activeTabUuid,
    hasTabs,
}: PlanArgs): DashboardViewFiltersPlan => {
    const steps = requested.map(
        (
            request,
        ):
            | { kind: 'update'; update: FilterUpdate }
            | { kind: 'add'; filter: DashboardFilterRule }
            | { kind: 'error'; error: string } => {
            const savedIndex = findByField(
                savedFilters.dimensions,
                request.fieldId,
            );
            if (savedIndex >= 0) {
                const saved = savedFilters.dimensions[savedIndex];
                return isFilterLockedOnTab(saved, activeTabUuid, hasTabs)
                    ? {
                          kind: 'error',
                          error: `The filter on "${request.fieldId}" is locked by the dashboard's editor.`,
                      }
                    : {
                          kind: 'update',
                          update: {
                              index: savedIndex,
                              isTemporary: false,
                              filter: withRequest(saved, request),
                          },
                      };
            }
            const temporaryIndex = findByField(
                temporaryFilters.dimensions,
                request.fieldId,
            );
            if (temporaryIndex >= 0) {
                return {
                    kind: 'update',
                    update: {
                        index: temporaryIndex,
                        isTemporary: true,
                        filter: withRequest(
                            temporaryFilters.dimensions[temporaryIndex],
                            request,
                        ),
                    },
                };
            }
            const field = fieldsById[request.fieldId];
            return field
                ? {
                      kind: 'add',
                      filter: withRequest(
                          createDashboardFilterRuleFromField({
                              field,
                              availableTileFilters: fieldsByTileUuid,
                              isTemporary: true,
                          }),
                          request,
                      ),
                  }
                : {
                      kind: 'error',
                      error: `"${request.fieldId}" cannot be filtered on this dashboard.`,
                  };
        },
    );
    const errors = steps.flatMap((step) =>
        step.kind === 'error' ? [step.error] : [],
    );
    if (errors.length > 0) return { ok: false, error: errors.join(' ') };
    return {
        ok: true,
        updates: steps.flatMap((step) =>
            step.kind === 'update' ? [step.update] : [],
        ),
        additions: steps.flatMap((step) =>
            step.kind === 'add' ? [step.filter] : [],
        ),
    };
};

const describeRule = ({
    label,
    target,
    operator,
    values,
    settings,
    disabled,
}: DashboardFilterRule): string =>
    [
        label ? `- ${label} (${target.fieldId})` : `- ${target.fieldId}`,
        disabled ? 'not set' : operator,
        ...(disabled || !values || values.length === 0
            ? []
            : [JSON.stringify(values)]),
        ...(disabled || !settings ? [] : [JSON.stringify(settings)]),
    ].join(' ');

/** The dimension filters in effect, one per line, for the agent to read back. */
export const describeDashboardFilters = (
    savedFilters: DashboardFilters,
    temporaryFilters: DashboardFilters,
): string => {
    const rules = [...savedFilters.dimensions, ...temporaryFilters.dimensions];
    return rules.length === 0
        ? 'No filters are in effect on the dashboard.'
        : [
              'Filters now in effect on the dashboard, for this view only:',
              ...rules.map(describeRule),
          ].join('\n');
};
