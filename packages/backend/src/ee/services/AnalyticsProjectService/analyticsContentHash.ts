import {
    type ChartAsCode,
    type DashboardAsCode,
    type Explore,
} from '@lightdash/common';
import { createHash } from 'crypto';
import { z } from 'zod';
import { analyticsColorPalette } from '../../../analytics/systemExplores/analyticsColorPalette';
import type { LibraryChartBinding } from '../../../analytics/systemExplores/libraryCharts';
import {
    retiredAnalyticsCharts,
    retiredAnalyticsDashboards,
} from '../../../analytics/systemExplores/retiredContent';
import { analyticsDefaultSpace } from '../../../analytics/systemExplores/sampleContent';
import { buildContentAsCodeSnapshot } from '../../../services/CoderService/contentAsCodeSnapshot';
import { analyticsHomepage } from './analyticsHomepage';

export const getAnalyticsContentHash = (
    explores: Explore[],
    bundles: { dashboard: DashboardAsCode; charts: ChartAsCode[] }[],
    bindings: ReadonlyMap<string, LibraryChartBinding>,
): string =>
    createHash('sha256')
        .update(
            JSON.stringify({
                explores,
                space: analyticsDefaultSpace,
                homepage: analyticsHomepage,
                palette: analyticsColorPalette,
                // A release that only retires content still has something to sync
                retired: {
                    dashboards: retiredAnalyticsDashboards,
                    charts: retiredAnalyticsCharts,
                },
                bindings: [...bindings.entries()].sort(([a], [b]) =>
                    a.localeCompare(b),
                ),
                bundles: bundles.map(({ dashboard, charts }) => ({
                    dashboard:
                        buildContentAsCodeSnapshot(dashboard).snapshotHash,
                    charts: charts.map(
                        (chart) =>
                            buildContentAsCodeSnapshot(chart).snapshotHash,
                    ),
                })),
            }),
        )
        .digest('hex');

// Hashes of each chart and dashboard as last uploaded, keyed by slug.
const installedAnalyticsContentSchema = z.object({
    charts: z.record(z.string(), z.string()),
    dashboards: z.record(z.string(), z.string()),
});

export type InstalledAnalyticsContent = z.infer<
    typeof installedAnalyticsContentSchema
>;

export const parseInstalledAnalyticsContent = (
    snapshot: object | undefined,
): InstalledAnalyticsContent => {
    const parsed = installedAnalyticsContentSchema.safeParse(snapshot);
    return parsed.success ? parsed.data : { charts: {}, dashboards: {} };
};

export const getAnalyticsItemHash = (
    content: ChartAsCode | DashboardAsCode,
): string => buildContentAsCodeSnapshot(content).snapshotHash;
