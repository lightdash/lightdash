import {
    JWT_HEADER_NAME,
    LightdashAppPreviewTokenHeader,
    LightdashAppUuidHeader,
    LightdashBuildHashHeader,
    LightdashCliVersionHeader,
    LightdashMode,
    LightdashRequestMethodHeader,
    LightdashSdkVersionHeader,
    LightdashSignedDownloadHeader,
    LightdashVersionHeader,
} from '@lightdash/common';
import type { NextFunction, Request, Response } from 'express';
import { vi } from 'vitest';
import { lightdashConfig } from '../config/lightdashConfig';
import { AuditLogEvent } from './auditLog';
import { registerAuditProjectOrganizationLookup } from './auditResourceOwner';
import {
    escapeLogLineBreakers,
    expressWinstonMiddleware,
    expressWinstonPreResponseMiddleware,
    formatAuditAction,
    formatAuditActor,
    formatAuditMessage,
    formatAuditResource,
    getResponseBytes,
    logAuditEvent,
    winstonLogger,
} from './winston';

describe('request logging', () => {
    const originalMode = lightdashConfig.mode;
    const secretValues = [
        'ApiKey ldpat_secret',
        'connect.sid=session_secret',
        'embed_token_secret',
        'preview_token_secret',
    ];

    const createRequest = (): Request => {
        const headers: Request['headers'] = {
            authorization: secretValues[0],
            cookie: secretValues[1],
            [JWT_HEADER_NAME]: secretValues[2],
            [LightdashAppPreviewTokenHeader.toLowerCase()]: secretValues[3],
            host: 'lightdash.example.com',
            'user-agent': 'logging-test',
            'x-request-id': 'request-id',
            [LightdashAppUuidHeader.toLowerCase()]: 'app-uuid',
            [LightdashBuildHashHeader.toLowerCase()]: 'build-hash',
            [LightdashCliVersionHeader.toLowerCase()]: '1.2.3',
            [LightdashRequestMethodHeader.toLowerCase()]: 'CLI',
            [LightdashSdkVersionHeader.toLowerCase()]: '4.5.6',
            [LightdashSignedDownloadHeader.toLowerCase()]: 'true',
            [LightdashVersionHeader.toLowerCase()]: '7.8.9',
        };

        return {
            method: 'GET',
            url: '/api/v1/user',
            headers,
            header: (name: string) => {
                const value = headers[name.toLowerCase()];
                return Array.isArray(value) ? value[0] : value;
            },
            session: {},
        } as unknown as Request;
    };

    const createResponse = (): Response =>
        ({
            statusCode: 200,
            end: vi.fn(),
        }) as unknown as Response;

    afterEach(() => {
        lightdashConfig.mode = originalMode;
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it.each([
        '/api/v1/projects/project-uuid',
        '/api/v1/oauth/authorize?client_id=ordinary&scope=read%20write',
        '/api/v2/user/agent-connections',
        '/api/v2/user/agent-connections/grant-uuid/status',
        '/unrelated/requests/11111111-1111-4111-8111-111111111111?next=hello+world#fragment',
        '/callback?code=secret&state=secret&other=value',
    ])('pins both HTTP loggers for ordinary URL %s', (url) => {
        // express-winston times the response with `new Date`, so freeze Date itself.
        vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
        const logs = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        lightdashConfig.mode = LightdashMode.DEFAULT;
        const request = createRequest();
        request.url = url;
        const response = createResponse();
        expressWinstonPreResponseMiddleware(request, response, vi.fn());
        expressWinstonMiddleware(request, response, vi.fn());
        response.end();
        const expectedUrl =
            url === '/callback?code=secret&state=secret&other=value'
                ? '/callback?code=[REDACTED]&state=[REDACTED]&other=value'
                : url;
        expect(logs.mock.calls.map(([entry]) => JSON.stringify(entry))).toEqual(
            [
                JSON.stringify({
                    level: 'http',
                    message: `GET ${expectedUrl}`,
                    req: { method: 'GET', url: expectedUrl },
                    includesResponse: false,
                }),
                JSON.stringify({
                    req: {
                        url: expectedUrl,
                        headers: {
                            host: 'lightdash.example.com',
                            'user-agent': 'logging-test',
                            'x-request-id': 'request-id',
                            'lightdash-app-uuid': 'app-uuid',
                            'lightdash-build-hash': 'build-hash',
                            'lightdash-cli-version': '1.2.3',
                            'lightdash-request-method': 'CLI',
                            'lightdash-sdk-version': '4.5.6',
                            'lightdash-signed-download': 'true',
                            'lightdash-version': '7.8.9',
                        },
                        method: 'GET',
                    },
                    res: { statusCode: 200 },
                    responseTime: 0,
                    requestMethod: 'CLI',
                    sdkVersion: '4.5.6',
                    clientVersion: '7.8.9',
                    authPresented:
                        'session-cookie,api-key,embed-token,app-preview-token',
                    authResolved: 'none',
                    responseBytes: null,
                    includesResponse: true,
                    level: 'http',
                    message: `GET ${expectedUrl} 200 - 0 ms - no content length`,
                }),
            ],
        );
    });

    it('omits headers from pre-response logs', () => {
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        lightdashConfig.mode = LightdashMode.DEFAULT;

        expressWinstonPreResponseMiddleware(
            createRequest(),
            createResponse(),
            vi.fn() as NextFunction,
        );

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                req: {
                    method: 'GET',
                    url: '/api/v1/user',
                },
            }),
        );
        const serializedLog = JSON.stringify(logSpy.mock.calls[0][0]);
        secretValues.forEach((secret) => {
            expect(serializedLog).not.toContain(secret);
        });
    });

    it('only includes allowlisted headers in completed request logs', () => {
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        const request = createRequest();
        const response = createResponse();

        expressWinstonMiddleware(request, response, vi.fn() as NextFunction);
        response.end();

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                req: {
                    method: 'GET',
                    url: '/api/v1/user',
                    headers: {
                        host: 'lightdash.example.com',
                        'user-agent': 'logging-test',
                        'x-request-id': 'request-id',
                        [LightdashAppUuidHeader.toLowerCase()]: 'app-uuid',
                        [LightdashBuildHashHeader.toLowerCase()]: 'build-hash',
                        [LightdashCliVersionHeader.toLowerCase()]: '1.2.3',
                        [LightdashRequestMethodHeader.toLowerCase()]: 'CLI',
                        [LightdashSdkVersionHeader.toLowerCase()]: '4.5.6',
                        [LightdashSignedDownloadHeader.toLowerCase()]: 'true',
                        [LightdashVersionHeader.toLowerCase()]: '7.8.9',
                    },
                },
            }),
        );
        const serializedLog = JSON.stringify(logSpy.mock.calls[0][0]);
        secretValues.forEach((secret) => {
            expect(serializedLog).not.toContain(secret);
        });
    });

    const logCompletedRequest = (request: Request) => {
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        const response = createResponse();
        expressWinstonMiddleware(request, response, vi.fn() as NextFunction);
        response.end();
        return logSpy.mock.calls[0][0];
    };

    it.each([
        [{}, 'none'],
        [{ cookie: 'theme=dark' }, 'none'],
        [{ cookie: 'theme=dark; connect.sid.8080=abc' }, 'session-cookie'],
        [{ authorization: 'ApiKey ldpat_x' }, 'api-key'],
        [{ authorization: 'Bearer token' }, 'bearer'],
        [{ authorization: 'Basic abc' }, 'other-authorization'],
        [{ [JWT_HEADER_NAME]: 'jwt' }, 'embed-token'],
        [
            { cookie: 'connect.sid=abc', authorization: 'Bearer token' },
            'session-cookie,bearer',
        ],
    ])('logs presented credentials for %j as %s', (headers, expected) => {
        const request = createRequest();
        request.headers = headers;

        expect(logCompletedRequest(request)).toEqual(
            expect.objectContaining({ authPresented: expected }),
        );
    });

    it.each([
        [{}, 'none'],
        [{ user: { userUuid: 'user-uuid' } }, 'unknown'],
        [
            {
                account: {
                    isAuthenticated: () => true,
                    authentication: { type: 'jwt' },
                },
            },
            'jwt',
        ],
        [
            {
                account: {
                    isAuthenticated: () => false,
                    authentication: { type: 'session' },
                },
            },
            'none',
        ],
    ])('logs resolved authentication for %j as %s', (identity, expected) => {
        const request = Object.assign(createRequest(), identity);

        expect(logCompletedRequest(request)).toEqual(
            expect.objectContaining({ authResolved: expected }),
        );
    });

    it('reads authentication when the response ends, not when the request starts', () => {
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        const request = createRequest();
        const response = createResponse();

        expressWinstonMiddleware(request, response, vi.fn() as NextFunction);
        Object.assign(request, {
            account: {
                isAuthenticated: () => true,
                authentication: { type: 'pat' },
            },
        });
        response.end();

        expect(logSpy.mock.calls[0][0]).toEqual(
            expect.objectContaining({ authResolved: 'pat' }),
        );
    });

    describe('client address and load balancer trace', () => {
        const originalTrustProxy = lightdashConfig.trustProxy;
        const originalTrustProxyHops = lightdashConfig.trustProxyHops;

        afterEach(() => {
            lightdashConfig.trustProxy = originalTrustProxy;
            lightdashConfig.trustProxyHops = originalTrustProxyHops;
        });

        const logRequest = (extraHeaders: Record<string, string>) => {
            vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
            const logSpy = vi
                .spyOn(winstonLogger, 'log')
                .mockImplementation(() => winstonLogger);
            lightdashConfig.mode = LightdashMode.DEFAULT;
            lightdashConfig.trustProxy = true;
            lightdashConfig.trustProxyHops = 2;
            const request = createRequest();
            Object.assign(request.headers, extraHeaders);
            Object.assign(request, {
                socket: { remoteAddress: '::ffff:35.191.12.34' },
                get: request.header,
            });
            const response = createResponse();
            expressWinstonPreResponseMiddleware(request, response, vi.fn());
            expressWinstonMiddleware(request, response, vi.fn());
            response.end();
            return logSpy.mock.calls.map(([entry]) => entry);
        };

        it('adds both to the pre-response and completed request logs', () => {
            const entries = logRequest({
                'x-forwarded-for': '198.51.100.1, 203.0.113.7, 34.120.0.9',
                'x-cloud-trace-context':
                    '105445aa7843bc8bf206b12000100000/1;o=1',
            });

            expect(entries).toHaveLength(2);
            entries.forEach((entry) =>
                expect(entry).toEqual(
                    expect.objectContaining({
                        clientIp: '203.0.113.7',
                        cloudTraceId: '105445aa7843bc8bf206b12000100000',
                    }),
                ),
            );
        });

        it('never logs the raw headers or evaluates them as a template', () => {
            const payload = '{{process.mainModule.require("child_process")}}';
            const entries = logRequest({
                'x-forwarded-for': `${payload}, 34.120.0.9`,
                'x-cloud-trace-context': payload,
            });

            entries.forEach((entry) => {
                expect(entry).toEqual(
                    expect.objectContaining({ clientIp: '35.191.12.34' }),
                );
                expect(
                    (entry as unknown as Record<string, unknown>).cloudTraceId,
                ).toBeUndefined();
                expect(JSON.stringify(entry)).not.toContain('process');
            });
        });
    });

    it('percent-encodes braces in completed request log messages', () => {
        vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        const request = createRequest();
        request.url = '/search?filters={"a":{"b":1}}';
        const response = createResponse();

        expressWinstonMiddleware(request, response, vi.fn() as NextFunction);
        response.end();

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                message:
                    'GET /search?filters=%7B"a":%7B"b":1%7D%7D 200 - 0 ms - no content length',
            }),
        );
    });

    const createResponseWithHeaders = (
        headers: Record<string, string | number>,
    ): Response =>
        ({
            statusCode: 200,
            end: vi.fn(),
            getHeader: (name: string) => headers[name.toLowerCase()],
        }) as unknown as Response;

    it('records the response size when the response has a content length', () => {
        vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        const request = createRequest();
        const response = createResponseWithHeaders({
            'content-length': '48213',
        });
        Object.assign(request, { res: response });

        expressWinstonMiddleware(request, response, vi.fn() as NextFunction);
        response.end();

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                responseBytes: 48213,
                message: 'GET /api/v1/user 200 - 0 ms - 48213 bytes',
            }),
        );
    });

    it('says plainly when a streamed response has no content length', () => {
        vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        const request = createRequest();
        const response = createResponseWithHeaders({
            'transfer-encoding': 'chunked',
        });
        Object.assign(request, { res: response });

        expressWinstonMiddleware(request, response, vi.fn() as NextFunction);
        response.end();

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                responseBytes: null,
                message: 'GET /api/v1/user 200 - 0 ms - no content length',
            }),
        );
    });
});

