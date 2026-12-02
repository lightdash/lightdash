import {
    addDashboardFiltersToMetricQuery,
    addFiltersToMetricQuery,
    assertUnreachable,
    DimensionType,
    FilterOperator,
    getDashboardFilterRulesForTables,
    getDashboardFiltersForTile,
    getDashboardTileSources,
    getDimensionMapFromTables,
    getExecutableFilterFieldIds,
    getFilterRulesFromGroup,
    getItemId,
    isAndFilterGroup,
    isFilterableDimension,
    isFilterGroup,
    isMergeMetricSource,
    MERGE_TABLE_NAME,
    type CustomDimension,
    type DashboardFieldTarget,
    type DashboardFilterRule,
    type DashboardFilters,
    type DashboardSourceFieldTarget,
    type Explore,
    type FilterableDimension,
    type FilterGroup,
    type FilterGroupItem,
    type Filters,
    type MergeQuery,
    type MergeQuerySource,
} from '@lightdash/common';
import { omit } from 'es-toolkit/compat';
import {
    withSelectedPeriod,
    type DashboardFieldResolver,
} from './dashboardDateFilters';

/** Explores of the merge's metric sources, keyed by source id. */
export type MergeSourceExplores = Record<string, Explore>;

export type MergeDashboardFiltersResult = {
    mergeQuery: MergeQuery;
    /** Every rule that applied to at least one source: the existing tile echo. */
    appliedDashboardFilters: DashboardFilters;
    /** The same rules, keyed by the source they were pushed into. */
    appliedDashboardFiltersBySourceId: Record<string, DashboardFilters>;
    /**
     * Rules that target a merged output column rather than a source field.
     * The merge has no post-join filter stage, so they are refused instead of
     * silently ignored; rules matching neither are dropped like any tile.
     */
    refusedDashboardFilters: DashboardFilterRule[];
    /** Rules a tile mapped onto a source field that cannot run as mapped */
    refusedSourceMappings: RefusedSourceMapping[];
};

export type RefusedSourceMapping = {
    rule: DashboardFilterRule;
    sourceLabel: string;
    reason: 'missing_field' | 'unresolved_period' | 'sources_changed';
};

/** Field ids the merged result exposes, derived the way compilation names them. */
export const getMergeOutputFieldIds = (mergeQuery: MergeQuery): Set<string> =>
    new Set([
        ...mergeQuery.joinKey.map((part) => `${MERGE_TABLE_NAME}_${part.name}`),
        ...mergeQuery.sources.flatMap((source) =>
            isMergeMetricSource(source)
                ? [
                      ...source.metricQuery.metrics,
                      ...source.metricQuery.tableCalculations.map(
                          (calculation) => calculation.name,
                      ),
                  ].map((fieldId) => `${source.id}_${fieldId}`)
                : [],
        ),
        ...mergeQuery.tableCalculations.map(
            (calculation) => `${MERGE_TABLE_NAME}_${calculation.name}`,
        ),
    ]);

const uniqueRules = (rules: DashboardFilterRule[]): DashboardFilterRule[] =>
    rules.filter(
        (rule, index) => rules.findIndex((r) => r.id === rule.id) === index,
    );

export const unionDashboardFilters = (
    bySourceId: Record<string, DashboardFilters>,
): DashboardFilters => {
    const all = Object.values(bySourceId);
    return {
        dimensions: uniqueRules(all.flatMap((f) => f.dimensions)),
        metrics: uniqueRules(all.flatMap((f) => f.metrics)),
        tableCalculations: uniqueRules(all.flatMap((f) => f.tableCalculations)),
    };
};

export const filtersForExplore = (
    explore: Explore,
    rules: DashboardFilters,
    chartCustomDimensions?: CustomDimension[],
): DashboardFilters => {
    const availableFieldIds = getExecutableFilterFieldIds(
        explore,
        chartCustomDimensions,
    );
    return {
        dimensions: getDashboardFilterRulesForTables(
            availableFieldIds,
            rules.dimensions,
        ),
        metrics: getDashboardFilterRulesForTables(
            availableFieldIds,
            rules.metrics,
        ),
        tableCalculations: getDashboardFilterRulesForTables(
            availableFieldIds,
            rules.tableCalculations,
        ),
    };
};

