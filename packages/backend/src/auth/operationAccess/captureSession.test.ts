import { Ability, subject } from '@casl/ability';
import {
    FeatureFlags,
    ForbiddenError,
    LightdashError,
    OrganizationMemberRole,
    type PossibleAbilities,
    type SessionUser,
} from '@lightdash/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import express, { type ErrorRequestHandler } from 'express';
import expressSession from 'express-session';
import { once } from 'node:events';
import { request, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { Passport } from 'passport';
import { hasApprovalBrowserSession } from '../../controllers/authentication/agentConnectionApproval';
import {
    allowApiKeyAuthentication,
    allowApiKeyAuthenticationIfPresent,
    allowOauthAuthentication,
    isAuthenticated,
} from '../../controllers/authentication/middlewares';
import Logger from '../../logging/logger';
import { sessionAccountMiddleware } from '../../middlewares/accountMiddleware';
import oauthRouter from '../../routers/oauthRouter';
import { fromServiceAccount } from '../account/account';
import { buildAccount } from '../account/account.mock';
import { ACCESS_LIMIT_REFUSAL } from './accessLimit';
import { createCaptureSessionMiddleware } from './captureSession';
import { requireOperationAccess } from './guardedOperations';

const ORG_UUID = 'org-uuid';
const USER_UUID = 'user-uuid';
const SA_UUID = 'sa-uuid';
const SITE_ORIGIN = 'https://example.com';
const ability = new Ability<PossibleAbilities>([
    { action: 'manage', subject: 'all' },
]);
const user: SessionUser = {
    userUuid: USER_UUID,
    userId: 1,
    role: OrganizationMemberRole.ADMIN,
    email: 'user@example.com',
    firstName: 'Test',
    lastName: 'User',
    organizationUuid: ORG_UUID,
    organizationName: 'Org',
    organizationCreatedAt: new Date('2024-01-01'),
    isActive: true,
    isTrackingAnonymized: false,
    isMarketingOptedIn: false,
    avatarUrl: null,
    avatarGradient: null,
    timezone: null,
    isSetupComplete: true,
    isEmailVerified: true,
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
    ability,
    abilityRules: ability.rules,
};

const startApp = async (logOnly: boolean, sessionUser = user) => {
    const featureFlagModel = {
        get: vi.fn(async () => ({
            id: FeatureFlags.CaptureAccessLimitLogOnly,
            enabled: logOnly,
        })),
    };
    const passport = new Passport();
    passport.serializeUser((_user, done) => done(null, USER_UUID));
    passport.deserializeUser((_id, done) => done(null, sessionUser));
    const app = express();
    app.use(express.json());
    app.use(
        expressSession({
            store: new expressSession.MemoryStore(),
            secret: 'secret',
            resave: false,
            saveUninitialized: false,
        }),
    );
    app.use(passport.initialize());
    app.use(passport.session());
    app.use((req, _res, next) => {
        req.services = {
            getOauthService: () => ({
                authenticate: async () => {
                    throw new OAuth2Server.UnauthorizedRequestError(
                        'Missing OAuth token',
                    );
                },
                getSiteUrl: () => SITE_ORIGIN,
            }),
            getUserService: () => ({
                getHeadlessServiceAccountSessionUser: async () => ({
                    ...user,
                    serviceAccount: { uuid: SA_UUID, description: 'sa' },
                }),
            }),
        } as never;
        next();
    });
    app.post('/login', (req, res, next) => {
        if (req.body.capture)
            req.session.captureExpiresAt = Date.now() + 60_000;
        if (req.body.serviceAccount)
            req.session.headlessServiceAccount = {
                userUuid: USER_UUID,
                serviceAccountUuid: SA_UUID,
            };
        req.login(
            sessionUser,
            { session: true, keepSessionInfo: true },
            (err) => (err ? next(err) : res.json({})),
        );
    });
    app.use((req, _res, next) => {
        if (req.headers['x-embed'])
            req.account = buildAccount({ accountType: 'jwt' });
        next();
    });
    app.use(sessionAccountMiddleware);
    app.use(createCaptureSessionMiddleware({ featureFlagModel }));

    const router = express.Router();
    for (const [path, authenticate] of [
        ['/:dashboardUuid', allowApiKeyAuthentication],
        ['/:dashboardUuid/optional-token', allowApiKeyAuthenticationIfPresent],
        ['/:dashboardUuid/oauth-only', allowOauthAuthentication],
    ] as const) {
        router.get(path, authenticate, isAuthenticated, (req, res) => {
            const a = req.account!.user.ability;
            res.json({
                type: req.account!.authentication.type,
                view: a.can('view', subject('Dashboard', {})),
                update: a.can('update', subject('Dashboard', {})),
            });
        });
    }
    router.get(
        '/:dashboardUuid/probe/:status',
        allowApiKeyAuthentication,
        isAuthenticated,
        (req, res) => {
            req.account!.user.ability.can('update', subject('Dashboard', {}));
            res.status(Number(req.params.status)).json({});
        },
    );
    router.post(
        '/:dashboardUuid/favorite',
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('FavoritesController.toggleFavorite'),
        (_req, res) => res.json({}),
    );
    router.post(
        '/:dashboardUuid/export',
        allowApiKeyAuthentication,
        requireOperationAccess('dashboardRouter POST /:dashboardUuid/export'),
        isAuthenticated,
        (_req, res) => res.json({}),
    );
    router.patch('/:dashboardUuid/session-only', isAuthenticated, (_req, res) =>
        res.json({}),
    );
    router.get('/:dashboardUuid/falls-through', (_req, _res, next) => next());
    router.get('/:dashboardUuid/raw', (req, res) =>
        res.json({ user: req.user?.userUuid ?? null }),
    );
    app.get('/approval', (req, res) =>
        res.json({ browser: hasApprovalBrowserSession(req) }),
    );
    app.use('/api/v1/dashboards', router);
    app.use('/api/v1/oauth', oauthRouter);
    const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
        res.status(
            error instanceof LightdashError ? error.statusCode : 500,
        ).json({ message: error.message });
    };
    app.use(errorHandler);

    const server: Server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const send = (
        method: string,
        path: string,
        options: { cookie?: string; body?: unknown; embed?: boolean } = {},
    ) =>
        new Promise<{ status: number; body: unknown; cookie?: string }>(
            (resolve, reject) => {
                const req = request(
                    `${origin}${path}`,
                    {
                        method,
                        headers: {
                            'content-type': 'application/json',
                            origin: SITE_ORIGIN,
                            ...(options.cookie && { cookie: options.cookie }),
                            ...(options.embed && { 'x-embed': '1' }),
                        },
                    },
                    (res) => {
                        let data = '';
                        res.on('data', (chunk) => {
                            data += chunk;
                        });
                        res.on('end', () => {
                            try {
                                const isJson =
                                    res.headers['content-type']?.includes(
                                        'application/json',
                                    );
                                resolve({
                                    status: res.statusCode ?? 0,
                                    body:
                                        data && isJson
                                            ? JSON.parse(data)
                                            : data || null,
                                    cookie: res.headers[
                                        'set-cookie'
                                    ]?.[0]?.split(';')[0],
                                });
                            } catch (error) {
                                reject(error);
                            }
                        });
                    },
                );
                req.on('error', reject);
                if (options.body !== undefined)
                    req.write(JSON.stringify(options.body));
                req.end();
            },
        );
    const login = async (body: object) =>
        (await send('POST', '/login', { body })).cookie!;
    return { server, send, login, featureFlagModel };
};

