/**
 * Derives pivot configuration from a saved chart's configuration and metric query
 * This enables consistent pivoting across all chart types
 */
import { getDataAppVizFieldIds } from '../ee/apps/dataAppVizFieldMapping';
import {
    CustomDimensionType,
    DimensionType,
    isCustomDimension,
    isDimension,
    isField,
    isGrainMetric,
    isMetric,
    isTableCalculation,
    TableCalculationType,
    type ItemsMap,
} from '../types/field';
import type { MetricQuery } from '../types/metricQuery';
import type { PivotConfig, PivotConfiguration } from '../types/pivot';
import {
    ChartType,
    getHiddenTableFields,
    isCartesianChartConfig,
    type DataAppVizFieldMapping,
    type SavedChart,
    type SavedChartDAO,
} from '../types/savedCharts';
import assertUnreachable from '../utils/assertUnreachable';
import { isNumericItem } from '../utils/item';
import {
    getColumnAxisType,
    getTableCalculationAxisType,
    SortByDirection,
    StackType,
    VizAggregationOptions,
    VizIndexType,
} from '../visualizations/types';
import { normalizeIndexColumns } from './utils';

function getSortByForPivotConfiguration(
    partialPivot: Omit<PivotConfiguration, 'sortBy'>,
    metricQuery: MetricQuery,
): NonNullable<PivotConfiguration['sortBy']> | undefined {
    const {
        groupByColumns,
        indexColumn,
        valuesColumns,
        sortOnlyColumns,
        sortOnlyDimensions,
    } = partialPivot;

    const sortBy = metricQuery.sorts
        .map<NonNullable<PivotConfiguration['sortBy']>[number] | undefined>(
            (sort) => {
                const isGroupByColumn = groupByColumns?.some(
                    (col) => col.reference === sort.fieldId,
                );

                const isIndexColumn = normalizeIndexColumns(indexColumn).some(
                    (col) => col.reference === sort.fieldId,
                );

                const isValueColumn = valuesColumns?.some(
                    (col) => col.reference === sort.fieldId,
                );

                const isSortOnlyColumn = sortOnlyColumns?.some(
                    (col) => col.reference === sort.fieldId,
                );

                const isSortOnlyDimension = sortOnlyDimensions?.some(
                    (col) => col.reference === sort.fieldId,
                );

                // Include sort if the field is present in any part of the pivot configuration
                if (
                    isGroupByColumn ||
                    isIndexColumn ||
                    isValueColumn ||
                    isSortOnlyColumn ||
                    isSortOnlyDimension
                ) {
                    return {
                        reference: sort.fieldId,
                        direction: sort.descending
                            ? SortByDirection.DESC
                            : SortByDirection.ASC,
                        nullsFirst: sort.nullsFirst,
                        pivotValues: sort.pivotValues,
                    };
                }

                return undefined;
            },
        )
        .filter((sort): sort is NonNullable<typeof sort> => sort !== undefined);

    if (sortBy.length === 0) {
        return undefined;
    }

    return sortBy;
}

