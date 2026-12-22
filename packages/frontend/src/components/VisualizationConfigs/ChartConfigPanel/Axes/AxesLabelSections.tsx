import {
    CartesianSeriesType,
    getAxisName,
    getDateGroupLabel,
    getDateGroupLabelWithGranularity,
    getGranularityMapFromItems,
    getItemId,
    getItemLabelWithoutTableName,
    getXAxisSort,
    isDimension,
    isField,
    isMetric,
    isNumericItem,
    XAxisSort,
    type Dimension,
    type ItemsMap,
    type Metric,
} from '@lightdash/common';
import {
    Button,
    Checkbox,
    Group,
    SegmentedControl,
    Select,
    Stack,
    Switch,
    Text,
} from '@mantine/core';
import {
    IconMinus,
    IconSortAscending,
    IconSortDescending,
    IconSwitchHorizontal,
    type Icon,
} from '@tabler/icons-react';
import { type FC } from 'react';
import {
    explorerActions,
    useExplorerDispatch,
} from '../../../../features/explorer/store';
import {
    selectCartesianDirtyChartType,
    selectCartesianEchartsConfig,
    selectCartesianLayout,
    selectCartesianSeries,
    useVisualizationSelector,
    type VisualizationStoreState,
} from '../../../../features/visualization/store';
import { useCartesianEditorActions } from '../../../../hooks/cartesianChartConfig/useCartesianChartConfig';
import { getAxisTypeFromField } from '../../../../hooks/echarts/useEchartsCartesianConfig';
import { BarChartIcon } from '../../../common/ContentIcons';
import MantineIcon from '../../../common/MantineIcon';
import { NumberInput } from '../../../common/NumberInput';
import { useVisualizationInputs } from '../../../LightdashVisualization/useVisualizationContext';
import { Config } from '../../common/Config';
import { LabelEditor } from '../../common/LabelEditor';
import classes from './AxesLabelSections.module.css';
import { AxisMinInterval } from './AxisMinInterval';
import { AxisMinMax } from './AxisMinMax';

const XAxisSortSelectItem: FC<{
    icon: Icon;
    label: string;
    mirrorIcon?: boolean;
}> = ({ icon, label, mirrorIcon = false }) => (
    <Group gap="xs" wrap="nowrap">
        <MantineIcon
            className={mirrorIcon ? classes.mirroredIcon : undefined}
            icon={icon}
        />
        <Text fz="xs">{label}</Text>
    </Group>
);

type FormattableField = Metric | Dimension;

/** Opens the field's own format settings, where its axis numbers come from. */
const AxisNumberFormat: FC<{
    fields: FormattableField[];
    onEdit: (field: FormattableField) => void;
}> = ({ fields, onEdit }) =>
    fields.length > 0 ? (
        <Group gap="xs">
            <Config.Label>Number format</Config.Label>
            {fields.map((field) => (
                <Button
                    key={getItemId(field)}
                    size="compact-xs"
                    variant="default"
                    onClick={() => onEdit(field)}
                >
                    {fields.length > 1
                        ? `Edit ${getItemLabelWithoutTableName(field)}`
                        : 'Edit format'}
                </Button>
            ))}
        </Group>
    ) : null;

const DEFAULT_OFFSET_VALUE_FOR_MANUAL_RANGE_PERCENTAGE = '5';

type Props = {
    itemsMap: ItemsMap | undefined;
};

const selectXAxes = (state: VisualizationStoreState) =>
    selectCartesianEchartsConfig(state)?.xAxis;
const selectYAxes = (state: VisualizationStoreState) =>
    selectCartesianEchartsConfig(state)?.yAxis;

