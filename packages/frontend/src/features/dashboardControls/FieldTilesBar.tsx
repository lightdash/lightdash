import { interpolateUiString, type UiStringResolver } from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Button,
    Divider,
    Group,
    Text,
    Tooltip,
} from '@mantine/core';
import { IconArrowBackUp } from '@tabler/icons-react';
import { useLayoutEffect, useRef, useState, type FC } from 'react';
import { createPortal } from 'react-dom';
import FieldIcon from '../../components/common/Filters/FieldIcon';
import MantineIcon from '../../components/common/MantineIcon';
import { useUiStrings } from '../../ee/providers/Embed/useUiStrings';
import { selectActiveTabUuid, useDashboardSelector } from '../dashboard/store';
import { formatTileCount, formatTilesOf } from './fieldLabels';
import classes from './FieldTilesBar.module.css';
import { FloatingBar } from './FloatingBar';
import {
    fieldBarMarker,
    findFieldBarStart,
    findSelectedChip,
} from './mappingFocus';
import { getChangeCount, type FieldScope } from './peers';
import { useBarHost } from './useBarHost';
import {
    useControlsEditorSelector,
    type FieldApply,
} from './useControlsEditor';
import {
    nameReplacedFields,
    useFieldTileActions,
    type FieldTiles,
    type TileScope,
} from './useFieldTileActions';
import { useSqlColumnsByTile } from './useSqlColumnsByTile';

// The tab in view first, then the other tabs; null when neither has tiles left
const getTarget = (
    tabScope: FieldScope,
    otherTabsScope: FieldScope | null,
    getCount: (scope: FieldScope) => number,
): { tileScope: TileScope; scope: FieldScope } | null => {
    if (getCount(tabScope) > 0)
        return { tileScope: 'this-tab', scope: tabScope };
    if (otherTabsScope !== null && getCount(otherTabsScope) > 0)
        return { tileScope: 'other-tabs', scope: otherTabsScope };
    return null;
};

// What a fill replaces, when it takes tiles off another field
const getReplacesTooltip = (
    fieldTiles: FieldTiles,
    scope: FieldScope,
    getUiString: UiStringResolver,
): string | null =>
    scope.replaced === 0
        ? null
        : interpolateUiString(getUiString('filters.fieldBar.replacesTooltip'), {
              fields: nameReplacedFields(
                  scope.replacedFieldIds.map(fieldTiles.labelOf),
                  getUiString,
              ),
              tiles: formatTileCount(getUiString, scope.replaced),
          });

/** The bar's words for what fills (`{count}`, `{field}`, `{tiles}`); default: filtering. */
export type FieldBarCopy = {
    fillMore: string;
    fillOnOtherTabs: string;
    fillMoreNone: string;
    region: string;
    undoFillName: string;
    noTile: string;
};

