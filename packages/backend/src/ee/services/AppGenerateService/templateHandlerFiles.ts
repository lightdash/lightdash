import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import path from 'path';
import type { SandboxFiles } from '../SandboxRuntime/types';

export type TemplateHandlerFile = {
    path: string;
    supersededSha256: string[];
};

// When a template version of one of these changes, add the outgoing sha256 here
// and copy the new file into assets/data-apps/template.
export const TEMPLATE_HANDLER_FILES: TemplateHandlerFile[] = [
    {
        path: 'src/screenshotHandler.js',
        supersededSha256: [
            'ac5c9069148c1003fc79e22466a20e8fd0d2b7bf4d0618882609ef059b4681a5',
        ],
    },
    {
        path: 'src/lib/pdfExport.js',
        supersededSha256: [
            '285a73833b27fe44634c08beaca3bd7eafdc7dda23e49a8eaa05e068adb4b99a',
        ],
    },
];

const shippedRoot = path.resolve(
    __dirname,
    '../../../../assets/data-apps/template',
);

// Replaces an app's copy of a handler file with the current one, only when it is
// an untouched older template version. Returns the paths it replaced.
export const refreshTemplateHandlerFiles = async (
    files: Pick<SandboxFiles, 'readBytes' | 'write'>,
    handlerFiles: TemplateHandlerFile[] = TEMPLATE_HANDLER_FILES,
): Promise<string[]> => {
    const results = await Promise.all(
        handlerFiles.map(async (file) => {
            const sandboxPath = `/app/${file.path}`;
            // An app built before the file existed has no copy to refresh.
            const current = await files
                .readBytes(sandboxPath)
                .catch(() => null);
            if (current === null) return null;

            const sha256 = createHash('sha256').update(current).digest('hex');
            if (!file.supersededSha256.includes(sha256)) return null;

            await files.write(
                sandboxPath,
                await readFile(path.join(shippedRoot, file.path)),
            );
            return file.path;
        }),
    );
    return results.filter((filePath): filePath is string => filePath !== null);
};
