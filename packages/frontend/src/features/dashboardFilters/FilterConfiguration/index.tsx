import {
    assertUnreachable,
    createDashboardFilterRuleFromField,
    createDashboardFilterRuleFromSqlColumn,
    getItemId,
    isDashboardComposerChartTile,
    isDashboardDataAppTileType,
    isField,
    isFilterableField,
    isMetric,
    keepDashboardTileSources,
    withSuggestedMergeSources,
    type DashboardFieldTarget,
    type DashboardFilterableField,
    type DashboardFilterRule,
    type DashboardTab,
    type DashboardTile,
    type FilterType,
    type ResultColumn,
} from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Button,
    Flex,
    Group,
    Stack,
    Tabs,
    Text,
    Tooltip,
    type PopoverProps,
} from '@mantine/core';
import { IconInfoCircle, IconRotate2, IconSql } from '@tabler/icons-react';
import { produce } from 'immer';
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FC,
} from 'react';
import { flushSync } from 'react-dom';
import FieldIcon from '../../../components/common/Filters/FieldIcon';
import FieldLabel from '../../../components/common/Filters/FieldLabel';
import MantineIcon from '../../../components/common/MantineIcon';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import {
    selectAllFilterableFields,
    selectMergeSourcesByTile,
    selectSqlChartTilesMetadata,
    useDashboardSelector,
} from '../../dashboard/store';
import { DEFAULT_TAB, FilterActions, FilterTabs } from './constants';
import classes from './FilterConfiguration.module.css';
import FilterCoverageSummary from './FilterCoverageSummary';
import FilterFieldSelect from './FilterFieldSelect';
import FilterSettings from './FilterSettings';
import SqlColumnSelect from './SqlColumnSelect';
import TileFilterConfiguration from './TileFilterConfiguration';
import {
    getDefaultField,
    getFilterRuleRevertableObject,
    getFilterRuleFilterType,
    getFilterRuleWithDisabledState,
    getUniqueSqlColumns,
    hasFilterValueSet,
    hasSavedFilterValueChanged,
    isFilterEnabled,
    isLockedRequiredMissingValue,
} from './utils';

interface Props {
    tiles: DashboardTile[];
    tabs: DashboardTab[];
    activeTabUuid?: string;
    field?: DashboardFilterableField;
    fields?: DashboardFilterableField[];
    availableTileFilters: Record<string, DashboardFilterableField[]>;
    originalFilterRule?: DashboardFilterRule;
    defaultFilterRule?: DashboardFilterRule;
    popoverProps?: Omit<PopoverProps, 'children'>;
    isEditMode: boolean;
    isCreatingNew?: boolean;
    isTemporary?: boolean;
    onSave: (value: DashboardFilterRule) => void;
    onDraftChange?: (value: DashboardFilterRule | undefined) => void;
    onEditRequirementRules?: () => void;
}

