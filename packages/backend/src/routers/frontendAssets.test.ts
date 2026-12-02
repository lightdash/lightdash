import express, { type RequestHandler } from 'express';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { registerFrontendAssets } from './frontendAssets';

const logged = vi.hoisted(() => ({
    before: [] as string[],
    after: [] as string[],
}));

vi.mock('../logging/winston', () => ({
    expressWinstonPreResponseMiddleware: ((req, _res, next) => {
        logged.before.push(req.url);
        next();
    }) satisfies RequestHandler,
    expressWinstonMiddleware: ((req, _res, next) => {
        logged.after.push(req.url);
        next();
    }) satisfies RequestHandler,
}));
vi.mock('../logging/logger', () => ({
    default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Raw http: the unit-test setup stubs global fetch
const send = (port: number, method: string, url: string) =>
    new Promise<{ status?: number; cacheControl?: string; body: string }>(
        (resolve, reject) => {
            request({ port, method, path: url }, (response) => {
                let body = '';
                response.setEncoding('utf8');
                response.on('data', (chunk: string) => {
                    body += chunk;
                });
                response.on('end', () =>
                    resolve({
                        status: response.statusCode,
                        cacheControl: response.headers['cache-control'],
                        body,
                    }),
                );
            })
                .on('error', reject)
                .end();
        },
    );

describe('registerFrontendAssets', () => {
    let assetsDir: string;
    let server: Server;
    let port: number;
    const reachedSession = vi.fn();

    beforeAll(async () => {
        assetsDir = mkdtempSync(path.join(tmpdir(), 'frontend-assets-'));
        writeFileSync(path.join(assetsDir, 'index-abc.js'), 'built chunk');

        const app = express();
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

    afterAll(() => {
        server.close();
        rmSync(assetsDir, { recursive: true, force: true });
    });

    beforeEach(() => {
        reachedSession.mockClear();
        logged.before = [];
        logged.after = [];
    });

    it.each([
        ['GET', '/assets/index-abc.js', 200, 'built chunk'],
        ['HEAD', '/assets/index-abc.js', 200, ''],
        ['GET', '/assets/index-old.js', 200, 'bucket chunk'],
        ['GET', '/assets/missing.js', 404, 'Not found'],
        ['POST', '/assets/index-abc.js', 404, 'Not found'],
    ])(
        '%s %s ends before the session and is logged once',
        async (method, url, status, body) => {
            const response = await send(port, method, url);

            expect(response.status).toBe(status);
            expect(response.body).toBe(body);
            if (status === 200) {
                expect(response.cacheControl).toBe(
                    'public, max-age=31536000, immutable',
                );
            }
            expect(reachedSession).not.toHaveBeenCalled();
            expect(logged).toEqual({ before: [url], after: [url] });
        },
    );

    it.each(['/', '/api/v1/user', '/assets-manifest.json'])(
        '%s passes through to the session without an asset log',
        async (url) => {
            const response = await send(port, 'GET', url);

            expect(response.status).toBe(418);
            expect(reachedSession).toHaveBeenCalledOnce();
            expect(logged).toEqual({ before: [], after: [] });
        },
    );
});
