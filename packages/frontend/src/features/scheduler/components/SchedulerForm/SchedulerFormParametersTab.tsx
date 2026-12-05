import {
    isDateRangeParameterValue,
    resolveParameterDefault,
    type Dashboard,
    type LightdashProjectParameter,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import {
    ActionIcon,
    Center,
    Group,
    Loader,
    Stack,
    Text,
    Tooltip,
} from '@mantine/core';
import { IconPencil, IconRotate2 } from '@tabler/icons-react';
import { isEqual } from 'es-toolkit/compat';
import {
    useCallback,
    useMemo,
    useState,
    type ComponentProps,
    type FC,
} from 'react';
import MantineIcon from '../../../../components/common/MantineIcon';
import { ParameterInput } from '../../../parameters/components/ParameterInput';
import { useParameterDisplayValue } from '../../../parameters/hooks/useParameterDisplayValue';
import { useProjectQueryTimezone } from '../../../parameters/hooks/useProjectQueryTimezone';

type SchedulerParameterItemProps = {
    paramKey: string;
    parameter: LightdashProjectParameter;
    dashboardValue: ParameterValue | null;
    schedulerValue?: ParameterValue | null;
    onChange: (paramKey: string, value: ParameterValue | null) => void;
    onRevert: () => void;
    hasChanged: boolean;
    projectUuid: string;
    parameterValues?: ParametersValuesMap;
    dashboardControl?: ComponentProps<
        typeof ParameterInput
    >['dashboardControl'];
};

export const ParameterItem: FC<SchedulerParameterItemProps> = ({
    paramKey,
    parameter,
    dashboardValue,
    schedulerValue,
    onChange,
    onRevert,
    hasChanged,
    projectUuid,
    parameterValues,
    dashboardControl,
}) => {
    const [isEditing, setIsEditing] = useState(false);
    const getParameterDisplayValue = useParameterDisplayValue();

    const currentValue = useMemo(
        () => schedulerValue ?? dashboardValue,
        [schedulerValue, dashboardValue],
    );

    const displayValue = useMemo(() => {
        if (
            currentValue === null ||
            currentValue === undefined ||
            currentValue === ''
        )
            return 'No value set';
        if (Array.isArray(currentValue)) {
            return currentValue.length > 0
                ? currentValue.join(', ')
                : 'No value set';
        }
        if (isDateRangeParameterValue(currentValue)) {
            return getParameterDisplayValue(parameter, currentValue);
        }
        return currentValue;
    }, [currentValue, getParameterDisplayValue, parameter]);

    return (
        <Stack key={paramKey} gap="xs">
            <Group gap="xs" wrap="nowrap" align="flex-start">
                <Group gap="xs" flex={1} miw={0}>
                    <Text span fw={500} fz="sm">
                        {parameter.label || paramKey}
                    </Text>

                    {parameter.description && (
                        <Text span size="xs" c="dimmed">
                            - {parameter.description}
                        </Text>
                    )}

                    {isEditing || hasChanged ? null : (
                        <Text fw={400} span c="dimmed" fz="xs">
                            = {displayValue}
                        </Text>
                    )}
                </Group>
                <Group gap={4} wrap="nowrap">
                    {hasChanged && (
                        <Tooltip
                            label="Reset parameter back to dashboard default"
                            fz="xs"
                        >
                            <ActionIcon
                                size="xs"
                                onClick={() => {
                                    if (isEditing) {
                                        setIsEditing(false);
                                    }
                                    onRevert();
                                }}
                            >
                                <MantineIcon icon={IconRotate2} />
                            </ActionIcon>
                        </Tooltip>
                    )}
                    <ActionIcon
                        size="xs"
                        variant="light"
                        disabled={isEditing || hasChanged}
                        onClick={() => {
                            setIsEditing(true);
                        }}
                    >
                        <MantineIcon icon={IconPencil} />
                    </ActionIcon>
                </Group>
            </Group>

            {(isEditing || hasChanged) && (
                <ParameterInput
                    paramKey={paramKey}
                    parameter={parameter}
                    value={currentValue}
                    onParameterChange={(key, value) => {
                        onChange(key, value);
                        if (isEditing) {
                            setIsEditing(false);
                        }
                    }}
                    size="xs"
                    projectUuid={projectUuid}
                    parameterValues={parameterValues}
                    dashboardControl={dashboardControl}
                />
            )}
        </Stack>
    );
};

type SchedulerParametersProps = {
    dashboard?: Dashboard;
    // Charts (threshold alerts) pass projectUuid directly since they have no
    // dashboard to source it from.
    projectUuid?: string;
    currentParameterValues?: ParametersValuesMap;
    onChange: (schedulerParameters: ParametersValuesMap) => void;
    schedulerParameterValues: ParametersValuesMap | undefined;
    availableParameters: ParameterDefinitions | undefined;
    isLoading: boolean;
};

export const SchedulerFormParametersTab: FC<SchedulerParametersProps> = ({
    dashboard,
    projectUuid,
    currentParameterValues = {},
    schedulerParameterValues,
    availableParameters,
    onChange,
    isLoading,
}) => {
    const timezone = useProjectQueryTimezone();
    const handleParameterChange = useCallback(
        (paramKey: string, value: ParameterValue | null) => {
            const updated = { ...schedulerParameterValues };

            if (
                value === null ||
                value === '' ||
                (Array.isArray(value) && value.length === 0)
            ) {
                // Remove parameter if set to empty/null
                delete updated[paramKey];
            } else {
                // Set parameter value
                updated[paramKey] = value;
            }

            onChange(updated);
        },
        [schedulerParameterValues, onChange],
    );

    const handleRevertParameter = useCallback(
        (paramKey: string) => {
            const updated = { ...schedulerParameterValues };
            delete updated[paramKey];
            onChange(updated);
        },
        [schedulerParameterValues, onChange],
    );

    const hasParameterChanged = useCallback(
        (paramKey: string) => {
            const schedulerValue = schedulerParameterValues?.[paramKey];
            if (!schedulerValue) return false;

            const parameterValue = currentParameterValues?.[paramKey];
            return !isEqual(schedulerValue, parameterValue);
        },
        [schedulerParameterValues, currentParameterValues],
    );

    if (isLoading) {
        return (
            <Center component={Stack} h={100}>
                <Loader color="gray" />
                <Text c="dimmed">Loading parameters...</Text>
            </Center>
        );
    }

    if (!availableParameters || Object.keys(availableParameters).length === 0) {
        return (
            <Center component={Stack} h={100}>
                <Text c="dimmed">No parameters defined for this project.</Text>
            </Center>
        );
    }

    return (
        <Stack>
            {Object.entries(availableParameters).map(
                ([paramKey, parameter]) => {
                    const schedulerValue = schedulerParameterValues?.[paramKey];
                    // Use actual dashboard parameter value, fallback to default if not set
                    const dashboardValue =
                        currentParameterValues?.[paramKey] ??
                        resolveParameterDefault(
                            parameter,
                            new Date(),
                            timezone,
                        ) ??
                        null;

                    return (
                        <ParameterItem
                            key={paramKey}
                            paramKey={paramKey}
                            parameter={parameter}
                            dashboardValue={dashboardValue}
                            schedulerValue={schedulerValue}
                            onChange={handleParameterChange}
                            onRevert={() => handleRevertParameter(paramKey)}
                            hasChanged={hasParameterChanged(paramKey)}
                            projectUuid={
                                projectUuid || dashboard?.projectUuid || ''
                            }
                            parameterValues={{
                                ...currentParameterValues,
                                ...schedulerParameterValues,
                            }}
                        />
                    );
                },
            )}
        </Stack>
    );
};
