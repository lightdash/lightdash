import {
    DimensionType,
    FilterOperator,
    findFieldByIdInExplore,
    getDashboardFiltersForTile,
    isDimension,
    isExploreError,
    TimeFrames,
    UnitOfTime,
    type DashboardFieldTarget,
    type DashboardFilterRule,
    type DashboardFilters,
    type DateFilterSettings,
    type Explore,
    type ExploreError,
    type Field,
} from '@lightdash/common';

const selectedPeriods: Partial<
    Record<TimeFrames, DateFilterSettings['selectedPeriod']>
> = {
    [TimeFrames.WEEK]: UnitOfTime.weeks,
    [TimeFrames.MONTH]: UnitOfTime.months,
    [TimeFrames.QUARTER]: UnitOfTime.quarters,
    [TimeFrames.YEAR]: UnitOfTime.years,
};

const periodOrder = [
    TimeFrames.WEEK,
    TimeFrames.MONTH,
    TimeFrames.QUARTER,
    TimeFrames.YEAR,
];

export type DashboardFieldResolver = (
    target: DashboardFieldTarget,
) => Promise<Field | undefined>;

/** Looks a target's field up in `explores` first, else in the explore that has its table. */
export const createDashboardFieldResolver = ({
    explores,
    findExploreContainingTable,
}: {
    explores: Explore[];
    findExploreContainingTable: (
        tableName: string,
    ) => Promise<Explore | ExploreError | undefined>;
}): DashboardFieldResolver => {
    const exploresByTable = new Map<
        string,
        Promise<Explore | ExploreError | undefined>
    >();
    return async (target) => {
        if (target.isSqlColumn) {
            return undefined;
        }
        const localField = explores
            .map((explore) => findFieldByIdInExplore(explore, target.fieldId))
            .find((field) => field !== undefined);
        if (localField) {
            return localField;
        }
        if (!exploresByTable.has(target.tableName)) {
            exploresByTable.set(
                target.tableName,
                findExploreContainingTable(target.tableName),
            );
        }
        const fieldExplore = await exploresByTable.get(target.tableName);
        return fieldExplore && !isExploreError(fieldExplore)
            ? findFieldByIdInExplore(fieldExplore, target.fieldId)
            : undefined;
    };
};

/**
 * A rule moved off its dashboard field onto a finer date field matches the
 * dashboard field's whole period: a month picked, every day of that month.
 */
export const withSelectedPeriod = async <F extends DashboardFilterRule>(
    filter: F,
    resolveField: DashboardFieldResolver,
): Promise<F> => {
    const source: DashboardFieldTarget | undefined =
        filter.settings?.sourceTarget;
    if (
        !source ||
        source.isSqlColumn ||
        source.fieldId === filter.target.fieldId ||
        (filter.operator !== FilterOperator.EQUALS &&
            filter.operator !== FilterOperator.NOT_EQUALS)
    ) {
        return filter;
    }
    const sourceField = await resolveField(source);
    if (
        !sourceField ||
        !isDimension(sourceField) ||
        sourceField.type !== DimensionType.DATE ||
        !sourceField.timeInterval
    ) {
        return filter;
    }
    const selectedPeriod = selectedPeriods[sourceField.timeInterval];
    if (!selectedPeriod) {
        return filter;
    }
    const targetField = await resolveField(filter.target);
    if (!filter.target.isSqlColumn && !targetField) {
        return filter;
    }
    if (
        targetField &&
        isDimension(targetField) &&
        targetField.timeInterval &&
        periodOrder.indexOf(targetField.timeInterval) >=
            periodOrder.indexOf(sourceField.timeInterval)
    ) {
        return filter;
    }
    return {
        ...filter,
        settings: { ...filter.settings, selectedPeriod },
    };
};

export const resolveDashboardDateFilters = async ({
    tileUuid,
    dashboardFilters,
    explore,
    findExploreContainingTable,
}: {
    tileUuid: string;
    dashboardFilters: DashboardFilters;
    explore?: Explore;
    findExploreContainingTable: (
        tableName: string,
    ) => Promise<Explore | ExploreError | undefined>;
}): Promise<DashboardFilters> => {
    const tileFilters = getDashboardFiltersForTile(tileUuid, dashboardFilters);
    const resolveField = createDashboardFieldResolver({
        explores: explore ? [explore] : [],
        findExploreContainingTable,
    });
    const dimensions = await Promise.all(
        tileFilters.dimensions.map((filter) =>
            withSelectedPeriod(filter, resolveField),
        ),
    );
    return { ...tileFilters, dimensions };
};
