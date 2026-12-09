import type { Filters } from '../types/filter';
import type { ParametersValuesMap } from '../types/parameters';
import {
    ChartType,
    type ChartConfig,
    type SavedChartDAO,
} from '../types/savedCharts';
import { getTotalFilterRules } from './filters';

export function isNativeChartImageConfig(config: ChartConfig): boolean {
    return config.type === ChartType.CARTESIAN || config.type === ChartType.PIE;
}

export function getNativeChartImageQueryMode(
    chart: Pick<
        SavedChartDAO,
        'chartConfig' | 'merge' | 'metricQuery' | 'parameters' | 'pivotConfig'
    >,
    filters: Filters | undefined,
    parameters: ParametersValuesMap | undefined,
): 'saved' | 'explore' | null {
    if (
        chart.merge ||
        !isNativeChartImageConfig(chart.chartConfig) ||
        parameters
    )
        return null;
    if (!filters) return 'saved';

    // Opening the image form can set {} even for an unfiltered chart. The minimal view runs it as an Explore query.
    if (
        Object.keys(filters).length !== 0 ||
        getTotalFilterRules(chart.metricQuery.filters).length !== 0 ||
        Object.keys(chart.parameters ?? {}).length !== 0 ||
        chart.pivotConfig?.columns?.length
    )
        return null;
    return 'explore';
}