/** Null: the tile made no choice for this source. */
const getSourceChoice = (
    rule: DashboardFilterRule,
    tileUuid: string | null,
    sourceId: string,
): DashboardSourceFieldTarget | false | null => {
    const tileTarget =
        tileUuid === null ? undefined : rule.tileTargets?.[tileUuid];
    return getDashboardTileSources(tileTarget)?.[sourceId] ?? null;
};

/** The rule on the source's own field, as a tile field override moves it. */
const retargetRule = async (
    rule: DashboardFilterRule,
    target: DashboardSourceFieldTarget,
    resolveField: DashboardFieldResolver,
): Promise<DashboardFilterRule> => {
    const { selectedPeriod, sourceTarget, ...settings } = rule.settings ?? {};
    const dashboardTarget: DashboardFieldTarget = sourceTarget ?? rule.target;
    const isMoved = dashboardTarget.fieldId !== target.fieldId;
    const hasSettings = isMoved || Object.keys(settings).length > 0;
    return withSelectedPeriod(
        {
            ...omit(rule, ['settings']),
            target: { fieldId: target.fieldId, tableName: target.tableName },
            ...(hasSettings && {
                settings: {
                    ...settings,
                    ...(isMoved && { sourceTarget: dashboardTarget }),
                },
            }),
        },
        resolveField,
    );
};

/** A date match moved onto a source field takes the dashboard field's period; unknown, it would narrow to one value. */
const isPeriodUnresolved = async (
    rule: DashboardFilterRule,
    field: FilterableDimension,
    resolveField: DashboardFieldResolver,
): Promise<boolean> => {
    const dashboardTarget = rule.settings?.sourceTarget ?? rule.target;
    return (
        dashboardTarget.fieldId !== getItemId(field) &&
        !dashboardTarget.isSqlColumn &&
        (rule.operator === FilterOperator.EQUALS ||
            rule.operator === FilterOperator.NOT_EQUALS) &&
        (field.type === DimensionType.DATE ||
            field.type === DimensionType.TIMESTAMP) &&
        (await resolveField(dashboardTarget)) === undefined
    );
};

/** A saved choice names a source the merge no longer has: its ids changed. */
const hasRemovedSource = (
    rule: DashboardFilterRule,
    tileUuid: string | null,
    currentSourceIds: Set<string>,
): boolean =>
    tileUuid !== null &&
    Object.keys(
        getDashboardTileSources(rule.tileTargets?.[tileUuid]) ?? {},
    ).some((sourceId) => !currentSourceIds.has(sourceId));

/** A source's dimension rules: tile choices first, then the fields it has. */
const getSourceDimensionRules = async ({
    tileUuid,
    sourceId,
    currentSourceIds,
    rules,
    explore,
    chartCustomDimensions,
    resolveField,
}: {
    tileUuid: string | null;
    sourceId: string;
    currentSourceIds: Set<string>;
    rules: DashboardFilterRule[];
    explore: Explore;
    chartCustomDimensions: CustomDimension[] | undefined;
    resolveField: DashboardFieldResolver;
}): Promise<{
    applied: DashboardFilterRule[];
    refused: RefusedSourceMapping[];
}> => {
    const availableFieldIds = getExecutableFilterFieldIds(
        explore,
        chartCustomDimensions,
    );
    const dimensions = getDimensionMapFromTables(explore.tables);
    const results = await Promise.all(
        rules.map(
            async (
                rule,
            ): Promise<
                | { applied: DashboardFilterRule[] }
                | { refused: RefusedSourceMapping }
            > => {
                const choice = getSourceChoice(rule, tileUuid, sourceId);
                if (choice === false) return { applied: [] };
                // Unlisted after the ids changed: the field match could leak its rows
                if (
                    choice === null &&
                    hasRemovedSource(rule, tileUuid, currentSourceIds)
                ) {
                    return {
                        refused: {
                            rule,
                            sourceLabel: explore.label,
                            reason: 'sources_changed',
                        },
                    };
                }
                if (choice === null) {
                    return {
                        applied: getDashboardFilterRulesForTables(
                            availableFieldIds,
                            [rule],
                        ),
                    };
                }
                // Skipping the source would leave its rows unfiltered
                const field = dimensions[choice.fieldId];
                if (!field || !isFilterableDimension(field)) {
                    return {
                        refused: {
                            rule,
                            sourceLabel: explore.label,
                            reason: 'missing_field',
                        },
                    };
                }
                if (await isPeriodUnresolved(rule, field, resolveField)) {
                    return {
                        refused: {
                            rule,
                            sourceLabel: explore.label,
                            reason: 'unresolved_period',
                        },
                    };
                }
                return {
                    applied: [await retargetRule(rule, choice, resolveField)],
                };
            },
        ),
    );
    return {
        applied: results.flatMap((result) =>
            'applied' in result ? result.applied : [],
        ),
        refused: results.flatMap((result) =>
            'refused' in result ? [result.refused] : [],
        ),
    };
};

