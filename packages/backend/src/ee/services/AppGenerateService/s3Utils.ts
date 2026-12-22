import {
    GetObjectCommand,
    S3Client,
    S3ServiceException,
} from '@aws-sdk/client-s3';
import { MissingConfigError } from '@lightdash/common';
import type { Readable } from 'stream';
import { createS3ClientFromConfig } from '../../../clients/Aws/S3BaseClient';
import { AppRuntimeConfigErrors } from '../../../config/appRuntimeAvailability';
import { type LightdashConfig } from '../../../config/parseConfig';

export type AppRuntimeS3 = { client: S3Client; bucket: string };

/** The bucket holding data app artifacts; throws when it is not configured. */
export const createAppRuntimeS3 = (
    lightdashConfig: Pick<LightdashConfig, 'appRuntime'>,
): AppRuntimeS3 => {
    const s3Config = lightdashConfig.appRuntime.s3;
    if (!s3Config) {
        throw new MissingConfigError(AppRuntimeConfigErrors.s3);
    }
    return {
        client: createS3ClientFromConfig(s3Config),
        bucket: s3Config.bucket,
    };
};

export const isObjectNotFound = (error: unknown): boolean =>
    error instanceof S3ServiceException &&
    error.$metadata.httpStatusCode === 404;

export type StoredObject = {
    body: Readable;
    contentType: string | null;
    sizeBytes: number | null;
};

/** An image ready to stream, with the type to serve it as. */
export type AppImage = StoredObject & { contentType: string };

/** Opens an object for streaming; null when it does not exist. */
export const openAppRuntimeObject = async (
    { client, bucket }: AppRuntimeS3,
    key: string,
): Promise<StoredObject | null> => {
    try {
        const response = await client.send(
            new GetObjectCommand({ Bucket: bucket, Key: key }),
        );
        return {
            body: response.Body as Readable,
            contentType: response.ContentType ?? null,
            sizeBytes: response.ContentLength ?? null,
        };
    } catch (error) {
        if (isObjectNotFound(error)) return null;
        throw error;
    }
};

export const readS3ObjectAsBuffer = async (
    s3Client: S3Client,
    bucket: string,
    key: string,
): Promise<Buffer> => {
    const response = await s3Client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    const body = response.Body;
    if (!body || typeof (body as NodeJS.ReadableStream).on !== 'function') {
        throw new Error(`Unexpected S3 response body type for key=${key}`);
    }
    const chunks: Uint8Array[] = [];
    for await (const chunk of body as AsyncIterable<Uint8Array>) {
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
};
