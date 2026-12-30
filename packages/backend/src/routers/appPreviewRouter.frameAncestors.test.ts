import { S3Client } from '@aws-sdk/client-s3';
import express from 'express';
import { once } from 'node:events';
import { createServer, get, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { createS3ClientFromConfig } from '../clients/Aws/S3BaseClient';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { createAppPreviewRouter } from './appPreviewRouter';
import { mintPreviewToken, type PreviewTokenPayload } from './appPreviewToken';

vi.mock('../clients/Aws/S3BaseClient', () => ({
    createS3ClientFromConfig: vi.fn(),
}));
vi.mock('../logging/logger', () => ({
    default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const APP_UUID = 'd15384cb-8326-433a-a9e9-6f6bb22718f6';
const EMBED = "frame-ancestors 'self' https://*";
const NARROWED = "frame-ancestors 'self' https://lightdash.example.com";
const SESSION_CONTEXTS: PreviewTokenPayload['viewContext'][] = [
    'builder',
    'standalone',
    'dashboard',
    'delivery',
    'chart',
    'unknown',
    'mcp',
];

describe('frame ancestors on preview responses', () => {
    let storage: Server;
    let preview: Server;
    let client: S3Client;

    const close = (server: Server) =>
        new Promise<void>((resolve) => {
            server.closeAllConnections();
            server.close(() => resolve());
        });

    const start = async (frameAncestors: string[]) => {
        const app = express();
        app.use(
            createAppPreviewRouter(
                {
                    ...lightdashConfigMock.appRuntime,
                    frameAncestors,
                    previewOrigin: null,
                    s3: {
                        bucket: 'preview-test',
                        region: 'us-east-1',
                        endpoint: 'http://127.0.0.1',
                        accessKey: 'test',
                        secretKey: 'test',
                    },
                },
                lightdashConfigMock.lightdashSecrets,
                ["'self'", 'https://*'],
            ),
        );
        preview = app.listen(0, '127.0.0.1');
        await once(preview, 'listening');
    };

    const frameAncestorsFor = async (
        viewContext: PreviewTokenPayload['viewContext'],
        path: string,
    ) => {
        const token = mintPreviewToken(
            lightdashConfigMock.lightdashSecrets,
            APP_UUID,
            1,
            'user',
            'org',
            'project',
            [],
            viewContext,
        );
        const { port } = preview.address() as AddressInfo;
        const url = `http://127.0.0.1:${port}/${APP_UUID}/versions/1/t/${token}/${path}`;
        // The global fetch is mocked in tests, so go through node:http.
        const response = await new Promise<{
            status: number | undefined;
            csp: string;
        }>((resolve, reject) => {
            get(url, { agent: false }, (res) => {
                res.resume();
                res.on('end', () =>
                    resolve({
                        status: res.statusCode,
                        csp: String(
                            res.headers['content-security-policy'] ?? '',
                        ),
                    }),
                );
                res.on('error', reject);
            }).on('error', reject);
        });
        expect(response.status).toBe(200);
        return response.csp
            .split(';')
            .map((directive) => directive.trim())
            .find((directive) => directive.startsWith('frame-ancestors'));
    };

    beforeEach(async () => {
        storage = createServer((_req, res) => res.end('<!doctype html>'));
        storage.listen(0, '127.0.0.1');
        await once(storage, 'listening');
        client = new S3Client({
            endpoint: `http://127.0.0.1:${(storage.address() as AddressInfo).port}`,
            region: 'us-east-1',
            forcePathStyle: true,
            credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
            maxAttempts: 1,
        });
        vi.mocked(createS3ClientFromConfig).mockReturnValue(client);
    });

    afterEach(async () => {
        client.destroy();
        await Promise.all([preview, storage].map(close));
    });

    it.each(['', 'assets/app.js'])(
        'keeps the embed allowlist for every token when no origins are configured: %j',
        async (path) => {
            await start([]);
            for (const viewContext of [...SESSION_CONTEXTS, 'embed' as const]) {
                // eslint-disable-next-line no-await-in-loop
                expect(await frameAncestorsFor(viewContext, path)).toBe(EMBED);
            }
        },
    );

    it.each(['', 'assets/app.js'])(
        'narrows every token except embed when origins are configured: %j',
        async (path) => {
            await start(['https://lightdash.example.com']);
            for (const viewContext of SESSION_CONTEXTS) {
                // eslint-disable-next-line no-await-in-loop
                expect(await frameAncestorsFor(viewContext, path)).toBe(
                    NARROWED,
                );
            }
            expect(await frameAncestorsFor('embed', path)).toBe(EMBED);
        },
    );
});
