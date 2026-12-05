import {
    GetObjectCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    S3Client,
    S3ServiceException,
    type S3ClientConfig,
} from '@aws-sdk/client-s3';
import {
    ParameterError,
    type ApiConnectorType,
    type ApiSourceOf,
} from '@lightdash/common';
import {
    type StorageClient,
    type StorageItem,
    type StorageSystem,
} from '../../sdk';

type S3Settings = ApiSourceOf<ApiConnectorType.AMAZON_S3>;

const PAGE_SIZE = 200;

/** The last segment of a key or prefix: `finance/2026/` → `2026`. */
const toName = (key: string) => key.replace(/\/$/, '').split('/').at(-1) ?? key;

/** The folder a key or prefix sits in, or null at the source's root. */
const toParentId = (key: string, root: string): string | null => {
    const parent = key.replace(/\/$/, '').split('/').slice(0, -1).join('/');
    const prefix = parent ? `${parent}/` : '';
    return prefix.length <= root.length ? null : prefix;
};

/** An object's ETag without its quotes: changes whenever its bytes do. */
const toVersion = (etag: string | undefined) =>
    etag ? etag.replaceAll('"', '') : null;

const isNotFound = (error: unknown) =>
    error instanceof S3ServiceException &&
    (error.name === 'NotFound' ||
        error.name === 'NoSuchKey' ||
        error.$metadata.httpStatusCode === 404);

const toS3Error = (error: unknown): never => {
    if (error instanceof S3ServiceException) {
        const status = error.$metadata.httpStatusCode;
        throw new ParameterError(
            status === 403
                ? 'Amazon S3 refused the access key: it needs s3:ListBucket and s3:GetObject on the bucket'
                : `Amazon S3 answered ${error.name}${status ? ` (status ${status})` : ''}`,
        );
    }
    throw error;
};

/**
 * A client over one bucket, seeing only keys under the source's prefix.
 * `/`-delimited prefixes are folders; a key is a file's id.
 */
