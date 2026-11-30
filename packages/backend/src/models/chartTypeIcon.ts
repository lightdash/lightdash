import {
    ChartKind,
    isChartTypeIcon,
    type ChartTypeIcon,
} from '@lightdash/common';
import { AppsTableName } from '../database/entities/apps';
import { SavedChartVersionsTableName } from '../database/entities/savedCharts';

/**
 * SQL expression for the icon of the custom chart type a saved chart renders
 * with. Null for built-in chart kinds and for types with no icon chosen.
 */
export const chartTypeIconSql = (savedChartsTable: string): string => `(
    CASE WHEN ${savedChartsTable}.last_version_chart_kind = '${ChartKind.DATA_APP_VIZ}' THEN (
        SELECT ${AppsTableName}.icon
        FROM ${SavedChartVersionsTableName}
        INNER JOIN ${AppsTableName}
            ON ${AppsTableName}.app_id::text = ${SavedChartVersionsTableName}.chart_config->>'dataAppVizUuid'
        WHERE ${SavedChartVersionsTableName}.saved_query_id = ${savedChartsTable}.saved_query_id
        ORDER BY ${SavedChartVersionsTableName}.created_at DESC
        LIMIT 1
    ) END
)`;

/** Narrows a stored icon name to the curated set; anything else reads as no icon. */
export const toChartTypeIcon = (value: unknown): ChartTypeIcon | null =>
    isChartTypeIcon(value) ? value : null;
