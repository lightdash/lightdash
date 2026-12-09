# Browser-free chart and dashboard exports

This experiment renders a saved Cartesian or pie chart, or a desktop dashboard made of those charts, to PNG or single-page PDF. The default engine uses ECharts and node-canvas/Cairo, which the backend already ships. A second engine serializes the same drawing to SVG and invokes librsvg. The existing download, scheduled delivery and data app paths keep using Chromium.

![Chromium and native dashboard exports at overview and native size](fixtures/dashboard-comparison.png)

## Run it

Use the checkout’s pinned Node and pnpm versions to build the chart engine and run the demo.

```sh
sfw pnpm install --frozen-lockfile
pnpm exec turbo run build --filter=@lightdash/visualization --concurrency=1
pnpm -F @lightdash/export-render-poc demo /tmp/lightdash-canvas
```

The demo writes `bar`, `pie` and `dashboard` in both formats from frozen Jaffle Shop data. It runs offline after dependencies are installed. For live exports, set `LIGHTDASH_URL` and `LIGHTDASH_API_KEY` for the caller's instance. [Demo chart definitions and results](fixtures/jaffle.json)

```sh
pnpm -F @lightdash/export-render-poc export chart "$PROJECT_UUID" "$CHART_UUID" /tmp/chart.png
pnpm -F @lightdash/export-render-poc export dashboard "$PROJECT_UUID" "$DASHBOARD_UUID" /tmp/dashboard.pdf
```

Use the optional final argument `svg` with either command to try librsvg. It requires `rsvg-convert` on PATH. The default `canvas` engine needs no external renderer executable. To reproduce the visual comparison, set `LIGHTDASH_EXPORT_FONT_DIR` before running the demo. Supply the same Inter faces used by the app as `Inter-400.ttf`, `Inter-500.ttf` and `Inter-600.ttf`, plus `wqy-zenhei.ttc` from Debian's `fonts-wqy-zenhei` for the reference browser's CJK fallback. Without that directory the host's available fonts determine layout. Install the same faces for the librsvg process if testing that variant. [Inter 400](https://fonts.gstatic.com/s/inter/v21/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuLyfMZg.ttf) · [Inter 500](https://fonts.gstatic.com/s/inter/v21/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuI6fMZg.ttf) · [Inter 600](https://fonts.gstatic.com/s/inter/v21/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuGKYMZg.ttf)

Generate a standalone comparison viewer using Python, Pillow and Poppler. Open `comparison.html` in the output directory to switch between all six captures, drag the divider and zoom. Include the optional SVG folder to compare both candidates.

```sh
cd packages/export-render-poc
python3 compare.py /tmp/lightdash-canvas /tmp/lightdash-comparison
# With the optional SVG candidate
python3 compare.py /tmp/lightdash-canvas /tmp/lightdash-comparison --svg /tmp/lightdash-svg
```

## Visual evidence

[Reference files](fixtures/chromium) came from the existing Chromium export paths at commit `d1a2556d16`: saved-chart image exports, scheduled chart PDF attachments delivered to a local test inbox, and dashboard image/PDF export jobs. Each candidate used the same saved chart definitions, rows, palettes and desktop geometry. The standalone images are 1400 × 600 and the dashboard is 1400 × 400. Each PDF is one page at 1050 × 450 or 1050 × 300 points. The payment values, series colours, donut percentages and tile titles matched. The full images differ.

Each cell below gives the percentage of differing pixels across the whole page and across foreground ink, respectively. A pixel differs when any RGB channel changes by more than 16 levels. Ink includes a pixel if any channel in either image is below 215. PDFs are rasterized on both sides by the same Poppler build at 96 dpi, without alignment or rescaling.

| Fixture | Canvas PNG, whole / ink | Canvas PDF, whole / ink | SVG PNG, whole / ink | SVG PDF, whole / ink |
| --- | ---: | ---: | ---: | ---: |
| Payment-method bar | 0.83% / 5.21% | 0.51% / 3.18% | 0.92% / 5.95% | 0.68% / 4.39% |
| Monthly signups donut | 1.17% / 8.92% | 0.89% / 6.74% | 1.51% / 11.75% | 1.37% / 10.42% |
| Two-tile dashboard | 2.59% / 22.71% | 1.78% / 15.50% | 3.41% / 28.65% | 3.50% / 26.81% |

