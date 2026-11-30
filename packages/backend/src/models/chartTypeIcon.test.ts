import { ChartKind } from '@lightdash/common';
import { chartTypeIconSql, toChartTypeIcon } from './chartTypeIcon';

describe('toChartTypeIcon', () => {
    it('keeps an icon from the curated set', () => {
        expect(toChartTypeIcon('chart-donut')).toBe('chart-donut');
    });

    it('reads a missing or unknown icon as none', () => {
        expect(toChartTypeIcon(null)).toBeNull();
        expect(toChartTypeIcon(undefined)).toBeNull();
        expect(toChartTypeIcon('not-an-icon')).toBeNull();
    });
});

describe('chartTypeIconSql', () => {
    it('only looks the icon up for charts built on a custom chart type', () => {
        const sql = chartTypeIconSql('saved_queries');
        expect(sql).toContain(
            `saved_queries.last_version_chart_kind = '${ChartKind.DATA_APP_VIZ}'`,
        );
        expect(sql).toContain("chart_config->>'dataAppVizUuid'");
    });
});