/**
 * Pushes a tile's dashboard filters into each source before the join, as an
 * ordinary tile applies them. A null `tileUuid` (data-app chart) ignores tile targets.
 */
export const applyDashboardFiltersToMergeQuery = async ({
    tileUuid,
    mergeQuery,
    dashboardFilters,
    exploreBySourceId,
    resolveField,
}: {
    tileUuid: string | null;
    mergeQuery: MergeQuery;
    dashboardFilters: DashboardFilters;
    exploreBySourceId: MergeSourceExplores;
    /** Resolves the fields a date rule moves between, for its period */
    resolveField: DashboardFieldResolver;
}): Promise<MergeDashboardFiltersResult> => {
    const tileFilters =
        tileUuid === null
            ? dashboardFilters
            : getDashboardFiltersForTile(tileUuid, dashboardFilters);

    const appliedDashboardFiltersBySourceId: Record<string, DashboardFilters> =
        {};
    const refusedSourceMappings: RefusedSourceMapping[] = [];
    const currentSourceIds = new Set(
        mergeQuery.sources.filter(isMergeMetricSource).map(({ id }) => id),
    );
    const sources = await Promise.all(
        mergeQuery.sources.map(async (source): Promise<MergeQuerySource> => {
            const explore = isMergeMetricSource(source)
                ? exploreBySourceId[source.id]
                : undefined;
            if (!isMergeMetricSource(source) || explore === undefined) {
                return source;
            }
            const dimensionRules = await getSourceDimensionRules({
                tileUuid,
                sourceId: source.id,
                currentSourceIds,
                rules: tileFilters.dimensions,
                explore,
                chartCustomDimensions: source.metricQuery.customDimensions,
                resolveField,
            });
            refusedSourceMappings.push(...dimensionRules.refused);
            const applied: DashboardFilters = {
                ...filtersForExplore(
                    explore,
                    tileFilters,
                    source.metricQuery.customDimensions,
                ),
                dimensions: dimensionRules.applied,
            };
            appliedDashboardFiltersBySourceId[source.id] = applied;
            if (
                applied.dimensions.length === 0 &&
                applied.metrics.length === 0 &&
                applied.tableCalculations.length === 0
            ) {
                return source;
            }
            return {
                ...source,
                metricQuery: addDashboardFiltersToMetricQuery(
                    source.metricQuery,
                    applied,
                    explore,
                ),
            };
        }),
    );

    const appliedDashboardFilters = unionDashboardFilters(
        Object.fromEntries(
            mergeQuery.sources.flatMap((source) =>
                appliedDashboardFiltersBySourceId[source.id]
                    ? [
                          [
                              source.id,
                              appliedDashboardFiltersBySourceId[source.id],
                          ],
                      ]
                    : [],
            ),
        ),
    );
    const appliedIds = new Set(
        [
            ...appliedDashboardFilters.dimensions,
            ...appliedDashboardFilters.metrics,
            ...appliedDashboardFilters.tableCalculations,
        ].map((rule) => rule.id),
    );
    const outputFieldIds = getMergeOutputFieldIds(mergeQuery);
    const refusedDashboardFilters = [
        ...tileFilters.dimensions,
        ...tileFilters.metrics,
        ...tileFilters.tableCalculations,
    ].filter(
        (rule) =>
            !appliedIds.has(rule.id) && outputFieldIds.has(rule.target.fieldId),
    );

    return {
        mergeQuery: { ...mergeQuery, sources },
        appliedDashboardFilters,
        appliedDashboardFiltersBySourceId,
        refusedDashboardFilters,
        refusedSourceMappings,
    };
};

