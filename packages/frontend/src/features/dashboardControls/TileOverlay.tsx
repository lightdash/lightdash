import {
    getItemLabelWithoutTableName,
    DimensionType,
    FieldType,
    getFilterTypeFromItem,
    getItemId,
    getTileSourceFields,
    getTileSourceLines,
    getTileSourceOptions,
    interpolateUiString,
    isDashboardDataAppTileType,
    isDashboardFieldTarget,
    isMetric,
    setTileSourceField,
    toDashboardSourceFieldTarget,
    type DashboardFieldTarget,
    type DashboardFilterableField,
    type DashboardFilterRule,
    type DashboardSourceFieldTarget,
    type Dimension,
    type FilterableDimension,
    type TileSourceLine,
} from '@lightdash/common';
import {
    Box,
    Button,
    Checkbox,
    Group,
    Stack,
    Switch,
    Text,
    Tooltip,
} from '@mantine/core';
import { useCallbackRef } from '@mantine/hooks';
import { IconAlertTriangle, IconFilter } from '@tabler/icons-react';
import {
    memo,
    useLayoutEffect,
    useMemo,
    useRef,
    type FC,
    type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { getFieldSelectLabel } from '../../components/common/FieldSelect/fieldSelectLabel';
import FieldIcon from '../../components/common/Filters/FieldIcon';
import MantineIcon from '../../components/common/MantineIcon';
import { useUiStrings } from '../../ee/providers/Embed/useUiStrings';
import useDashboardContext from '../../providers/Dashboard/useDashboardContext';
import {
    selectDashboardTiles,
    selectTileSourceFilters,
    useDashboardSelector,
} from '../dashboard/store';
import {
    getTileFieldOptions,
    toSqlColumnItem,
} from '../dashboardFilters/FilterConfiguration/utils';
import { useControlContractClasses } from './controlContractClasses';
import { DropdownClass } from './DropdownClass';
import { LazySelect } from './LazySelect';
import {
    doesTileOfferField,
    getFilterFields,
    getChipFieldId,
    getTileRowKey,
    getMissingTileFieldId,
    getTileField,
    hasFieldsAndColumns,
    canTileTakeFilter,
    isTargetOnRow,
    isTileInRow,
    isTileFieldKnown,
    setTileField,
    toSqlColumnTarget,
    type FieldsMap,
    type FilterChip,
    type SqlColumn,
} from './peers';
import { TileCard, TileVeil } from './TileCard';
import {
    areTilePropsEqual,
    getTileHighlight,
    type TileHighlight,
} from './tileProps';
import { useControlsEditorSelector } from './useControlsEditor';
import { useFieldTileActions } from './useFieldTileActions';
import { useFilterFieldsMap } from './useFilterFieldsMap';
import { useScrollToHighlightedTile } from './useScrollToHighlightedTile';
import { useSqlColumnsByTile } from './useSqlColumnsByTile';
import { useTabTileTargets } from './useTabTileTargets';

const NO_COLUMNS: SqlColumn[] = [];
const NO_COLUMN_ITEMS: Dimension[] = [];
// A tile card's select: the stand-in button, or the real input once used
const SELECT_SELECTOR = '[aria-haspopup="listbox"]';
const NO_FIELD_IDS: string[] = [];
const NO_FIELDS: DashboardFilterableField[] = [];
const NO_CHIPS: FilterChip[] = [];
const NO_FILTERABLE_FIELDS: DashboardFilterableField[] = [];

// A saved source field no option lists, such as a hidden one, shown by its id
const toSavedOption = ({
    fieldId,
    tableName,
}: DashboardSourceFieldTarget): FilterableDimension => ({
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    name: fieldId.slice(tableName.length + 1),
    label: fieldId,
    table: tableName,
    tableLabel: '',
    sql: '',
    hidden: true,
});
const NO_SOURCE_FIELDS: DashboardFilterableField[][] = [];
// What a data app tile's switch reports when it is turned on
const DATA_APP_ON = 'on';

const getFieldLabel = (fieldId: string, fieldsMap: FieldsMap): string => {
    const field = fieldsMap[fieldId];
    return field ? getItemLabelWithoutTableName(field) : fieldId;
};

// As the shipped tile select names a field: with its table
const getTileFieldLabel = (field: DashboardFilterableField): string =>
    getFieldSelectLabel(field, false);

// Finds the target for a field id: a known field, else one already on the rule
const getFieldTarget = (
    fieldId: string,
    rule: DashboardFilterRule,
    fieldsMap: FieldsMap,
): DashboardFieldTarget | null => {
    const field = fieldsMap[fieldId];
    if (field) return { fieldId, tableName: field.table };
    if (rule.target.fieldId === fieldId && !rule.target.isSqlColumn)
        return rule.target;
    const fromTile = Object.values(rule.tileTargets ?? {}).find(
        (target): target is DashboardFieldTarget =>
            isDashboardFieldTarget(target) &&
            !target.isSqlColumn &&
            target.fieldId === fieldId,
    );
    return fromTile ?? null;
};

// A mapped field that is gone from the tile, by its label when it is known
const MissingFieldWarning: FC<{ fieldLabel: string }> = ({ fieldLabel }) => {
    const getUiString = useUiStrings();
    const label = interpolateUiString(
        getUiString('filters.tileCard.fieldNotOnTile'),
        { field: fieldLabel },
    );
    return (
        <Tooltip fz="xs" label={label}>
            <Box role="img" aria-label={label} lh={0} flex="0 0 auto">
                <MantineIcon
                    icon={IconAlertTriangle}
                    size={14}
                    color="yellow.7"
                />
            </Box>
        </Tooltip>
    );
};

/** A tile card for a tile the control is not on: what it is, and the one action. */
export const TileCardOffRow: FC<{
    label: ReactNode;
    actionLabel: string;
    ariaLabel: string;
    onAction: () => void;
}> = ({ label, actionLabel, ariaLabel, onAction }) => (
    <Group justify="space-between" gap="xs" wrap="nowrap">
        <Text fz="xs" c="dimmed">
            {label}
        </Text>
        <Button
            size="xs"
            variant="default"
            flex="0 0 auto"
            aria-label={ariaLabel}
            onClick={onAction}
        >
            {actionLabel}
        </Button>
    </Group>
);

// A merged-chart tile's sources; `fields` holds each line's options, in order
const SourceLines: FC<{
    tileUuid: string;
    lines: TileSourceLine[];
    fields: DashboardFilterableField[][];
    onChange: (
        tileUuid: string,
        sourceId: string,
        fieldId: string | null,
    ) => void;
}> = ({ tileUuid, lines, fields, onChange }) => {
    const getUiString = useUiStrings();
    return (
        <Stack gap="xs">
            {lines.map((line, index) => {
                const listed = fields[index] ?? NO_FILTERABLE_FIELDS;
                const fieldId = line.field?.fieldId ?? null;
                const field = listed.find(
                    (option) => getItemId(option) === fieldId,
                );
                const options =
                    line.isOn && line.field !== null && field === undefined
                        ? [toSavedOption(line.field), ...listed]
                        : listed;
                return (
                    <Stack key={line.sourceId} gap="xxs">
                        <Checkbox
                            size="xs"
                            label={line.label}
                            aria-label={interpolateUiString(
                                getUiString('filters.tileCard.filterSource'),
                                { source: line.label },
                            )}
                            checked={line.isOn}
                            disabled={
                                !line.isAvailable ||
                                (!line.isOn && field === undefined)
                            }
                            onChange={(event) =>
                                onChange(
                                    tileUuid,
                                    line.sourceId,
                                    event.currentTarget.checked
                                        ? fieldId
                                        : null,
                                )
                            }
                        />
                        {/* An unavailable source keeps its saved field, read only */}
                        {!line.isAvailable ? (
                            line.field && (
                                <Text size="xs" c="dimmed" truncate>
                                    {line.field.fieldId}
                                </Text>
                            )
                        ) : (
                            <LazySelect
                                aria-label={interpolateUiString(
                                    getUiString('filters.tileCard.sourceField'),
                                    { source: line.label },
                                )}
                                leftSection={
                                    field ? (
                                        <FieldIcon item={field} size={14} />
                                    ) : (
                                        <MantineIcon
                                            icon={IconFilter}
                                            size={14}
                                            color="dimmed"
                                        />
                                    )
                                }
                                placeholder={getUiString(
                                    'filters.tileCard.selectField',
                                )}
                                clearLabel={getUiString(
                                    'filters.tileCard.stopFiltering',
                                )}
                                options={{ kind: 'fields', fields: options }}
                                nothingFoundMessage={getUiString(
                                    'filters.tileCard.noFieldsMatch',
                                )}
                                // Off reads empty; picking a field turns it on
                                value={line.isOn ? fieldId : null}
                                onChange={(value) =>
                                    onChange(tileUuid, line.sourceId, value)
                                }
                            />
                        )}
                    </Stack>
                );
            })}
        </Stack>
    );
};

// Everything is a primitive, a stable reference or a list compared by item, so
// a card re-renders only when its own tile changes
type TileOverlayProps = {
    tileUuid: string;
    selectLabel: string;
    // False: the control cannot reach the tile, which only gets the veil
    isReachable: boolean;
    // Columns and no fields to choose from
    isSqlTile: boolean;
    // On a column: a SQL tile, or a composer chart tile mapped to one
    isOnSqlColumn: boolean;
    // A data app tile takes the filter as a whole: on or off, no field
    isDataAppTile: boolean;
    tileFieldId: string | null;
    // The field or column the tile is mapped to and no longer offers, by name
    missingFieldLabel: string | null;
    // What "Filter this tile" maps it to
    firstChoice: string | null;
    // The shipped tile select's options (`getTileFieldOptions`), from the
    // tile's own fields, so a field id two explores share reads as this
    // tile's explore names it. Empty on a SQL tile
    tileFields: DashboardFilterableField[];
    // A SQL or composer chart tile's columns, and as the field select's items
    columns: string[];
    columnItems: Dimension[];
    highlight: TileHighlight | null;
    // The clicked field, on the tiles that are on it. Hover never changes it
    scrollFieldId: string | null;
    // "Filtered by", while filtered
    statusLabel: string | null;
    // `isPick`: a field chosen in the card's select, which selects its chip.
    // `isSqlColumn`: the value is one of the tile's columns
    onSelect: (
        tileUuid: string,
        value: string | null,
        isPick: boolean,
        isSqlColumn: boolean,
    ) => void;
    // A merged-chart tile's sources, in place of its select; null otherwise
    sourceLines: TileSourceLine[] | null;
    sourceFields: DashboardFilterableField[][];
    onSourceChange: (
        tileUuid: string,
        sourceId: string,
        fieldId: string | null,
    ) => void;
};

const TileOverlay = memo<TileOverlayProps>(
    ({
        tileUuid,
        selectLabel,
        isReachable,
        isSqlTile,
        isOnSqlColumn,
        isDataAppTile,
        tileFieldId,
        missingFieldLabel,
        firstChoice,
        tileFields,
        columns,
        columnItems,
        highlight,
        scrollFieldId,
        statusLabel,
        onSelect,
        sourceLines,
        sourceFields,
        onSourceChange,
    }) => {
        const overlayRef = useRef<HTMLDivElement>(null);
        const getUiString = useUiStrings();
        useScrollToHighlightedTile(
            overlayRef,
            scrollFieldId,
            scrollFieldId !== null,
        );
        // "Filter this tile" leaves with its card's state: its select takes focus
        const isSelectFocusPending = useRef(false);
        useLayoutEffect(() => {
            if (!isSelectFocusPending.current || tileFieldId === null) return;
            isSelectFocusPending.current = false;
            overlayRef.current
                ?.querySelector<HTMLElement>(SELECT_SELECTOR)
                ?.focus();
        }, [tileFieldId]);
        // A tile the control cannot reach recedes, with nothing on top of it
        if (!isReachable) {
            return (
                <TileVeil title={getUiString('filters.tileCard.unreachable')} />
            );
        }

        const usedField =
            tileFieldId === null || isOnSqlColumn
                ? undefined
                : tileFields.find((field) => getItemId(field) === tileFieldId);
        // Full name when a long table name hides the field
        const fullLabel = usedField ? getTileFieldLabel(usedField) : null;

        return (
            <TileCard
                overlayRef={overlayRef}
                highlight={highlight}
                title={getUiString('filters.tileCard.locked')}
            >
                {isDataAppTile ? (
                    <Stack gap="xs">
                        <Text fz="xs" c="dimmed">
                            {getUiString(
                                tileFieldId !== null
                                    ? 'filters.tileCard.filtered'
                                    : 'filters.tileCard.notFiltered',
                            )}
                        </Text>
                        <Switch
                            size="xs"
                            aria-label={selectLabel}
                            label={getUiString(
                                'filters.tileCard.filterThisTile',
                            )}
                            checked={tileFieldId !== null}
                            onChange={(event) =>
                                onSelect(
                                    tileUuid,
                                    event.currentTarget.checked
                                        ? DATA_APP_ON
                                        : null,
                                    false,
                                    false,
                                )
                            }
                        />
                    </Stack>
                ) : tileFieldId === null ? (
                    // Onto the filter's field the tile has, else its first fitting one
                    <TileCardOffRow
                        label={getUiString('filters.tileCard.notFilteredLabel')}
                        actionLabel={getUiString(
                            'filters.tileCard.filterThisTile',
                        )}
                        ariaLabel={selectLabel}
                        onAction={() => {
                            isSelectFocusPending.current = true;
                            onSelect(tileUuid, firstChoice, false, isSqlTile);
                        }}
                    />
                ) : (
                    <Stack gap="xs">
                        <Group gap="xxs" wrap="nowrap">
                            <Text fz="xs" c="dimmed" truncate>
                                {missingFieldLabel !== null
                                    ? getUiString(
                                          'filters.tileCard.missingField',
                                      )
                                    : statusLabel}
                            </Text>
                            {missingFieldLabel !== null && (
                                <MissingFieldWarning
                                    fieldLabel={missingFieldLabel}
                                />
                            )}
                        </Group>
                        {sourceLines !== null ? (
                            <SourceLines
                                tileUuid={tileUuid}
                                lines={sourceLines}
                                fields={sourceFields}
                                onChange={onSourceChange}
                            />
                        ) : (
                            <Tooltip
                                fz="xs"
                                label={fullLabel}
                                disabled={fullLabel === null}
                                position="bottom"
                            >
                                <Box>
                                    <LazySelect
                                        aria-label={selectLabel}
                                        leftSection={
                                            usedField ? (
                                                <FieldIcon
                                                    item={usedField}
                                                    size={14}
                                                />
                                            ) : (
                                                <MantineIcon
                                                    icon={IconFilter}
                                                    size={14}
                                                    color="dimmed"
                                                />
                                            )
                                        }
                                        placeholder={getUiString(
                                            isSqlTile
                                                ? 'filters.tileCard.selectColumn'
                                                : 'filters.tileCard.selectField',
                                        )}
                                        clearLabel={getUiString(
                                            'filters.tileCard.stopFiltering',
                                        )}
                                        options={
                                            isSqlTile
                                                ? { kind: 'columns', columns }
                                                : columnItems.length > 0
                                                  ? {
                                                        kind: 'fieldsAndColumns',
                                                        fields: tileFields,
                                                        columns: columnItems,
                                                        columnsGroupLabel:
                                                            getUiString(
                                                                'filters.config.tileSqlColumnsGroup',
                                                            ),
                                                        isColumnValue:
                                                            isOnSqlColumn,
                                                    }
                                                  : {
                                                        kind: 'fields',
                                                        fields: tileFields,
                                                    }
                                        }
                                        nothingFoundMessage={getUiString(
                                            isSqlTile
                                                ? 'filters.tileCard.noColumnsMatch'
                                                : 'filters.tileCard.noFieldsMatch',
                                        )}
                                        value={tileFieldId}
                                        onChange={(value, isSqlColumn) =>
                                            onSelect(
                                                tileUuid,
                                                value,
                                                value !== null,
                                                isSqlColumn,
                                            )
                                        }
                                    />
                                </Box>
                            </Tooltip>
                        )}
                    </Stack>
                )}
            </TileCard>
        );
    },
    areTilePropsEqual,
);

// Mounted only while tiles are chosen: opening a filter leaves every tile as it is
export const TileOverlays: FC = () => {
    const isEditing = useControlsEditorSelector((c) => c.isMapping);
    const contractClasses = useControlContractClasses();
    // The tile cards' lists, as an embed's stylesheet targets them
    return (
        <DropdownClass className={contractClasses?.filterDropdown ?? null}>
            {isEditing && <EditedTileOverlays />}
        </DropdownClass>
    );
};

const EditedTileOverlays: FC = () => {
    const getUiString = useUiStrings();
    const editingRule = useControlsEditorSelector((c) => c.editingRule);
    const activeFieldId = useControlsEditorSelector((c) => c.activeFieldId);
    const highlightedFieldId = useControlsEditorSelector(
        (c) => c.highlightedFieldId,
    );
    const updateFilter = useControlsEditorSelector((c) => c.updateFilter);
    const applyWithUndo = useControlsEditorSelector((c) => c.applyWithUndo);
    const setHighlightedFieldId = useControlsEditorSelector(
        (c) => c.setHighlightedFieldId,
    );
    const clearHighlightedField = useControlsEditorSelector(
        (c) => c.clearHighlightedField,
    );
    const isPlaceholder = useControlsEditorSelector((c) => c.isPlaceholder);
    const waitingFieldIds = useControlsEditorSelector((c) => c.waitingFieldIds);
    const dashboardTiles = useDashboardSelector(selectDashboardTiles);
    const tileSourceFilters = useDashboardSelector(selectTileSourceFilters);
    const fieldsByTile = useDashboardContext(
        (c) => c.filterableFieldsByTileUuid,
    );
    const fieldsMap = useFilterFieldsMap();
    const sqlColumnsByTile = useSqlColumnsByTile(editingRule);
    const isActive = editingRule !== null;
    const fieldTileActions = useFieldTileActions(sqlColumnsByTile);

    const { tiles, targets, selectLabelOf } = useTabTileTargets(isActive);

    // One stable handler for every card: it reads the rule as it is when called
    // A cleared select (null) leaves the tile out
    const handleSelect = useCallbackRef(
        (
            tileUuid: string,
            value: string | null,
            isPick: boolean,
            isSqlColumn: boolean,
        ) => {
            const tile = tiles.find((candidate) => candidate.uuid === tileUuid);
            if (editingRule === null || isPlaceholder || tile === undefined)
                return;
            // Nothing is written while what the tile offers is not known
            if (!isTileFieldKnown(tile, fieldsByTile, sqlColumnsByTile)) return;
            const previous = getTileField(
                editingRule,
                tile,
                fieldsByTile,
                sqlColumnsByTile,
            );
            const previousFieldId = previous?.fieldId ?? null;
            // A SQL tile, or a composer chart tile mapped to one of its columns
            const wasOnColumn =
                (sqlColumnsByTile[tileUuid] ?? NO_COLUMNS).length > 0 &&
                (previous?.isSqlColumn === true ||
                    !hasFieldsAndColumns(tile, fieldsByTile, sqlColumnsByTile));
            // A field cleared from its last tile leaves the filter, unless it
            // is the filter's only field
            if (
                value === null &&
                previousFieldId !== null &&
                !wasOnColumn &&
                !isDashboardDataAppTileType(tile) &&
                fieldTileActions !== null &&
                getFilterFields(editingRule, dashboardTiles).length > 1
            ) {
                const rowKey = getTileRowKey(
                    tile,
                    previousFieldId,
                    fieldsByTile,
                    fieldsMap,
                );
                const fieldTiles = fieldTileActions.forField(rowKey);
                if (fieldTiles.everyTabScope.applied === 1) {
                    if (highlightedFieldId === rowKey) clearHighlightedField();
                    fieldTiles.remove();
                    return;
                }
            }
            // A data app tile switched on follows the rule, as it does by
            // default
            const field =
                value === null
                    ? null
                    : isDashboardDataAppTileType(tile)
                      ? editingRule.target
                      : isSqlColumn
                        ? toSqlColumnTarget(value)
                        : getFieldTarget(value, editingRule, fieldsMap);
            const next = setTileField(
                editingRule,
                tile,
                field,
                fieldsByTile,
                sqlColumnsByTile,
            );
            // A pick selects its chip first, so the write leaves its Undo on the bar
            if (isPick && value !== null) {
                const rowKey = isSqlColumn
                    ? value
                    : getTileRowKey(tile, value, fieldsByTile, fieldsMap);
                setHighlightedFieldId(rowKey);
                applyWithUndo(next, {
                    kind: 'pick',
                    fieldId: rowKey,
                    tileCount: 1,
                    replaced: previousFieldId !== null ? 1 : 0,
                    acrossTabs: false,
                });
                return;
            }
            // The field bar's Undo takes back a card's write on its own field
            if (
                highlightedFieldId === null ||
                (value ?? previousFieldId) !==
                    getChipFieldId(
                        fieldTileActions?.chips ?? NO_CHIPS,
                        highlightedFieldId,
                        fieldsByTile,
                    )
            ) {
                updateFilter(next);
                return;
            }
            applyWithUndo(next, {
                kind: value === null ? 'clear' : 'apply',
                fieldId: highlightedFieldId,
                tileCount: 1,
                replaced: value !== null && previousFieldId !== null ? 1 : 0,
                acrossTabs: false,
            });
        },
    );

    // A SQL column filter has no field: its column is never looked up as one
    const isSqlColumnFilter = editingRule?.target.isSqlColumn === true;
    const targetField =
        editingRule === null || isSqlColumnFilter
            ? undefined
            : fieldsMap[editingRule.target.fieldId];
    // Each merged-chart tile's sources' options that fit the filter's field.
    // By filter type: a date joins a timestamp
    const sourceFieldsByTile = useMemo(
        () =>
            Object.fromEntries(
                Object.entries(tileSourceFilters?.sourcesByTile ?? {}).map(
                    ([tileUuid, sources]): [
                        string,
                        DashboardFilterableField[][],
                    ] => [
                        tileUuid,
                        sources.map((source) =>
                            getTileSourceFields(
                                source,
                                tileSourceFilters?.allFilterableFields ?? [],
                            ).filter(
                                (option) =>
                                    targetField === undefined ||
                                    getFilterTypeFromItem(option) ===
                                        getFilterTypeFromItem(targetField),
                            ),
                        ),
                    ],
                ),
            ),
        [tileSourceFilters, targetField],
    );

    const handleSourceChange = useCallbackRef(
        (tileUuid: string, sourceId: string, fieldId: string | null) => {
            const tile = tiles.find((candidate) => candidate.uuid === tileUuid);
            const mergeTile = getTileSourceOptions(tileSourceFilters, tileUuid);
            if (
                editingRule === null ||
                isPlaceholder ||
                tile === undefined ||
                mergeTile === null ||
                !isTileFieldKnown(tile, fieldsByTile, sqlColumnsByTile)
            )
                return;
            const tileTarget = getTileField(
                editingRule,
                tile,
                fieldsByTile,
                sqlColumnsByTile,
            );
            if (tileTarget === null) return;
            const index = mergeTile.sources.findIndex(
                (source) => source.sourceId === sourceId,
            );
            const field = sourceFieldsByTile[tileUuid]?.[index]?.find(
                (option) => getItemId(option) === fieldId,
            );
            const next = setTileSourceField(
                {
                    fieldId: tileTarget.fieldId,
                    tableName: tileTarget.tableName,
                    sources: tileTarget.sources,
                },
                mergeTile,
                sourceId,
                field ? toDashboardSourceFieldTarget(field) : null,
            );
            updateFilter(
                setTileField(
                    editingRule,
                    tile,
                    next,
                    fieldsByTile,
                    sqlColumnsByTile,
                ),
            );
        },
    );

    // A waiting field is offered on every tile that could take it
    const filterFieldIds =
        editingRule === null || isSqlColumnFilter
            ? NO_FIELD_IDS
            : [
                  ...getFilterFields(editingRule, dashboardTiles),
                  ...waitingFieldIds,
              ];
    // The shipped tile select's options for each tile, one stable list per
    // tile while the filter's field and the tiles' fields stay
    const tileFieldsByTile = useMemo(
        () =>
            Object.fromEntries(
                tiles.map((tile): [string, DashboardFilterableField[]] => {
                    const hasBoth = hasFieldsAndColumns(
                        tile,
                        fieldsByTile,
                        sqlColumnsByTile,
                    );
                    // With no field to match (a SQL column filter), a tile with both lists all its fields, as the old editor
                    if (targetField === undefined)
                        return [
                            tile.uuid,
                            (hasBoth && fieldsByTile?.[tile.uuid]) || NO_FIELDS,
                        ];
                    return [
                        tile.uuid,
                        (sqlColumnsByTile[tile.uuid] ?? []).length > 0 &&
                        !hasBoth
                            ? NO_FIELDS
                            : (getTileFieldOptions(
                                  targetField,
                                  fieldsByTile?.[tile.uuid],
                              ) ?? NO_FIELDS),
                    ];
                }),
            ),
        [targetField, tiles, fieldsByTile, sqlColumnsByTile],
    );
    // A tile's columns as the field select's items, one stable list per tile
    const columnItemsByTile = useMemo(
        () =>
            Object.fromEntries(
                Object.entries(sqlColumnsByTile).map(
                    ([tileUuid, columns]): [string, Dimension[]] => [
                        tileUuid,
                        columns.map(toSqlColumnItem),
                    ],
                ),
            ),
        [sqlColumnsByTile],
    );

    // Nothing on the canvas until the filter has a field
    if (editingRule === null || isPlaceholder) return null;
    const chips = fieldTileActions?.chips ?? NO_CHIPS;

    const filterLabel =
        editingRule.label ??
        (isSqlColumnFilter
            ? editingRule.target.fieldId
            : getFieldLabel(editingRule.target.fieldId, fieldsMap));
    return (
        <>
            {tiles.map((tile) => {
                const element = targets[tile.uuid];
                if (!element) return null;
                const tileTarget = getTileField(
                    editingRule,
                    tile,
                    fieldsByTile,
                    sqlColumnsByTile,
                );
                const tileFieldId = tileTarget?.fieldId ?? null;
                const sqlColumns = sqlColumnsByTile[tile.uuid] ?? NO_COLUMNS;
                const tileFields = tileFieldsByTile[tile.uuid] ?? NO_FIELDS;
                // A composer chart tile can have fields to choose from too
                const isSqlTile =
                    sqlColumns.length > 0 && tileFields.length === 0;
                const isOnSqlColumn =
                    isSqlTile ||
                    (sqlColumns.length > 0 && tileTarget?.isSqlColumn === true);
                const isDataAppTile = isDashboardDataAppTileType(tile);
                const missingFieldId = getMissingTileFieldId(
                    editingRule,
                    tile,
                    fieldsByTile,
                    sqlColumnsByTile,
                );
                // A field the tile no longer offers is never an option: the
                // select reads empty and another field can be chosen
                const columns = sqlColumns.map((column) => column.reference);
                // Onto the filter's field the tile has, else its first fitting one
                const firstChoice = isSqlTile
                    ? (columns[0] ?? null)
                    : (filterFieldIds.find((fieldId) =>
                          doesTileOfferField(tile, fieldId, fieldsByTile),
                      ) ?? (tileFields[0] ? getItemId(tileFields[0]) : null));
                const missingField =
                    missingFieldId === null || isOnSqlColumn
                        ? undefined
                        : fieldsMap[missingFieldId];
                const missingFieldLabel =
                    missingFieldId === null
                        ? null
                        : missingField
                          ? getTileFieldLabel(missingField)
                          : missingFieldId;
                // Reachable too: a tile that could add a field, a data app
                // tile, and a broken mapping, which has to stay clearable
                const isReachable =
                    canTileTakeFilter(tile, fieldsByTile, sqlColumnsByTile) &&
                    (isDataAppTile ||
                        missingFieldId !== null ||
                        (isSqlTile ? columns : tileFields).length > 0);
                // filtered: no field active. mapped: on the active field.
                // other: filtered, not by the active field (a data app tile
                // that is on). available: could be filtered
                const isOnTheControl =
                    isReachable &&
                    tileFieldId !== null &&
                    missingFieldId === null;
                // A SQL column is never one of the filter's fields; a field's
                // chip is the label this tile gives it
                const isOnRow = (rowKey: string | null) => {
                    if (rowKey === null || !isOnTheControl || isDataAppTile)
                        return false;
                    const chip = {
                        key: rowKey,
                        fieldId: getChipFieldId(chips, rowKey, fieldsByTile),
                    };
                    return (
                        isTargetOnRow(editingRule, tileTarget, chip.fieldId) &&
                        (isOnSqlColumn ||
                            isTileInRow(tile, chip, fieldsByTile, fieldsMap))
                    );
                };
                const tileField =
                    tileFieldId === null || isOnSqlColumn
                        ? undefined
                        : fieldsByTile?.[tile.uuid]?.find(
                              (field) => getItemId(field) === tileFieldId,
                          );
                const tileFieldLabel =
                    tileFieldId === null || isOnSqlColumn
                        ? tileFieldId
                        : tileField
                          ? getTileFieldLabel(tileField)
                          : getFieldLabel(tileFieldId, fieldsMap);
                // The select below names the field once it lists it
                const isShownInSelect =
                    tileFieldId !== null &&
                    (isOnSqlColumn
                        ? columns.includes(tileFieldId)
                        : tileFields.some(
                              (option) => getItemId(option) === tileFieldId,
                          ));
                const statusLabel =
                    tileFieldLabel === null || isDataAppTile
                        ? null
                        : isShownInSelect
                          ? getUiString('filters.tileCard.filteredByHeading')
                          : interpolateUiString(
                                getUiString('filters.tileCard.filteredBy'),
                                { field: tileFieldLabel },
                            );
                const mergeTile =
                    targetField === undefined || isMetric(targetField)
                        ? null
                        : getTileSourceOptions(tileSourceFilters, tile.uuid);
                const sourceLines =
                    mergeTile === null ||
                    tileTarget === null ||
                    isSqlTile ||
                    isDataAppTile
                        ? null
                        : getTileSourceLines(tileTarget, mergeTile);
                const highlight = getTileHighlight({
                    isReachable,
                    isOnControl: isOnTheControl,
                    activeId: activeFieldId,
                    isOnActive: isOnRow,
                });
                return createPortal(
                    <TileOverlay
                        tileUuid={tile.uuid}
                        selectLabel={selectLabelOf(filterLabel, tile)}
                        isReachable={isReachable}
                        isSqlTile={isSqlTile}
                        isOnSqlColumn={isOnSqlColumn}
                        isDataAppTile={isDataAppTile}
                        tileFieldId={tileFieldId}
                        missingFieldLabel={missingFieldLabel}
                        firstChoice={firstChoice}
                        tileFields={tileFields}
                        columns={columns}
                        columnItems={
                            columnItemsByTile[tile.uuid] ?? NO_COLUMN_ITEMS
                        }
                        highlight={highlight}
                        // The clicked field, never the hovered one: leaving
                        // another row would scroll again
                        scrollFieldId={
                            isOnRow(highlightedFieldId)
                                ? highlightedFieldId
                                : null
                        }
                        statusLabel={statusLabel}
                        onSelect={handleSelect}
                        sourceLines={sourceLines}
                        sourceFields={
                            sourceFieldsByTile[tile.uuid] ?? NO_SOURCE_FIELDS
                        }
                        onSourceChange={handleSourceChange}
                    />,
                    element,
                    tile.uuid,
                );
            })}
        </>
    );
};
