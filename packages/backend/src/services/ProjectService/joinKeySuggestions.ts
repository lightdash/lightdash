import {
    getDashboardFilterableFieldKey,
    getDimensionMapFromTables,
    getItemId,
    isFilterableDimension,
    type DashboardAvailableFilters,
    type DashboardTileSource,
    type Explore,
    type FilterableDimension,
    type MergeJoinKeyPart,
    type StoredMergeSources,
} from '@lightdash/common';

type DimensionsById = Record<string, FilterableDimension>;

type JoinKeySide = { id: string; dimensions: DimensionsById };

const getFilterableDimensions = (explore: Explore): DimensionsById =>
    Object.fromEntries(
        Object.entries(getDimensionMapFromTables(explore.tables)).flatMap(
            ([fieldId, dimension]) =>
                isFilterableDimension(dimension) ? [[fieldId, dimension]] : [],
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
 * The field in `to` matching `fieldId` in `from` through a join key part: the
 * key itself, its base date, or the same standard interval of that date.
 */
const mapFieldAcrossJoinKey = ({
    fieldId,
    part,
    from,
    to,
}: {
    fieldId: string;
    part: MergeJoinKeyPart;
    from: JoinKeySide;
    to: JoinKeySide;
}): string | null => {
    const fromKey = part.fieldIdBySourceId[from.id];
    const toKey = part.fieldIdBySourceId[to.id];
    if (fromKey === undefined || toKey === undefined) return null;
    if (fieldId === fromKey) return to.dimensions[toKey] ? toKey : null;

    const fromBase = getBaseFieldId(from.dimensions, fromKey);
    if (getBaseFieldId(from.dimensions, fieldId) !== fromBase) return null;
    const toBase = getBaseFieldId(to.dimensions, toKey);
    if (fieldId === fromBase) return to.dimensions[toBase] ? toBase : null;
    const { timeInterval } = from.dimensions[fieldId] ?? {};
    if (timeInterval === undefined) return null;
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
    from: JoinKeySide;
    to: JoinKeySide;
}): FilterableDimension | null => {
    const isExact = (part: MergeJoinKeyPart) =>
        part.fieldIdBySourceId[from.id] === fieldId;
    // An exact key match wins over another key on the same base date
    const parts = [
        ...joinKey.filter(isExact),
        ...joinKey.filter((part) => !isExact(part)),
    ];
    for (const part of parts) {
        const mapped = mapFieldAcrossJoinKey({ fieldId, part, from, to });
        if (mapped !== null) return to.dimensions[mapped];
    }
    return null;
};

type MergeTile = {
    exploresByName: Record<string, Explore | undefined>;
    /** Each explore's filterable fields as allFilterableFields holds them */
    filterableFieldsByExplore: Record<string, FilterableDimension[]>;
};

const getMergeFilterSources = ({
    mergeSources,
    exploresByName,
    filterableFieldsByExplore,
    filterIndexMap,
}: MergeTile & {
    mergeSources: StoredMergeSources;
    filterIndexMap: Record<string, number>;
}): DashboardTileSource[] => {
    const sides = mergeSources.sources.flatMap(({ id, exploreName }) => {
        const explore = exploresByName[exploreName];
        return explore
            ? [
                  {
                      id,
                      explore,
                      dimensions: getFilterableDimensions(explore),
                      fields: filterableFieldsByExplore[exploreName] ?? [],
                  },
              ]
            : [];
    });
    const isLabelShared = (label: string) =>
        sides.filter((side) => side.explore.label === label).length > 1;
    const listed = sides.map((to): DashboardTileSource => {
        const joinKeyTargetByFieldId: Record<string, string> = {};
        const hiddenKeyFields: Record<string, FilterableDimension> = {};
        for (const from of sides) {
            if (from.id !== to.id) {
                for (const fieldId of Object.keys(from.dimensions)) {
                    const target =
                        fieldId in joinKeyTargetByFieldId
                            ? null
                            : findJoinKeyTarget({
                                  fieldId,
                                  joinKey: mergeSources.joinKey,
                                  from,
                                  to,
                              });
                    if (target !== null) {
                        joinKeyTargetByFieldId[fieldId] = getItemId(target);
                        if (target.hidden) {
                            hiddenKeyFields[getItemId(target)] = target;
                        }
                    }
                }
            }
        }
        const { label } = to.explore;
        // The fields as allFilterableFields keys them, week start included
        const indexed = to.fields.flatMap((field) => {
            const index = filterIndexMap[getDashboardFilterableFieldKey(field)];
            return index === undefined ? [] : [{ index, id: getItemId(field) }];
        });
        const indexedIds = new Set(indexed.map(({ id }) => id));
        return {
            sourceId: to.id,
            label: isLabelShared(label) ? `${label} (${to.id})` : label,
            isAvailable: true,
            fieldIndexes: indexed.map(({ index }) => index),
            hiddenKeyFields: Object.values(hiddenKeyFields),
            joinKeyTargetByFieldId,
            hiddenExecutableFieldIds: Object.keys(to.dimensions).filter(
                (fieldId) => !indexedIds.has(fieldId),
            ),
        };
    });
    // Every source is listed, so a saved id is never mistaken for a removed one;
    // one whose explore can't be loaded has no fields
    return mergeSources.sources.map(
        ({ id, exploreName }): DashboardTileSource =>
            listed.find((source) => source.sourceId === id) ?? {
                sourceId: id,
                label: exploreName,
                isAvailable: false,
                fieldIndexes: [],
                hiddenKeyFields: [],
                joinKeyTargetByFieldId: {},
                hiddenExecutableFieldIds: [],
            },
    );
};

/**
 * Each merged-chart tile's sources and their join-key fields, for the filter
 * editor's suggestions. Explores must already be redacted for the viewer.
 */
export const getSourcesByTile = ({
    tiles,
    filterIndexMap,
}: {
    tiles: (MergeTile & {
        tileUuid: string;
        mergeSources: StoredMergeSources | null;
    })[];
    /** `allFilterableFields` indexes, by `getDashboardFilterableFieldKey` */
    filterIndexMap: Record<string, number>;
}): NonNullable<DashboardAvailableFilters['sourcesByTile']> => {
    // Once per chart: its tiles share one merge definition
    const byChart = new Map<StoredMergeSources, DashboardTileSource[]>();
    return Object.fromEntries(
        tiles.flatMap(({ tileUuid, mergeSources, ...tile }) => {
            if (!mergeSources) return [];
            const sources =
                byChart.get(mergeSources) ??
                getMergeFilterSources({
                    ...tile,
                    mergeSources,
                    filterIndexMap,
                });
            byChart.set(mergeSources, sources);
            return [[tileUuid, sources]];
        }),
    );
};

/** Hidden ids stay out unless allowed, as the embed's saved filters already use them. */
export const limitTileSourcesToVisible = (
    sourcesByTile: NonNullable<DashboardAvailableFilters['sourcesByTile']>,
    hiddenFieldIds: Set<string>,
    allowedHiddenFieldIds: Set<string>,
): NonNullable<DashboardAvailableFilters['sourcesByTile']> => {
    const isShown = (fieldId: string) =>
        !hiddenFieldIds.has(fieldId) || allowedHiddenFieldIds.has(fieldId);
    return Object.fromEntries(
        Object.entries(sourcesByTile).map(([tileUuid, sources]) => [
            tileUuid,
            sources.map(
                (source): DashboardTileSource => ({
                    ...source,
                    hiddenKeyFields: source.hiddenKeyFields.filter((field) =>
                        allowedHiddenFieldIds.has(getItemId(field)),
                    ),
                    joinKeyTargetByFieldId: Object.fromEntries(
                        Object.entries(source.joinKeyTargetByFieldId).filter(
                            ([from, to]) => isShown(from) && isShown(to),
                        ),
                    ),
                    hiddenExecutableFieldIds:
                        source.hiddenExecutableFieldIds.filter(isShown),
                }),
            ),
        ]),
    );
};
