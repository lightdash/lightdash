import { QueryExecutionContext } from '@lightdash/common';
import { fromSession } from '../auth/account/account';
import { buildAccount, defaultSessionUser } from '../auth/account/account.mock';
import {
    logQueryResultsExported,
    logQueryResultsPageServed,
    logQueryResultsStreamed,
    logStoredFileServed,
} from './dataAccessAudit';
import {
    getAuditHashKeyId,
    hashAuditDestination,
} from './hashAuditDestination';
import Logger from './logger';
import { winstonLogger } from './winston';

const signedUrl =
    'https://storage.example.org/results.csv?X-Amz-Signature=synthetic-signature';
const downloadToken = 'synthetic-download-token';
const sessionCookie = 'connect.sid=synthetic-session';
const fileCode = 'AbCdEfGhIjKlMnOpQrStU';

const requestContext = {
    ip: '203.0.113.7',
    userAgent: 'audit-test-agent',
    requestId: 'request-id-1',
};

const sessionAccount = () => {
    const account = fromSession(defaultSessionUser, sessionCookie);
    account.requestContext = requestContext;
    return account;
};

const querySource = () => ({
    account: sessionAccount(),
    organizationUuid: 'org-uuid',
    projectUuid: 'project-uuid',
    queryUuid: 'query-uuid',
    queryContext: QueryExecutionContext.DASHBOARD,
});

const interceptLog = () => {
    vi.spyOn(winstonLogger, 'isLevelEnabled').mockReturnValue(true);
    return vi.spyOn(winstonLogger, 'log').mockReturnValue(winstonLogger);
};

const expectNoSecrets = (log: ReturnType<typeof interceptLog>) => {
    const payload = JSON.stringify(log.mock.calls);
    for (const secret of [
        signedUrl,
        'X-Amz-Signature',
        downloadToken,
        sessionCookie,
        fileCode,
    ]) {
        expect(payload).not.toContain(secret);
    }
};

const expectedActor = {
    type: 'session',
    uuid: 'test-user-uuid',
    email: 'test@example.com',
    organizationUuid: 'test-org-uuid',
};

afterEach(() => vi.restoreAllMocks());

