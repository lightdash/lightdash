import { type PutObjectCommandInput } from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { S3Client } from '../clients/Aws/S3Client';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import {
    buildCapturePurpose,
    logCaptureGrantRedeemed,
    ScreenshotContext,
} from './captureAudit';
import {
    getAuditHashKeyId,
    hashAuditDestination,
} from './hashAuditDestination';
import {
    logSlackLinkPreviewRequested,
    logSlackPreviewFetch,
    logSlackPreviewLinkCreated,
    recordStoredObjectLink,
    withStorageAudit,
} from './storageAudit';
import { winstonLogger } from './winston';

vi.mock('@aws-sdk/lib-storage', () => ({
    Upload: class {
        constructor(
            private readonly options: { params: PutObjectCommandInput },
        ) {}

        async done() {
            if (this.options.params.Body instanceof Readable) {
                for await (const _chunk of this.options.params.Body) {
                    void _chunk;
                }
            }
        }
    },
}));

const context = {
    ...buildCapturePurpose(
        ScreenshotContext.SCHEDULED_DELIVERY,
        'capture-id',
        '42',
        'scheduler-id',
    ),
    organizationUuid: 'org-uuid',
    projectUuid: 'project-uuid',
    userUuid: 'user-uuid',
};
const rawPreviewId = 'synthetic-preview-id';
const rawGrantToken = 'synthetic-grant-token';
const signedFixture =
    'https://storage.example.org/file?X-Amz-Signature=synthetic';

const interceptLog = () => {
    vi.spyOn(winstonLogger, 'isLevelEnabled').mockReturnValue(true);
    return vi.spyOn(winstonLogger, 'log').mockReturnValue(winstonLogger);
};

afterEach(() => vi.restoreAllMocks());

describe('stored file audit', () => {
    const newStorage = () =>
        new S3Client({
            lightdashConfig: lightdashConfigMock,
            s3Config: {
                bucket: 'audit-bucket',
                accessKey: 'test-key',
                secretKey: 'test-secret',
                region: 'us-east-1',
                endpoint: 'https://storage.example.org',
                forcePathStyle: true,
            },
        });

    it('joins the capture and stable preview link to the exact stored PNG', async () => {
        const log = interceptLog();
        const storage = newStorage();
        const object = {
            bucket: 'audit-bucket',
            objectKey: 'captures/image.png',
        };
        let signedUrl: string | undefined;
        await withStorageAudit(context, async () => {
            signedUrl = await storage.uploadImage(
                Buffer.from('png bytes'),
                'captures/image',
                73,
            );
            const location = storage.getObjectLocation(object.objectKey);
            if (location)
                logSlackPreviewLinkCreated(context, rawPreviewId, location);
        });
        logCaptureGrantRedeemed(context.userUuid, context.organizationUuid, {
            ...context,
            ...{
                token: rawGrantToken,
                grantId: 'grant-row-id',
                signedUrl: signedFixture,
            },
        });
        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'storage.delivery_object_stored',
                level: 'audit',
                ...context,
                ...object,
                contentType: 'image/png',
                sizeBytes: 9,
                signedLinkLifetimeSeconds: 73,
            }),
        );
        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'slack.preview_link_created',
                auditHashKeyId: getAuditHashKeyId(),
                ...context,
                ...object,
                previewIdHash: hashAuditDestination(
                    'slack_preview',
                    rawPreviewId,
                ),
            }),
        );
        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'headless_browser.login_grant_redeemed',
                captureId: 'capture-id',
                schedulerUuid: 'scheduler-id',
                jobId: '42',
            }),
        );
        expect(signedUrl).toContain('X-Amz-Signature');
        const payload = JSON.stringify(log.mock.calls);
        for (const secret of [
            rawPreviewId,
            rawGrantToken,
            'grant-row-id',
            signedFixture,
            'X-Amz-Signature',
        ]) {
            expect(payload).not.toContain(secret);
        }
    });

    it('counts streamed bytes and records one object when a persistent link replaces the storage URL', async () => {
        const log = interceptLog();
        const client = newStorage();
        const objectKey = 'exports/sample.csv';
        await withStorageAudit(context, async () => {
            const upload = client.createUploadStream(objectKey, {
                contentType: 'text/csv',
            });
            upload.writeStream.write('amount,city\n');
            upload.writeStream.write('12,Montréal\n');
            await upload.close();
            await client.getFileUrl(objectKey, 300);
            expect(
                recordStoredObjectLink(
                    { bucket: 'audit-bucket', objectKey },
                    600,
                    'persistent-id',
                ),
            ).toBe(true);
        });
        expect(log).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                event: 'storage.delivery_object_stored',
                ...context,
                objectKey,
                bucket: 'audit-bucket',
                contentType: 'text/csv',
                sizeBytes: Buffer.byteLength('amount,city\n12,Montréal\n'),
                signedLinkLifetimeSeconds: 600,
                auditHashKeyId: getAuditHashKeyId(),
                persistentDownloadIdHash: hashAuditDestination(
                    'persistent_download',
                    'persistent-id',
                ),
            }),
        );
        expect(JSON.stringify(log.mock.calls)).not.toContain('persistent-id');
    });
});

