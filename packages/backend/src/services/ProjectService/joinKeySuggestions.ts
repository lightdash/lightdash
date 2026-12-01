import {
    getDashboardFilterableFieldKey,
    getDimensionMapFromTables,
    getItemId,
    isFilterableDimension,
    type DashboardAvailableFilters,
    type DashboardMergeFilterSource,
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

const getMergeFilterSources = ({
    mergeSources,
    exploresByName,
    filterIndexMap,
}: {
    mergeSources: StoredMergeSources;
    exploresByName: Record<string, Explore | undefined>;
    filterIndexMap: Record<string, number>;
}): DashboardMergeFilterSource[] => {
    const sides = mergeSources.sources.flatMap(({ id, exploreName }) => {
        const explore = exploresByName[exploreName];
        return explore
            ? [{ id, explore, dimensions: getFilterableDimensions(explore) }]
            : [];
    });
    const isLabelShared = (label: string) =>
        sides.filter((side) => side.explore.label === label).length > 1;
    return sides.map((to): DashboardMergeFilterSource => {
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
        return {
            sourceId: to.id,
            label: isLabelShared(label) ? `${label} (${to.id})` : label,
            fieldIndexes: Object.values(to.dimensions).flatMap((dimension) => {
                const index =
                    filterIndexMap[getDashboardFilterableFieldKey(dimension)];
                return index === undefined ? [] : [index];
            }),
            hiddenKeyFields: Object.values(hiddenKeyFields),
            joinKeyTargetByFieldId,
        };
    });
};

/**
 * Each merged-chart tile's sources and their join-key fields, for the filter
 * editor's suggestions. Explores must already be redacted for the viewer.
 */
export const getMergeSourcesByTile = ({
    tiles,
    filterIndexMap,
}: {
    tiles: {
        tileUuid: string;
        mergeSources: StoredMergeSources | null;
        exploresByName: Record<string, Explore | undefined>;
    }[];
    /** `allFilterableFields` indexes, by `getDashboardFilterableFieldKey` */
    filterIndexMap: Record<string, number>;
}): DashboardAvailableFilters['mergeSourcesByTile'] =>
    Object.fromEntries(
        tiles.flatMap(({ tileUuid, mergeSources, exploresByName }) =>
            mergeSources
                ? [
                      [
                          tileUuid,
                          getMergeFilterSources({
                              mergeSources,
                              exploresByName,
                              filterIndexMap,
                          }),
                      ],
                  ]
                : [],
        ),
    );
