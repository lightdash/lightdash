import { subject } from '@casl/ability';
import {
    ForbiddenError,
    isSafeRedirectScheme,
    NotFoundError,
    ParameterError,
    TOKEN_EXCHANGE_GRANT_TYPE,
    UserWithOrganizationUuid,
    type Account,
    type OAuthClientSummary,
    type OAuthConsentClientIdentity,
} from '@lightdash/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import {
    MobileOrgDisabledOAuthError,
    type MobileGrant,
} from '../../auth/mobileAppAccess';
import { assertOAuthCredentialOperationAllowed } from '../../auth/oauthScopes/credentials';
import {
    logOAuthScopeResolution,
    OAUTH_SCOPES,
    type OAuthRecordUser,
} from '../../auth/oauthScopes/mode';
import {
    oauthApiResource,
    requestedOAuthResource,
} from '../../auth/oauthScopes/oauthResources';
import { OAuthBearerRefusalError } from '../../auth/oauthScopes/security';
import { LightdashConfig } from '../../config/parseConfig';
import { isMobileOAuthClient, OAuth2Model } from '../../models/OAuth2Model';
import { isAllowedStrictRedirectUri } from '../../models/oauthStrictRedirectUri';
import { UserModel } from '../../models/UserModel';
import { BaseService } from '../BaseService';
import type { MobileSignInService } from '../MobileSignInService/MobileSignInService';
import { isClientIdMetadataDocumentUrl } from './clientIdMetadataDocument';
import { classifyConsentClient } from './consentClientIdentity';
import { InvalidClientMetadataError } from './InvalidClientMetadataError';
import { InvalidRedirectUriError } from './InvalidRedirectUriError';
import type { ManagedSignInService } from './managedSignIn/ManagedSignInService';
import { createMicrosoftTokenExchangeGrantType } from './managedSignIn/microsoftTokenExchangeGrantType';
import { createResourceBoundAuthorizationCodeGrant } from './ResourceBoundAuthorizationCodeGrant';
import { createScopeCheckedRefreshTokenGrant } from './ScopeCheckedRefreshTokenGrant';

const MAX_REGISTERED_REDIRECT_URIS = 10;
const MAX_REDIRECT_URI_LENGTH = 2048;
const SELF_REGISTRABLE_GRANT_TYPES = ['authorization_code', 'refresh_token'];

// Anyone can call registration, so wildcards and embedded credentials are
// refused even where an admin-created client may still use them.
const isSelfRegistrableRedirectUri = (uri: string): boolean => {
    if (uri.includes('*') || !isSafeRedirectScheme(uri)) return false;
    const { username, password } = new URL(uri);
    return username === '' && password === '';
};

// Keeps the grants a self-registered client may hold; the rest are dropped,
// as they are for a client metadata document.
const selfRegistrableGrantTypes = (
    grantTypes: unknown,
): string[] | undefined => {
    if (grantTypes === undefined) return undefined;
    if (!Array.isArray(grantTypes)) throw new InvalidClientMetadataError();
    const allowed = SELF_REGISTRABLE_GRANT_TYPES.filter((grant) =>
        grantTypes.includes(grant),
    );
    if (!allowed.includes('authorization_code'))
        throw new InvalidClientMetadataError();
    return allowed;
};

export enum OAuthScope {
    READ = 'read',
    WRITE = 'write',
    MCP_READ = 'mcp:read',
    MCP_WRITE = 'mcp:write',
}

export type OAuthGrantRevokedHandler = (args: {
    userId: number;
    clientId: string;
}) => Promise<void>;

export type OAuthMobileAccessDeniedHandler = (
    args: MobileGrant & { organizationUuid: string },
) => Promise<void>;

type OAuthServiceArguments = {
    userModel: UserModel;
    oauthModel: OAuth2Model;
    lightdashConfig: LightdashConfig;
    onGrantRevoked?: OAuthGrantRevokedHandler;
    onMobileAccessDenied?: OAuthMobileAccessDeniedHandler;
    getManagedSignInService?: () => ManagedSignInService;
    getMobileSignInService?: () => MobileSignInService;
};

