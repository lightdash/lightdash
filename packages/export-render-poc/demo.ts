import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { examples } from './examples';
import { registerExportFonts, render } from './render';

function main() {
    const [directory, engine = 'canvas', ...rest] = process.argv.slice(2);
    if (
        !directory ||
        (engine !== 'svg' && engine !== 'canvas') ||
        rest.length
    ) {
        throw new Error('Usage: demo <output directory> [canvas|svg]');
    }
    if (process.env.LIGHTDASH_EXPORT_FONT_DIR)
        registerExportFonts(process.env.LIGHTDASH_EXPORT_FONT_DIR);
    mkdirSync(directory, { recursive: true });
    for (const [name, page] of Object.entries(examples)) {
        for (const format of ['png', 'pdf'] as const) {
            const file = join(directory, `${name}.${format}`);
            const start = performance.now();
            const buffer = render(page, format, engine);
            process.stdout.write(
                `${file}: ${Math.round(performance.now() - start)} ms\n`,
            );
            writeFileSync(file, buffer);
        }
    }
}

try {
    main();
} catch (error: unknown) {
    process.stderr.write(
        `${error instanceof Error ? error.message : 'Demo failed'}\n`,
    );
    process.exitCode = 1;
}