const refusals = () =>
    (vi.mocked(Logger.warn).mock.calls as unknown as [string, object][])
        .filter(([message]) => message === 'access_refusal')
        .map(([, fields]) => fields);

let app: Awaited<ReturnType<typeof startApp>>;
beforeEach(() => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => Logger);
});
afterEach(() => {
    app?.server.close();
    vi.restoreAllMocks();
});

describe.each([
    ['user', {}, 'session'],
    ['service account', { serviceAccount: true }, 'service-account'],
])('enforced capture session of a %s', (_name, login, type) => {
    let cookie: string;
    beforeEach(async () => {
        app = await startApp(false);
        cookie = await app.login({ capture: true, ...login });
    });

    it('reads classified routes with read access only', async () => {
        const read = await app.send('GET', '/api/v1/dashboards/d', { cookie });
        expect(read).toMatchObject({
            status: 200,
            body: { type, view: true, update: false },
        });
        expect(
            (
                await app.send('POST', '/api/v1/dashboards/d/favorite', {
                    cookie,
                })
            ).status,
        ).toBe(403);
        expect(refusals()).toEqual([
            expect.objectContaining({
                credential: 'capture',
                mode: 'enforce',
                routeTemplate: '/api/v1/dashboards/:dashboardUuid/favorite',
                action: 'write',
                subjectType: 'FavoritesController.toggleFavorite',
            }),
        ]);
    });

    it('is anonymous to unclassified routes and logs the ones that fail', async () => {
        expect(
            (
                await app.send('PATCH', '/api/v1/dashboards/d/session-only', {
                    cookie,
                })
            ).status,
        ).toBe(401);
        expect(
            (await app.send('GET', '/api/v1/dashboards/d/raw', { cookie }))
                .body,
        ).toEqual({ user: null });
        expect(refusals()).toEqual([
            {
                credential: 'capture',
                mode: 'enforce',
                userUuid: USER_UUID,
                organizationUuid: ORG_UUID,
                method: 'PATCH',
                routeTemplate: '/api/v1/dashboards/:dashboardUuid/session-only',
                toolName: null,
                action: 'request',
                subjectType: 'UnclassifiedRoute',
                statusCode: 401,
            },
        ]);
    });

    it('logs an unclassified /api route that leaves its router unanswered', async () => {
        expect(
            (
                await app.send('GET', '/api/v1/dashboards/d/falls-through', {
                    cookie,
                })
            ).status,
        ).toBe(404);
        expect(refusals()).toEqual([
            expect.objectContaining({
                credential: 'capture',
                routeTemplate:
                    '/api/v1/dashboards/:dashboardUuid/falls-through',
                subjectType: 'UnclassifiedRoute',
                statusCode: 404,
            }),
        ]);
    });

    it('cannot start another capture', async () => {
        expect(
            (await app.send('POST', '/api/v1/dashboards/d/export', { cookie }))
                .status,
        ).toBe(403);
    });

    it.each([200, 400, 500])(
        'does not log a probed write right when the request ends %s',
        async (status) => {
            await app.send('GET', `/api/v1/dashboards/d/probe/${status}`, {
                cookie,
            });
            expect(refusals()).toEqual([]);
        },
    );

    it('logs a probed write right when the request is forbidden', async () => {
        await app.send('GET', '/api/v1/dashboards/d/probe/403', { cookie });
        expect(refusals()).toEqual([
            expect.objectContaining({
                mode: 'enforce',
                action: 'update',
                subjectType: 'Dashboard',
                statusCode: 403,
            }),
        ]);
    });
});

