import { DimensionType, type VizColumn } from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Collapse,
    Group,
    ScrollArea,
    Stack,
    TextInput,
    Tooltip,
} from '@mantine/core';
import { IconEye, IconEyeOff, IconNumber123 } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import {
    useAppDispatch as useVizDispatch,
    useAppSelector as useVizSelector,
} from '../../../features/sqlRunner/store/hooks';
import scrollAreaClasses from '../../../styles/ScrollArea.module.css';
import MantineIcon from '../../common/MantineIcon';
import { Config } from '../../VisualizationConfigs/common/Config';
import { TableFieldIcon } from '../Icons';
import {
    updateColumnFormatOption,
    updateColumnVisibility,
    updateFieldLabel,
} from '../store/tableVisSlice';
import { TableVisColumnFormatConfig } from './TableVisColumnFormatConfig';
import classes from './TableVisConfiguration.module.css';

const TableVisConfiguration: FC<{ columns: VizColumn[] }> = ({ columns }) => {
    const dispatch = useVizDispatch();

    const columnsConfig = useVizSelector(
        (state) => state.tableVisConfig.columns,
    );
    const [formatReference, setFormatReference] = useState<string | null>(null);

    if (!columnsConfig) {
        return null;
    }

    return (
        <ScrollArea
            offsetScrollbars
            scrollbars="y"
            classNames={{ content: scrollAreaClasses.verticalContent }}
            type="auto"
            flex={1}
            mb="md"
        >
            <Config>
                <Config.Section>
                    <Config.Heading>Column labels</Config.Heading>

                    {Object.keys(columnsConfig).map((reference) => {
                        const fieldType = columns?.find(
                            (c) => c.reference === reference,
                        )?.type;

                        const isNumber = fieldType === DimensionType.NUMBER;
                        const hasFormat =
                            !!columnsConfig[reference].formatOptions;
                        const isFormatOpen = formatReference === reference;

                        return (
                            <Stack key={reference} gap="xs">
                                <Group gap="xs" wrap="nowrap">
                                    <TextInput
                                        size="xs"
                                        flex={1}
                                        value={columnsConfig[reference].label}
                                        leftSection={
                                            fieldType && (
                                                <TableFieldIcon
                                                    fieldType={fieldType}
                                                />
                                            )
                                        }
                                        readOnly={
                                            !columnsConfig[reference].visible
                                        }
                                        rightSectionPointerEvents="all"
                                        rightSection={
                                            <ActionIcon
                                                aria-label="Toggle column visibility"
                                                onMouseDown={(event) =>
                                                    event.preventDefault()
                                                }
                                                onClick={() =>
                                                    dispatch(
                                                        updateColumnVisibility({
                                                            reference,
                                                            visible:
                                                                !columnsConfig[
                                                                    reference
                                                                ].visible,
                                                        }),
                                                    )
                                                }
                                            >
                                                <MantineIcon
                                                    icon={
                                                        columnsConfig[reference]
                                                            .visible
                                                            ? IconEye
                                                            : IconEyeOff
                                                    }
                                                />
                                            </ActionIcon>
                                        }
                                        onChange={(e) => {
                                            dispatch(
                                                updateFieldLabel({
                                                    reference,
                                                    label: e.target.value,
                                                }),
                                            );
                                        }}
                                        classNames={{
                                            input: columnsConfig[reference]
                                                .visible
                                                ? undefined
                                                : classes.hiddenColumnInput,
                                        }}
                                    />
                                    {isNumber && (
                                        <Tooltip
                                            label="Number format"
                                            position="top"
                                        >
                                            <ActionIcon
                                                aria-label={`Format ${columnsConfig[reference].label}`}
                                                aria-expanded={isFormatOpen}
                                                variant={
                                                    isFormatOpen || hasFormat
                                                        ? 'light'
                                                        : 'subtle'
                                                }
                                                color={
                                                    hasFormat ? 'blue' : 'gray'
                                                }
                                                onClick={() =>
                                                    setFormatReference(
                                                        isFormatOpen
                                                            ? null
                                                            : reference,
                                                    )
                                                }
                                            >
                                                <MantineIcon
                                                    icon={IconNumber123}
                                                />
                                            </ActionIcon>
                                        </Tooltip>
                                    )}
                                </Group>
                                {isNumber && (
                                    <Collapse expanded={isFormatOpen}>
                                        <Box className={classes.formatOptions}>
                                            <TableVisColumnFormatConfig
                                                formatOptions={
                                                    columnsConfig[reference]
                                                        .formatOptions
                                                }
                                                onChangeFormatOption={(
                                                    path,
                                                    value,
                                                ) =>
                                                    dispatch(
                                                        updateColumnFormatOption(
                                                            {
                                                                reference,
                                                                path,
                                                                value,
                                                            },
                                                        ),
                                                    )
                                                }
                                            />
                                        </Box>
                                    </Collapse>
                                )}
                            </Stack>
                        );
                    })}
                </Config.Section>
            </Config>
        </ScrollArea>
    );
};

export default TableVisConfiguration;