const getIndexColumn = (
    groupByColumns: PivotConfiguration['groupByColumns'],
    valuesColumns: PivotConfiguration['valuesColumns'],
    fields: ItemsMap,
    metricQuery: MetricQuery,
    xField?: string,
) => {
    const groupByColumnsReferences =
        groupByColumns?.map((c) => c.reference) ?? [];
    const valuesColumnsReferences =
        valuesColumns?.map((c) => c.reference) ?? [];
    const sortFieldIds = new Set(metricQuery.sorts.map((s) => s.fieldId));

    // Find any columns that are not groupBy or value columns (these become index columns)
    // Table calculations are only included if they are the xField (used as the x-axis dimension)
    // or if they are used in sorting. Otherwise we don't want to include them as multiple
    // index columns cause multiple series.
    const tableCalcNames = (metricQuery.tableCalculations || [])
        .filter((tc) => tc.name === xField || sortFieldIds.has(tc.name))
        .map((tc) => tc.name);

    const indexColumnNames = [
        ...metricQuery.dimensions,
        ...metricQuery.metrics,
        ...tableCalcNames,
    ].filter(
        (dim) =>
            !groupByColumnsReferences.includes(dim) &&
            !valuesColumnsReferences.includes(dim),
    );

    return indexColumnNames
        .map((dim) => {
            const field = fields[dim];

            if (!field) return undefined;

            if (isDimension(field)) {
                return {
                    reference: dim,
                    type: getColumnAxisType(field.type),
                };
            }

            if (isCustomDimension(field)) {
                // For SQL custom dimensions, use provided dimensionType; otherwise default to CATEGORY
                const axisType =
                    field.type === CustomDimensionType.SQL
                        ? getColumnAxisType(field.dimensionType)
                        : getColumnAxisType(DimensionType.STRING);

                return {
                    reference: dim,
                    type: axisType,
                };
            }

            // Table calculations can be used in x axis, therefore we need to handle them here as well when they're not a value column
            if (isTableCalculation(field)) {
                return {
                    reference: dim,
                    type: getTableCalculationAxisType(
                        field.type ?? TableCalculationType.NUMBER,
                    ),
                };
            }

            // Metrics can be used as x-axis in scatter charts, so we need to handle them as index columns
            // Only include metrics if they are explicitly the x-axis field, otherwise they would
            // incorrectly become index columns and break pivoted charts (e.g., stacked bar charts)
            if (isMetric(field) && dim === xField) {
                return {
                    reference: dim,
                    type: VizIndexType.CATEGORY,
                };
            }

            return undefined;
        })
        .filter((col): col is NonNullable<typeof col> => col !== undefined);
};

function getTablePivotConfiguration(
    savedChart: Pick<SavedChartDAO, 'chartConfig' | 'pivotConfig'>,
    metricQuery: MetricQuery,
    fields: ItemsMap,
): PivotConfiguration | undefined {
    const { chartConfig, pivotConfig } = savedChart;

    if (chartConfig.type !== ChartType.TABLE) {
        throw new Error('Chart is not a table');
    }

    if (!pivotConfig) {
        return undefined;
    }

    // Create value columns for each metric and table calculation
    const valuesColumns = [
        ...metricQuery.metrics.map((metric) => ({
            reference: metric,
            aggregation: VizAggregationOptions.ANY,
        })),
        ...(metricQuery.tableCalculations || []).map((tc) => ({
            reference: tc.name,
            aggregation: VizAggregationOptions.ANY,
        })),
    ].filter(
        (col) =>
            metricQuery.dimensions.includes(col.reference) ||
            metricQuery.metrics.includes(col.reference) ||
            (metricQuery.tableCalculations || []).some(
                (tc) => tc.name === col.reference,
            ),
    );

    const pivotColumns = pivotConfig.columns || [];

    // Identify hidden dimensions (visible: false in columnProperties).
    // Hidden pivot-column dims are omitted from headers and carried separately.
    // Hidden row-index dims stay in indexColumn so they continue to distinguish
    // rows in the SQL pivot; rendering filters them via hiddenDimensionFieldIds.
    const hiddenFieldIds = getHiddenTableFields(chartConfig);
    const sortFieldIds = new Set(metricQuery.sorts.map((s) => s.fieldId));

    // Group by columns are the pivot dimensions — exclude hidden ones.
    // Hidden pivot-column dims are routed to either sortOnlyDimensions (if
    // sorted) or passthroughDimensions (if not sorted) — never dropped, so
    // cross-field templates that reference them keep working.
    const allPivotGroupByColumns = pivotColumns
        .map((col: string) => ({
            reference: col,
        }))
        .filter((col) => metricQuery.dimensions.includes(col.reference));

    const groupByColumns = allPivotGroupByColumns.filter(
        (col) => !hiddenFieldIds.includes(col.reference),
    );

    // Hidden pivot-column dims that are also sorted → kept for column ORDER BY
    // via sortOnlyDimensions. They drive column sort order but are not spread
    // as pivot column headers.
    const sortOnlyPivotDimensions = allPivotGroupByColumns
        .filter(
            (col) =>
                hiddenFieldIds.includes(col.reference) &&
                sortFieldIds.has(col.reference),
        )
        .map((col) => ({ reference: col.reference }));

    // Hidden pivot-column dims that are NOT sorted → carried through SQL as
    // passthrough data so other visible fields' richText / image templates
    // can reference them via `row.<table>.<field>.raw`. Without this routing
    // these dims would be dropped entirely and the template reference would
    // silently resolve to undefined.
    const passthroughPivotDimensions = allPivotGroupByColumns
        .filter(
            (col) =>
                hiddenFieldIds.includes(col.reference) &&
                !sortFieldIds.has(col.reference),
        )
        .map((col) => ({ reference: col.reference }));

    // Declared order of pivot-column dims that drive column ORDER BY: visible
    // groupByColumns + hidden sortOnlyDimensions, in their declared
    // (pivotConfig.columns) order. Passthrough dims are excluded (they don't
    // sort). PivotQueryBuilder orders columns by this so a hidden sort dim sorts
    // at its declared position — hiding it preserves the visible column order.
    const passthroughPivotRefs = new Set(
        passthroughPivotDimensions.map((c) => c.reference),
    );
    const pivotColumnsOrder = allPivotGroupByColumns.filter(
        (col) => !passthroughPivotRefs.has(col.reference),
    );

    // Also exclude hidden pivot-column dims from indexColumn by treating them as
    // group-by columns from getIndexColumn's perspective.
    const allGroupByColumnsForIndex = [
        ...groupByColumns,
        ...sortOnlyPivotDimensions,
        ...passthroughPivotDimensions,
    ];

    // Find columns that are not groupBy or value columns (these become index columns)
    const indexColumn = getIndexColumn(
        allGroupByColumnsForIndex,
        valuesColumns,
        fields,
        metricQuery,
    );

    const partialPivotConfiguration: Omit<PivotConfiguration, 'sortBy'> = {
        indexColumn,
        valuesColumns,
        groupByColumns,
        ...(sortOnlyPivotDimensions.length > 0 && {
            sortOnlyDimensions: sortOnlyPivotDimensions,
            pivotColumnsOrder,
        }),
        ...(passthroughPivotDimensions.length > 0 && {
            passthroughDimensions: passthroughPivotDimensions,
        }),
    };

    const pivotConfiguration: PivotConfiguration = {
        ...partialPivotConfiguration,
        sortBy: getSortByForPivotConfiguration(
            partialPivotConfiguration,
            metricQuery,
        ),
        // Pass metricsAsRows from table chart config for accurate column limit calculation
        metricsAsRows: chartConfig.config?.metricsAsRows,
    };

    return pivotConfiguration;
}

