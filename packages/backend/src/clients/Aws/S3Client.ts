import {
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    NoSuchKey,
    NotFound,
    S3,
    S3ServiceException,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import {
    DownloadFileType,
    getErrorMessage,
    MissingConfigError,
    NotFoundError,
    S3Error,
    type WarehouseResults,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { ReadStream } from 'fs';
import { PassThrough, Readable } from 'stream';
import { type LightdashConfig, type S3Config } from '../../config/parseConfig';
import Logger from '../../logging/logger';
import {
    getStorageAuditContext,
    recordStoredObject,
    recordStoredObjectLink,
} from '../../logging/storageAudit';
import { createContentDispositionHeader } from '../../utils/FileDownloadUtils/FileDownloadUtils';
import { writeWithBackpressure } from '../../utils/streamUtils';
import {
    type FileStorageClient,
    type FileStreamResult,
} from '../FileStorage/FileStorageClient';
import getContentTypeFromFileType from './getContentTypeFromFileType';
import { DEFAULT_EXPIRES_IN_SECONDS } from './ObjectUrlSigner';
import { S3BaseClient } from './S3BaseClient';

type S3ClientArguments = {
    lightdashConfig: LightdashConfig;
    s3Config?: S3Config;
};

// NoSuchBucket is also a 404, so the status code alone cannot tell them apart.
const isMissingObjectError = (error: unknown): boolean =>
    error instanceof NoSuchKey ||
    error instanceof NotFound ||
    (error instanceof S3ServiceException &&
        (error.name === 'NoSuchKey' || error.name === 'NotFound'));

export class S3Client extends S3BaseClient implements FileStorageClient {
    lightdashConfig: LightdashConfig;

    private readonly s3Config: S3Config | undefined;

    constructor({
        lightdashConfig,
        s3Config = lightdashConfig.s3,
    }: S3ClientArguments) {
        super(s3Config);
        this.lightdashConfig = lightdashConfig;
        this.s3Config = s3Config;
    }

    get signedLinkLifetimeSeconds(): number {
        return this.s3Config?.expirationTime ?? DEFAULT_EXPIRES_IN_SECONDS;
    }

    getObjectLocation(objectKey: string) {
        return this.s3Config?.bucket
            ? { bucket: this.s3Config.bucket, objectKey }
            : undefined;
    }

    async getStoredObjectMetadata(objectKey: string) {
        const location = this.getObjectLocation(objectKey);
        if (!location || !this.s3) return undefined;

        const metadata = await this.s3.send(
            new HeadObjectCommand({
                Bucket: location.bucket,
                Key: objectKey,
            }),
        );
        return {
            ...location,
            contentType: metadata.ContentType ?? null,
            sizeBytes: metadata.ContentLength ?? null,
        };
    }

    private async uploadFile(
        fileId: string,
        file: Buffer | string | ReadStream,
        fileOpts: { contentType: string; attachmentDownloadName?: string },
        urlOptions?: { expiresIn: number },
    ): Promise<string> {
        if (
            !this.s3Config?.bucket ||
            this.s3 === undefined ||
            this.urlSigner === undefined
        ) {
            throw new MissingConfigError(
                "Missing S3 bucket configuration, can't upload files",
            );
        }
        const upload = new Upload({
            client: this.s3,
            params: {
                Bucket: this.s3Config.bucket,
                Key: fileId,
                Body: file,
                ContentType: fileOpts.contentType,
                ContentDisposition: createContentDispositionHeader(
                    fileOpts.attachmentDownloadName || fileId,
                ),
            },
        });
        try {
            await upload.done();
            const location = {
                bucket: this.s3Config.bucket,
                objectKey: fileId,
            };
            if (getStorageAuditContext()) {
                const sizeBytes =
                    file instanceof ReadStream
                        ? file.bytesRead
                        : Buffer.byteLength(file);
                recordStoredObject({
                    ...location,
                    contentType: fileOpts.contentType,
                    sizeBytes,
                });
            }
            return await this.getFileUrl(fileId, urlOptions?.expiresIn);
        } catch (error) {
            if (error instanceof S3ServiceException) {
                Logger.error(
                    `Failed to upload file to s3 with endpoint: ${
                        this.s3Config.endpoint ?? 'no endpoint'
                    }. ${error.name} - ${error.message}`,
                );
            } else {
                Logger.error(
                    `Failed to upload file to s3 with endpoint: ${
                        this.s3Config.endpoint ?? 'no endpoint'
                    }. ${getErrorMessage(error)}`,
                );
            }

            Sentry.captureException(
                new S3Error(
                    `Failed to upload file to s3 with endpoint: ${
                        this.s3Config.endpoint ?? 'no endpoint'
                    }. ${getErrorMessage(error)}`,
                    {
                        fileId,
                    },
                ),
            );

            throw error;
        }
    }

    async uploadPdf(
        pdf: Buffer,
        id: string,
    ): Promise<{
        fileName: string;
        url: string;
    }> {
        const fileName = `${id}.pdf`;
        const url = await this.uploadFile(fileName, pdf, {
            contentType: 'application/pdf',
        });
        return { fileName, url };
    }

    async uploadTxt(
        txt: Buffer,
        id: string,
        expiresIn?: number,
    ): Promise<string> {
        return this.uploadFile(
            `${id}.txt`,
            txt,
            { contentType: 'text/plain' },
            expiresIn ? { expiresIn } : undefined,
        );
    }

    async uploadImage(
        image: Buffer,
        imageId: string,
        expiresIn?: number,
    ): Promise<string> {
        return this.uploadFile(
            `${imageId}.png`,
            image,
            {
                contentType: 'image/png',
            },
            expiresIn ? { expiresIn } : undefined,
        );
    }

    async uploadCsv(
        csv: string,
        csvName: string,
        attachmentDownloadName?: string,
    ): Promise<string> {
        return this.uploadFile(csvName, csv, {
            contentType: 'text/csv',
            attachmentDownloadName,
        });
    }

    async uploadZip(
        zip: ReadStream,
        zipName: string,
        attachmentDownloadName?: string,
    ): Promise<string> {
        return this.uploadFile(zipName, zip, {
            contentType: 'application/zip',
            attachmentDownloadName,
        });
    }

    async uploadExcel(
        excel: ReadStream,
        excelName: string,
        attachmentDownloadName?: string,
    ): Promise<string> {
        return this.uploadFile(excelName, excel, {
            contentType: getContentTypeFromFileType(DownloadFileType.XLSX),
            attachmentDownloadName,
        });
    }

    /*
    This method streams the results into an s3 object
    It returns a function to call when the streaming ends,then it returns the signed url of the object uploaded
    */
    async streamResults(
        buffer: PassThrough,
        fileId: string,
    ): Promise<() => Promise<string>> {
        if (!this.s3Config?.bucket || this.s3 === undefined) {
            throw new MissingConfigError(
                "Missing S3 bucket configuration, can't upload files",
            );
        }
        const upload = new Upload({
            client: this.s3,
            params: {
                Bucket: this.s3Config.bucket,
                Key: fileId,
                Body: buffer,
                ContentType: `application/jsonl`,
                ContentDisposition: createContentDispositionHeader(fileId),
            },
        });

        const onEnd = async () => {
            try {
                await upload.done();
                return fileId; // We don't need to return signed url, we will stream the file from the fileId
            } catch (error) {
                if (error instanceof S3ServiceException) {
                    Logger.error(
                        `Failed to stream results to S3 on upload: ${
                            this.s3Config?.endpoint ?? 'no endpoint'
                        }. ${error.name} - ${error.message}`,
                    );
                } else {
                    Logger.error(
                        `Failed to stream results to S3 on upload: ${
                            this.s3Config?.endpoint ?? 'no endpoint'
                        }. ${getErrorMessage(error)}`,
                    );
                }

                Sentry.captureException(
                    new S3Error(
                        `Failed to stream results to S3 on upload: ${
                            this.s3Config?.endpoint ?? 'no endpoint'
                        }. ${getErrorMessage(error)}`,
                        {
                            fileId,
                        },
                    ),
                );

                throw error;
            }
        };

        return onEnd;
    }

    async getFileStream(
        fileId: string,
        options?: { abortSignal: AbortSignal },
    ): Promise<FileStreamResult> {
        const command = new GetObjectCommand({
            Bucket: this.s3Config?.bucket,
            Key: fileId,
        });

        try {
            const response = await this.s3?.send(command, options);
            if (response === undefined) {
                throw new S3Error('No response from S3', { fileId });
            }
            return {
                stream: response.Body as Readable,
                contentDisposition: response.ContentDisposition ?? null,
                sizeBytes: response.ContentLength ?? null,
            };
        } catch (error) {
            if (isMissingObjectError(error)) {
                throw new NotFoundError('File not found');
            }
            if (error instanceof S3Error) {
                Sentry.captureException(error);
                throw error;
            }
            if (error instanceof S3ServiceException) {
                Logger.error(
                    `Failed to fetch file from S3: ${error.name} - ${error.message}`,
                );
            } else {
                Logger.error(
                    `Failed to fetch file from S3: ${getErrorMessage(error)}`,
                );
            }

            Sentry.captureException(
                new S3Error(
                    `Failed to fetch file from S3: ${getErrorMessage(error)}`,
                    {
                        fileId,
                    },
                ),
            );

            throw error;
        }
    }

    createUploadStream(
        fileName: string,
        opts: {
            contentType: string;
            abortController?: AbortController;
        },
        attachmentDownloadName?: string,
    ) {
        if (!this.s3Config || !this.s3) {
            throw new MissingConfigError('S3 configuration is not set');
        }

        const audit = getStorageAuditContext();
        let sizeBytes = 0;
        const passThrough = new PassThrough({
            highWaterMark: 16 * 1024 * 1024,
            ...(audit && {
                transform(
                    chunk: Buffer,
                    _encoding: BufferEncoding,
                    callback: (error: null, chunk: Buffer) => void,
                ) {
                    sizeBytes += chunk.byteLength;
                    callback(null, chunk);
                },
            }),
        });

        const contentDisposition = createContentDispositionHeader(
            attachmentDownloadName || fileName,
        );

        Logger.debug(
            `Creating upload stream for ${this.s3Config.bucket}/${fileName} with content disposition: ${contentDisposition} and contentType: ${opts.contentType}`,
        );

        const upload = new Upload({
            client: this.s3,
            abortController: opts.abortController,
            params: {
                Bucket: this.s3Config.bucket,
                Key: fileName,
                Body: passThrough,
                ContentType: opts.contentType,
                ContentDisposition: contentDisposition,
            },
        });

        // Start the upload immediately so it begins consuming from the PassThrough.
        // Without this, the Upload won't read until done() is called, causing deadlock
        // when the PassThrough buffer fills up.
        const uploadPromise = upload.done();

        let isClosed = false;
        const close = async () => {
            if (!this.s3Config) {
                throw new MissingConfigError('S3 configuration is not set');
            }

            if (isClosed) return;
            isClosed = true;
            try {
                passThrough.end(); // signal EOF
                await uploadPromise; // wait for upload to finish
                if (audit && this.s3Config.bucket) {
                    recordStoredObject({
                        bucket: this.s3Config.bucket,
                        objectKey: fileName,
                        contentType: opts.contentType,
                        sizeBytes,
                    });
                }
                Logger.debug(
                    `Successfully closed upload stream to ${this.s3Config.bucket}/${fileName}`,
                );
            } catch (error) {
                Logger.error(
                    `Error closing upload stream to ${
                        this.s3Config.bucket
                    }/${fileName}: ${getErrorMessage(error)}`,
                );
                Logger.debug(`Full error: ${JSON.stringify(error)}`);
                throw error;
            }
        };

        const write = async (rows: WarehouseResults['rows']): Promise<void> => {
            try {
                for await (const row of rows) {
                    await writeWithBackpressure(
                        passThrough,
                        `${JSON.stringify(row)}\n`,
                    );
                }
            } catch (error) {
                Logger.error(
                    `Failed to write rows to fileName ${fileName}: ${getErrorMessage(
                        error,
                    )}`,
                );
                throw error;
            }
        };

        return { write, close, writeStream: passThrough };
    }

    /**
     * Get a pre-signed URL for a file in S3
     * @param fileName - Name of the file
     * @returns Pre-signed URL for downloading the file
     */
    async getFileUrl(fileName: string, expiresIn?: number) {
        if (
            !this.s3Config?.bucket ||
            this.s3 === undefined ||
            this.urlSigner === undefined
        ) {
            throw new MissingConfigError('S3 configuration is not set');
        }

        const url = await this.urlSigner.getSignedDownloadUrl(
            this.s3Config.bucket,
            fileName,
            expiresIn ?? this.s3Config.expirationTime,
        );

        recordStoredObjectLink(
            { bucket: this.s3Config.bucket, objectKey: fileName },
            expiresIn ?? this.signedLinkLifetimeSeconds,
        );
        return url;
    }

    async deleteFile(
        fileName: string,
        options?: { abortSignal: AbortSignal },
    ): Promise<void> {
        if (!this.s3Config?.bucket || this.s3 === undefined) {
            throw new MissingConfigError('S3 configuration is not set');
        }
        try {
            await this.s3.send(
                new DeleteObjectCommand({
                    Bucket: this.s3Config.bucket,
                    Key: fileName,
                }),
                options,
            );
        } catch (error) {
            // A missing object is a completed delete; a missing bucket is not.
            if (isMissingObjectError(error)) return;
            throw error;
        }
    }

    isEnabled(): boolean {
        return this.s3 !== undefined;
    }

    get expirationDays(): number | undefined {
        if (!this.isEnabled()) return undefined;
        const timeInSeconds = this.lightdashConfig.persistentDownloadUrls
            .enabled
            ? this.lightdashConfig.persistentDownloadUrls.expirationSeconds
            : this.s3Config?.expirationTime || 259200;
        return Math.floor(timeInSeconds / 60 / 60 / 24);
    }
}
