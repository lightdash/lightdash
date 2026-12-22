import { type WarehouseResults } from '@lightdash/common';
import { type ReadStream } from 'fs';
import { type PassThrough, type Readable } from 'stream';
import {
    type StorageObjectLocation,
    type StoredObject,
} from '../../logging/storageAudit';

/**
 * `contentDisposition` is the header stored on the object at upload time, which
 * carries the friendly download name. Null when the object has none.
 */
export type FileStreamResult = {
    stream: Readable;
    contentDisposition: string | null;
    sizeBytes?: number | null;
};

export interface FileStorageClient {
    readonly expirationDays: number | undefined;
    readonly signedLinkLifetimeSeconds?: number;
    getObjectLocation?(objectKey: string): StorageObjectLocation | undefined;
    getStoredObjectMetadata?(
        objectKey: string,
    ): Promise<StoredObject | undefined>;

    uploadPdf(
        pdf: Buffer,
        id: string,
    ): Promise<{ fileName: string; url: string }>;

    uploadTxt(txt: Buffer, id: string, expiresIn?: number): Promise<string>;

    uploadImage(
        image: Buffer,
        imageId: string,
        expiresIn?: number,
    ): Promise<string>;

    uploadCsv(
        csv: string,
        csvName: string,
        attachmentDownloadName?: string,
    ): Promise<string>;

    uploadZip(
        zip: ReadStream,
        zipName: string,
        attachmentDownloadName?: string,
    ): Promise<string>;

    uploadExcel(
        excel: ReadStream,
        excelName: string,
        attachmentDownloadName?: string,
    ): Promise<string>;

    streamResults(
        buffer: PassThrough,
        fileId: string,
    ): Promise<() => Promise<string>>;

    getFileStream(
        fileId: string,
        options?: { abortSignal: AbortSignal },
    ): Promise<FileStreamResult>;

    createUploadStream(
        fileName: string,
        opts: { contentType: string; abortController?: AbortController },
        attachmentDownloadName?: string,
    ): {
        write: (rows: WarehouseResults['rows']) => Promise<void>;
        close: () => Promise<void>;
        writeStream: PassThrough;
    };

    getFileUrl(fileName: string, expiresIn?: number): Promise<string>;

    deleteFile(
        fileName: string,
        options?: { abortSignal: AbortSignal },
    ): Promise<void>;

    isEnabled(): boolean;
}