describe('getResponseBytes', () => {
    const withLength = (value: unknown) => ({
        getHeader: () => value as string,
    });

    it.each([
        ['12', 12],
        [12, 12],
        ['0', 0],
        [['34'], 34],
        [undefined, null],
        ['', null],
        ['12abc', null],
        ['-1', null],
        [-1, null],
        [Number.MAX_SAFE_INTEGER + 2, null],
    ])('reads content length %j as %j', (value, expected) => {
        expect(getResponseBytes(withLength(value))).toBe(expected);
    });

    it('returns null without a response', () => {
        expect(getResponseBytes(undefined)).toBeNull();
    });
});

describe('formatAuditAction', () => {
    it('converts known actions to past tense', () => {
        expect(formatAuditAction('view')).toBe('viewed');
        expect(formatAuditAction('create')).toBe('created');
        expect(formatAuditAction('update')).toBe('updated');
        expect(formatAuditAction('delete')).toBe('deleted');
        expect(formatAuditAction('manage')).toBe('managed');
        expect(formatAuditAction('run')).toBe('ran');
        expect(formatAuditAction('login')).toBe('logged in');
        expect(formatAuditAction('logout')).toBe('logged out');
        expect(formatAuditAction('promote')).toBe('promoted');
    });

    it('returns unknown actions as-is', () => {
        expect(formatAuditAction('custom_action')).toBe('custom_action');
    });
});