it.each(['optional-token', 'oauth-only'])(
    'restores read access for capture sessions on %s routes',
    async (path) => {
        app = await startApp(false);
        const cookie = await app.login({ capture: true });
        expect(
            await app.send('GET', `/api/v1/dashboards/d/${path}`, { cookie }),
        ).toMatchObject({
            status: 200,
            body: { type: 'session', view: true, update: false },
        });
    },
);

describe('capture session in log mode', () => {
    let cookie: string;
    beforeEach(async () => {
        app = await startApp(true);
        cookie = await app.login({ capture: true });
    });

    it('keeps full rights and logs what enforce would refuse', async () => {
        expect(
            (
                await app.send('POST', '/api/v1/dashboards/d/favorite', {
                    cookie,
                })
            ).status,
        ).toBe(200);
        expect(
            (
                await app.send('PATCH', '/api/v1/dashboards/d/session-only', {
                    cookie,
                })
            ).status,
        ).toBe(200);
        expect(refusals()).toEqual([
            expect.objectContaining({
                mode: 'log',
                subjectType: 'FavoritesController.toggleFavorite',
            }),
            expect.objectContaining({
                mode: 'log',
                subjectType: 'UnclassifiedRoute',
            }),
        ]);
        expect(app.featureFlagModel.get).toHaveBeenCalledWith({
            user: { organizationUuid: ORG_UUID },
            featureFlagId: FeatureFlags.CaptureAccessLimitLogOnly,
        });
    });

    it('is still not a person who can approve', async () => {
        expect((await app.send('GET', '/approval', { cookie })).body).toEqual({
            browser: false,
        });
    });

    it.each(['GET', 'POST'])(
        'refuses OAuth authorization via %s',
        async (method) => {
            expect(
                await app.send(method, '/api/v1/oauth/authorize', {
                    cookie,
                    ...(method === 'POST' && { body: {} }),
                }),
            ).toMatchObject({
                status: 403,
                body: { message: ACCESS_LIMIT_REFUSAL },
            });
        },
    );

    it('still cannot start another capture', async () => {
        expect(
            (await app.send('POST', '/api/v1/dashboards/d/export', { cookie }))
                .status,
        ).toBe(403);
    });
});