const getRefusalReason = (reason: RefusedSourceMapping['reason']): string => {
    switch (reason) {
        case 'missing_field':
            return 'whose chosen field no longer exists';
        case 'unresolved_period':
            return "as the filter's own date field cannot be found to match its period";
        case 'sources_changed':
            return "as the chart's sources changed: choose the filter's sources again";
        default:
            return assertUnreachable(reason, 'Unknown refusal reason');
    }
};

/** The message a tile's unrunnable source mapping surfaces with. */
export const formatRefusedMergeSourceMappings = (
    refused: RefusedSourceMapping[],
): string =>
    `This merged chart cannot apply ${refused
        .map(
            ({ rule, sourceLabel, reason }) =>
                `the dashboard filter on ${rule.label ?? rule.target.fieldId} to ${sourceLabel}, ${getRefusalReason(reason)}`,
        )
        .join('; ')}. Choose its field again in the filter's tile settings.`;

/** The message a refused merged-column filter surfaces with. */
export const formatRefusedMergeDashboardFilters = (
    refused: DashboardFilterRule[],
): string =>
    `This merged chart cannot apply the dashboard filter on ${refused
        .map((rule) => rule.label ?? rule.target.fieldId)
        .join(
            ', ',
        )}: it targets a merged column, and merged charts can only be filtered on their sources' fields. Remove it from this tile.`;

/**
 * Keeps the part of a filter group a source can evaluate. AND members are
 * independent narrowings, so unknown ones drop out; an OR group is one
 * predicate, so it is kept whole or not at all.
 */
const pruneFilterGroup = (
    group: FilterGroup | undefined,
    availableFieldIds: Set<string>,
): FilterGroup | undefined => {
    if (group === undefined) return undefined;
    if (!isAndFilterGroup(group)) {
        const resolvable = getFilterRulesFromGroup(group).every((rule) =>
            availableFieldIds.has(rule.target.fieldId),
        );
        return resolvable ? group : undefined;
    }
    const and = group.and.flatMap((item): FilterGroupItem[] => {
        if (isFilterGroup(item)) {
            const pruned = pruneFilterGroup(item, availableFieldIds);
            return pruned === undefined ? [] : [pruned];
        }
        return availableFieldIds.has(item.target.fieldId) ? [item] : [];
    });
    return and.length === 0 ? undefined : { id: group.id, and };
};

/**
 * ANDs saved-chart filter overrides (a scheduler's chart filters) onto every
 * source that has the field, so the narrowing reaches both sides of the join.
 * The primary source takes the overrides whole, as the chart does on its own,
 * so an unknown field still fails the run the way an ordinary chart run does.
 */
export const applyFilterOverridesToMergeQuery = ({
    mergeQuery,
    filterOverrides,
    exploreBySourceId,
}: {
    mergeQuery: MergeQuery;
    filterOverrides: Filters;
    exploreBySourceId: MergeSourceExplores;
}): MergeQuery => {
    const sources = mergeQuery.sources.map(
        (source, index): MergeQuerySource => {
            const explore = isMergeMetricSource(source)
                ? exploreBySourceId[source.id]
                : undefined;
            if (!isMergeMetricSource(source) || explore === undefined) {
                return source;
            }
            if (index === 0) {
                return {
                    ...source,
                    metricQuery: addFiltersToMetricQuery(
                        source.metricQuery,
                        filterOverrides,
                    ),
                };
            }
            const availableFieldIds = new Set(
                getExecutableFilterFieldIds(explore),
            );
            const pruned: Filters = {
                dimensions: pruneFilterGroup(
                    filterOverrides.dimensions,
                    availableFieldIds,
                ),
                metrics: pruneFilterGroup(
                    filterOverrides.metrics,
                    availableFieldIds,
                ),
                tableCalculations: pruneFilterGroup(
                    filterOverrides.tableCalculations,
                    availableFieldIds,
                ),
            };
            if (
                pruned.dimensions === undefined &&
                pruned.metrics === undefined &&
                pruned.tableCalculations === undefined
            ) {
                return source;
            }
            return {
                ...source,
                metricQuery: addFiltersToMetricQuery(
                    source.metricQuery,
                    pruned,
                ),
            };
        },
    );
    return { ...mergeQuery, sources };
};