// One field's bar: the count over every tab, Filter and Clear over the tab in
// view first, then the other tabs; disabled when they would change nothing
export const FieldBar: FC<{
    fieldTiles: FieldTiles;
    // The last change to this field Undo can take back
    undo: FieldApply | null;
    onUndo: () => void;
    // The filter's only field: clearing it would leave no field
    isOnlyRow: boolean;
    /** Shown for a new chip selection, not moved to another tab's grid. */
    isArriving: boolean;
    copy?: FieldBarCopy;
}> = ({ fieldTiles, undo, onUndo, isOnlyRow, isArriving, copy }) => {
    // Kept from mount: a later render must not cut the slide short
    const [arrives] = useState(isArriving);
    const {
        field,
        label,
        name,
        tableLabel,
        thisTabScope,
        otherTabsScope,
        everyTabScope,
        canAct,
        applyToAll,
        clear,
    } = fieldTiles;
    const getUiString = useUiStrings();
    const words = copy ?? {
        fillMore: getUiString('filters.fieldBar.filterMore'),
        fillOnOtherTabs: getUiString('filters.fieldBar.filterOnOtherTabs'),
        fillMoreNone: getUiString('filters.fieldBar.filterMoreNone'),
        region: getUiString('filters.fieldBar.region'),
        undoFillName: getUiString('filters.fieldBar.undoFilterName'),
        noTile: getUiString('filters.fieldBar.noTile'),
    };
    const { applied, possible } = everyTabScope;
    const tilesOf = formatTilesOf(getUiString, applied, possible);
    // Without tabs the tab in view is every tile
    const tabScope = thisTabScope ?? everyTabScope;
    const fill = getTarget(tabScope, otherTabsScope, getChangeCount);
    const emptying = getTarget(
        tabScope,
        otherTabsScope,
        (scope) => scope.applied,
    );
    const canFill = canAct && fill !== null;
    // Clearing the filter's only field off every remaining tile would leave no field;
    // clearing one tab while other tabs stay filtered is allowed.
    const wouldClearOnlyField =
        isOnlyRow &&
        emptying !== null &&
        emptying.scope.applied >= everyTabScope.applied;
    const canClear = canAct && emptying !== null && !wouldClearOnlyField;
    const fillLabel =
        fill === null
            ? words.fillMoreNone
            : interpolateUiString(
                  fill.tileScope === 'other-tabs'
                      ? words.fillOnOtherTabs
                      : words.fillMore,
                  { count: getChangeCount(fill.scope) },
              );
    // A Clear that cannot act carries no count: it would read as available
    const clearLabel =
        emptying === null || !canClear
            ? getUiString('filters.fieldBar.clear')
            : interpolateUiString(
                  getUiString(
                      emptying.tileScope === 'other-tabs'
                          ? 'filters.fieldBar.clearOnOtherTabs'
                          : 'filters.fieldBar.clearCount',
                  ),
                  { count: emptying.scope.applied },
              );
    const replacesTooltip =
        fill === null
            ? null
            : getReplacesTooltip(fieldTiles, fill.scope, getUiString);
    const regionRef = useRef<HTMLDivElement>(null);
    const wasPressedRef = useRef(false);
    // A pressed button that is switched off leaves focus on the bar
    useLayoutEffect(() => {
        const region = regionRef.current;
        if (!wasPressedRef.current || region === null) return;
        // Only the render that follows the press: a later one must not move focus
        wasPressedRef.current = false;
        const focused = document.activeElement;
        if (
            focused instanceof HTMLButtonElement &&
            region.contains(focused) &&
            focused.disabled
        ) {
            region.focus();
            return;
        }
        if (region.contains(focused)) return;
        if (focused === null || focused === document.body) region.focus();
    });
    const press = (action: () => void) => () => {
        wasPressedRef.current = true;
        action();
    };

    return (
        <FloatingBar
            ref={regionRef}
            role="region"
            tabIndex={-1}
            aria-label={interpolateUiString(words.region, { field: label })}
            className={classes.bar}
            data-arrive={arrives || undefined}
            data-controls-editor
            {...fieldBarMarker}
            // Shift+Tab from its start goes back to the chip it belongs to
            onKeyDown={(event) => {
                if (event.key !== 'Tab' || !event.shiftKey) return;
                const target = event.target;
                if (
                    target !== regionRef.current &&
                    target !== findFieldBarStart()
                )
                    return;
                const chip = findSelectedChip();
                if (chip === null) return;
                event.preventDefault();
                chip.focus();
            }}
        >
            <Group gap="sm" justify="center">
                <Group gap={6} wrap="nowrap">
                    {field !== null && (
                        <FieldIcon item={field} size={16} aria-hidden />
                    )}
                    {field !== null && (
                        <Tooltip fz="xs" label={label}>
                            <Text fz="sm" c="dimmed" truncate maw={120}>
                                {tableLabel}
                            </Text>
                        </Tooltip>
                    )}
                    <Text fz="sm" fw={600} truncate maw={240}>
                        {name}
                    </Text>
                </Group>
                <Divider
                    orientation="vertical"
                    color="var(--mantine-color-default-border)"
                />
                <Group gap="sm">
                    <Text fz="sm" aria-live="polite">
                        {possible === 0 ? (
                            words.noTile
                        ) : (
                            <>
                                <Text span fw={600} className={classes.count}>
                                    {tilesOf.count}
                                </Text>
                                {` ${tilesOf.noun}`}
                            </>
                        )}
                    </Text>
                    <Tooltip
                        fz="xs"
                        label={replacesTooltip}
                        disabled={replacesTooltip === null || !canFill}
                    >
                        <Button
                            size="xs"
                            // Right after a tile card's pick, filling the rest is the next step
                            variant={
                                undo?.kind === 'pick' && canFill
                                    ? 'filled'
                                    : 'light'
                            }
                            disabled={!canFill}
                            onClick={press(() => {
                                if (fill !== null) applyToAll(fill.tileScope);
                            })}
                        >
                            {fillLabel}
                        </Button>
                    </Tooltip>
                    {/* A disabled button gets no hover: the wrapper shows why */}
                    <Tooltip
                        fz="xs"
                        label={getUiString('filters.fieldBar.onlyFieldClear')}
                        disabled={!wouldClearOnlyField}
                    >
                        <Box>
                            <Button
                                size="xs"
                                variant="subtle"
                                color="gray"
                                disabled={!canClear}
                                onClick={press(() => {
                                    if (emptying !== null)
                                        clear(emptying.tileScope);
                                })}
                            >
                                {clearLabel}
                            </Button>
                        </Box>
                    </Tooltip>
                    {undo !== null && (
                        <>
                            <Divider
                                orientation="vertical"
                                color="var(--mantine-color-default-border)"
                            />
                            <Tooltip
                                fz="xs"
                                label={getUiString('filters.fieldBar.undo')}
                            >
                                <ActionIcon
                                    size="md"
                                    // Right after a field is added, its Undo is the one step to take
                                    variant={
                                        undo.kind === 'add'
                                            ? 'filled'
                                            : 'subtle'
                                    }
                                    aria-label={interpolateUiString(
                                        undo.kind === 'clear'
                                            ? getUiString(
                                                  'filters.fieldBar.undoClearName',
                                              )
                                            : words.undoFillName,
                                        {
                                            field: label,
                                            tiles: formatTileCount(
                                                getUiString,
                                                undo.tileCount,
                                            ),
                                        },
                                    )}
                                    onClick={press(onUndo)}
                                >
                                    <MantineIcon icon={IconArrowBackUp} />
                                </ActionIcon>
                            </Tooltip>
                        </>
                    )}
                </Group>
            </Group>
        </FloatingBar>
    );
};