const FilterConfiguration: FC<Props> = ({
    isEditMode,
    isCreatingNew = false,
    isTemporary = false,
    tiles,
    tabs,
    activeTabUuid,
    field,
    fields,
    availableTileFilters,
    originalFilterRule,
    defaultFilterRule,
    popoverProps,
    onSave,
    onDraftChange,
    onEditRequirementRules,
}) => {
    const getUiString = useUiStrings();
    const [selectedTabId, setSelectedTabId] = useState<FilterTabs>(DEFAULT_TAB);
    const [selectedField, setSelectedField] = useState<
        DashboardFilterableField | undefined
    >(field);

    const [draftFilterRule, setDraftFilterRule] = useState<
        DashboardFilterRule | undefined
    >(defaultFilterRule);

    const draftFilterRuleRef = useRef(draftFilterRule);
    draftFilterRuleRef.current = draftFilterRule;

    useEffect(() => {
        onDraftChange?.(draftFilterRule);
    }, [draftFilterRule, onDraftChange]);

    const isFilterModified = useMemo(() => {
        if (!originalFilterRule || !draftFilterRule) return false;

        return hasSavedFilterValueChanged(originalFilterRule, draftFilterRule);
    }, [originalFilterRule, draftFilterRule]);

    const mergeSourcesByTile = useDashboardSelector(selectMergeSourcesByTile);
    const allFilterableFields = useDashboardSelector(selectAllFilterableFields);

    const handleChangeField = (newField: DashboardFilterableField) => {
        const isCreatingTemporary = isCreatingNew && !isEditMode;

        if (newField && isField(newField) && isFilterableField(newField)) {
            const created = createDashboardFilterRuleFromField({
                field: newField,
                availableTileFilters,
                isTemporary: isCreatingTemporary,
            });
            const newRule = !isMetric(newField)
                ? withSuggestedMergeSources(
                      created,
                      mergeSourcesByTile,
                      allFilterableFields ?? [],
                  )
                : created;
            // A viewer's new filter with no value reads "any value"
            setDraftFilterRule(
                isCreatingTemporary
                    ? getFilterRuleWithDisabledState(newRule, false)
                    : newRule,
            );

            setSelectedField(newField);
        }
    };

    const handleRevert = useCallback(() => {
        if (!originalFilterRule) return;

        setDraftFilterRule((oldDraftFilterRule) => {
            if (!oldDraftFilterRule) return undefined;

            const revertedRule = {
                ...oldDraftFilterRule,
                ...getFilterRuleRevertableObject(originalFilterRule),
            };

            // Mirror handleChangeFilterRule's disable logic: without this, reverting to
            // a saved state of { disabled: false, values: [] } leaves Apply stuck disabled.
            const isRevertedFilterDisabled =
                revertedRule.disabled && !hasFilterValueSet(revertedRule);
            const shouldDisableInViewMode =
                !isEditMode &&
                !revertedRule.required &&
                !hasFilterValueSet(revertedRule);

            return {
                ...revertedRule,
                disabled: isRevertedFilterDisabled || shouldDisableInViewMode,
            };
        });
    }, [originalFilterRule, setDraftFilterRule, isEditMode]);

    const handleChangeFilterRule = useCallback(
        (newFilterRule: DashboardFilterRule) => {
            setDraftFilterRule(() =>
                getFilterRuleWithDisabledState(newFilterRule, isEditMode),
            );
        },
        [setDraftFilterRule, isEditMode],
    );
    const sqlChartTilesMetadata = useDashboardSelector(
        selectSqlChartTilesMetadata,
    );
    const columnsOptions = useMemo(
        () => getUniqueSqlColumns(sqlChartTilesMetadata),
        [sqlChartTilesMetadata],
    );

    const handleChangeColumn = useCallback(
        (newColumn: ResultColumn) => {
            const isCreatingTemporary = isCreatingNew && !isEditMode;

            const allTileColumns = Object.fromEntries(
                Object.entries(sqlChartTilesMetadata).map(
                    ([tileUuid, tileMetadata]) => [
                        tileUuid,
                        tileMetadata.columns,
                    ],
                ),
            );

            const newRule = createDashboardFilterRuleFromSqlColumn({
                column: newColumn,
                availableTileColumns: allTileColumns,
                isTemporary: isCreatingTemporary,
            });
            setDraftFilterRule(
                isCreatingTemporary
                    ? getFilterRuleWithDisabledState(newRule, false)
                    : newRule,
            );
        },
        [isCreatingNew, isEditMode, sqlChartTilesMetadata],
    );

    const filterType: FilterType = useMemo(
        () =>
            getFilterRuleFilterType(
                selectedField,
                columnsOptions,
                draftFilterRule,
            ),
        [columnsOptions, draftFilterRule, selectedField],
    );

    const handleChangeTileConfiguration = useCallback(
        (
            action: FilterActions,
            tileUuid: string,
            newTarget?: DashboardFieldTarget,
        ) => {
            const changedFilterRule = produce(draftFilterRule, (draftState) => {
                if (!draftState) return;

                draftState.tileTargets = draftState.tileTargets ?? {};

                switch (action) {
                    case FilterActions.ADD: {
                        const tile = tiles.find(
                            ({ uuid }) => uuid === tileUuid,
                        );
                        if (tile && isDashboardDataAppTileType(tile)) {
                            delete draftState.tileTargets[tileUuid];
                            return draftState;
                        }

                        let target: DashboardFieldTarget | undefined =
                            newTarget;

                        // Find fallback target
                        if (!target) {
                            const defaultColumn: ResultColumn | undefined =
                                sqlChartTilesMetadata[tileUuid]?.columns[0];
                            const defaultField = selectedField
                                ? getDefaultField(
                                      availableTileFilters[tileUuid] ?? [],
                                      selectedField,
                                  )
                                : undefined;

                            // A composer tile has both: a field filter keeps a field when one fits
                            const prefersField =
                                !!defaultField &&
                                !!tile &&
                                isDashboardComposerChartTile(tile) &&
                                !draftState.target.isSqlColumn;
                            if (defaultColumn && !prefersField) {
                                // Set SQL chart fallback column
                                target = {
                                    fieldId: defaultColumn.reference,
                                    tableName: 'mock_table',
                                    isSqlColumn: true,
                                    fallbackType: defaultColumn.type,
                                };
                            } else if (defaultField) {
                                // Set default field
                                target = {
                                    fieldId: getItemId(defaultField),
                                    tableName: defaultField.table,
                                };
                            }
                        }

                        if (!target) return draftState;

                        draftState.tileTargets[tileUuid] =
                            keepDashboardTileSources(
                                draftFilterRule?.tileTargets?.[tileUuid],
                                target,
                            );
                        return draftState;
                    }
                    case FilterActions.REMOVE:
                        draftState.tileTargets[tileUuid] = false;
                        return draftState;

                    default:
                        return assertUnreachable(
                            action,
                            'Invalid FilterActions',
                        );
                }
            });

            setDraftFilterRule(changedFilterRule);
        },
        [
            selectedField,
            availableTileFilters,
            setDraftFilterRule,
            draftFilterRule,
            sqlChartTilesMetadata,
            tiles,
        ],
    );

    const handleToggleAll = useCallback(
        (checked: boolean, targetTileUuids: string[]) => {
            if (!checked) {
                const newFilterRule = produce(draftFilterRule, (draftState) => {
                    if (!draftState) return;

                    draftState.tileTargets = draftState.tileTargets ?? {};
                    targetTileUuids.forEach((tileUuid) => {
                        if (!draftState.tileTargets) return;
                        draftState.tileTargets[tileUuid] = false;
                    });
                    return draftState;
                });

                setDraftFilterRule(newFilterRule);
            } else {
                const newFilterRule = produce(draftFilterRule, (draftState) => {
                    if (!draftState) return;

                    draftState.tileTargets = draftState.tileTargets ?? {};
                    targetTileUuids.forEach((tileUuid) => {
                        if (!draftState.tileTargets) return;

                        const tile = tiles.find(
                            ({ uuid }) => uuid === tileUuid,
                        );
                        if (tile && isDashboardDataAppTileType(tile)) {
                            delete draftState.tileTargets[tileUuid];
                            return;
                        }

                        if (!selectedField) return;
                        draftState.tileTargets[tileUuid] =
                            keepDashboardTileSources(
                                draftFilterRule?.tileTargets?.[tileUuid],
                                {
                                    fieldId: getItemId(selectedField),
                                    tableName: selectedField.table,
                                },
                            );
                    });
                    return draftState;
                });

                setDraftFilterRule(newFilterRule);
            }
        },
        [selectedField, setDraftFilterRule, draftFilterRule, tiles],
    );

    const handleApply = useCallback(() => {
        setSelectedTabId(FilterTabs.SETTINGS);

        const activeElement = document.activeElement;
        if (
            activeElement instanceof HTMLInputElement ||
            activeElement instanceof HTMLTextAreaElement
        ) {
            flushSync(() => activeElement.blur());
        }

        const ruleToSave = draftFilterRuleRef.current;
        if (ruleToSave) onSave(ruleToSave);
    }, [onSave]);

    const isApplyDisabled = !isFilterEnabled(draftFilterRule);

    const isLockedRequiredMissing =
        isLockedRequiredMissingValue(draftFilterRule);

    const applyDisabledTooltipLabel = getUiString(
        isLockedRequiredMissing
            ? 'filters.config.applyLockedRequiredTooltip'
            : 'filters.config.applyRequiredTooltip',
    );

    // Render nested dropdowns inside the popover (not portaled) so selecting an
    // option doesn't register as an outside click and close the whole popover.
    const inlinePopoverProps = {
        ...popoverProps,
        withinPortal: false,
    };

    return (
        // Keep dropdowns in document flow so the panel grows and Apply stays
        // reachable — PROD-2395.
        <Stack className={classes.inlineDropdowns}>
            <Tabs
                value={selectedTabId}
                onChange={(tabId) => {
                    if (tabId) setSelectedTabId(tabId as FilterTabs);
                }}
            >
                {isCreatingNew || isEditMode || isTemporary ? (
                    <Tabs.List mb="md">
                        <Tooltip
                            label={getUiString(
                                'filters.config.filterSettingsTabTooltip',
                            )}
                            position="top-start"
                        >
                            <Tabs.Tab value={FilterTabs.SETTINGS}>
                                {getUiString(
                                    'filters.config.filterSettingsTab',
                                )}
                            </Tabs.Tab>
                        </Tooltip>

                        <Tooltip
                            label={getUiString(
                                tabs.length > 1
                                    ? 'filters.config.tabsAndTilesTabTooltip'
                                    : 'filters.config.tilesTabTooltip',
                            )}
                            position="top-start"
                        >
                            <Tabs.Tab
                                value={FilterTabs.TILES}
                                disabled={!draftFilterRule}
                            >
                                {getUiString(
                                    tabs.length > 1
                                        ? 'filters.config.tabsAndTilesTab'
                                        : 'filters.config.tilesTab',
                                )}
                            </Tabs.Tab>
                        </Tooltip>
                    </Tabs.List>
                ) : null}

                <Tabs.Panel
                    value={FilterTabs.SETTINGS}
                    w="min(400px, calc(100vw - 56px))"
                >
                    <Stack gap="sm">
                        {isCreatingNew ? (
                            !!fields && fields.length > 0 ? (
                                <FilterFieldSelect
                                    fields={fields}
                                    availableTileFilters={availableTileFilters}
                                    tiles={tiles}
                                    tabs={tabs}
                                    activeTabUuid={activeTabUuid}
                                    selectedField={selectedField}
                                    onChange={handleChangeField}
                                    popoverProps={inlinePopoverProps}
                                />
                            ) : (
                                <SqlColumnSelect
                                    columns={columnsOptions}
                                    value={draftFilterRule?.target.fieldId}
                                    popoverProps={inlinePopoverProps}
                                    onChange={handleChangeColumn}
                                />
                            )
                        ) : selectedField ? (
                            <Group gap="xs">
                                <FieldIcon item={selectedField} />
                                {originalFilterRule?.label && !isEditMode ? (
                                    <Text span fz="sm" fw={500}>
                                        {originalFilterRule.label}
                                    </Text>
                                ) : (
                                    <FieldLabel item={selectedField} fz="sm" />
                                )}
                                {selectedField.description?.trim() && (
                                    <Tooltip
                                        label={selectedField.description}
                                        events={{
                                            hover: true,
                                            focus: true,
                                            touch: true,
                                        }}
                                        multiline
                                        maw={300}
                                        withinPortal={false}
                                    >
                                        <ActionIcon
                                            size="xs"
                                            aria-label={
                                                selectedField.description
                                            }
                                        >
                                            <MantineIcon
                                                icon={IconInfoCircle}
                                                color="dimmed"
                                            />
                                        </ActionIcon>
                                    </Tooltip>
                                )}
                            </Group>
                        ) : (
                            <Group gap="xs">
                                <MantineIcon
                                    icon={IconSql}
                                    size={'lg'}
                                    color={'#0E5A8A'}
                                />
                                {originalFilterRule?.label && !isEditMode ? (
                                    <Text span fz="sm" fw={500}>
                                        {originalFilterRule.label}
                                    </Text>
                                ) : (
                                    <Text span fz="sm" fw={500}>
                                        {draftFilterRule?.target.fieldId ||
                                            'SQL column'}
                                    </Text>
                                )}
                            </Group>
                        )}

                        {draftFilterRule && (
                            <FilterSettings
                                isEditMode={isEditMode}
                                isCreatingNew={isCreatingNew}
                                filterType={filterType}
                                field={selectedField}
                                filterRule={draftFilterRule}
                                originalFilterRule={originalFilterRule}
                                onChangeFilterRule={handleChangeFilterRule}
                                onEditRequirementRules={onEditRequirementRules}
                                popoverProps={inlinePopoverProps}
                            />
                        )}

                        {isCreatingNew &&
                            draftFilterRule &&
                            tabs.length > 1 && (
                                <FilterCoverageSummary
                                    draftFilterRule={draftFilterRule}
                                    tiles={tiles}
                                    tabs={tabs}
                                    activeTabUuid={activeTabUuid}
                                    availableTileFilters={availableTileFilters}
                                    onNavigateToTilesTab={() =>
                                        setSelectedTabId(FilterTabs.TILES)
                                    }
                                />
                            )}
                    </Stack>
                </Tabs.Panel>

                {draftFilterRule && selectedTabId === FilterTabs.TILES && (
                    <Tabs.Panel
                        value={FilterTabs.TILES}
                        w="min(500px, calc(100vw - 56px))"
                        data-testid="DashboardFilterConfiguration/ChartTiles"
                    >
                        <TileFilterConfiguration
                            field={selectedField}
                            tabs={tabs}
                            filterRule={draftFilterRule}
                            popoverProps={inlinePopoverProps}
                            tiles={tiles}
                            availableTileFilters={availableTileFilters}
                            onChange={handleChangeTileConfiguration}
                            onToggleAll={handleToggleAll}
                        />
                    </Tabs.Panel>
                )}
            </Tabs>

            <Flex gap="sm">
                <Box flex={1} />

                {!isTemporary &&
                    isFilterModified &&
                    selectedTabId === FilterTabs.SETTINGS &&
                    !isEditMode && (
                        <Tooltip
                            label={getUiString(
                                'filters.config.resetToOriginal',
                            )}
                            position="left"
                        >
                            <Button
                                aria-label={getUiString(
                                    'filters.config.resetToOriginalAria',
                                )}
                                size="xs"
                                variant="default"
                                color="gray"
                                onClick={handleRevert}
                            >
                                <MantineIcon icon={IconRotate2} />
                            </Button>
                        </Tooltip>
                    )}

                <Tooltip
                    label={applyDisabledTooltipLabel}
                    disabled={!isApplyDisabled && !isLockedRequiredMissing}
                >
                    <Box>
                        <Button
                            size="xs"
                            disabled={
                                isApplyDisabled || isLockedRequiredMissing
                            }
                            // We use onMouseDown instead of onClick: when an
                            // inline dropdown (Select/MultiSelect) is open,
                            // Mantine's click-outside detector fires on
                            // mousedown and the subsequent click event never
                            // reaches the Apply button — so a real-user click
                            // would otherwise need two presses to apply.
                            onMouseDown={handleApply}
                            onClick={(event) => {
                                // Keyboard and assistive activation do not emit mousedown.
                                if (event.detail === 0) handleApply();
                            }}
                        >
                            {getUiString('filters.apply')}
                        </Button>
                    </Box>
                </Tooltip>
            </Flex>
        </Stack>
    );
};

export default FilterConfiguration;
