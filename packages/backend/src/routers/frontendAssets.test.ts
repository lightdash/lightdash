import express from 'express';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { gunzipSync, gzipSync } from 'node:zlib';
import { winstonLogger } from '../logging/winston';
import { getHttpUriLabel } from '../prometheus/PrometheusMetrics';
import { registerFrontendAssets } from './frontendAssets';

vi.mock('../logging/logger', () => ({
    default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

type Sent = {
    status: number | null;
    cacheControl: string | null;
    contentEncoding: string | null;
    vary: string | null;
    body: string;
};

// Raw http: the unit-test setup stubs global fetch
const send = (port: number, method: string, url: string, gzip: boolean) =>
    new Promise<Sent>((resolve, reject) => {
        request(
            {
                port,
                method,
                path: url,
                headers: gzip ? { 'accept-encoding': 'gzip' } : {},
            },
            (response) => {
                const chunks: Buffer[] = [];
                response.on('data', (chunk: Buffer) => chunks.push(chunk));
                response.on('end', () => {
                    const raw = Buffer.concat(chunks);
                    const contentEncoding =
                        response.headers['content-encoding'] ?? null;
                    resolve({
                        status: response.statusCode ?? null,
                        cacheControl: response.headers['cache-control'] ?? null,
                        contentEncoding,
                        vary: response.headers.vary ?? null,
                        body: (contentEncoding === 'gzip'
                            ? gunzipSync(raw)
                            : raw
                        ).toString(),
                    });
                });
            },
        )
            .on('error', reject)
            .end();
    });

describe('registerFrontendAssets', () => {
    let assetsDir: string;
    let server: Server;
    let port: number;
    const reachedSession = vi.fn();
    const uriLabels: string[] = [];
    let logMessages: () => string[];

    beforeAll(async () => {
        assetsDir = mkdtempSync(path.join(tmpdir(), 'frontend-assets-'));
        writeFileSync(path.join(assetsDir, 'index-abc.js'), 'built chunk');
        writeFileSync(
            path.join(assetsDir, 'index-abc.js.gzip'),
            gzipSync('built chunk'),
        );
        writeFileSync(path.join(assetsDir, 'plain-abc.css'), 'no gzip');

        const app = express();
        app.use((req, res, next) => {
            res.on('finish', () => uriLabels.push(getHttpUriLabel(req)));
            next();
        });
        registerFrontendAssets(app, {
            assetsDir,
            staticAssetsClient: {
                isEnabled: true,
                getAsset: async (relativePath) =>
                    relativePath === 'index-old.js'
                        ? {
                              body: Readable.from(['bucket chunk']),
                              contentLength: 12,
                          }
                        : null,
            },
        });
        // Stands in for the session and everything registered after it
        app.use((_req, res) => {
            reachedSession();
            res.status(418).send('session');
        });

        server = app.listen(0);
        await new Promise((resolve) => {
            server.once('listening', resolve);
        });
        port = (server.address() as AddressInfo).port;
    });

    afterAll(async () => {
        await new Promise((resolve) => {
            server.close(resolve);
        });
        rmSync(assetsDir, { recursive: true, force: true });
    });

    beforeEach(() => {
        reachedSession.mockClear();
        uriLabels.length = 0;
        const log = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        logMessages = () =>
            log.mock.calls.map(
                ([entry]) => (entry as unknown as { message: string }).message,
            );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const immutable = 'public, max-age=31536000, immutable';

    it.each([
        ['GET', '/assets/index-abc.js', false, 200, 'built chunk', immutable],
        ['GET', '/assets/index-abc.js', true, 200, 'built chunk', immutable],
        ['HEAD', '/assets/index-abc.js', false, 200, '', immutable],
        ['GET', '/ASSETS/index-abc.js', false, 200, 'built chunk', immutable],
        ['GET', '/assets/index-old.js', false, 200, 'bucket chunk', immutable],
        ['GET', '/assets/missing.js', false, 404, 'Not found', null],
        ['POST', '/assets/index-abc.js', false, 404, 'Not found', null],
    ])(
        '%s %s (gzip: %s) ends before the session and is logged with its full URL',
        async (method, url, gzip, status, body, cacheControl) => {
            const response = await send(port, method, url, gzip);

            expect(response).toMatchObject({
                status,
                body,
                cacheControl,
                contentEncoding: gzip ? 'gzip' : null,
            });
            expect(reachedSession).not.toHaveBeenCalled();
            expect(logMessages()).toEqual([
                `${method} ${url}`,
                expect.stringMatching(`^${method} ${url} ${status} - `),
            ]);
        },
    );

    it.each([
        ['/assets/index-abc.js', false],
        ['/assets/index-abc.js', true],
        ['/assets/index-old.js', false],
    ])(
        'GET %s (gzip: %s) keeps the /assets/* metric label',
        async (url, gzip) => {
            await send(port, 'GET', url, gzip);

            expect(uriLabels).toEqual(['/assets/*']);
        },
    );

    it.each([
        ['/assets/index-abc.js', false, 'Origin, Accept-Encoding'],
        ['/assets/index-abc.js', true, 'Origin, Accept-Encoding'],
        ['/assets/plain-abc.css', false, 'Origin'],
        ['/assets/index-old.js', false, 'Origin'],
        ['/assets/missing.js', false, 'Origin'],
    ])(
        'GET %s (gzip: %s) tells shared caches to vary on Origin',
        async (url, gzip, vary) => {
            const response = await send(port, 'GET', url, gzip);

            expect(response.vary).toBe(vary);
        },
    );

    it.each(['/', '/api/v1/user', '/assets-manifest.json'])(
        '%s passes through to the session without an asset log',
        async (url) => {
            const response = await send(port, 'GET', url, false);

            expect(response.status).toBe(418);
            expect(reachedSession).toHaveBeenCalledOnce();
            expect(logMessages()).toEqual([]);
        },
    );
});
