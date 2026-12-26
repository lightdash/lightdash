import { Stack, Text } from '@mantine/core';
import { type FC } from 'react';
import useEchartsCartesianConfig from '../../../../hooks/echarts/useEchartsCartesianConfig';
import { useVisualizationInputs } from '../../../LightdashVisualization/useVisualizationContext';
import { getTrendLineSummary } from './trendLineSummary';

type Props = { uuid: string; xField: string | undefined };

/** The drawn line as numbers, one row per series it follows */
export const TrendLineReadout: FC<Props> = ({ uuid, xField }) => {
    const { itemsMap = {}, parameters } = useVisualizationInputs();
    const option = useEchartsCartesianConfig();
    const lines = (option?.series ?? []).flatMap((serie) =>
        serie.trendLineFit?.uuid === uuid
            ? [{ id: serie.id, name: serie.name, fit: serie.trendLineFit }]
            : [],
    );
    if (lines.length === 0) return null;

    return (
        <Stack gap="two">
            {lines.map(({ id, name, fit }) => (
                <Text key={id} size="xs" c="dimmed">
                    {lines.length > 1 && name ? `${name}: ` : ''}
                    {getTrendLineSummary(
                        fit,
                        xField ? itemsMap[xField] : undefined,
                        itemsMap,
                        parameters,
                    )}
                </Text>
            ))}
        </Stack>
    );
};