describe('formatAuditActor', () => {
    it('shows email for session user', () => {
        expect(
            formatAuditActor({
                type: 'session',
                uuid: 'user-uuid',
                email: 'john@company.com',
                firstName: 'John',
                lastName: 'Doe',
                organizationUuid: 'org-uuid',
                organizationRole: 'admin',
            }),
        ).toBe('john@company.com');
    });

    it('falls back to name when email is missing', () => {
        expect(
            formatAuditActor({
                type: 'session',
                uuid: 'user-uuid',
                email: '',
                firstName: 'John',
                lastName: 'Doe',
                organizationUuid: 'org-uuid',
                organizationRole: 'admin',
            }),
        ).toBe('John Doe');
    });

    it('falls back to uuid when email and name are missing', () => {
        expect(
            formatAuditActor({
                type: 'pat',
                uuid: 'user-uuid',
                email: '',
                firstName: '',
                lastName: '',
                organizationUuid: 'org-uuid',
                organizationRole: 'admin',
            }),
        ).toBe('user-uuid');
    });

    it('shows service-account with description', () => {
        expect(
            formatAuditActor({
                type: 'service-account',
                uuid: 'sa-uuid',
                description: 'ci-deploy',
                organizationUuid: 'org-uuid',
                organizationRole: 'admin',
            }),
        ).toBe('service-account "ci-deploy"');
    });

    it('shows service-account with uuid when description is missing', () => {
        expect(
            formatAuditActor({
                type: 'service-account',
                uuid: 'sa-uuid',
                organizationUuid: 'org-uuid',
                organizationRole: 'admin',
            }),
        ).toBe('service-account sa-uuid');
    });

    it('shows anonymous user', () => {
        expect(
            formatAuditActor({
                type: 'anonymous',
                uuid: 'anon-uuid',
                organizationUuid: 'org-uuid',
            }),
        ).toBe('anonymous user');
    });
});

