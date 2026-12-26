import { type TrendLine as TrendLineType } from '@lightdash/common';
import {
    Accordion,
    Center,
    Group,
    SegmentedControl,
    Select,
    Stack,
    TextInput,
} from '@mantine/core';
import {
    IconLayoutAlignLeft,
    IconLayoutAlignRight,
    IconLayoutAlignTop,
    IconLineDashed,
    IconLineDotted,
    IconMinus,
    type Icon,
} from '@tabler/icons-react';
import { useState, type FC } from 'react';
import MantineIcon from '../../../common/MantineIcon';
import {
    useSeriesColor,
    useVisualizationInputs,
} from '../../../LightdashVisualization/useVisualizationContext';
import ColorSelector from '../../ColorSelector';
import { AccordionControl } from '../../common/AccordionControl';
import { Config } from '../../common/Config';
import { findTrendLineOption, type TrendLineOption } from './trendLineOptions';
import { TrendLineReadout } from './TrendLineReadout';

type Props = {
    index: number;
    trendLine: TrendLineType;
    options: TrendLineOption[];
    /** Options no other trend line follows */
    freeOptions: TrendLineOption[];
    xField: string | undefined;
    isOpen: boolean;
    onToggle: () => void;
    onChange: (trendLine: TrendLineType) => void;
    onRemove: () => void;
};

const LINE_STYLES = [
    { value: 'dashed', label: 'Dashed', icon: IconLineDashed },
    { value: 'dotted', label: 'Dotted', icon: IconLineDotted },
    { value: 'solid', label: 'Solid', icon: IconMinus },
] as const;

const LABEL_POSITIONS = [
    { value: 'start', label: 'Start', icon: IconLayoutAlignLeft },
    { value: 'middle', label: 'Middle', icon: IconLayoutAlignTop },
    { value: 'end', label: 'End', icon: IconLayoutAlignRight },
] as const;

const toIconOption = <T extends string>(option: {
    value: T;
    label: string;
    icon: Icon;
}) => ({
    value: option.value,
    label: (
        <Center aria-label={option.label} title={option.label}>
            <MantineIcon icon={option.icon} />
        </Center>
    ),
});

export const TrendLine: FC<Props> = ({
    index,
    trendLine,
    options,
    freeOptions,
    xField,
    isOpen,
    onToggle,
    onChange,
    onRemove,
}) => {
    const { colorPalette } = useVisualizationInputs();
    const getSeriesColor = useSeriesColor();
    const [label, setLabel] = useState(trendLine.name ?? '');

    const selected = findTrendLineOption(options, trendLine);
    const color =
        trendLine.color ??
        (selected?.series.length === 1
            ? getSeriesColor(selected.series[0])
            : undefined);

    return (
        <Accordion.Item value={trendLine.uuid}>
            <AccordionControl
                label={trendLine.name || `Trend line ${index}`}
                description={selected?.label}
                onControlClick={onToggle}
                onRemove={onRemove}
                extraControlElements={
                    <ColorSelector
                        ariaLabel="Select trend line color"
                        color={color}
                        swatches={colorPalette}
                        withAlpha
                        onColorChange={(newColor) =>
                            onChange({ ...trendLine, color: newColor })
                        }
                        onColorReset={
                            trendLine.color
                                ? () =>
                                      onChange({
                                          ...trendLine,
                                          color: undefined,
                                      })
                                : undefined
                        }
                        resetLabel="Use series color"
                    />
                }
            />

            <Accordion.Panel>
                <Stack gap="xs">
                    {isOpen && (
                        <TrendLineReadout
                            uuid={trendLine.uuid}
                            xField={xField}
                        />
                    )}
                    <Group wrap="nowrap" grow align="baseline" gap="sm">
                        <Select
                            size="xs"
                            label={<Config.Label>Series</Config.Label>}
                            placeholder="Select a series"
                            allowDeselect={false}
                            data={options.map((option) => ({
                                value: option.value,
                                label: option.label,
                                disabled: !freeOptions.includes(option),
                            }))}
                            value={selected?.value ?? null}
                            onChange={(value) => {
                                const option = options.find(
                                    (o) => o.value === value,
                                );
                                if (option) {
                                    onChange({
                                        ...trendLine,
                                        fieldRef: option.fieldRef,
                                    });
                                }
                            }}
                        />
                        <TextInput
                            size="xs"
                            label={<Config.Label>Label</Config.Label>}
                            placeholder="No label"
                            value={label}
                            onChange={(e) => setLabel(e.target.value)}
                            onBlur={() =>
                                onChange({
                                    ...trendLine,
                                    name: label.trim() || undefined,
                                })
                            }
                        />
                    </Group>
                    <Group wrap="nowrap" grow align="baseline" gap="sm">
                        <Stack gap="two">
                            <Config.Label>Style</Config.Label>
                            <SegmentedControl
                                size="xs"
                                value={trendLine.lineType ?? 'dashed'}
                                data={LINE_STYLES.map(toIconOption)}
                                onChange={(lineType) =>
                                    onChange({ ...trendLine, lineType })
                                }
                            />
                        </Stack>
                        <Stack gap="two">
                            <Config.Label>Label position</Config.Label>
                            <SegmentedControl
                                size="xs"
                                disabled={!trendLine.name}
                                value={trendLine.labelPosition ?? 'end'}
                                data={LABEL_POSITIONS.map(toIconOption)}
                                onChange={(labelPosition) =>
                                    onChange({ ...trendLine, labelPosition })
                                }
                            />
                        </Stack>
                    </Group>
                </Stack>
            </Accordion.Panel>
        </Accordion.Item>
    );
};
