import { type Request } from 'express';
import { AsyncLocalStorage } from 'node:async_hooks';
import { getCloudTraceId } from '../utils/clientAddress';
import { type CapturePurpose } from './captureAudit';
import {
    getAuditHashKeyId,
    hashAuditDestination,
} from './hashAuditDestination';
import {
    getQueryRequestContext,
    isOperationalAuditEnabled,
    logOperationalAuditEvent,
} from './winston';

export type StorageAuditContext = {
    organizationUuid: string | null;
    projectUuid: string | null;
    userUuid: string | null;
} & (CapturePurpose | { purpose: 'persistent_download' });

export type StorageObjectLocation = {
    bucket: string;
    objectKey: string;
};

export type StoredObject = StorageObjectLocation & {
    contentType: string | null;
    sizeBytes: number | null;
};

type StoredObjectEvent = StorageAuditContext &
    StoredObject & {
        signedLinkLifetimeSeconds: number | null;
        persistentDownloadId?: string;
    };

const storageAudit = new AsyncLocalStorage<{
    context: StorageAuditContext;
    objects: Map<string, StoredObjectEvent>;
}>();

const locationKey = ({ bucket, objectKey }: StorageObjectLocation) =>
    JSON.stringify([bucket, objectKey]);

const storageAttributionFields = (context: StorageAuditContext) => ({
    organizationUuid: context.organizationUuid,
    projectUuid: context.projectUuid,
    userUuid: context.userUuid,
    purpose: context.purpose,
    ...('captureId' in context &&
        context.captureId !== undefined && { captureId: context.captureId }),
    ...('jobId' in context &&
        context.jobId !== undefined && { jobId: context.jobId }),
    ...('schedulerUuid' in context && { schedulerUuid: context.schedulerUuid }),
});

export const logStoredObject = (event: StoredObjectEvent) =>
    logOperationalAuditEvent('storage.delivery_object_stored', {
        ...storageAttributionFields(event),
        bucket: event.bucket,
        objectKey: event.objectKey,
        contentType: event.contentType,
        sizeBytes: event.sizeBytes,
        signedLinkLifetimeSeconds: event.signedLinkLifetimeSeconds,
        ...(event.persistentDownloadId !== undefined && {
            auditHashKeyId: getAuditHashKeyId(),
            persistentDownloadIdHash: hashAuditDestination(
                'persistent_download',
                event.persistentDownloadId,
            ),
        }),
    });

export const getStorageAuditContext = () => storageAudit.getStore()?.context;

export const withStorageAudit = async <T>(
    context: StorageAuditContext,
    work: () => Promise<T>,
): Promise<T> => {
    if (!isOperationalAuditEnabled()) return work();
    const parent = storageAudit.getStore();
    const objects = parent?.objects ?? new Map<string, StoredObjectEvent>();
    try {
        return await storageAudit.run({ context, objects }, work);
    } finally {
        if (!parent) {
            for (const event of objects.values()) logStoredObject(event);
        }
    }
};

export const recordStoredObject = (object: StoredObject) => {
    const scope = storageAudit.getStore();
    if (!scope) return;
    scope.objects.set(locationKey(object), {
        ...scope.context,
        ...object,
        signedLinkLifetimeSeconds: null,
    });
};

export const recordStoredObjectLink = (
    location: StorageObjectLocation,
    signedLinkLifetimeSeconds: number | null,
    persistentDownloadId?: string,
): boolean => {
    const object = storageAudit.getStore()?.objects.get(locationKey(location));
    if (!object) return false;
    if (signedLinkLifetimeSeconds !== null) {
        object.signedLinkLifetimeSeconds = signedLinkLifetimeSeconds;
    }
    if (persistentDownloadId !== undefined) {
        object.persistentDownloadId = persistentDownloadId;
    }
    return true;
};

export const logSlackPreviewLinkCreated = (
    context: StorageAuditContext,
    previewId: string,
    location: StorageObjectLocation,
) =>
    logOperationalAuditEvent('slack.preview_link_created', {
        ...storageAttributionFields(context),
        auditHashKeyId: getAuditHashKeyId(),
        previewIdHash: hashAuditDestination('slack_preview', previewId),
        bucket: location.bucket,
        objectKey: location.objectKey,
    });

export type SlackPreviewFetchStatus =
    | 'streamed'
    | 'interrupted'
    | 'expired'
    | 'not_found'
    | 'failed';

export const logSlackPreviewFetch = (
    previewId: string | null,
    status: SlackPreviewFetchStatus,
    request: Pick<Request, 'headers'>,
) => {
    const headerRequestId = request.headers['x-request-id'];
    const requestId =
        typeof headerRequestId === 'string' &&
        /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/iu.test(
            headerRequestId,
        )
            ? headerRequestId
            : getQueryRequestContext().query_request?.requestId;
    logOperationalAuditEvent('slack.preview_link_requested', {
        auditHashKeyId: getAuditHashKeyId(),
        previewIdHash:
            previewId === null
                ? null
                : hashAuditDestination('slack_preview', previewId),
        status,
        cloudTraceId: getCloudTraceId(request),
        requestId,
    });
};

export const logSlackLinkPreviewRequested = ({
    organizationUuid,
    projectUuid,
    resourceUuid,
    resourceType,
    teamId,
    channelId,
    slackUserId,
    userUuid,
    captureId,
}: {
    organizationUuid: string;
    projectUuid: string | null;
    resourceUuid: string | null;
    resourceType: string;
    teamId: string;
    channelId: string;
    slackUserId: string | undefined;
    userUuid: string | null;
    captureId: string | null;
}) =>
    logOperationalAuditEvent('slack.link_preview_requested', {
        auditHashKeyId: getAuditHashKeyId(),
        organizationUuid,
        projectUuid,
        resourceUuid,
        resourceType,
        teamId,
        channelHash: hashAuditDestination(
            'slack',
            channelId.trim().toLowerCase(),
        ),
        slackUserHash:
            typeof slackUserId === 'string'
                ? hashAuditDestination(
                      'slack_user',
                      slackUserId.trim().toLowerCase(),
                  )
                : null,
        userUuid,
        captureId,
    });
