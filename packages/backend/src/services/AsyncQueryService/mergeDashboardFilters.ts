import {
    addDashboardFiltersToMetricQuery,
    addFiltersToMetricQuery,
    getDashboardFilterRulesForTables,
    getDashboardFiltersForTile,
    getDimensionMapFromTables,
    getExecutableFilterFieldIds,
    getFilterRulesFromGroup,
    getItemId,
    isAndFilterGroup,
    isFilterableDimension,
    isFilterGroup,
    isMergeMetricSource,
    MERGE_TABLE_NAME,
    type CompiledDimension,
    type DashboardFilterRule,
    type DashboardFilters,
    type Explore,
    type FilterGroup,
    type FilterGroupItem,
    type FilterRule,
    type Filters,
    type MergeJoinKeyPart,
    type MergeQuery,
    type MergeQuerySource,
} from '@lightdash/common';

/** Explores of the merge's metric sources, keyed by source id. */
export type MergeSourceExplores = Record<string, Explore>;

export type MergeDashboardFiltersResult = {
    mergeQuery: MergeQuery;
    /** Every rule that applied to at least one source: the existing tile echo. */
    appliedDashboardFilters: DashboardFilters;
    /** The same rules, keyed by the source they were pushed into. */
    appliedDashboardFiltersBySourceId: Record<string, DashboardFilters>;
    /**
     * Ids of the rules a source received through a join key, not its own
     * field: the echo under that source carries the retargeted field.
     */
    joinKeyFilterIdsBySourceId: Record<string, string[]>;
    /**
     * Rules that target a merged output column rather than a source field.
     * The merge has no post-join filter stage, so they are refused instead of
     * silently ignored; rules matching neither are dropped like any tile.
     */
    refusedDashboardFilters: DashboardFilterRule[];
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
): DashboardFilters => {
    const availableFieldIds = getExecutableFilterFieldIds(explore);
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

type DimensionsById = Record<string, CompiledDimension>;

const getFilterableDimensions = (explore: Explore): DimensionsById =>
    Object.fromEntries(
        Object.entries(getDimensionMapFromTables(explore.tables)).filter(
            ([, dimension]) => isFilterableDimension(dimension),
        ),
    );

/** A date interval's base date field id, or the field itself. */
const getBaseFieldId = (
    dimensions: DimensionsById,
    fieldId: string,
): string => {
    const dimension = dimensions[fieldId];
    return dimension?.timeIntervalBaseDimensionName
        ? getItemId({
              table: dimension.table,
              name: dimension.timeIntervalBaseDimensionName,
          })
        : fieldId;
};

/**
 * The field in `to` that matches `fieldId` in `from` through a join key
 * part: the key field itself, or its base date or another interval of it.
 */
const mapFieldAcrossJoinKey = ({
    fieldId,
    part,
    from,
    to,
}: {
    fieldId: string;
    part: MergeJoinKeyPart;
    from: { id: string; dimensions: DimensionsById };
    to: { id: string; dimensions: DimensionsById };
}): string | null => {
    const fromKey = part.fieldIdBySourceId[from.id];
    const toKey = part.fieldIdBySourceId[to.id];
    if (fromKey === undefined || toKey === undefined) return null;
    if (fieldId === fromKey) return to.dimensions[toKey] ? toKey : null;

    const fromBase = getBaseFieldId(from.dimensions, fromKey);
    if (getBaseFieldId(from.dimensions, fieldId) !== fromBase) return null;
    const toBase = getBaseFieldId(to.dimensions, toKey);
    const { timeInterval } = from.dimensions[fieldId] ?? {};
    if (fieldId === fromBase || timeInterval === undefined) {
        return to.dimensions[toBase] ? toBase : null;
    }
    const match = Object.entries(to.dimensions).find(
        ([id, dimension]) =>
            dimension.timeInterval === timeInterval &&
            getBaseFieldId(to.dimensions, id) === toBase,
    );
    return match ? match[0] : null;
};

const findJoinKeyTarget = ({
    fieldId,
    joinKey,
    from,
    to,
}: {
    fieldId: string;
    joinKey: MergeJoinKeyPart[];
    from: { id: string; dimensions: DimensionsById };
    to: { id: string; dimensions: DimensionsById };
}): CompiledDimension | null => {
    for (const part of joinKey) {
        const mapped = mapFieldAcrossJoinKey({ fieldId, part, from, to });
        if (mapped !== null) return to.dimensions[mapped];
    }
    return null;
};

/**
 * Pushes a tile's dashboard filters down into every source that has the
 * field, before the join, with the semantics an ordinary tile gets: dimension
 * filters as WHERE, metric filters as HAVING, same-field dashboard filters
 * overriding chart filters. A dimension filter on a join key also reaches
 * every other source through the field that source joins on (its base date
 * or another interval of it, for a date key), so the join stays aligned and
 * a shared key needs one dashboard filter. Result sources are already
 * materialized and cannot be re-filtered, so they are left untouched.
 *
 * `tileUuid` is null when the filters were not authored against a tile (a
 * data-app chart), in which case tile targets are not consulted.
 */
export const applyDashboardFiltersToMergeQuery = ({
    tileUuid,
    mergeQuery,
    dashboardFilters,
    exploreBySourceId,
}: {
    tileUuid: string | null;
    mergeQuery: MergeQuery;
    dashboardFilters: DashboardFilters;
    exploreBySourceId: MergeSourceExplores;
}): MergeDashboardFiltersResult => {
    const tileFilters =
        tileUuid === null
            ? dashboardFilters
            : getDashboardFiltersForTile(tileUuid, dashboardFilters);

    const metricSources = mergeQuery.sources.flatMap((source) => {
        const explore = isMergeMetricSource(source)
            ? exploreBySourceId[source.id]
            : undefined;
        return isMergeMetricSource(source) && explore !== undefined
            ? [
                  {
                      source,
                      explore,
                      dimensions: getFilterableDimensions(explore),
                  },
              ]
            : [];
    });
    const directBySourceId: Record<string, DashboardFilters> =
        Object.fromEntries(
            metricSources.map(({ source, explore }) => [
                source.id,
                filtersForExplore(explore, tileFilters),
            ]),
        );

    // A dimension rule on a join key reaches every source through the field
    // that source joins on, so a shared key needs one dashboard filter.
    const joinKeyFilterIdsBySourceId: Record<string, string[]> = {};
    const appliedDashboardFiltersBySourceId: Record<string, DashboardFilters> =
        Object.fromEntries(
            metricSources.map(({ source, dimensions }) => {
                const direct = directBySourceId[source.id];
                const directIds = new Set(direct.dimensions.map((r) => r.id));
                const viaJoinKey = metricSources.flatMap((from) =>
                    from.source.id === source.id
                        ? []
                        : directBySourceId[from.source.id].dimensions.flatMap(
                              (rule): DashboardFilterRule[] => {
                                  if (directIds.has(rule.id)) return [];
                                  const target = findJoinKeyTarget({
                                      fieldId: rule.target.fieldId,
                                      joinKey: mergeQuery.joinKey,
                                      from: {
                                          id: from.source.id,
                                          dimensions: from.dimensions,
                                      },
                                      to: { id: source.id, dimensions },
                                  });
                                  if (target === null) return [];
                                  directIds.add(rule.id);
                                  return [
                                      {
                                          ...rule,
                                          target: {
                                              fieldId: getItemId(target),
                                              tableName: target.table,
                                          },
                                      },
                                  ];
                              },
                          ),
                );
                if (viaJoinKey.length > 0) {
                    joinKeyFilterIdsBySourceId[source.id] = viaJoinKey.map(
                        (r) => r.id,
                    );
                }
                return [
                    source.id,
                    {
                        ...direct,
                        dimensions: [...direct.dimensions, ...viaJoinKey],
                    },
                ];
            }),
        );

    const sources = mergeQuery.sources.map((source): MergeQuerySource => {
        const applied = appliedDashboardFiltersBySourceId[source.id];
        const explore = exploreBySourceId[source.id];
        if (
            !isMergeMetricSource(source) ||
            applied === undefined ||
            explore === undefined ||
            (applied.dimensions.length === 0 &&
                applied.metrics.length === 0 &&
                applied.tableCalculations.length === 0)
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
    });

    const appliedDashboardFilters = unionDashboardFilters(directBySourceId);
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
        joinKeyFilterIdsBySourceId,
        refusedDashboardFilters,
    };
};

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
 * Keeps the part of a filter group a source can evaluate, retargeting a rule
 * on a join key to that source's key field. AND members are independent
 * narrowings, so unknown ones drop out; an OR group is one predicate, so it
 * is kept whole or not at all.
 */
const pruneFilterGroup = (
    group: FilterGroup | undefined,
    resolveFieldId: (fieldId: string) => string | null,
): FilterGroup | undefined => {
    if (group === undefined) return undefined;
    const retarget = (item: FilterRule): FilterRule | null => {
        const fieldId = resolveFieldId(item.target.fieldId);
        if (fieldId === null) return null;
        return fieldId === item.target.fieldId
            ? item
            : { ...item, target: { ...item.target, fieldId } };
    };
    if (!isAndFilterGroup(group)) {
        const or = group.or.map((item) =>
            isFilterGroup(item)
                ? pruneFilterGroup(item, resolveFieldId)
                : retarget(item),
        );
        const kept = or.filter(
            (item): item is FilterGroupItem =>
                item !== null && item !== undefined,
        );
        return kept.length === or.length
            ? { id: group.id, or: kept }
            : undefined;
    }
    const and = group.and.flatMap((item): FilterGroupItem[] => {
        const kept = isFilterGroup(item)
            ? pruneFilterGroup(item, resolveFieldId)
            : retarget(item);
        return kept === null || kept === undefined ? [] : [kept];
    });
    return and.length === 0 ? undefined : { id: group.id, and };
};

/**
 * ANDs saved-chart filter overrides (a scheduler's chart filters) onto every
 * source that has the field, or the matching join-key field, so the narrowing
 * reaches both sides of the join.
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
            const primary = mergeQuery.sources[0];
            const primaryExplore = exploreBySourceId[primary.id];
            const from = primaryExplore && {
                id: primary.id,
                dimensions: getFilterableDimensions(primaryExplore),
            };
            const to = {
                id: source.id,
                dimensions: getFilterableDimensions(explore),
            };
            const resolveFieldId = (fieldId: string): string | null => {
                if (availableFieldIds.has(fieldId)) return fieldId;
                if (!from) return null;
                const target = findJoinKeyTarget({
                    fieldId,
                    joinKey: mergeQuery.joinKey,
                    from,
                    to,
                });
                return target ? getItemId(target) : null;
            };
            const pruned: Filters = {
                dimensions: pruneFilterGroup(
                    filterOverrides.dimensions,
                    resolveFieldId,
                ),
                metrics: pruneFilterGroup(filterOverrides.metrics, (fieldId) =>
                    availableFieldIds.has(fieldId) ? fieldId : null,
                ),
                tableCalculations: pruneFilterGroup(
                    filterOverrides.tableCalculations,
                    (fieldId) =>
                        availableFieldIds.has(fieldId) ? fieldId : null,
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
