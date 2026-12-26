import { StackType, type TrendLine as TrendLineType } from '@lightdash/common';
import { getAxisTypeFromField } from '@lightdash/visualization/editor';
import { Accordion, Group, Text, Tooltip } from '@mantine/core';
import { IconHelpCircle } from '@tabler/icons-react';
import { useMemo, type FC } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
    selectCartesianEchartsConfig,
    selectCartesianLayout,
    selectCartesianSeries,
    useVisualizationSelector,
    type VisualizationStoreState,
} from '../../../../features/visualization/store';
import { useCartesianEditorActions } from '../../../../hooks/cartesianChartConfig/useCartesianChartConfig';
import MantineIcon from '../../../common/MantineIcon';
import { useVisualizationInputs } from '../../../LightdashVisualization/useVisualizationContext';
import accordionClasses from '../../common/Accordion.module.css';
import { AddButton } from '../../common/AddButton';
import { Config } from '../../common/Config';
import { useControlledAccordion } from '../../common/hooks/useControlledAccordion';
import { TrendLine } from './TrendLine';
import {
    getFreeTrendLineOptions,
    getTrendLineOptions,
} from './trendLineOptions';

const EMPTY_TREND_LINES: TrendLineType[] = [];

const selectTrendLines = (state: VisualizationStoreState) =>
    selectCartesianEchartsConfig(state)?.trendLines ?? EMPTY_TREND_LINES;

export const TrendLines: FC = () => {
    const { openItems, handleAccordionChange, addNewItem, removeItem } =
        useControlledAccordion();
    const { itemsMap } = useVisualizationInputs();
    const series = useVisualizationSelector(selectCartesianSeries);
    const layout = useVisualizationSelector(selectCartesianLayout);
    const trendLines = useVisualizationSelector(selectTrendLines);
    const { setTrendLines } = useCartesianEditorActions();

    const options = useMemo(
        () => getTrendLineOptions(series ?? [], itemsMap ?? {}),
        [series, itemsMap],
    );

    const [nextOption] = getFreeTrendLineOptions(options, trendLines);

    const onAdd = () => {
        if (!nextOption) return;
        const uuid = uuidv4();
        setTrendLines([...trendLines, { uuid, fieldRef: nextOption.fieldRef }]);
        addNewItem(uuid);
    };

    const isStack100 = layout?.stack === StackType.PERCENT;
    const xItem = layout?.xField ? itemsMap?.[layout.xField] : undefined;
    const hasTextXAxis = xItem && getAxisTypeFromField(xItem) === 'category';

    return (
        <Config>
            <Config.Section>
                <Config.Group>
                    <Group gap="xxs">
                        <Config.Heading>Trend lines</Config.Heading>
                        <Tooltip
                            withinPortal
                            multiline
                            maw={280}
                            label="This is calculated as a line of best fit"
                        >
                            <MantineIcon
                                icon={IconHelpCircle}
                                color="dimmed"
                                aria-label="This is calculated as a line of best fit"
                            />
                        </Tooltip>
                    </Group>
                    <AddButton
                        onClick={onAdd}
                        disabled={!nextOption || isStack100}
                        aria-label="Add trend line"
                    />
                </Config.Group>
                {isStack100 ? (
                    <Text size="xs" c="dimmed">
                        100% stacked charts always add up to the same total, so
                        they have no trend to draw.
                    </Text>
                ) : (
                    hasTextXAxis &&
                    trendLines.length > 0 && (
                        <Text size="xs" c="dimmed">
                            The x-axis isn't a date or a number, so the line
                            follows the order of the categories.
                        </Text>
                    )
                )}
                <Accordion
                    multiple
                    variant="contained"
                    transparentActiveItem
                    value={openItems}
                    onChange={handleAccordionChange}
                    className={accordionClasses.containedList}
                    classNames={{
                        control: accordionClasses.containedControl,
                        label: accordionClasses.containedLabel,
                    }}
                >
                    {trendLines.map((trendLine, index) => (
                        <TrendLine
                            key={trendLine.uuid}
                            index={index + 1}
                            trendLine={trendLine}
                            options={options}
                            freeOptions={getFreeTrendLineOptions(
                                options,
                                trendLines.filter(
                                    ({ uuid }) => uuid !== trendLine.uuid,
                                ),
                            )}
                            xField={layout?.xField}
                            isOpen={openItems.includes(trendLine.uuid)}
                            onToggle={() =>
                                openItems.includes(trendLine.uuid)
                                    ? removeItem(trendLine.uuid)
                                    : addNewItem(trendLine.uuid)
                            }
                            onChange={(updated) =>
                                setTrendLines(
                                    trendLines.map((line) =>
                                        line.uuid === updated.uuid
                                            ? updated
                                            : line,
                                    ),
                                )
                            }
                            onRemove={() =>
                                setTrendLines(
                                    trendLines.filter(
                                        ({ uuid }) => uuid !== trendLine.uuid,
                                    ),
                                )
                            }
                        />
                    ))}
                </Accordion>
            </Config.Section>
        </Config>
    );
};
