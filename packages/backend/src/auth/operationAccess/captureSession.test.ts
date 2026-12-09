import { Ability, subject } from '@casl/ability';
import {
    FeatureFlags,
    LightdashError,
    OrganizationMemberRole,
    type PossibleAbilities,
    type SessionUser,
} from '@lightdash/common';
import express, { type ErrorRequestHandler } from 'express';
import expressSession from 'express-session';
import { once } from 'node:events';
import { request, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { Passport } from 'passport';
import { hasApprovalBrowserSession } from '../../controllers/authentication/agentConnectionApproval';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
} from '../../controllers/authentication/middlewares';
import Logger from '../../logging/logger';
import { sessionAccountMiddleware } from '../../middlewares/accountMiddleware';
import { buildAccount } from '../account/account.mock';
import {
    createCaptureSessionMiddleware,
    parseCaptureSessionMark,
} from './captureSession';
import { requireOperationAccess } from './guardedOperations';

const ORG_UUID = 'org-uuid';
const USER_UUID = 'user-uuid';
const SA_UUID = 'sa-uuid';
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

const startApp = async (logOnly: boolean) => {
    const featureFlagModel = {
        get: vi.fn(async () => ({
            id: FeatureFlags.CaptureAccessLimitLogOnly,
            enabled: logOnly,
        })),
    };
    const passport = new Passport();
    passport.serializeUser((_user, done) => done(null, USER_UUID));
    passport.deserializeUser((_id, done) => done(null, user));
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
        req.login(user, { session: true, keepSessionInfo: true }, (err) =>
            err ? next(err) : res.json({}),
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
    router.get(
        '/:dashboardUuid',
        allowApiKeyAuthentication,
        isAuthenticated,
        (req, res) => {
            const a = req.account!.user.ability;
            res.json({
                type: req.account!.authentication.type,
                view: a.can('view', subject('Dashboard', {})),
                update: a.can('update', subject('Dashboard', {})),
            });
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
    router.get('/:dashboardUuid/raw', (req, res) =>
        res.json({ user: req.user?.userUuid ?? null }),
    );
    app.get('/approval', (req, res) =>
        res.json({ browser: hasApprovalBrowserSession(req) }),
    );
    app.use('/api/v1/dashboards', router);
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
                            ...(options.cookie && { cookie: options.cookie }),
                            ...(options.embed && { 'x-embed': '1' }),
                        },
                    },
                    (res) => {
                        let data = '';
                        res.on('data', (chunk) => {
                            data += chunk;
                        });
                        res.on('end', () =>
                            resolve({
                                status: res.statusCode ?? 0,
                                body: data ? JSON.parse(data) : null,
                                cookie: res.headers['set-cookie']?.[0]?.split(
                                    ';',
                                )[0],
                            }),
                        );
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

test('parses the capture session mark from the login fields', () => {
    expect(parseCaptureSessionMark({})).toBeNull();
    expect(parseCaptureSessionMark({ captureExpiresAt: 1 })).toEqual({
        actor: { type: 'user' },
    });
    expect(
        parseCaptureSessionMark({
            captureExpiresAt: 1,
            headlessServiceAccount: {
                userUuid: USER_UUID,
                serviceAccountUuid: SA_UUID,
            },
        }),
    ).toEqual({
        actor: { type: 'service-account', serviceAccountUuid: SA_UUID },
    });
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
                routeTemplate: '/api/v1/dashboards/:dashboardUuid',
                action: 'update',
                subjectType: 'Dashboard',
            }),
            expect.objectContaining({
                credential: 'capture',
                mode: 'enforce',
                routeTemplate: '/api/v1/dashboards/:dashboardUuid/favorite',
                action: 'write',
                subjectType: 'FavoritesController.toggleFavorite',
            }),
        ]);
    });

    it('is anonymous to unclassified routes and logs them', async () => {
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
            },
            expect.objectContaining({
                method: 'GET',
                routeTemplate: '/api/v1/dashboards/:dashboardUuid/raw',
            }),
        ]);
    });

    it('cannot start another capture', async () => {
        expect(
            (await app.send('POST', '/api/v1/dashboards/d/export', { cookie }))
                .status,
        ).toBe(403);
    });
});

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
