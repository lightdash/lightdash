import { NoSuchKey, NotFound } from '@aws-sdk/client-s3';
import { MissingConfigError } from '@lightdash/common';
import { createReadStream, createWriteStream } from 'fs';
import { stat } from 'fs/promises';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { type LightdashConfig } from '../../config/parseConfig';
import { type StorageObjectBucket } from '../../services/QuerySourceService/live/storage/object';
import { S3BaseClient } from './S3BaseClient';

/**
 * Storage sources' objects in the results bucket (`RESULTS_S3_*`, else the
 * main `S3_*` bucket), under `live-sources/`.
 */
export class S3StorageObjectBucket
    extends S3BaseClient
    implements StorageObjectBucket
{
    private readonly bucket: string | undefined;

    constructor(s3Config: LightdashConfig['results']['s3']) {
        super(s3Config);
        this.bucket = s3Config?.bucket;
    }

    private client() {
        if (!this.s3 || !this.bucket) {
            throw new MissingConfigError(
                'Storage sources need the results bucket (RESULTS_S3_* or S3_*)',
            );
        }
        return { s3: this.s3, bucket: this.bucket };
    }

    upload: StorageObjectBucket['upload'] = async (key, path) => {
        const { s3, bucket } = this.client();
        const { size } = await stat(path);
        await s3.putObject({
            Bucket: bucket,
            Key: key,
            Body: createReadStream(path),
            ContentLength: size,
            ContentType: 'application/vnd.apache.parquet',
        });
    };

    download: StorageObjectBucket['download'] = async (key, path) => {
        const { s3, bucket } = this.client();
        try {
            const object = await s3.getObject({ Bucket: bucket, Key: key });
            if (!(object.Body instanceof Readable)) return false;
            await pipeline(object.Body, createWriteStream(path));
            return true;
        } catch (error) {
            if (error instanceof NoSuchKey || error instanceof NotFound) {
                return false;
            }
            throw error;
        }
    };

    remove: StorageObjectBucket['remove'] = async (keys) => {
        const { s3, bucket } = this.client();
        // S3 deletes at most 1,000 keys a call
        for (let start = 0; start < keys.length; start += 1000) {
            // eslint-disable-next-line no-await-in-loop
            await s3.deleteObjects({
                Bucket: bucket,
                Delete: {
                    Objects: keys
                        .slice(start, start + 1000)
                        .map((Key) => ({ Key })),
                    Quiet: true,
                },
            });
        }
    };

    removePrefix: StorageObjectBucket['removePrefix'] = async (prefix) => {
        const { s3, bucket } = this.client();
        let token: string | undefined;
        do {
            // Pages follow each other's continuation token
            // eslint-disable-next-line no-await-in-loop
            const page = await s3.listObjectsV2({
                Bucket: bucket,
                Prefix: prefix,
                ContinuationToken: token,
            });
            const keys = (page.Contents ?? []).flatMap(({ Key }) =>
                Key ? [Key] : [],
            );
            // eslint-disable-next-line no-await-in-loop
            await this.remove(keys);
            token = page.IsTruncated ? page.NextContinuationToken : undefined;
        } while (token);
    };
}