const isDatabaseErrorWithCode = (
    error: unknown,
): error is Error & { code: string } =>
    error instanceof Error && 'code' in error && typeof error.code === 'string';

export class OAuthService extends BaseService {
    protected oauthServer!: OAuth2Server;

    private userModel: UserModel;

    private oauthModel: OAuth2Model;

    private lightdashConfig: LightdashConfig;

    private onGrantRevoked: OAuthGrantRevokedHandler | undefined;

    private onMobileAccessDenied: OAuthMobileAccessDeniedHandler | undefined;

    private getManagedSignInService: (() => ManagedSignInService) | undefined;

    private getMobileSignInService: (() => MobileSignInService) | undefined;

    constructor({
        userModel,
        oauthModel,
        lightdashConfig,
        onGrantRevoked,
        onMobileAccessDenied,
        getManagedSignInService,
        getMobileSignInService,
    }: OAuthServiceArguments) {
        super();
        this.userModel = userModel;
        this.oauthModel = oauthModel;
        this.lightdashConfig = lightdashConfig;
        this.onGrantRevoked = onGrantRevoked;
        this.onMobileAccessDenied = onMobileAccessDenied;
        this.getManagedSignInService = getManagedSignInService;
        this.getMobileSignInService = getMobileSignInService;
        this.initializeOAuthServer();
    }

    private initializeOAuthServer(): void {
        const { getManagedSignInService, getMobileSignInService } = this;
        this.oauthServer = new OAuth2Server({
            model: this.oauthModel,
            extendedGrantTypes: {
                authorization_code: createResourceBoundAuthorizationCodeGrant(
                    (user) =>
                        this.oauthModel.isSecurityStrictForOAuthUser(
                            user as UserWithOrganizationUuid,
                        ),
                    this.getSiteUrl(),
                    this.getMcpResourceAliases(),
                ) as unknown as typeof OAuth2Server.AbstractGrantType,
                refresh_token: createScopeCheckedRefreshTokenGrant(
                    (user) =>
                        this.oauthModel.isSecurityStrictForOAuthUser(
                            user as UserWithOrganizationUuid,
                        ),
                    this.getSiteUrl(),
                    this.getMcpResourceAliases(),
                    (client, user) =>
                        this.oauthModel.assertMobileAppAccess(
                            client,
                            (user as UserWithOrganizationUuid).organizationUuid,
                            'invalid_grant',
                            {
                                userId: (user as UserWithOrganizationUuid)
                                    .userId,
                                clientId: client.id,
                            },
                        ),
                    (client, user, requested, resolved) =>
                        this.oauthModel.recordScopeResolution(
                            client,
                            user,
                            requested,
                            resolved,
                            'refresh',
                        ),
                ) as unknown as typeof OAuth2Server.AbstractGrantType,
                ...(getManagedSignInService
                    ? {
                          [TOKEN_EXCHANGE_GRANT_TYPE]:
                              createMicrosoftTokenExchangeGrantType(
                                  getManagedSignInService,
                                  (user) =>
                                      this.oauthModel.isSecurityStrictForOAuthUser(
                                          user as UserWithOrganizationUuid,
                                      ),
                                  this.getSiteUrl(),
                                  this.getMcpResourceAliases(),
                                  getMobileSignInService,
                                  (client, user, requested, resolved) =>
                                      this.oauthModel.recordScopeResolution(
                                          client,
                                          user,
                                          requested,
                                          resolved,
                                          'token_exchange',
                                      ),
                              ),
                      }
                    : {}),
            },
            allowBearerTokensInQueryString: true,
            allowEmptyState: true, // Make state parameter optional for MCP compatibility
            accessTokenLifetime:
                this.lightdashConfig.auth.oauthServer?.accessTokenLifetime,
            refreshTokenLifetime:
                this.lightdashConfig.auth.oauthServer?.refreshTokenLifetime,
            // Allow public clients (no client authentication required for refresh tokens)
            requireClientAuthentication: {
                refresh_token: false, // Don't require for refresh token (public client)
                [TOKEN_EXCHANGE_GRANT_TYPE]: false,
            },
        });
    }

