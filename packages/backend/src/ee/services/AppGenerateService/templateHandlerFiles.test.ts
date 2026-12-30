import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import path from 'path';
import {
    refreshTemplateHandlerFiles,
    TEMPLATE_HANDLER_FILES,
    type TemplateHandlerFile,
} from './templateHandlerFiles';

const repoRoot = path.resolve(__dirname, '../../../../../..');
const shippedRoot = path.join(
    repoRoot,
    'packages/backend/assets/data-apps/template',
);
const templateRoot = path.join(repoRoot, 'sandboxes/data-apps/template');

const sha256 = (contents: string | Buffer) =>
    createHash('sha256').update(contents).digest('hex');

const OLD_SCREENSHOT_HANDLER = 'export default function oldHandler() {}\n';
const HANDLER_FILES: TemplateHandlerFile[] = [
    {
        path: 'src/screenshotHandler.js',
        supersededSha256: [sha256(OLD_SCREENSHOT_HANDLER)],
    },
];

const sandboxWith = (contents: Record<string, string>) => {
    const written = new Map<string, Buffer>();
    return {
        written,
        files: {
            readBytes: async (filePath: string) => {
                if (!(filePath in contents)) {
                    throw new Error(`No such file: ${filePath}`);
                }
                return Buffer.from(contents[filePath]);
            },
            write: async (filePath: string, data: string | Uint8Array) => {
                written.set(filePath, Buffer.from(data));
            },
        },
    };
};

describe('refreshTemplateHandlerFiles', () => {
    test('replaces a copy that matches a superseded template version', async () => {
        const sandbox = sandboxWith({
            '/app/src/screenshotHandler.js': OLD_SCREENSHOT_HANDLER,
        });

        const refreshed = await refreshTemplateHandlerFiles(
            sandbox.files,
            HANDLER_FILES,
        );

        expect(refreshed).toEqual(['src/screenshotHandler.js']);
        expect(sandbox.written.get('/app/src/screenshotHandler.js')).toEqual(
            await readFile(path.join(shippedRoot, 'src/screenshotHandler.js')),
        );
    });

    test('leaves a customised copy alone', async () => {
        const sandbox = sandboxWith({
            '/app/src/screenshotHandler.js': `${OLD_SCREENSHOT_HANDLER}// tweaked\n`,
        });

        const refreshed = await refreshTemplateHandlerFiles(
            sandbox.files,
            HANDLER_FILES,
        );

        expect(refreshed).toEqual([]);
        expect(sandbox.written.size).toBe(0);
    });

    test('leaves a copy that is already current alone', async () => {
        const current = await readFile(
            path.join(shippedRoot, 'src/screenshotHandler.js'),
            'utf8',
        );
        const sandbox = sandboxWith({
            '/app/src/screenshotHandler.js': current,
        });

        const refreshed = await refreshTemplateHandlerFiles(
            sandbox.files,
            HANDLER_FILES,
        );

        expect(refreshed).toEqual([]);
        expect(sandbox.written.size).toBe(0);
    });

    test('skips a file the app does not have', async () => {
        const sandbox = sandboxWith({});

        const refreshed = await refreshTemplateHandlerFiles(
            sandbox.files,
            HANDLER_FILES,
        );

        expect(refreshed).toEqual([]);
        expect(sandbox.written.size).toBe(0);
    });
});

describe('TEMPLATE_HANDLER_FILES', () => {
    test.each(TEMPLATE_HANDLER_FILES)(
        'the shipped copy of $path matches the template',
        async (file) => {
            const shipped = await readFile(path.join(shippedRoot, file.path));
            const template = await readFile(path.join(templateRoot, file.path));
            expect(shipped.equals(template)).toBe(true);
        },
    );

    test.each(TEMPLATE_HANDLER_FILES)(
        'the shipped copy of $path is not listed as superseded',
        async (file) => {
            const shipped = await readFile(path.join(shippedRoot, file.path));
            expect(file.supersededSha256).not.toContain(sha256(shipped));
        },
    );
});
