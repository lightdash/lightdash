import {
    DeleteObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import {
    getErrorMessage,
    MissingConfigError,
    ResultsExpiredError,
    WarehouseResults,
} from '@lightdash/common';
import fs from 'fs';
import { PassThrough, Readable, Writable } from 'stream';
import { finished } from 'stream/promises';
import Logger from '../../logging/logger';
import { createContentDispositionHeader } from '../../utils/FileDownloadUtils/FileDownloadUtils';
import { createJsonlWriter } from '../../utils/streamUtils';
import {
    S3CacheClient,
    type S3CacheClientArguments,
} from '../Aws/S3CacheClient';
import { destroyS3Body } from '../Aws/s3Streams';
import { seedComposerResultStagingCache } from './ComposerResultStagingCache';

const UPLOAD_PART_SIZE = 5 * 1024 * 1024;

export class S3ResultsFileStorageClient extends S3CacheClient {
    private readonly s3ExpiresIn: number | undefined;

    constructor(args: S3CacheClientArguments) {
        super(args);

        const { lightdashConfig } = args;
        this.s3ExpiresIn = lightdashConfig.s3?.expirationTime;
    }

    static sanitizeFileExtension(
        fileName: string,
        fileExtension: string = 'jsonl',
    ) {
        const hasExtension = fileName
            .toLowerCase()
            .endsWith(`.${fileExtension.toLowerCase()}`);
        return hasExtension ? fileName : `${fileName}.${fileExtension}`;
    }

    get isEnabled() {
        return !!this.configuration && !!this.s3;
    }

    createUploadStream(
        fileName: string,
        opts: {
            contentType: string;
        },
        attachmentDownloadName?: string,
    ) {
        if (!this.configuration || !this.s3) {
            throw new MissingConfigError('S3 configuration is not set');
        }

        const { s3: client, configuration } = this;
        const { bucket } = configuration;
        const contentDisposition = createContentDispositionHeader(
            attachmentDownloadName || fileName,
        );

        Logger.debug(
            `Creating upload stream for ${bucket}/${fileName} with content disposition: ${contentDisposition} and contentType: ${opts.contentType}`,
        );

        const params = {
            Bucket: bucket,
            Key: fileName,
            ContentType: opts.contentType,
            ContentDisposition: contentDisposition,
        };
        const chunks: Buffer[] = [];
        let bufferedBytes = 0;
        let multipart: {
            body: PassThrough;
            done: ReturnType<Upload['done']>;
        } | null = null;
        const writeStream: Writable = new Writable({
            highWaterMark: UPLOAD_PART_SIZE,
            write(chunk: Buffer, _encoding, callback) {
                if (multipart) {
                    multipart.body.write(chunk, callback);
                    return;
                }
                if (bufferedBytes + chunk.length <= UPLOAD_PART_SIZE) {
                    if (chunk.length > 0) chunks.push(chunk);
                    bufferedBytes += chunk.length;
                    callback();
                    return;
                }

                const body = new PassThrough({
                    highWaterMark: 16 * 1024 * 1024,
                });
                const upload = new Upload({
                    client,
                    params: { ...params, Body: body },
                    partSize: UPLOAD_PART_SIZE,
                });
                const done = upload.done();
                multipart = { body, done };
                void done.catch((error: Error) => writeStream.destroy(error));

                // The buffered prefix fits in the fresh PassThrough's high water mark.
                for (const bufferedChunk of chunks) body.write(bufferedChunk);
                chunks.length = 0;
                body.write(chunk, callback);
            },
            destroy(error, callback) {
                if (!writeStream.writableFinished) {
                    chunks.length = 0;
                    multipart?.body.destroy();
                }
                callback(error);
            },
        });
        const writesFinished = finished(writeStream, { cleanup: true });
        void writesFinished.catch(() => {});

        const finalize = async () => {
            try {
                if (!writeStream.destroyed) writeStream.end();
                await writesFinished;
                if (multipart) {
                    multipart.body.end();
                    await multipart.done;
                } else {
                    const body = Buffer.concat(chunks, bufferedBytes);
                    chunks.length = 0;
                    await client.send(
                        new PutObjectCommand({ ...params, Body: body }),
                    );
                    if (
                        opts.contentType === 'application/jsonl' &&
                        fileName.endsWith('.jsonl')
                    ) {
                        seedComposerResultStagingCache(this, fileName, body);
                    }
                }
                Logger.debug(
                    `Successfully closed upload stream to ${bucket}/${fileName}`,
                );
            } catch (error) {
                Logger.error(
                    `Error closing upload stream to ${bucket}/${fileName}: ${getErrorMessage(error)}`,
                );
                Logger.debug(`Full error: ${JSON.stringify(error)}`);
                throw error;
            }
        };
        let closePromise: Promise<void> | undefined;
        const close = () => (closePromise ??= finalize());

        const writeRows = createJsonlWriter(writeStream);
        const write = async (rows: WarehouseResults['rows']): Promise<void> => {
            try {
                await writeRows(rows);
            } catch (error) {
                Logger.error(
                    `Failed to write rows to fileName ${fileName}: ${getErrorMessage(
                        error,
                    )}`,
                );
                throw error;
            }
        };

        return { write, close, writeStream };
    }

    async getFileSize(
        cacheKey: string,
        fileExtension = 'jsonl',
    ): Promise<number | null> {
        if (!this.configuration || !this.s3) {
            return null;
        }

        try {
            const key = S3ResultsFileStorageClient.sanitizeFileExtension(
                cacheKey,
                fileExtension,
            );
            const response = await this.s3.send(
                new HeadObjectCommand({
                    Bucket: this.configuration.bucket,
                    Key: key,
                }),
            );
            return response.ContentLength ?? null;
        } catch (error) {
            Logger.warn(
                `Failed to get file size for ${cacheKey}: ${getErrorMessage(
                    error,
                )}`,
            );
            return null;
        }
    }

    async deleteFile(key: string): Promise<void> {
        if (!this.configuration || !this.s3) {
            throw new MissingConfigError('S3 configuration is not set');
        }
        await this.s3.send(
            new DeleteObjectCommand({
                Bucket: this.configuration.bucket,
                Key: key,
            }),
        );
    }

    async getDownloadStream(
        cacheKey: string,
        fileExtension = 'jsonl',
    ): Promise<Readable> {
        const results = await this.getResults(cacheKey, fileExtension);
        if (!results.Body) {
            throw new ResultsExpiredError();
        }

        return results.Body as Readable;
    }

    /**
     * Get the first line of a JSONL file from S3
     * Useful for extracting column order from query results
     */
    async getFirstLine(
        cacheKey: string,
        fileExtension = 'jsonl',
    ): Promise<string | null> {
        try {
            const stream = await this.getDownloadStream(
                cacheKey,
                fileExtension,
            );
            // eslint-disable-next-line @typescript-eslint/return-await
            return await new Promise((resolve, reject) => {
                let buffer = '';
                const onData = (chunk: Buffer) => {
                    buffer += chunk.toString();
                    const newlineIndex = buffer.indexOf('\n');
                    if (newlineIndex !== -1) {
                        destroyS3Body(stream); // Stop reading after first line
                        resolve(buffer.slice(0, newlineIndex));
                    }
                };
                stream.on('data', onData);
                stream.on('end', () => resolve(buffer || null));
                stream.on('error', reject);
            });
        } catch (error) {
            Logger.warn(
                `Failed to get first line from ${cacheKey}: ${getErrorMessage(
                    error,
                )}`,
            );
            return null;
        }
    }

    async getFileUrl(cacheKey: string, fileExtension = 'jsonl') {
        if (!this.configuration || !this.s3 || !this.urlSigner) {
            throw new MissingConfigError('S3 configuration is not set');
        }

        const key = S3ResultsFileStorageClient.sanitizeFileExtension(
            cacheKey,
            fileExtension,
        );

        // Get the S3 URL
        const url = await this.urlSigner.getSignedDownloadUrl(
            this.configuration.bucket,
            key,
            this.s3ExpiresIn,
        );

        return url;
    }

    /**
     * Upload a file directly to S3 from a local file path
     * Useful for uploading pre-generated files like Excel files
     */
    async uploadFile(
        fileName: string,
        filePath: string,
        options: {
            contentType: string;
            attachmentDownloadName?: string;
        },
    ): Promise<string> {
        if (!this.configuration || !this.s3) {
            throw new MissingConfigError('S3 configuration is not set');
        }

        const fileStream = fs.createReadStream(filePath);

        const upload = new Upload({
            client: this.s3,
            params: {
                Bucket: this.configuration.bucket,
                Key: fileName,
                Body: fileStream,
                ContentType: options.contentType,
                ContentDisposition: createContentDispositionHeader(
                    options.attachmentDownloadName || fileName,
                ),
            },
        });

        try {
            await upload.done();
            Logger.debug(
                `Successfully uploaded file to ${this.configuration.bucket}/${fileName}`,
            );

            // Determine file extension for URL generation
            const fileExtension =
                fileName.toLowerCase().split('.').pop() || 'xlsx';
            return await this.getFileUrl(fileName, fileExtension);
        } catch (error) {
            Logger.error(
                `Failed to upload file to ${
                    this.configuration.bucket
                }/${fileName}: ${getErrorMessage(error)}`,
            );
            throw error;
        }
    }
}