test('refuses a capture session sent with an embed token', async () => {
    app = await startApp(false);
    const cookie = await app.login({ capture: true });
    expect(
        (await app.send('GET', '/api/v1/dashboards/d', { cookie, embed: true }))
            .status,
    ).toBe(403);
});

test('enforces the capture limit when the session has no organization', async () => {
    app = await startApp(true, { ...user, organizationUuid: undefined });
    const cookie = await app.login({ capture: true });
    expect(
        (
            await app.send('PATCH', '/api/v1/dashboards/d/session-only', {
                cookie,
            })
        ).status,
    ).toBe(401);
    expect(app.featureFlagModel.get).not.toHaveBeenCalled();
});

test('refuses a capture mark for a different service account', async () => {
    const serviceAccountUser = {
        ...user,
        serviceAccount: { uuid: SA_UUID, description: 'sa' },
    };
    const featureFlagModel = {
        get: vi.fn().mockResolvedValue({
            id: FeatureFlags.CaptureAccessLimitLogOnly,
            enabled: false,
        }),
    };
    const next = vi.fn();
    await createCaptureSessionMiddleware({ featureFlagModel })(
        {
            user: serviceAccountUser,
            account: fromServiceAccount(serviceAccountUser, ''),
            session: {
                captureExpiresAt: Date.now() + 60_000,
                headlessServiceAccount: {
                    userUuid: USER_UUID,
                    serviceAccountUuid: 'different-service-account',
                },
            },
        } as never,
        { on: vi.fn() } as never,
        next,
    );
    expect(next).toHaveBeenCalledExactlyOnceWith(expect.any(ForbiddenError));
});

test('leaves other sessions untouched', async () => {
    app = await startApp(false);
    const cookie = await app.login({});
    expect(
        (await app.send('GET', '/api/v1/dashboards/d', { cookie })).body,
    ).toEqual({ type: 'session', view: true, update: true });
    expect(
        (
            await app.send('PATCH', '/api/v1/dashboards/d/session-only', {
                cookie,
            })
        ).status,
    ).toBe(200);
    expect((await app.send('GET', '/approval', { cookie })).body).toEqual({
        browser: true,
    });
    expect(app.featureFlagModel.get).not.toHaveBeenCalled();
    expect(refusals()).toEqual([]);
});
