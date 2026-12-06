import { tmpdir } from 'os';
import { join } from 'path';
import { S3StorageCopyBucket } from '../../../clients/Aws/S3StorageCopyBucket';
import { type LightdashConfig } from '../../../config/parseConfig';
import Logger from '../../../logging/logger';
import {
    createProcessLock,
    createStorageCopies,
    type StorageCopies,
} from '../../../services/QuerySourceService/live/storage/copy';
import { type LiveSourceStorageCopyModel } from '../../models/LiveSourceStorageCopyModel';

/**
 * Storage sources' copies: recorded in Postgres, kept in the results
 * bucket, written by one caller at a time on any instance, and cached on
 * this instance while queries read them. Copies of superseded versions are
 * deleted after each new version is written.
 */
export const createLiveStorageCopies = ({
    model,
    lightdashConfig,
}: {
    model: LiveSourceStorageCopyModel;
    lightdashConfig: Pick<LightdashConfig, 'results' | 'liveSources'>;
}): StorageCopies => {
    const processLock = createProcessLock();
    const { storage } = lightdashConfig.liveSources;
    const copies: StorageCopies = createStorageCopies({
        store: model,
        bucket: new S3StorageCopyBucket(lightdashConfig.results.s3),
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
            copies.cleanUp().catch((error) => {
                Logger.warn('Could not delete superseded storage copies', {
                    error: error instanceof Error ? error.message : error,
                });
            });
        },
    });
    return copies;
};