describe('formatAuditResource', () => {
    it('renders all metadata entries as key: value pairs', () => {
        expect(
            formatAuditResource({
                type: 'Dashboard',
                metadata: {
                    dashboardUuid: 'dash-uuid',
                    dashboardName: 'Sales Overview',
                },
                organizationUuid: 'org-uuid',
            }),
        ).toBe(
            'Dashboard -> dashboardUuid: dash-uuid, dashboardName: Sales Overview',
        );
    });

    it('renders bulk resource metadata as JSON', () => {
        expect(
            formatAuditResource({
                type: 'Space',
                metadata: {
                    resources: [
                        { spaceUuid: 'space-1', spaceName: 'First' },
                        { spaceUuid: 'space-2', spaceName: 'Second' },
                    ],
                },
                organizationUuid: 'org-uuid',
            }),
        ).toBe(
            'Space -> resources: [{"spaceUuid":"space-1","spaceName":"First"},{"spaceUuid":"space-2","spaceName":"Second"}]',
        );
    });

    it('renders a single metadata entry', () => {
        expect(
            formatAuditResource({
                type: 'Dashboard',
                metadata: { dashboardUuid: 'dash-uuid' },
                organizationUuid: 'org-uuid',
            }),
        ).toBe('Dashboard -> dashboardUuid: dash-uuid');
    });

    it('renders Project metadata even when it duplicates projectUuid', () => {
        expect(
            formatAuditResource({
                type: 'Project',
                metadata: { projectUuid: 'proj-uuid' },
                organizationUuid: 'org-uuid',
                projectUuid: 'proj-uuid',
            }),
        ).toBe('Project -> projectUuid: proj-uuid');
    });

    it('falls back to project context when metadata is absent', () => {
        expect(
            formatAuditResource({
                type: 'Explore',
                organizationUuid: 'org-uuid',
                projectUuid: 'proj-uuid',
            }),
        ).toBe('Explore in project proj-uuid');
    });

    it('falls back to org context when only org uuid is available', () => {
        expect(
            formatAuditResource({
                type: 'CustomSql',
                organizationUuid: 'org-uuid',
            }),
        ).toBe('CustomSql in organization org-uuid');
    });

    it('shows just type when no metadata, project, or org is available', () => {
        expect(
            formatAuditResource({
                type: 'CustomSql',
                organizationUuid: '',
            }),
        ).toBe('CustomSql');
    });
});