    public getSiteUrl() {
        return `${this.lightdashConfig.siteUrl}`;
    }

    private getMcpResourceAliases(): readonly string[] {
        return this.lightdashConfig.auth.oauthServer?.mcpResourceAliases ?? [];
    }

    public async authorize(
        request: OAuth2Server.Request,
        response: OAuth2Server.Response,
        user: UserWithOrganizationUuid & { userUuid?: string },
    ): Promise<OAuth2Server.AuthorizationCode> {
        const resource = await this.getAuthorizationResource(request, user);
        const model: OAuth2Server.AuthorizationCodeModel = Object.create(
            this.oauthModel,
        ) as OAuth2Server.AuthorizationCodeModel;
        model.getClient = (clientId) =>
            this.resolveClientForOrganization(clientId, user.organizationUuid);
        model.validateScope = async (scopeUser, client, scope) => {
            const validated = await this.oauthModel.validateScope(
                scopeUser as UserWithOrganizationUuid,
                client,
                scope,
            );
            if (validated)
                await this.oauthModel.recordScopeResolution(
                    client,
                    scopeUser,
                    scope ?? [],
                    validated,
                    'authorize',
                );
            return validated;
        };
        if (
            OAuthService.isPublicDocumentClientRequest(request) ||
            (await this.isSecurityStrictForOAuthUser(user))
        )
            model.validateRedirectUri = (redirectUri, client) =>
                this.oauthModel.validateRedirectUriStrict(redirectUri, client);
        model.saveAuthorizationCode = (code, client, savedUser) =>
            this.oauthModel.saveAuthorizationCode(
                { ...code, resource },
                client,
                savedUser as UserWithOrganizationUuid,
            );
        const options = {
            model,
            authenticateHandler: {
                handle: () => user,
            },
        };
        return this.oauthServer.authorize(request, response, options);
    }

    // CIMD clients are public, so PKCE and exact redirect matching apply in every mode
    private static isPublicDocumentClientRequest(
        request: OAuth2Server.Request,
    ): boolean {
        const clientId = request.body?.client_id ?? request.query?.client_id;
        return (
            typeof clientId === 'string' &&
            isClientIdMetadataDocumentUrl(clientId)
        );
    }

    public async getAuthorizationResource(
        request: OAuth2Server.Request,
        user: UserWithOrganizationUuid,
    ): Promise<string | null> {
        const strict = await this.isSecurityStrictForOAuthUser(user);
        const requirePkce =
            strict || OAuthService.isPublicDocumentClientRequest(request);
        if (
            requirePkce &&
            !(request.body.code_challenge || request.query?.code_challenge)
        ) {
            throw new OAuth2Server.InvalidRequestError(
                'Missing parameter: `code_challenge`',
            );
        }
        const method =
            request.body?.code_challenge_method ||
            request.query?.code_challenge_method;
        if (requirePkce && method && method !== 'S256')
            throw new OAuth2Server.InvalidRequestError(
                'Invalid parameter: `code_challenge_method`',
            );
        return strict
            ? (requestedOAuthResource(
                  this.getSiteUrl(),
                  {
                      body: request.body ?? {},
                      query: request.query ?? null,
                  },
                  this.getMcpResourceAliases(),
              ) ?? oauthApiResource(this.getSiteUrl()))
            : null;
    }

    public isSecurityStrict(
        user: Parameters<OAuth2Model['isSecurityStrict']>[0],
    ): Promise<boolean> {
        return this.oauthModel.isSecurityStrict(user);
    }

    public isSecurityStrictForOAuthUser(
        user: UserWithOrganizationUuid,
    ): Promise<boolean> {
        return this.oauthModel.isSecurityStrictForOAuthUser(user);
    }

