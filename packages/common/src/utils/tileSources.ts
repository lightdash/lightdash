import {
    type DashboardAvailableFilters,
    type DashboardTileSource,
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

export type TileSourceFilters = Pick<
    DashboardAvailableFilters,
    'sourcesByTile' | 'allFilterableFields'
>;

/** A merged-chart tile's sources, with the fields their indexes point into. */
export type TileSourceOptions = {
    sources: DashboardTileSource[];
    allFilterableFields: FilterableDimension[];
};

export type TileSourceLine = {
    sourceId: string;
    label: string;
    /** False when the source's explore can't be loaded: shown, never edited */
    isAvailable: boolean;
    isOn: boolean;
    /** What it filters by, or would once on; null when nothing fits */
    field: DashboardSourceFieldTarget | null;
};

export const isTileSourceAvailable = (source: DashboardTileSource): boolean =>
    source.isAvailable;

/** A saved choice runs on a listed field or on one of the source's other runnable ids. */
const isExecutable = (
    source: DashboardTileSource,
    allFilterableFields: FilterableDimension[],
    fieldId: string,
): boolean =>
    source.hiddenExecutableFieldIds.includes(fieldId) ||
    source.fieldIndexes.some(
        (index) =>
            allFilterableFields[index] !== undefined &&
            getItemId(allFilterableFields[index]) === fieldId,
    );

export const getTileSourceOptions = (
    available: TileSourceFilters | undefined,
    tileUuid: string,
): TileSourceOptions | null => {
    // An older server sends no sources; an empty list is no sources either
    const sources = available?.sourcesByTile?.[tileUuid];
    return available && sources && sources.length > 0
        ? { sources, allFilterableFields: available.allFilterableFields }
        : null;
};

export const toDashboardSourceFieldTarget = (
    field: Pick<FilterableDimension, 'table' | 'name'>,
): DashboardSourceFieldTarget => ({
    fieldId: getItemId(field),
    tableName: field.table,
});

export const getTileSourceFields = (
    source: DashboardTileSource,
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
export const getTileSourceLines = (
    tileTarget: DashboardTileFieldTarget,
    { sources, allFilterableFields }: TileSourceOptions,
): TileSourceLine[] =>
    sources.map((source) => {
        const { sourceId, label } = source;
        const explicit = tileTarget.sources?.[sourceId];
        if (!isTileSourceAvailable(source))
            return {
                sourceId,
                label,
                isAvailable: false,
                isOn: !!explicit,
                field: explicit || null,
            };
        // A saved field the source no longer has does not run: it reads off
        if (
            explicit &&
            isExecutable(source, allFilterableFields, explicit.fieldId)
        )
            return {
                sourceId,
                label,
                isAvailable: true,
                isOn: true,
                field: explicit,
            };
        const fields = getTileSourceFields(source, allFilterableFields);
        // A field no picker lists, such as a hidden one, still runs on the source
        const own =
            findSourceTarget(fields, tileTarget.fieldId) ??
            (isExecutable(source, allFilterableFields, tileTarget.fieldId)
                ? {
                      fieldId: tileTarget.fieldId,
                      tableName: tileTarget.tableName,
                  }
                : null);
        return {
            sourceId,
            label,
            isAvailable: true,
            isOn: explicit === undefined && own !== null,
            field:
                own ??
                findSourceTarget(
                    fields,
                    source.joinKeyTargetByFieldId[tileTarget.fieldId],
                ),
        };
    });

// An unavailable source is never written: its saved entry, or none, stays
const toSources = (
    lines: TileSourceLine[],
): NonNullable<DashboardTileFieldTarget['sources']> =>
    Object.fromEntries(
        lines.flatMap((line) =>
            line.isAvailable
                ? [
                      [
                          line.sourceId,
                          line.isOn && line.field !== null ? line.field : false,
                      ],
                  ]
                : [],
        ),
    );

/** Writes every available source as shown, so the tile runs as shown; an unavailable source's saved entry and the tile's own field stay. Null when none is on. */
export const setTileSourceField = (
    tileTarget: DashboardTileFieldTarget,
    tile: TileSourceOptions,
    sourceId: string,
    field: DashboardSourceFieldTarget | null,
): DashboardTileFieldTarget | null => {
    // Shown is what runs: a saved field the source no longer has writes off.
    // Ids the chart no longer has drop out, so choosing again clears their refusal
    const unavailable = tile.sources.flatMap((source) => {
        const saved = tileTarget.sources?.[source.sourceId];
        return !isTileSourceAvailable(source) && saved !== undefined
            ? [[source.sourceId, saved] as const]
            : [];
    });
    const sources: NonNullable<DashboardTileFieldTarget['sources']> = {
        ...toSources(getTileSourceLines(tileTarget, tile)),
        ...Object.fromEntries(unavailable),
        [sourceId]: field ?? false,
    };
    // A current source on a field it runs keeps the tile, as does an unavailable one's saved field
    const isAnyOn = tile.sources.some((source) => {
        const target = sources[source.sourceId];
        return (
            !!target &&
            (!isTileSourceAvailable(source) ||
                isExecutable(source, tile.allFilterableFields, target.fieldId))
        );
    });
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
    tile: TileSourceOptions,
): DashboardTileFieldTarget | null => {
    const target = getTileField(rule, tileUuid);
    if (target === null || target.isSqlColumn) return null;
    const lines = getTileSourceLines({ ...target, sources: undefined }, tile);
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
    available: TileSourceFilters | undefined,
    shouldSuggest: (tileUuid: string) => boolean,
): T => {
    const suggested = Object.keys(
        available?.sourcesByTile ?? {},
    ).reduce<DashboardTileTargets>((acc, tileUuid) => {
        const tile = getTileSourceOptions(available, tileUuid);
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
export const withSuggestedTileSources = <T extends DashboardFilterRule>(
    rule: T,
    field: DashboardFilterableField,
    available: TileSourceFilters | undefined,
): T => (isMetric(field) ? rule : suggestTiles(rule, available, () => true));

const getTileFieldId = (
    rule: DashboardFilterRule,
    tileUuid: string,
): string | null => getTileField(rule, tileUuid)?.fieldId ?? null;

const isWithoutSources = (target: DashboardTileTarget | undefined) =>
    target !== false && getDashboardTileSources(target) === undefined;

/** Merged tiles a dimension rule moved to another field get suggestions for it. */
export const withResuggestedTileSources = (
    previous: DashboardFilterRule,
    next: DashboardFilterRule,
    available: TileSourceFilters | undefined,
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