export const createS3StorageClient = ({
    settings,
    secretAccessKey,
    requestHandler,
    maxFileBytes = Number.POSITIVE_INFINITY,
}: {
    settings: S3Settings;
    secretAccessKey: string;
    requestHandler?: S3ClientConfig['requestHandler'];
    /** Largest file downloaded; a bigger one is refused mid-stream. */
    maxFileBytes?: number;
}): StorageClient => {
    const root = settings.prefix ?? '';
    const s3 = new S3Client({
        region: settings.region,
        ...(settings.endpoint && { endpoint: settings.endpoint }),
        // One host for every bucket, so the pinned agent reaches it
        forcePathStyle: true,
        credentials: {
            accessKeyId: settings.accessKeyId,
            secretAccessKey,
        },
        ...(requestHandler && { requestHandler }),
    });
    const isInside = (key: string) => key.startsWith(root);
    return {
        browse: async ({ parentId, cursor }) => {
            const prefix = parentId ?? root;
            if (!isInside(prefix) || (!prefix.endsWith('/') && prefix !== '')) {
                return { items: [], cursor: null };
            }
            const page = await s3
                .send(
                    new ListObjectsV2Command({
                        Bucket: settings.bucket,
                        Prefix: prefix,
                        Delimiter: '/',
                        MaxKeys: PAGE_SIZE,
                        ...(cursor && { ContinuationToken: cursor }),
                    }),
                )
                .catch(toS3Error);
            const folders = (page.CommonPrefixes ?? []).flatMap(
                ({ Prefix }): StorageItem[] =>
                    Prefix
                        ? [
                              {
                                  id: Prefix,
                                  name: toName(Prefix),
                                  kind: 'folder',
                                  parentId: toParentId(Prefix, root),
                              },
                          ]
                        : [],
            );
            const files = (page.Contents ?? []).flatMap(
                ({ Key, Size }): StorageItem[] =>
                    // A folder made in the console is an empty key ending in /
                    Key && !Key.endsWith('/')
                        ? [
                              {
                                  id: Key,
                                  name: toName(Key),
                                  kind: 'file',
                                  parentId: toParentId(Key, root),
                                  ...(Size !== undefined && { size: Size }),
                              },
                          ]
                        : [],
            );
            return {
                items: [...folders, ...files],
                cursor: page.NextContinuationToken ?? null,
            };
        },
        version: async (objectId) => {
            if (!isInside(objectId) || objectId.endsWith('/')) return null;
            try {
                const head = await s3.send(
                    new HeadObjectCommand({
                        Bucket: settings.bucket,
                        Key: objectId,
                    }),
                );
                const version = toVersion(head.ETag);
                return version
                    ? {
                          id: objectId,
                          name: toName(objectId),
                          kind: 'file',
                          parentId: toParentId(objectId, root),
                          version,
                          ...(head.ContentType && {
                              mimeType: head.ContentType,
                          }),
                          ...(head.ContentLength !== undefined && {
                              size: head.ContentLength,
                          }),
                      }
                    : null;
            } catch (error) {
                if (isNotFound(error)) return null;
                return toS3Error(error);
            }
        },
        download: async (file) => {
            const object = await s3
                .send(
                    new GetObjectCommand({
                        Bucket: settings.bucket,
                        Key: file.id,
                        // The version the copy is of, never a newer one
                        IfMatch: `"${file.version}"`,
                    }),
                )
                .catch(toS3Error);
            if (!object.Body) {
                throw new ParameterError(
                    `Amazon S3 returned no file for ${file.name}`,
                );
            }
            const tooLarge = () =>
                new ParameterError(
                    `${file.name} is larger than ${Math.floor(maxFileBytes / (1024 * 1024))} MB`,
                );
            if ((object.ContentLength ?? 0) > maxFileBytes) throw tooLarge();
            // The endpoint's length can't be trusted: count while reading
            const chunks: Buffer[] = [];
            let bytes = 0;
            for await (const chunk of object.Body as AsyncIterable<Uint8Array>) {
                bytes += chunk.length;
                if (bytes > maxFileBytes) {
                    (object.Body as { destroy?: () => void }).destroy?.();
                    throw tooLarge();
                }
                chunks.push(Buffer.from(chunk));
            }
            return Buffer.concat(chunks);
        },
    };
};

/**
 * Amazon S3 and S3-compatible services through the AWS SDK, signed with
 * the source's access key. The SDK makes its own requests, so it gets the
 * secret and a vetted https agent from the service.
 */
export const amazonS3System: StorageSystem<ApiConnectorType.AMAZON_S3> = {
    connect: ({ settings, runtime }) => {
        const host = runtime.storageHost;
        if (!host) {
            throw new ParameterError(
                'Amazon S3 sources need the storage host to reach the bucket',
            );
        }
        const endpoint =
            settings.endpoint ?? `https://s3.${settings.region}.amazonaws.com`;
        let client: Promise<StorageClient> | undefined;
        const connect = () => {
            client ??= Promise.all([
                host.readSecret(),
                host.httpsAgent(endpoint),
            ]).then(([secretAccessKey, httpsAgent]) => {
                if (!secretAccessKey) {
                    throw new ParameterError(
                        'The Amazon S3 source is missing its secret access key',
                    );
                }
                return createS3StorageClient({
                    settings,
                    secretAccessKey,
                    // The SDK makes its own requests: they get the source's
                    // timeout, as its HTTP calls do
                    requestHandler: {
                        httpsAgent,
                        connectionTimeout: host.timeoutMs,
                        requestTimeout: host.timeoutMs,
                    },
                    maxFileBytes: host.maxFileBytes,
                });
            });
            return client;
        };
        return {
            browse: async (args) => (await connect()).browse(args),
            version: async (objectId) => (await connect()).version(objectId),
            download: async (file) => (await connect()).download(file),
        };
    },
};
