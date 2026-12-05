import { subject } from '@casl/ability';
import {
    ApiConnectorType,
    assertRegisteredAccount,
    DATA_APP_VIZ_TEMPLATE,
    EXTERNAL_CONNECTION_DEFAULTS,
    ForbiddenError,
    getErrorMessage,
    isJwtUser,
    LIVE_SOURCE_AI_HINT_MAX_LENGTH,
    MissingConfigError,
    NotFoundError,
    ParameterError,
    TooManyRequestsError,
    type Account,
    type ApiSaveExternalConnectionSampleRequest,
    type CreateExternalConnection,
    type ExternalConnection,
    type ExternalConnectionAuthType,
    type ExternalConnectionConfigProposal,
    type ExternalConnectionKind,
    type ExternalConnectionLinkedApps,
    type ExternalConnectionListItem,
    type ExternalConnectionMethod,
    type ExternalConnectionSample,
    type ExternalConnectionSampleRequest,
    type ExternalConnectionTestResponse,
    type ExternalFetchRequest,
    type ExternalFetchResponse,
    type RegisteredAccount,
    type UpdateExternalConnection,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { performance } from 'node:perf_hooks';
import { LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
import { toSessionUser } from '../../../auth/account';
import { type LightdashConfig } from '../../../config/parseConfig';
import { type AppModel } from '../../../models/AppModel';
import { BaseService } from '../../../services/BaseService';
import { getLiveIntegration } from '../../../services/QuerySourceService/live/registry';
import {
    getLiveSourceTestCheck,
    getLiveSourceTestRequest,
} from '../../../services/QuerySourceService/live/testCheck';
import type { SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
import {
    normalizeCredentialUrlHref,
    normalizeCredentialUrlOrigin,
} from '../../../utils/credentialDestination';
import {
    SecureFetchError,
    type AllowedPrivateHostCidrs,
} from '../../../utils/secureFetch/secureFetch';
import { type ExternalConnectionModel } from '../../models/ExternalConnectionModel';
import { generateExternalConnectionConfigProposal } from '../ai/agents/externalConnectionConfigGenerator';
import { getModel } from '../ai/models';
import { type GeneratorModelOptions } from '../ai/models/types';
import { type OrgAiCopilotConfigResolver } from '../ai/OrgAiCopilotConfigResolver';
import {
    assertCanViewApp,
    assertCanViewEmbeddedApp,
    type DataAppProjectContext,
} from '../AppGenerateService/appAuthz';
import { type AppGenerateService } from '../AppGenerateService/AppGenerateService';
import {
    assertSupabaseKey,
    validateApiSourceConnection,
    withApiSourceAccessRules,
} from '../connections/apiSourceConnection';
import {
    assertCanManageConnection,
    assertCanViewConnection,
    connectionKindProperties,
    loadProjectConnection,
} from '../connections/connectionAccess';
import {
    ConnectionFetcher,
    UNSAVED_CONNECTION_UUID,
} from '../connections/ConnectionFetcher';
import {
    getConnectionKind,
    getConnectionSubject,
    getExternalConnectionSubject,
    getRequestedConnectionKind,
} from '../connections/externalConnectionAuthz';
import {
    validateExternalConnectionConfig,
    validateServiceAccountKeyfile,
} from '../connections/externalConnectionConfigValidation';
import { type GoogleServiceAccountTokenProvider } from '../connections/GoogleServiceAccountTokenProvider';
import { type OAuthAuthorizationCodeTokenClient } from '../connections/OAuthAuthorizationCodeTokenClient';
import { type OAuthClientCredentialsTokenProvider } from '../connections/OAuthClientCredentialsTokenProvider';
import {
    computeMinuteWindow,
    normalizeAndValidatePath,
    serializeRequestBody,
} from '../connections/proxyValidation';
import { type EmbedService } from '../EmbedService/EmbedService';
import { LiveSourceService } from '../LiveSourceService/LiveSourceService';

type ExternalConnectionServiceArguments = {
    allowedPrivateHostCidrs: AllowedPrivateHostCidrs;
    analytics: LightdashAnalytics;
    externalConnectionModel: ExternalConnectionModel;
    liveSourceService: LiveSourceService;
    appModel: AppModel;
    appGenerateService: AppGenerateService;
    embedService: EmbedService;
    spacePermissionService: SpacePermissionService;
    googleTokenProvider: GoogleServiceAccountTokenProvider;
    oauthClientCredentialsTokenProvider: OAuthClientCredentialsTokenProvider;
    oauthAuthorizationCodeTokenClient: OAuthAuthorizationCodeTokenClient;
    orgAiCopilotConfigResolver: OrgAiCopilotConfigResolver;
    lightdashConfig: Pick<LightdashConfig, 'liveSources' | 'auth'>;
};

export class ExternalConnectionService extends BaseService {
    private readonly analytics: LightdashAnalytics;

    private readonly externalConnectionModel: ExternalConnectionModel;

    private readonly liveSourceService: LiveSourceService;

    private readonly connectionFetcher: ConnectionFetcher;

    private readonly appModel: AppModel;

    private readonly appGenerateService: AppGenerateService;

    private readonly embedService: EmbedService;

    private readonly spacePermissionService: SpacePermissionService;

    private readonly orgAiCopilotConfigResolver: OrgAiCopilotConfigResolver;

    private static readonly MAX_PROPOSAL_DESCRIPTION_CHARS = 2_000;

    constructor(args: ExternalConnectionServiceArguments) {
        super();
        this.analytics = args.analytics;
        this.externalConnectionModel = args.externalConnectionModel;
        this.liveSourceService = args.liveSourceService;
        this.connectionFetcher = new ConnectionFetcher({
            allowedPrivateHostCidrs: args.allowedPrivateHostCidrs,
            externalConnectionModel: args.externalConnectionModel,
            googleTokenProvider: args.googleTokenProvider,
            oauthClientCredentialsTokenProvider:
                args.oauthClientCredentialsTokenProvider,
            oauthAuthorizationCodeTokenClient:
                args.oauthAuthorizationCodeTokenClient,
            lightdashConfig: args.lightdashConfig,
            getLiveAccessRules: (connection) =>
                this.liveSourceService.getLiveAccessRules(connection),
            logger: this.logger,
        });
        this.appModel = args.appModel;
        this.appGenerateService = args.appGenerateService;
        this.embedService = args.embedService;
        this.spacePermissionService = args.spacePermissionService;
        this.orgAiCopilotConfigResolver = args.orgAiCopilotConfigResolver;
    }

    /** Data app linking never applies to live sources. */
    private static assertNoDataAppLinking(
        kind: ExternalConnectionKind,
        allowDataAppBuilderLinking: boolean | undefined,
    ) {
        if (kind === 'live_source' && allowDataAppBuilderLinking) {
            throw new ParameterError(
                'Live sources cannot be linked to data apps',
            );
        }
    }

    private static assertNotSignInType(type: ExternalConnectionAuthType) {
        if (type === 'oauth_authorization_code') {
            throw new ParameterError(
                'Signed-in connections are set up by signing in from Live sources',
            );
        }
    }

    private assertCanManage(
        account: RegisteredAccount,
        projectUuid: string,
        organizationUuid: string,
        kind: ExternalConnectionKind,
    ): void {
        assertCanManageConnection(
            this.createAuditedAbility(account),
            projectUuid,
            organizationUuid,
            kind,
        );
    }

    private assertCanView(
        account: RegisteredAccount,
        connection: Pick<
            ExternalConnection,
            | 'organizationUuid'
            | 'projectUuid'
            | 'allowDataAppBuilderLinking'
            | 'kind'
            | 'apiSource'
        >,
        errorMessage?: string,
    ): void {
        assertCanViewConnection(
            this.createAuditedAbility(account),
            connection,
            errorMessage,
        );
    }

    private async getDataAppProjectContext(
        projectUuid: string,
    ): Promise<DataAppProjectContext> {
        const context =
            await this.externalConnectionModel.findProjectAbilityContext(
                projectUuid,
            );
        if (!context) {
            throw new NotFoundError('Project not found');
        }
        return { ...context, projectUuid };
    }

    /**
     * Loads the app row and asserts the caller can `manage` the DataApp,
     * mirroring AppGenerateService's assertCanManageApp pattern (space
     * context + createdByUserUuid). Returns the app row for downstream use.
     */
    private async assertCanManageApp(
        account: RegisteredAccount,
        appUuid: string,
    ): Promise<{
        app_id: string;
        project_uuid: string;
        space_uuid: string | null;
        created_by_user_uuid: string;
        organization_uuid: string;
    }> {
        const app = await this.externalConnectionModel.findApp(appUuid);
        if (!app) {
            throw new NotFoundError('Data app not found');
        }

        const spaceContext = app.space_uuid
            ? await this.spacePermissionService.resolveAccess(account.user.id, {
                  type: 'space',
                  spaceUuid: app.space_uuid,
              })
            : {};
        const projectContext = await this.getDataAppProjectContext(
            app.project_uuid,
        );

        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'manage',
                subject('DataApp', {
                    ...projectContext,
                    createdByUserUuid: app.created_by_user_uuid,
                    ...spaceContext,
                }),
            )
        ) {
            throw new ForbiddenError(
                'You do not have permission to manage this data app',
            );
        }
        return app;
    }

    async create(
        account: RegisteredAccount,
        projectUuid: string,
        data: CreateExternalConnection,
        // Forced slug is only used by content-as-code upserts; the public
        // CRUD API always generates one from the name.
        options?: { slug?: string },
    ): Promise<ExternalConnection> {
        // Derive the org from the project — never trust the caller's org — so an
        // org admin cannot create a connection against another org's project.
        const organizationUuid =
            await this.externalConnectionModel.getProjectOrganizationUuid(
                projectUuid,
            );
        if (!organizationUuid) {
            throw new NotFoundError('Project not found');
        }
        this.assertCanManage(
            account,
            projectUuid,
            organizationUuid,
            getRequestedConnectionKind(data),
        );
        ExternalConnectionService.assertNoDataAppLinking(
            getRequestedConnectionKind(data),
            data.allowDataAppBuilderLinking,
        );
        ExternalConnectionService.assertNotSignInType(data.type);
        const config = withApiSourceAccessRules(data);
        validateExternalConnectionConfig(config, Boolean(config.secret));
        validateApiSourceConnection(config);
        if (config.apiSource) {
            await this.liveSourceService.assertLiveIntegrationEnabled(
                organizationUuid,
                config.apiSource.connector,
            );
        }
        if (config.type === 'google_service_account' && config.secret) {
            validateServiceAccountKeyfile(config.secret);
        }
        const explorePrefix =
            await this.liveSourceService.resolveNewExplorePrefix(
                projectUuid,
                config,
            );
        const connection = await this.liveSourceService.holdExplorePrefix(
            await this.externalConnectionModel.create(
                projectUuid,
                organizationUuid,
                account.user.id,
                config,
                options,
            ),
            explorePrefix,
        );
        if (connection.kind === 'live_source') {
            this.liveSourceService.trackLiveSourceLifecycle(
                account,
                'created',
                connection,
            );
        } else {
            this.analytics.track({
                event: 'external_connection.created',
                userId: account.user.id,
                properties: {
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    externalConnectionUuid: connection.externalConnectionUuid,
                    ...connectionKindProperties(connection),
                    authType: connection.type,
                },
            });
        }
        await this.liveSourceService.scheduleApiSourceSchemaScan(
            account,
            connection,
        );
        await this.liveSourceService.syncApiSourceExploresAfterChange(
            account,
            connection,
            'useBaseLayer',
        );
        return connection;
    }

    async list(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<ExternalConnectionListItem[]> {
        // Derive the org from the project, not the caller, and filter by both,
        // so an org admin cannot list another org's project's connections.
        const organizationUuid =
            await this.externalConnectionModel.getProjectOrganizationUuid(
                projectUuid,
            );
        if (!organizationUuid) {
            throw new NotFoundError('Project not found');
        }
        const ability = this.createAuditedAbility(account);
        const canSeeEither =
            ability.can(
                'view',
                getExternalConnectionSubject({
                    organizationUuid,
                    projectUuid,
                    allowDataAppBuilderLinking: true,
                }),
            ) ||
            ability.can(
                'manage',
                getConnectionSubject('live_source', {
                    organizationUuid,
                    projectUuid,
                }),
            );
        if (!canSeeEither) {
            throw new ForbiddenError(
                'You do not have permission to view external connections',
            );
        }

        const connections =
            await this.liveSourceService.withoutDisabledIntegrations(
                organizationUuid,
                await this.externalConnectionModel.list(
                    projectUuid,
                    organizationUuid,
                    { kind: null },
                ),
            );
        // Each row by its own subject: live sources need manage:LiveSource
        return connections.filter((connection) => {
            const kind = getConnectionKind(connection);
            return ability.can(
                kind === 'live_source' ? 'manage' : 'view',
                getConnectionSubject(kind, connection),
            );
        });
    }

    async listLinkedApps(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ExternalConnectionLinkedApps> {
        await this.getOwnedConnection(account, projectUuid, connectionUuid);
        return this.externalConnectionModel.listLinkedApps(connectionUuid);
    }

    private async loadConnection(
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ExternalConnection> {
        return loadProjectConnection(
            this.externalConnectionModel,
            projectUuid,
            connectionUuid,
        );
    }

    private async getOwnedConnection(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ExternalConnection> {
        const connection = await this.loadConnection(
            projectUuid,
            connectionUuid,
        );
        this.assertCanManage(
            account,
            connection.projectUuid,
            connection.organizationUuid,
            getConnectionKind(connection),
        );
        return connection;
    }

    private async getViewableConnection(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ExternalConnection> {
        const connection = await this.loadConnection(
            projectUuid,
            connectionUuid,
        );
        this.assertCanView(account, connection);
        return connection;
    }

    private async getLinkableConnection(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ExternalConnection> {
        const connection = await this.loadConnection(
            projectUuid,
            connectionUuid,
        );
        if (getConnectionKind(connection) === 'live_source') {
            throw new ParameterError(
                'Live sources cannot be linked to data apps',
            );
        }
        this.assertCanView(
            account,
            connection,
            'You do not have permission to link this external connection',
        );
        return connection;
    }

    async get(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ExternalConnection> {
        return this.getViewableConnection(account, projectUuid, connectionUuid);
    }

    private static resolveConnectionUpdate(
        existing: ExternalConnection,
        data: UpdateExternalConnection,
    ): ExternalConnection {
        const resultingType = data.type ?? existing.type;
        const typeChanged =
            data.type !== undefined && data.type !== existing.type;
        const originChanged =
            data.origin !== undefined &&
            normalizeCredentialUrlOrigin(data.origin) !==
                normalizeCredentialUrlOrigin(existing.origin);
        const keepsOAuthClientCredentialsType =
            existing.type === 'oauth_client_credentials' &&
            resultingType === 'oauth_client_credentials';
        const oauthTokenUrlChanged =
            keepsOAuthClientCredentialsType &&
            data.oauthTokenUrl !== undefined &&
            normalizeCredentialUrlHref(data.oauthTokenUrl ?? '') !==
                normalizeCredentialUrlHref(existing.oauthTokenUrl ?? '');
        const oauthClientIdChanged =
            keepsOAuthClientCredentialsType &&
            data.oauthClientId !== undefined &&
            data.oauthClientId !== existing.oauthClientId;

        // A stored secret is valid only for its current auth type and credential
        // destinations. Changing one requires the caller to supply a new one.
        if (
            originChanged &&
            !typeChanged &&
            data.secret === undefined &&
            existing.hasSecret
        ) {
            throw new ParameterError(
                'Re-enter the secret to change the origin: a saved secret is never sent to a new origin',
            );
        }
        let hasSecretAfter: boolean;
        if (data.secret === null) {
            hasSecretAfter = false;
        } else if (data.secret) {
            hasSecretAfter = true;
        } else {
            hasSecretAfter =
                !typeChanged &&
                !originChanged &&
                !oauthTokenUrlChanged &&
                !oauthClientIdChanged &&
                existing.hasSecret;
        }

        // Type-specific fields never carry across auth type changes and are
        // cleared when they do not belong to the resulting type.
        const resolveTypeField = <T>(
            belongsToResultingType: boolean,
            patchValue: T | undefined,
            existingValue: T,
        ): T | null => {
            if (!belongsToResultingType) return null;
            if (patchValue !== undefined) return patchValue;
            return typeChanged ? null : existingValue;
        };
        const apiKeyName = resolveTypeField(
            resultingType === 'api_key',
            data.apiKeyName,
            existing.apiKeyName,
        );
        const apiKeyLocation = resolveTypeField(
            resultingType === 'api_key',
            data.apiKeyLocation,
            existing.apiKeyLocation,
        );
        const oauthScopes = resolveTypeField(
            resultingType === 'google_service_account' ||
                resultingType === 'oauth_client_credentials',
            data.oauthScopes,
            existing.oauthScopes,
        );
        const usesOAuthClient =
            resultingType === 'oauth_client_credentials' ||
            resultingType === 'oauth_authorization_code';
        const oauthTokenUrl = resolveTypeField(
            usesOAuthClient,
            data.oauthTokenUrl,
            existing.oauthTokenUrl,
        );
        const oauthClientId = resolveTypeField(
            usesOAuthClient,
            data.oauthClientId,
            existing.oauthClientId,
        );
        const oauthClientAuthMethod = resolveTypeField(
            resultingType === 'oauth_client_credentials',
            data.oauthClientAuthMethod,
            existing.oauthClientAuthMethod,
        );

        const resolved = withApiSourceAccessRules<ExternalConnection>({
            ...existing,
            name: data.name ?? existing.name,
            type: resultingType,
            origin: data.origin ?? existing.origin,
            allowBrowserImages:
                data.allowBrowserImages ?? existing.allowBrowserImages,
            allowDataAppBuilderLinking:
                data.allowDataAppBuilderLinking ??
                existing.allowDataAppBuilderLinking,
            forwardUserIdentity:
                data.forwardUserIdentity ??
                existing.forwardUserIdentity ??
                false,
            instructions:
                data.instructions !== undefined
                    ? data.instructions
                    : existing.instructions,
            allowedPathPrefixes:
                data.allowedPathPrefixes ?? existing.allowedPathPrefixes,
            allowedMethods: data.allowedMethods ?? existing.allowedMethods,
            allowedContentTypes:
                data.allowedContentTypes ?? existing.allowedContentTypes,
            responseMaxBytes:
                data.responseMaxBytes ?? existing.responseMaxBytes,
            requestMaxBytes: data.requestMaxBytes ?? existing.requestMaxBytes,
            timeoutMs: data.timeoutMs ?? existing.timeoutMs,
            rateLimitPerMinute:
                data.rateLimitPerMinute !== undefined
                    ? data.rateLimitPerMinute
                    : existing.rateLimitPerMinute,
            apiKeyName,
            apiKeyLocation,
            oauthScopes,
            oauthTokenUrl,
            oauthClientId,
            oauthClientAuthMethod,
            customHeaders:
                data.customHeaders !== undefined
                    ? data.customHeaders
                    : existing.customHeaders,
            apiSource:
                data.apiSource !== undefined
                    ? data.apiSource
                    : (existing.apiSource ?? null),
            hasSecret: hasSecretAfter,
        });

        // A disconnected live source stays valid while its sign-in is left alone
        const staysDisconnected =
            existing.kind === 'live_source' &&
            !existing.hasSecret &&
            !typeChanged &&
            !originChanged &&
            !oauthTokenUrlChanged &&
            !oauthClientIdChanged;
        validateExternalConnectionConfig(
            resolved,
            hasSecretAfter || staysDisconnected,
            { awaitingSignIn: staysDisconnected },
        );
        validateApiSourceConnection({ ...resolved, secret: data.secret });
        // A secret-less same-type update keeps the already-validated stored
        // keyfile; only a replacement keyfile needs parsing again.
        if (resultingType === 'google_service_account' && data.secret) {
            validateServiceAccountKeyfile(data.secret);
        }

        return resolved;
    }

    async update(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        data: UpdateExternalConnection,
    ): Promise<ExternalConnection> {
        const existing = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const isLiveSource = existing.kind === 'live_source';
        // Saving a live source rescans its integration, so a turned-off one
        // can only be deleted until it is turned back on.
        if (existing.apiSource) {
            await this.liveSourceService.assertLiveIntegrationEnabled(
                existing.organizationUuid,
                existing.apiSource.connector,
            );
        }
        if (!isLiveSource && data.apiSource) {
            throw new ParameterError(
                'A data app connection cannot become a live source',
            );
        }
        if (isLiveSource && data.apiSource === null) {
            throw new ParameterError(
                'A live source cannot drop its integration settings',
            );
        }
        ExternalConnectionService.assertNoDataAppLinking(
            getConnectionKind(existing),
            data.allowDataAppBuilderLinking,
        );
        if (data.aiHint !== undefined && !isLiveSource) {
            throw new ParameterError('Only live sources have an AI hint');
        }
        const aiHint =
            data.aiHint?.trim() ||
            (data.aiHint === undefined ? undefined : null);
        if ((aiHint?.length ?? 0) > LIVE_SOURCE_AI_HINT_MAX_LENGTH) {
            throw new ParameterError(
                `The AI hint can be at most ${LIVE_SOURCE_AI_HINT_MAX_LENGTH} characters`,
            );
        }
        if (data.tags !== undefined && !isLiveSource) {
            throw new ParameterError('Only live sources have tags');
        }
        const tags =
            data.tags === undefined
                ? undefined
                : LiveSourceService.parseLiveSourceTags(data.tags);
        // A hint or tags only reach the explores, so they need no scan
        const { aiHint: _aiHint, tags: _tags, ...settings } = data;
        const changesOnlyExploreDetails =
            (data.aiHint !== undefined || data.tags !== undefined) &&
            Object.entries(settings).every(
                ([key, value]) =>
                    value === undefined ||
                    isEqual(value, existing[key as keyof ExternalConnection]),
            );
        const changesTags =
            tags !== undefined && !isEqual(tags, existing.tags ?? []);
        // Other changes sync the explores without failing the save, which
        // could leave them on the old tags
        if (changesTags && !changesOnlyExploreDetails) {
            throw new ParameterError(
                'Save tags on their own, without other settings',
            );
        }
        if (data.type !== undefined && data.type !== existing.type) {
            ExternalConnectionService.assertNotSignInType(data.type);
        }
        if (
            existing.type === 'oauth_authorization_code' &&
            (data.type ?? existing.type) === existing.type &&
            (data.secret !== undefined ||
                data.oauthTokenUrl !== undefined ||
                data.oauthClientId !== undefined ||
                (data.origin !== undefined &&
                    data.origin !== existing.origin) ||
                (data.apiSource !== undefined &&
                    !isEqual(data.apiSource, existing.apiSource)))
        ) {
            throw new ParameterError(
                'Reconnect this source to change its sign-in, region, project or site',
            );
        }
        if (
            existing.apiSource?.connector === ApiConnectorType.AIRTABLE &&
            data.apiSource?.connector === ApiConnectorType.AIRTABLE &&
            data.apiSource.baseId !== existing.apiSource.baseId
        ) {
            throw new ParameterError(
                'Add a new Airtable source to read another base',
            );
        }
        const resolved = ExternalConnectionService.resolveConnectionUpdate(
            existing,
            data,
        );
        // Persist the resolved type-specific fields so foreign fields (and the
        // stale scopes/api-key config) are cleared when the type changes.
        const updated = await this.externalConnectionModel.update(
            connectionUuid,
            account.user.id,
            {
                ...data,
                aiHint,
                tags,
                apiKeyName: resolved.apiKeyName,
                apiKeyLocation: resolved.apiKeyLocation,
                oauthScopes: resolved.oauthScopes,
                oauthTokenUrl: resolved.oauthTokenUrl,
                oauthClientId: resolved.oauthClientId,
                oauthClientAuthMethod: resolved.oauthClientAuthMethod,
                ...(resolved.apiSource
                    ? {
                          allowedPathPrefixes: resolved.allowedPathPrefixes,
                          allowedMethods: resolved.allowedMethods,
                          allowedContentTypes: resolved.allowedContentTypes,
                          timeoutMs: resolved.timeoutMs,
                          responseMaxBytes: resolved.responseMaxBytes,
                      }
                    : {}),
            },
        );
        if (
            isLiveSource &&
            (data.secret !== undefined ||
                updated.type !== existing.type ||
                updated.origin !== existing.origin ||
                !isEqual(updated.apiSource, existing.apiSource))
        ) {
            await this.liveSourceService.purgeAfterCredentialChange(
                connectionUuid,
            );
        }
        if (updated.kind === 'live_source') {
            this.liveSourceService.trackLiveSourceLifecycle(
                account,
                'updated',
                updated,
            );
        } else {
            this.analytics.track({
                event: 'external_connection.updated',
                userId: account.user.id,
                properties: {
                    organizationId: existing.organizationUuid,
                    projectId: projectUuid,
                    externalConnectionUuid: connectionUuid,
                    ...connectionKindProperties(updated),
                },
            });
        }
        if (
            data.secret !== undefined ||
            !isEqual(updated.apiSource, existing.apiSource)
        ) {
            await this.liveSourceService.scheduleApiSourceSchemaScan(
                account,
                updated,
            );
        }
        if (changesOnlyExploreDetails && updated.apiSource) {
            await this.liveSourceService.rebuildAfterExploreDetailsChange(
                account,
                existing,
                updated,
                updated.apiSource,
                changesTags,
            );
            return updated;
        }
        // Same target and a saved scan: a failing scan can't hold back a rename
        const hasSavedScan =
            isLiveSource &&
            isEqual(updated.apiSource, existing.apiSource) &&
            (await this.liveSourceService.hasSavedRefresh(connectionUuid));
        await this.liveSourceService.syncApiSourceExploresAfterChange(
            account,
            updated,
            hasSavedScan ? 'useBaseLayer' : 'throw',
        );
        return updated;
    }

    async delete(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<void> {
        const existing = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        await this.externalConnectionModel.softDelete(connectionUuid);
        if (existing.kind === 'live_source') {
            await this.liveSourceService.deleteLiveSourceExplores(
                projectUuid,
                connectionUuid,
            );
            this.liveSourceService.trackLiveSourceLifecycle(
                account,
                'deleted',
                existing,
            );
        } else {
            this.analytics.track({
                event: 'external_connection.deleted',
                userId: account.user.id,
                properties: {
                    organizationId: existing.organizationUuid,
                    projectId: projectUuid,
                    externalConnectionUuid: connectionUuid,
                    ...connectionKindProperties(existing),
                },
            });
        }
    }

    async rotateSecret(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        secret: string,
    ): Promise<ExternalConnection> {
        const existing = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        ExternalConnectionService.assertNotSignInType(existing.type);
        assertSupabaseKey(existing.apiSource, secret);
        await this.externalConnectionModel.rotateSecret(connectionUuid, secret);
        if (existing.kind === 'live_source') {
            await this.liveSourceService.purgeAfterCredentialChange(
                connectionUuid,
            );
        }
        if (existing.kind === 'live_source') {
            this.liveSourceService.trackLiveSourceLifecycle(
                account,
                'secret_rotated',
                existing,
            );
        } else {
            this.analytics.track({
                event: 'external_connection.secret_rotated',
                userId: account.user.id,
                properties: {
                    organizationId: existing.organizationUuid,
                    projectId: projectUuid,
                    externalConnectionUuid: connectionUuid,
                },
            });
        }
        return this.getOwnedConnection(account, projectUuid, connectionUuid);
    }

    async listAppLinks(
        account: RegisteredAccount,
        projectUuid: string,
        appUuid: string,
    ): Promise<Array<{ alias: string; connection: ExternalConnection }>> {
        const app = await this.assertCanManageApp(account, appUuid);
        if (app.project_uuid !== projectUuid) {
            throw new NotFoundError('Data app not found');
        }
        return this.externalConnectionModel.listAppLinks(app.app_id);
    }

    async linkToApp(
        account: RegisteredAccount,
        projectUuid: string,
        appUuid: string,
        externalConnectionUuid: string,
        alias: string,
    ): Promise<void> {
        const app = await this.assertCanManageApp(account, appUuid);
        if (app.project_uuid !== projectUuid) {
            throw new NotFoundError('Data app not found');
        }
        if (!/^[a-z0-9_-]+$/i.test(alias) || alias.length > 64) {
            throw new ParameterError(
                'Alias must contain only letters, numbers, hyphens, and underscores (max 64 chars)',
            );
        }
        const connection = await this.getLinkableConnection(
            account,
            projectUuid,
            externalConnectionUuid,
        );
        await this.externalConnectionModel.linkToApp(
            app.app_id,
            externalConnectionUuid,
            alias,
        );
        this.analytics.track({
            event: 'external_connection.linked',
            userId: account.user.id,
            properties: {
                organizationId: connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid,
                appUuid,
                alias,
            },
        });
    }

    async unlinkFromApp(
        account: RegisteredAccount,
        projectUuid: string,
        appUuid: string,
        alias: string,
    ): Promise<void> {
        const app = await this.assertCanManageApp(account, appUuid);
        if (app.project_uuid !== projectUuid) {
            throw new NotFoundError('Data app not found');
        }
        const links = await this.externalConnectionModel.listAppLinks(
            app.app_id,
        );
        const link = links.find((l) => l.alias === alias);
        if (!link) {
            throw new NotFoundError('App external connection link not found');
        }
        await this.externalConnectionModel.unlinkFromApp(app.app_id, alias);
        this.analytics.track({
            event: 'external_connection.unlinked',
            userId: account.user.id,
            properties: {
                organizationId: link.connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: link.connection.externalConnectionUuid,
                appUuid,
                alias,
            },
        });
    }

    private async authorizeProxyApp(
        account: Account,
        projectUuid: string,
        appUuid: string,
        chartContext: ExternalFetchRequest['chartContext'],
    ) {
        if (isJwtUser(account)) {
            const app = await this.appModel.findApp(appUuid, projectUuid);
            if (!app) {
                throw new ForbiddenError(
                    'Data app is not authorized by this embed',
                );
            }
            // Chart types inherit authorization from the chart or explorer rendering them.
            if (app.template === DATA_APP_VIZ_TEMPLATE) {
                await this.embedService.assertCanAccessDataAppVisualization(
                    account,
                    projectUuid,
                    appUuid,
                    chartContext,
                );
            } else {
                await assertCanViewEmbeddedApp(
                    {
                        createAuditedAbility: (embeddedAccount) =>
                            this.createAuditedAbility(embeddedAccount),
                        appModel: this.appModel,
                    },
                    account,
                    app,
                );
            }
            return app;
        }

        assertRegisteredAccount(account);
        const user = toSessionUser(account);
        const app = await this.appModel.getApp(appUuid, projectUuid);
        const assertCanViewDataApp = () =>
            assertCanViewApp(
                {
                    auditedAbility: this.createAuditedAbility(user),
                    resolveAccess: (userUuid, targetApp) =>
                        this.spacePermissionService.resolveAccess(userUuid, {
                            type: 'app',
                            appUuid: targetApp.app_id,
                            organizationUuid: targetApp.organization_uuid,
                            projectUuid: targetApp.project_uuid,
                            spaceUuid: targetApp.space_uuid,
                        }),
                    getProjectContext: (appProjectUuid) =>
                        this.getDataAppProjectContext(appProjectUuid),
                },
                user,
                app,
            );
        if (app.template !== DATA_APP_VIZ_TEMPLATE) {
            await assertCanViewDataApp();
            return app;
        }

        // Chart type authors keep data app permissions; chart access is additive.
        try {
            await assertCanViewDataApp();
        } catch (error) {
            if (
                !(error instanceof ForbiddenError) &&
                !(error instanceof NotFoundError)
            ) {
                throw error;
            }
            await this.appGenerateService.assertCanAccessDataAppVisualization(
                account,
                projectUuid,
                appUuid,
                chartContext,
            );
        }
        return app;
    }

    async proxyFetch(
        account: Account,
        projectUuid: string,
        appUuid: string,
        req: ExternalFetchRequest,
    ): Promise<ExternalFetchResponse> {
        const start = performance.now();

        const app = await this.authorizeProxyApp(
            account,
            projectUuid,
            appUuid,
            req.chartContext,
        );

        // 2. Resolve the alias → connection (must be linked to this app).
        const connection = await this.externalConnectionModel.resolveAppAlias(
            appUuid,
            req.connectionAlias,
        );
        if (
            !connection ||
            connection.projectUuid !== app.project_uuid ||
            connection.organizationUuid !== app.organization_uuid
        ) {
            throw new ForbiddenError(
                'This app is not linked to the requested connection',
            );
        }

        // 3. Method allowlist.
        const method: ExternalConnectionMethod = req.method ?? 'GET';
        if (!connection.allowedMethods.includes(method)) {
            throw new ParameterError(
                `Method ${method} is not allowed by this connection`,
            );
        }

        // 4. Shared app/connection rate limit, including embed viewers. This is
        //    the credential owner's global ceiling; per-viewer buckets would
        //    allow aggregate traffic to exceed the configured upstream quota.
        const limit =
            connection.rateLimitPerMinute ??
            EXTERNAL_CONNECTION_DEFAULTS.rateLimitPerMinute;
        const window = computeMinuteWindow(new Date());
        const count = await this.externalConnectionModel.incrementRateCounter(
            connection.externalConnectionUuid,
            appUuid,
            window,
        );
        if (count > limit) {
            this.trackFetch({
                account,
                projectUuid,
                appUuid,
                connectionAlias: req.connectionAlias,
                connection,
                method,
                path: req.path,
                status: null,
                outcome: 'rate_limited',
                start,
                requestBytes: 0,
                responseBytes: 0,
            });
            throw new TooManyRequestsError(
                'Rate limit exceeded for this connection',
            );
        }

        // 5. Resolve the secret (only what the auth type needs).
        const secret =
            connection.type === 'none'
                ? null
                : await this.externalConnectionModel.getDecryptedSecret(
                      connection.externalConnectionUuid,
                  );

        // 6. Shared execution path (reused by M5 testConnection).
        let result: {
            response: ExternalFetchResponse;
            requestBytes: number;
            responseBytes: number;
        };
        try {
            const fetchOnce = () =>
                this.connectionFetcher.executeExternalFetch(
                    connection,
                    secret,
                    {
                        method,
                        path: req.path,
                        query: req.query,
                        body: req.body,
                    },
                    { account, appUuid },
                );
            // A live source's calls share its integration's limits with its queries
            const { apiSource } = connection;
            result = apiSource
                ? await this.liveSourceService.limitProxiedCall(
                      account,
                      connection,
                      apiSource,
                      req.path,
                      fetchOnce,
                  )
                : await fetchOnce();
        } catch (error) {
            if (error instanceof TooManyRequestsError) {
                this.trackFetch({
                    account,
                    projectUuid,
                    appUuid,
                    connectionAlias: req.connectionAlias,
                    connection,
                    method,
                    path: req.path,
                    status: null,
                    outcome: 'rate_limited',
                    start,
                    requestBytes: 0,
                    responseBytes: 0,
                });
                throw error;
            }
            const isKnown =
                error instanceof ParameterError ||
                error instanceof SecureFetchError;
            const outcome = isKnown ? 'rejected' : 'upstream_error';
            this.trackFetch({
                account,
                projectUuid,
                appUuid,
                connectionAlias: req.connectionAlias,
                connection,
                method,
                path: req.path,
                status: null,
                outcome,
                start,
                requestBytes: 0,
                responseBytes: 0,
            });
            if (error instanceof SecureFetchError) {
                // Reason only — no raw internal detail reaches apps.
                throw new ParameterError(
                    `Upstream request was blocked (${error.reason})`,
                );
            }
            if (error instanceof ParameterError) {
                throw error;
            }
            // Map any unexpected error (e.g. malformed origin, serialization
            // failure) to a generic ParameterError — no stack or upstream detail
            // reaches the client.
            throw new ParameterError('Proxy request failed');
        }

        // 7. Audit the result — never bodies, never the secret.
        this.trackFetch({
            account,
            projectUuid,
            appUuid,
            connectionAlias: req.connectionAlias,
            connection,
            method,
            path: req.path,
            status: result.response.status,
            outcome: result.response.status >= 400 ? 'upstream_error' : 'ok',
            start,
            requestBytes: result.requestBytes,
            responseBytes: result.responseBytes,
        });

        return result.response;
    }

    /**
     * Runs the shared fetch core for the admin-only test endpoints, forwarding
     * the blocked reason's detail the runtime proxy withholds — the caller
     * manages the connection, so the detail helps them fix it.
     */
    private async executeTestFetch(
        connection: ExternalConnection,
        secret: string | null,
        req: {
            method: ExternalConnectionMethod;
            path: string;
            query?: Record<string, string>;
            body?: unknown;
        },
        account: RegisteredAccount,
    ): Promise<ExternalConnectionTestResponse> {
        // An integration that fixes its test request reads only what its
        // source may, whatever path and query the caller sent
        const fixedRequest = connection.apiSource
            ? getLiveSourceTestRequest(connection.apiSource)
            : null;
        try {
            const { response } =
                await this.connectionFetcher.executeExternalFetch(
                    connection,
                    secret,
                    fixedRequest ?? req,
                    { account, appUuid: null },
                );
            if (!connection.apiSource) return response;
            const liveCheck = getLiveSourceTestCheck(
                connection.apiSource,
                response,
            );
            if (!fixedRequest) return { ...response, liveCheck };
            // The check says what the admin needs; the API's own answer
            // can name more than the source may read
            return {
                status: response.status,
                contentType: response.contentType,
                headers: {},
                body: null,
                liveCheck,
            };
        } catch (error) {
            if (error instanceof SecureFetchError) {
                throw new ParameterError(
                    `Upstream request was blocked (${error.reason}): ${error.message}`,
                );
            }
            throw error;
        }
    }

    private trackFetch(args: {
        account: Account;
        projectUuid: string;
        appUuid: string;
        connectionAlias: string;
        connection: ExternalConnection;
        method: ExternalConnectionMethod;
        path: string;
        status: number | null;
        outcome: 'ok' | 'rejected' | 'rate_limited' | 'upstream_error';
        start: number;
        requestBytes: number;
        responseBytes: number;
    }): void {
        this.analytics.trackAccount(args.account, {
            event: 'external_connection.fetch',
            properties: {
                organizationId: args.connection.organizationUuid,
                projectId: args.projectUuid,
                appUuid: args.appUuid,
                externalConnectionUuid: args.connection.externalConnectionUuid,
                connectionAlias: args.connectionAlias,
                method: args.method,
                path: args.path,
                status: args.status,
                outcome: args.outcome,
                durationMs: Math.round(performance.now() - args.start),
                requestBytes: args.requestBytes,
                responseBytes: args.responseBytes,
            },
        });
    }

    // Bound the persisted sample so a large response can't bloat the row or
    // the sandbox file. JSON-byte cap + a row cap for array bodies.
    static readonly MAX_SAMPLE_BYTES = 16 * 1024; // 16 KB

    static readonly MAX_SAMPLE_ROWS = 50;

    // Bound storage: a connection keeps a small, human-curated set of samples,
    // and labels are short. The endpoint accepts client-supplied samples, so cap
    // both to keep the table (and the generation prompt) from being abused.
    static readonly MAX_SAMPLES_PER_CONNECTION = 20;

    static readonly MAX_SAMPLE_LABEL_CHARS = 200;

    /**
     * Redaction keys whose values are blanked before persisting a sample.
     * Belt-and-braces guard: executeExternalFetch never returns request
     * headers in the body, but a sample could still echo an auth field.
     */
    private static readonly SAMPLE_REDACT_KEYS = new Set([
        'authorization',
        'api_key',
        'apikey',
        'token',
        'access_token',
        'secret',
        'password',
        'x-api-key',
        'private_key',
    ]);

    /**
     * Recursively redact known secret keys and cap array length. Shared by the
     * request and response sanitizers below.
     */
    private static redactSecretKeys(value: unknown): unknown {
        if (Array.isArray(value)) {
            return value
                .slice(0, ExternalConnectionService.MAX_SAMPLE_ROWS)
                .map((v) => ExternalConnectionService.redactSecretKeys(v));
        }
        if (value && typeof value === 'object') {
            return Object.fromEntries(
                Object.entries(value as Record<string, unknown>).map(([k, v]) =>
                    ExternalConnectionService.SAMPLE_REDACT_KEYS.has(
                        k.toLowerCase(),
                    )
                        ? [k, '[redacted]']
                        : [k, ExternalConnectionService.redactSecretKeys(v)],
                ),
            );
        }
        return value;
    }

    /**
     * Validate a client-supplied sample request against the connection's own
     * contract — the SAME method/path/query/body rules the runtime proxy
     * enforces — so a stored sample is always replayable and its size is bounded
     * by the connection's requestMaxBytes.
     */
    private static validateSampleRequest(
        conn: ExternalConnection,
        request: ExternalConnectionSampleRequest,
    ): void {
        if (!conn.allowedMethods.includes(request.method)) {
            throw new ParameterError(
                `Sample method ${request.method} is not allowed by this connection`,
            );
        }
        // Throws on a malformed path or one outside the allowed prefixes.
        normalizeAndValidatePath(request.path, conn.allowedPathPrefixes);
        if (request.query) {
            for (const [k, v] of Object.entries(request.query)) {
                if (typeof v !== 'string') {
                    throw new ParameterError(
                        `Sample query value for "${k}" must be a string`,
                    );
                }
            }
            if (
                Buffer.byteLength(JSON.stringify(request.query), 'utf8') >
                conn.requestMaxBytes
            ) {
                throw new ParameterError(
                    'Sample query exceeds the connection request size limit',
                );
            }
        }
        if (request.body !== undefined) {
            if (request.method === 'GET') {
                throw new ParameterError(
                    'A GET sample must not include a body',
                );
            }
            const { bytes } = serializeRequestBody(request.body);
            if (bytes > conn.requestMaxBytes) {
                throw new ParameterError(
                    'Sample body exceeds the connection request size limit',
                );
            }
        }
    }

    /**
     * Redact secret-ish keys from a sample request's query/body before
     * persisting. method/path are kept verbatim (already validated).
     */
    private static sanitizeSampleRequest(
        request: ExternalConnectionSampleRequest,
    ): ExternalConnectionSampleRequest {
        return {
            method: request.method,
            path: request.path,
            query: request.query
                ? (ExternalConnectionService.redactSecretKeys(
                      request.query,
                  ) as Record<string, string>)
                : undefined,
            body:
                request.body !== undefined
                    ? ExternalConnectionService.redactSecretKeys(request.body)
                    : undefined,
        };
    }

    /**
     * Sanitize an admin-supplied sample value: cap array length, redact known
     * secret keys, then hard-truncate by JSON byte size. Pure + secret-free
     * — never touches the connection's decrypted credential.
     */
    private static sanitizeSample(sample: unknown): unknown {
        let result = ExternalConnectionService.redactSecretKeys(sample);
        // Hard byte cap: if still over budget, wrap in a truncated note so
        // the persisted blob is always bounded regardless of shape.
        const json = JSON.stringify(result) ?? 'null';
        if (
            Buffer.byteLength(json) > ExternalConnectionService.MAX_SAMPLE_BYTES
        ) {
            const truncated = json.slice(
                0,
                ExternalConnectionService.MAX_SAMPLE_BYTES,
            );
            result = {
                truncated: true,
                preview: truncated.slice(
                    0,
                    ExternalConnectionService.MAX_SAMPLE_BYTES - 64,
                ),
            };
        }
        return result;
    }

    /**
     * Loads a connection and verifies it belongs to the given project.
     * A cross-project or missing UUID is treated as 404 to avoid leaking
     * existence information.
     */
    private async loadConnectionForProject(
        connectionUuid: string,
        projectUuid: string,
    ): Promise<ExternalConnection> {
        const conn =
            await this.externalConnectionModel.findByUuid(connectionUuid);
        if (!conn || conn.projectUuid !== projectUuid) {
            throw new NotFoundError(
                `External connection ${connectionUuid} not found`,
            );
        }
        return conn;
    }

    /**
     * Keeps a saved secret to what it was saved for when a test sends edited
     * settings. The integration of a live source stays. One that fixes its
     * test request is tested with its saved settings, unless the admin
     * sends the secret again: the edited settings would choose the request.
     */
    private static assertTestKeepsIntegration(
        stored: ExternalConnection,
        config: UpdateExternalConnection,
    ): void {
        const { apiSource } = stored;
        if (!apiSource || config.apiSource === undefined) return;
        if (config.apiSource?.connector !== apiSource.connector) {
            throw new ParameterError(
                'A test cannot remove or change the integration of a live source.',
            );
        }
        if (
            !config.secret &&
            getLiveIntegration(apiSource.connector).connection.testRequest &&
            !isEqual(config.apiSource, apiSource)
        ) {
            throw new ParameterError(
                'Enter the token again to test the changed settings. A saved token is tested only with its saved settings.',
            );
        }
    }

    /**
     * Admin-only "Test connection". Loads the connection, decrypts its
     * secret, and runs a single request through the SAME validation +
     * SSRF-guarded fetch core the runtime proxy uses (`executeExternalFetch`).
     * Returns the bounded response. Does not involve an app.
     */
    async testConnection(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        req: {
            method?: ExternalConnectionMethod;
            path: string;
            query?: Record<string, string>;
            body?: unknown;
            config?: UpdateExternalConnection;
        },
    ): Promise<ExternalConnectionTestResponse> {
        const storedConnection = await this.loadConnectionForProject(
            connectionUuid,
            projectUuid,
        );
        this.assertCanManage(
            account,
            storedConnection.projectUuid,
            storedConnection.organizationUuid,
            getConnectionKind(storedConnection),
        );
        if (storedConnection.apiSource) {
            await this.liveSourceService.assertLiveIntegrationEnabled(
                storedConnection.organizationUuid,
                storedConnection.apiSource.connector,
            );
        }
        if (req.config) {
            ExternalConnectionService.assertTestKeepsIntegration(
                storedConnection,
                req.config,
            );
        }
        // Live sources test against the rules their edited settings get
        const connection = withApiSourceAccessRules(
            req.config
                ? ExternalConnectionService.resolveConnectionUpdate(
                      storedConnection,
                      req.config,
                  )
                : storedConnection,
        );

        // Method allowlist — mirror the runtime proxy so a test rejects a
        // disallowed method instead of silently sending it.
        const method: ExternalConnectionMethod = req.method ?? 'GET';
        if (!connection.allowedMethods.includes(method)) {
            throw new ParameterError(
                `Method ${method} is not allowed by this connection`,
            );
        }

        const secret =
            connection.type === 'none'
                ? null
                : req.config?.secret ||
                  (await this.externalConnectionModel.getDecryptedSecret(
                      connectionUuid,
                  ));

        return this.executeTestFetch(
            connection,
            secret,
            {
                method,
                path: req.path,
                query: req.query,
                body: req.body,
            },
            account,
        );
    }

    /**
     * Admin-only "Test connection config". Runs a single request through the
     * SAME validation + SSRF-guarded fetch core the runtime proxy uses, but
     * against an UNSAVED config (including the caller-supplied plaintext
     * secret) — persisting nothing. Lets the onboarding wizard verify a
     * connection before it is created.
     */
    async testConfig(
        account: RegisteredAccount,
        projectUuid: string,
        requested: CreateExternalConnection,
        req: {
            method?: ExternalConnectionMethod;
            path: string;
            query?: Record<string, string>;
            body?: unknown;
        },
    ): Promise<ExternalConnectionTestResponse> {
        // Derive the org from the project — never trust the caller — so an org
        // admin cannot test against another org's project.
        const organizationUuid =
            await this.externalConnectionModel.getProjectOrganizationUuid(
                projectUuid,
            );
        if (!organizationUuid) {
            throw new NotFoundError('Project not found');
        }
        this.assertCanManage(
            account,
            projectUuid,
            organizationUuid,
            getRequestedConnectionKind(requested),
        );
        ExternalConnectionService.assertNotSignInType(requested.type);

        // Same validation create runs, so a test can never exercise a config we
        // would refuse to store (SSRF guard, auth invariants, bounded limits).
        const data = withApiSourceAccessRules(requested);
        validateExternalConnectionConfig(data, Boolean(data.secret));
        validateApiSourceConnection(data);
        if (data.apiSource) {
            await this.liveSourceService.assertLiveIntegrationEnabled(
                organizationUuid,
                data.apiSource.connector,
            );
        }
        if (data.type === 'google_service_account' && data.secret) {
            validateServiceAccountKeyfile(data.secret);
        }

        const method: ExternalConnectionMethod = req.method ?? 'GET';
        if (!data.allowedMethods.includes(method)) {
            throw new ParameterError(
                `Method ${method} is not allowed by this connection`,
            );
        }

        // In-memory connection — never persisted. Numeric limits fall back to
        // the same defaults create applies, since the proxy core reads them.
        const connection: ExternalConnection = {
            externalConnectionUuid: UNSAVED_CONNECTION_UUID,
            projectUuid,
            organizationUuid,
            name: data.name,
            slug: 'unsaved',
            type: data.type,
            origin: data.origin,
            allowBrowserImages: data.allowBrowserImages ?? false,
            allowDataAppBuilderLinking:
                data.allowDataAppBuilderLinking ?? false,
            forwardUserIdentity: data.forwardUserIdentity ?? false,
            instructions: data.instructions ?? null,
            allowedPathPrefixes: data.allowedPathPrefixes,
            allowedMethods: data.allowedMethods,
            allowedContentTypes: data.allowedContentTypes,
            responseMaxBytes:
                data.responseMaxBytes ??
                EXTERNAL_CONNECTION_DEFAULTS.responseMaxBytes,
            requestMaxBytes:
                data.requestMaxBytes ??
                EXTERNAL_CONNECTION_DEFAULTS.requestMaxBytes,
            timeoutMs: data.timeoutMs ?? EXTERNAL_CONNECTION_DEFAULTS.timeoutMs,
            rateLimitPerMinute: data.rateLimitPerMinute ?? null,
            apiKeyName: data.apiKeyName ?? null,
            apiKeyLocation: data.apiKeyLocation ?? null,
            oauthScopes: data.oauthScopes ?? null,
            oauthTokenUrl: data.oauthTokenUrl ?? null,
            oauthClientId: data.oauthClientId ?? null,
            oauthClientAuthMethod: data.oauthClientAuthMethod ?? null,
            customHeaders: data.customHeaders ?? null,
            apiSource: data.apiSource ?? null,
            hasSecret: Boolean(data.secret),
            createdByUserUuid: null,
            updatedByUserUuid: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        const secret = data.type === 'none' ? null : (data.secret ?? null);

        return this.executeTestFetch(
            connection,
            secret,
            {
                method,
                path: req.path,
                query: req.query,
                body: req.body,
            },
            account,
        );
    }

    /**
     * Admin-only. Ask an LLM to propose a connection config (plus a credential
     * how-to guide) from a prose description. Persists nothing and never
     * touches secrets — the proposal prefills the create wizard, where the
     * user reviews every field and pastes the credential themselves.
     */
    async proposeConfig(
        account: RegisteredAccount,
        projectUuid: string,
        description: string,
    ): Promise<ExternalConnectionConfigProposal> {
        // Derive the org from the project — never trust the caller — so an org
        // admin cannot propose against another org's project.
        const organizationUuid =
            await this.externalConnectionModel.getProjectOrganizationUuid(
                projectUuid,
            );
        if (!organizationUuid) {
            throw new NotFoundError('Project not found');
        }
        this.assertCanManage(
            account,
            projectUuid,
            organizationUuid,
            'data_app',
        );

        const trimmed = description.trim();
        if (!trimmed) {
            throw new ParameterError('Description is required');
        }
        if (
            trimmed.length >
            ExternalConnectionService.MAX_PROPOSAL_DESCRIPTION_CHARS
        ) {
            throw new ParameterError(
                `Description must be at most ${ExternalConnectionService.MAX_PROPOSAL_DESCRIPTION_CHARS} characters`,
            );
        }

        const copilot = await this.orgAiCopilotConfigResolver.getCopilotConfig({
            organizationUuid,
            projectUuid,
            credentialUuid: null,
        });
        const provider: 'anthropic' | 'bedrock' =
            copilot.defaultProvider === 'bedrock' ? 'bedrock' : 'anthropic';

        let modelOptions: GeneratorModelOptions;
        try {
            modelOptions = {
                ...getModel(copilot, {
                    provider,
                    modelName: 'claude-sonnet-4-5',
                    enableReasoning: false,
                }),
                telemetry: {
                    organizationUuid,
                    projectUuid,
                    userUuid: account.user.id,
                },
            };
        } catch (error) {
            this.logger.info(
                `Cannot propose connection config: ${provider} not configured (${getErrorMessage(
                    error,
                )})`,
            );
            throw new MissingConfigError(
                'AI is not configured for this organization',
            );
        }

        return generateExternalConnectionConfigProposal(modelOptions, trimmed);
    }

    /**
     * Admin-only. Persist a named, sanitized sample (request + response) in
     * the samples collection. Stores NO secret material — never calls
     * getDecryptedSecret.
     */
    async saveSample(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        data: ApiSaveExternalConnectionSampleRequest,
    ): Promise<ExternalConnectionSample> {
        const conn = await this.loadConnectionForProject(
            connectionUuid,
            projectUuid,
        );
        this.assertCanManage(
            account,
            conn.projectUuid,
            conn.organizationUuid,
            getConnectionKind(conn),
        );

        // Validate the client-supplied request against the connection contract
        // before persisting, so a stored sample is always replayable + bounded.
        ExternalConnectionService.validateSampleRequest(conn, data.request);

        // Cap the number of stored samples per connection.
        const existingCount =
            await this.externalConnectionModel.countSamples(connectionUuid);
        if (
            existingCount >=
            ExternalConnectionService.MAX_SAMPLES_PER_CONNECTION
        ) {
            throw new ParameterError(
                `This connection already has the maximum of ${ExternalConnectionService.MAX_SAMPLES_PER_CONNECTION} saved samples. Delete one before saving another.`,
            );
        }

        const label =
            data.label != null
                ? data.label.slice(
                      0,
                      ExternalConnectionService.MAX_SAMPLE_LABEL_CHARS,
                  )
                : null;

        return this.externalConnectionModel.saveSample(
            connectionUuid,
            account.user.id,
            {
                label,
                request: ExternalConnectionService.sanitizeSampleRequest(
                    data.request,
                ),
                response: ExternalConnectionService.sanitizeSample(
                    data.response,
                ),
            },
        );
    }

    /**
     * Admin-only. List all samples saved for a connection, most recent first.
     */
    async listSamples(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ExternalConnectionSample[]> {
        const conn = await this.loadConnectionForProject(
            connectionUuid,
            projectUuid,
        );
        this.assertCanManage(
            account,
            conn.projectUuid,
            conn.organizationUuid,
            getConnectionKind(conn),
        );
        return this.externalConnectionModel.listSamples(connectionUuid);
    }

    /**
     * Admin-only. Delete a single sample by UUID. Verifies the sample belongs
     * to the given connection (which must be in the given project).
     */
    async deleteSample(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        sampleUuid: string,
    ): Promise<void> {
        const conn = await this.loadConnectionForProject(
            connectionUuid,
            projectUuid,
        );
        this.assertCanManage(
            account,
            conn.projectUuid,
            conn.organizationUuid,
            getConnectionKind(conn),
        );

        const ownerConnectionUuid =
            await this.externalConnectionModel.getSampleConnectionUuid(
                sampleUuid,
            );
        if (ownerConnectionUuid !== connectionUuid) {
            throw new NotFoundError('Sample not found');
        }
        await this.externalConnectionModel.deleteSample(sampleUuid);
    }
}