describe('Slack preview audit', () => {
    it('records stream and failure without a signed URL', () => {
        const log = interceptLog();
        const headers = {
            'x-cloud-trace-context': '4bf92f3577b34da6a3ce929d0e0e4736/100;o=1',
            'x-request-id': 'b4c55a35-e2bd-4504-a5af-e66ddb78a362',
            'x-forwarded-for': '192.0.2.55',
        };
        logSlackPreviewFetch(rawPreviewId, 'streamed', { headers });
        logSlackPreviewFetch('missing-id', 'not_found', { headers });
        logSlackPreviewFetch(rawPreviewId, 'expired', { headers });
        expect(log).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                event: 'slack.preview_link_requested',
                auditHashKeyId: getAuditHashKeyId(),
                previewIdHash: hashAuditDestination(
                    'slack_preview',
                    rawPreviewId,
                ),
                status: 'streamed',
                cloudTraceId: '4bf92f3577b34da6a3ce929d0e0e4736',
                requestId: headers['x-request-id'],
            }),
        );
        expect(log).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
                event: 'slack.preview_link_requested',
                auditHashKeyId: getAuditHashKeyId(),
                previewIdHash: expect.stringMatching(/^[a-f0-9]{32}$/u),
                status: 'not_found',
            }),
        );
        expect(log).toHaveBeenNthCalledWith(
            3,
            expect.objectContaining({
                auditHashKeyId: getAuditHashKeyId(),
                previewIdHash: hashAuditDestination(
                    'slack_preview',
                    rawPreviewId,
                ),
                status: 'expired',
            }),
        );
        expect(JSON.stringify(log.mock.calls)).not.toMatch(
            /https?:|signature/iu,
        );
        for (const secret of [
            rawPreviewId,
            'missing-id',
            rawGrantToken,
            signedFixture,
            '192.0.2.55',
        ]) {
            expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
        }
    });

    it('uses the delivery channel hash and a distinct Slack user hash', () => {
        const log = interceptLog();
        logSlackLinkPreviewRequested({
            organizationUuid: 'org-uuid',
            projectUuid: 'project-uuid',
            resourceUuid: 'dashboard-uuid',
            resourceType: 'dashboard',
            teamId: 'T000000012',
            channelId: 'C007PRIVATE',
            slackUserId: 'U008PRIVATE',
            userUuid: 'installer-uuid',
            captureId: 'capture-id',
        });
        expect(log).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                event: 'slack.link_preview_requested',
                auditHashKeyId: getAuditHashKeyId(),
                organizationUuid: 'org-uuid',
                projectUuid: 'project-uuid',
                resourceUuid: 'dashboard-uuid',
                resourceType: 'dashboard',
                teamId: 'T000000012',
                channelHash: hashAuditDestination('slack', 'c007private'),
                slackUserHash: hashAuditDestination(
                    'slack_user',
                    'u008private',
                ),
                userUuid: 'installer-uuid',
                captureId: 'capture-id',
            }),
        );
        expect(JSON.stringify(log.mock.calls)).not.toMatch(
            /C007PRIVATE|U008PRIVATE|https?:/iu,
        );
    });
});
