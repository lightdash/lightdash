import {
    type DashboardAvailableFilters,
    type DashboardMergeFilterSource,
} from '../types/dashboard';
import {
    isMetric,
    type DashboardFilterableField,
    type FilterableDimension,
} from '../types/field';
import {
    getDashboardTileSources,
    type DashboardFilterRule,
    type DashboardSourceFieldTarget,
    type DashboardTileFieldTarget,
    type DashboardTileTarget,
    type DashboardTileTargets,
} from '../types/filter';
import { getItemId } from './item';

export type MergeFilterFields = Pick<
    DashboardAvailableFilters,
    'mergeSourcesByTile' | 'allFilterableFields'
>;

/** A merged-chart tile's sources, with the fields their indexes point into. */
export type MergeTileSources = {
    sources: DashboardMergeFilterSource[];
    allFilterableFields: FilterableDimension[];
};

export type MergeSourceLine = {
    sourceId: string;
    label: string;
    isOn: boolean;
    /** What it filters by, or would once on; null when nothing fits */
    field: DashboardSourceFieldTarget | null;
};

export const getMergeTileSources = (
    available: MergeFilterFields | undefined,
    tileUuid: string,
): MergeTileSources | null => {
    const sources = available?.mergeSourcesByTile[tileUuid];
    return available && sources
        ? { sources, allFilterableFields: available.allFilterableFields }
        : null;
};

export const toDashboardSourceFieldTarget = (
    field: Pick<FilterableDimension, 'table' | 'name'>,
): DashboardSourceFieldTarget => ({
    fieldId: getItemId(field),
    tableName: field.table,
});

export const getMergeSourceFields = (
    source: DashboardMergeFilterSource,
    allFilterableFields: FilterableDimension[],
): FilterableDimension[] => [
    ...source.fieldIndexes.flatMap((index) =>
        allFilterableFields[index] ? [allFilterableFields[index]] : [],
    ),
    ...source.hiddenKeyFields,
];

const findSourceTarget = (
    fields: FilterableDimension[],
    fieldId: string | undefined,
): DashboardSourceFieldTarget | null => {
    const field = fields.find((candidate) => getItemId(candidate) === fieldId);
    return field ? toDashboardSourceFieldTarget(field) : null;
};

/** Without a saved choice a source is on when it has the tile's field, else offers its join-key field. */
export const getMergeSourceLines = (
    tileTarget: DashboardTileFieldTarget,
    { sources, allFilterableFields }: MergeTileSources,
): MergeSourceLine[] =>
    sources.map((source) => {
        const { sourceId, label } = source;
        const explicit = tileTarget.sources?.[sourceId];
        // A saved field the source no longer has does not run: it reads off
        if (explicit && source.executableFieldIds.includes(explicit.fieldId))
            return { sourceId, label, isOn: true, field: explicit };
        const fields = getMergeSourceFields(source, allFilterableFields);
        // A field no picker lists, such as a hidden one, still runs on the source
        const own =
            findSourceTarget(fields, tileTarget.fieldId) ??
            (source.executableFieldIds.includes(tileTarget.fieldId)
                ? {
                      fieldId: tileTarget.fieldId,
                      tableName: tileTarget.tableName,
                  }
                : null);
        return {
            sourceId,
            label,
            isOn: explicit === undefined && own !== null,
            field:
                own ??
                findSourceTarget(
                    fields,
                    source.joinKeyTargetByFieldId[tileTarget.fieldId],
                ),
        };
    });

const toSources = (
    lines: MergeSourceLine[],
): NonNullable<DashboardTileFieldTarget['sources']> =>
    Object.fromEntries(
        lines.map((line) => [
            line.sourceId,
            line.isOn && line.field !== null ? line.field : false,
        ]),
    );

/** Writes every source, so the tile runs as shown; saved entries of other sources and the tile's own field stay. Null when none is on. */
export const setMergeSourceField = (
    tileTarget: DashboardTileFieldTarget,
    tile: MergeTileSources,
    sourceId: string,
    field: DashboardSourceFieldTarget | null,
): DashboardTileFieldTarget | null => {
    const sources: NonNullable<DashboardTileFieldTarget['sources']> = {
        ...toSources(getMergeSourceLines(tileTarget, tile)),
        ...tileTarget.sources,
        [sourceId]: field ?? false,
    };
    // Only a current source on a field it runs keeps the tile
    const isAnyOn = tile.sources.some(
        ({ sourceId: id, executableFieldIds }) => {
            const target = sources[id];
            return target && executableFieldIds.includes(target.fieldId);
        },
    );
    return isAnyOn ? { ...tileTarget, sources } : null;
};

const getTileField = (
    rule: DashboardFilterRule,
    tileUuid: string,
): DashboardTileFieldTarget | null => {
    const entry = rule.tileTargets?.[tileUuid];
    if (entry === false) return null;
    return (
        entry ?? {
            fieldId: rule.target.fieldId,
            tableName: rule.target.tableName,
        }
    );
};

// Null where every source already does what it would suggest
const suggestTileSources = (
    rule: DashboardFilterRule,
    tileUuid: string,
    tile: MergeTileSources,
): DashboardTileFieldTarget | null => {
    const target = getTileField(rule, tileUuid);
    if (target === null || target.isSqlColumn) return null;
    const lines = getMergeSourceLines({ ...target, sources: undefined }, tile);
    // With no entry the tile takes the filter only where a source has it
    const isOff =
        rule.tileTargets?.[tileUuid] === undefined &&
        !lines.some((line) => line.isOn);
    if (isOff || lines.every((line) => line.isOn || line.field === null))
        return null;
    return {
        ...target,
        sources: toSources(lines.map((line) => ({ ...line, isOn: true }))),
    };
};

const suggestTiles = <T extends DashboardFilterRule>(
    rule: T,
    available: MergeFilterFields | undefined,
    shouldSuggest: (tileUuid: string) => boolean,
): T => {
    const suggested = Object.keys(
        available?.mergeSourcesByTile ?? {},
    ).reduce<DashboardTileTargets>((acc, tileUuid) => {
        const tile = getMergeTileSources(available, tileUuid);
        const target =
            tile && shouldSuggest(tileUuid)
                ? suggestTileSources(rule, tileUuid, tile)
                : null;
        return target ? { ...acc, [tileUuid]: target } : acc;
    }, {});
    return Object.keys(suggested).length === 0
        ? rule
        : { ...rule, tileTargets: { ...rule.tileTargets, ...suggested } };
};

/** A new dimension filter filters each merged source through its join key. */
export const withSuggestedMergeSources = <T extends DashboardFilterRule>(
    rule: T,
    field: DashboardFilterableField,
    available: MergeFilterFields | undefined,
): T => (isMetric(field) ? rule : suggestTiles(rule, available, () => true));

const getTileFieldId = (
    rule: DashboardFilterRule,
    tileUuid: string,
): string | null => getTileField(rule, tileUuid)?.fieldId ?? null;

const isWithoutSources = (target: DashboardTileTarget | undefined) =>
    target !== false && getDashboardTileSources(target) === undefined;

/** Merged tiles a dimension rule moved to another field get suggestions for it. */
export const withResuggestedMergeSources = (
    previous: DashboardFilterRule,
    next: DashboardFilterRule,
    available: MergeFilterFields | undefined,
): DashboardFilterRule =>
    suggestTiles(
        next,
        available,
        (tileUuid) =>
            isWithoutSources(next.tileTargets?.[tileUuid]) &&
            getTileFieldId(next, tileUuid) !== null &&
            getTileFieldId(next, tileUuid) !==
                getTileFieldId(previous, tileUuid),
    );
