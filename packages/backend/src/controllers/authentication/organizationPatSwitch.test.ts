import {
    AuthTokenPrefix,
    getUserAbilityBuilder,
    OrganizationMemberRole,
    PERSONAL_ACCESS_TOKENS_DISABLED_FOR_ORGANIZATION_MESSAGE,
    ServiceAccountScope,
    type SessionUser,
} from '@lightdash/common';
import express, {
    type NextFunction,
    type Request,
    type Response,
} from 'express';
import { once } from 'node:events';
import { request as httpRequest, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import passport from 'passport';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { lightdashConfig } from '../../config/lightdashConfig';
import { errorHandler } from '../../errors';
import Logger from '../../logging/logger';
import { type OrganizationSettingsModel } from '../../models/OrganizationSettingsModel';
import { type UserModel } from '../../models/UserModel';
import { aliasMcpBearerPersonalAccessToken } from '../../routers/mcpAuthentication';
import {
    getPersonalAccessTokenPermissionsConfig,
    invalidatePersonalAccessTokenPolicyCache,
} from '../../services/OrganizationSettingsService/PersonalAccessTokenPolicy';
import { UserService } from '../../services/UserService';
import { allowApiKeyAuthentication } from './middlewares';
import { apiKeyPassportStrategy } from './strategies/apiKeyStrategy';

const ORG_UUID = defaultSessionUser.organizationUuid!;
const PAT = `${AuthTokenPrefix.PERSONAL_ACCESS_TOKEN}existing-token`;
const SERVICE_ACCOUNT_TOKEN = 'service-account-token';
const OAUTH_TOKEN = 'oauth-access-token';

// The organization's stored choice: null (never changed), true or false.
const stored = { personalAccessTokensEnabled: null as boolean | null };
const organizationSettingsModel = {
    get: vi.fn(async () => stored),
} as unknown as Pick<OrganizationSettingsModel, 'get'>;

const setOrganizationSwitch = (value: boolean | null) => {
    stored.personalAccessTokensEnabled = value;
    // The settings service does this on the pod that handles the change.
    invalidatePersonalAccessTokenPolicyCache(ORG_UUID);
};

const buildUser = async (
    role: OrganizationMemberRole,
    customRoleScopes?: string[],
): Promise<SessionUser> => ({
    ...defaultSessionUser,
    role,
    // Built the way UserModel builds it: from the organization's effective policy.
    ability: getUserAbilityBuilder({
        user: {
            role,
            organizationUuid: ORG_UUID,
            userUuid: defaultSessionUser.userUuid,
            roleUuid: customRoleScopes ? 'custom-role' : undefined,
        },
        projectProfiles: [],
        permissionsConfig: {
            pat: await getPersonalAccessTokenPermissionsConfig({
                organizationSettingsModel,
                lightdashConfig,
                organizationUuid: ORG_UUID,
            }),
        },
        customRoleScopes: customRoleScopes
            ? { 'custom-role': customRoleScopes }
            : undefined,
        customRolesEnabled: true,
        isEnterprise: true,
        patScopeAuthoritative: true,
    }).builder.build(),
});

const tokenOwner = {
    role: OrganizationMemberRole.ADMIN as OrganizationMemberRole,
    customRoleScopes: undefined as string[] | undefined,
};

type TokenLookup = Awaited<
    ReturnType<UserModel['findSessionUserByPersonalAccessToken']>
>;
const tokenLookup = (user: SessionUser): TokenLookup => ({
    cacheHit: true,
    data: {
        user,
        personalAccessToken: {
            uuid: 'token-uuid',
            createdAt: new Date(),
            rotatedAt: null,
            lastUsedAt: null,
            expiresAt: null,
            description: 'existing token',
        },
        cliOAuthPatCompat: false,
    },
});
const findByToken = vi.fn(
    async (token: string): Promise<TokenLookup> =>
        token === PAT
            ? tokenLookup(
                  await buildUser(tokenOwner.role, tokenOwner.customRoleScopes),
              )
            : undefined,
);

const userService: UserService = Object.assign(
    Object.create(UserService.prototype),
    {
        lightdashConfig,
        logger: Logger,
        organizationSettingsModel,
        userModel: {
            findSessionUserByPersonalAccessToken: findByToken,
            getOrganizationsForUser: vi.fn(async () => [
                {
                    organizationUuid: ORG_UUID,
                    organizationName: 'Organization',
                    organizationCreatedAt: new Date(),
                },
            ]),
        },
        personalAccessTokenModel: {
            updateUsedDate: vi.fn(),
            delete: vi.fn(),
        },
        findSessionUser: vi.fn(async () =>
            buildUser(OrganizationMemberRole.ADMIN),
        ),
        getSessionUserForServiceAccount: vi.fn(async () =>
            buildUser(OrganizationMemberRole.ADMIN),
        ),
    },
);

const services = {
    getUserService: () => userService,
    getOauthService: () => ({
        getSiteUrl: () => 'https://server.example',
        authenticate: async (request: { headers?: Record<string, string> }) => {
            if (request.headers?.authorization === `Bearer ${OAUTH_TOKEN}`) {
                return {
                    accessToken: OAUTH_TOKEN,
                    scope: [],
                    client: { id: 'client' },
                    user: {
                        userUuid: defaultSessionUser.userUuid,
                        organizationUuid: ORG_UUID,
                    },
                };
            }
            throw new Error('Not an OAuth token');
        },
    }),
    getServiceAccountService: () => ({
        authenticateServiceAccount: async (token: string) =>
            token === SERVICE_ACCOUNT_TOKEN
                ? {
                      uuid: 'service-account-uuid',
                      description: 'CI',
                      organizationUuid: ORG_UUID,
                      scopes: [ServiceAccountScope.ORG_ADMIN],
                  }
                : null,
    }),
    getAgentConnectionGrantService: () => ({}),
    getAgentPermissionService: () => ({
        loadRequest: async () => ({ enforcementMode: 'off' }),
    }),
};

let server: Server;
let baseUrl = '';

type CallResult = {
    status: number;
    body: { authenticatedAs?: string; error?: { message: string } };
};

// The global fetch is stubbed in unit tests, so talk to the server directly.
const call = (
    path: string,
    headers: Record<string, string>,
): Promise<CallResult> =>
    new Promise((resolve, reject) => {
        httpRequest(`${baseUrl}${path}`, { headers }, (response) => {
            let text = '';
            response.on('data', (chunk) => {
                text += chunk;
            });
            response.on('end', () => {
                try {
                    resolve({
                        status: response.statusCode ?? 0,
                        body: JSON.parse(text) as CallResult['body'],
                    });
                } catch (error) {
                    reject(error);
                }
            });
        })
            .on('error', reject)
            .end();
    });

const restWithPat = () =>
    call('/api/v1/rest', { authorization: `ApiKey ${PAT}` });
// MCP clients send the token as a Bearer credential.
const mcpWithPat = () =>
    call('/api/v1/mcp', { authorization: `Bearer ${PAT}` });

beforeAll(async () => {
    passport.use(apiKeyPassportStrategy({ userService }));
    const app = express();
    app.use(passport.initialize());
    app.use((req, _res, next) => {
        req.services = services as unknown as Request['services'];
        if (req.get('x-browser-session')) {
            req.user = defaultSessionUser;
        }
        next();
    });
    const respond = (req: Request, res: Response) => {
        if (!req.user) {
            res.status(401).json({ error: { message: 'Not signed in' } });
            return;
        }
        res.json({
            authenticatedAs: req.account?.authentication.type ?? 'session',
        });
    };
    app.get('/api/v1/rest', allowApiKeyAuthentication, respond);
    app.get(
        '/api/v1/mcp',
        aliasMcpBearerPersonalAccessToken,
        allowApiKeyAuthentication,
        respond,
    );
    app.use(
        (error: Error, _req: Request, res: Response, _next: NextFunction) => {
            const handled = errorHandler(error);
            res.status(handled.statusCode).json({
                error: { message: handled.message },
            });
        },
    );
    server = app.listen(0);
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
    server.close();
    await once(server, 'close');
});

const instancePat = { ...lightdashConfig.auth.pat };
beforeEach(() => {
    lightdashConfig.auth.pat.enabled = true;
    lightdashConfig.auth.pat.allowedOrgRoles = Object.values(
        OrganizationMemberRole,
    );
    tokenOwner.role = OrganizationMemberRole.ADMIN;
    tokenOwner.customRoleScopes = undefined;
    setOrganizationSwitch(null);
});
afterAll(() => {
    lightdashConfig.auth.pat = instancePat;
});

describe('organization switch for personal access tokens', () => {
    it('accepts an existing token on REST and MCP while the setting is on', async () => {
        await expect(restWithPat()).resolves.toMatchObject({
            status: 200,
            body: { authenticatedAs: 'pat' },
        });
        await expect(mcpWithPat()).resolves.toMatchObject({
            status: 200,
            body: { authenticatedAs: 'pat' },
        });
    });

    it('refuses the same token on REST and MCP once the setting is off, and says what to do', async () => {
        setOrganizationSwitch(false);
        const refusal = {
            status: 401,
            body: {
                error: {
                    message:
                        PERSONAL_ACCESS_TOKENS_DISABLED_FOR_ORGANIZATION_MESSAGE,
                },
            },
        };
        await expect(restWithPat()).resolves.toEqual(refusal);
        await expect(mcpWithPat()).resolves.toEqual(refusal);
    });

    it('accepts the token again when the setting is turned back on', async () => {
        setOrganizationSwitch(false);
        expect((await restWithPat()).status).toBe(401);
        setOrganizationSwitch(true);
        expect((await restWithPat()).status).toBe(200);
        expect((await mcpWithPat()).status).toBe(200);
    });

    it.each(Object.values(OrganizationMemberRole))(
        'refuses a token owned by a %s',
        async (role) => {
            tokenOwner.role = role;
            setOrganizationSwitch(false);
            expect((await restWithPat()).status).toBe(401);
        },
    );

    it('refuses a token owned by a custom role that holds the token scope', async () => {
        tokenOwner.role = OrganizationMemberRole.MEMBER;
        tokenOwner.customRoleScopes = ['manage:PersonalAccessToken'];
        expect((await restWithPat()).status).toBe(200);
        setOrganizationSwitch(false);
        expect((await restWithPat()).status).toBe(401);
    });

    it('the instance being off wins over an organization that is on', async () => {
        lightdashConfig.auth.pat.enabled = false;
        setOrganizationSwitch(true);
        const response = await restWithPat();
        expect(response.status).toBe(401);
        expect(response.body.error?.message).toBe(
            'Personal access tokens are disabled',
        );
        expect((await mcpWithPat()).status).toBe(401);
    });

    it('keeps service accounts, OAuth tokens and browser sessions working while off', async () => {
        setOrganizationSwitch(false);
        findByToken.mockClear();
        await expect(
            call('/api/v1/rest', {
                authorization: `Bearer ${SERVICE_ACCOUNT_TOKEN}`,
            }),
        ).resolves.toMatchObject({
            status: 200,
            body: { authenticatedAs: 'service-account' },
        });
        await expect(
            call('/api/v1/rest', { authorization: `Bearer ${OAUTH_TOKEN}` }),
        ).resolves.toMatchObject({
            status: 200,
            body: { authenticatedAs: 'oauth' },
        });
        await expect(
            call('/api/v1/rest', { 'x-browser-session': '1' }),
        ).resolves.toMatchObject({ status: 200 });
        // None of them went through the token login.
        expect(findByToken).not.toHaveBeenCalled();
    });

    it('falls back to the instance setting for a token owner with no organization', async () => {
        setOrganizationSwitch(false);
        const noOrganization = {
            ...(await buildUser(OrganizationMemberRole.ADMIN)),
            organizationUuid: undefined,
        };
        findByToken.mockResolvedValueOnce(tokenLookup(noOrganization));
        await expect(
            userService.loginWithPersonalAccessToken(PAT),
        ).rejects.not.toThrow(
            PERSONAL_ACCESS_TOKENS_DISABLED_FOR_ORGANIZATION_MESSAGE,
        );
    });
});
