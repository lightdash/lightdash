import {
    CartesianSeriesType,
    getSeriesConnectNulls,
    type ItemsMap,
} from '@lightdash/common';
import { Button, Checkbox, Group, Stack } from '@mantine/core';
import { type FC } from 'react';
import {
    selectCartesianDirtyChartType,
    selectCartesianEchartsConfig,
    selectCartesianLayout,
    selectCartesianSeries,
    useVisualizationSelector,
    type VisualizationStoreState,
} from '../../../../features/visualization/store';
import { useCartesianEditorActions } from '../../../../hooks/cartesianChartConfig/useCartesianChartConfig';
import { NumberInput } from '../../../common/NumberInput';
import { Config } from '../../common/Config';
import { AxesLabelSections } from './AxesLabelSections';

type Props = {
    itemsMap: ItemsMap | undefined;
};

const selectShowAxisTicks = (state: VisualizationStoreState) =>
    selectCartesianEchartsConfig(state)?.showAxisTicks;
const selectAxisLabelFontSize = (state: VisualizationStoreState) =>
    selectCartesianEchartsConfig(state)?.axisLabelFontSize;
const selectAxisTitleFontSize = (state: VisualizationStoreState) =>
    selectCartesianEchartsConfig(state)?.axisTitleFontSize;
const selectHasSeriesOnLeftAxis = (state: VisualizationStoreState) =>
    (selectCartesianSeries(state) || []).some(
        (series) => (series.yAxisIndex || 0) === 0,
    );
const selectHasSeriesOnRightAxis = (state: VisualizationStoreState) =>
    (selectCartesianSeries(state) || []).some(
        (series) => series.yAxisIndex === 1,
    );
// Each line can override the chart-wide value in the Series tab, so this is "mixed" when they differ
const selectLinesConnectNulls = (
    state: VisualizationStoreState,
): 'all' | 'none' | 'mixed' => {
    const layoutConnectNulls = selectCartesianLayout(state)?.connectNulls;
    const lines = (selectCartesianSeries(state) || []).filter(
        ({ type }) =>
            type === CartesianSeriesType.LINE ||
            type === CartesianSeriesType.AREA,
    );
    const connected = lines.filter((series) =>
        getSeriesConnectNulls(series, layoutConnectNulls),
    ).length;
    if (lines.length === 0)
        return layoutConnectNulls === false ? 'none' : 'all';
    if (connected === lines.length) return 'all';
    return connected === 0 ? 'none' : 'mixed';
};