function getCartesianPivotConfiguration(
    savedChart: Pick<SavedChartDAO, 'chartConfig' | 'pivotConfig'>,
    metricQuery: MetricQuery,
    fields: ItemsMap,
): PivotConfiguration | undefined {
    const { chartConfig, pivotConfig } = savedChart;

    if (chartConfig.type !== ChartType.CARTESIAN) {
        throw new Error('Chart is not a Cartesian chart');
    }

    if (!isCartesianChartConfig(chartConfig.config)) {
        throw new Error('Invalid cartesian chart config - no eCharts config');
    }

    const {
        layout: { xField, yField },
    } = chartConfig.config;

    if (pivotConfig?.columns && xField && yField) {
        // Extract and validate pivot columns
        const groupByColumns = pivotConfig.columns
            .map((pv) => ({
                reference: pv,
            }))
            .filter((col) => metricQuery.dimensions.includes(col.reference));

        // Extract value columns (metrics and table calculations from yField)
        const valuesColumns = yField
            .map((yf) => ({
                reference: yf,
                aggregation: VizAggregationOptions.ANY,
            }))
            .filter(
                (col) =>
                    metricQuery.dimensions.includes(col.reference) ||
                    metricQuery.metrics.includes(col.reference) ||
                    (metricQuery.tableCalculations || []).some(
                        (tc) => tc.name === col.reference,
                    ),
            );

        // Include metrics/table calculations that are used in sorts but not
        // displayed in the chart. Without these in valuesColumns, the sort
        // is silently dropped and PivotQueryBuilder can't generate anchor CTEs.
        const valuesRefs = new Set(valuesColumns.map((c) => c.reference));
        const sortOnlyMetrics = metricQuery.sorts
            .filter(
                (sort) =>
                    sort.fieldId !== xField &&
                    !valuesRefs.has(sort.fieldId) &&
                    (metricQuery.metrics.includes(sort.fieldId) ||
                        (metricQuery.tableCalculations || []).some(
                            (tc) => tc.name === sort.fieldId,
                        )),
            )
            .map((sort) => ({
                reference: sort.fieldId,
                aggregation: VizAggregationOptions.ANY,
            }));

        // Find columns that are not groupBy or value columns (these become index columns)
        // Include sortOnlyMetrics in the valuesColumns passed to getIndexColumn
        // so they aren't incorrectly classified as index columns.
        const allValuesColumns = [...valuesColumns, ...sortOnlyMetrics];
        const indexColumn = getIndexColumn(
            groupByColumns,
            allValuesColumns,
            fields,
            metricQuery,
            xField,
        );

        // A stacked chart's bar height and total are the sum of its groups, so
        // groups past the pivot column limit must still count: fold them into
        // one "Other" group instead of dropping them. Summing only makes sense
        // for numeric values.
        // Unstacking in the UI sets the layout to StackType.NONE ('none'),
        // which is truthy, so compare against the stacked values.
        const layoutStack = chartConfig.config.layout.stack;
        const isStacked =
            layoutStack === true ||
            layoutStack === StackType.NORMAL ||
            layoutStack === StackType.PERCENT ||
            (chartConfig.config.eChartsConfig.series ?? []).some(
                (series) => series.stack !== undefined || !!series.areaStyle,
            );
        // A chart with its own Column limit shows only the first N groups on
        // purpose, and "Other" would be one of the groups it hides, so there
        // is nothing to fold.
        const hasChartColumnLimit = (chartConfig.config.columnLimit ?? 0) > 0;
        const foldOverflowGroups =
            isStacked &&
            !hasChartColumnLimit &&
            groupByColumns.length > 0 &&
            valuesColumns.length > 0 &&
            valuesColumns.every((col) => {
                const item = fields[col.reference];
                // "Other" sums the folded groups, which these cannot be.
                return (
                    isNumericItem(item) &&
                    !(isField(item) && isMetric(item) && isGrainMetric(item))
                );
            });

        const partialPivotConfiguration: Omit<PivotConfiguration, 'sortBy'> = {
            indexColumn,
            valuesColumns,
            groupByColumns,
            ...(sortOnlyMetrics.length > 0 && {
                sortOnlyColumns: sortOnlyMetrics,
            }),
            ...(foldOverflowGroups && { foldOverflowGroups }),
        };

        const pivotConfiguration: PivotConfiguration = {
            ...partialPivotConfiguration,
            sortBy: getSortByForPivotConfiguration(
                partialPivotConfiguration,
                metricQuery,
            ),
        };

        return pivotConfiguration;
    }
    return undefined;
}

