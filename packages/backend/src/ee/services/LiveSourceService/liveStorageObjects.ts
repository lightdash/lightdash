import { tmpdir } from 'os';
import { join } from 'path';
import { S3StorageObjectBucket } from '../../../clients/Aws/S3StorageObjectBucket';
import { type LightdashConfig } from '../../../config/parseConfig';
import Logger from '../../../logging/logger';
import {
    createProcessLock,
    createStorageObjects,
    type StorageObjects,
} from '../../../services/QuerySourceService/live/storage/object';
import { type LiveSourceObjectModel } from '../../models/LiveSourceObjectModel';

/**
 * Storage sources' objects: recorded in Postgres, kept in the results
 * bucket, written by one caller at a time on any instance, and cached on
 * this instance while queries read them. Objects of superseded versions are
 * deleted after each new version is written.
 */
export const createLiveStorageObjects = ({
    model,
    lightdashConfig,
}: {
    model: LiveSourceObjectModel;
    lightdashConfig: Pick<LightdashConfig, 'results' | 'liveSources'>;
}): StorageObjects => {
    const processLock = createProcessLock();
    const { storage } = lightdashConfig.liveSources;
    const objects: StorageObjects = createStorageObjects({
        store: model,
        bucket: new S3StorageObjectBucket(lightdashConfig.results.s3),
        // Waits in this process first, so one instance holds one database
        // connection per file version at most
        lock: (key, use) => processLock(key, () => model.lock(key, use)),
        limits: {
            maxFileBytes: storage.maxFileSizeBytes,
            maxRows: storage.maxRows,
            maxOrganizationBytes: storage.maxOrganizationBytes,
        },
        directory: join(tmpdir(), 'lightdash-live-storage'),
        onWritten: () => {
            objects.cleanUp().catch((error) => {
                Logger.warn('Could not delete superseded storage objects', {
                    error: error instanceof Error ? error.message : error,
                });
            });
        },
    });
    return objects;
};
