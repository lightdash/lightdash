import { writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { registerExportFonts, render } from './render';
import { ExportSource } from './source';

async function main() {
    const [kind, project, id, output, engine = 'canvas', ...rest] =
        process.argv.slice(2);
    const format = output && extname(output).slice(1);
    if (
        (kind !== 'chart' && kind !== 'dashboard') ||
        !project ||
        !id ||
        (format !== 'png' && format !== 'pdf') ||
        (engine !== 'svg' && engine !== 'canvas') ||
        rest.length
    ) {
        throw new Error(
            'Usage: export <chart|dashboard> <project UUID> <content UUID> <file.png|file.pdf> [canvas|svg]',
        );
    }
    const { LIGHTDASH_URL, LIGHTDASH_API_KEY } = process.env;
    if (!LIGHTDASH_URL || !LIGHTDASH_API_KEY)
        throw new Error('Set LIGHTDASH_URL and LIGHTDASH_API_KEY');
    if (process.env.LIGHTDASH_EXPORT_FONT_DIR)
        registerExportFonts(process.env.LIGHTDASH_EXPORT_FONT_DIR);
    const start = performance.now();
    const page = await new ExportSource(
        LIGHTDASH_URL,
        LIGHTDASH_API_KEY,
        project,
    ).load(kind, id);
    const loaded = performance.now();
    const buffer = render(page, format, engine);
    const rendered = performance.now();
    await writeFile(output, buffer);
    process.stdout.write(
        `${page.width}×${page.height}, ${buffer.length} bytes. API ${Math.round(loaded - start)} ms, render ${Math.round(rendered - loaded)} ms.\n`,
    );
}

void main().catch((error: unknown) => {
    process.stderr.write(
        `${error instanceof Error ? error.message : 'Export failed'}\n`,
    );
    process.exitCode = 1;
});