export const Axes: FC<Props> = ({ itemsMap }) => {
    const dirtyLayout = useVisualizationSelector(selectCartesianLayout);
    const dirtyChartType = useVisualizationSelector(
        selectCartesianDirtyChartType,
    );
    const linesConnectNulls = useVisualizationSelector(selectLinesConnectNulls);
    const showAxisTicks = useVisualizationSelector(selectShowAxisTicks);
    const axisLabelFontSize = useVisualizationSelector(selectAxisLabelFontSize);
    const axisTitleFontSize = useVisualizationSelector(selectAxisTitleFontSize);
    const hasSeriesOnLeftAxis = useVisualizationSelector(
        selectHasSeriesOnLeftAxis,
    );
    const hasSeriesOnRightAxis = useVisualizationSelector(
        selectHasSeriesOnRightAxis,
    );
    const {
        setShowGridX,
        setShowGridY,
        setShowXAxis,
        setShowLeftYAxis,
        setShowRightYAxis,
        setShowAxisTicks,
        setConnectNulls,
        setAxisLabelFontSize,
        setAxisTitleFontSize,
    } = useCartesianEditorActions();

    const showXAxis =
        dirtyLayout?.showXAxis !== undefined ? dirtyLayout?.showXAxis : true;
    // Legacy showYAxis is used as fallback for independent axis controls
    const legacyShowYAxis =
        dirtyLayout?.showYAxis !== undefined ? dirtyLayout?.showYAxis : true;
    const showLeftYAxis =
        dirtyLayout?.showLeftYAxis !== undefined
            ? dirtyLayout?.showLeftYAxis
            : legacyShowYAxis;
    const showRightYAxis =
        dirtyLayout?.showRightYAxis !== undefined
            ? dirtyLayout?.showRightYAxis
            : legacyShowYAxis;
    // Only show axis controls when not flipped and there are series on that axis
    const hasPrimaryYAxis = !dirtyLayout?.flipAxes && hasSeriesOnLeftAxis;
    const hasSecondaryYAxis = !dirtyLayout?.flipAxes && hasSeriesOnRightAxis;

    return (
        <Stack>
            <AxesLabelSections itemsMap={itemsMap} />

            <Config>
                <Config.Section>
                    <Config.Heading>Show grid</Config.Heading>

                    <Stack gap="xs">
                        <Checkbox
                            size="xs"
                            label={`${dirtyLayout?.flipAxes ? 'Y' : 'X'}-axis`}
                            checked={!!dirtyLayout?.showGridX}
                            onChange={() => {
                                setShowGridX(!dirtyLayout?.showGridX);
                            }}
                        />

                        <Checkbox
                            size="xs"
                            label={`${dirtyLayout?.flipAxes ? 'X' : 'Y'}-axis`}
                            checked={
                                dirtyLayout?.showGridY !== undefined
                                    ? dirtyLayout?.showGridY
                                    : true
                            }
                            onChange={() => {
                                setShowGridY(
                                    dirtyLayout?.showGridY !== undefined
                                        ? !dirtyLayout?.showGridY
                                        : false,
                                );
                            }}
                        />
                    </Stack>
                </Config.Section>
            </Config>
            <Config>
                <Config.Section>
                    <Config.Heading>Show axis</Config.Heading>

                    <Stack gap="xs">
                        <Checkbox
                            size="xs"
                            label={`${dirtyLayout?.flipAxes ? 'Y' : 'X'}-axis`}
                            checked={
                                dirtyLayout?.flipAxes
                                    ? showLeftYAxis
                                    : showXAxis
                            }
                            onChange={() => {
                                if (dirtyLayout?.flipAxes) {
                                    setShowLeftYAxis(!showLeftYAxis);
                                } else {
                                    setShowXAxis(!showXAxis);
                                }
                            }}
                        />
                        {(dirtyLayout?.flipAxes || hasPrimaryYAxis) && (
                            <Checkbox
                                size="xs"
                                label={
                                    dirtyLayout?.flipAxes
                                        ? 'X-axis'
                                        : 'Left Y-axis'
                                }
                                checked={
                                    dirtyLayout?.flipAxes
                                        ? showXAxis
                                        : showLeftYAxis
                                }
                                onChange={() => {
                                    if (dirtyLayout?.flipAxes) {
                                        setShowXAxis(!showXAxis);
                                    } else {
                                        setShowLeftYAxis(!showLeftYAxis);
                                    }
                                }}
                            />
                        )}
                        {hasSecondaryYAxis && (
                            <Checkbox
                                size="xs"
                                label="Right Y-axis"
                                checked={showRightYAxis}
                                onChange={() => {
                                    setShowRightYAxis(!showRightYAxis);
                                }}
                            />
                        )}
                    </Stack>
                </Config.Section>
            </Config>
            <Config>
                <Config.Section>
                    <Config.Heading>Show tick lines</Config.Heading>
                    <Checkbox
                        size="xs"
                        label="Show tick lines on axes"
                        checked={!!showAxisTicks}
                        onChange={(e) => {
                            setShowAxisTicks(e.currentTarget.checked);
                        }}
                    />
                </Config.Section>
            </Config>
            {(dirtyChartType === CartesianSeriesType.LINE ||
                dirtyChartType === CartesianSeriesType.AREA) && (
                <Config>
                    <Config.Section>
                        <Config.Heading>Connect nulls</Config.Heading>
                        <Checkbox
                            size="xs"
                            label="Connect null values in line series"
                            checked={linesConnectNulls === 'all'}
                            indeterminate={linesConnectNulls === 'mixed'}
                            onChange={(e) => {
                                setConnectNulls(e.currentTarget.checked);
                            }}
                        />
                    </Config.Section>
                </Config>
            )}
            <Config>
                <Config.Section>
                    <Config.Heading>Tick label size (px)</Config.Heading>
                    <Group gap="xs">
                        <NumberInput
                            size="xs"
                            value={axisLabelFontSize ?? 11.5}
                            min={8}
                            max={24}
                            step={0.5}
                            decimalScale={1}
                            fixedDecimalScale
                            maw={60}
                            onNumberChange={setAxisLabelFontSize}
                        />
                        {axisLabelFontSize !== undefined && (
                            <Button
                                variant="subtle"
                                size="xs"
                                onClick={() => setAxisLabelFontSize(undefined)}
                            >
                                Reset
                            </Button>
                        )}
                    </Group>
                </Config.Section>
            </Config>
            <Config>
                <Config.Section>
                    <Config.Heading>Axis title size (px)</Config.Heading>
                    <Group gap="xs">
                        <NumberInput
                            size="xs"
                            value={axisTitleFontSize ?? 12}
                            min={8}
                            max={24}
                            step={0.5}
                            decimalScale={1}
                            fixedDecimalScale
                            maw={60}
                            onNumberChange={setAxisTitleFontSize}
                        />
                        {axisTitleFontSize !== undefined && (
                            <Button
                                variant="subtle"
                                size="xs"
                                onClick={() => setAxisTitleFontSize(undefined)}
                            >
                                Reset
                            </Button>
                        )}
                    </Group>
                </Config.Section>
            </Config>
        </Stack>
    );
};
