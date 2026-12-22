import { NotFoundError, S3Error } from '@lightdash/common';
import express from 'express';
import { PassThrough, Readable } from 'stream';
import { ChecksumStreamStandIn } from '../clients/Aws/s3Streams.testUtils';
import { type FileStorageClient } from '../clients/FileStorage/FileStorageClient';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { winstonLogger } from '../logging/winston';
import { type SlackUnfurlImageModel } from '../models/SlackUnfurlImageModel';
import { type ServiceRepository } from '../services/ServiceRepository';
import { UnfurlService } from '../services/UnfurlService/UnfurlService';
import { SlackController } from './slackController';

const VALID_ID = 'abcdefghijklmnopqrstu';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const setup = () => {
    vi.spyOn(winstonLogger, 'isLevelEnabled').mockReturnValue(true);
    const log = vi.spyOn(winstonLogger, 'log').mockReturnValue(winstonLogger);

    const storage = {
        getFileStream: vi.fn(),
        getFileUrl: vi.fn(async () => {
            throw new Error('signing must not be called');
        }),
    };
    const model = {
        get: vi.fn(async () => ({ nanoid: VALID_ID, s3_key: 'preview.png' })),
        delete: vi.fn(async () => undefined),
    };
    const unfurlService = new UnfurlService({
        lightdashConfig: lightdashConfigMock,
        fileStorageClient: storage as unknown as FileStorageClient,
        slackUnfurlImageModel: model as unknown as SlackUnfurlImageModel,
        dashboardModel: {} as never,
        savedChartModel: {} as never,
        savedSqlModel: {} as never,
        appModel: {} as never,
        shareModel: {} as never,
        slackClient: {} as never,
        projectModel: {} as never,
        analytics: {} as never,
        slackAuthenticationModel: {} as never,
        spacePermissionService: {} as never,
        headlessBrowserLoginGrantModel: {} as never,
        sessionModel: {} as never,
        documentModel: {} as never,
        documentService: {} as never,
        userModel: {} as never,
        organizationSettingsModel: { get: vi.fn() },
        persistentDownloadFileService: {} as never,
    });
    const controller = new SlackController({
        getUnfurlService: () => unfurlService,
    } as unknown as ServiceRepository);

    const headers: Record<string, string> = {};
    const chunks: Buffer[] = [];
    const res = Object.assign(new PassThrough(), {
        status: () => res,
        setHeader: (name: string, value: string) => {
            headers[name] = value;
        },
    });
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    const req = { res, headers: {} } as unknown as express.Request;

    const auditStatuses = () =>
        log.mock.calls
            .map(([entry]: unknown[]) => entry as Record<string, unknown>)
            .filter((entry) => entry?.event === 'slack.preview_link_requested')
            .map((entry) => entry.status);

    return {
        controller,
        storage,
        model,
        req,
        res,
        headers,
        body: () => Buffer.concat(chunks),
        auditStatuses,
    };
};

afterEach(() => {
    vi.restoreAllMocks();
});

describe('SlackController preview images', () => {
    it('streams the stored image instead of redirecting to a signed link', async () => {
        const t = setup();
        t.storage.getFileStream.mockResolvedValueOnce({
            stream: Readable.from([PNG]),
        });

        await t.controller.getPreview(VALID_ID, t.req);

        expect(t.body()).toEqual(PNG);
        expect(t.headers).toEqual(
            expect.objectContaining({
                'Content-Type': 'image/png',
                'Content-Disposition': `inline; filename="${VALID_ID}.png"`,
                'Cache-Control': 'no-store',
                'X-Robots-Tag': 'noindex, nofollow',
            }),
        );
        expect(t.controller.getStatus()).toBeUndefined();
        expect({
            ...t.headers,
            ...t.controller.getHeaders(),
        }).not.toHaveProperty('Location');
        expect(t.storage.getFileUrl).not.toHaveBeenCalled();
        expect(t.auditStatuses()).toEqual(['streamed']);
    });

    it.each([
        {
            name: 'missing object removes the record and audits expired',
            error: new NotFoundError('File not found'),
            deleted: true,
            status: 'expired',
        },
        {
            name: 'storage failure keeps the record and audits failed',
            error: new S3Error('Storage unavailable'),
            deleted: false,
            status: 'failed',
        },
    ])('serves the placeholder: $name', async ({ error, deleted, status }) => {
        const t = setup();
        t.storage.getFileStream.mockRejectedValueOnce(error);

        await t.controller.getPreview(VALID_ID, t.req);

        expect(t.headers['Cache-Control']).toBe('public, max-age=300');
        expect({
            ...t.headers,
            ...t.controller.getHeaders(),
        }).not.toHaveProperty('Location');
        expect(t.body().subarray(0, 4)).toEqual(PNG.subarray(0, 4));
        expect(t.storage.getFileUrl).not.toHaveBeenCalled();
        expect(t.model.delete).toHaveBeenCalledTimes(deleted ? 1 : 0);
        expect(t.auditStatuses()).toEqual([status]);
    });

    it.each(['getPreview', 'getCardImage'] as const)(
        '%s releases the storage body when the client disconnects',
        async (route) => {
            const t = setup();
            const source = new PassThrough();
            const body = new ChecksumStreamStandIn(source);
            t.storage.getFileStream.mockResolvedValueOnce({ stream: body });
            t.res.destroy();

            await t.controller[route](VALID_ID, t.req);

            expect(body.destroyed).toBe(true);
            expect(source.destroyed).toBe(true);
            expect(t.auditStatuses()).toEqual(
                route === 'getPreview' ? ['interrupted'] : [],
            );
        },
    );
});
