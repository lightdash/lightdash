import {
    AMAZON_S3_ACCESS_KEY_ID,
    AMAZON_S3_BUCKET,
    AMAZON_S3_ORIGIN,
    AMAZON_S3_REGION,
    ApiConnectorType,
    type ExternalConnectionApiSource,
} from '@lightdash/common';
import { type TokenLiveSourceForm } from './tokenLiveSource';

// bucket, region, access key id, folder and endpoint, one per line: the
// last two can be blank
const SEPARATOR = '\n';

type S3Target = {
    bucket: string;
    region: string;
    accessKeyId: string;
    prefix: string;
    endpoint: string;
};

const splitTarget = (target: string): S3Target => {
    const [
        bucket = '',
        region = '',
        accessKeyId = '',
        prefix = '',
        endpoint = '',
    ] = target.split(SEPARATOR);
    return { bucket, region, accessKeyId, prefix, endpoint };
};

const isPrefix = (value: string) => value === '' || /^[^/].*\/$/.test(value);
const isEndpoint = (value: string) => {
    if (value === '') return true;
    try {
        return new URL(value).protocol === 'https:';
    } catch {
        return false;
    }
};

// A pasted s3:// URL gives the bucket
const toBucket = (value: string) =>
    value.trim().match(/^s3:\/\/([^/]+)/)?.[1] ?? value.trim();

export const AMAZON_S3_TOKEN_FORM = {
    origin: AMAZON_S3_ORIGIN,
    account: {
        label: 'Bucket',
        description: 'Where the files are',
        placeholder: 'acme-finance',
        invalidMessage:
            'Enter the bucket, its region and the access key id; a folder ends in /, and an endpoint starts with https://',
        normalize: (value) => value.trim(),
        parts: {
            fields: [
                {
                    label: 'Bucket',
                    description: 'The bucket name, or an s3:// URL',
                    placeholder: 'acme-finance',
                    kind: 'text',
                    invalidMessage: 'Use the bucket name, like acme-finance',
                    clean: toBucket,
                    isValid: (value) => AMAZON_S3_BUCKET.test(value.trim()),
                },
                {
                    label: 'Region',
                    description: "The bucket's AWS region",
                    placeholder: 'eu-west-1',
                    kind: 'text',
                    invalidMessage: 'Use the region code, like eu-west-1',
                    clean: (value) => value.trim().toLowerCase(),
                    isValid: (value) => AMAZON_S3_REGION.test(value.trim()),
                },
                {
                    label: 'Access key ID',
                    description: 'The secret access key goes below',
                    placeholder: 'AKIA…',
                    kind: 'text',
                    invalidMessage: 'Use the access key id, like AKIA…',
                    clean: (value) => value.trim(),
                    isValid: (value) =>
                        AMAZON_S3_ACCESS_KEY_ID.test(value.trim()),
                },
                {
                    label: 'Folder (optional)',
                    description: 'Only files under it are offered',
                    placeholder: 'finance/',
                    kind: 'text',
                    invalidMessage: 'A folder ends in /, like finance/',
                    clean: (value) => value.trim().replace(/^\/+/, ''),
                    isValid: (value) => isPrefix(value.trim()),
                },
                {
                    label: 'Endpoint (optional)',
                    description:
                        'For MinIO, R2 or another S3-compatible service',
                    placeholder: 'https://minio.acme.com',
                    kind: 'text',
                    invalidMessage: 'Use an https:// URL',
                    clean: (value) => value.trim(),
                    isValid: (value) => isEndpoint(value.trim()),
                },
            ],
            split: (target) => {
                const parts = splitTarget(target);
                return [
                    parts.bucket,
                    parts.region,
                    parts.accessKeyId,
                    parts.prefix,
                    parts.endpoint,
                ];
            },
            join: (values) =>
                values.some(Boolean) ? values.join(SEPARATOR) : '',
        },
        isValid: (value) => {
            const target = splitTarget(value);
            return (
                AMAZON_S3_BUCKET.test(target.bucket) &&
                AMAZON_S3_REGION.test(target.region) &&
                AMAZON_S3_ACCESS_KEY_ID.test(target.accessKeyId) &&
                isPrefix(target.prefix) &&
                isEndpoint(target.endpoint)
            );
        },
    },
    tokenLabel: 'Secret access key',
    tokenHint: 'The key needs s3:ListBucket and s3:GetObject on the bucket',
    toApiSource: (target: string, existing?: ExternalConnectionApiSource) => {
        const { bucket, region, accessKeyId, prefix, endpoint } =
            splitTarget(target);
        return {
            connector: ApiConnectorType.AMAZON_S3,
            bucket,
            region,
            accessKeyId,
            prefix: prefix || null,
            endpoint: endpoint || null,
            // Files are picked after connecting; editing keeps them
            selection:
                existing?.connector === ApiConnectorType.AMAZON_S3
                    ? existing.selection
                    : { items: [] },
        };
    },
    getAccountId: ({ apiSource }) =>
        apiSource?.connector === ApiConnectorType.AMAZON_S3
            ? [
                  apiSource.bucket,
                  apiSource.region,
                  apiSource.accessKeyId,
                  apiSource.prefix ?? '',
                  apiSource.endpoint ?? '',
              ].join(SEPARATOR)
            : '',
    // The AWS SDK reads the bucket on the server; no proxied calls
    getAccess: () => ({
        allowedMethods: ['GET'],
        allowedPathPrefixes: ['/'],
        allowedContentTypes: [],
    }),
} satisfies TokenLiveSourceForm;
