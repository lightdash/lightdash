/**
 * Regression tests for the data-app capture handlers
 * (src/screenshotHandler.js and src/lib/pdfExport.js), in the template and
 * in the bundled Adoption app's copies. See templateFormat.test.ts for why
 * template tests live in the CLI.
 */
import * as path from 'path';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('html-to-image', () => ({
    toBlob: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
}));

type CaptureEvent = { source: unknown; origin: string; data: unknown };
type Listener = (event: CaptureEvent) => Promise<void>;
type ScreenshotModule = { default: () => void };
type PdfExportModule = {
    initPdfExportHandler: () => void;
    registerPdfExport: (build: (() => Promise<Blob>) | null) => void;
};

const repoRoot = path.resolve(__dirname, '../../../../..');
const HOST_ORIGIN = 'https://lightdash.example.com';

const stubWindow = () => {
    const listeners: Listener[] = [];
    const parent = { postMessage: vi.fn() };
    vi.stubGlobal('window', {
        parent,
        devicePixelRatio: 1,
        addEventListener: (_type: string, listener: Listener) => {
            listeners.push(listener);
        },
    });
    vi.stubGlobal('document', { body: {} });
    const send = async (event: CaptureEvent) => {
        await Promise.all(listeners.map((listener) => listener(event)));
    };
    return { parent, send };
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe.each([
    ['template', 'sandboxes/data-apps/template/src'],
    ['Adoption app', 'packages/backend/assets/analytics/apps/adoption/src'],
])('%s capture handlers', (_name, srcDir) => {
    const startScreenshot = async () => {
        const { parent, send } = stubWindow();
        const handler = (await import(
            path.join(repoRoot, srcDir, 'screenshotHandler.js')
        )) as ScreenshotModule;
        handler.default();
        parent.postMessage.mockClear();
        return { parent, send, type: 'lightdash:sdk:screenshot-request' };
    };

    const startPdfExport = async () => {
        const { parent, send } = stubWindow();
        const handler = (await import(
            path.join(repoRoot, srcDir, 'lib/pdfExport.js')
        )) as PdfExportModule;
        handler.initPdfExportHandler();
        handler.registerPdfExport(
            async () => new Blob(['pdf'], { type: 'application/pdf' }),
        );
        parent.postMessage.mockClear();
        return { parent, send, type: 'lightdash:sdk:pdf-export-request' };
    };

    describe.each([
        ['screenshot', startScreenshot],
        ['PDF export', startPdfExport],
    ])('%s', (_handler, start) => {
        test('answers the parent window at its own origin', async () => {
            const { parent, send, type } = await start();
            await send({
                source: parent,
                origin: HOST_ORIGIN,
                data: { type, id: 'request-1' },
            });

            expect(parent.postMessage).toHaveBeenCalledTimes(1);
            const [message, targetOrigin] = parent.postMessage.mock.calls[0];
            expect(message.id).toBe('request-1');
            expect(message.blob).toBeInstanceOf(Blob);
            expect(targetOrigin).toBe(HOST_ORIGIN);
        });

        test('ignores a window that is not the parent', async () => {
            const { parent, send, type } = await start();
            await send({
                source: { postMessage: vi.fn() },
                origin: HOST_ORIGIN,
                data: { type, id: 'request-1' },
            });

            expect(parent.postMessage).not.toHaveBeenCalled();
        });

        test('ignores a parent without an origin to reply to', async () => {
            const { parent, send, type } = await start();
            await send({
                source: parent,
                origin: 'null',
                data: { type, id: 'request-1' },
            });

            expect(parent.postMessage).not.toHaveBeenCalled();
        });
    });

    test('reports a PDF export failure only to the parent origin', async () => {
        const { parent, send } = stubWindow();
        const handler = (await import(
            path.join(repoRoot, srcDir, 'lib/pdfExport.js')
        )) as PdfExportModule;
        handler.initPdfExportHandler();
        await send({
            source: parent,
            origin: HOST_ORIGIN,
            data: { type: 'lightdash:sdk:pdf-export-request', id: 'request-1' },
        });

        expect(parent.postMessage).toHaveBeenCalledTimes(1);
        const [message, targetOrigin] = parent.postMessage.mock.calls[0];
        expect(message.error).toBe('This app has no PDF export registered');
        expect(targetOrigin).toBe(HOST_ORIGIN);
    });
});