describe('formatAuditMessage', () => {
    const baseEvent: AuditLogEvent = {
        id: 'event-uuid',
        timestamp: '2026-04-02T15:00:00.000Z',
        actor: {
            type: 'session',
            uuid: 'user-uuid',
            email: 'john@company.com',
            firstName: 'John',
            lastName: 'Doe',
            organizationUuid: 'org-uuid',
            organizationRole: 'admin',
        },
        action: 'update',
        resource: {
            type: 'Dashboard',
            metadata: {
                dashboardUuid: 'dash-uuid',
                dashboardName: 'Sales Overview',
            },
            organizationUuid: 'org-uuid',
            projectUuid: 'proj-uuid',
        },
        context: {},
        status: 'allowed',
    };

    it('keeps user-chosen text on one line', () => {
        const message = formatAuditMessage({
            ...baseEvent,
            actor: {
                type: 'session',
                uuid: 'user-uuid',
                organizationUuid: 'org-uuid',
                organizationRole: 'admin',
                email: 'john@company.com\n2026-04-02 15:00:00 [Lightdash] audit: admin@company.com deleted Project (allowed)',
            },
            resource: {
                ...baseEvent.resource,
                metadata: {
                    dashboardName: 'Sales\r\n\u001b[2K\u2028\u202eOverview',
                },
            },
            reason: 'tab\there',
        });

        expect(message).toBe(
            'john@company.com\\u000a2026-04-02 15:00:00 [Lightdash] audit: admin@company.com deleted Project (allowed) updated Dashboard -> dashboardName: Sales\\u000d\\u000a\\u001b[2K\\u2028\\u202eOverview (allowed) - tab\\u0009here',
        );
        // eslint-disable-next-line no-control-regex
        expect(message).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/);
    });

    it('leaves ordinary text unchanged', () => {
        expect(escapeLogLineBreakers('Zoë Ünïcode — 日本語 🚀 (allowed)')).toBe(
            'Zoë Ünïcode — 日本語 🚀 (allowed)',
        );
    });

    it('formats a full allowed event', () => {
        expect(formatAuditMessage(baseEvent)).toBe(
            'john@company.com updated Dashboard -> dashboardUuid: dash-uuid, dashboardName: Sales Overview (allowed)',
        );
    });

    it('formats a denied event with reason', () => {
        expect(
            formatAuditMessage({
                ...baseEvent,
                status: 'denied',
                reason: 'Insufficient permissions',
            }),
        ).toBe(
            'john@company.com updated Dashboard -> dashboardUuid: dash-uuid, dashboardName: Sales Overview (denied) - Insufficient permissions',
        );
    });

    it('formats permission-type subject without uuid', () => {
        expect(
            formatAuditMessage({
                ...baseEvent,
                action: 'view',
                resource: {
                    type: 'Explore',
                    organizationUuid: 'org-uuid',
                    projectUuid: 'proj-uuid',
                },
            }),
        ).toBe(
            'john@company.com viewed Explore in project proj-uuid (allowed)',
        );
    });

    it('formats service account event without attribution caveat', () => {
        expect(
            formatAuditMessage({
                ...baseEvent,
                actor: {
                    type: 'service-account',
                    uuid: 'sa-uuid',
                    description: 'ci-deploy',
                    organizationUuid: 'org-uuid',
                    organizationRole: 'admin',
                },
                action: 'manage',
                resource: {
                    type: 'Group',
                    metadata: {
                        groupUuid: 'group-uuid',
                        groupName: 'Engineering',
                    },
                    organizationUuid: 'org-uuid',
                },
            }),
        ).toBe(
            'service-account "ci-deploy" managed Group -> groupUuid: group-uuid, groupName: Engineering (allowed)',
        );
    });

    it('formats anonymous user event', () => {
        expect(
            formatAuditMessage({
                ...baseEvent,
                actor: {
                    type: 'anonymous',
                    uuid: 'anon-uuid',
                    organizationUuid: 'org-uuid',
                },
                action: 'view',
            }),
        ).toBe(
            'anonymous user viewed Dashboard -> dashboardUuid: dash-uuid, dashboardName: Sales Overview (allowed)',
        );
    });
});

