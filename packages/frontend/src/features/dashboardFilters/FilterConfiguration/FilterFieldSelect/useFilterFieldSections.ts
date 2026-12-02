import {
    friendlyName,
    getDashboardFilterableFieldKey,
    getItemId,
    getItemLabel,
    getItemLabelWithoutTableName,
    isCustomDimension,
    isDimension,
    isField,
    isMetric,
    sortTimeFrames,
    type DashboardFilterableField,
    type DashboardTab,
    type DashboardTile,
    type Item,
} from '@lightdash/common';
import { useMemo } from 'react';
import { useUiStrings } from '../../../../ee/providers/Embed/useUiStrings';

type FieldGroup = {
    tableLabel: string;
    tableName: string;
    fields: DashboardFilterableField[];
};

export type FieldSection = {
    label: string;
    groups: FieldGroup[];
    dimmed: boolean;
};

const getTypePriority = (i: Item): number => {
    if (isDimension(i) || isCustomDimension(i)) return 1;
    if (isMetric(i)) return 2;
    return 3;
};

const getGroupKey = (i: Item): string => {
    if (
        isDimension(i) &&
        'timeIntervalBaseDimensionName' in i &&
        i.timeIntervalBaseDimensionName
    ) {
        return i.timeIntervalBaseDimensionName;
    }
    return i.name;
};

const sortFields = (
    fields: DashboardFilterableField[],
): DashboardFilterableField[] =>
    [...fields].sort((a, b) => {
        // Sort by table label
        if (isField(a) && isField(b) && a.table !== b.table) {
            return (a.tableLabel || '').localeCompare(b.tableLabel || '');
        }

        // Sort by type priority
        const priorityDiff = getTypePriority(a) - getTypePriority(b);
        if (priorityDiff !== 0) return priorityDiff;

        // Sort by group
        const groupComparison = getGroupKey(a).localeCompare(getGroupKey(b));
        if (groupComparison !== 0) return groupComparison;

        // Within same group, sort time-based dimensions by interval
        if (
            isDimension(a) &&
            isDimension(b) &&
            'timeInterval' in a &&
            'timeInterval' in b &&
            a.timeInterval &&
            b.timeInterval
        ) {
            return sortTimeFrames(a.timeInterval, b.timeInterval);
        }

        return getItemLabelWithoutTableName(a).localeCompare(
            getItemLabelWithoutTableName(b),
        );
    });

const groupByTable = (fields: DashboardFilterableField[]): FieldGroup[] => {
    const groupMap = new Map<string, FieldGroup>();

    // A chart custom dimension joins its table's group, as the table's fields label it
    const tableLabels = new Map(
        fields.flatMap((field) =>
            isField(field) ? [[field.table, field.tableLabel] as const] : [],
        ),
    );
    for (const field of fields) {
        const tableName = field.table;
        const tableLabel =
            (isField(field)
                ? field.tableLabel
                : tableLabels.get(field.table) || friendlyName(field.table)) ||
            field.table;

        const groupKey = `${tableName}:${tableLabel}`;
        const existing = groupMap.get(groupKey);
        if (existing) {
            existing.fields.push(field);
        } else {
            groupMap.set(groupKey, { tableLabel, tableName, fields: [field] });
        }
    }

    return Array.from(groupMap.values());
};

/** Fields with one query id but different labels (a join alias relabelled per explore) need distinct option values */
export const getCollidingFieldIds = (
    fields: DashboardFilterableField[],
): Set<string> => {
    const seen = new Set<string>();
    const colliding = new Set<string>();
    for (const field of fields) {
        const id = getItemId(field);
        if (seen.has(id)) colliding.add(id);
        seen.add(id);
    }
    return colliding;
};

export const getFieldOptionValue = (
    field: DashboardFilterableField,
    collidingFieldIds: Set<string>,
): string =>
    collidingFieldIds.has(getItemId(field))
        ? getDashboardFilterableFieldKey(field)
        : getItemId(field);

const matchesSearch = (
    field: DashboardFilterableField,
    search: string,
): boolean => {
    if (!search) return true;
    const lowerSearch = search.toLowerCase();
    return (
        getItemLabel(field).toLowerCase().includes(lowerSearch) ||
        getItemLabelWithoutTableName(field).toLowerCase().includes(lowerSearch)
    );
};

type UseFilterFieldSectionsArgs = {
    fields: DashboardFilterableField[];
    availableTileFilters: Record<string, DashboardFilterableField[]>;
    tiles: DashboardTile[];
    tabs: DashboardTab[];
    activeTabUuid: string | undefined;
    search: string;
};

export const useFilterFieldSections = ({
    fields,
    availableTileFilters,
    tiles,
    activeTabUuid,
    tabs,
    search,
}: UseFilterFieldSectionsArgs): FieldSection[] => {
    const getUiString = useUiStrings();
    return useMemo(() => {
        const filtered = fields.filter((f) => matchesSearch(f, search));

        // No tabs or single tab: return flat section
        if (!activeTabUuid || tabs.length <= 1) {
            const sorted = sortFields(filtered);
            const groups = groupByTable(sorted);
            return [{ label: '', groups, dimmed: false }];
        }

        // Multi-tab: split by active tab
        const activeTabTileUuids = new Set(
            tiles.filter((t) => t.tabUuid === activeTabUuid).map((t) => t.uuid),
        );

        const collidingFieldIds = getCollidingFieldIds(fields);
        const activeTabFieldIds = new Set<string>();
        for (const [tileUuid, tileFields] of Object.entries(
            availableTileFilters,
        )) {
            if (activeTabTileUuids.has(tileUuid)) {
                for (const f of tileFields) {
                    activeTabFieldIds.add(
                        getFieldOptionValue(f, collidingFieldIds),
                    );
                }
            }
        }

        const activeTabFields: DashboardFilterableField[] = [];
        const otherFields: DashboardFilterableField[] = [];

        for (const field of filtered) {
            if (
                activeTabFieldIds.has(
                    getFieldOptionValue(field, collidingFieldIds),
                )
            ) {
                activeTabFields.push(field);
            } else {
                otherFields.push(field);
            }
        }

        const sections: FieldSection[] = [];

        if (activeTabFields.length > 0) {
            const sorted = sortFields(activeTabFields);
            sections.push({
                label: getUiString('filters.config.fieldsInThisTab'),
                groups: groupByTable(sorted),
                dimmed: false,
            });
        }

        if (otherFields.length > 0) {
            const sorted = sortFields(otherFields);
            sections.push({
                label: getUiString('filters.config.otherAvailableFields'),
                groups: groupByTable(sorted),
                dimmed: true,
            });
        }

        return sections;
    }, [
        fields,
        availableTileFilters,
        tiles,
        activeTabUuid,
        tabs,
        search,
        getUiString,
    ]);
};