function isValid(pivotConfiguration: PivotConfiguration): boolean {
    const { groupByColumns, valuesColumns, indexColumn } = pivotConfiguration;

    const indexColumns = normalizeIndexColumns(indexColumn);

    if (valuesColumns.length === 0) {
        return false;
    }

    if (!groupByColumns || groupByColumns.length === 0) {
        return false;
    }

    // Validate that no groupBy column is also part of the index columns
    const indexRefs = new Set(indexColumns.map((c) => c.reference));
    const overlapping = groupByColumns
        .map((c) => c.reference)
        .filter((ref) => indexRefs.has(ref));
    if (overlapping.length > 0) {
        return false;
    }

    return true;
}

/**
 * Derives the backend pivot shape for a reusable custom chart from its
 * persisted field bindings and lightweight series columns. This function is
 * intentionally standalone so DATA_APP_VIZ support remains a removable
 * delegation from the chart-type dispatcher.
 */
export function deriveDataAppVizPivotConfiguration(
    fieldMapping: DataAppVizFieldMapping | undefined,
    pivotConfig: SavedChart['pivotConfig'],
    metricQuery: MetricQuery,
    fields: ItemsMap,
): PivotConfiguration | undefined {
    if (!fieldMapping || !pivotConfig?.columns.length) {
        return undefined;
    }

    const mappedFieldIds = new Set(
        Object.values(fieldMapping).flatMap(getDataAppVizFieldIds),
    );
    const groupByColumns = pivotConfig.columns
        .filter(
            (fieldId) =>
                mappedFieldIds.has(fieldId) &&
                metricQuery.dimensions.includes(fieldId),
        )
        .map((reference) => ({ reference }));
    const valuesColumns = [
        ...metricQuery.metrics,
        ...(metricQuery.tableCalculations ?? []).map(({ name }) => name),
    ]
        .filter((fieldId) => mappedFieldIds.has(fieldId))
        .map((reference) => ({
            reference,
            aggregation: VizAggregationOptions.ANY,
        }));
    const valuesRefs = new Set(valuesColumns.map(({ reference }) => reference));
    const measureRefs = new Set([
        ...metricQuery.metrics,
        ...(metricQuery.tableCalculations ?? []).map(({ name }) => name),
    ]);
    const sortOnlyColumns = metricQuery.sorts
        .filter(
            ({ fieldId }) =>
                !valuesRefs.has(fieldId) && measureRefs.has(fieldId),
        )
        .map(({ fieldId: reference }) => ({
            reference,
            aggregation: VizAggregationOptions.ANY,
        }));
    const indexColumn = getIndexColumn(
        groupByColumns,
        [...valuesColumns, ...sortOnlyColumns],
        fields,
        metricQuery,
    );
    const partialPivotConfiguration: Omit<PivotConfiguration, 'sortBy'> = {
        indexColumn,
        valuesColumns,
        groupByColumns,
        ...(sortOnlyColumns.length > 0 && { sortOnlyColumns }),
    };
    const pivotConfiguration: PivotConfiguration = {
        ...partialPivotConfiguration,
        sortBy: getSortByForPivotConfiguration(
            partialPivotConfiguration,
            metricQuery,
        ),
    };

    return isValid(pivotConfiguration) ? pivotConfiguration : undefined;
}
export function derivePivotConfigurationFromChart(
    savedChart: Pick<SavedChartDAO, 'chartConfig' | 'pivotConfig'>,
    metricQuery: MetricQuery,
    fields: ItemsMap,
): PivotConfiguration | undefined {
    const { chartConfig } = savedChart;
    const { type } = chartConfig;

    let newConfig: PivotConfiguration | undefined;
    switch (type) {
        case ChartType.TABLE:
            newConfig = getTablePivotConfiguration(
                savedChart,
                metricQuery,
                fields,
            );
            break;
        case ChartType.CARTESIAN:
            newConfig = getCartesianPivotConfiguration(
                savedChart,
                metricQuery,
                fields,
            );
            break;
        case ChartType.PIE:
        case ChartType.FUNNEL:
        case ChartType.TREEMAP:
        case ChartType.GAUGE:
        case ChartType.CUSTOM:
        case ChartType.BIG_NUMBER:
        case ChartType.MAP:
        case ChartType.SANKEY:
            newConfig = undefined;
            break;
        case ChartType.DATA_APP_VIZ:
            newConfig = deriveDataAppVizPivotConfiguration(
                chartConfig.config?.fieldMapping,
                savedChart.pivotConfig,
                metricQuery,
                fields,
            );
            break;
        default:
            return assertUnreachable(type, `Unknown chart type ${type}`);
    }

    // Validate pivot configuration
    if (newConfig && isValid(newConfig)) {
        return newConfig;
    }

    return undefined;
}

/**
 * Derives a PivotConfiguration from a PivotConfig (the lightweight UI config)
 * without requiring a full SavedChartDAO shape. Use this when you have a PivotConfig
 * from a non-chart context (e.g. ad-hoc exports).
 */
export function derivePivotConfigurationFromPivotConfig(
    pivotConfig: PivotConfig,
    metricQuery: MetricQuery,
    fields: ItemsMap,
): PivotConfiguration | undefined {
    return derivePivotConfigurationFromChart(
        {
            chartConfig: {
                type: ChartType.TABLE,
                config: { metricsAsRows: pivotConfig.metricsAsRows },
            },
            pivotConfig: { columns: pivotConfig.pivotDimensions },
        },
        metricQuery,
        fields,
    );
}