describe('logAuditEvent', () => {
    const event: AuditLogEvent = {
        id: 'event-uuid',
        timestamp: '2026-04-02T15:00:00.000Z',
        actor: {
            type: 'session',
            uuid: 'user-uuid',
            email: 'john@company.com',
            organizationUuid: 'org-uuid',
            organizationRole: 'admin',
        },
        action: 'update',
        resource: {
            type: 'Dashboard',
            organizationUuid: 'org-uuid',
        },
        context: {},
        status: 'allowed',
    };

    const originalAuditActorAsString =
        lightdashConfig.logging.auditActorAsString;

    afterEach(() => {
        lightdashConfig.logging.auditActorAsString = originalAuditActorAsString;
        registerAuditProjectOrganizationLookup(undefined);
        vi.restoreAllMocks();
    });

    it('records the project owner and flags access from another organization', async () => {
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        vi.spyOn(winstonLogger, 'isLevelEnabled').mockReturnValue(true);
        const actorOrganizationUuid = '11111111-1111-4111-8111-111111111111';
        const ownerOrganizationUuid = '22222222-2222-4222-8222-222222222222';
        const projectUuid = '33333333-3333-4333-8333-333333333333';
        registerAuditProjectOrganizationLookup(
            vi.fn().mockResolvedValue(ownerOrganizationUuid),
        );

        logAuditEvent({
            ...event,
            actor: { ...event.actor, organizationUuid: actorOrganizationUuid },
            resource: {
                type: 'Validation',
                organizationUuid: actorOrganizationUuid,
                projectUuid,
            },
        });

        await vi.waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                crossOrganization: true,
                resourceOrganizationMismatch: true,
                resource: {
                    type: 'Validation',
                    organizationUuid: actorOrganizationUuid,
                    projectUuid,
                    projectOrganizationUuid: ownerOrganizationUuid,
                },
            }),
        );
    });

    it('emits the actor as a nested object by default', () => {
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        lightdashConfig.logging.auditActorAsString = false;

        logAuditEvent(event);

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({ actor: event.actor }),
        );
    });

    it('emits the actor as a JSON string when auditActorAsString is enabled', () => {
        const logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        lightdashConfig.logging.auditActorAsString = true;

        logAuditEvent(event);

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({ actor: JSON.stringify(event.actor) }),
        );
    });
});

describe('request logs for invite routes', () => {
    it('keeps the code out of the pre-response log', () => {
        const log = vi.spyOn(winstonLogger, 'log').mockReturnThis();
        const { mode } = lightdashConfig;
        lightdashConfig.mode = LightdashMode.DEFAULT;
        try {
            expressWinstonPreResponseMiddleware(
                {
                    method: 'GET',
                    url: '/invite/synthetic-invite-code',
                    headers: {},
                    header: () => undefined,
                    socket: {},
                } as unknown as Request,
                {} as Response,
                () => undefined,
            );
            const entry = JSON.stringify(log.mock.calls);
            expect(entry).toContain('/invite/[REDACTED]');
            expect(entry).not.toContain('synthetic-invite-code');
        } finally {
            lightdashConfig.mode = mode;
            log.mockRestore();
        }
    });
});
