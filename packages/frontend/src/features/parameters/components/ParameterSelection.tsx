import {
    type LightdashProjectParameter,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import {
    Box,
    Button,
    Flex,
    Group,
    SimpleGrid,
    Stack,
    Text,
    Tooltip,
} from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../../components/common/MantineIcon';
import {
    isDataDefaultUnavailable,
    withDataDefault,
    type ParameterDataDefaults,
} from '../utils/parameterDataDefaults';
import { ParameterInput } from './ParameterInput';
import classes from './ParameterSelection.module.css';
import { ShadowedReservedNameWarning } from './ShadowedReservedNameWarning';

type ParameterSelectionProps = {
    parameters?: Record<string, LightdashProjectParameter>;
    missingRequiredParameters?: string[] | null;
    isLoading?: boolean;
    isError?: boolean;
    parameterValues: ParametersValuesMap;
    onParameterChange: (paramKey: string, value: ParameterValue | null) => void;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
    showClearAll?: boolean;
    onClearAll?: () => void;
    cols?: number;
    projectUuid?: string;
    loadingMessage?: string;
    disabled?: boolean;
    shadowedReservedNames?: string[];
    dataDefaults?: ParameterDataDefaults;
};

export const ParameterSelection: FC<ParameterSelectionProps> = ({
    parameters,
    isLoading,
    isError,
    parameterValues,
    onParameterChange,
    size = 'xs',
    showClearAll = false,
    onClearAll,
    cols = 1,
    projectUuid,
    disabled = false,
    missingRequiredParameters,
    shadowedReservedNames = [],
    dataDefaults = {},
}) => {
    const parameterKeys = parameters ? Object.keys(parameters) : [];
    const selectedParametersCount = Object.values(parameterValues).filter(
        (value) => value !== null && value !== '',
    ).length;

    if (isLoading) {
        return (
            <Text size={size} c="dimmed">
                Loading parameters...
            </Text>
        );
    }

    if (isError) {
        return (
            <Text size={size} c="dimmed">
                Failed to load parameters
            </Text>
        );
    }

    if (parameterKeys.length === 0) {
        return (
            <Text size={size} c="dimmed">
                No parameters available
            </Text>
        );
    }

    return (
        <Stack>
            <SimpleGrid cols={{ base: 1, sm: cols }} spacing="sm">
                {parameterKeys.map((paramKey) => {
                    const definition = parameters?.[paramKey];
                    if (!definition) {
                        return (
                            <Text key={paramKey}>Error loading parameter</Text>
                        );
                    }
                    const parameter = withDataDefault(
                        definition,
                        dataDefaults[paramKey],
                    );
                    return (
                        <Box key={paramKey} miw={0}>
                            <Group align="center" gap="xs" mb="xxs">
                                <Group align="center" gap="xs">
                                    <Text
                                        size={size}
                                        fw={500}
                                        className={classes.label}
                                    >
                                        {parameters?.[paramKey]?.label ||
                                            paramKey}
                                    </Text>
                                    {parameters?.[paramKey]?.description && (
                                        <Tooltip
                                            position="top"
                                            maw={350}
                                            label={
                                                parameters?.[paramKey]
                                                    ?.description
                                            }
                                        >
                                            <MantineIcon
                                                icon={IconInfoCircle}
                                                color="dimmed"
                                                size="sm"
                                            />
                                        </Tooltip>
                                    )}
                                    {shadowedReservedNames.includes(
                                        paramKey,
                                    ) && (
                                        <ShadowedReservedNameWarning
                                            paramKey={paramKey}
                                        />
                                    )}
                                </Group>
                            </Group>
                            <ParameterInput
                                paramKey={paramKey}
                                parameter={parameter}
                                onParameterChange={onParameterChange}
                                value={parameterValues[paramKey]}
                                size={size}
                                projectUuid={projectUuid}
                                parameterValues={parameterValues}
                                disabled={disabled}
                                isError={missingRequiredParameters?.includes(
                                    paramKey,
                                )}
                                isDataDefaultUnavailable={isDataDefaultUnavailable(
                                    definition,
                                    dataDefaults[paramKey],
                                )}
                            />
                        </Box>
                    );
                })}
            </SimpleGrid>

            {showClearAll && selectedParametersCount > 0 && onClearAll && (
                <Flex justify="flex-end">
                    <Tooltip
                        label="Clear all parameter values"
                        position="bottom"
                    >
                        <Button
                            variant="subtle"
                            size="xs"
                            c="gray"
                            onClick={onClearAll}
                            disabled={disabled}
                        >
                            Clear all
                        </Button>
                    </Tooltip>
                </Flex>
            )}
        </Stack>
    );
};
