import {
    AuthorizationError,
    ForbiddenError,
    ParameterError,
} from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import { resolveDatabricksOAuthFlow } from './databricksOAuthFlow';

const HOST = 'dbc-123.cloud.databricks.com';
const OTHER_HOST = 'dbc-999.cloud.databricks.com';
const PROJECT_UUID = 'project-uuid';

const createDeps = (
    overrides: {
        instanceClientId?: string;
        projectClientId?: string | null;
    } = {},
) => ({
    instance: {
        clientId: overrides.instanceClientId,
        clientSecret: overrides.instanceClientId
            ? 'instance-client-secret'
            : undefined,
    },
    getProjectConfig: vi.fn(async (_projectUuid: string) => ({
        serverHostName: HOST,
        userOauthClientId: overrides.projectClientId ?? null,
    })),
    assertCanUseUnsavedClient: vi.fn(
        async (_projectUuid: string | undefined) => {},
    ),
});

describe('resolveDatabricksOAuthFlow', () => {
    describe('login', () => {
        it('signs in with the client saved on the project', async () => {
            const deps = createDeps({
                instanceClientId: 'instance-client-id',
                projectClientId: 'project-client-id',
            });
            const flow = await resolveDatabricksOAuthFlow(
                { phase: 'login', query: { projectUuid: PROJECT_UUID } },
                deps,
            );

            expect(flow).toMatchObject({
                clientId: 'project-client-id',
                clientSecret: undefined,
                authorizationURL: `https://${HOST}/oidc/v1/authorize`,
                tokenURL: `https://${HOST}/oidc/v1/token`,
                session: {
                    projectUuid: PROJECT_UUID,
                    serverHostName: undefined,
                    userOauthClientId: undefined,
                },
            });
            expect(deps.assertCanUseUnsavedClient).not.toHaveBeenCalled();
        });

        it('falls back to the instance client for a project without one', async () => {
            const flow = await resolveDatabricksOAuthFlow(
                { phase: 'login', query: { projectUuid: PROJECT_UUID } },
                createDeps({ instanceClientId: 'instance-client-id' }),
            );

            expect(flow).toMatchObject({
                clientId: 'instance-client-id',
                clientSecret: 'instance-client-secret',
            });
        });

        it('takes the workspace from the project, not from the caller', async () => {
            const flow = await resolveDatabricksOAuthFlow(
                {
                    phase: 'login',
                    query: {
                        projectUuid: PROJECT_UUID,
                        serverHostName: OTHER_HOST,
                    },
                },
                createDeps({ projectClientId: 'project-client-id' }),
            );

            expect(flow?.issuer).toBe(`https://${HOST}`);
        });

        it('fails when neither the project nor the instance has a client', async () => {
            await expect(
                resolveDatabricksOAuthFlow(
                    { phase: 'login', query: { projectUuid: PROJECT_UUID } },
                    createDeps(),
                ),
            ).rejects.toThrow(AuthorizationError);
        });

        it('checks permission before using a client that is not saved', async () => {
            const deps = createDeps({ projectClientId: 'project-client-id' });
            const flow = await resolveDatabricksOAuthFlow(
                {
                    phase: 'login',
                    query: {
                        projectUuid: PROJECT_UUID,
                        userOauthClientId: 'unsaved-client-id',
                    },
                },
                deps,
            );

            expect(deps.assertCanUseUnsavedClient).toHaveBeenCalledWith(
                PROJECT_UUID,
            );
            expect(flow).toMatchObject({
                clientId: 'unsaved-client-id',
                clientSecret: undefined,
                session: {
                    projectUuid: PROJECT_UUID,
                    userOauthClientId: 'unsaved-client-id',
                },
            });
        });

        it('refuses an unsaved client from someone who cannot configure the project', async () => {
            const deps = createDeps({ instanceClientId: 'instance-client-id' });
            deps.assertCanUseUnsavedClient.mockRejectedValue(
                new ForbiddenError(),
            );

            await expect(
                resolveDatabricksOAuthFlow(
                    {
                        phase: 'login',
                        query: {
                            projectUuid: PROJECT_UUID,
                            userOauthClientId: 'unsaved-client-id',
                        },
                    },
                    deps,
                ),
            ).rejects.toThrow(ForbiddenError);
        });

        it('needs no extra permission to name the client already saved', async () => {
            const deps = createDeps({ projectClientId: 'project-client-id' });
            const flow = await resolveDatabricksOAuthFlow(
                {
                    phase: 'login',
                    query: {
                        projectUuid: PROJECT_UUID,
                        userOauthClientId: 'project-client-id',
                    },
                },
                deps,
            );

            expect(deps.assertCanUseUnsavedClient).not.toHaveBeenCalled();
            expect(flow?.session.userOauthClientId).toBeUndefined();
        });

        it('lets a project creator try a client before the project exists', async () => {
            const deps = createDeps();
            const flow = await resolveDatabricksOAuthFlow(
                {
                    phase: 'login',
                    query: {
                        serverHostName: HOST,
                        userOauthClientId: 'unsaved-client-id',
                    },
                },
                deps,
            );

            expect(deps.assertCanUseUnsavedClient).toHaveBeenCalledWith(
                undefined,
            );
            expect(deps.getProjectConfig).not.toHaveBeenCalled();
            expect(flow).toMatchObject({
                clientId: 'unsaved-client-id',
                session: {
                    projectUuid: undefined,
                    serverHostName: HOST,
                    userOauthClientId: 'unsaved-client-id',
                },
            });
        });

        it('rejects a workspace outside Databricks before any client is chosen', async () => {
            await expect(
                resolveDatabricksOAuthFlow(
                    {
                        phase: 'login',
                        query: {
                            serverHostName: 'attacker.example.com',
                            userOauthClientId: 'unsaved-client-id',
                        },
                    },
                    createDeps({ instanceClientId: 'instance-client-id' }),
                ),
            ).rejects.toThrow(ParameterError);
        });

        it('rejects a client without a workspace to sign in to', async () => {
            await expect(
                resolveDatabricksOAuthFlow(
                    {
                        phase: 'login',
                        query: { userOauthClientId: 'unsaved-client-id' },
                    },
                    createDeps({ instanceClientId: 'instance-client-id' }),
                ),
            ).rejects.toThrow(ParameterError);
        });

        it('leaves a request with no workspace to the instance strategy', async () => {
            expect(
                await resolveDatabricksOAuthFlow(
                    { phase: 'login', query: {} },
                    createDeps({ instanceClientId: 'instance-client-id' }),
                ),
            ).toBeUndefined();
        });
    });

    describe('callback', () => {
        it('reads the flow back from the session, ignoring the query', async () => {
            const deps = createDeps();
            const flow = await resolveDatabricksOAuthFlow(
                {
                    phase: 'callback',
                    query: {
                        iss: `https://${OTHER_HOST}/oidc`,
                        serverHostName: OTHER_HOST,
                        projectUuid: 'another-project-uuid',
                        userOauthClientId: 'another-client-id',
                    },
                    session: {
                        serverHostName: HOST,
                        userOauthClientId: 'unsaved-client-id',
                    },
                },
                deps,
            );

            expect(flow).toMatchObject({
                clientId: 'unsaved-client-id',
                issuer: `https://${HOST}`,
            });
            expect(deps.getProjectConfig).not.toHaveBeenCalled();
            expect(deps.assertCanUseUnsavedClient).not.toHaveBeenCalled();
        });

        it('resolves to the same strategy the login used', async () => {
            const deps = createDeps({ projectClientId: 'project-client-id' });
            const login = await resolveDatabricksOAuthFlow(
                {
                    phase: 'login',
                    query: {
                        projectUuid: PROJECT_UUID,
                        userOauthClientId: 'unsaved-client-id',
                    },
                },
                deps,
            );
            const callback = await resolveDatabricksOAuthFlow(
                { phase: 'callback', query: {}, session: login?.session },
                deps,
            );

            expect(callback?.strategyName).toBe(login?.strategyName);
            expect(callback?.clientId).toBe('unsaved-client-id');
        });

        it('falls back to the issuer for a session started before the host was stored', async () => {
            const flow = await resolveDatabricksOAuthFlow(
                {
                    phase: 'callback',
                    query: { iss: `https://${HOST}/oidc` },
                    session: { projectUuid: undefined },
                },
                createDeps({ instanceClientId: 'instance-client-id' }),
            );

            expect(flow).toMatchObject({
                clientId: 'instance-client-id',
                issuer: `https://${HOST}`,
            });
        });
    });
});