These measurements compare the Linux Chromium reference with candidates on macOS. Text regions account for 92% of the dashboard PNG differences above threshold. Pie radius and visible label positions match. The axis title uses a different grey and the font rasterizers produce different glyph outlines. The SVG converter used a system font fallback on this Mac. On Debian arm64, Chromium uses Liberation Sans to measure generic sans-serif labels before painting in Inter. With `fonts-liberation` installed and `FONTCONFIG_FILE` pointing at this package’s [fonts.linux.conf](fonts.linux.conf), the two bar origins matched Chromium exactly. With networking disabled, the native renderer produced the following results. Both operating systems embedded selectable Inter text in the PDF.

| Linux native canvas | PNG, whole / ink | PDF, whole / ink |
| --- | ---: | ---: |
| Bar | 0.64% / 4.19% | 0.37% / 2.62% |
| Donut | 1.17% / 9.04% | 0.88% / 6.69% |
| Dashboard | 2.48% / 21.64% | 1.67% / 14.47% |

## Performance

Run `pnpm -F @lightdash/export-render-poc benchmark` for canvas or append `both` to include librsvg. Warm medians in milliseconds measure chart-option generation, layout, drawing and output encoding. Each cell represents 31 serial draws after five warm-ups on an Apple M5, Node 24.22.1. The SVG timing includes one converter process per output.

| Fixture | Canvas PNG | Canvas PDF | SVG PNG | SVG PDF |
| --- | ---: | ---: | ---: | ---: |
| Bar | 18.9 | 3.5 | 47.2 | 37.8 |
| Donut | 23.1 | 4.4 | 51.7 | 39.2 |
| Dashboard | 40.1 | 20.8 | 106.9 | 80.8 |

A fresh live dashboard PNG export took **4.29 s** from CLI startup to file, including **3.29 s** in the API and **166 ms** drawing. The current dashboard PNG job completed in **4.47–4.82 s** and PDF in **5.23–5.27 s** on the seeded preview. Those paths include different startup, query, queue, storage and network costs. Sustained throughput, peak memory and production export latency need a controlled worker benchmark.

## What the experiment exercises

- `source.ts` fetches saved metadata, queries and paginated formatted results under the caller's API key. Dashboard queries include the dashboard UUID, tile UUID, scoped filters and palette. A live coupon filter reduced the bar from four rows to one and preserved all 24 rows on the excluded donut. Invalid credentials were denied.
- `render.ts` feeds the shared visualization engine real text widths, then composes the ECharts paths and glyphs into the chart or dashboard page. Native PDF keeps chart marks as paths and text selectable. Card shadows can use raster masks. The drawing step needs no browser, session cookie, page navigation or external images.
- The package is private. The shared visualization change adds an optional label-width callback. The frontend regression replay matched all 3,664 baseline snapshots across 877 charts and four modes.
- This version handles saved desktop geometry, optional single-line titles and saved optional filters. It rejects unsupported chart or tile types, tabs, required filters, date zoom, parameter controls, wrapped titles and oversized exports. The live client accepts saved UUIDs and the caller must be able to read each chart's metadata. Tables, big numbers, Markdown, custom visualizations, user-supplied export overrides and data apps need their current path.
- A production worker would need a single source for the dashboard's layout/theme, a pinned font/native stack, scoped query access for scheduled recipients, S3 delivery, cancellation and memory/concurrency limits. The experiment demonstrates the default canvas engine as an opt-in candidate for simple saved exports. Pixel equivalence across the broader export surface is still open.

Earlier issues proposed server-side chart rendering and dashboard image composition. [Chart rendering issue](https://github.com/lightdash/lightdash/issues/4592) · [Related export issue](https://github.com/lightdash/lightdash/issues/4599) · [ECharts server-side rendering](https://echarts.apache.org/handbook/en/how-to/cross-platform/server/)
