import express from 'express';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { gunzipSync, gzipSync } from 'node:zlib';
import { winstonLogger } from '../logging/winston';
import { getHttpUriLabel } from '../prometheus/PrometheusMetrics';
import {
    blockFrontendSourceMaps,
    registerFrontendAssets,
} from './frontendAssets';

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
    let buildDir: string;
    let server: Server;
    let port: number;
    const reachedSession = vi.fn();
    const uriLabels: string[] = [];
    let logMessages: () => string[];

    beforeAll(async () => {
        buildDir = mkdtempSync(path.join(tmpdir(), 'frontend-assets-'));
        const assetsDir = path.join(buildDir, 'assets');
        mkdirSync(assetsDir);
        writeFileSync(path.join(buildDir, 'favicon.ico'), 'icon');
        writeFileSync(path.join(assetsDir, 'index-abc.js'), 'built chunk');
        writeFileSync(
            path.join(assetsDir, 'index-abc.js.gzip'),
            gzipSync('built chunk'),
        );
        writeFileSync(path.join(assetsDir, 'plain-abc.css'), 'no gzip');
        writeFileSync(path.join(assetsDir, 'index-abc.js.map'), 'source map');
        writeFileSync(
            path.join(assetsDir, 'index-abc.js.map.br'),
            'compressed map',
        );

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
                    relativePath === 'index-old.js' ||
                    relativePath === 'index-old.js.map'
                        ? {
                              body: Readable.from(['bucket chunk']),
                              contentLength: 12,
                          }
                        : null,
            },
        });
        app.use((_req, _res, next) => {
            reachedSession();
            next();
        });
        app.use(blockFrontendSourceMaps, express.static(buildDir));
        app.use((_req, res) => res.status(418).send('session'));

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
        rmSync(buildDir, { recursive: true, force: true });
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
        '//assets/index-abc.js.map',
        '/x/../assets/index-abc.js.map',
        '/%2Fassets/index-abc.js.map',
        '/%61ssets/index-abc.js%2Emap.br',
    ])(
        'blocks %s before the general static handler can serve it',
        async (url) => {
            const response = await send(port, 'GET', url, false);
            expect(response).toMatchObject({ status: 404, body: 'Not found' });
        },
    );

    it('still serves public files outside assets', async () => {
        const response = await send(port, 'GET', '/favicon.ico', false);
        expect(response).toMatchObject({ status: 200, body: 'icon' });
    });

    it('rejects malformed escapes without serving a file', async () => {
        const response = await send(port, 'GET', '/assets/%ZZ.map', false);
        expect(response.status).toBe(400);
    });

    it.each([
        ['GET', '/assets/index-abc.js', false, 200, 'built chunk', immutable],
        ['GET', '/assets/index-abc.js', true, 200, 'built chunk', immutable],
        ['HEAD', '/assets/index-abc.js', false, 200, '', immutable],
        ['GET', '/ASSETS/index-abc.js', false, 200, 'built chunk', immutable],
        ['GET', '/assets/index-old.js', false, 200, 'bucket chunk', immutable],
        ['GET', '/assets/index-abc.js.map', false, 404, 'Not found', null],
        ['GET', '/assets/index-abc.js%2Emap', false, 404, 'Not found', null],
        ['GET', '/assets/index-abc.js.map.br', false, 404, 'Not found', null],
        ['GET', '/assets/index-old.js.map', false, 404, 'Not found', null],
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