// Floats over the tiles while a chip is selected in mapping: that one
// field's count and actions. Never for the hovered field
export const FieldTilesBar: FC = () => {
    const isMapping = useControlsEditorSelector((c) => c.isMapping);
    const editingRule = useControlsEditorSelector((c) =>
        c.isMapping ? c.editingRule : null,
    );
    const highlightedFieldId = useControlsEditorSelector(
        (c) => c.highlightedFieldId,
    );
    const fieldUndo = useControlsEditorSelector((c) => c.fieldUndo);
    const undoApply = useControlsEditorSelector((c) => c.undoApply);
    const sqlColumnsByTile = useSqlColumnsByTile(editingRule);
    const fieldTileActions = useFieldTileActions(sqlColumnsByTile);
    const activeTabUuid = useDashboardSelector(selectActiveTabUuid);

    // The provider only names a field that still is one
    const fieldId =
        editingRule === null || !isMapping ? null : highlightedFieldId;
    const isShown = fieldTileActions !== null && fieldId !== null;
    const host = useBarHost(activeTabUuid, isShown);
    // The field the bar was last drawn for: a tab switch draws it again in
    // another grid, which must not replay its slide
    const drawnFieldId = useRef<string | null>(null);
    const isDrawn = isShown && host !== null;
    useLayoutEffect(() => {
        if (fieldId === null) drawnFieldId.current = null;
        else if (isDrawn) drawnFieldId.current = fieldId;
    });

    if (fieldTileActions === null || fieldId === null || host === null)
        return null;
    return createPortal(
        <FieldBar
            // A new field draws a new bar, which slides in again
            key={fieldId}
            fieldTiles={fieldTileActions.forField(fieldId)}
            undo={fieldUndo?.fieldId === fieldId ? fieldUndo : null}
            onUndo={undoApply}
            isArriving={drawnFieldId.current !== fieldId}
            // A field cleared off every tile is no chip: not the only one
            isOnlyRow={
                fieldTileActions.chips.length <= 1 &&
                fieldTileActions.chips.some(
                    (chip) => chip.key === fieldId || chip.fieldId === fieldId,
                )
            }
        />,
        host,
    );
};
