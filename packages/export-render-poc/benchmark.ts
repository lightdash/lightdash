import { examples } from './examples';
import { registerExportFonts, render, type Engine } from './render';

const [mode = 'canvas', ...rest] = process.argv.slice(2);
if ((mode !== 'both' && mode !== 'canvas') || rest.length)
    throw new Error('Usage: benchmark [canvas|both]');
if (process.env.LIGHTDASH_EXPORT_FONT_DIR)
    registerExportFonts(process.env.LIGHTDASH_EXPORT_FONT_DIR);

const engines: Engine[] = mode === 'both' ? ['canvas', 'svg'] : ['canvas'];
const cases = Object.entries(examples).flatMap(([name, page]) =>
    (['png', 'pdf'] as const).flatMap((format) =>
        engines.map((engine) => ({
            name,
            page,
            format,
            engine,
            samples: [] as number[],
        })),
    ),
);

const warmups = 5,
    samples = 31;
for (let round = 0; round < warmups + samples; round += 1) {
    // Rotate and alternate the order to distribute host warm-up and load.
    const start = round % cases.length;
    const order = [...cases.slice(start), ...cases.slice(0, start)];
    if (round % 2) order.reverse();
    for (const entry of order) {
        const before = performance.now();
        render(entry.page, entry.format, entry.engine);
        if (round >= warmups) entry.samples.push(performance.now() - before);
    }
}
// eslint-disable-next-line no-console -- This command prints a benchmark table.
console.table(
    cases.map(({ name, format, engine, samples: timings }) => {
        timings.sort((a, b) => a - b);
        return {
            name,
            format,
            engine,
            draws: timings.length,
            medianMs: timings[Math.floor(timings.length / 2)].toFixed(1),
            p95Ms: timings[Math.ceil(timings.length * 0.95) - 1].toFixed(1),
        };
    }),
);