    // A client an organization created is only for that organization's users.
    private async resolveClientForOrganization(
        clientId: string,
        organizationUuid: string | null,
    ): Promise<OAuth2Server.Client | false> {
        const client = await this.oauthModel.resolveClient(clientId);
        if (!client) return false;
        const owner: unknown = client.organizationUuid;
        if (typeof owner === 'string' && owner !== organizationUuid) {
            this.logger.info('oauth_client_refused_for_other_organization', {
                clientId: client.id,
                clientOrganizationUuid: owner,
                organizationUuid,
            });
            return false;
        }
        return client;
    }

    public async validateRedirectUri(
        clientId: string,
        redirectUri: string,
        user: UserWithOrganizationUuid | null = null,
    ): Promise<boolean> {
        const client =
            user === null
                ? await this.oauthModel.resolveClient(clientId)
                : await this.resolveClientForOrganization(
                      clientId,
                      user.organizationUuid,
                  );
        if (client === false) return false;
        const strict =
            isClientIdMetadataDocumentUrl(clientId) ||
            (user === null
                ? await this.isSecurityStrict(null)
                : await this.isSecurityStrictForOAuthUser(user));
        if (strict)
            return this.oauthModel.validateRedirectUriStrict(
                redirectUri,
                client,
            );
        return this.oauthModel.validateRedirectUri(redirectUri, client);
    }

    public async isMobileAppAccessDenied(
        clientId: string,
        organizationUuid: string,
    ): Promise<boolean> {
        const client = await this.oauthModel.resolveClient(clientId);
        if (client === false) return false;
        try {
            await this.oauthModel.assertMobileAppAccess(
                client,
                organizationUuid,
            );
            return false;
        } catch (error) {
            if (error instanceof MobileOrgDisabledOAuthError) return true;
            throw error;
        }
    }

    private async reportMobileAccessDenied<Result>(
        run: () => Promise<Result>,
    ): Promise<Result> {
        try {
            return await run();
        } catch (error) {
            if (
                error instanceof MobileOrgDisabledOAuthError &&
                error.grant !== null &&
                this.onMobileAccessDenied !== undefined
            ) {
                try {
                    await this.onMobileAccessDenied({
                        ...error.grant,
                        organizationUuid: error.organizationUuid,
                    });
                } catch (handlerError) {
                    this.logger.warn(
                        'Unable to remove mobile push installations of a denied grant',
                        { error: handlerError },
                    );
                }
            }
            throw error;
        }
    }

    public async token(
        request: OAuth2Server.Request,
        response: OAuth2Server.Response,
    ): Promise<OAuth2Server.Token> {
        return this.reportMobileAccessDenied(() =>
            this.oauthServer.token(request, response),
        );
    }

    public async isAccessTokenBoundToGrant(
        accessToken: string,
    ): Promise<boolean> {
        return this.oauthModel.isAccessTokenBoundToGrant(accessToken);
    }

    public async authenticate(
        request: OAuth2Server.Request,
        response: OAuth2Server.Response,
    ): Promise<OAuth2Server.Token> {
        return this.reportMobileAccessDenied(() =>
            this.authenticateBearer(request, response),
        );
    }

    private async authenticateBearer(
        request: OAuth2Server.Request,
        response: OAuth2Server.Response,
    ): Promise<OAuth2Server.Token> {
        if (request.query?.access_token !== undefined) {
            const queryToken = request.query.access_token;
            const headerToken =
                /^Bearer\s+(\S+)$/i.exec(
                    request.get('authorization') ?? '',
                )?.[1] ?? null;
            const candidates = new Set(
                [queryToken, headerToken].filter(
                    (token): token is string => typeof token === 'string',
                ),
            );
            const refusals = await Promise.all(
                [...candidates].map(async (candidate) => {
                    const token =
                        await this.oauthModel.getAccessToken(candidate);
                    return token
                        ? this.isSecurityStrictForOAuthUser(
                              token.user as UserWithOrganizationUuid,
                          )
                        : false;
                }),
            );
            if (refusals.some(Boolean)) throw new OAuthBearerRefusalError();
        }
        return this.oauthServer.authenticate(request, response);
    }

