import { expect, test } from '@playwright/test';

/**
 * A legend must never draw over the plot, the axis labels or the axis title,
 * whatever the legend setting, the chart width or the number of series.
 */
const LEGEND_CASES = 18;

for (const type of ['bar', 'line']) {
    for (const series of [5, 8, 24]) {
        test(`${type}, ${series} series: no legend covers the chart`, async ({
            page,
        }) => {
            await page.goto(`/legend.html?type=${type}&series=${series}`);
            await expect(page.locator('section[data-case] svg')).toHaveCount(
                LEGEND_CASES,
            );

            const covering = await page.evaluate(
                () => window.legendHarness.covering,
            );
            expect(Object.keys(covering)).toHaveLength(LEGEND_CASES);
            expect(
                Object.entries(covering).filter(([, count]) => count > 0),
            ).toEqual([]);
        });
    }
}