export const AxesLabelSections: FC<Props> = ({ itemsMap }) => {
    const dirtyLayout = useVisualizationSelector(selectCartesianLayout);
    const series = useVisualizationSelector(selectCartesianSeries);
    const xAxes = useVisualizationSelector(selectXAxes);
    const yAxes = useVisualizationSelector(selectYAxes);
    const dirtyChartType = useVisualizationSelector(
        selectCartesianDirtyChartType,
    );

    const { parameters } = useVisualizationInputs();
    const granularityFields = Object.keys(getGranularityMapFromItems(itemsMap));

    const {
        setXAxisName,
        setYAxisName,
        setYMinValue,
        setYMaxValue,
        setYMinInterval,
        setYAxisInverse,
        setXMinValue,
        setXMinInterval,
        setXMinOffsetValue,
        setXMaxValue,
        setXMaxOffsetValue,
        setXAxisSort,
        setXAxisLabelRotation,
        setScrollableChart,
        setXAxisTreatAsCategory,
        setDataZoomAnchor,
        setDataZoomItemCount,
    } = useCartesianEditorActions();

    const xAxisField =
        itemsMap && dirtyLayout?.xField
            ? itemsMap[dirtyLayout?.xField]
            : undefined;

    const selectedAxisInSeries = Array.from(
        new Set(series?.map(({ yAxisIndex }) => yAxisIndex)),
    );
    const isAxisTheSameForAllSeries: boolean =
        selectedAxisInSeries.length === 1;
    const selectedAxisIndex = selectedAxisInSeries[0] || 0;

    const [showFirstAxisRange, showSecondAxisRange] = (series || []).reduce<
        [boolean, boolean]
    >(
        (acc, serie) => {
            if (!itemsMap) return acc;
            const seriesField = itemsMap[serie.encode.yRef.field];
            if (isNumericItem(seriesField)) {
                acc[serie.yAxisIndex || 0] = true;
            }
            return acc;
        },
        [false, false],
    );

    // Numeric fields on each value axis, whose format drives that axis's numbers
    const formatFieldsByAxis = (series || []).reduce<
        [FormattableField[], FormattableField[]]
    >(
        (acc, serie) => {
            const field = itemsMap?.[serie.encode.yRef.field];
            const axis = acc[serie.yAxisIndex === 1 ? 1 : 0];
            if (
                field &&
                isField(field) &&
                (isMetric(field) || isDimension(field)) &&
                isNumericItem(field) &&
                !axis.includes(field)
            ) {
                axis.push(field);
            }
            return acc;
        },
        [[], []],
    );
    const explorerDispatch = useExplorerDispatch();
    const openFormatModal = (item: FormattableField) =>
        explorerDispatch(explorerActions.toggleFormatModal({ item }));

    // A numeric x-axis can be rendered as discrete categories, so bars get band
    // spacing instead of overlapping the y-axis at the ends of the range.
    const canTreatXAxisAsCategory =
        isNumericItem(xAxisField) && !dirtyLayout?.flipAxes;
    const treatXAxisAsCategory =
        canTreatXAxisAsCategory && !!xAxes?.[0]?.treatAsCategory;
    const isXAxisCategory =
        getAxisTypeFromField(xAxisField) === 'category' || treatXAxisAsCategory;

    const canSortByBarTotals =
        dirtyChartType === CartesianSeriesType.BAR && isXAxisCategory;

    const xAxisSortOptions = [
        { value: XAxisSort.DEFAULT, label: 'Default', icon: IconMinus },
        {
            value: XAxisSort.DEFAULT_REVERSED,
            label: 'Default (reversed)',
            icon: IconSwitchHorizontal,
        },
        {
            value: XAxisSort.ASCENDING,
            label: 'Ascending',
            icon: IconSortAscending,
        },
        {
            value: XAxisSort.DESCENDING,
            label: 'Descending',
            icon: IconSortDescending,
        },
        {
            value: XAxisSort.BAR_TOTALS_ASCENDING,
            label: 'Bars ascending',
            icon: BarChartIcon,
            disabled: !canSortByBarTotals,
        },
        {
            value: XAxisSort.BAR_TOTALS_DESCENDING,
            label: 'Bars descending',
            icon: BarChartIcon,
            mirrorIcon: true,
            disabled: !canSortByBarTotals,
        },
    ];

    return (
        <>
            <Config>
                <Config.Section>
                    <LabelEditor
                        heading={
                            <Config.Heading>{`${
                                dirtyLayout?.flipAxes ? 'Y' : 'X'
                            }-axis label`}</Config.Heading>
                        }
                        value={xAxes?.[0]?.name ?? ''}
                        placeholder={
                            (xAxisField &&
                                (getDateGroupLabelWithGranularity(xAxisField) ||
                                    getDateGroupLabel(xAxisField) ||
                                    getItemLabelWithoutTableName(
                                        xAxisField,
                                    ))) ||
                            'Enter axis label'
                        }
                        fields={granularityFields}
                        parameters={parameters ?? {}}
                        onChange={(value) => setXAxisName(value)}
                    />

                    {canTreatXAxisAsCategory && (
                        <Switch
                            size="xs"
                            label="Treat as category"
                            description="Space values evenly instead of on a continuous scale"
                            checked={treatXAxisAsCategory}
                            onChange={(e) =>
                                setXAxisTreatAsCategory(e.currentTarget.checked)
                            }
                        />
                    )}

                    {isNumericItem(xAxisField) && !treatXAxisAsCategory && (
                        <AxisMinMax
                            label={`Auto ${dirtyLayout?.flipAxes ? 'y' : 'x'}-axis range`}
                            min={xAxes?.[0]?.min}
                            max={xAxes?.[0]?.max}
                            setMin={(newValue) => setXMinValue(0, newValue)}
                            setMax={(newValue) => setXMaxValue(0, newValue)}
                        />
                    )}

                    {isNumericItem(xAxisField) && !treatXAxisAsCategory && (
                        <AxisMinInterval
                            label="Min tick interval"
                            value={xAxes?.[0]?.minInterval}
                            onChange={(newValue) =>
                                setXMinInterval(0, newValue)
                            }
                        />
                    )}

                    {canTreatXAxisAsCategory && !treatXAxisAsCategory && (
                        <>
                            <Switch
                                size="xs"
                                label="Truncate x-axis"
                                checked={
                                    xAxes?.[0]?.minOffset !== undefined ||
                                    xAxes?.[0]?.maxOffset !== undefined
                                }
                                onChange={(e) => {
                                    if (e.target.checked) {
                                        setXMaxOffsetValue(
                                            0,
                                            DEFAULT_OFFSET_VALUE_FOR_MANUAL_RANGE_PERCENTAGE,
                                        );
                                        setXMinOffsetValue(
                                            0,
                                            DEFAULT_OFFSET_VALUE_FOR_MANUAL_RANGE_PERCENTAGE,
                                        );
                                    } else {
                                        setXMaxOffsetValue(0, undefined);
                                        setXMinOffsetValue(0, undefined);
                                    }
                                }}
                            />
                        </>
                    )}
                    <Group gap="xs">
                        <Group gap="xs">
                            <Config.Label>Sort</Config.Label>
                            <Select
                                size="xs"
                                allowDeselect={false}
                                value={getXAxisSort(xAxes?.[0])}
                                onChange={(value) =>
                                    value && setXAxisSort(value as XAxisSort)
                                }
                                renderOption={({ option }) => {
                                    const sortOption = xAxisSortOptions.find(
                                        ({ value }) => value === option.value,
                                    );
                                    return sortOption ? (
                                        <XAxisSortSelectItem {...sortOption} />
                                    ) : (
                                        option.label
                                    );
                                }}
                                data={xAxisSortOptions}
                            />
                        </Group>
                        {!dirtyLayout?.flipAxes && (
                            <Group wrap="nowrap" gap="xs" align="baseline">
                                <Config.Label>Label rotation</Config.Label>
                                <NumberInput
                                    size="xs"
                                    defaultValue={xAxes?.[0].rotate || 0}
                                    min={0}
                                    max={90}
                                    step={15}
                                    maw={54}
                                    rightSection="°"
                                    onNumberChange={(value) =>
                                        setXAxisLabelRotation(value ?? 0)
                                    }
                                />
                            </Group>
                        )}
                    </Group>

                    {isXAxisCategory && (
                        <Stack gap="xs">
                            <Checkbox
                                size="xs"
                                label="Enable scrollable chart"
                                checked={xAxes?.[0]?.enableDataZoom || false}
                                onChange={(e) =>
                                    setScrollableChart(e.currentTarget.checked)
                                }
                            />
                            {xAxes?.[0]?.enableDataZoom && (
                                <>
                                    <Group gap="xs">
                                        <Config.Label>
                                            Initial scroll position
                                        </Config.Label>
                                        <SegmentedControl
                                            size="xs"
                                            data={[
                                                {
                                                    label: 'Start',
                                                    value: 'start',
                                                },
                                                { label: 'End', value: 'end' },
                                            ]}
                                            value={
                                                xAxes?.[0]?.dataZoomAnchor ??
                                                'start'
                                            }
                                            onChange={(value) =>
                                                setDataZoomAnchor(
                                                    value === 'end'
                                                        ? 'end'
                                                        : 'start',
                                                )
                                            }
                                        />
                                    </Group>
                                    <Group gap="xs">
                                        <Config.Label>
                                            Visible items
                                        </Config.Label>
                                        <NumberInput
                                            size="xs"
                                            maw={80}
                                            min={2}
                                            max={100}
                                            value={
                                                xAxes?.[0]?.dataZoomItemCount ??
                                                10
                                            }
                                            onNumberChange={(value) => {
                                                if (value !== undefined)
                                                    setDataZoomItemCount(value);
                                            }}
                                        />
                                    </Group>
                                </>
                            )}
                        </Stack>
                    )}
                </Config.Section>
            </Config>

            <Config>
                <Config.Section>
                    <LabelEditor
                        heading={
                            <Config.Heading>{`${dirtyLayout?.flipAxes ? 'X' : 'Y'}-axis label (${
                                dirtyLayout?.flipAxes ? 'bottom' : 'left'
                            })`}</Config.Heading>
                        }
                        value={yAxes?.[0]?.name ?? ''}
                        placeholder={
                            getAxisName({
                                isAxisTheSameForAllSeries,
                                selectedAxisIndex,
                                axisReference: 'yRef',
                                axisIndex: 0,
                                series,
                                itemsMap,
                            }) || 'Enter axis label'
                        }
                        fields={granularityFields}
                        parameters={parameters ?? {}}
                        onChange={(value) => setYAxisName(0, value)}
                    />
                    <AxisNumberFormat
                        fields={formatFieldsByAxis[0]}
                        onEdit={openFormatModal}
                    />
                    {showFirstAxisRange && (
                        <AxisMinMax
                            label={`Auto ${dirtyLayout?.flipAxes ? 'x' : 'y'}-axis range`}
                            min={yAxes?.[0]?.min}
                            max={yAxes?.[0]?.max}
                            setMin={(newValue) => setYMinValue(0, newValue)}
                            setMax={(newValue) => setYMaxValue(0, newValue)}
                        />
                    )}
                    {showFirstAxisRange && (
                        <Switch
                            size="xs"
                            label={`Invert ${dirtyLayout?.flipAxes ? 'x' : 'y'}-axis`}
                            checked={!!yAxes?.[0]?.inverse}
                            onChange={(e) =>
                                setYAxisInverse(0, e.currentTarget.checked)
                            }
                        />
                    )}
                    {showFirstAxisRange && (
                        <AxisMinInterval
                            label="Min tick interval"
                            value={yAxes?.[0]?.minInterval}
                            onChange={(newValue) =>
                                setYMinInterval(0, newValue)
                            }
                        />
                    )}
                </Config.Section>
            </Config>

            <Config>
                <Config.Section>
                    <LabelEditor
                        heading={
                            <Config.Heading>{`${dirtyLayout?.flipAxes ? 'X' : 'Y'}-axis label (${
                                dirtyLayout?.flipAxes ? 'top' : 'right'
                            })`}</Config.Heading>
                        }
                        value={yAxes?.[1]?.name ?? ''}
                        placeholder={
                            getAxisName({
                                isAxisTheSameForAllSeries,
                                selectedAxisIndex,
                                axisReference: 'yRef',
                                axisIndex: 1,
                                series,
                                itemsMap,
                            }) || 'Enter axis label'
                        }
                        fields={granularityFields}
                        parameters={parameters ?? {}}
                        onChange={(value) => setYAxisName(1, value)}
                    />

                    <AxisNumberFormat
                        fields={formatFieldsByAxis[1]}
                        onEdit={openFormatModal}
                    />

                    {showSecondAxisRange && (
                        <AxisMinMax
                            label={`Auto ${dirtyLayout?.flipAxes ? 'x' : 'y'}-axis range`}
                            min={yAxes?.[1]?.min}
                            max={yAxes?.[1]?.max}
                            setMin={(newValue) => setYMinValue(1, newValue)}
                            setMax={(newValue) => setYMaxValue(1, newValue)}
                        />
                    )}
                    {showSecondAxisRange && (
                        <Switch
                            size="xs"
                            label={`Invert ${dirtyLayout?.flipAxes ? 'x' : 'y'}-axis`}
                            checked={!!yAxes?.[1]?.inverse}
                            onChange={(e) =>
                                setYAxisInverse(1, e.currentTarget.checked)
                            }
                        />
                    )}
                    {showSecondAxisRange && (
                        <AxisMinInterval
                            label="Min tick interval"
                            value={yAxes?.[1]?.minInterval}
                            onChange={(newValue) =>
                                setYMinInterval(1, newValue)
                            }
                        />
                    )}
                </Config.Section>
            </Config>
        </>
    );
};