    public async revokeToken(token: string): Promise<boolean> {
        const refreshToken = await this.oauthModel.getRefreshToken(token);
        if (refreshToken) {
            const user = refreshToken.user as UserWithOrganizationUuid;
            const deleted =
                refreshToken.familyUuid != null &&
                refreshToken.agentConnectionGrantUuid == null &&
                refreshToken.securityStrict === true
                    ? await this.oauthModel.revokeUnboundRefreshFamily(
                          refreshToken.familyUuid,
                          user.userId,
                      )
                    : await this.oauthModel.deleteRefreshToken(token);
            const { userId } = user;
            if (deleted && this.onGrantRevoked !== undefined) {
                await this.onGrantRevoked({
                    userId,
                    clientId: refreshToken.client.id,
                });
            }
            return deleted;
        }
        return this.oauthModel.deleteAccessToken(token);
    }

    public async resolveAuthorizationScope(
        clientId: string,
        scope: string[],
        user: OAuthRecordUser,
    ): Promise<string[] | false> {
        const client = await this.resolveClientForOrganization(
            clientId,
            user.organizationUuid,
        );
        if (client === false) return false;
        const resolution = OAuth2Model.resolveScope(client, scope);
        if (!resolution.allowed) {
            OAuth2Model.logScopeRefusal(client, resolution.requested, user);
            return false;
        }
        logOAuthScopeResolution({
            clientId: client.id,
            registeredScopes: client.scopes ?? [],
            requestedScopes: scope,
            resolvedScopes: resolution.scopes,
            user,
            grant: 'authorize',
        });
        return resolution.scopes;
    }

    // What the consent page may say about the app asking for access.
    public async getConsentClientIdentity(
        clientId: string,
        redirectUri: string,
        user: UserWithOrganizationUuid,
    ): Promise<OAuthConsentClientIdentity> {
        const client = await this.oauthModel.resolveClient(clientId);
        const storedName =
            (client ? client.clientName : undefined) ??
            (await this.oauthModel.findClientName(clientId)) ??
            null;
        return classifyConsentClient({
            clientId,
            clientOrganizationUuid: client
                ? (client.organizationUuid ?? null)
                : null,
            userOrganizationUuid: user.organizationUuid,
            storedName,
            redirectUri,
            isRedirectRegistered: await this.validateRedirectUri(
                clientId,
                redirectUri,
                user,
            ),
        });
    }

    public async getDynamicRegistrationStatus(clientId: string) {
        return this.oauthModel.getDynamicRegistrationStatus(clientId);
    }

    public async registerClient({
        clientName,
        redirectUris,
        grantTypes,
        scopes,
    }: {
        clientName: string;
        redirectUris: string[];
        grantTypes?: string[];
        scopes?: string[];
    }) {
        if (
            redirectUris.length === 0 ||
            redirectUris.length > MAX_REGISTERED_REDIRECT_URIS
        ) {
            throw new ParameterError(
                `redirect_uris must list between 1 and ${MAX_REGISTERED_REDIRECT_URIS} URIs`,
            );
        }
        // The mobile redirect earns mobile grants, so it cannot share a client.
        if (
            isMobileOAuthClient(redirectUris) &&
            !redirectUris.every((uri) => isMobileOAuthClient(uri))
        ) {
            throw new ParameterError(
                'A mobile app redirect URI cannot be registered with other redirect URIs',
            );
        }
        const strict = await this.isSecurityStrict(null);
        for (const uri of redirectUris) {
            if (
                uri.length > MAX_REDIRECT_URI_LENGTH ||
                !(strict
                    ? isAllowedStrictRedirectUri(uri)
                    : isSelfRegistrableRedirectUri(uri))
            ) {
                throw new InvalidRedirectUriError(uri);
            }
        }

        try {
            return await this.oauthModel.createClient({
                clientName,
                redirectUris,
                grantTypes: selfRegistrableGrantTypes(grantTypes),
                dynamicRegistration: true,
                scopes,
            });
        } catch (error) {
            if (
                isDatabaseErrorWithCode(error) &&
                ['22001', '22P05', '22021', '22P02', '23502'].includes(
                    error.code,
                )
            ) {
                throw new InvalidClientMetadataError();
            }
            throw error;
        }
    }

