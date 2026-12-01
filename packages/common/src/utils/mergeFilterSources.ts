import {
    type DashboardAvailableFilters,
    type DashboardMergeFilterSource,
} from '../types/dashboard';
import { type FilterableDimension } from '../types/field';
import {
    type DashboardFilterRule,
    type DashboardSourceFieldTarget,
    type DashboardTileFieldTarget,
    type DashboardTileTargets,
} from '../types/filter';
import { getItemId } from './item';

/** A merge source on a tile: whether it is filtered, and by which field. */
export type MergeSourceLine = {
    sourceId: string;
    label: string;
    isOn: boolean;
    /** The field it filters by, or would once ticked; null when none fits */
    field: DashboardSourceFieldTarget | null;
};

export const getMergeSourceFields = (
    source: DashboardMergeFilterSource,
    allFilterableFields: FilterableDimension[],
): FilterableDimension[] => [
    ...source.fieldIndexes.flatMap((index) =>
        allFilterableFields[index] ? [allFilterableFields[index]] : [],
    ),
    ...source.hiddenKeyFields,
];

const toSourceTarget = (
    fields: FilterableDimension[],
    fieldId: string | undefined,
): DashboardSourceFieldTarget | null => {
    const field = fields.find((candidate) => getItemId(candidate) === fieldId);
    return field ? { fieldId: getItemId(field), tableName: field.table } : null;
};

/**
 * What each source of a merged-chart tile does with the tile's filter. With
 * no choice saved for a source, it is on when it has the tile's field, and
 * offers its join-key field otherwise.
 */
export const getMergeSourceLines = (
    tileTarget: DashboardTileFieldTarget,
    sources: DashboardMergeFilterSource[],
    allFilterableFields: FilterableDimension[],
): MergeSourceLine[] =>
    sources.map((source) => {
        const explicit = tileTarget.sources?.[source.sourceId];
        if (explicit) {
            return {
                sourceId: source.sourceId,
                label: source.label,
                isOn: true,
                field: explicit,
            };
        }
        const fields = getMergeSourceFields(source, allFilterableFields);
        const own = toSourceTarget(fields, tileTarget.fieldId);
        return {
            sourceId: source.sourceId,
            label: source.label,
            isOn: explicit === undefined && own !== null,
            field:
                own ??
                toSourceTarget(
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

/** The tile target with one source changed; every source is written, so it runs as shown. */
export const setMergeSourceField = (
    tileTarget: DashboardTileFieldTarget,
    sources: DashboardMergeFilterSource[],
    allFilterableFields: FilterableDimension[],
    sourceId: string,
    field: DashboardSourceFieldTarget | null,
): DashboardTileFieldTarget => ({
    ...tileTarget,
    sources: toSources(
        getMergeSourceLines(tileTarget, sources, allFilterableFields).map(
            (line) =>
                line.sourceId === sourceId
                    ? { ...line, isOn: field !== null, field }
                    : line,
        ),
    ),
});

/**
 * A new dimension filter on merged-chart tiles: each source without the
 * tile's field is filtered through its join-key field, so one filter
 * narrows every source. Tiles where no source would change are left alone.
 */
export const withSuggestedMergeSources = <T extends DashboardFilterRule>(
    rule: T,
    mergeSourcesByTile: DashboardAvailableFilters['mergeSourcesByTile'],
    allFilterableFields: FilterableDimension[],
): T => {
    const suggested = Object.entries(
        mergeSourcesByTile ?? {},
    ).reduce<DashboardTileTargets>((acc, [tileUuid, sources]) => {
        const entry = rule.tileTargets?.[tileUuid];
        if (entry === false || entry?.isSqlColumn) return acc;
        const tileTarget: DashboardTileFieldTarget = entry ?? {
            fieldId: rule.target.fieldId,
            tableName: rule.target.tableName,
        };
        const lines = getMergeSourceLines(
            tileTarget,
            sources,
            allFilterableFields,
        );
        // With no entry the tile takes the filter only where a source has it
        if (entry === undefined && !lines.some((line) => line.isOn)) return acc;
        if (lines.every((line) => line.isOn || line.field === null)) return acc;
        return {
            ...acc,
            [tileUuid]: {
                ...tileTarget,
                sources: toSources(
                    lines.map((line) => ({ ...line, isOn: true })),
                ),
            },
        };
    }, {});
    return Object.keys(suggested).length === 0
        ? rule
        : { ...rule, tileTargets: { ...rule.tileTargets, ...suggested } };
};
