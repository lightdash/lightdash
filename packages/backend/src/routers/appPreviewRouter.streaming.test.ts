import { S3Client } from '@aws-sdk/client-s3';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
    Agent,
    createServer,
    get,
    type IncomingMessage,
    type Server,
    type ServerResponse,
} from 'node:http';
import { type AddressInfo } from 'node:net';
import { createS3ClientFromConfig } from '../clients/Aws/S3BaseClient';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import Logger from '../logging/logger';
import { createAppPreviewRouter } from './appPreviewRouter';
import {
    deriveSigningKey,
    mintPreviewToken,
    type PreviewTokenPayload,
} from './appPreviewToken';

vi.mock('../clients/Aws/S3BaseClient', () => ({
    createS3ClientFromConfig: vi.fn(),
}));
vi.mock('../logging/logger', () => ({
    default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const APP_UUID = 'd15384cb-8326-433a-a9e9-6f6bb22718f6';
const SMALL_BODY = 'body { color: green; }';
const checksum = (body: string) =>
    createHash('sha256').update(body).digest('base64');

describe('preview storage connection lifecycle', () => {
    let storage: Server;
    let preview: Server;
    let client: S3Client;
    let agent: Agent;
    let baseUrl: string;
    let previewUrl: string;
    let storageResponse: ServerResponse | null;
    let storageClosed: boolean;
    let sendHeaders: boolean;
    let completeDownload: boolean;
    let storageStatus: number;
    let storageRequests: number;
    let storageConnections: number;
    let includeChecksum: boolean;
    let cancelOnStorageHeaders: boolean;
    let previewResponse: express.Response;
    const downloads: IncomingMessage[] = [];
    const onPreviewView = vi.fn();
    const onPreviewOutcome = vi.fn();

    const download = async (url: string) =>
        new Promise<{ status: number | undefined; body: string }>(
            (resolve, reject) => {
                get(url, { agent: false }, (res) => {
                    downloads.push(res);
                    let body = '';
                    res.on('data', (chunk) => {
                        body += chunk.toString();
                    });
                    res.on('end', () =>
                        resolve({ status: res.statusCode, body }),
                    );
                    res.on('error', reject);
                }).on('error', reject);
            },
        );

    beforeEach(async () => {
        vi.clearAllMocks();
        storageResponse = null;
        storageClosed = false;
        sendHeaders = true;
        completeDownload = false;
        storageStatus = 200;
        storageRequests = 0;
        storageConnections = 0;
        includeChecksum = true;
        cancelOnStorageHeaders = false;
        storage = createServer((req, res) => {
            storageRequests += 1;
            if (
                new URL(req.url!, 'http://localhost').pathname.endsWith(
                    '/small.css',
                )
            ) {
                res.setHeader('x-amz-checksum-sha256', checksum(SMALL_BODY));
                res.end(SMALL_BODY);
                return;
            }
            storageResponse = res;
            res.on('close', () => {
                storageClosed = true;
            });
            if (storageStatus !== 200) {
                res.writeHead(storageStatus, {
                    'Content-Type': 'application/xml',
                });
                res.end('<Error><Code>NoSuchKey</Code></Error>');
                return;
            }
            if (sendHeaders) {
                if (includeChecksum)
                    res.setHeader(
                        'x-amz-checksum-sha256',
                        checksum(SMALL_BODY),
                    );
                res.write(SMALL_BODY);
                if (completeDownload) res.end();
            }
        });
        storage.on('connection', () => {
            storageConnections += 1;
        });
        storage.listen(0, '127.0.0.1');
        await once(storage, 'listening');
        agent = new Agent({ keepAlive: true, maxSockets: 1 });
        client = new S3Client({
            endpoint: `http://127.0.0.1:${(storage.address() as AddressInfo).port}`,
            region: 'us-east-1',
            forcePathStyle: true,
            credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
            maxAttempts: 1,
            requestHandler: { httpAgent: agent },
        });
        client.middlewareStack.add(
            (next) => async (args) => {
                const result = await next(args);
                if (cancelOnStorageHeaders) previewResponse.destroy();
                return result;
            },
            { step: 'initialize', name: 'cancelBeforePipeline' },
        );
        vi.mocked(createS3ClientFromConfig).mockReturnValue(client);
        const app = express();
        app.use((_req, res, next) => {
            previewResponse = res;
            next();
        });
        app.use(
            createAppPreviewRouter(
                {
                    ...lightdashConfigMock.appRuntime,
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
                ["'self'"],
                onPreviewView,
                onPreviewOutcome,
            ),
        );
        preview = app.listen(0, '127.0.0.1');
        await once(preview, 'listening');
        const token = mintPreviewToken(
            lightdashConfigMock.lightdashSecrets,
            APP_UUID,
            1,
            'user',
            'org',
            'project',
        );
        previewUrl = `http://127.0.0.1:${(preview.address() as AddressInfo).port}`;
        baseUrl = `${previewUrl}/${APP_UUID}/versions/1/t/${token}/`;
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        downloads.splice(0).forEach((res) => res.destroy());
        client.destroy();
        agent.destroy();
        await Promise.all(
            [preview, storage].map(
                (server) =>
                    new Promise<void>((resolve) => {
                        server.closeAllConnections();
                        server.close(() => resolve());
                    }),
            ),
        );
    });

    const expectNextDownload = async () => {
        const result = await download(`${baseUrl}assets/small.css`);
        expect(result).toEqual({ status: 200, body: SMALL_BODY });
        expect(Object.values(agent.requests).flat()).toHaveLength(0);
    };

    describe.each(['', 'assets/chart.js'])('route %j', (route) => {
        it('releases the storage socket when the browser cancels a checksum-wrapped download', async () => {
            const response = await new Promise<IncomingMessage>(
                (resolve, reject) => {
                    get(`${baseUrl}${route}`, { agent: false }, resolve).on(
                        'error',
                        reject,
                    );
                },
            );
            downloads.push(response);
            await once(response, 'data');
            response.destroy();

            await vi.waitFor(() => expect(storageClosed).toBe(true));
            await expectNextDownload();
            expect(Logger.error).not.toHaveBeenCalled();
        });

        it('cancels storage work when the browser disconnects before storage headers arrive', async () => {
            sendHeaders = false;
            const request = get(`${baseUrl}${route}`, { agent: false });
            request.on('error', () => {});
            await vi.waitFor(() => expect(storageRequests).toBe(1));
            request.destroy();

            await vi.waitFor(() => expect(storageClosed).toBe(true));
            await expectNextDownload();
            expect(Logger.error).not.toHaveBeenCalled();
        });

        it('aborts the SDK request when the response is destroyed before pipeline starts', async () => {
            cancelOnStorageHeaders = true;
            const request = get(`${baseUrl}${route}`, { agent: false });
            request.on('error', () => {});

            await vi.waitFor(() => expect(storageClosed).toBe(true));
            cancelOnStorageHeaders = false;
            await expectNextDownload();
            expect(Logger.error).not.toHaveBeenCalled();
        });

        it('preserves the storage connection for reuse after a completed download', async () => {
            completeDownload = true;
            expect(await download(`${baseUrl}${route}`)).toEqual({
                status: 200,
                body: SMALL_BODY,
            });
            await expectNextDownload();
            expect(storageConnections).toBe(1);
            if (route === '') {
                await vi.waitFor(() =>
                    expect(onPreviewOutcome).toHaveBeenCalledWith(
                        expect.objectContaining({ appUuid: APP_UUID }),
                        null,
                        'html_loaded',
                    ),
                );
                expect(onPreviewView).toHaveBeenCalledTimes(1);
            } else {
                expect(onPreviewOutcome).not.toHaveBeenCalled();
            }
        });

        it('terminates the browser response when the storage stream fails', async () => {
            includeChecksum = false;
            const response = await new Promise<IncomingMessage>(
                (resolve, reject) => {
                    get(`${baseUrl}${route}`, { agent: false }, resolve).on(
                        'error',
                        reject,
                    );
                },
            );
            downloads.push(response);
            response.on('error', () => {});
            await once(response, 'data');
            storageResponse!.destroy();

            await vi.waitFor(() => expect(response.destroyed).toBe(true));
            if (route === '') {
                await vi.waitFor(() =>
                    expect(onPreviewOutcome).toHaveBeenCalledWith(
                        expect.anything(),
                        null,
                        'html_error',
                    ),
                );
                expect(onPreviewView).toHaveBeenCalledTimes(1);
            }
            await expectNextDownload();
        });

        it('keeps the existing missing-object response', async () => {
            storageStatus = 404;
            const result = await download(`${baseUrl}${route}`);
            expect(result.status).toBe(404);
            expect(result.body).toBe(
                JSON.stringify({
                    status: 'error',
                    error: { message: 'Not found' },
                }),
            );
            if (route === '') {
                await vi.waitFor(() =>
                    expect(onPreviewOutcome).toHaveBeenCalledWith(
                        expect.anything(),
                        null,
                        'html_error',
                    ),
                );
                expect(onPreviewView).not.toHaveBeenCalled();
            }
            await expectNextDownload();
        });
    });

    it('correlates an HTML load without letting tracking failure break streaming', async () => {
        completeDownload = true;
        const navigationId = '11111111-1111-4111-8111-111111111111';
        onPreviewView.mockImplementationOnce(() => {
            throw new Error('unavailable');
        });
        onPreviewOutcome.mockImplementationOnce(() => {
            throw new Error('unavailable');
        });
        expect(
            await download(`${baseUrl}?navigationId=${navigationId}`),
        ).toEqual({ status: 200, body: SMALL_BODY });
        await vi.waitFor(() =>
            expect(onPreviewOutcome).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ version: 1 }),
                navigationId,
                'html_loaded',
            ),
        );
    });

    describe('asset response headers', () => {
        const getAsset = async () =>
            new Promise<IncomingMessage>((resolve, reject) => {
                get(`${baseUrl}assets/small.css`, { agent: false }, (res) => {
                    downloads.push(res);
                    res.resume();
                    res.on('end', () => resolve(res));
                }).on('error', reject);
            });

        beforeEach(() => {
            completeDownload = true;
        });

        it('keeps assets out of shared caches and bounds reuse to the token lifetime', async () => {
            const res = await getAsset();

            expect(res.statusCode).toBe(200);
            expect(res.headers['cache-control']).toBe(
                'private, max-age=3600, immutable',
            );
        });

        it('sandboxes an asset that is opened as a document', async () => {
            const res = await getAsset();

            const csp = res.headers['content-security-policy'];
            expect(csp).toContain("default-src 'none'");
            expect(csp).toMatch(/; sandbox$/);
        });
    });

    describe('index.html cross-origin access', () => {
        const mint = (viewContext: PreviewTokenPayload['viewContext']) =>
            mintPreviewToken(
                lightdashConfigMock.lightdashSecrets,
                APP_UUID,
                1,
                'user',
                'org',
                'project',
                [],
                viewContext,
            );
        const getIndex = async (token: string) =>
            new Promise<IncomingMessage>((resolve, reject) => {
                get(
                    `${previewUrl}/${APP_UUID}/versions/1/t/${token}/`,
                    { agent: false },
                    (res) => {
                        downloads.push(res);
                        res.resume();
                        res.on('end', () => resolve(res));
                    },
                ).on('error', reject);
            });

        beforeEach(() => {
            completeDownload = true;
        });

        it('lets an mcp view fetch the document without credentials', async () => {
            const res = await getIndex(mint('mcp'));

            expect(res.statusCode).toBe(200);
            expect(res.headers['access-control-allow-origin']).toBe('*');
            expect(res.headers).not.toHaveProperty(
                'access-control-allow-credentials',
            );
        });

        it.each(['chart', 'embed', 'unknown'] as const)(
            'keeps a %s view same-origin only',
            async (viewContext) => {
                const res = await getIndex(mint(viewContext));

                expect(res.statusCode).toBe(200);
                expect(res.headers).not.toHaveProperty(
                    'access-control-allow-origin',
                );
                expect(res.headers).not.toHaveProperty(
                    'access-control-allow-credentials',
                );
            },
        );

        it.each([
            [
                'a token signed with another secret',
                () =>
                    mintPreviewToken(
                        {
                            active: 'other-secret',
                            fallbacks: [],
                            all: ['other-secret'],
                        },
                        APP_UUID,
                        1,
                        'user',
                        'org',
                        'project',
                        [],
                        'mcp',
                    ),
            ],
            [
                'an expired mcp token',
                () =>
                    jwt.sign(
                        {
                            type: 'app-preview',
                            appUuid: APP_UUID,
                            version: 1,
                            userUuid: 'user',
                            organizationUuid: 'org',
                            projectUuid: 'project',
                            browserImageOrigins: [],
                            viewContext: 'mcp',
                        },
                        deriveSigningKey(
                            lightdashConfigMock.lightdashSecrets.active,
                        ),
                        {
                            expiresIn: -60,
                            issuer: 'lightdash',
                            audience: 'app-preview',
                            algorithm: 'HS256',
                        },
                    ),
            ],
        ])('refuses %s without cross-origin headers', async (_case, token) => {
            const res = await getIndex(token());

            expect(res.statusCode).toBe(403);
            expect(res.headers).not.toHaveProperty(
                'access-control-allow-origin',
            );
            expect(storageRequests).toBe(0);
        });
    });
});
