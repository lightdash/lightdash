import {
    AuthorizationError,
    defineUserAbility,
    OrganizationMemberRole,
    ParameterError,
    type SessionUser,
} from '@lightdash/common';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fromSession } from '../../../auth/account';
import { aiAgentMcpOAuthCallbackRouter } from '../../../routers/aiAgentMcpServerRouter';
import {
    type AiMcpCredential,
    type AiMcpOAuthCredentialPayload,
} from '../../models/AiAgentModel';
import {
    createMcpOAuthSessionNonce,
    storeMcpOAuthSessionNonce,
    verifyMcpOAuthSessionNonce,
    type McpOAuthPendingState,
} from '../ai/mcpOAuthSession';
import { AiAgentService } from './AiAgentService';

vi.mock('../ai/AiAgentMcpRuntimeClient', () => ({
    AiAgentMcpRuntimeClient: vi
        .fn()
        // eslint-disable-next-line prefer-arrow-callback
        .mockImplementation(function MockAiAgentMcpRuntimeClient() {
            return {};
        }),
}));

const PROJECT_UUID = '00000000-0000-4000-8000-000000000001';
const ORG_UUID = '00000000-0000-4000-8000-000000000002';
const SERVER_UUID = '00000000-0000-4000-8000-000000000003';
const ATTACKER_UUID = '00000000-0000-4000-8000-00000000000a';
const VICTIM_UUID = '00000000-0000-4000-8000-00000000000b';

const makeUser = (
    userUuid: string,
    role: OrganizationMemberRole = OrganizationMemberRole.ADMIN,
): SessionUser => ({
    userUuid,
    email: `${userUuid}@example.com`,
    firstName: 'Test',
    lastName: 'User',
    organizationUuid: ORG_UUID,
    organizationName: 'Test Org',
    organizationCreatedAt: new Date(),
    isTrackingAnonymized: false,
    isMarketingOptedIn: false,
    avatarUrl: null,
    avatarGradient: null,
    timezone: null,
    isSetupComplete: true,
    userId: 1,
    role,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ability: defineUserAbility(
        {
            organizationUuid: ORG_UUID,
            userUuid,
            role,
        },
        [],
    ),
    abilityRules: [],
});

