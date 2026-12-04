import { expect, test, type Page } from '@playwright/test';

/**
 * A legend must never draw over the plot, the axis labels or the axis title,
 * whatever the legend setting, the chart width or the number of series.
 */
const LEGEND_CASES = 21;

const openLegends = async (page: Page, query: string) => {
    await page.goto(`/legend.html?${query}`);
    await expect(page.locator('section[data-case] svg')).toHaveCount(
        LEGEND_CASES,
    );
    return page.evaluate(() => window.legendHarness);
};

for (const type of ['bar', 'line']) {
    for (const series of [5, 8, 24]) {
        for (const zoom of [0, 1]) {
            test(`${type}, ${series} series, zoom ${zoom}: no legend covers the chart`, async ({
                page,
            }) => {
                const { covering } = await openLegends(
                    page,
                    `type=${type}&series=${series}&zoom=${zoom}`,
                );
                expect(Object.keys(covering)).toHaveLength(LEGEND_CASES);
                expect(
                    Object.entries(covering).filter(([, count]) => count > 0),
                ).toEqual([]);
            });
        }
    }
}

test('a wrapped legend only scrolls once it outgrows its share of the chart', async ({
    page,
}) => {
    const few = (await openLegends(page, 'series=5')).scrolling;
    // Four rows on a 300px tall chart: a chosen Wrap keeps them, an unset type scrolls
    expect(few['top-wrap@360']).toBe(false);
    expect(few['bottom-wrap@360']).toBe(false);
    expect(few['bottom-unset@360']).toBe(true);
    expect(few['bottom-unset@900']).toBe(false);

    const many = (await openLegends(page, 'series=24')).scrolling;
    expect(many['top-wrap@640']).toBe(true);
    expect(many['bottom-wrap@360']).toBe(true);
});
