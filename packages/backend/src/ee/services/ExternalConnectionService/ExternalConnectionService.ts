import { subject } from '@casl/ability';
import {
    assertRegisteredAccount,
    DATA_APP_VIZ_TEMPLATE,
    EXTERNAL_CONNECTION_DEFAULTS,
    ForbiddenError,
    getErrorMessage,
    isJwtUser,
    MissingConfigError,
    NotFoundError,
    ParameterError,
    TooManyRequestsError,
    type Account,
    type ApiSaveExternalConnectionSampleRequest,
    type CreateExternalConnection,
    type ExternalConnection,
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
import { performance } from 'node:perf_hooks';
import { LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
import { toSessionUser } from '../../../auth/account';
import { type LightdashConfig } from '../../../config/parseConfig';
import { type AppModel } from '../../../models/AppModel';
import { BaseService } from '../../../services/BaseService';
import type { SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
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
    assertCanManageConnection,
    assertCanReuseStoredSecret,
    assertCanViewConnection,
    connectionKindProperties,
    loadProjectConnection,
} from '../connections/connectionAccess';
import { ConnectionFetcher } from '../connections/ConnectionFetcher';
import {
    assertNotSignInType,
    resolveConnectionUpdate,
    toUnsavedConnection,
} from '../connections/connectionSettings';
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
import { type LiveSourceService } from '../LiveSourceService/LiveSourceService';
import { ProposalLimiter } from './proposalLimiter';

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

    private readonly proposalLimiter = new ProposalLimiter();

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

    private async assertCanReuseStoredSecret(
        projectUuid: string,
    ): Promise<void> {
        await assertCanReuseStoredSecret(
            this.externalConnectionModel,
            projectUuid,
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
        if (getRequestedConnectionKind(data) === 'live_source') {
            return this.liveSourceService.create(
                account,
                projectUuid,
                data,
                options,
            );
        }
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
            'data_app',
        );
        assertNotSignInType(data.type);
        validateExternalConnectionConfig(data, Boolean(data.secret));
        if (data.type === 'google_service_account' && data.secret) {
            validateServiceAccountKeyfile(data.secret);
        }
        const connection = await this.externalConnectionModel.create(
            projectUuid,
            organizationUuid,
            account.user.id,
            data,
            options,
        );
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

    async update(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        data: UpdateExternalConnection,
    ): Promise<ExternalConnection> {
        const existing = await this.loadConnection(projectUuid, connectionUuid);
        if (getConnectionKind(existing) === 'live_source') {
            return this.liveSourceService.update(
                account,
                projectUuid,
                connectionUuid,
                data,
            );
        }
        this.assertCanManage(
            account,
            existing.projectUuid,
            existing.organizationUuid,
            'data_app',
        );
        if (data.apiSource) {
            throw new ParameterError(
                'A data app connection cannot become a live source',
            );
        }
        if (data.aiHint !== undefined) {
            throw new ParameterError('Only live sources have an AI hint');
        }
        if (data.tags !== undefined) {
            throw new ParameterError('Only live sources have tags');
        }
        if (data.type !== undefined && data.type !== existing.type) {
            assertNotSignInType(data.type);
        }
        const resolved = resolveConnectionUpdate(existing, data);
        const suppliesReplacementSecret =
            typeof data.secret === 'string' && data.secret.length > 0;
        if (
            existing.hasSecret &&
            resolved.hasSecret &&
            !suppliesReplacementSecret
        ) {
            await this.assertCanReuseStoredSecret(existing.projectUuid);
        }
        // Persist the resolved type-specific fields so foreign fields (and the
        // stale scopes/api-key config) are cleared when the type changes.
        const updated = await this.externalConnectionModel.update(
            connectionUuid,
            account.user.id,
            {
                ...data,
                apiKeyName: resolved.apiKeyName,
                apiKeyLocation: resolved.apiKeyLocation,
                oauthScopes: resolved.oauthScopes,
                oauthTokenUrl: resolved.oauthTokenUrl,
                oauthClientId: resolved.oauthClientId,
                oauthClientAuthMethod: resolved.oauthClientAuthMethod,
            },
        );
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
        return updated;
    }

    async delete(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<void> {
        const existing = await this.loadConnection(projectUuid, connectionUuid);
        if (getConnectionKind(existing) === 'live_source') {
            await this.liveSourceService.delete(
                account,
                projectUuid,
                connectionUuid,
            );
            return;
        }
        this.assertCanManage(
            account,
            existing.projectUuid,
            existing.organizationUuid,
            'data_app',
        );
        await this.externalConnectionModel.softDelete(connectionUuid);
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

    async rotateSecret(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        secret: string,
    ): Promise<ExternalConnection> {
        const existing = await this.loadConnection(projectUuid, connectionUuid);
        if (getConnectionKind(existing) === 'live_source') {
            return this.liveSourceService.rotateSecret(
                account,
                projectUuid,
                connectionUuid,
                secret,
            );
        }
        this.assertCanManage(
            account,
            existing.projectUuid,
            existing.organizationUuid,
            'data_app',
        );
        assertNotSignInType(existing.type);
        await this.externalConnectionModel.rotateSecret(connectionUuid, secret);
        this.analytics.track({
            event: 'external_connection.secret_rotated',
            userId: account.user.id,
            properties: {
                organizationId: existing.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
            },
        });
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
        if (getConnectionKind(storedConnection) === 'live_source') {
            return this.liveSourceService.testConnection(
                account,
                projectUuid,
                connectionUuid,
                req,
            );
        }
        this.assertCanManage(
            account,
            storedConnection.projectUuid,
            storedConnection.organizationUuid,
            'data_app',
        );
        if (req.config?.apiSource) {
            throw new ParameterError(
                'A data app connection cannot become a live source',
            );
        }
        const connection = req.config
            ? resolveConnectionUpdate(storedConnection, req.config)
            : storedConnection;
        const suppliesReplacementSecret =
            typeof req.config?.secret === 'string' &&
            req.config.secret.length > 0;
        if (
            storedConnection.hasSecret &&
            connection.hasSecret &&
            !suppliesReplacementSecret
        ) {
            await this.assertCanReuseStoredSecret(storedConnection.projectUuid);
        }

        // Method allowlist — mirror the runtime proxy so a test rejects a
        // disallowed method instead of silently sending it.
        const method: ExternalConnectionMethod = req.method ?? 'GET';
        if (!connection.allowedMethods.includes(method)) {
            throw new ParameterError(
                `Method ${method} is not allowed by this connection`,
            );
        }

        const secret =
            connection.type === 'none' || !connection.hasSecret
                ? null
                : req.config?.secret ||
                  (await this.externalConnectionModel.getDecryptedSecret(
                      connectionUuid,
                  ));

        return this.connectionFetcher.executeTestFetch(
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
        if (getRequestedConnectionKind(requested) === 'live_source') {
            return this.liveSourceService.testConfig(
                account,
                projectUuid,
                requested,
                req,
            );
        }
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
            'data_app',
        );
        assertNotSignInType(requested.type);

        // Same validation create runs, so a test can never exercise a config we
        // would refuse to store (SSRF guard, auth invariants, bounded limits).
        validateExternalConnectionConfig(requested, Boolean(requested.secret));
        if (requested.type === 'google_service_account' && requested.secret) {
            validateServiceAccountKeyfile(requested.secret);
        }

        const method: ExternalConnectionMethod = req.method ?? 'GET';
        if (!requested.allowedMethods.includes(method)) {
            throw new ParameterError(
                `Method ${method} is not allowed by this connection`,
            );
        }

        return this.connectionFetcher.executeTestFetch(
            toUnsavedConnection(projectUuid, organizationUuid, requested),
            requested.type === 'none' ? null : (requested.secret ?? null),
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

        return this.proposalLimiter.run(account.user.id, () =>
            generateExternalConnectionConfigProposal(modelOptions, trimmed),
        );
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
