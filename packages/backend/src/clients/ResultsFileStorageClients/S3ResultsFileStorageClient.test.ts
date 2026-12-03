import {
    CompleteMultipartUploadCommand,
    CreateMultipartUploadCommand,
    PutObjectCommand,
    S3,
    UploadPartCommand,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { PassThrough, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setImmediate } from 'node:timers/promises';
import type { LightdashConfig } from '../../config/parseConfig';
import { ChecksumStreamStandIn } from '../Aws/s3Streams.testUtils';
import { S3ResultsFileStorageClient } from './S3ResultsFileStorageClient';

vi.mock('../../logging/logger', () => ({
    __esModule: true,
    default: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

describe('S3ResultsFileStorageClient', () => {
    const lightdashConfig = {
        s3: { expirationTime: 60 },
        results: {
            s3: {
                bucket: 'results',
                endpoint: 'https://s3.example.com',
                region: 'us-east-1',
            },
        },
    } as unknown as LightdashConfig;

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('createUploadStream', () => {
        const partSize = 5 * 1024 * 1024;
        const jsonl = { contentType: 'application/jsonl' };

        it.each([
            { rows: [], expected: '' },
            {
                rows: [{ value: 'é' }, { value: 'one\ntwo' }],
                expected: '{"value":"é"}\n{"value":"one\\ntwo"}\n',
            },
        ])('puts exact JSONL bytes for $rows', async ({ rows, expected }) => {
            const send = vi
                .spyOn(S3.prototype, 'send')
                .mockImplementation(async () => ({}));
            const upload = vi.spyOn(Upload.prototype, 'done');
            const client = new S3ResultsFileStorageClient({ lightdashConfig });
            const stream = client.createUploadStream(
                'folder/out.jsonl',
                jsonl,
                'report.jsonl',
            );

            await stream.write(rows);
            expect(send).not.toHaveBeenCalled();
            await Promise.all([stream.close(), stream.close()]);

            expect(upload).not.toHaveBeenCalled();
            expect(send).toHaveBeenCalledExactlyOnceWith(
                expect.any(PutObjectCommand),
            );
            expect(send.mock.calls[0][0]).toMatchObject({
                input: {
                    Bucket: 'results',
                    Key: 'folder/out.jsonl',
                    Body: Buffer.from(expected),
                    ContentType: 'application/jsonl',
                    ContentDisposition: `attachment; filename="report.jsonl"; filename*=UTF-8''report.jsonl`,
                },
            });
        });

        it('puts raw stream bytes at exactly 5 MiB after the input ends', async () => {
            const send = vi
                .spyOn(S3.prototype, 'send')
                .mockImplementation(async () => ({}));
            const upload = vi.spyOn(Upload.prototype, 'done');
            const client = new S3ResultsFileStorageClient({ lightdashConfig });
            const stream = client.createUploadStream('raw.csv', {
                contentType: 'text/csv',
            });
            const bytes = Buffer.alloc(partSize, 'a');

            await pipeline(Readable.from([bytes]), stream.writeStream);
            expect(send).not.toHaveBeenCalled();
            await stream.close();

            expect(upload).not.toHaveBeenCalled();
            expect(send).toHaveBeenCalledExactlyOnceWith(
                expect.any(PutObjectCommand),
            );
            const [[command]] = send.mock.calls;
            expect(command).toMatchObject({
                input: { Key: 'raw.csv', ContentType: 'text/csv' },
            });
            expect(
                command instanceof PutObjectCommand &&
                    Buffer.isBuffer(command.input.Body) &&
                    bytes.equals(command.input.Body),
            ).toBe(true);
        });

        it('starts multipart on overflow and preserves buffered and subsequent bytes', async () => {
            const parts: unknown[] = [];
            const firstPart = Promise.withResolvers<void>();
            const send = vi
                .spyOn(S3.prototype, 'send')
                .mockImplementation(async (command) => {
                    if (command instanceof CreateMultipartUploadCommand) {
                        return { UploadId: 'upload' };
                    }
                    if (command instanceof UploadPartCommand) {
                        parts[(command.input.PartNumber ?? 0) - 1] =
                            command.input.Body;
                        firstPart.resolve();
                        return { ETag: 'part' };
                    }
                    return {};
                });
            const upload = vi.spyOn(Upload.prototype, 'done');
            const client = new S3ResultsFileStorageClient({ lightdashConfig });
            const stream = client.createUploadStream('out.jsonl', jsonl);
            const value = `a${'é'.repeat(partSize / 2 - 7)}`;

            await stream.write([{ value }]);
            expect(upload).not.toHaveBeenCalled();
            await stream.write([{ value: 'tail' }]);
            expect(upload).toHaveBeenCalledOnce();
            await firstPart.promise;
            await stream.write([{ value: 'last' }]);
            await stream.close();

            expect(parts).toHaveLength(2);
            expect(
                Buffer.isBuffer(parts[0]) &&
                    parts[0].equals(Buffer.from(`{"value":"${value}"}\n`)),
            ).toBe(true);
            expect(parts[1]).toEqual(
                Buffer.from('{"value":"tail"}\n{"value":"last"}\n'),
            );
            expect(send).toHaveBeenLastCalledWith(
                expect.any(CompleteMultipartUploadCommand),
            );
            expect(send).not.toHaveBeenCalledWith(expect.any(PutObjectCommand));
        });

        it('backpressures raw input while S3 parts are pending', async () => {
            const pendingParts = Promise.withResolvers<{ ETag: string }>();
            const partsQueued = Promise.withResolvers<void>();
            let partsStarted = 0;
            vi.spyOn(S3.prototype, 'send').mockImplementation(
                async (command) => {
                    if (command instanceof CreateMultipartUploadCommand) {
                        return { UploadId: 'upload' };
                    }
                    if (command instanceof UploadPartCommand) {
                        partsStarted += 1;
                        if (partsStarted === 4) partsQueued.resolve();
                        return pendingParts.promise;
                    }
                    return {};
                },
            );

            const client = new S3ResultsFileStorageClient({ lightdashConfig });
            const stream = client.createUploadStream('raw.csv', {
                contentType: 'text/csv',
            });
            const totalParts = 16;
            const chunk = Buffer.alloc(partSize, 'x');
            let chunksRead = 0;
            function* input() {
                for (let i = 0; i < totalParts; i += 1) {
                    chunksRead += 1;
                    yield chunk;
                }
            }

            const writing = pipeline(
                Readable.from(input()),
                stream.writeStream,
            );
            try {
                await partsQueued.promise;
                await setImmediate();
                expect(chunksRead).toBeLessThan(totalParts);
                expect(stream.writeStream.writableNeedDrain).toBe(true);
            } finally {
                pendingParts.resolve({ ETag: 'part' });
                await writing;
                await stream.close();
            }
            expect(partsStarted).toBe(totalParts);
        });

        it('does not put buffered raw bytes after the input is destroyed', async () => {
            const send = vi
                .spyOn(S3.prototype, 'send')
                .mockImplementation(async () => ({}));
            const client = new S3ResultsFileStorageClient({ lightdashConfig });
            const stream = client.createUploadStream('raw.csv', {
                contentType: 'text/csv',
            });
            stream.writeStream.write('incomplete');
            stream.writeStream.destroy();

            await expect(stream.close()).rejects.toMatchObject({
                code: 'ERR_STREAM_PREMATURE_CLOSE',
            });
            expect(send).not.toHaveBeenCalled();
        });
    });

    describe('getFirstLine', () => {
        it('closes the HTTP response behind a checksum-wrapped body after reading the first line', async () => {
            // More than one line and no end, like a large results file
            // served by AWS S3 with a checksum header
            const response = new PassThrough();
            const body = new ChecksumStreamStandIn(response);
            response.write('{"first":true}\n{"second":true}\n');
            vi.spyOn(S3.prototype, 'send').mockImplementation(async () => ({
                Body: body,
            }));
            const client = new S3ResultsFileStorageClient({ lightdashConfig });

            const firstLine = await client.getFirstLine('query-results');

            expect(firstLine).toEqual('{"first":true}');
            expect(response.destroyed).toBe(true);
        });
    });
});
