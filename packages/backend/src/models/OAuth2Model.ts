/* eslint-disable class-methods-use-this */
import {
    AuthorizationError,
    AuthTokenPrefix,
    CLI_PERSONAL_SESSION_LIFETIME_SECONDS,
    TOKEN_EXCHANGE_GRANT_TYPE,
    UserWithOrganizationUuid,
    type AgentConnectionGrant,
    type LightdashUser,
    type OAuthClientSummary,
} from '@lightdash/common';
import OAuth2Server, {
    type AuthorizationCode,
    type AuthorizationCodeModel,
    type Client,
    type Token,
    type User,
} from '@node-oauth/oauth2-server';
import { Knex } from 'knex';
import { nanoid } from 'nanoid';
import { Scope } from 'oauth2-server';
import {
    agentConnectionGrantEnabled,
    matchesOAuthGrantBinding,
} from '../auth/agentConnectionGrants/oauthGrantBinding';
import {
    isMobileAppAccessEnabled,
    MobileOrgDisabledOAuthError,
    type MobileGrant,
    type MobileOrgDisabledOAuthErrorName,
} from '../auth/mobileAppAccess';
import {
    clientIdForOAuthRecord,
    logOAuthScopeResolution,
    scopesForOAuthRecord,
    splitOAuthScopes,
    type OAuthRecordUser,
    type OAuthScopeGrant,
} from '../auth/oauthScopes/mode';
import {
    oauthMcpResource,
    OAuthResourceBinding,
} from '../auth/oauthScopes/oauthResources';
import { OAuthTokenBinding } from '../auth/oauthScopes/oauthTokenBinding';
import {
    OAuthBearerRefusalError,
    resolveOAuthSecurityStrict,
} from '../auth/oauthScopes/security';
import { LightdashConfig } from '../config/parseConfig';
import Logger from '../logging/logger';
import {
    oauthDynamicApprovalTime,
    oauthDynamicFirstApprovals,
} from '../prometheus/oauthRegistrationMetrics';
import {
    ClientIdMetadataDocumentResolver,
    isClientIdMetadataDocumentUrl,
} from '../services/OAuthService/clientIdMetadataDocument';
import { getStoredTokenCandidates } from '../utils/oauthTokenDigest';
import { AgentConnectionGrantModel } from './AgentConnectionGrantModel';
import { FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import { matchesRegisteredRedirectUri } from './oauthRedirectUri';
import { matchesRedirectUriStrict } from './oauthStrictRedirectUri';

export const DEFAULT_OAUTH_CLIENT_ID = 'lightdash-cli';

export const MOBILE_OAUTH_REDIRECT_SCHEME = 'com.lightdash.mobile';

export const isMobileOAuthClient = (
    redirectUris: string[] | string | null | undefined,
): boolean => {
    if (redirectUris === null || redirectUris === undefined) return false;
    const uris = Array.isArray(redirectUris) ? redirectUris : [redirectUris];
    return uris.some((uri) =>
        uri.toLowerCase().startsWith(`${MOBILE_OAUTH_REDIRECT_SCHEME}:`),
    );
};

export class OAuth2Model implements AuthorizationCodeModel {
    constructor(
        private database: Knex,
        private lightdashConfig: LightdashConfig,
        private featureFlagModel: Pick<FeatureFlagModel, 'get'>,
        private clientIdMetadataDocumentResolver: Pick<
            ClientIdMetadataDocumentResolver,
            'resolve'
        > = new ClientIdMetadataDocumentResolver(),
    ) {}

    private getRefreshTokenLifetime(
        redirectUris: string[] | string | null | undefined,
    ): number | undefined {
        if (!isMobileOAuthClient(redirectUris)) return undefined;
        return this.lightdashConfig.auth.oauthServer
            ?.mobileRefreshTokenLifetime;
    }

    private static withTokenExchangeGrant(
        grants: string[] | null | undefined,
        redirectUris: string[] | string | null | undefined,
    ): string[] {
        const existing = grants ?? [];
        if (
            !isMobileOAuthClient(redirectUris) ||
            existing.includes(TOKEN_EXCHANGE_GRANT_TYPE)
        ) {
            return existing;
        }
        return [...existing, TOKEN_EXCHANGE_GRANT_TYPE];
    }

    async assertMobileAppAccess(
        client: Pick<Client, 'redirectUris'>,
        organizationUuid: string,
        errorName: MobileOrgDisabledOAuthErrorName = 'access_denied',
        grant: MobileGrant | null = null,
    ): Promise<void> {
        if (!isMobileOAuthClient(client.redirectUris)) return;
        if (
            await isMobileAppAccessEnabled(
                this.featureFlagModel,
                organizationUuid,
            )
        )
            return;
        throw new MobileOrgDisabledOAuthError(
            organizationUuid,
            errorName,
            grant,
        );
    }

    private getRotationGraceMs(): number {
        return (
            (this.lightdashConfig.auth.oauthServer?.refreshTokenRotationGrace ??
                0) * 1000
        );
    }

    // Reached by unauthenticated requests, so it must only read stored clients.
    // Signed-in consent uses resolveClient.
    async getClient(
        clientId: string,
        clientSecret?: string | null,
    ): Promise<Client | false> {
        const isDocumentClient = isClientIdMetadataDocumentUrl(clientId);
        if (isDocumentClient && clientSecret) return false;
        const query = this.database('oauth2_clients')
            .select('*')
            .where('client_id', clientId)
            .where((active) =>
                active
                    .whereNull('registration_expires_at')
                    .orWhereNotNull('registration_approved_at')
                    .orWhere(
                        'registration_expires_at',
                        '>',
                        this.database.fn.now(),
                    ),
            );

        if (clientSecret) {
            void query.andWhere('client_secret', clientSecret);
        }

        const client = await query.first();

        if (!client) {
            return false;
        }

        return {
            clientId: client.client_id,
            scopes: client.scopes ?? [],
            organizationUuid: client.organization_uuid ?? null,
            id: client.client_id,
            redirectUris: client.redirect_uris,
            grants: isDocumentClient
                ? (client.grants ?? [])
                : OAuth2Model.withTokenExchangeGrant(
                      client.grants,
                      client.redirect_uris,
                  ),
            refreshTokenLifetime: isDocumentClient
                ? undefined
                : this.getRefreshTokenLifetime(client.redirect_uris),
        };
    }

    // CIMD clients are public clients described by the document at their client_id URL.
    // Fetches that document, so only call this for a signed-in user.
    async resolveClient(clientId: string): Promise<Client | false> {
        if (!isClientIdMetadataDocumentUrl(clientId))
            return this.getClient(clientId);
        const document =
            await this.clientIdMetadataDocumentResolver.resolve(clientId);
        if (document === null) return false;
        return {
            clientId: document.clientId,
            clientName: document.clientName,
            scopes: [],
            organizationUuid: null,
            id: document.clientId,
            redirectUris: document.redirectUris,
            grants: document.grantTypes,
            refreshTokenLifetime: undefined,
        };
    }

    // Materialised as an oauth2_clients row so code and token foreign keys resolve.
    private async saveDocumentClient(
        client: Client,
        user: UserWithOrganizationUuid & { userUuid?: string },
    ): Promise<void> {
        await this.database('oauth2_clients')
            .insert({
                client_id: client.id,
                client_secret: null,
                redirect_uris: client.redirectUris,
                grants: client.grants,
                scopes: [],
                client_name: client.clientName,
                organization_uuid: null,
                created_by_user_uuid: null,
            })
            .onConflict('client_id')
            .merge({
                redirect_uris: client.redirectUris,
                grants: client.grants,
                client_name: client.clientName,
                updated_at: this.database.fn.now(),
            });
        Logger.info('oauth_document_client_saved', {
            clientId: clientIdForOAuthRecord(client.id),
            userUuid: user.userUuid ?? null,
            organizationUuid: user.organizationUuid,
        });
    }

    async findClientName(clientId: string): Promise<string | undefined> {
        const client = await this.database('oauth2_clients')
            .select('client_name')
            .where('client_id', clientId)
            .first();
        return client?.client_name;
    }

    private async approveDynamicRegistration(trx: Knex, clientId: string) {
        const [approved] = await trx('oauth2_clients')
            .where('client_id', clientId)
            .whereNull('registration_approved_at')
            .where('registration_expires_at', '>', trx.raw('clock_timestamp()'))
            .update({ registration_approved_at: trx.raw('clock_timestamp()') })
            .returning([
                'client_name',
                'created_at',
                'registration_approved_at',
            ]);

        if (approved) {
            return {
                clientName: approved.client_name,
                firstApproval: true,
                delaySeconds:
                    (approved.registration_approved_at.getTime() -
                        approved.created_at.getTime()) /
                    1000,
            };
        }

        const client = await trx('oauth2_clients')
            .where('client_id', clientId)
            .first(
                'client_name',
                trx.raw(
                    'registration_approved_at is null and registration_expires_at <= clock_timestamp() as expired',
                ),
            );
        if (!client || client.expired) {
            throw new OAuth2Server.InvalidClientError(
                client
                    ? 'OAuth client registration expired'
                    : 'Unknown OAuth client',
            );
        }
        return {
            clientName: client.client_name,
            firstApproval: false,
            delaySeconds: null,
        };
    }

    async saveAuthorizationCode(
        code: Pick<
            AuthorizationCode,
            | 'authorizationCode'
            | 'expiresAt'
            | 'redirectUri'
            | 'scope'
            | 'codeChallenge'
            | 'codeChallengeMethod'
        > &
            OAuthResourceBinding & { agentConnectionGrantUuid?: string | null },
        client: Client,
        user: UserWithOrganizationUuid,
    ): Promise<AuthorizationCode> {
        const sessionExpiresAt =
            client.id === DEFAULT_OAUTH_CLIENT_ID &&
            code.agentConnectionGrantUuid == null
                ? new Date(
                      Date.now() + CLI_PERSONAL_SESSION_LIFETIME_SECONDS * 1000,
                  )
                : null;
        if (isClientIdMetadataDocumentUrl(client.id))
            await this.saveDocumentClient(client, user);
        const authorizationCodeRow = {
            authorization_code: code.authorizationCode,
            expires_at: code.expiresAt,
            redirect_uri: code.redirectUri,
            scope: code.scope ?? [],
            client_id: client.id,
            user_id: user.userId,
            organization_uuid: user.organizationUuid,
            code_challenge: code.codeChallenge,
            code_challenge_method: code.codeChallengeMethod,
            resource: code.resource ?? null,
            agent_connection_grant_uuid: code.agentConnectionGrantUuid ?? null,
            session_expires_at: sessionExpiresAt,
        };

        if (/^mcp-[\w-]{16}$/.test(client.id)) {
            const approval = await this.database.transaction(async (trx) => {
                const registration = await this.approveDynamicRegistration(
                    trx,
                    client.id,
                );
                await trx('oauth2_authorization_codes').insert(
                    authorizationCodeRow,
                );
                return registration;
            });
            const resource =
                code.resource ===
                    oauthMcpResource(this.lightdashConfig.siteUrl) ||
                code.scope?.includes('mcp:read') ||
                code.scope?.includes('mcp:write')
                    ? 'mcp'
                    : 'other';
            const callback = URL.parse(code.redirectUri);
            Logger.info('oauth_client_approved', {
                clientId: client.id,
                clientName: approval.clientName,
                firstApproval: approval.firstApproval,
                resource,
                scopes: code.scope,
                redirectHost: callback?.hostname,
                redirectScheme: callback?.protocol,
                organizationUuid: user.organizationUuid,
            });
            if (approval.firstApproval) {
                oauthDynamicFirstApprovals.inc({ resource });
                if (
                    approval.delaySeconds !== null &&
                    approval.delaySeconds >= 0
                )
                    oauthDynamicApprovalTime.observe(
                        { resource },
                        approval.delaySeconds,
                    );
            }
        } else {
            await this.database('oauth2_authorization_codes').insert(
                authorizationCodeRow,
            );
        }

        return {
            authorizationCode: code.authorizationCode,
            expiresAt: code.expiresAt,
            redirectUri: code.redirectUri,
            scope: code.scope,
            client,
            user,
            codeChallenge: code.codeChallenge,
            codeChallengeMethod: code.codeChallengeMethod,
            resource: code.resource ?? null,
            agentConnectionGrantUuid: code.agentConnectionGrantUuid ?? null,
            sessionExpiresAt,
        };
    }

    async getAuthorizationCode(
        authorizationCode: string,
    ): Promise<
        | (AuthorizationCode & Pick<OAuthTokenBinding, 'sessionExpiresAt'>)
        | false
    > {
        const candidates = getStoredTokenCandidates(authorizationCode);
        if (candidates.length === 0) return false;
        const result = await this.database('oauth2_authorization_codes')
            .select(
                'oauth2_authorization_codes.*',
                'oauth2_clients.client_id',
                'oauth2_clients.client_secret',
                'oauth2_clients.redirect_uris',
                'oauth2_clients.grants',
                'oauth2_clients.scopes',
                'oauth2_clients.client_name',
                'oauth2_clients.organization_uuid as client_organization_uuid',
                'oauth2_authorization_codes.code_challenge',
                'oauth2_authorization_codes.code_challenge_method',
            )
            .leftJoin(
                'oauth2_clients',
                'oauth2_authorization_codes.client_id',
                'oauth2_clients.client_id',
            )
            .whereIn(
                'oauth2_authorization_codes.authorization_code',
                candidates,
            )
            .first();

        if (!result) {
            return false;
        }

        const grant =
            result.agent_connection_grant_uuid == null
                ? null
                : await this.getBoundGrant(
                      this.database,
                      {
                          agentConnectionGrantUuid:
                              result.agent_connection_grant_uuid,
                          resource: result.resource ?? null,
                          familyUuid: null,
                      },
                      { id: result.client_id },
                      {
                          userId: result.user_id,
                          organizationUuid: result.organization_uuid,
                      },
                      true,
                  );
        return {
            agentConnectionGrantUuid:
                result.agent_connection_grant_uuid ?? null,
            familyUuid: grant?.refreshFamilyUuid ?? null,
            authorizationCode,
            sessionExpiresAt:
                result.session_expires_at == null
                    ? null
                    : new Date(result.session_expires_at),
            expiresAt: new Date(result.expires_at),
            redirectUri: result.redirect_uri,
            scope: result.scope ?? undefined,
            codeChallenge: result.code_challenge ?? undefined,
            codeChallengeMethod: result.code_challenge_method ?? undefined,
            resource: result.resource ?? null,
            client: {
                id: result.client_id,
                scopes: result.scopes ?? [],
                organizationUuid: result.client_organization_uuid ?? null,
                redirectUris: result.redirect_uris,
                grants: result.grants,
            },
            user: {
                userId: result.user_id,
                organizationUuid: result.organization_uuid,
            },
        };
    }

    async revokeAuthorizationCode(code: AuthorizationCode): Promise<boolean> {
        const candidates = getStoredTokenCandidates(code.authorizationCode);
        if (candidates.length === 0) return false;
        const result = await this.database('oauth2_authorization_codes')
            .whereIn('authorization_code', candidates)
            .del();

        return result > 0;
    }

    private async getBoundGrant(
        database: Knex,
        token: {
            agentConnectionGrantUuid: string;
            resource: string | null;
            familyUuid: string | null;
        },
        client: Pick<Client, 'id'>,
        user: UserWithOrganizationUuid,
        allowUnboundFamily = false,
    ): Promise<AgentConnectionGrant> {
        const storedUser = await database('users')
            .innerJoin(
                'organization_memberships',
                'users.user_id',
                'organization_memberships.user_id',
            )
            .innerJoin(
                'organizations',
                'organization_memberships.organization_id',
                'organizations.organization_id',
            )
            .select(
                'users.user_uuid',
                'users.is_active',
                'organizations.organization_uuid',
            )
            .where('users.user_id', user.userId)
            .andWhere('organizations.organization_uuid', user.organizationUuid)
            .first();
        const grant = await new AgentConnectionGrantModel({
            database,
        }).findActive(token.agentConnectionGrantUuid, new Date());
        if (
            !storedUser ||
            storedUser.is_active !== true ||
            storedUser.organization_uuid !== user.organizationUuid ||
            !grant ||
            !(await agentConnectionGrantEnabled(this.featureFlagModel, {
                userUuid: storedUser.user_uuid,
                organizationUuid: user.organizationUuid,
            })) ||
            !matchesOAuthGrantBinding(grant, {
                subjectUserUuid: storedUser.user_uuid,
                organizationUuid: user.organizationUuid,
                clientId: client.id,
                resource: token.resource,
                familyUuid:
                    allowUnboundFamily &&
                    (grant.refreshFamilyUuid === null ||
                        token.familyUuid === null)
                        ? grant.refreshFamilyUuid
                        : token.familyUuid,
            })
        )
            throw new OAuth2Server.InvalidGrantError(
                'Agent connection grant is invalid',
            );
        return grant;
    }

    private async lockRefreshRotation(
        database: Knex,
        userId: number,
    ): Promise<void> {
        await database.raw(
            "SELECT pg_advisory_xact_lock(hashtext('oauth_refresh_rotation'), ?)",
            [userId],
        );
    }

    private async revokeRefreshFamily(
        database: Knex,
        token: Token,
        familyUuid: string | null,
        reason: 'reused' | 'race',
    ): Promise<void> {
        if (token.agentConnectionGrantUuid != null) {
            await new AgentConnectionGrantModel({ database }).revoke({
                grantUuid: token.agentConnectionGrantUuid,
                organizationUuid: token.user.organizationUuid,
                revokedByUserUuid: null,
                reason: 'refresh_reuse',
            });
            if (familyUuid !== null)
                Logger.warn('oauth_refresh_token_reuse', {
                    clientId: token.client.id,
                    userUuid: token.user.userUuid ?? null,
                    familyUuid,
                    reason,
                });
            return;
        }
        if (familyUuid === null) return;
        await database('oauth2_refresh_tokens')
            .where('family_uuid', familyUuid)
            .update({
                revoked_at: database.raw('coalesce(revoked_at, now())'),
            });
        await database('oauth2_access_tokens')
            .where('family_uuid', familyUuid)
            .whereNull('agent_connection_grant_uuid')
            .del();
        Logger.warn('oauth_refresh_token_reuse', {
            clientId: token.client.id,
            userUuid: token.user.userUuid ?? null,
            familyUuid,
            reason,
        });
    }

    private async consumeRefreshToken(
        database: Knex,
        token: Token,
        familyUuid: string | null,
    ): Promise<boolean> {
        if (!token.refreshToken) return false;
        const candidates = getStoredTokenCandidates(token.refreshToken);
        if (candidates.length === 0) return false;
        const consumed = await database('oauth2_refresh_tokens')
            .whereNull('revoked_at')
            .whereIn('refresh_token', candidates)
            .update({
                revoked_at: database.fn.now(),
                ...(familyUuid === null
                    ? {}
                    : {
                          family_uuid: database.raw(
                              'coalesce(family_uuid, ?)',
                              [familyUuid],
                          ),
                      }),
            });
        if (consumed > 0) return true;
        const parent = await database('oauth2_refresh_tokens')
            .select(
                'family_uuid',
                'agent_connection_grant_uuid',
                'organization_uuid',
            )
            .whereIn('refresh_token', candidates)
            .first();
        await this.revokeRefreshFamily(
            database,
            {
                ...token,
                agentConnectionGrantUuid:
                    parent?.agent_connection_grant_uuid ?? null,
                user: {
                    ...token.user,
                    organizationUuid:
                        parent?.organization_uuid ??
                        token.user.organizationUuid,
                },
            },
            parent?.family_uuid ?? null,
            'race',
        );
        return false;
    }

    async saveToken(
        token: Token & Partial<OAuthTokenBinding>,
        client: Client,
        user: UserWithOrganizationUuid,
    ): Promise<Token> {
        await this.assertMobileAppAccess(
            client,
            user.organizationUuid,
            'access_denied',
            { userId: user.userId, clientId: client.id },
        );
        // Every grant issues here, so a deactivated user cannot exchange a
        // code or keep a refresh token alive. Tokens bound to an agent
        // connection grant get the same check in getBoundGrant.
        if (token.agentConnectionGrantUuid == null) {
            const storedUser = await this.database('users')
                .where('user_id', user.userId)
                .first('is_active');
            if (storedUser?.is_active !== true)
                throw new OAuth2Server.InvalidGrantError(
                    'Account is deactivated',
                );
        }
        const { parentRefreshToken = null, ...issued } = token;
        if (parentRefreshToken === null) {
            const dynamicRegistration = /^mcp-[\w-]{16}$/.test(client.id);
            if (dynamicRegistration || issued.agentConnectionGrantUuid != null)
                return this.database.transaction(async (database) => {
                    if (dynamicRegistration)
                        await this.approveDynamicRegistration(
                            database,
                            client.id,
                        );
                    return this.persistToken(database, issued, client, user);
                });
            return this.persistToken(this.database, issued, client, user);
        }
        const candidates = getStoredTokenCandidates(parentRefreshToken);
        if (candidates.length === 0)
            throw new OAuth2Server.InvalidGrantError(
                issued.agentConnectionGrantUuid != null
                    ? 'Agent connection refresh binding is invalid'
                    : 'Refresh token is already used',
            );
        const saved = await this.database.transaction(async (database) => {
            await this.lockRefreshRotation(database, user.userId);
            if (issued.agentConnectionGrantUuid != null) {
                const stored = await database('oauth2_refresh_tokens')
                    .whereIn('refresh_token', candidates)
                    .forUpdate()
                    .first();
                if (
                    !stored ||
                    stored.agent_connection_grant_uuid !==
                        issued.agentConnectionGrantUuid ||
                    stored.family_uuid !== issued.familyUuid ||
                    stored.resource !== issued.resource ||
                    stored.client_id !== client.id ||
                    stored.user_id !== user.userId ||
                    stored.organization_uuid !== user.organizationUuid
                )
                    throw new OAuth2Server.InvalidGrantError(
                        'Agent connection refresh binding is invalid',
                    );
                const scopes = issued.scope ?? [];
                const storedScopes = stored.scope ?? [];
                if (
                    scopes.length !== storedScopes.length ||
                    scopes.some((scope) => !storedScopes.includes(scope))
                )
                    throw new OAuth2Server.InvalidScopeError(
                        'Agent connection scopes cannot change',
                    );
            }
            const parent = {
                ...issued,
                refreshToken: parentRefreshToken,
                client,
                user,
            };
            if (
                !(await this.consumeRefreshToken(
                    database,
                    parent,
                    issued.familyUuid ?? null,
                ))
            )
                return null;
            return this.persistToken(database, issued, client, user);
        });
        if (saved === null)
            throw new OAuth2Server.InvalidGrantError(
                'Refresh token is already used',
            );
        return saved;
    }

    private async persistToken(
        database: Knex,
        token: Token,
        client: Client,
        user: UserWithOrganizationUuid,
    ): Promise<Token> {
        let issued = token;
        if (token.agentConnectionGrantUuid != null) {
            const grant = await this.getBoundGrant(
                database,
                {
                    agentConnectionGrantUuid: token.agentConnectionGrantUuid,
                    resource: token.resource ?? null,
                    familyUuid: token.familyUuid ?? null,
                },
                client,
                user,
                true,
            );
            if (!token.familyUuid)
                throw new OAuth2Server.InvalidGrantError(
                    'Agent connection refresh family is missing',
                );
            await new AgentConnectionGrantModel({ database }).bindRefreshFamily(
                {
                    grantUuid: grant.grantUuid,
                    organizationUuid: grant.organizationUuid,
                    familyUuid: token.familyUuid,
                },
            );
            const clip = (expiry: Date | undefined) =>
                new Date(
                    Math.min(
                        expiry?.getTime() ?? Infinity,
                        grant.expiresAt.getTime(),
                    ),
                );
            issued = {
                ...token,
                accessTokenExpiresAt: clip(token.accessTokenExpiresAt),
                refreshTokenExpiresAt: clip(token.refreshTokenExpiresAt),
            };
        }
        const sessionExpiresAt: Date | null =
            token.sessionExpiresAt ??
            (client.id === DEFAULT_OAUTH_CLIENT_ID &&
            token.agentConnectionGrantUuid == null
                ? new Date(
                      Date.now() + CLI_PERSONAL_SESSION_LIFETIME_SECONDS * 1000,
                  )
                : null);
        if (sessionExpiresAt !== null) {
            if (sessionExpiresAt.getTime() <= Date.now())
                throw new OAuth2Server.InvalidGrantError(
                    'Session expired. Log in again.',
                );
            const clip = (expiry: Date | undefined) =>
                new Date(
                    Math.min(
                        expiry?.getTime() ?? Infinity,
                        sessionExpiresAt.getTime(),
                    ),
                );
            issued = {
                ...issued,
                accessTokenExpiresAt: clip(issued.accessTokenExpiresAt),
                refreshTokenExpiresAt: clip(issued.refreshTokenExpiresAt),
            };
        }
        issued = { ...issued, sessionExpiresAt };
        await database('oauth2_access_tokens').insert({
            access_token: issued.accessToken,
            resource: issued.resource ?? null,
            family_uuid: issued.familyUuid ?? null,
            agent_connection_grant_uuid:
                issued.agentConnectionGrantUuid ?? null,
            expires_at: issued.accessTokenExpiresAt,
            session_expires_at: sessionExpiresAt,
            scope: issued.scope ?? [],
            client_id: client.id,
            user_id: user.userId,
            organization_uuid: user.organizationUuid,
        });

        if (issued.refreshToken) {
            await database('oauth2_refresh_tokens').insert({
                refresh_token: issued.refreshToken,
                resource: issued.resource ?? null,
                family_uuid: issued.familyUuid ?? null,
                agent_connection_grant_uuid:
                    issued.agentConnectionGrantUuid ?? null,
                expires_at: issued.refreshTokenExpiresAt,
                session_expires_at: sessionExpiresAt,
                scope: issued.scope ?? [],
                client_id: client.id,
                user_id: user.userId,
                organization_uuid: user.organizationUuid,
            });

            await database('oauth2_refresh_tokens')
                .where('user_id', user.userId)
                .where((query) => {
                    if (
                        issued.familyUuid !== null &&
                        issued.familyUuid !== undefined
                    ) {
                        void query
                            .where((legacy) =>
                                legacy
                                    .whereNull('family_uuid')
                                    .where((expired) =>
                                        expired
                                            .where(
                                                'expires_at',
                                                '<',
                                                database.fn.now(),
                                            )
                                            .orWhere(
                                                'revoked_at',
                                                '<',
                                                database.raw(
                                                    "now() - interval '1 day'",
                                                ),
                                            ),
                                    ),
                            )
                            .orWhere((family) =>
                                family
                                    .whereNotNull('family_uuid')
                                    .whereNotExists(
                                        database(
                                            'oauth2_refresh_tokens as live',
                                        )
                                            .select(database.raw('1'))
                                            .where(
                                                'live.family_uuid',
                                                database.ref(
                                                    'oauth2_refresh_tokens.family_uuid',
                                                ),
                                            )
                                            .where(
                                                'live.expires_at',
                                                '>=',
                                                database.fn.now(),
                                            ),
                                    ),
                            );
                    } else {
                        void query
                            .where('expires_at', '<', database.fn.now())
                            .orWhere(
                                'revoked_at',
                                '<',
                                database.raw("now() - interval '1 day'"),
                            );
                    }
                })
                .del();
        }

        return { ...issued, client, user };
    }

    async isAccessTokenBoundToGrant(accessToken: string): Promise<boolean> {
        const candidates = getStoredTokenCandidates(accessToken);
        if (candidates.length === 0) return false;
        const row = await this.database('oauth2_access_tokens')
            .select('agent_connection_grant_uuid')
            .whereIn('access_token', candidates)
            .first();
        return row?.agent_connection_grant_uuid != null;
    }

    async getAccessToken(accessToken: string): Promise<Token | false> {
        const candidates = getStoredTokenCandidates(accessToken);
        if (candidates.length === 0) return false;
        const result = await this.database('oauth2_access_tokens')
            .select(
                'oauth2_access_tokens.*',
                'oauth2_clients.client_id',
                'oauth2_clients.client_secret',
                'oauth2_clients.redirect_uris',
                'oauth2_clients.grants',
                'oauth2_clients.scopes',
                'oauth2_clients.client_name',
                'oauth2_clients.organization_uuid as client_organization_uuid',
                'users.user_uuid',
            )
            .leftJoin(
                'oauth2_clients',
                'oauth2_access_tokens.client_id',
                'oauth2_clients.client_id',
            )
            .leftJoin('users', 'oauth2_access_tokens.user_id', 'users.user_id')
            .whereIn('oauth2_access_tokens.access_token', candidates)
            .first();

        if (!result) {
            return false;
        }

        await this.assertMobileAppAccess(
            { redirectUris: result.redirect_uris },
            result.organization_uuid,
            'access_denied',
            { userId: result.user_id, clientId: result.client_id },
        );

        const sessionExpiresAt =
            result.session_expires_at == null
                ? null
                : new Date(result.session_expires_at);
        if (
            sessionExpiresAt !== null &&
            sessionExpiresAt.getTime() <= Date.now()
        )
            return false;

        if (result.agent_connection_grant_uuid != null) {
            try {
                await this.getBoundGrant(
                    this.database,
                    {
                        agentConnectionGrantUuid:
                            result.agent_connection_grant_uuid,
                        resource: result.resource ?? null,
                        familyUuid: result.family_uuid ?? null,
                    },
                    { id: result.client_id },
                    {
                        userId: result.user_id,
                        organizationUuid: result.organization_uuid,
                    },
                );
            } catch {
                throw new OAuthBearerRefusalError();
            }
        }

        return {
            accessToken,
            sessionExpiresAt,
            familyUuid: result.family_uuid ?? null,
            agentConnectionGrantUuid:
                result.agent_connection_grant_uuid ?? null,
            resource: result.resource ?? null,
            accessTokenExpiresAt: new Date(result.expires_at),
            scope: result.scope ?? undefined,
            client: {
                id: result.client_id,
                scopes: result.scopes ?? [],
                organizationUuid: result.client_organization_uuid ?? null,
                redirectUris: result.redirect_uris,
                grants: result.grants,
            },
            user: {
                userId: result.user_id,
                userUuid: result.user_uuid,
                organizationUuid: result.organization_uuid,
            },
        };
    }

    async revokeToken(token: Token): Promise<boolean> {
        if (!token.refreshToken) {
            return false;
        }
        const candidates = getStoredTokenCandidates(token.refreshToken);
        if (candidates.length === 0) return false;

        if (
            await this.isSecurityStrictForOAuthUser(
                token.user as UserWithOrganizationUuid,
            )
        ) {
            return this.database.transaction(async (database) => {
                await this.lockRefreshRotation(database, token.user.userId);
                return this.consumeRefreshToken(database, token, null);
            });
        }

        const result = await this.database('oauth2_refresh_tokens')
            .whereIn('refresh_token', candidates)
            .update({
                revoked_at: this.database.raw('coalesce(revoked_at, now())'),
            });

        return result > 0;
    }

    async revokeUnboundRefreshFamily(
        familyUuid: string,
        userId: number,
    ): Promise<boolean> {
        return this.database.transaction(async (database) => {
            await this.lockRefreshRotation(database, userId);
            const deletedRefreshRows = await database('oauth2_refresh_tokens')
                .where('family_uuid', familyUuid)
                .whereNull('agent_connection_grant_uuid')
                .del();
            const deletedAccessRows = await database('oauth2_access_tokens')
                .where('family_uuid', familyUuid)
                .whereNull('agent_connection_grant_uuid')
                .del();
            return deletedRefreshRows > 0 || deletedAccessRows > 0;
        });
    }

    async deleteRefreshToken(refreshToken: string): Promise<boolean> {
        const candidates = getStoredTokenCandidates(refreshToken);
        if (candidates.length === 0) return false;
        const boundToken = await this.database('oauth2_refresh_tokens')
            .whereIn('refresh_token', candidates)
            .whereNotNull('agent_connection_grant_uuid')
            .first();
        if (boundToken?.agent_connection_grant_uuid != null) {
            await new AgentConnectionGrantModel({
                database: this.database,
            }).revoke({
                grantUuid: boundToken.agent_connection_grant_uuid,
                organizationUuid: boundToken.organization_uuid,
                revokedByUserUuid: null,
                reason: 'refresh_token_revoked',
            });
            return true;
        }
        const result = await this.database('oauth2_refresh_tokens')
            .whereIn('refresh_token', candidates)
            .whereNull('agent_connection_grant_uuid')
            .del();

        return result > 0;
    }

    async deleteAccessToken(accessToken: string): Promise<boolean> {
        const candidates = getStoredTokenCandidates(accessToken);
        if (candidates.length === 0) return false;
        const expired = await this.database('oauth2_access_tokens')
            .whereIn('access_token', candidates)
            .whereNotNull('agent_connection_grant_uuid')
            .update({
                expires_at: this.database.raw(
                    "least(expires_at, TIMESTAMP '1970-01-01 00:00:00')",
                ),
            });
        const result = await this.database('oauth2_access_tokens')
            .whereIn('access_token', candidates)
            .whereNull('agent_connection_grant_uuid')
            .del();

        return expired > 0 || result > 0;
    }

    async getRefreshToken(refreshToken: string): Promise<Token | false> {
        const candidates = getStoredTokenCandidates(refreshToken);
        if (candidates.length === 0) return false;
        const result = await this.database('oauth2_refresh_tokens')
            .select(
                'oauth2_refresh_tokens.*',
                'oauth2_clients.client_id',
                'oauth2_clients.client_secret',
                'oauth2_clients.redirect_uris',
                'oauth2_clients.grants',
                'oauth2_clients.scopes',
                'oauth2_clients.client_name',
                'oauth2_clients.organization_uuid as client_organization_uuid',
            )
            .leftJoin(
                'oauth2_clients',
                'oauth2_refresh_tokens.client_id',
                'oauth2_clients.client_id',
            )
            .whereIn('oauth2_refresh_tokens.refresh_token', candidates)
            .first();

        if (!result) {
            return false;
        }

        const sessionExpiresAt =
            result.session_expires_at == null
                ? null
                : new Date(result.session_expires_at);
        if (
            (sessionExpiresAt === null &&
                result.client_id === DEFAULT_OAUTH_CLIENT_ID &&
                result.agent_connection_grant_uuid == null) ||
            (sessionExpiresAt !== null &&
                sessionExpiresAt.getTime() <= Date.now())
        )
            throw new OAuth2Server.InvalidGrantError(
                'Session expired. Log in again.',
            );

        const token: Token = {
            accessToken: '',
            sessionExpiresAt,
            refreshToken,
            resource: result.resource ?? null,
            familyUuid: result.family_uuid ?? null,
            agentConnectionGrantUuid:
                result.agent_connection_grant_uuid ?? null,
            refreshTokenExpiresAt: new Date(
                Math.min(
                    new Date(result.expires_at).getTime(),
                    sessionExpiresAt?.getTime() ?? Infinity,
                ),
            ),
            scope: result.scope ?? undefined,
            client: {
                id: result.client_id,
                scopes: result.scopes ?? [],
                organizationUuid: result.client_organization_uuid ?? null,
                redirectUris: result.redirect_uris,
                grants: result.grants,
                refreshTokenLifetime: this.getRefreshTokenLifetime(
                    result.redirect_uris,
                ),
            },
            user: {
                userId: result.user_id,
                organizationUuid: result.organization_uuid,
            },
        };
        const strict =
            token.agentConnectionGrantUuid != null ||
            (await this.isSecurityStrictForOAuthUser(
                token.user as UserWithOrganizationUuid,
            ));
        token.securityStrict = strict;
        if (
            strict &&
            result.revoked_at !== null &&
            result.revoked_at !== undefined
        ) {
            if (token.familyUuid !== null) {
                await this.database.transaction(async (database) => {
                    await this.lockRefreshRotation(database, token.user.userId);
                    await this.revokeRefreshFamily(
                        database,
                        token,
                        token.familyUuid,
                        'reused',
                    );
                });
            }
            return false;
        }
        if (
            result.revoked_at !== null &&
            result.revoked_at !== undefined &&
            Date.now() - new Date(result.revoked_at).getTime() >
                this.getRotationGraceMs()
        ) {
            return false;
        }

        if (token.agentConnectionGrantUuid != null) {
            const grant = await this.getBoundGrant(
                this.database,
                {
                    agentConnectionGrantUuid: token.agentConnectionGrantUuid,
                    resource: token.resource ?? null,
                    familyUuid: token.familyUuid ?? null,
                },
                token.client,
                token.user as UserWithOrganizationUuid,
            );
            if (!token.familyUuid)
                throw new OAuth2Server.InvalidGrantError(
                    'Agent connection refresh family is missing',
                );
            token.refreshTokenExpiresAt = new Date(
                Math.min(
                    token.refreshTokenExpiresAt!.getTime(),
                    grant.expiresAt.getTime(),
                ),
            );
        }
        return token;
    }

    async generateAccessToken(
        client: Client,
        user: User,
        scope: Scope,
    ): Promise<string> {
        return `${AuthTokenPrefix.OAUTH_APP}${nanoid(64)}`;
    }

    async generateRefreshToken(
        client: Client,
        user: User,
        scope: Scope,
    ): Promise<string> {
        return `${AuthTokenPrefix.OAUTH_REFRESH}${nanoid(64)}`;
    }

    async isSecurityStrict(
        user: Pick<LightdashUser, 'userUuid' | 'organizationUuid'> | null,
    ): Promise<boolean> {
        return resolveOAuthSecurityStrict(this.featureFlagModel, user);
    }

    async isSecurityStrictForOAuthUser(
        user: UserWithOrganizationUuid,
    ): Promise<boolean> {
        const storedUser = await this.database('users')
            .select('user_uuid')
            .where('user_id', user.userId)
            .first();
        if (!storedUser) throw new AuthorizationError('OAuth user not found');
        return this.isSecurityStrict({
            userUuid: storedUser.user_uuid,
            organizationUuid: user.organizationUuid,
        });
    }

    static resolveScope(
        client: Client,
        scope: readonly string[] = [],
    ): {
        allowed: boolean;
        defaulted: boolean;
        requested: string[];
        scopes: string[];
        ignored: string[];
    } {
        const registeredScopes: string[] = client.scopes ?? [];
        const defaulted = scope.length === 0;
        const requested = [...(defaulted ? registeredScopes : scope)];
        const { known: scopes, ignored } = splitOAuthScopes(requested);
        const adminCreated = typeof client.organizationUuid === 'string';
        const allowed =
            scopes.length > 0 &&
            (!adminCreated ||
                registeredScopes.length === 0 ||
                scopes.every((knownScope) =>
                    registeredScopes.includes(knownScope),
                ));
        return { allowed, defaulted, requested, scopes, ignored };
    }

    static logScopeRefusal(
        client: Client,
        scopes: readonly string[],
        user: OAuthRecordUser,
    ): void {
        Logger.warn('access_refusal', {
            credential: 'oauth',
            mode: 'enforce',
            clientId: clientIdForOAuthRecord(client.id),
            scopes: scopesForOAuthRecord(scopes),
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid,
            method: null,
            routeTemplate: null,
            toolName: null,
            action: 'validateScope',
            subjectType: 'OAuthClient',
        });
    }

    async getOAuthRecordUser(user: unknown): Promise<OAuthRecordUser> {
        const { userId, userUuid, organizationUuid } = (user ?? {}) as {
            userId?: unknown;
            userUuid?: unknown;
            organizationUuid?: unknown;
        };
        const record = {
            userUuid: typeof userUuid === 'string' ? userUuid : null,
            organizationUuid:
                typeof organizationUuid === 'string' ? organizationUuid : null,
        };
        if (record.userUuid !== null || typeof userId !== 'number')
            return record;
        try {
            const stored = await this.database('users')
                .select('user_uuid')
                .where('user_id', userId)
                .first();
            return { ...record, userUuid: stored?.user_uuid ?? null };
        } catch {
            return record;
        }
    }

    async recordScopeResolution(
        client: Client,
        user: unknown,
        requestedScopes: readonly string[],
        resolvedScopes: readonly string[],
        grant: OAuthScopeGrant,
    ): Promise<void> {
        const resolution = OAuth2Model.resolveScope(client, requestedScopes);
        if (!resolution.defaulted && resolution.ignored.length === 0) return;
        logOAuthScopeResolution({
            clientId: client.id,
            registeredScopes: client.scopes ?? [],
            requestedScopes,
            resolvedScopes,
            user: await this.getOAuthRecordUser(user),
            grant,
        });
    }

    async validateScope(
        user: UserWithOrganizationUuid,
        client: Client,
        scope: string[] = [],
    ): Promise<string[] | false> {
        const resolution = OAuth2Model.resolveScope(client, scope);
        if (resolution.allowed) return resolution.scopes;
        OAuth2Model.logScopeRefusal(
            client,
            resolution.requested,
            await this.getOAuthRecordUser(user),
        );
        return false;
    }

    async validateRedirectUri(
        redirectUri: string,
        client: Client,
    ): Promise<boolean> {
        return (
            Array.isArray(client.redirectUris) &&
            client.redirectUris.some((uri) =>
                matchesRegisteredRedirectUri(redirectUri, uri),
            )
        );
    }

    async validateRedirectUriStrict(
        redirectUri: string,
        client: Client,
    ): Promise<boolean> {
        return (
            Array.isArray(client.redirectUris) &&
            client.redirectUris.some((uri) =>
                matchesRedirectUriStrict(redirectUri, uri),
            )
        );
    }

    async getDynamicRegistrationStatus(
        clientId: string,
    ): Promise<'active' | 'expired' | 'missing'> {
        const client = await this.database('oauth2_clients')
            .select(
                this.database.raw(
                    'registration_approved_at is null and registration_expires_at <= now() as expired',
                ),
            )
            .where('client_id', clientId)
            .first();
        if (!client) return 'missing';
        return client.expired ? 'expired' : 'active';
    }

    async deleteExpiredDynamicRegistrations(): Promise<number> {
        const expired = this.database('oauth2_clients')
            .select('client_id')
            .whereNull('registration_approved_at')
            .where('registration_expires_at', '<=', this.database.fn.now())
            .orderBy('registration_expires_at')
            .limit(1000)
            .forUpdate()
            .skipLocked();
        return this.database('oauth2_clients')
            .whereIn('client_id', expired)
            .delete();
    }

    async createClient({
        clientName,
        redirectUris,
        grantTypes = ['authorization_code', 'refresh_token'],
        scopes = [],
        clientSecret,
        organizationUuid,
        createdByUserUuid,
        dynamicRegistration,
    }: {
        clientName: string;
        redirectUris: string[];
        grantTypes?: string[];
        scopes?: string[];
        clientSecret?: string;
        organizationUuid?: string;
        createdByUserUuid?: string;
        dynamicRegistration?: boolean;
    }): Promise<{
        clientId: string;
        clientSecret?: string;
        clientName: string;
        redirectUris: string[];
        grantTypes: string[];
        scopes: string[];
        createdAt: Date;
    }> {
        const clientId = organizationUuid
            ? `oauth-${nanoid(16)}`
            : `mcp-${nanoid(16)}`;
        const generatedClientSecret = clientSecret || nanoid(32);
        const lifetime =
            this.lightdashConfig.auth.oauthServer
                ?.dynamicRegistrationLifetime ?? 300;

        const [client] = await this.database('oauth2_clients')
            .insert({
                client_id: clientId,
                client_secret: generatedClientSecret,
                redirect_uris: redirectUris,
                grants: grantTypes,
                scopes,
                client_name: clientName,
                organization_uuid: organizationUuid || null,
                created_by_user_uuid: createdByUserUuid || null,
                registration_expires_at: dynamicRegistration
                    ? this.database.raw("now() + ? * interval '1 second'", [
                          lifetime,
                      ])
                    : null,
            })
            .returning('*');

        return {
            clientId: client.client_id,
            clientSecret: client.client_secret,
            clientName: client.client_name,
            redirectUris: client.redirect_uris,
            grantTypes: client.grants,
            scopes: client.scopes,
            createdAt: client.created_at,
        };
    }

    async listClientsByOrganization(
        organizationUuid: string,
    ): Promise<OAuthClientSummary[]> {
        const clients = await this.database('oauth2_clients')
            .select('*')
            .where('organization_uuid', organizationUuid)
            .orderBy('created_at', 'desc');

        return clients.map((client) => ({
            clientId: client.client_id,
            clientName: client.client_name,
            redirectUris: client.redirect_uris,
            scopes: client.scopes || [],
            createdAt: client.created_at,
            createdByUserUuid: client.created_by_user_uuid,
        }));
    }

    async updateClient(
        clientId: string,
        organizationUuid: string | null,
        {
            clientName,
            redirectUris,
        }: {
            clientName: string;
            redirectUris: string[];
        },
    ): Promise<OAuthClientSummary | null> {
        let query = this.database('oauth2_clients').where(
            'client_id',
            clientId,
        );

        if (organizationUuid === null) {
            query = query.whereNull('organization_uuid');
        } else {
            query = query.andWhere('organization_uuid', organizationUuid);
        }

        const [updated] = await query
            .update({
                client_name: clientName,
                redirect_uris: redirectUris,
            })
            .returning('*');

        if (!updated) return null;

        return {
            clientId: updated.client_id,
            clientName: updated.client_name,
            redirectUris: updated.redirect_uris,
            scopes: updated.scopes || [],
            createdAt: updated.created_at,
            createdByUserUuid: updated.created_by_user_uuid,
        };
    }

    async deleteClient(
        clientId: string,
        organizationUuid: string | null,
    ): Promise<boolean> {
        let query = this.database('oauth2_clients').where(
            'client_id',
            clientId,
        );

        if (organizationUuid === null) {
            query = query.whereNull('organization_uuid');
        } else {
            query = query.andWhere('organization_uuid', organizationUuid);
        }

        const result = await query.del();

        return result > 0;
    }
}
