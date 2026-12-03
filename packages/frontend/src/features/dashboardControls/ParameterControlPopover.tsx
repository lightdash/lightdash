import {
    getAllowedParameterValue,
    interpolateUiString,
    resolveParameterDefault,
    type DashboardParameterControl,
    type ParametersValuesMap,
    type ParameterValue,
    type UiStringResolver,
} from '@lightdash/common';
import { Box, Group, Stack, Text } from '@mantine/core';
import { IconAdjustmentsHorizontal } from '@tabler/icons-react';
import { isEqual } from 'es-toolkit/compat';
import { useState, type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import { useUiStrings } from '../../ee/providers/Embed/useUiStrings';
import {
    selectControlSections,
    useDashboardSelector,
} from '../dashboard/store';
import { ParameterInput } from '../parameters/components/ParameterInput';
import { ShadowedReservedNameWarning } from '../parameters/components/ShadowedReservedNameWarning';
import { type ParameterDataDefault } from '../parameters/utils/parameterDataDefaults';
import { getParameterDisplayValue } from '../parameters/utils/parameterDisplayValue';
import {
    RenamableName,
    DescriptionInfo,
    SettingsButton,
    SettingsHeader,
    ShowToViewersSetting,
    TilesChip,
} from './ControlPopoverParts';
import { focusParameterValueOnMount } from './editorFocus';
import { formatTileCount, formatTilesOf } from './fieldLabels';
import classes from './FilterEditor.module.css';
import {
    EditorActions,
    EditorFrame,
    type EditorView as PopoverView,
} from './FilterPopover';
import { useRefocusAfter } from './nameFocus';
import { NameInput } from './NameInput';
import {
    getParameterLabel,
    type ParameterControlParameter,
} from './parameterControlsBar';
import { SectionSetting } from './SectionSetting';
import { useSettingsCogFocus } from './useSettingsCogFocus';

// Apply's reason at no tiles, an editor's, as the filter's

const hasValue = (value: ParameterValue | null) =>
    value !== null && value !== '' && !(Array.isArray(value) && !value.length);

// What clearing the value falls back to, while there is a value to clear.
// Values resolve per parameter key, so a mix of defaults says nothing rather
// than guess; with no default at all each tile keeps its own value
const getClearedCaption = (
    getUiString: UiStringResolver,
    parameters: ParameterControlParameter[],
    timezone: string | undefined,
): string | null => {
    const [firstParameter] = parameters;
    if (firstParameter === undefined) return null;
    const defaults = parameters.map(({ definition }) =>
        resolveParameterDefault(definition, new Date(), timezone),
    );
    const [first] = defaults;
    if (defaults.every((value) => value === undefined))
        return getUiString('controls.parameter.clearedUsesOwnValue');
    return first !== undefined &&
        defaults.every((value) => isEqual(value, first))
        ? interpolateUiString(
              getUiString('controls.parameter.clearedUsesDefault'),
              {
                  value: getParameterDisplayValue(
                      firstParameter.definition,
                      first,
                  ),
              },
          )
        : null;
};

type Props = {
    control: DashboardParameterControl;
    /** Another pill on the bar has the same name: its model, appended (null: none). */
    nameSuffix: string | null;
    /** The parameters it sets that have a definition, in its key order. */
    parameters: ParameterControlParameter[];
    /** What its input edits: its value type, with its first parameter's options. */
    input: ParameterControlParameter;
    /** Shown while the control has no value of its own; never written to it. */
    dataDefault?: ParameterDataDefault | null;
    /** Distinct tiles it sets: the N in "Sets N of M tiles". */
    tileCount: number;
    /** Its tiles were chosen in this edit: none left blocks Apply, as the mapping row's. */
    hasChosenTiles: boolean;
    /** For a parameter whose options come from a field's values. */
    projectUuid: string;
    /** Resolves a `today` default on the project's calendar. */
    projectTimezone: string | null;
    /** The dashboard's parameter values, which a field's value search reads. */
    parameterValues: ParametersValuesMap;
    /** Parameter keys that override a system variable of the same name. */
    shadowedReservedNames: string[];
    isViewer: boolean;
    /** A tile needs a value and the control has none: the input's error. */
    isMissingRequired: boolean;
    /** Every tile on the dashboard: the M in "Sets N of M tiles", as filters. */
    totalTileCount: number;
    initialView: PopoverView;
    /** Apply's label (default the registry's "Apply"). */
    applyLabel?: string;
    /** Another pill was clicked over unapplied changes: "Apply changes to ... first?" */
    isAsking: boolean;
    onResolvePending: (shouldApply: boolean) => void;
    onChange: (next: DashboardParameterControl) => void;
    onCancel: () => void;
    onApply: () => void;
    /** Null: the count alone, with no "Choose tiles". */
    onChooseTiles: (() => void) | null;
};

// The filter popover's sentence for a parameter: no operator, the shipped
// parameter input, and the same footer
export const ParameterControlPopover: FC<Props> = ({
    control,
    nameSuffix,
    parameters,
    input,
    dataDefault = null,
    tileCount,
    hasChosenTiles,
    projectUuid,
    projectTimezone,
    parameterValues,
    shadowedReservedNames,
    isViewer,
    isMissingRequired,
    totalTileCount,
    initialView,
    applyLabel,
    isAsking,
    onResolvePending,
    onChange,
    onCancel,
    onApply,
    onChooseTiles,
}) => {
    const getUiString = useUiStrings();
    const sections = useDashboardSelector(selectControlSections);
    // As the filter's Settings summary: the section is its whole summary
    const sectionName =
        sections.find(({ id }) => id === control.sectionId)?.name ?? null;
    const [view, setView] = useState<PopoverView>(initialView);
    const [isRenaming, setIsRenaming] = useState(false);
    const { ref: nameRef, exit } = useRefocusAfter(isRenaming);
    const { focusValueView, focusSettingsCog, markBackFromSettings } =
        useSettingsCogFocus(focusParameterValueOnMount);
    const [first] = parameters;
    const label =
        control.label ??
        (first
            ? getParameterLabel(first)
            : getUiString('controls.parameter.unnamed'));
    const name = nameSuffix === null ? label : `${label} · ${nameSuffix}`;
    const description = input.definition.description?.trim();
    const shadowedKey =
        parameters.find(({ key }) => shadowedReservedNames.includes(key))
            ?.key ?? null;
    const applicableValue =
        control.value === null
            ? null
            : getAllowedParameterValue(input.definition, control.value);
    // A viewer's clear goes back to the dashboard's value, not the default
    const caption =
        !isViewer && hasValue(applicableValue)
            ? getClearedCaption(
                  getUiString,
                  parameters,
                  projectTimezone ?? undefined,
              )
            : null;

    const tilesOf = formatTilesOf(getUiString, tileCount, totalTileCount);
    const sets = interpolateUiString(getUiString('controls.sets'), {
        tiles:
            tileCount === totalTileCount
                ? formatTileCount(getUiString, totalTileCount)
                : `${tilesOf.count} ${tilesOf.noun}`,
    });
    const chooseTiles = getUiString('controls.chooseTiles');
    // Editors can save an empty assignment for later mapping, unless they
    // chose no tiles in this edit
    const applyBlockedReason =
        tileCount > 0
            ? null
            : isViewer
              ? getUiString('controls.setsNoTiles')
              : hasChosenTiles
                ? 'Choose at least one tile'
                : null;

    const valueView = (
        <Box ref={focusValueView}>
            <Group gap="xs" wrap="nowrap" className={classes.editorHeader}>
                <MantineIcon
                    icon={IconAdjustmentsHorizontal}
                    size={16}
                    color="dimmed"
                />
                {isRenaming ? (
                    <NameInput
                        initial={label}
                        placeholder={first ? getParameterLabel(first) : 'Name'}
                        onCommit={(text) =>
                            onChange({
                                ...control,
                                label:
                                    text.trim() === '' ||
                                    (control.label === null && text === label)
                                        ? null
                                        : text,
                            })
                        }
                        onDone={(how) => {
                            exit.current = how;
                            setIsRenaming(false);
                        }}
                    />
                ) : (
                    <RenamableName
                        name={name}
                        nameRef={nameRef}
                        onRename={isViewer ? null : () => setIsRenaming(true)}
                    />
                )}
                {description && !isRenaming && (
                    <DescriptionInfo description={description} />
                )}
                {shadowedKey !== null && !isRenaming && (
                    <ShadowedReservedNameWarning paramKey={shadowedKey} />
                )}
                {!isViewer && (
                    <SettingsButton
                        summary={sectionName}
                        buttonRef={focusSettingsCog}
                        onClick={() => setView('settings')}
                    />
                )}
            </Group>
            <Stack gap="xs" className={classes.content}>
                {/* shortcut: a combined control edits through its first
                    parameter's options; fine while combined ones match */}
                <ParameterInput
                    paramKey={input.key}
                    parameter={input.definition}
                    value={
                        control.value ??
                        (dataDefault?.status === 'ready'
                            ? dataDefault.value
                            : null)
                    }
                    size="xs"
                    projectUuid={projectUuid}
                    parameterValues={parameterValues}
                    isError={isMissingRequired}
                    isDataDefaultUnavailable={
                        dataDefault?.status === 'unavailable'
                    }
                    dashboardControl={{
                        label: name,
                        unavailableOptions: getUiString(
                            'controls.parameter.unavailableOptions',
                        ),
                        refreshOptions: getUiString(
                            'controls.parameter.refreshOptions',
                        ),
                        clearLabel: getUiString('parameters.clear'),
                    }}
                    onParameterChange={(_key, value) =>
                        onChange({ ...control, value })
                    }
                />
                {caption !== null && (
                    <Text fz="xs" c="dimmed">
                        {caption}
                    </Text>
                )}
            </Stack>
        </Box>
    );

    const settingsView = (
        <>
            <SettingsHeader
                name={name}
                onBack={() => {
                    markBackFromSettings();
                    setView('value');
                }}
            />
            <Box className={classes.settingsRows}>
                <SectionSetting
                    sections={sections}
                    sectionId={control.sectionId ?? null}
                    onChange={(sectionId) => {
                        const { sectionId: _previous, ...rest } = control;
                        onChange(
                            sectionId === null ? rest : { ...rest, sectionId },
                        );
                    }}
                />
                <ShowToViewersSetting
                    hidden={!!control.hidden}
                    description="The value still applies to its tiles when hidden."
                    onChange={(hidden) => {
                        const { hidden: _hidden, ...rest } = control;
                        onChange(hidden ? { ...rest, hidden: true } : rest);
                    }}
                />
            </Box>
        </>
    );

    return (
        <EditorFrame
            name={name}
            applyBlockedReason={applyBlockedReason}
            isAsking={isAsking}
            onResolvePending={onResolvePending}
            footer={
                <EditorActions
                    applyBlockedReason={applyBlockedReason}
                    isApplyDisabled={false}
                    isAsking={isAsking}
                    applyLabel={applyLabel}
                    onCancel={onCancel}
                    onApply={onApply}
                />
            }
        >
            {view === 'settings' ? settingsView : valueView}
            {view === 'value' && !isViewer && (
                <Group gap="xs" align="center" px="md" pb="sm">
                    <TilesChip
                        label={sets}
                        chooseTiles={chooseTiles}
                        onChooseTiles={onChooseTiles}
                    />
                </Group>
            )}
        </EditorFrame>
    );
};
