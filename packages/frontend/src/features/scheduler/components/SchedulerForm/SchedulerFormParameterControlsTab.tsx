import {
    applyParameterControlValues,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import { ActionIcon, Center, Group, Stack, Text, Tooltip } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../../../components/common/MantineIcon';
import { useUiStrings } from '../../../../ee/providers/Embed/useUiStrings';
import { getParameterControlOptionValues } from '../../../dashboard/store/parameterControls';
import {
    getDeliveryControlValue,
    keepEntries,
    setDeliveryControlValue,
    type DeliveryParameterControl,
    type DeliveryParameterValues,
} from '../../utils/schedulerParameterControls';
import { formatParameterValue } from './layout/schedulerDetailSummary';
import { ParameterItem } from './SchedulerFormParametersTab';

type Props = {
    controls: DeliveryParameterControl[];
    values: DeliveryParameterValues;
    currentParameterValues: ParametersValuesMap;
    availableParameters: ParameterDefinitions;
    projectUuid: string;
    onChange: (values: DeliveryParameterValues) => void;
};

const ExtraValueRow: FC<{
    label: string;
    value: ParameterValue | null;
    tooltip: string;
    onRemove: () => void;
}> = ({ label, value, tooltip, onRemove }) => (
    <Group gap="xs" wrap="nowrap" align="flex-start">
        <Group gap="xs" opacity={0.5} flex={1} miw={0}>
            <Text span fw={500} fz="sm">
                {label}
            </Text>
            <Text fz="xs" c="dimmed" span>
                = {formatParameterValue(value)}
            </Text>
        </Group>
        <Tooltip label={tooltip} fz="xs">
            <ActionIcon size="xs" aria-label="Remove value" onClick={onRemove}>
                <MantineIcon icon={IconX} />
            </ActionIcon>
        </Tooltip>
    </Group>
);

/** A dashboard delivery's parameters, one row per saved parameter control */
export const SchedulerFormParameterControlsTab: FC<Props> = ({
    controls,
    values,
    currentParameterValues,
    availableParameters,
    projectUuid,
    onChange,
}) => {
    const getUiString = useUiStrings();
    const savedControls = controls.map(({ control }) => control);
    // What the delivery sends to each tile, for cascading options
    const deliveryInputs = {
        controls: applyParameterControlValues(
            savedControls,
            values.parameterControlValues ?? {},
        ),
        overrides: values.parameters ?? {},
        pickedControlIds: Object.keys(values.parameterControlValues ?? {}),
        userParameterNames: Object.keys(availableParameters),
        tilePicks: {},
    };
    const removed = Object.entries(values.parameterControlValues ?? {}).filter(
        ([id]) => !savedControls.some((control) => control.id === id),
    );

    const byNameOnly = Object.entries(values.parameters ?? {}).filter(
        ([key]) =>
            !savedControls.some((control) =>
                Object.hasOwn(control.parameters, key),
            ),
    );

    if (
        controls.length === 0 &&
        removed.length === 0 &&
        byNameOnly.length === 0
    ) {
        return (
            <Center component={Stack} h={100}>
                <Text c="dimmed">No parameters on this dashboard.</Text>
            </Center>
        );
    }

    return (
        <Stack>
            {controls.map(({ control, name, tileReferences }) => {
                const key = Object.keys(control.parameters)[0] ?? control.id;
                const value = getDeliveryControlValue(control, values);
                const tileCount = Object.keys(tileReferences).length;
                return (
                    <ParameterItem
                        key={control.id}
                        paramKey={key}
                        parameter={{
                            ...availableParameters[key],
                            ...control.valueType,
                            label: name,
                            description: `Sets ${tileCount} ${tileCount === 1 ? 'tile' : 'tiles'}`,
                        }}
                        dashboardValue={value}
                        hasChanged={Object.hasOwn(
                            values.parameterControlValues ?? {},
                            control.id,
                        )}
                        onChange={(_, next) =>
                            onChange(
                                setDeliveryControlValue(
                                    savedControls,
                                    values,
                                    control.id,
                                    // Cleared: no value of its own
                                    next === null ||
                                        next === '' ||
                                        (Array.isArray(next) &&
                                            next.length === 0)
                                        ? undefined
                                        : next,
                                ),
                            )
                        }
                        onRevert={() =>
                            onChange(
                                setDeliveryControlValue(
                                    savedControls,
                                    values,
                                    control.id,
                                    undefined,
                                ),
                            )
                        }
                        projectUuid={projectUuid}
                        // Keeps a stored value visible when the option search leaves it out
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
                        parameterValues={getParameterControlOptionValues({
                            controlInputs: deliveryInputs,
                            dashboardValues: {
                                ...currentParameterValues,
                                ...values.parameters,
                            },
                            tileUuids: Object.keys(tileReferences),
                            key,
                            tileParameterReferences: tileReferences,
                        })}
                    />
                );
            })}
            {removed.map(([id, value]) => (
                <ExtraValueRow
                    key={id}
                    label="Removed control"
                    value={value}
                    tooltip="This control is no longer on the dashboard. Remove its value from the delivery"
                    onRemove={() =>
                        onChange({
                            ...values,
                            parameterControlValues: keepEntries(
                                values.parameterControlValues ?? {},
                                (_, entryId) => entryId !== id,
                            ),
                        })
                    }
                />
            ))}
            {byNameOnly.map(([key, value]) => (
                <ExtraValueRow
                    key={key}
                    label={availableParameters[key]?.label ?? key}
                    value={value}
                    tooltip="No control on this dashboard sets this parameter. Remove its value from the delivery"
                    onRemove={() =>
                        onChange({
                            ...values,
                            parameters: keepEntries(
                                values.parameters ?? {},
                                (_, entryKey) => entryKey !== key,
                            ),
                        })
                    }
                />
            ))}
        </Stack>
    );
};