const buildHarness = (initialCredential: AiMcpCredential) => {
    let storedCredential: AiMcpCredential = structuredClone(initialCredential);

    const aiAgentModel = {
        getOauthCredentialByState: vi.fn(
            async ({ state }: { serverUuid: string; state: string }) =>
                storedCredential.credentials.type === 'oauth' &&
                storedCredential.credentials.state === state
                    ? storedCredential
                    : undefined,
        ),
        upsertCredential: vi.fn(
            async (args: {
                credentials: AiMcpOAuthCredentialPayload;
                userUuid?: string | null;
                actorUserUuid?: string | null;
            }) => {
                storedCredential = {
                    ...storedCredential,
                    credentials: structuredClone(args.credentials),
                    updatedByUserUuid: args.actorUserUuid ?? null,
                };
                return storedCredential;
            },
        ),
        getMcpServer: vi.fn().mockResolvedValue({
            uuid: SERVER_UUID,
            projectUuid: PROJECT_UUID,
            name: 'Mock MCP',
            url: 'https://mcp.example.com/mcp',
            authType: 'oauth',
            allowOAuthCredentialSharing: true,
        }),
    };

    const projectModel = {
        getSummary: vi.fn().mockResolvedValue({
            projectUuid: PROJECT_UUID,
            organizationUuid: ORG_UUID,
            name: 'Test Project',
            type: 'DEFAULT',
        }),
    };

    const completeOAuthConnection = vi.fn().mockResolvedValue(undefined);
    const service = new AiAgentService({
        aiAgentModel,
        projectModel,
        lightdashConfig: {
            siteUrl: 'https://app.example.com',
            ai: { copilot: { enabled: true } },
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    Reflect.set(service, 'aiAgentMcpRuntimeClient', {
        completeOAuthConnection,
    });
    vi.spyOn(service, 'getIsCopilotEnabled').mockResolvedValue(true);
    vi.spyOn(
        service as unknown as {
            discoverMcpServerTools: () => Promise<unknown[]>;
        },
        'discoverMcpServerTools',
    ).mockResolvedValue([]);

    return {
        service,
        aiAgentModel,
        completeOAuthConnection,
        getStoredCredential: () => storedCredential,
    };
};

describe('MCP OAuth callback ownership and session binding', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('rejects unauthenticated completion of a personal MCP OAuth flow and clears pending state', async () => {
        const { nonceHash } = createMcpOAuthSessionNonce();
        const state = `${SERVER_UUID}.pending-state`;
        const { service, completeOAuthConnection, getStoredCredential } =
            buildHarness({
                uuid: 'cred-1',
                mcpServerUuid: SERVER_UUID,
                credentialScope: 'user',
                userUuid: ATTACKER_UUID,
                createdByUserUuid: ATTACKER_UUID,
                updatedByUserUuid: ATTACKER_UUID,
                createdAt: new Date(),
                updatedAt: new Date(),
                credentials: {
                    type: 'oauth',
                    credentialScope: 'user',
                    connectionStatus: 'connecting',
                    state,
                    codeVerifier: 'pkce-verifier',
                    oauthInitiatorUserUuid: ATTACKER_UUID,
                    oauthSessionNonceHash: nonceHash,
                },
            });

        await expect(
            service.completeMcpOAuthConnection({
                code: 'victim-auth-code',
                state,
                callbackUser: null,
                sessionNonce: null,
            }),
        ).rejects.toThrow(AuthorizationError);

        expect(completeOAuthConnection).not.toHaveBeenCalled();

        const after = getStoredCredential();
        expect(after.credentials.type).toBe('oauth');
        if (after.credentials.type === 'oauth') {
            expect(after.credentials.tokens).toBeUndefined();
            expect(after.credentials.state).toBeUndefined();
            expect(after.credentials.codeVerifier).toBeUndefined();
            expect(after.credentials.oauthInitiatorUserUuid).toBeUndefined();
            expect(after.credentials.oauthSessionNonceHash).toBeUndefined();
            expect(after.credentials.connectionStatus).toBe('not_connected');
        }
    });

    it('rejects cross-user completion when a different signed-in user finishes the callback', async () => {
        const { nonce, nonceHash } = createMcpOAuthSessionNonce();
        const state = `${SERVER_UUID}.cross-user-state`;
        const victim = makeUser(VICTIM_UUID, OrganizationMemberRole.VIEWER);
        const { service, completeOAuthConnection, getStoredCredential } =
            buildHarness({
                uuid: 'cred-1',
                mcpServerUuid: SERVER_UUID,
                credentialScope: 'user',
                userUuid: ATTACKER_UUID,
                createdByUserUuid: ATTACKER_UUID,
                updatedByUserUuid: ATTACKER_UUID,
                createdAt: new Date(),
                updatedAt: new Date(),
                credentials: {
                    type: 'oauth',
                    credentialScope: 'user',
                    connectionStatus: 'connecting',
                    state,
                    codeVerifier: 'pkce-verifier',
                    oauthInitiatorUserUuid: ATTACKER_UUID,
                    oauthSessionNonceHash: nonceHash,
                },
            });

        await expect(
            service.completeMcpOAuthConnection({
                code: 'victim-auth-code',
                state,
                callbackUser: victim,
                sessionNonce: nonce,
            }),
        ).rejects.toThrow(AuthorizationError);

        expect(completeOAuthConnection).not.toHaveBeenCalled();
        const after = getStoredCredential();
        if (after.credentials.type === 'oauth') {
            expect(after.credentials.tokens).toBeUndefined();
            expect(after.credentials.state).toBeUndefined();
        }
    });

    it('rejects completion from a different browser session of the same user and preserves existing tokens on reconnect', async () => {
        const { nonceHash } = createMcpOAuthSessionNonce();
        const state = `${SERVER_UUID}.different-session-state`;
        const initiator = makeUser(ATTACKER_UUID);
        const { service, completeOAuthConnection, getStoredCredential } =
            buildHarness({
                uuid: 'cred-1',
                mcpServerUuid: SERVER_UUID,
                credentialScope: 'user',
                userUuid: ATTACKER_UUID,
                createdByUserUuid: ATTACKER_UUID,
                updatedByUserUuid: ATTACKER_UUID,
                createdAt: new Date(),
                updatedAt: new Date(),
                credentials: {
                    type: 'oauth',
                    credentialScope: 'user',
                    connectionStatus: 'connecting',
                    state,
                    codeVerifier: 'pkce-verifier',
                    oauthInitiatorUserUuid: ATTACKER_UUID,
                    oauthSessionNonceHash: nonceHash,
                    tokens: {
                        accessToken: 'existing-token',
                        tokenType: 'Bearer',
                    },
                },
            });

        await expect(
            service.completeMcpOAuthConnection({
                code: 'auth-code',
                state,
                callbackUser: initiator,
                sessionNonce: 'wrong-session-nonce',
            }),
        ).rejects.toThrow(AuthorizationError);

        expect(completeOAuthConnection).not.toHaveBeenCalled();

        const after = getStoredCredential();
        if (after.credentials.type === 'oauth') {
            expect(after.credentials.tokens?.accessToken).toBe(
                'existing-token',
            );
            expect(after.credentials.connectionStatus).toBe('connected');
            expect(after.credentials.state).toBeUndefined();
        }

        // Pending state was cleared so a replay cannot succeed either.
        await expect(
            service.completeMcpOAuthConnection({
                code: 'auth-code',
                state,
                callbackUser: initiator,
                sessionNonce: 'wrong-session-nonce',
            }),
        ).rejects.toThrow(ParameterError);
    });

    it('rejects cross-user completion for shared MCP OAuth credentials even by another admin', async () => {
        const { nonceHash } = createMcpOAuthSessionNonce();
        const state = `${SERVER_UUID}.shared-state`;
        const otherAdmin = makeUser(VICTIM_UUID, OrganizationMemberRole.ADMIN);
        const { service, completeOAuthConnection, getStoredCredential } =
            buildHarness({
                uuid: 'cred-shared',
                mcpServerUuid: SERVER_UUID,
                credentialScope: 'shared',
                userUuid: null,
                createdByUserUuid: ATTACKER_UUID,
                updatedByUserUuid: ATTACKER_UUID,
                createdAt: new Date(),
                updatedAt: new Date(),
                credentials: {
                    type: 'oauth',
                    credentialScope: 'shared',
                    connectionStatus: 'connecting',
                    state,
                    codeVerifier: 'pkce-verifier',
                    oauthInitiatorUserUuid: ATTACKER_UUID,
                    oauthSessionNonceHash: nonceHash,
                },
            });

        await expect(
            service.completeMcpOAuthConnection({
                code: 'victim-auth-code',
                state,
                callbackUser: otherAdmin,
                sessionNonce: null,
            }),
        ).rejects.toThrow(AuthorizationError);

        expect(completeOAuthConnection).not.toHaveBeenCalled();
        const after = getStoredCredential();
        if (after.credentials.type === 'oauth') {
            expect(after.credentials.tokens).toBeUndefined();
            expect(after.credentials.state).toBeUndefined();
        }
    });

    it('allows completion when the initiating user completes in the same browser session', async () => {
        const { nonce, nonceHash } = createMcpOAuthSessionNonce();
        const state = `${SERVER_UUID}.valid-state`;
        const initiator = makeUser(
            ATTACKER_UUID,
            OrganizationMemberRole.VIEWER,
        );
        const { service, completeOAuthConnection } = buildHarness({
            uuid: 'cred-1',
            mcpServerUuid: SERVER_UUID,
            credentialScope: 'user',
            userUuid: ATTACKER_UUID,
            createdByUserUuid: ATTACKER_UUID,
            updatedByUserUuid: ATTACKER_UUID,
            createdAt: new Date(),
            updatedAt: new Date(),
            credentials: {
                type: 'oauth',
                credentialScope: 'user',
                connectionStatus: 'connecting',
                state,
                codeVerifier: 'pkce-verifier',
                oauthInitiatorUserUuid: ATTACKER_UUID,
                oauthSessionNonceHash: nonceHash,
            },
        });

        await service.completeMcpOAuthConnection({
            code: 'valid-code',
            state,
            callbackUser: initiator,
            sessionNonce: nonce,
        });

        expect(completeOAuthConnection).toHaveBeenCalledWith(
            expect.objectContaining({
                projectUuid: PROJECT_UUID,
                mcpServerUuid: SERVER_UUID,
                code: 'valid-code',
            }),
        );
    });

    it('rejects end-to-end when an attacker starts OAuth and a different user completes the callback, leaving neither credential with tokens', async () => {
        const attacker = makeUser(ATTACKER_UUID, OrganizationMemberRole.VIEWER);
        const victim = makeUser(VICTIM_UUID, OrganizationMemberRole.VIEWER);
        const credentialsByUser = new Map<string, AiMcpCredential>();
        credentialsByUser.set(VICTIM_UUID, {
            uuid: 'cred-victim',
            mcpServerUuid: SERVER_UUID,
            credentialScope: 'user',
            userUuid: VICTIM_UUID,
            createdByUserUuid: VICTIM_UUID,
            updatedByUserUuid: VICTIM_UUID,
            createdAt: new Date(),
            updatedAt: new Date(),
            credentials: {
                type: 'oauth',
                credentialScope: 'user',
                connectionStatus: 'not_connected',
            },
        });

        const serverRecord = {
            uuid: SERVER_UUID,
            projectUuid: PROJECT_UUID,
            name: 'Mock MCP',
            url: 'https://mcp.example.com/mcp',
            authType: 'oauth' as const,
            allowOAuthCredentialSharing: false,
        };
        const aiAgentModel = {
            getMcpServer: vi.fn().mockResolvedValue(serverRecord),
            getOauthCredentialByState: vi.fn(
                async ({ state }: { serverUuid: string; state: string }) =>
                    [...credentialsByUser.values()].find(
                        (cred) =>
                            cred.credentials.type === 'oauth' &&
                            cred.credentials.state === state,
                    ),
            ),
            upsertCredential: vi.fn(
                async (args: {
                    serverUuid: string;
                    scope: 'user' | 'shared';
                    credentials: AiMcpOAuthCredentialPayload;
                    userUuid?: string | null;
                    actorUserUuid?: string | null;
                }) => {
                    const key = args.userUuid ?? 'shared';
                    const existing = credentialsByUser.get(key);
                    const next: AiMcpCredential = {
                        uuid: existing?.uuid ?? `cred-${key}`,
                        mcpServerUuid: args.serverUuid,
                        credentialScope: args.scope,
                        userUuid: args.userUuid ?? null,
                        createdByUserUuid:
                            existing?.createdByUserUuid ??
                            args.actorUserUuid ??
                            null,
                        updatedByUserUuid: args.actorUserUuid ?? null,
                        createdAt: existing?.createdAt ?? new Date(),
                        updatedAt: new Date(),
                        credentials: structuredClone(args.credentials),
                    };
                    credentialsByUser.set(key, next);
                    return next;
                },
            ),
        };
        const projectModel = {
            getSummary: vi.fn().mockResolvedValue({
                projectUuid: PROJECT_UUID,
                organizationUuid: ORG_UUID,
                name: 'Test Project',
                type: 'DEFAULT',
            }),
        };
        const completeOAuthConnection = vi.fn().mockResolvedValue(undefined);
        const startOAuthConnection = vi.fn(
            async (args: {
                mcpServerUuid: string;
                actorUserUuid: string;
                oauthSessionNonceHash: string;
                onState?: (state: string) => void;
            }) => {
                const state = `${args.mcpServerUuid}.attacker-started-state`;
                await aiAgentModel.upsertCredential({
                    serverUuid: args.mcpServerUuid,
                    scope: 'user',
                    userUuid: args.actorUserUuid,
                    actorUserUuid: args.actorUserUuid,
                    credentials: {
                        type: 'oauth',
                        credentialScope: 'user',
                        connectionStatus: 'connecting',
                        state,
                        codeVerifier: 'pkce-verifier',
                        oauthInitiatorUserUuid: args.actorUserUuid,
                        oauthSessionNonceHash: args.oauthSessionNonceHash,
                    },
                });
                args.onState?.(state);
                return `https://provider.example/authorize?state=${encodeURIComponent(state)}`;
            },
        );

        const service = new AiAgentService({
            aiAgentModel,
            projectModel,
            lightdashConfig: {
                siteUrl: 'https://app.example.com',
                ai: { copilot: { enabled: true } },
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
        Reflect.set(service, 'aiAgentMcpRuntimeClient', {
            startOAuthConnection,
            completeOAuthConnection,
        });
        vi.spyOn(service, 'getIsCopilotEnabled').mockResolvedValue(true);

        const { nonceHash } = createMcpOAuthSessionNonce();
        let capturedState: string | undefined;
        await service.startMcpOAuthConnection(
            attacker,
            PROJECT_UUID,
            SERVER_UUID,
            { credentialScope: 'user' },
            {
                oauthSessionNonceHash: nonceHash,
                onState: (state) => {
                    capturedState = state;
                },
            },
        );
        expect(capturedState).toBe(`${SERVER_UUID}.attacker-started-state`);

        await expect(
            service.completeMcpOAuthConnection({
                code: 'victim-code',
                state: capturedState,
                callbackUser: victim,
                sessionNonce: null,
            }),
        ).rejects.toThrow(AuthorizationError);

        expect(completeOAuthConnection).not.toHaveBeenCalled();

        const attackerCred = credentialsByUser.get(ATTACKER_UUID);
        const victimCred = credentialsByUser.get(VICTIM_UUID);
        expect(attackerCred?.credentials.type).toBe('oauth');
        if (attackerCred?.credentials.type === 'oauth') {
            expect(attackerCred.credentials.tokens).toBeUndefined();
            expect(attackerCred.credentials.state).toBeUndefined();
        }
        expect(victimCred?.credentials.type).toBe('oauth');
        if (victimCred?.credentials.type === 'oauth') {
            expect(victimCred.credentials.tokens).toBeUndefined();
        }
    });
});

describe('aiAgentMcpOAuthCallbackRouter', () => {
    const getFromApp = async (
        app: express.Express,
        path: string,
    ): Promise<{ status: number; location: string | null }> => {
        const server = http.createServer(app);
        await new Promise<void>((resolve) => {
            server.listen(0, '127.0.0.1', resolve);
        });
        try {
            const { port } = server.address() as AddressInfo;
            return await new Promise<{
                status: number;
                location: string | null;
            }>((resolve, reject) => {
                http.get(
                    `http://127.0.0.1:${port}${path}`,
                    { agent: false },
                    (res) => {
                        res.resume();
                        resolve({
                            status: res.statusCode ?? 0,
                            location: res.headers.location ?? null,
                        });
                    },
                ).on('error', reject);
            });
        } finally {
            server.closeAllConnections();
            await new Promise<void>((resolve) => {
                server.close(() => resolve());
            });
        }
    };

    const buildRouterApp = (args: {
        sessionUser?: SessionUser;
        session?: {
            mcpOAuthPending?: Record<string, McpOAuthPendingState>;
            save?: (cb: (err?: unknown) => void) => void;
        };
        completeMcpOAuthConnection?: ReturnType<typeof vi.fn>;
        startMcpOAuthConnection?: ReturnType<typeof vi.fn>;
    }) => {
        const app = express();
        const completeSpy =
            args.completeMcpOAuthConnection ??
            vi.fn().mockResolvedValue(undefined);
        const startSpy =
            args.startMcpOAuthConnection ??
            vi
                .fn()
                .mockImplementation(
                    async (
                        _user: SessionUser,
                        _projectUuid: string,
                        mcpServerUuid: string,
                        _body: unknown,
                        options: { onState?: (state: string) => void },
                    ) => {
                        options.onState?.(`${mcpServerUuid}.started-state`);
                        return 'https://provider.example/authorize?state=started';
                    },
                );
        const sessionObj = args.session ?? {};
        sessionObj.save = sessionObj.save ?? ((cb) => cb());

        app.use((req, _res, next) => {
            Object.assign(req, {
                session: sessionObj,
                account: args.sessionUser
                    ? fromSession(args.sessionUser, '')
                    : undefined,
                services: {
                    getAiAgentService: () => ({
                        completeMcpOAuthConnection: completeSpy,
                        startMcpOAuthConnection: startSpy,
                    }),
                },
            });
            next();
        });
        app.use('/api/v1', aiAgentMcpOAuthCallbackRouter);
        return { app, completeSpy, startSpy, sessionObj };
    };

    it('consumes the session nonce once on callback so replays send no nonce', async () => {
        const user = makeUser(ATTACKER_UUID);
        const state = `${SERVER_UUID}.router-state`;
        const session: {
            mcpOAuthPending?: Record<string, McpOAuthPendingState>;
        } = {};
        storeMcpOAuthSessionNonce(
            session as unknown as express.Request['session'],
            state,
            'session-nonce-1',
        );

        const { app, completeSpy } = buildRouterApp({
            sessionUser: user,
            session,
        });

        const first = await getFromApp(
            app,
            `/api/v1/aiAgents/mcp/oauth/callback?code=c1&state=${encodeURIComponent(state)}`,
        );
        expect(first.status).toBe(302);
        expect(first.location).toContain('/auth/popup/success');
        expect(completeSpy).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                code: 'c1',
                state,
                sessionNonce: 'session-nonce-1',
                callbackUser: expect.objectContaining({
                    userUuid: ATTACKER_UUID,
                }),
            }),
        );

        await getFromApp(
            app,
            `/api/v1/aiAgents/mcp/oauth/callback?code=c1&state=${encodeURIComponent(state)}`,
        );
        expect(completeSpy).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
                state,
                sessionNonce: null,
            }),
        );
    });

    it('redirects unauthenticated authorize requests to login before starting OAuth', async () => {
        const { app, startSpy } = buildRouterApp({});

        const res = await getFromApp(
            app,
            `/api/v1/aiAgents/mcp/oauth/authorize?projectUuid=${PROJECT_UUID}&mcpServerUuid=${SERVER_UUID}`,
        );

        expect(res.status).toBe(302);
        expect(res.location).toBe(
            `/login?redirect=${encodeURIComponent(`/api/v1/aiAgents/mcp/oauth/authorize?projectUuid=${PROJECT_UUID}&mcpServerUuid=${SERVER_UUID}`)}`,
        );
        expect(startSpy).not.toHaveBeenCalled();
    });

    it('binds a session nonce and redirects to the provider on authenticated authorize requests', async () => {
        const user = makeUser(ATTACKER_UUID);
        const session: {
            mcpOAuthPending?: Record<string, McpOAuthPendingState>;
        } = {};
        const { app, startSpy } = buildRouterApp({
            sessionUser: user,
            session,
        });

        const res = await getFromApp(
            app,
            `/api/v1/aiAgents/mcp/oauth/authorize?projectUuid=${PROJECT_UUID}&mcpServerUuid=${SERVER_UUID}`,
        );

        expect(res.status).toBe(302);
        expect(res.location).toBe(
            'https://provider.example/authorize?state=started',
        );
        expect(startSpy).toHaveBeenCalledTimes(1);
        const startOptions = startSpy.mock.calls[0][4] as {
            oauthSessionNonceHash: string;
        };
        const storedNonce =
            session.mcpOAuthPending?.[`${SERVER_UUID}.started-state`]?.nonce;
        expect(
            verifyMcpOAuthSessionNonce(
                storedNonce,
                startOptions.oauthSessionNonceHash,
            ),
        ).toBe(true);
    });
});
