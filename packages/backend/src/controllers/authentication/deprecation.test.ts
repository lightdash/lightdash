import {
    LightdashCliVersionHeader,
    LightdashRequestMethodHeader,
    LightdashSdkVersionHeader,
    RequestMethod,
    type Account,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { Request, Response } from 'express';
import {
    fromApiKey,
    fromOauth,
    fromServiceAccount,
    fromSession,
} from '../../auth/account/account';
import {
    buildAccount,
    defaultSessionUser,
} from '../../auth/account/account.mock';
import Logger from '../../logging/logger';
import { flushDeprecatedRouteUsage } from '../../models/DeprecatedRouteUsageModel/deprecatedRouteUsageRecorder';
import {
    getDefaultSunsetDate,
    getDeprecatedRouteMiddleware,
    shouldEscalateToError,
} from './deprecation';

vi.mock('../../logging/logger', () => ({
    __esModule: true,
    default: { warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@sentry/node', () => ({ captureException: vi.fn() }));

const DAY_MS = 24 * 60 * 60 * 1000;

describe('getDefaultSunsetDate', () => {
    it('returns the deprecation date advanced by three months', () => {
        expect(getDefaultSunsetDate(new Date('2026-01-15T00:00:00Z'))).toEqual(
            new Date('2026-04-15T00:00:00Z'),
        );
    });
});

describe('shouldEscalateToError', () => {
    const now = new Date('2026-06-08T00:00:00Z');

    it('is false when the removal date is more than two weeks away', () => {
        expect(
            shouldEscalateToError(new Date('2026-07-01T00:00:00Z'), now),
        ).toBe(false);
    });

    it('is true when the removal date is within two weeks', () => {
        expect(
            shouldEscalateToError(new Date('2026-06-15T00:00:00Z'), now),
        ).toBe(true);
    });

    it('is true when the removal date has passed', () => {
        expect(
            shouldEscalateToError(new Date('2026-03-08T00:00:00Z'), now),
        ).toBe(true);
    });
});

describe('getDeprecatedRouteMiddleware', () => {
    const buildResponse = () => {
        const headers: Record<string, string> = {};
        let onFinish: () => void = () => {};
        const res = {
            statusCode: 200,
            setHeader: vi.fn((key: string, value: string) => {
                headers[key] = value;
            }),
            once: vi.fn((_event: string, listener: () => void) => {
                onFinish = listener;
            }),
        };
        const finish = (statusCode = 200) => {
            res.statusCode = statusCode;
            onFinish();
        };
        return { res: res as unknown as Response, headers, finish };
    };
    const req = { method: 'GET', path: '/api/v1/old' } as unknown as Request;
    const next = vi.fn();

    beforeEach(() => vi.clearAllMocks());

    it('sets Deprecation, Sunset and Warning headers', () => {
        const { res, headers } = buildResponse();
        const deprecatedOn = new Date('2026-01-15T00:00:00Z');
        const removeOn = new Date('2099-01-01T00:00:00Z');
        getDeprecatedRouteMiddleware(deprecatedOn, {
            removeOn,
            suffixMessage: 'Use X instead.',
        })(req, res, next);

        expect(headers.Deprecation).toBe(deprecatedOn.toUTCString());
        expect(headers.Sunset).toBe(removeOn.toUTCString());
        expect(headers.Warning).toContain('deprecated');
        expect(headers.Warning).toContain('Use X instead.');
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('defaults the removal date to three months after deprecation', () => {
        const { res, headers } = buildResponse();
        getDeprecatedRouteMiddleware(new Date('2026-01-15T00:00:00Z'))(
            req,
            res,
            next,
        );
        expect(headers.Sunset).toBe(
            new Date('2026-04-15T00:00:00Z').toUTCString(),
        );
    });

    it('logs a warning and does not report to Sentry when the removal date is far in the future', () => {
        const { res } = buildResponse();
        const deprecatedOn = new Date(Date.now());
        const removeOn = new Date(Date.now() + 365 * DAY_MS);
        getDeprecatedRouteMiddleware(deprecatedOn, { removeOn })(
            req,
            res,
            next,
        );

        expect(Logger.warn).toHaveBeenCalledTimes(1);
        expect(Logger.warn).toHaveBeenCalledWith(
            'Deprecated endpoint called.',
            {
                route: 'GET /api/v1/old',
                deprecatedOn: deprecatedOn.toISOString(),
                removeOn: removeOn.toISOString(),
            },
        );
        expect(Logger.error).not.toHaveBeenCalled();
        expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it('logs an error and does not report to Sentry when the removal date has passed', () => {
        const { res } = buildResponse();
        getDeprecatedRouteMiddleware(new Date('2020-01-01T00:00:00Z'), {
            removeOn: new Date('2020-04-01T00:00:00Z'),
            suffixMessage: 'Use X instead.',
        })(req, res, next);

        expect(Logger.error).toHaveBeenCalledTimes(1);
        expect(Logger.error).toHaveBeenCalledWith(
            'Deprecated endpoint called. Use X instead.',
            {
                route: 'GET /api/v1/old',
                deprecatedOn: '2020-01-01T00:00:00.000Z',
                removeOn: '2020-04-01T00:00:00.000Z',
            },
        );
        expect(Logger.warn).not.toHaveBeenCalled();
        expect(Sentry.captureException).not.toHaveBeenCalled();
    });
});

describe('getDeprecatedRouteMiddleware usage recording', () => {
    const PROJECT_UUID = '3675b69e-8324-4110-bdca-059031aa8da3';
    const PAT_UUID = '8f1f6f0e-6b0f-4d55-9c0e-2f1f9f5c6a11';
    const SERVICE_ACCOUNT_UUID = 'c6f3a8de-0b6f-4b0c-9d5b-7a1d4a1f2b33';
    const deprecatedOn = new Date('2026-01-15T00:00:00Z');
    const removeOn = new Date('2026-04-15T00:00:00Z');
    const middleware = getDeprecatedRouteMiddleware(deprecatedOn, {
        removeOn,
        suffixMessage: 'Use X instead.',
    });

    const buildRequest = ({
        account,
        headers = {},
        params = { projectUuid: PROJECT_UUID },
        routePath = '/api/v1/projects/:projectUuid/old',
        project,
    }: {
        account: Account | undefined;
        headers?: Record<string, string>;
        params?: Record<string, string>;
        routePath?: string | RegExp;
        project?: { projectUuid: string };
    }) => {
        const lowerCased = Object.fromEntries(
            Object.entries(headers).map(([key, value]) => [
                key.toLowerCase(),
                value,
            ]),
        );
        return {
            method: 'POST',
            path: `/api/v1/projects/${PROJECT_UUID}/old`,
            baseUrl: '',
            route: { path: routePath },
            params,
            project,
            account,
            header: (name: string) => lowerCased[name.toLowerCase()],
        } as unknown as Request;
    };

    const callRoute = (
        request: Request,
        statusCode = 200,
        handler = middleware,
    ) => {
        let onFinish: () => void = () => {};
        const res = {
            statusCode: 200,
            setHeader: vi.fn(),
            once: (_event: string, listener: () => void) => {
                onFinish = listener;
            },
        };
        const next = vi.fn();
        handler(request, res as unknown as Response, next);
        expect(next).toHaveBeenCalledTimes(1);
        res.statusCode = statusCode;
        onFinish();
        return flushDeprecatedRouteUsage().increments;
    };

    const patUser = {
        ...defaultSessionUser,
        personalAccessToken: {
            reference: { uuid: PAT_UUID, rotatedAt: null },
            description: 'ci export',
            cliOAuthPatCompat: false,
        },
    };

    beforeEach(() => {
        vi.clearAllMocks();
        flushDeprecatedRouteUsage();
    });

    it('records nothing until the response has finished', () => {
        const res = {
            statusCode: 200,
            setHeader: vi.fn(),
            once: vi.fn(),
        };
        middleware(
            buildRequest({ account: buildAccount() }),
            res as unknown as Response,
            vi.fn(),
        );

        expect(res.once).toHaveBeenCalledWith('finish', expect.any(Function));
        expect(flushDeprecatedRouteUsage().increments).toEqual([]);
    });

    it('records the route pattern, project and deprecation dates of a call', () => {
        const increments = callRoute(buildRequest({ account: buildAccount() }));

        expect(increments).toHaveLength(1);
        expect(increments[0]).toMatchObject({
            organizationUuid: defaultSessionUser.organizationUuid,
            method: 'POST',
            routePattern: '/api/v1/projects/:projectUuid/old',
            projectUuid: PROJECT_UUID,
            requestMethod: RequestMethod.UNKNOWN,
            deprecatedOn,
            removeOn,
            replacementHint: 'Use X instead.',
            callCount: 1,
        });
    });

    it('attributes a browser session to its user', () => {
        const [increment] = callRoute(
            buildRequest({
                account: fromSession(defaultSessionUser, 'session-cookie'),
            }),
        );

        expect(increment).toMatchObject({
            authType: 'session',
            userUuid: defaultSessionUser.userUuid,
            personalAccessTokenUuid: null,
            serviceAccountUuid: null,
            oauthClientId: null,
            credentialLabel: null,
        });
    });

    it('attributes a personal access token to the token and its owner', () => {
        const [increment] = callRoute(
            buildRequest({
                account: fromApiKey(patUser, 'ApiKey ldpat_secret'),
            }),
        );

        expect(increment).toMatchObject({
            authType: 'pat',
            userUuid: defaultSessionUser.userUuid,
            personalAccessTokenUuid: PAT_UUID,
            credentialLabel: 'ci export',
            serviceAccountUuid: null,
            oauthClientId: null,
        });
    });

    it('attributes a service account to the service account, not to its internal user', () => {
        const [increment] = callRoute(
            buildRequest({
                account: fromServiceAccount(
                    {
                        ...defaultSessionUser,
                        serviceAccount: {
                            uuid: SERVICE_ACCOUNT_UUID,
                            description: 'airflow',
                        },
                    },
                    'ldsvc_secret',
                ),
            }),
        );

        expect(increment).toMatchObject({
            authType: 'service-account',
            userUuid: null,
            serviceAccountUuid: SERVICE_ACCOUNT_UUID,
            credentialLabel: 'airflow',
            personalAccessTokenUuid: null,
        });
    });

    it('attributes an OAuth token to its user and client', () => {
        const [increment] = callRoute(
            buildRequest({
                account: fromOauth(defaultSessionUser, {
                    accessToken: 'oauth-secret',
                    client: { id: 'lightdash-cli' },
                }),
            }),
        );

        expect(increment).toMatchObject({
            authType: 'oauth',
            userUuid: defaultSessionUser.userUuid,
            oauthClientId: 'lightdash-cli',
            credentialLabel: null,
        });
    });

    it('attributes an embed call to the organization and project only', () => {
        const account = buildAccount({ accountType: 'jwt' });
        const [increment] = callRoute(
            buildRequest({
                account,
                params: {},
                project: { projectUuid: PROJECT_UUID },
                routePath: '/api/v1/embed/:projectUuid/chart-and-results',
            }),
        );

        expect(increment).toMatchObject({
            organizationUuid: account.organization.organizationUuid,
            projectUuid: PROJECT_UUID,
            authType: 'jwt',
            userUuid: null,
            personalAccessTokenUuid: null,
            serviceAccountUuid: null,
            oauthClientId: null,
            credentialLabel: null,
        });
    });

    it('never stores the credential itself', () => {
        const secrets = ['ldpat_secret', 'ldsvc_secret', 'session-cookie'];
        const increments = [
            ...callRoute(
                buildRequest({
                    account: fromApiKey(patUser, 'ApiKey ldpat_secret'),
                }),
            ),
            ...callRoute(
                buildRequest({
                    account: fromSession(defaultSessionUser, 'session-cookie'),
                }),
            ),
        ];

        const stored = JSON.stringify(increments);
        secrets.forEach((secret) => expect(stored).not.toContain(secret));
    });

    it.each([401, 403, 404])(
        'does not record a call that ended in %i',
        (statusCode) => {
            expect(
                callRoute(
                    buildRequest({ account: buildAccount() }),
                    statusCode,
                ),
            ).toEqual([]);
        },
    );

    it.each([400, 500])('records a call that ended in %i', (statusCode) => {
        expect(
            callRoute(buildRequest({ account: buildAccount() }), statusCode),
        ).toHaveLength(1);
    });

    it('does not record a call without an account', () => {
        expect(callRoute(buildRequest({ account: undefined }))).toEqual([]);
    });

    it('does not record a call from a user without an organization', () => {
        const account = fromSession(
            { ...defaultSessionUser, organizationUuid: undefined },
            'session-cookie',
        );

        expect(callRoute(buildRequest({ account }))).toEqual([]);
    });

    it('does not record a route without a string pattern', () => {
        expect(
            callRoute(
                buildRequest({ account: buildAccount(), routePath: /old/ }),
            ),
        ).toEqual([]);
    });

    it('drops a project parameter that is not a uuid', () => {
        const [increment] = callRoute(
            buildRequest({
                account: buildAccount(),
                params: { projectUuid: 'not-a-uuid' },
            }),
        );

        expect(increment.projectUuid).toBeNull();
    });

    it('records the CLI version of a CLI call', () => {
        const [increment] = callRoute(
            buildRequest({
                account: fromApiKey(patUser, 'ApiKey ldpat_secret'),
                headers: {
                    [LightdashRequestMethodHeader]: RequestMethod.CLI_CI,
                    [LightdashCliVersionHeader]: '0.3405.2',
                    [LightdashSdkVersionHeader]: '9.9.9',
                },
            }),
        );

        expect(increment).toMatchObject({
            requestMethod: RequestMethod.CLI_CI,
            clientVersion: '0.3405.2',
        });
    });

    it('records the SDK version of an SDK call', () => {
        const [increment] = callRoute(
            buildRequest({
                account: buildAccount({ accountType: 'jwt' }),
                headers: {
                    [LightdashRequestMethodHeader]: RequestMethod.SDK,
                    [LightdashSdkVersionHeader]: '0.2100.0',
                },
            }),
        );

        expect(increment).toMatchObject({
            requestMethod: RequestMethod.SDK,
            clientVersion: '0.2100.0',
        });
    });

    it.each([
        ['not a version', '<script>alert(1)</script>'],
        ['too long', `1.2.3-${'a'.repeat(40)}`],
    ])('drops a client version that is %s', (_, version) => {
        const [increment] = callRoute(
            buildRequest({
                account: buildAccount(),
                headers: {
                    [LightdashRequestMethodHeader]: RequestMethod.CLI,
                    [LightdashCliVersionHeader]: version,
                },
            }),
        );

        expect(increment.clientVersion).toBeNull();
    });

    it('truncates a long user agent', () => {
        const account: Account = {
            ...buildAccount(),
            requestContext: { userAgent: 'a'.repeat(500) },
        };
        const [increment] = callRoute(buildRequest({ account }));

        expect(increment.userAgent).toHaveLength(200);
    });

    it('does not throw into the response when recording fails', () => {
        const request = buildRequest({ account: buildAccount() });
        request.header = () => {
            throw new Error('boom');
        };

        expect(callRoute(request)).toEqual([]);
        expect(Logger.warn).toHaveBeenCalledWith(
            'Failed to record deprecated route usage',
            expect.any(Error),
        );
    });
});