describe('data access audit', () => {
    it('records one results page with its row counts', () => {
        const log = interceptLog();

        logQueryResultsPageServed({
            ...querySource(),
            page: 2,
            pageSize: 500,
            rowCount: 500,
            totalRowCount: 1200,
            totalPageCount: 3,
        });

        expect(log).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                level: 'audit',
                action: 'view',
                status: 'allowed',
                actor: expect.objectContaining(expectedActor),
                context: requestContext,
                resource: {
                    type: 'QueryResults',
                    organizationUuid: 'org-uuid',
                    projectUuid: 'project-uuid',
                    metadata: {
                        event: 'query.results_page_served',
                        queryUuid: 'query-uuid',
                        queryContext: 'dashboardView',
                        page: 2,
                        pageSize: 500,
                        rowCount: 500,
                        totalRowCount: 1200,
                        totalPageCount: 3,
                    },
                },
            }),
        );
        expectNoSecrets(log);
    });

    it('records a results stream with the full row count', () => {
        const log = interceptLog();

        logQueryResultsStreamed({
            ...querySource(),
            queryContext: QueryExecutionContext.SQL_RUNNER,
            rowCount: 40_000,
        });

        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'view',
                resource: expect.objectContaining({
                    type: 'QueryResults',
                    metadata: {
                        event: 'query.results_streamed',
                        queryUuid: 'query-uuid',
                        queryContext: 'sqlRunner',
                        fileType: 'jsonl',
                        rowCount: 40_000,
                    },
                }),
            }),
        );
        expectNoSecrets(log);
    });

    it('records an export with file type and truncation', () => {
        const log = interceptLog();

        logQueryResultsExported({
            ...querySource(),
            fileType: 'csv',
            values: 'formatted',
            totalRowCount: 90_000,
            truncated: true,
        });

        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'export',
                actor: expect.objectContaining(expectedActor),
                context: requestContext,
                resource: expect.objectContaining({
                    type: 'QueryResults',
                    metadata: {
                        event: 'query.results_exported',
                        queryUuid: 'query-uuid',
                        queryContext: 'dashboardView',
                        fileType: 'csv',
                        values: 'formatted',
                        totalRowCount: 90_000,
                        truncated: true,
                    },
                }),
            }),
        );
        expectNoSecrets(log);
    });

    it('records an embed viewer as an anonymous actor', () => {
        const log = interceptLog();
        const account = buildAccount({ accountType: 'jwt' });

        logQueryResultsPageServed({
            ...querySource(),
            account,
            queryContext: QueryExecutionContext.EMBED,
            page: 1,
            pageSize: 500,
            rowCount: 3,
            totalRowCount: 3,
            totalPageCount: 1,
        });

        const [entry] = log.mock.calls[0] as unknown as [
            { actor: { type: string } },
        ];
        expect(entry.actor.type).toBe('anonymous');
        expect(JSON.stringify(log.mock.calls)).not.toContain(
            'test-encoded-secret',
        );
        expectNoSecrets(log);
    });

    it('records a file served to an account with the link code hashed', () => {
        const log = interceptLog();

        logStoredFileServed({
            requester: sessionAccount(),
            requestContext,
            organizationUuid: 'org-uuid',
            projectUuid: 'project-uuid',
            fileType: 'xlsx',
            sizeBytes: 2048,
            link: { kind: 'persistent_download', id: fileCode },
            accessMode: 'authenticated_project',
        });

        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'view',
                actor: expect.objectContaining(expectedActor),
                context: requestContext,
                resource: {
                    type: 'File',
                    organizationUuid: 'org-uuid',
                    projectUuid: 'project-uuid',
                    metadata: {
                        event: 'storage.file_served',
                        requester: 'account',
                        fileType: 'xlsx',
                        sizeBytes: 2048,
                        auditHashKeyId: getAuditHashKeyId(),
                        linkKind: 'persistent_download',
                        linkIdHash: hashAuditDestination(
                            'persistent_download',
                            fileCode,
                        ),
                        accessMode: 'authenticated_project',
                    },
                },
            }),
        );
        expectNoSecrets(log);
    });

    it('records a file served from an anonymous link', () => {
        const log = interceptLog();

        logStoredFileServed({
            requester: null,
            requestContext: { ip: requestContext.ip, userAgent: undefined },
            organizationUuid: 'org-uuid',
            projectUuid: null,
            fileType: 'csv',
            sizeBytes: null,
            link: { kind: 'download_file', id: fileCode },
        });

        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                actor: {
                    type: 'anonymous',
                    uuid: 'anonymous-link',
                    organizationUuid: 'org-uuid',
                },
                context: {
                    ip: requestContext.ip,
                    userAgent: undefined,
                    requestId: undefined,
                },
                resource: {
                    type: 'File',
                    organizationUuid: 'org-uuid',
                    metadata: expect.objectContaining({
                        requester: 'anonymous_link',
                        sizeBytes: null,
                        linkIdHash: hashAuditDestination(
                            'download_file',
                            fileCode,
                        ),
                    }),
                },
            }),
        );
        expect(hashAuditDestination('download_file', fileCode)).not.toEqual(
            hashAuditDestination('persistent_download', fileCode),
        );
        expectNoSecrets(log);
    });

    it('writes nothing when the audit level is off', () => {
        vi.spyOn(winstonLogger, 'isLevelEnabled').mockReturnValue(false);
        const log = vi.spyOn(winstonLogger, 'log');

        logQueryResultsStreamed({ ...querySource(), rowCount: 1 });

        expect(log).not.toHaveBeenCalled();
    });

    it('warns and does not throw when the record cannot be written', () => {
        vi.spyOn(winstonLogger, 'isLevelEnabled').mockReturnValue(true);
        vi.spyOn(winstonLogger, 'log').mockImplementation(() => {
            throw new Error(`transport failed ${signedUrl}`);
        });
        const warn = vi.spyOn(Logger, 'warn').mockReturnValue(Logger);

        expect(() =>
            logQueryResultsExported({
                ...querySource(),
                fileType: 'csv',
                values: 'raw',
                totalRowCount: 10,
                truncated: false,
            }),
        ).not.toThrow();

        expect(warn).toHaveBeenCalledWith(
            'Failed to write the data access audit event',
            expect.objectContaining({ event: 'query.results_exported' }),
        );
        expect(JSON.stringify(warn.mock.calls)).not.toContain(
            'X-Amz-Signature',
        );
    });
});