    public async listClients(account: Account): Promise<OAuthClientSummary[]> {
        const auditedAbility = this.createAuditedAbility(account);
        if (
            !account.organization.organizationUuid ||
            auditedAbility.cannot(
                'manage',
                subject('Organization', {
                    organizationUuid: account.organization.organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'You do not have permission to manage OAuth clients',
            );
        }
        return this.oauthModel.listClientsByOrganization(
            account.organization.organizationUuid,
        );
    }

    public async createAdminClient(
        account: Account,
        {
            clientName,
            redirectUris,
        }: {
            clientName: string;
            redirectUris: string[];
        },
    ) {
        assertOAuthCredentialOperationAllowed(account, 'createOAuthClient');
        const auditedAbility = this.createAuditedAbility(account);
        if (
            !account.organization.organizationUuid ||
            auditedAbility.cannot(
                'manage',
                subject('Organization', {
                    organizationUuid: account.organization.organizationUuid,
                    metadata: { clientName },
                }),
            )
        ) {
            throw new ForbiddenError(
                'You do not have permission to manage OAuth clients',
            );
        }
        // Validate redirect URIs
        const strict = await this.isSecurityStrict({
            userUuid: account.user.id,
            organizationUuid: account.organization.organizationUuid,
        });
        for (const uri of redirectUris) {
            if (
                !(strict
                    ? isAllowedStrictRedirectUri(uri)
                    : isSafeRedirectScheme(uri))
            ) {
                throw new ParameterError(`Invalid redirect URI ${uri}`);
            }
        }

        return this.oauthModel.createClient({
            clientName,
            redirectUris,
            scopes: [...OAUTH_SCOPES],
            organizationUuid: account.organization.organizationUuid,
            createdByUserUuid: account.user.id,
        });
    }

    public async updateClient(
        account: Account,
        clientId: string,
        {
            clientName,
            redirectUris,
        }: {
            clientName: string;
            redirectUris: string[];
        },
    ): Promise<OAuthClientSummary> {
        assertOAuthCredentialOperationAllowed(account, 'updateOAuthClient');
        const auditedAbility = this.createAuditedAbility(account);
        if (
            !account.organization.organizationUuid ||
            auditedAbility.cannot(
                'manage',
                subject('Organization', {
                    organizationUuid: account.organization.organizationUuid,
                    metadata: { clientId },
                }),
            )
        ) {
            throw new ForbiddenError(
                'You do not have permission to manage OAuth clients',
            );
        }
        // Validate redirect URIs
        const strict = await this.isSecurityStrict({
            userUuid: account.user.id,
            organizationUuid: account.organization.organizationUuid,
        });
        for (const uri of redirectUris) {
            if (
                !(strict
                    ? isAllowedStrictRedirectUri(uri)
                    : isSafeRedirectScheme(uri))
            ) {
                throw new ParameterError(`Invalid redirect URI ${uri}`);
            }
        }

        const updated = await this.oauthModel.updateClient(
            clientId,
            account.organization.organizationUuid,
            { clientName, redirectUris },
        );
        if (!updated) {
            throw new NotFoundError('OAuth client not found');
        }
        return updated;
    }

    public async deleteClient(
        account: Account,
        clientId: string,
    ): Promise<void> {
        assertOAuthCredentialOperationAllowed(account, 'deleteOAuthClient');
        const auditedAbility = this.createAuditedAbility(account);
        if (
            !account.organization.organizationUuid ||
            auditedAbility.cannot(
                'manage',
                subject('Organization', {
                    organizationUuid: account.organization.organizationUuid,
                    metadata: { clientId },
                }),
            )
        ) {
            throw new ForbiddenError(
                'You do not have permission to manage OAuth clients',
            );
        }

        const deleted = await this.oauthModel.deleteClient(
            clientId,
            account.organization.organizationUuid,
        );
        if (!deleted) {
            throw new NotFoundError('OAuth client not found');
        }
    }
}
