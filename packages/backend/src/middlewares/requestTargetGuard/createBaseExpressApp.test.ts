import express from 'express';
import http from 'http';
import type { AddressInfo } from 'net';
import { createBaseExpressApp } from './createBaseExpressApp';

const get = (port: number, path: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = http.request(
            { host: '127.0.0.1', port, path, method: 'GET' },
            (res) => {
                let body = '';
                res.setEncoding('utf8');
                res.on('data', (c: string) => {
                    body += c;
                });
                res.on('end', () =>
                    resolve({ status: res.statusCode ?? 0, body }),
                );
            },
        );
        req.on('error', reject);
        req.end();
    });

const listen = async (app: express.Express) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => {
        server.once('listening', () => resolve());
    });
    return { server, port: (server.address() as AddressInfo).port };
};

const ids = Array.from({ length: 22 }, (_, i) => `ids[${i}]=v${i}`).join('&');

describe('createBaseExpressApp', () => {
    let server: http.Server;
    let port: number;
    const reached: string[] = [];

    beforeEach(() => {
        reached.length = 0;
    });

    beforeAll(async () => {
        const app = createBaseExpressApp();
        app.use((req, res) => {
            reached.push(req.url);
            res.json(req.query);
        });
        ({ server, port } = await listen(app));
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => {
            server.close(() => resolve());
        });
    });

    it('parses an indexed query array longer than 20 elements as an array', async () => {
        const response = await get(port, `/api/v1/x?${ids}`);

        expect(response.status).toBe(200);
        const parsed = JSON.parse(response.body);
        expect(Array.isArray(parsed.ids)).toBe(true);
        expect(parsed.ids).toHaveLength(22);
    });

    it('still refuses a request target that is not a path', async () => {
        const response = await get(port, 'http://evil.example/api/v1/x');

        expect(response.status).toBe(400);
        expect(JSON.parse(response.body)).toEqual({
            status: 'error',
            error: {
                statusCode: 400,
                name: 'ParameterError',
                message: 'Invalid request target',
                data: {},
            },
        });
        expect(reached).toEqual([]);
    });
});
