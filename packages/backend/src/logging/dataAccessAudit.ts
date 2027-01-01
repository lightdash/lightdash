import {
    isAccount,
    type Account,
    type AccountRequestContext,
    type QueryExecutionContext,
    type SessionUser,
} from '@lightdash/common';
import { createAuditLogEvent, type AuditActor } from './auditLog';
import {
    createActorFromAccount,
    createActorFromUser,
} from './caslAuditWrapper';
import {
    getAuditHashKeyId,
    hashAuditDestination,
} from './hashAuditDestination';
import Logger from './logger';
import { redactCredentialError } from './redactCredentialError';
import { isOperationalAuditEnabled, logAuditEvent } from './winston';

type Requester = Account | SessionUser;

type DataAccessRecord = {
    actor: AuditActor;
    requestContext: AccountRequestContext | undefined;
    action: 'view' | 'export';
    resourceType: 'QueryResults' | 'File';
    organizationUuid: string;
    projectUuid: string | null;
    metadata: { event: string } & Record<string, unknown>;
};

type QueryResultsSource = {
    account: Account;
    organizationUuid: string;
    projectUuid: string;
    queryUuid: string;
    queryContext: QueryExecutionContext | null | undefined;
};

const ANONYMOUS_LINK_ACTOR_UUID = 'anonymous-link';

const actorOf = (requester: Requester): AuditActor =>
    isAccount(requester)
        ? createActorFromAccount(requester)
        : createActorFromUser(requester);

const writeDataAccessRecord = (describe: () => DataAccessRecord): void => {
    if (!isOperationalAuditEnabled()) return;
    let event: string | undefined;
    try {
        const record = describe();
        event = record.metadata.event;
        logAuditEvent(
            createAuditLogEvent(
                record.actor,
                record.action,
                {
                    type: record.resourceType,
                    organizationUuid: record.organizationUuid,
                    ...(record.projectUuid !== null && {
                        projectUuid: record.projectUuid,
                    }),
                    metadata: record.metadata,
                },
                {
                    ip: record.requestContext?.ip,
                    userAgent: record.requestContext?.userAgent,
                    requestId: record.requestContext?.requestId,
                },
                'allowed',
            ),
        );
    } catch (error) {
        Logger.warn('Failed to write the data access audit event', {
            event,
            ...redactCredentialError(error),
        });
    }
};

const queryResultsRecord = (
    source: QueryResultsSource,
    action: DataAccessRecord['action'],
    metadata: DataAccessRecord['metadata'],
): DataAccessRecord => ({
    actor: actorOf(source.account),
    requestContext: source.account.requestContext,
    action,
    resourceType: 'QueryResults',
    organizationUuid: source.organizationUuid,
    projectUuid: source.projectUuid,
    metadata: {
        ...metadata,
        queryUuid: source.queryUuid,
        queryContext: source.queryContext ?? null,
    },
});

export const logQueryResultsPageServed = ({
    page,
    pageSize,
    rowCount,
    totalRowCount,
    totalPageCount,
    ...source
}: QueryResultsSource & {
    page: number;
    pageSize: number;
    rowCount: number;
    totalRowCount: number | null;
    totalPageCount: number;
}) =>
    writeDataAccessRecord(() =>
        queryResultsRecord(source, 'view', {
            event: 'query.results_page_served',
            page,
            pageSize,
            rowCount,
            totalRowCount,
            totalPageCount,
        }),
    );

export const logQueryResultsStreamed = ({
    rowCount,
    ...source
}: QueryResultsSource & { rowCount: number | null }) =>
    writeDataAccessRecord(() =>
        queryResultsRecord(source, 'view', {
            event: 'query.results_streamed',
            fileType: 'jsonl',
            rowCount,
        }),
    );

export const logQueryResultsExported = ({
    fileType,
    values,
    totalRowCount,
    truncated,
    ...source
}: QueryResultsSource & {
    fileType: string;
    values: 'raw' | 'formatted';
    totalRowCount: number | null;
    truncated: boolean;
}) =>
    writeDataAccessRecord(() =>
        queryResultsRecord(source, 'export', {
            event: 'query.results_exported',
            fileType,
            values,
            totalRowCount,
            truncated,
        }),
    );

export const logStoredFileServed = ({
    requester,
    requestContext,
    organizationUuid,
    projectUuid,
    fileType,
    sizeBytes,
    link,
    accessMode,
}: {
    requester: Requester | null;
    requestContext: AccountRequestContext | undefined;
    organizationUuid: string;
    projectUuid: string | null;
    fileType: string;
    sizeBytes: number | null;
    link: {
        kind:
            | 'persistent_download'
            | 'download_file'
            | 'data_app_image'
            | 'data_app_thumbnail';
        id: string;
    };
    accessMode?: string;
}) =>
    writeDataAccessRecord(() => ({
        actor: requester
            ? actorOf(requester)
            : {
                  type: 'anonymous',
                  uuid: ANONYMOUS_LINK_ACTOR_UUID,
                  organizationUuid: 'unknown',
              },
        requestContext,
        action: 'view',
        resourceType: 'File',
        organizationUuid,
        projectUuid,
        metadata: {
            event: 'storage.file_served',
            requester: requester ? 'account' : 'anonymous_link',
            fileType,
            sizeBytes,
            auditHashKeyId: getAuditHashKeyId(),
            linkKind: link.kind,
            linkIdHash: hashAuditDestination(link.kind, link.id),
            ...(accessMode !== undefined && { accessMode }),
        },
    }));
