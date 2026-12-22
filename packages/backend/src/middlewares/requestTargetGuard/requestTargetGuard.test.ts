import express from 'express';
import http from 'http';
import type { AddressInfo } from 'net';
import { rejectNonOriginFormRequestTarget } from './requestTargetGuard';

const expectedBody = {
    status: 'error',
    error: {
        statusCode: 400,
        name: 'ParameterError',
        message: 'Invalid request target',
        data: {},
    },
};

const run = (url: string) => {
    const next = vi.fn();
    const status = vi.fn().mockReturnThis();
    const send = vi.fn().mockReturnThis();
    rejectNonOriginFormRequestTarget(
        { url } as express.Request,
        { status, send } as unknown as express.Response,
        next,
    );
    return { next, status, send };
};

describe('rejectNonOriginFormRequestTarget', () => {
    it.each(['/api/v1/health', '/api/v1/x?y=1'])('calls next for %s', (url) => {
        const { next, status } = run(url);

        expect(next).toHaveBeenCalledTimes(1);
        expect(status).not.toHaveBeenCalled();
    });

    it.each([
        'http://evil.example/api/v1/user/signup',
        'https://evil.example/',
        'evil.example:443',
        '*',
        '',
    ])('responds 400 for %j without calling next', (url) => {
        const { next, status, send } = run(url);

        expect(next).not.toHaveBeenCalled();
        expect(status).toHaveBeenCalledWith(400);
        expect(send).toHaveBeenCalledWith(expectedBody);
        expect(JSON.stringify(send.mock.calls[0][0])).not.toContain(
            'evil.example',
        );
    });
});

describe('rejectNonOriginFormRequestTarget over HTTP', () => {
    let server: http.Server;
    let port: number;
    const reached: string[] = [];

    beforeEach(() => {
        reached.length = 0;
    });

    beforeAll(async () => {
        const app = express();
        app.use(rejectNonOriginFormRequestTarget);
        app.use((req, res) => {
            reached.push(req.url);
            res.json({ path: req.path });
        });
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((resolve) => {
            server.once('listening', () => resolve());
        });
        port = (server.address() as AddressInfo).port;
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => {
            server.close(() => resolve());
        });
    });

    const send = (path: string) =>
        new Promise<{ status: number; body: string }>((resolve, reject) => {
            const req = http.request(
                {
                    host: '127.0.0.1',
                    port,
                    path,
                    method: 'POST',
                    headers: { Host: 'evil.example' },
                },
                (res) => {
                    let body = '';
                    res.setEncoding('utf8');
                    res.on('data', (chunk: string) => {
                        body += chunk;
                    });
                    res.on('end', () =>
                        resolve({ status: res.statusCode ?? 0, body }),
                    );
                },
            );
            req.on('error', reject);
            req.end();
        });

    it('refuses an absolute-form request line before any handler runs', async () => {
        const response = await send('http://evil.example/api/v1/user/signup');

        expect(response.status).toBe(400);
        expect(JSON.parse(response.body)).toEqual(expectedBody);
        expect(response.body).not.toContain('evil.example');
        expect(reached).toEqual([]);
    });

    it('serves the same request in origin-form', async () => {
        const response = await send('/api/v1/user/signup');

        expect(response.status).toBe(200);
        expect(reached).toEqual(['/api/v1/user/signup']);
    });
});
