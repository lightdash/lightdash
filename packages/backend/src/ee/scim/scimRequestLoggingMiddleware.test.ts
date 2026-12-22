import express from 'express';
import { once } from 'node:events';
import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extractScimRequestLog } from './extractScimRequestLog';
import { scimRequestLoggingMiddleware } from './scimRequestLoggingMiddleware';

vi.mock('./extractScimRequestLog', () => ({
    extractScimRequestLog: vi.fn(() => ({})),
}));

let server: Server;
let port: number;

beforeAll(async () => {
    const app = express();
    app.use((req, _res, next) => {
        req.serviceAccount = {
            uuid: 'sa-uuid',
            organizationUuid: 'org-uuid',
        } as typeof req.serviceAccount;
        req.services = {
            getScimService: () => ({
                createRequestLog: vi.fn(async () => undefined),
            }),
        } as never;
        next();
    });
    app.use('/api/v1/scim/v2', scimRequestLoggingMiddleware);
    const router = express.Router();
    router.get('/Users/:id', (_req, res) => res.json({}));
    router.get('/Users/:id/falls-through', (_req, _res, next) => next());
    app.use('/api/v1/scim/v2', router);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
    await new Promise<void>((resolve) => {
        server.close(() => resolve());
    });
});

beforeEach(() => {
    vi.mocked(extractScimRequestLog).mockClear();
});

const get = (path: string) =>
    new Promise<number>((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path }, (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode ?? 0));
        }).on('error', reject);
    });

const loggedUrl = () =>
    vi.mocked(extractScimRequestLog).mock.calls[0][0].originalUrl;

describe('scimRequestLoggingMiddleware', () => {
    it('logs the full path and query of a request under the mount', async () => {
        expect(await get('/api/v1/scim/v2/Users/u1?a=b')).toBe(200);

        expect(loggedUrl()).toBe('/api/v1/scim/v2/Users/u1?a=b');
    });

    it('logs the full path when the request leaves the router unanswered', async () => {
        expect(await get('/api/v1/scim/v2/Users/u1/falls-through')).toBe(404);

        expect(loggedUrl()).toBe('/api/v1/scim/v2/Users/u1/falls-through');
    });

    it('logs the path, not the target, for an absolute-form request line', async () => {
        await get('http://evil.example/api/v1/scim/v2/Users/u1?a=b');

        expect(loggedUrl()).toBe('/api/v1/scim/v2/Users/u1?a=b');
    });
});
