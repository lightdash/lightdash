import { subject, type Ability } from '@casl/ability';
import {
    AlreadyExistsError,
    ApiConnectorType,
    assertIsAccountWithOrg,
    ConflictError,
    EMPTY_LIVE_SOURCE_ACCESS_RULE,
    EXPLORE_PREFIX_MAX_LENGTH,
    FeatureFlags,
    ForbiddenError,
    getDefaultExplorePrefix,
    getErrorMessage,
    getExplorePrefixError,
    getItemId,
    getLegacyLiveSourceName,
    getLiveIntegrationCatalogEntry,
    getLiveSourceCacheTtlSeconds,
    getLiveSourceErrorOrigin,
    getLiveSourceFeatureFlag,
    getSalesforceDescribePath,
    getSalesforceEnvironment,
    getSalesforceTokenUrl,
    isLiveSource,
    isLiveSourceAccessRuleEmpty,
    isSalesforceEnvironment,
    isSalesforceInstanceOrigin,
    isValidLiveSourceCacheTtlSeconds,
    LIVE_SOURCE_AI_HINT_MAX_LENGTH,
    LIVE_SOURCE_CACHE_TTL_MAX_SECONDS,
    LIVE_SOURCE_CACHE_TTL_MIN_SECONDS,
    LIVE_SOURCE_DAILY_RATE_LIMIT,
    LIVE_SOURCE_MAX_TAGS,
    LIVE_SOURCE_TAG_MAX_LENGTH,
    MissingConfigError,
    NotFoundError,
    ParameterError,
    POSTHOG_REGION_ORIGINS,
    PromotionAction,
    SALESFORCE_OBJECTS,
    TimeoutError,
    UnexpectedServerError,
    WarehouseConnectionError,
    type Account,
    type ApiSourceSchemaScan,
    type ApiUpdateLiveSourceCacheRequest,
    type ApiUpdateLiveSourceRateLimitsRequest,
    type CreateExternalConnection,
    type Explore,
    type ExplorePrefixCheck,
    type ExternalConnection,
    type ExternalConnectionApiSource,
    type ExternalConnectionApiUsage,
    type ExternalConnectionKind,
    type ExternalConnectionMethod,
    type ExternalConnectionRateLimitUsage,
    type ExternalConnectionTestResponse,
    type GoogleLiveSourceChoice,
    type GoogleLiveSourcePendingChoice,
    type LiveSource,
    type LiveSourceAccess,
    type LiveSourceAccessRule,
    type LiveSourceCatalogChangeImpact,
    type LiveSourceContentUsage,
    type LiveSourceExploreChange,
    type LiveSourceFieldChange,
    type LiveSourceFieldEditor,
    type LiveSourceFields,
    type LiveSourceListItem,
    type LiveSourceModelChange,
    type LiveSourceModelChangeSource,
    type LiveSourceModelFile,
    type LiveSourceRefresh,
    type LiveSourceRefreshSummary,
    type LiveSourceStoredModelFile,
    type QuerySourceSchemaTable,
    type ReattachableLiveSource,
    type RegisteredAccount,
    type SalesforceEnvironment,
    type SalesforceObject,
    type UpdateExternalConnection,
    type UserAttributeValueMap,
} from '@lightdash/common';
import { parseLightdashModel } from '@lightdash/common/lightdash/loader';
import { groupBy, isEqual, sortBy, uniqBy } from 'es-toolkit/compat';
import { type Knex } from 'knex';
import { createHash, randomBytes } from 'node:crypto';
import { parse } from 'yaml';
import { LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
import { type LightdashConfig } from '../../../config/parseConfig';
import type { CaslAuditWrapper } from '../../../logging/caslAuditWrapper';
import type { FeatureFlagModel } from '../../../models/FeatureFlagModel/FeatureFlagModel';
import type { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import type { SavedChartModel } from '../../../models/SavedChartModel';
import type { UserAttributesModel } from '../../../models/UserAttributesModel';
import type PrometheusMetrics from '../../../prometheus/PrometheusMetrics';
import { BaseService } from '../../../services/BaseService';
import {
    assertLiveQueryRunning,
    createLiveRuntime,
    readLiveRateLimit,
    type LiveCallUsage,
    type LiveTransport,
    type MeteredLiveSource,
} from '../../../services/QuerySourceService/live/calls';
import { diffLiveCatalogs } from '../../../services/QuerySourceService/live/catalog/diff';
import {
    buildLiveExplores,
    describeLiveTarget,
    getLiveBaseLayer,
    getLiveExploreName,
    getLiveExploreNames,
    getLiveSourceDefinitionHashes,
    getLostLiveFieldIds,
    translateLiveComposedSql,
} from '../../../services/QuerySourceService/live/explores/build';
import {
    checkLiveSourceModelYaml,
    checkUnrefreshedLiveSourceModelYaml,
    getMissingUpstreamFields,
} from '../../../services/QuerySourceService/live/explores/check';
import { diffLiveSourceModelFiles } from '../../../services/QuerySourceService/live/explores/diff';
import {
    applyLiveSourceExploreChanges,
    applyLiveSourceFieldChanges,
    getLiveExploreEdit,
    getLiveFieldEditKey,
    getLiveModelEdits,
    getRequiredFieldNames,
    isLiveExploreInUse,
    listLiveSourceFields,
    type LiveSourceExploreEdits,
    type LiveSourceExploreModelChange,
} from '../../../services/QuerySourceService/live/explores/fields';
import { mergeLiveModelYaml } from '../../../services/QuerySourceService/live/explores/merge';
import {
    checkLiveExtension,
    getLiveExtension,
    getLiveRefreshSummary,
    getLiveSourceCatalog,
    getLiveSourceModels,
    hasLiveRefresh,
    pinBuiltLiveItems,
    pinLiveDefaults,
    type LiveSourceExplore,
    type LiveSourceFieldState,
} from '../../../services/QuerySourceService/live/explores/source';
import {
    parseLiveSourceStoredModel,
    toLiveSourceStoredModels,
    type LiveSourceStoredModel,
    type LiveSourceStoredModels,
} from '../../../services/QuerySourceService/live/explores/stored';
import { renderLiveSourceModels } from '../../../services/QuerySourceService/live/explores/yaml';
import {
    extendLiveModel,
    getLiveLimits,
    readLiveMetadata,
} from '../../../services/QuerySourceService/live/integration';
import { GOOGLE_TOKEN_URL } from '../../../services/QuerySourceService/live/integrations/google/signIn';
import {
    getLinkedInAdsAccountPath,
    LINKEDIN_ADS_ORIGIN,
    LINKEDIN_ADS_REQUEST_HEADERS,
    LINKEDIN_ADS_TOKEN_URL,
} from '../../../services/QuerySourceService/live/integrations/linkedInAds/api';
import { getPostHogOAuthEndpoints } from '../../../services/QuerySourceService/live/integrations/postHog/api';
import {
    scanPostHogSchema,
    toFailedScan,
    toPostHogSchemaTable,
} from '../../../services/QuerySourceService/live/integrations/postHog/catalog';
import { checkLiveLocalSql } from '../../../services/QuerySourceService/live/pipeline/check';
import { refuseLiveQuery } from '../../../services/QuerySourceService/live/query/refuse';
import { runLiveRequest } from '../../../services/QuerySourceService/live/query/run';
import { LIVE_RATE_LIMIT_DEADLINES_MS } from '../../../services/QuerySourceService/live/rateLimitDeadlines';
import { getLiveIntegration } from '../../../services/QuerySourceService/live/registry';
import { type LiveRateLimits } from '../../../services/QuerySourceService/live/spec/types';
import {
    getLiveSourceTestCheck,
    getLiveSourceTestRequest,
} from '../../../services/QuerySourceService/live/testCheck';
import { type LiveAccessRule } from '../../../services/QuerySourceService/live/types';
import type { SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
import { checkUserAttributesAccess } from '../../../services/UserAttributesService/UserAttributeUtils';
import type { EncryptionUtil } from '../../../utils/EncryptionUtil/EncryptionUtil';
import { runWithConcurrency } from '../../../utils/runWithConcurrency';
import {
    getSecureFetchTimeoutMs,
    SECURE_FETCH_HARD_MAX_TIMEOUT_MS,
    secureFetch,
    SecureFetchError,
    type AllowedPrivateHostCidrs,
} from '../../../utils/secureFetch/secureFetch';
import { type ExternalConnectionModel } from '../../models/ExternalConnectionModel';
import {
    type DeletedLiveSource,
    type LiveSourceModel,
} from '../../models/LiveSourceModel';
import {
    ModelDocumentsChangedError,
    type LiveModelChangeKind,
    type ProjectModelDocument,
    type ProjectModelDocumentModel,
} from '../../models/ProjectModelDocumentModel';
import { type CommercialSchedulerClient } from '../../scheduler/SchedulerClient';
import {
    assertApiSourceKey,
    validateApiSourceConnection,
    withApiSourceAccessRules,
} from '../connections/apiSourceConnection';
import {
    assertCanManageConnection,
    assertCanReuseStoredSecret,
    assertCanViewConnection,
    connectionKindProperties,
    loadProjectConnection,
} from '../connections/connectionAccess';
import {
    ConnectionFetcher,
    UNSAVED_CONNECTION_UUID,
} from '../connections/ConnectionFetcher';
import {
    assertNotSignInType,
    resolveConnectionUpdate,
    toUnsavedConnection,
} from '../connections/connectionSettings';
import {
    getConnectionKind,
    getConnectionSubject,
} from '../connections/externalConnectionAuthz';
import {
    validateExternalConnectionConfig,
    validateServiceAccountKeyfile,
} from '../connections/externalConnectionConfigValidation';
import { type GoogleServiceAccountTokenProvider } from '../connections/GoogleServiceAccountTokenProvider';
import {
    parseStoredOAuthTokens,
    serializeStoredOAuthTokens,
    type OAuthAuthorizationCodeClientConfig,
    type OAuthAuthorizationCodeTokenClient,
    type StoredOAuthTokens,
} from '../connections/OAuthAuthorizationCodeTokenClient';
import { type OAuthClientCredentialsTokenProvider } from '../connections/OAuthClientCredentialsTokenProvider';
import {
    getGoogleOAuthClient,
    getOAuthClientSecret,
} from '../connections/oauthClients';
import {
    ApiSourceCallLimiter,
    getCallTarget,
    type RateLimitTarget,
    type ReachedRateLimit,
} from './ApiSourceCallLimiter';
import {
    buildGoogleAuthorizeUrl,
    GOOGLE_CONNECTORS,
    isGoogleConnector,
    type GoogleApi,
    type GoogleConnectorType,
} from './googleOAuth';
import {
    buildLinkedInAdsAuthorizeUrl,
    getLinkedInAdsOAuthRedirectUri,
} from './linkedInAdsOAuth';
import {
    buildPostHogAuthorizeUrl,
    getPostHogClientMetadata,
    getPostHogGrantedProjectId,
    getPostHogOAuthRedirectUri,
} from './postHogOAuth';
import {
    applyAdminRateLimits,
    assertValidRateLimitSettings,
    hasRateLimitSettings,
    startsDailyLimit,
} from './rateLimitSettings';
import { toRateLimitUsage } from './rateLimitUsage';
import {
    buildSalesforceAuthorizeUrl,
    getSalesforceOAuthRedirectUri,
} from './salesforceOAuth';

export type LiveSourceServiceArguments = {
    allowedPrivateHostCidrs: AllowedPrivateHostCidrs;
    analytics: LightdashAnalytics;
    externalConnectionModel: ExternalConnectionModel;
    liveSourceModel: LiveSourceModel;
    spacePermissionService: SpacePermissionService;
    googleTokenProvider: GoogleServiceAccountTokenProvider;
    oauthClientCredentialsTokenProvider: OAuthClientCredentialsTokenProvider;
    oauthAuthorizationCodeTokenClient: OAuthAuthorizationCodeTokenClient;
    schedulerClient: Pick<CommercialSchedulerClient, 'scanApiSourceSchema'>;
    savedChartModel: Pick<
        SavedChartModel,
        | 'getChartCountPerField'
        | 'getChartCountForExplores'
        | 'getContentOnExplore'
    >;
    projectModel: Pick<
        ProjectModel,
        | 'replaceApiSourceExplores'
        | 'deleteApiSourceExplores'
        | 'findExploreNamesTakenByOthers'
        | 'hasApiSourceExplores'
        | 'getApiSourceExploreNames'
        | 'listApiSourceExploreHashes'
        | 'getApiSourceFieldIds'
    >;
    userAttributesModel: Pick<
        UserAttributesModel,
        'getAttributeValuesForOrgMember' | 'find'
    >;
    encryptionUtil: Pick<EncryptionUtil, 'encrypt' | 'decrypt'>;
    lightdashConfig: Pick<
        LightdashConfig,
        'siteUrl' | 'liveSources' | 'auth' | 'scheduler'
    >;
    prometheusMetrics?: PrometheusMetrics;
    featureFlagModel: Pick<
        FeatureFlagModel,
        'get' | 'getDisabledLiveIntegrations'
    >;
    projectModelDocumentModel: Pick<
        ProjectModelDocumentModel,
        | 'findDocumentsForLiveSource'
        | 'findLiveDocument'
        | 'findModelHistory'
        | 'createChangeSet'
    >;
};

export type PostHogRegion = keyof typeof POSTHOG_REGION_ORIGINS;

/** The page a live-source sign-in returns to; a closed set, so it cannot redirect off-site. */
export type LiveSourceReturnTo = 'settings' | 'onboarding';

export const parseLiveSourceReturnTo = (
    value: string | undefined,
): LiveSourceReturnTo => (value === 'onboarding' ? 'onboarding' : 'settings');
// How many numbered alternatives to try when suggesting a free explore prefix.
const MAX_EXPLORE_PREFIX_SUGGESTIONS = 20;
const LINKEDIN_AD_ACCOUNT_ID = /^\d{1,20}$/;

/** What the sign-in callback needs from the request that started it. */
export type PostHogOAuthSession = {
    projectUuid: string;
    region: PostHogRegion;
    name: string;
    explorePrefix?: string;
    connectionUuid: string | null;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
};

/** What the LinkedIn sign-in callback needs from the request that started it. */
export type LinkedInAdsOAuthSession = {
    projectUuid: string;
    name: string;
    explorePrefix?: string;
    adAccountId: string;
    connectionUuid: string | null;
    clientId: string;
    redirectUri: string;
};

/** What the Salesforce sign-in callback needs from the request that started it. */
export type SalesforceOAuthSession = {
    projectUuid: string;
    name: string;
    explorePrefix?: string;
    connectionUuid: string | null;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
    /**
     * Which login host the sign-in started on; the code is exchanged there too.
     * Missing on sessions started before a deploy that added it.
     */
    environment?: SalesforceEnvironment;
};

/** What the Google sign-in callback needs from the request that started it. */
export type GoogleOAuthSession = {
    projectUuid: string;
    connector: GoogleConnectorType;
    name: string;
    explorePrefix?: string;
    connectionUuid: string | null;
    redirectUri: string;
    codeVerifier: string;
};

const EMPTY_REFRESH_SUMMARY: LiveSourceRefreshSummary = {
    addedExplores: [],
    removedExplores: [],
    addedFields: {},
    removedFields: {},
    changes: [],
};

/** The most fields of one Refresh whose saved content is looked up. */
const MAX_REFRESH_USAGE_FIELDS = 50;

/** A Google sign-in that can read several properties, waiting for the admin to pick one. */
export type PendingGoogleLiveSource = {
    projectUuid: string;
    connector: GoogleConnectorType;
    name: string;
    explorePrefix?: string;
    /** The granted tokens, encrypted while they wait in the session. */
    encryptedTokens: string;
    choices: GoogleLiveSourceChoice[];
};

const GOOGLE_API_TIMEOUT_MS = 10_000;
const GOOGLE_API_RESPONSE_MAX_BYTES = 1024 * 1024;
const LINKEDIN_ACCOUNT_CHECK_TIMEOUT_MS = 10_000;
const LINKEDIN_ACCOUNT_CHECK_MAX_BYTES = 1024 * 1024;
const SALESFORCE_OBJECT_CHECK_TIMEOUT_MS = 10_000;
// A describe lists every field with its picklist values
const SALESFORCE_OBJECT_CHECK_MAX_BYTES = 10 * 1024 * 1024;

/** Explore edits with one explore switched on. */
const withExploreInUse = (
    explores: LiveSourceExploreEdits,
    model: string,
): LiveSourceExploreEdits => ({
    ...explores,
    [model]: { ...getLiveExploreEdit(explores, model), inUse: true },
});

/** A live source's model files and catalog, as one read of its state makes them. */
type LiveSourceModelFiles = ReturnType<
    (typeof LiveSourceService)['toLiveSourceModelFiles']
> & {
    sourceName: string;
    refreshed: boolean;
    /** Whether the read switched on a model that was off. */
    turnsOn: boolean;
};

/**
 * Live sources: sign-in flows, explores, schema scans, settings, rate limits
 * and metered queries. Reads and writes go through `LiveSourceModel`; calls to
 * the upstream API go through the shared `ConnectionFetcher`.
 */
export class LiveSourceService extends BaseService {
    private readonly allowedPrivateHostCidrs: AllowedPrivateHostCidrs;

    private readonly analytics: LightdashAnalytics;

    private readonly externalConnectionModel: ExternalConnectionModel;

    private readonly liveSourceModel: LiveSourceModel;

    private readonly spacePermissionService: SpacePermissionService;

    private readonly oauthAuthorizationCodeTokenClient: OAuthAuthorizationCodeTokenClient;

    private readonly lightdashConfig: LiveSourceServiceArguments['lightdashConfig'];

    private readonly encryptionUtil: LiveSourceServiceArguments['encryptionUtil'];

    private readonly apiSourceCallLimiter: ApiSourceCallLimiter;

    private readonly connectionFetcher: ConnectionFetcher;

    private readonly schedulerClient: LiveSourceServiceArguments['schedulerClient'];

    private readonly projectModel: LiveSourceServiceArguments['projectModel'];

    private readonly userAttributesModel: LiveSourceServiceArguments['userAttributesModel'];

    private readonly savedChartModel: LiveSourceServiceArguments['savedChartModel'];

    private readonly featureFlagModel: LiveSourceServiceArguments['featureFlagModel'];

    private readonly projectModelDocumentModel: LiveSourceServiceArguments['projectModelDocumentModel'];

    constructor(args: LiveSourceServiceArguments) {
        super();
        this.allowedPrivateHostCidrs = args.allowedPrivateHostCidrs;
        this.analytics = args.analytics;
        this.externalConnectionModel = args.externalConnectionModel;
        this.liveSourceModel = args.liveSourceModel;
        this.spacePermissionService = args.spacePermissionService;
        this.oauthAuthorizationCodeTokenClient =
            args.oauthAuthorizationCodeTokenClient;
        this.lightdashConfig = args.lightdashConfig;
        this.encryptionUtil = args.encryptionUtil;
        this.apiSourceCallLimiter = new ApiSourceCallLimiter({
            model: args.liveSourceModel,
            metrics: args.prometheusMetrics,
        });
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
                this.getLiveAccessRules(connection),
            logger: this.logger,
        });
        this.schedulerClient = args.schedulerClient;
        this.projectModel = args.projectModel;
        this.userAttributesModel = args.userAttributesModel;
        this.savedChartModel = args.savedChartModel;
        this.featureFlagModel = args.featureFlagModel;
        this.projectModelDocumentModel = args.projectModelDocumentModel;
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
        assertCanViewConnection(this.createAuditedAbility(account), connection);
        return connection;
    }

    /** Live sources never link to data apps. */
    private static assertNoDataAppLinking(
        allowDataAppBuilderLinking: boolean | undefined,
    ) {
        if (allowDataAppBuilderLinking) {
            throw new ParameterError(
                'Live sources cannot be linked to data apps',
            );
        }
    }

    /** The project's org, derived from the project and never from the caller. */
    async getProjectOrganizationUuid(projectUuid: string): Promise<string> {
        const organizationUuid =
            await this.externalConnectionModel.getProjectOrganizationUuid(
                projectUuid,
            );
        if (!organizationUuid) {
            throw new NotFoundError('Project not found');
        }
        return organizationUuid;
    }

    /**
     * Every live source of the project, turned-off integrations included.
     * Checks no permission: callers check theirs first.
     */
    async listProjectLiveSources(
        projectUuid: string,
        organizationUuid: string,
    ): Promise<LiveSourceListItem[]> {
        const connections = await this.externalConnectionModel.list(
            projectUuid,
            organizationUuid,
            { kind: 'live_source' },
        );
        return connections.filter(isLiveSource);
    }

    async list(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<LiveSourceListItem[]> {
        const organizationUuid =
            await this.getProjectOrganizationUuid(projectUuid);
        this.assertCanManage(
            account,
            projectUuid,
            organizationUuid,
            'live_source',
        );
        return this.withoutDisabledIntegrations(
            organizationUuid,
            await this.listProjectLiveSources(projectUuid, organizationUuid),
        );
    }

    async get(
        account: RegisteredAccount,
        projectUuid: string,
        liveSourceUuid: string,
    ): Promise<LiveSource> {
        return this.getOwnedLiveSource(account, projectUuid, liveSourceUuid);
    }

    async create(
        account: RegisteredAccount,
        projectUuid: string,
        data: CreateExternalConnection,
        // Forced slug is only used by content-as-code upserts; the public
        // CRUD API always generates one from the name.
        options?: { slug?: string },
    ): Promise<LiveSource> {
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
            'live_source',
        );
        if (!data.apiSource) {
            throw new ParameterError(
                'A live source needs its integration settings',
            );
        }
        LiveSourceService.assertNoDataAppLinking(
            data.allowDataAppBuilderLinking,
        );
        assertNotSignInType(data.type);
        const config = withApiSourceAccessRules(data);
        validateExternalConnectionConfig(config, Boolean(config.secret));
        validateApiSourceConnection(config);
        await this.assertLiveIntegrationEnabled(
            organizationUuid,
            data.apiSource.connector,
        );
        if (config.type === 'google_service_account' && config.secret) {
            validateServiceAccountKeyfile(config.secret);
        }
        const explorePrefix = await this.resolveNewExplorePrefix(
            projectUuid,
            config,
        );
        const connection = await this.holdExplorePrefix(
            await this.externalConnectionModel.create(
                projectUuid,
                organizationUuid,
                account.user.id,
                config,
                options,
            ),
            explorePrefix,
        );
        this.trackLiveSourceLifecycle(account, 'created', connection);
        await this.scheduleApiSourceSchemaScan(account, connection);
        await this.syncApiSourceExploresAfterChange(
            account,
            connection,
            'useBaseLayer',
        );
        return LiveSourceService.asLiveSource(connection);
    }

    async update(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        data: UpdateExternalConnection,
    ): Promise<LiveSource> {
        const existing = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        // Saving a live source rescans its integration, so a turned-off one
        // can only be deleted until it is turned back on.
        if (existing.apiSource) {
            await this.assertLiveIntegrationEnabled(
                existing.organizationUuid,
                existing.apiSource.connector,
            );
        }
        if (data.apiSource === null) {
            throw new ParameterError(
                'A live source cannot drop its integration settings',
            );
        }
        LiveSourceService.assertNoDataAppLinking(
            data.allowDataAppBuilderLinking,
        );
        const aiHint =
            data.aiHint?.trim() ||
            (data.aiHint === undefined ? undefined : null);
        if ((aiHint?.length ?? 0) > LIVE_SOURCE_AI_HINT_MAX_LENGTH) {
            throw new ParameterError(
                `The AI hint can be at most ${LIVE_SOURCE_AI_HINT_MAX_LENGTH} characters`,
            );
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
            assertNotSignInType(data.type);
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
        const resolved = resolveConnectionUpdate(existing, data);
        const suppliesReplacementSecret =
            typeof data.secret === 'string' && data.secret.length > 0;
        if (
            existing.hasSecret &&
            resolved.hasSecret &&
            !suppliesReplacementSecret
        ) {
            await assertCanReuseStoredSecret(
                this.externalConnectionModel,
                existing.projectUuid,
            );
        }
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
            data.secret !== undefined ||
            updated.type !== existing.type ||
            updated.origin !== existing.origin ||
            !isEqual(updated.apiSource, existing.apiSource)
        ) {
            await this.purgeAfterCredentialChange(connectionUuid);
        }
        this.trackLiveSourceLifecycle(account, 'updated', updated);
        if (
            data.secret !== undefined ||
            !isEqual(updated.apiSource, existing.apiSource)
        ) {
            await this.scheduleApiSourceSchemaScan(account, updated);
        }
        if (changesOnlyExploreDetails && updated.apiSource) {
            // A source not yet connected has no explores; connecting builds them with these details
            if (!updated.hasSecret)
                return LiveSourceService.asLiveSource(updated);
            await this.rebuildAfterExploreDetailsChange(
                account,
                existing,
                updated,
                updated.apiSource,
                changesTags,
            );
            return LiveSourceService.asLiveSource(updated);
        }
        // Same target and a saved scan: a failing scan can't hold back a rename
        const hasSavedScan =
            isEqual(updated.apiSource, existing.apiSource) &&
            (await this.hasSavedRefresh(connectionUuid));
        await this.syncApiSourceExploresAfterChange(
            account,
            updated,
            hasSavedScan ? 'useBaseLayer' : 'throw',
        );
        return LiveSourceService.asLiveSource(updated);
    }

    async delete(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<void> {
        const existing = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        // A deleted source keeps its row, so its models leave as a change set, which history shows
        const documents =
            await this.projectModelDocumentModel.findDocumentsForLiveSource(
                connectionUuid,
            );
        if (documents.length > 0) {
            await this.projectModelDocumentModel.createChangeSet(
                {
                    projectUuid,
                    userUuid: account.user.id,
                    workspaceUuid: null,
                    source: { kind: 'edit' },
                    readVersions: new Map(
                        documents.map(({ name, version }) => [name, version]),
                    ),
                    documents: documents.map(({ name }) => ({
                        name,
                        content: null,
                    })),
                    externalConnectionUuid: connectionUuid,
                },
                async () => undefined,
            );
        }
        await this.externalConnectionModel.softDelete(connectionUuid);
        await this.deleteLiveSourceExplores(projectUuid, connectionUuid);
        this.trackLiveSourceLifecycle(account, 'deleted', existing);
    }

    async rotateSecret(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        secret: string,
    ): Promise<LiveSource> {
        const existing = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        assertNotSignInType(existing.type);
        assertApiSourceKey(existing.apiSource, secret);
        await this.externalConnectionModel.rotateSecret(connectionUuid, secret);
        await this.purgeAfterCredentialChange(connectionUuid);
        this.trackLiveSourceLifecycle(account, 'secret_rotated', existing);
        return this.getOwnedLiveSource(account, projectUuid, connectionUuid);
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
     * Runs a live source's test request. An integration that fixes its test
     * request reads only what its source may, whatever path and query the
     * caller sent, and the integration's check says whether it worked.
     */
    private async executeLiveTestFetch(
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
        const fixedRequest = connection.apiSource
            ? getLiveSourceTestRequest(connection.apiSource)
            : null;
        const response = await this.connectionFetcher.executeTestFetch(
            connection,
            secret,
            fixedRequest ?? req,
            account,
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
    }

    /** Admin-only "Test connection" for a saved live source. */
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
        const storedConnection =
            await this.externalConnectionModel.findByUuid(connectionUuid);
        if (
            !storedConnection ||
            storedConnection.projectUuid !== projectUuid ||
            getConnectionKind(storedConnection) !== 'live_source'
        ) {
            throw new NotFoundError(
                `External connection ${connectionUuid} not found`,
            );
        }
        this.assertCanManage(
            account,
            storedConnection.projectUuid,
            storedConnection.organizationUuid,
            'live_source',
        );
        if (storedConnection.apiSource) {
            await this.assertLiveIntegrationEnabled(
                storedConnection.organizationUuid,
                storedConnection.apiSource.connector,
            );
        }
        if (req.config) {
            LiveSourceService.assertTestKeepsIntegration(
                storedConnection,
                req.config,
            );
        }
        // Live sources test against the rules their edited settings get
        const connection = withApiSourceAccessRules(
            req.config
                ? resolveConnectionUpdate(storedConnection, req.config)
                : storedConnection,
        );
        // A saved secret reads only through its integration's own test
        // request, never one the caller writes
        if (
            !connection.apiSource ||
            !getLiveSourceTestRequest(connection.apiSource)
        ) {
            throw new ParameterError(
                'This live source has no connection test. Run a query on it to check it.',
            );
        }

        // Method allowlist — mirror the runtime proxy so a test rejects a
        // disallowed method instead of silently sending it.
        const method: ExternalConnectionMethod = req.method ?? 'GET';
        if (!connection.allowedMethods.includes(method)) {
            throw new ParameterError(
                `Method ${method} is not allowed by this connection`,
            );
        }

        const suppliesReplacementSecret =
            typeof req.config?.secret === 'string' &&
            req.config.secret.length > 0;
        if (
            storedConnection.hasSecret &&
            connection.hasSecret &&
            !suppliesReplacementSecret
        ) {
            await assertCanReuseStoredSecret(
                this.externalConnectionModel,
                storedConnection.projectUuid,
            );
        }

        const secret =
            connection.type === 'none' || !connection.hasSecret
                ? null
                : req.config?.secret ||
                  (await this.externalConnectionModel.getDecryptedSecret(
                      connectionUuid,
                  ));

        return this.executeLiveTestFetch(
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

    /** Admin-only "Test connection" for live source settings not saved yet. */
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
            'live_source',
        );
        if (!requested.apiSource) {
            throw new ParameterError(
                'A live source needs its integration settings',
            );
        }
        assertNotSignInType(requested.type);

        // Same validation create runs, so a test can never exercise a config we
        // would refuse to store (SSRF guard, auth invariants, bounded limits).
        const data = withApiSourceAccessRules(requested);
        validateExternalConnectionConfig(data, Boolean(data.secret));
        validateApiSourceConnection(data);
        await this.assertLiveIntegrationEnabled(
            organizationUuid,
            requested.apiSource.connector,
        );
        if (data.type === 'google_service_account' && data.secret) {
            validateServiceAccountKeyfile(data.secret);
        }

        const method: ExternalConnectionMethod = req.method ?? 'GET';
        if (!data.allowedMethods.includes(method)) {
            throw new ParameterError(
                `Method ${method} is not allowed by this connection`,
            );
        }

        return this.executeLiveTestFetch(
            toUnsavedConnection(projectUuid, organizationUuid, data),
            data.type === 'none' ? null : (data.secret ?? null),
            {
                method,
                path: req.path,
                query: req.query,
                body: req.body,
            },
            account,
        );
    }

    /** Tracks a live source's lifecycle under its own event names. */
    trackLiveSourceLifecycle(
        account: RegisteredAccount,
        action: 'created' | 'updated' | 'deleted' | 'secret_rotated',
        connection: Pick<
            ExternalConnection,
            | 'organizationUuid'
            | 'projectUuid'
            | 'externalConnectionUuid'
            | 'apiSource'
            | 'type'
        >,
    ): void {
        const properties = {
            organizationId: connection.organizationUuid,
            projectId: connection.projectUuid,
            externalConnectionUuid: connection.externalConnectionUuid,
            integration: connection.apiSource?.connector ?? null,
        };
        this.analytics.track(
            action === 'created'
                ? {
                      event: 'live_source.created',
                      userId: account.user.id,
                      properties: { ...properties, authType: connection.type },
                  }
                : {
                      event: `live_source.${action}`,
                      userId: account.user.id,
                      properties,
                  },
        );
    }

    /** Whether a Refresh has stored the source's fields. */
    async hasSavedRefresh(connectionUuid: string): Promise<boolean> {
        return hasLiveRefresh(
            await this.liveSourceModel.getLiveSourceFieldState(connectionUuid),
        );
    }

    /** Drops a deleted source's explores. */
    async deleteLiveSourceExplores(
        projectUuid: string,
        connectionUuid: string,
    ): Promise<void> {
        await this.projectModel.deleteApiSourceExplores(
            projectUuid,
            connectionUuid,
        );
    }

    /**
     * Runs a data app's call to a live source under the source's rate limits,
     * which it shares with the source's queries.
     */
    async limitProxiedCall<T>(
        account: Account,
        connection: ExternalConnection,
        apiSource: ExternalConnectionApiSource,
        path: string,
        call: () => Promise<T>,
    ): Promise<T> {
        return this.apiSourceCallLimiter.run(
            getCallTarget(
                LiveSourceService.getRateLimitTarget(connection, apiSource),
                path,
            ),
            call,
            {
                onLimitReached: (reached) =>
                    this.trackReachedRateLimit(account, connection, reached),
            },
        );
    }

    /**
     * Whether the organization has this integration turned on, by its feature
     * flag. Reads the one flag `getDisabledLiveIntegrations` would read for it.
     */
    private async isLiveIntegrationEnabled(
        organizationUuid: string,
        connector: ApiConnectorType,
    ): Promise<boolean> {
        const featureFlagId = getLiveSourceFeatureFlag(connector);
        if (!featureFlagId) return true;
        const { enabled } = await this.featureFlagModel.get({
            user: { organizationUuid },
            featureFlagId,
        });
        return enabled;
    }

    /** The model YAML a source keeps, by model name: its model documents once they live in Studio, else its settings. */
    private async findLiveSourceStoredModels(
        connection: ExternalConnection,
        sourceName: string,
        trx?: Knex,
    ): Promise<LiveSourceStoredModels> {
        return toLiveSourceStoredModels(
            await this.projectModelDocumentModel.findDocumentsForLiveSource(
                connection.externalConnectionUuid,
                trx,
            ),
            sourceName,
        );
    }

    /**
     * Refuses an integration the organization has turned off: nothing new
     * can be added, and existing sources of it can't be queried or synced
     * until it is turned back on. Nothing stored changes.
     */
    async assertLiveIntegrationEnabled(
        organizationUuid: string,
        connector: ApiConnectorType,
    ): Promise<void> {
        if (await this.isLiveIntegrationEnabled(organizationUuid, connector)) {
            return;
        }
        const { messageLabel } = getLiveIntegrationCatalogEntry(connector);
        throw new ForbiddenError(
            `The ${messageLabel} integration is turned off for this organization`,
        );
    }

    /** The integrations the account's organization has turned on. */
    async getEnabledLiveIntegrations(
        account: RegisteredAccount,
    ): Promise<ApiConnectorType[]> {
        assertIsAccountWithOrg(account);
        const disabled =
            await this.featureFlagModel.getDisabledLiveIntegrations(
                account.organization.organizationUuid,
            );
        return Object.values(ApiConnectorType).filter(
            (connector) => !disabled.has(connector),
        );
    }

    /** Leaves out live sources of integrations the organization has turned off. */
    async withoutDisabledIntegrations<
        T extends Pick<ExternalConnection, 'apiSource'>,
    >(organizationUuid: string, connections: T[]): Promise<T[]> {
        const disabled =
            await this.featureFlagModel.getDisabledLiveIntegrations(
                organizationUuid,
            );
        if (disabled.size === 0) return connections;
        return connections.filter(
            ({ apiSource }) => !apiSource || !disabled.has(apiSource.connector),
        );
    }

    /** Trimmed, without blanks or repeats; empty clears them. */
    static parseLiveSourceTags(tags: string[] | null): string[] {
        const parsed = [
            ...new Set((tags ?? []).map((tag) => tag.trim()).filter(Boolean)),
        ];
        if (parsed.length > LIVE_SOURCE_MAX_TAGS) {
            throw new ParameterError(
                `A live source can have at most ${LIVE_SOURCE_MAX_TAGS} tags`,
            );
        }
        const tooLong = parsed.find(
            (tag) => tag.length > LIVE_SOURCE_TAG_MAX_LENGTH,
        );
        if (tooLong !== undefined) {
            throw new ParameterError(
                `A tag can be at most ${LIVE_SOURCE_TAG_MAX_LENGTH} characters`,
            );
        }
        return parsed;
    }

    /**
     * Creates a live source with no credential, as an as-code upload does.
     * It has no explores until someone connects it in the app: adding its
     * key, or signing in, scans it and builds them.
     */
    async createDisconnectedLiveSource(
        account: RegisteredAccount,
        projectUuid: string,
        data: Omit<CreateExternalConnection, 'secret'> & {
            apiSource: ExternalConnectionApiSource;
            explorePrefix: string;
        },
    ): Promise<ExternalConnection> {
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
            'live_source',
        );
        await this.assertLiveIntegrationEnabled(
            organizationUuid,
            data.apiSource.connector,
        );
        const config = withApiSourceAccessRules(data);
        // Checked as it will be once connected, so connecting needs only the
        // credential, or for a sign-in source, signing in
        validateExternalConnectionConfig(config, true, {
            awaitingSignIn: true,
        });
        validateApiSourceConnection(config);
        const explorePrefix = await this.resolveNewExplorePrefix(
            projectUuid,
            config,
        );
        const connection = await this.holdExplorePrefix(
            await this.externalConnectionModel.create(
                projectUuid,
                organizationUuid,
                account.user.id,
                config,
            ),
            explorePrefix,
        );
        this.trackLiveSourceLifecycle(account, 'created', connection);
        return connection;
    }

    /**
     * A hint or tags need no scan. A hint reaches the prompt either way, so a
     * failed rebuild only logs. Tags decide which agents see the explores, so
     * a failed rebuild puts the old tags and hint back to match them.
     */
    async rebuildAfterExploreDetailsChange(
        account: RegisteredAccount,
        existing: ExternalConnection,
        connection: ExternalConnection,
        apiSource: ExternalConnectionApiSource,
        changesTags: boolean,
    ): Promise<void> {
        try {
            await this.rebuildApiSourceExplores(connection, apiSource);
        } catch (error) {
            if (changesTags) {
                await this.externalConnectionModel
                    .update(
                        connection.externalConnectionUuid,
                        account.user.id,
                        {
                            tags: existing.tags ?? [],
                            aiHint: existing.aiHint ?? null,
                        },
                    )
                    .catch((rollbackError) =>
                        this.logger.error(
                            `Failed to restore the tags of live source ${connection.externalConnectionUuid}: ${getErrorMessage(rollbackError)}`,
                        ),
                    );
                throw error;
            }
            this.logger.error(
                `Failed to rebuild live source ${connection.externalConnectionUuid} after a hint change: ${getErrorMessage(error)}`,
            );
        }
    }

    /** Connections a raw live api query can use: see {@link canQueryLiveSource}. */
    async listApiSourceConnections(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<ExternalConnection[]> {
        return this.listLiveSources(account, projectUuid, (connection) =>
            this.canQueryLiveSource(account, connection),
        );
    }

    /**
     * Connections whose explores the account can run metric queries on. Explore
     * access grants those, as {@link getLiveSourceForExplore} does, so this
     * doesn't ask for the SQL runner a raw query needs.
     */
    async listLiveSourcesForExplores(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<ExternalConnection[]> {
        return this.listLiveSources(
            account,
            projectUuid,
            async (connection) =>
                (await this.passesLiveSourceAccessRule(account, connection)) &&
                this.canViewLiveSourceExplores(
                    this.createAuditedAbility(account),
                    connection,
                ),
        );
    }

    private async listLiveSources(
        account: RegisteredAccount,
        projectUuid: string,
        canUse: (connection: ExternalConnection) => Promise<boolean>,
    ): Promise<ExternalConnection[]> {
        const organizationUuid =
            await this.externalConnectionModel.getProjectOrganizationUuid(
                projectUuid,
            );
        if (!organizationUuid) {
            throw new NotFoundError('Project not found');
        }
        const connections = await this.withoutDisabledIntegrations(
            organizationUuid,
            await this.externalConnectionModel.list(
                projectUuid,
                organizationUuid,
                { kind: 'live_source' },
            ),
        );
        const usable = await Promise.all(
            connections.map(
                async (connection) =>
                    !!connection.apiSource && canUse(connection),
            ),
        );
        return connections.filter((_, index) => usable[index]);
    }

    /**
     * What each live source in the project has sent its integration, over the
     * query history retention window that the call log is cleaned to.
     */
    async getApiSourceUsage(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<ExternalConnectionApiUsage[]> {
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
            'live_source',
        );
        const windowDays =
            this.lightdashConfig.scheduler.queryHistory.cleanup.retentionDays;
        const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
        const usage = await this.liveSourceModel.getApiSourceUsage(
            projectUuid,
            since,
        );
        return usage.map((row) => ({ ...row, windowDays }));
    }

    /**
     * A source for one live api query. The stored secret never leaves this
     * service: requests go through the same guarded fetch as the app proxy.
     */
    async getLiveSource(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        rateLimitDeadlineMs: number,
        userAttributes?: UserAttributeValueMap,
        accessAccount: Account = account,
    ): Promise<MeteredLiveSource> {
        const connection = await this.loadConnection(
            projectUuid,
            connectionUuid,
        );
        if (
            getConnectionKind(connection) !== 'live_source' ||
            !connection.apiSource
        ) {
            throw new ParameterError(
                `"${connection.name}" is not a live source`,
            );
        }
        if (
            !(await this.canQueryLiveSource(
                accessAccount,
                connection,
                userAttributes,
            ))
        ) {
            throw new ForbiddenError(
                'You do not have permission to query this live source',
            );
        }
        await this.assertLiveIntegrationEnabled(
            connection.organizationUuid,
            connection.apiSource.connector,
        );
        return this.getMeteredLiveSource(
            account,
            projectUuid,
            connection,
            rateLimitDeadlineMs,
        );
    }

    /**
     * Querying a live source directly sends a raw request, such as
     * HogQL, that can read beyond its explores, so it takes its access rule,
     * then the SQL runner, as a raw warehouse query does, then view on every
     * explore. The rule applies to everyone, admins included. A source
     * with no explores yet is left to those who manage it. Data app linking
     * never applies.
     */
    private async canQueryLiveSource(
        account: Account,
        connection: ExternalConnection,
        userAttributes?: UserAttributeValueMap,
    ): Promise<boolean> {
        if (
            !(await this.passesLiveSourceAccessRule(
                account,
                connection,
                userAttributes,
            ))
        ) {
            return false;
        }
        const ability = this.createAuditedAbility(account);
        const { organizationUuid, projectUuid } = connection;
        if (
            ability.cannot(
                'manage',
                subject('SqlRunner', { organizationUuid, projectUuid }),
            )
        ) {
            return false;
        }
        return this.canViewLiveSourceExplores(ability, connection);
    }

    private async passesLiveSourceAccessRule(
        account: Account,
        connection: ExternalConnection,
        // The attributes a query already runs with; the member's own otherwise
        userAttributes?: UserAttributeValueMap,
    ): Promise<boolean> {
        return (
            !connection.accessRule ||
            checkUserAttributesAccess(
                connection.accessRule.required,
                connection.accessRule.any,
                userAttributes ??
                    (await this.userAttributesModel.getAttributeValuesForOrgMember(
                        {
                            organizationUuid: connection.organizationUuid,
                            userUuid: account.user.id,
                        },
                    )),
            )
        );
    }

    /** View on every explore of the source; one with none yet is left to those who manage it. */
    private async canViewLiveSourceExplores(
        ability: CaslAuditWrapper<Ability>,
        connection: ExternalConnection,
    ): Promise<boolean> {
        const { organizationUuid, projectUuid } = connection;
        const exploreNames = await this.projectModel.getApiSourceExploreNames(
            projectUuid,
            connection.externalConnectionUuid,
        );
        if (exploreNames.length === 0) {
            return ability.can(
                'manage',
                getConnectionSubject('live_source', connection),
            );
        }
        return exploreNames.every((exploreName) =>
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid,
                    projectUuid,
                    exploreNames: [exploreName],
                    metadata: { exploreName },
                }),
            ),
        );
    }

    /**
     * A source for one metric query on a live source's explores.
     * Explore access grants them, as it does for warehouse explores, so
     * callers MUST authorize the account for the explore first. The
     * source's access rule is checked here as stored now: its explores carry
     * the rule they were built with, which is the old one until a rebuild
     * after a change finishes. It is checked against `userAttributes`, the
     * ones the query's explore was filtered with.
     */
    async getLiveSourceForExplore(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        rateLimitDeadlineMs: number,
        userAttributes?: UserAttributeValueMap,
    ): Promise<MeteredLiveSource> {
        const connection = await this.loadConnection(
            projectUuid,
            connectionUuid,
        );
        if (
            !(await this.passesLiveSourceAccessRule(
                account,
                connection,
                userAttributes,
            ))
        ) {
            throw new ForbiddenError(
                'You do not have permission to query this live source',
            );
        }
        if (connection.apiSource) {
            await this.assertLiveIntegrationEnabled(
                connection.organizationUuid,
                connection.apiSource.connector,
            );
        }
        return this.getMeteredLiveSource(
            account,
            projectUuid,
            connection,
            rateLimitDeadlineMs,
        );
    }

    /** Sets how long a live source's results answer the same query; null uses the integration's default. */
    async updateLiveSourceCache(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        { ttlSeconds }: ApiUpdateLiveSourceCacheRequest,
    ): Promise<LiveSource> {
        const connection = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        if (
            ttlSeconds !== null &&
            !isValidLiveSourceCacheTtlSeconds(ttlSeconds)
        ) {
            throw new ParameterError(
                `The freshness window must be a whole number of seconds from ${LIVE_SOURCE_CACHE_TTL_MIN_SECONDS} to ${LIVE_SOURCE_CACHE_TTL_MAX_SECONDS}`,
            );
        }
        await this.liveSourceModel.setLiveSourceCacheTtl(
            connectionUuid,
            ttlSeconds,
        );
        this.analytics.track({
            event: 'live_source.cache_updated',
            userId: account.user.id,
            properties: {
                organizationId: connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...connectionKindProperties(connection),
                ttlSeconds,
            },
        });
        return LiveSourceService.asLiveSource(
            await this.loadConnection(projectUuid, connectionUuid),
        );
    }

    /** Sets the lower rate limits of a live source; empty settings restore the integration's. */
    async updateLiveSourceRateLimits(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        {
            buckets,
            callsPerSecond,
            concurrentCalls,
        }: ApiUpdateLiveSourceRateLimitsRequest,
    ): Promise<LiveSource> {
        const connection = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        const settings = { buckets, callsPerSecond, concurrentCalls };
        const declared = LiveSourceService.getDeclaredRateLimits(
            connection.apiSource,
        );
        assertValidRateLimitSettings({
            integrationLabel: getLiveIntegration(connection.apiSource.connector)
                .label,
            declared,
            settings,
        });
        // Before the save, so no call is counted against what is left of an
        // earlier daily limit
        if (
            startsDailyLimit(
                declared,
                connection.adminRateLimits ?? null,
                settings,
            )
        ) {
            await this.liveSourceModel.deleteApiSourceRateBucket(
                connectionUuid,
                LIVE_SOURCE_DAILY_RATE_LIMIT.id,
            );
        }
        await this.liveSourceModel.setLiveSourceRateLimits(
            connectionUuid,
            hasRateLimitSettings(settings) ? settings : null,
        );
        this.analytics.track({
            event: 'live_source.rate_limits_updated',
            userId: account.user.id,
            properties: {
                organizationId: connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...connectionKindProperties(connection),
                ...settings,
            },
        });
        return LiveSourceService.asLiveSource(
            await this.loadConnection(projectUuid, connectionUuid),
        );
    }

    /** Who can query a live source; empty conditions when everyone in the project can. */
    async getLiveSourceAccess(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<LiveSourceAccess> {
        const connection = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        return this.toLiveSourceAccess(
            account,
            connection.organizationUuid,
            connection.accessRule ?? EMPTY_LIVE_SOURCE_ACCESS_RULE,
        );
    }

    private async toLiveSourceAccess(
        account: RegisteredAccount,
        organizationUuid: string,
        rule: LiveSourceAccessRule,
    ): Promise<LiveSourceAccess> {
        const [attributes, yourAttributes] = await Promise.all([
            this.userAttributesModel.find({ organizationUuid }),
            this.userAttributesModel.getAttributeValuesForOrgMember({
                organizationUuid,
                userUuid: account.user.id,
            }),
        ]);
        return {
            ...rule,
            attributeNames: attributes.map(({ name }) => name).sort(),
            yourAttributes,
        };
    }

    /**
     * Replaces who can query a live source and rebuilds its explores,
     * which carry the rule. Empty conditions open it to the whole project.
     */
    async updateLiveSourceAccess(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        rule: LiveSourceAccessRule,
    ): Promise<LiveSourceAccess> {
        const connection = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        const accessRule = await this.parseLiveSourceAccessRule(
            connection.organizationUuid,
            rule,
        );
        await this.liveSourceModel.setLiveSourceAccessRule(
            connectionUuid,
            accessRule,
        );
        try {
            const updated = await this.loadConnection(
                projectUuid,
                connectionUuid,
            );
            // A source not yet connected has no explores; connecting builds them with this rule
            if (updated.apiSource && updated.hasSecret) {
                await this.rebuildApiSourceExplores(updated, updated.apiSource);
            }
        } catch (error) {
            // The explores still carry the old rule, so the stored rule goes back to match them.
            await this.liveSourceModel.setLiveSourceAccessRule(
                connectionUuid,
                connection.accessRule ?? null,
            );
            throw error;
        }
        this.analytics.track({
            event: 'live_source.access_updated',
            userId: account.user.id,
            properties: {
                organizationId: connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...connectionKindProperties(connection),
                requiredCount: Object.keys(accessRule?.required ?? {}).length,
                anyCount: Object.keys(accessRule?.any ?? {}).length,
            },
        });
        return this.toLiveSourceAccess(
            account,
            connection.organizationUuid,
            accessRule ?? EMPTY_LIVE_SOURCE_ACCESS_RULE,
        );
    }

    /** Trims and checks a rule: names must be the organization's attributes, each with values. Null when empty. */
    private async parseLiveSourceAccessRule(
        organizationUuid: string,
        rule: LiveSourceAccessRule,
    ): Promise<LiveSourceAccessRule | null> {
        const attributeNames = new Set(
            (await this.userAttributesModel.find({ organizationUuid })).map(
                ({ name }) => name,
            ),
        );
        const parseConditions = (conditions: Record<string, string[]>) =>
            Object.fromEntries(
                Object.entries(conditions ?? {}).map(([name, values]) => {
                    if (!attributeNames.has(name)) {
                        throw new ParameterError(
                            `"${name}" is not a user attribute in this organization`,
                        );
                    }
                    const kept = [
                        ...new Set(
                            (values ?? [])
                                .map((value) => value.trim())
                                .filter(Boolean),
                        ),
                    ];
                    if (kept.length === 0) {
                        throw new ParameterError(
                            `Give "${name}" at least one value`,
                        );
                    }
                    return [name, kept];
                }),
            );
        const parsed = {
            required: parseConditions(rule.required),
            any: parseConditions(rule.any),
        };
        return isLiveSourceAccessRuleEmpty(parsed) ? null : parsed;
    }

    /**
     * Results fetched with the old credential or target may not be what the
     * new one reads, so nobody reuses them.
     */
    async purgeAfterCredentialChange(connectionUuid: string): Promise<void> {
        await this.liveSourceModel.purgeLiveSourceCache(
            connectionUuid,
            new Date(),
        );
    }

    /** Makes the next query on a live source call its integration, for everyone. */
    async purgeLiveSourceCache(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<LiveSource> {
        const connection = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        await this.liveSourceModel.purgeLiveSourceCache(
            connectionUuid,
            new Date(),
        );
        this.analytics.track({
            event: 'live_source.cache_purged',
            userId: account.user.id,
            properties: {
                organizationId: connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...connectionKindProperties(connection),
            },
        });
        return LiveSourceService.asLiveSource(
            await this.loadConnection(projectUuid, connectionUuid),
        );
    }

    private async getOwnedLiveSource(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<LiveSource> {
        return LiveSourceService.asLiveSource(
            await this.getOwnedConnection(account, projectUuid, connectionUuid),
        );
    }

    private static asLiveSource(connection: ExternalConnection): LiveSource {
        if (!isLiveSource(connection)) {
            throw new ParameterError(
                `"${connection.name}" is not a live source`,
            );
        }
        return connection;
    }

    /**
     * Refresh: reads what the integration offers now, stores it as the
     * source's discovered catalog and rebuilds its explores. Returns what
     * changed.
     */
    async refreshApiSourceExplores(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<LiveSourceRefreshSummary> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        if (connection.kind !== 'live_source' || !connection.apiSource) {
            throw new ParameterError(
                `"${connection.name}" is not a live source`,
            );
        }
        await this.assertLiveIntegrationEnabled(
            connection.organizationUuid,
            connection.apiSource.connector,
        );
        return this.syncApiSourceExplores(account, connection, 'throw');
    }

    /**
     * Reads the explores the integration offers now, stores them, and
     * rebuilds the source's explores. A failed read either keeps the
     * source's current explores (`throw`) or builds from what was stored,
     * or the declared explores alone for a new source (`useBaseLayer`).
     * Returns what changed since the last Refresh.
     */
    private async syncApiSourceExplores(
        account: RegisteredAccount,
        connection: ExternalConnection,
        onScanError: 'throw' | 'useBaseLayer',
    ): Promise<LiveSourceRefreshSummary> {
        const { apiSource } = connection;
        if (connection.kind !== 'live_source' || !apiSource) {
            return EMPTY_REFRESH_SUMMARY;
        }
        const { connector } = apiSource;
        const { externalConnectionUuid } = connection;
        const previous = await this.liveSourceModel.getLiveSourceFieldState(
            externalConnectionUuid,
        );
        let scanFailed = false;
        const scan = async (): Promise<{ metadata: unknown } | null> => {
            try {
                const { integration, settings, runtime } =
                    this.createLiveSource(account, connection, {
                        isPerQuery: false,
                        rateLimitDeadlineMs: LIVE_RATE_LIMIT_DEADLINES_MS.sync,
                    });
                const { model } = integration;
                if (!model.scan) {
                    return null;
                }
                const read = readLiveMetadata(
                    model,
                    await model.scan({
                        settings,
                        runtime,
                        previous:
                            readLiveMetadata(model, previous.scan?.metadata)
                                ?.metadata ?? null,
                    }),
                );
                const extended = read
                    ? extendLiveModel(model, read.metadata)
                    : null;
                if (!read || !extended) {
                    throw new UnexpectedServerError(
                        `${integration.label} reported its schema in an unexpected shape`,
                    );
                }
                const { metadata } = read;
                const { dropped } = checkLiveExtension(connector, extended);
                if (dropped.length > 0) {
                    this.logger.warn(
                        `Live source ${connection.externalConnectionUuid} left out explores whose names it can't use: ${dropped.join(', ')}`,
                    );
                }
                return { metadata };
            } catch (error) {
                if (onScanError === 'throw') {
                    throw error;
                }
                scanFailed = true;
                this.logger.warn(
                    `Building live source ${connection.externalConnectionUuid} from what it stored; this Refresh failed: ${getErrorMessage(error)}`,
                );
                return null;
            }
        };
        const sourceName = await this.resolveLiveSourceName(
            connection,
            apiSource,
        );
        const scanned = await scan();
        let current = previous;
        if (scanned) {
            const { metadata } = scanned;
            const at = new Date().toISOString();
            current = {
                ...previous,
                ...(await this.liveSourceModel.updateLiveSourceEdits(
                    externalConnectionUuid,
                    (stored) => {
                        const next = {
                            scan: { at, metadata },
                            legacy: null,
                        };
                        return {
                            ...next,
                            ...pinLiveDefaults({
                                previous: getLiveSourceModels(
                                    connector,
                                    stored,
                                ),
                                next: getLiveSourceModels(connector, next),
                                fields: stored.fields,
                                explores: stored.explores,
                            }),
                        };
                    },
                )),
            };
        }
        const named = { ...connection, liveSourceName: sourceName };
        // A source keeps its starting models once it read its integration; storing them rebuilds it
        const stored =
            !scanFailed &&
            (await this.storeGeneratedLiveModels(account, named));
        if (!stored) {
            await this.rebuildApiSourceExplores(named, apiSource);
        }
        // A source never refreshed has nothing to compare with
        if (!hasLiveRefresh(previous) || !scanned) {
            return EMPTY_REFRESH_SUMMARY;
        }
        return {
            ...getLiveRefreshSummary({
                previous: getLiveSourceModels(connector, previous),
                next: getLiveSourceModels(connector, current),
                toExploreName: (model) => getLiveExploreName(sourceName, model),
            }),
            changes: await this.recordLiveRefreshChanges(account, connection, {
                sourceName,
                previous,
                current,
            }).catch((error) => {
                // The explores are rebuilt already; only the diff is lost
                this.logger.warn(
                    `Live source ${externalConnectionUuid} refreshed without a model diff: ${getErrorMessage(error)}`,
                );
                return [];
            }),
        };
    }

    /**
     * What a Refresh found changed upstream: catalog tables and columns new,
     * gone or different, each with the models over it and the saved content
     * its removed, redefined or newly missing fields are used by. Records
     * the catalog diff, and each generated model's new YAML in its history.
     * Saved YAML stays as it is; only its missing fields show. Throws when
     * a state's YAML can't render, as a source stored before catalogs can't
     * before its first Refresh.
     */
    private async recordLiveRefreshChanges(
        account: RegisteredAccount,
        connection: ExternalConnection,
        {
            sourceName,
            previous,
            current,
        }: {
            sourceName: string;
            previous: LiveSourceFieldState;
            current: LiveSourceFieldState;
        },
    ): Promise<LiveSourceCatalogChangeImpact[]> {
        const { externalConnectionUuid, projectUuid } = connection;
        const { connector } =
            LiveSourceService.getLiveSourceSettings(connection);
        const catalogChanges = diffLiveCatalogs(
            getLiveSourceCatalog(connector, previous),
            getLiveSourceCatalog(connector, current),
        );
        if (catalogChanges.length === 0) return [];
        const stored = await this.findLiveSourceStoredModels(
            connection,
            sourceName,
        );
        const toFiles = (state: LiveSourceFieldState) => {
            const { generated, toFile } =
                LiveSourceService.toLiveSourceModelFiles({
                    connector,
                    sourceName,
                    state,
                    stored,
                    // Versions don't change what a Refresh diffs
                    versions: new Map(),
                });
            return generated.map(toFile);
        };
        const modelDiff = diffLiveSourceModelFiles(
            toFiles(previous),
            toFiles(current),
        );
        const refreshUuid = await this.liveSourceModel.recordLiveSourceRefresh({
            externalConnectionUuid,
            userUuid: account.user.id,
            changes: catalogChanges,
        });
        await this.liveSourceModel.recordLiveSourceModelChanges({
            externalConnectionUuid,
            source: 'refresh',
            userUuid: account.user.id,
            changeSetUuid: refreshUuid,
            changes: modelDiff,
        });
        const looked = modelDiff
            .flatMap(({ exploreName, fields }) =>
                fields.map(({ fieldId }) => ({ exploreName, fieldId })),
            )
            .slice(0, MAX_REFRESH_USAGE_FIELDS);
        const usage = await runWithConcurrency(
            looked,
            4,
            ({ exploreName, fieldId }) =>
                this.findLiveContentUsage(
                    account,
                    projectUuid,
                    exploreName,
                    fieldId,
                ),
        );
        const usageById = new Map(
            looked.map(({ fieldId }, index) => [fieldId, usage[index]]),
        );
        const models = modelDiff.map(
            ({ table, saved, contentBefore, contentAfter, ...model }) => ({
                table,
                model: model.model,
                exploreName: model.exploreName,
                saved,
                // Saved YAML is kept as it is, so there's no YAML to compare
                contentBefore: saved ? null : contentBefore,
                contentAfter: saved ? null : contentAfter,
                fields: model.fields.map((field) => ({
                    ...field,
                    usage: usageById.get(field.fieldId) ?? null,
                })),
            }),
        );
        return catalogChanges.map((change) => ({
            ...change,
            models: models
                .filter(({ table }) => table === change.table)
                .map(({ table, ...model }) => model),
        }));
    }

    /**
     * The Refreshes that found a live source's catalog changed upstream,
     * newest first. Admins only, like its YAML.
     */
    async getLiveSourceRefreshes(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<LiveSourceRefresh[]> {
        await this.getOwnedConnection(account, projectUuid, connectionUuid);
        return this.liveSourceModel.getLiveSourceRefreshes(connectionUuid);
    }

    /** Every explore name a source has: its declared explores, and the ones its scan adds. */
    private static getLiveSourceExploreNames(
        connector: ApiConnectorType,
        sourceName: string,
        state: Pick<LiveSourceFieldState, 'scan' | 'legacy'>,
    ): string[] {
        return getLiveSourceModels(connector, state).map(({ name }) =>
            getLiveExploreName(sourceName, name),
        );
    }

    /**
     * Rebuilds the source's explores from its stored scan and field edits,
     * without calling the integration. `keepFields` fails instead of removing
     * a field the source has today, leaving its explores as they are. Pass
     * `trx` to commit or roll back the rebuild with the writes before it.
     */
    private async rebuildApiSourceExplores(
        connection: ExternalConnection,
        apiSource: ExternalConnectionApiSource,
        {
            keepFields = false,
            trx,
        }: { keepFields?: boolean; trx?: Knex.Transaction } = {},
    ): Promise<Explore[]> {
        const { externalConnectionUuid, projectUuid } = connection;
        return this.liveSourceModel.withLiveSourceBuildLock(
            externalConnectionUuid,
            async (lockTrx) => {
                const sourceName = await this.resolveLiveSourceName(
                    connection,
                    apiSource,
                );
                const [loaded, stored, storedModels] = await Promise.all([
                    this.liveSourceModel.getLiveSourceFieldState(
                        externalConnectionUuid,
                        lockTrx,
                    ),
                    // The rule stored now, not the one the caller loaded
                    this.externalConnectionModel.findByUuid(
                        externalConnectionUuid,
                    ),
                    this.findLiveSourceStoredModels(
                        connection,
                        sourceName,
                        lockTrx,
                    ),
                ]);
                const storedFieldIds = keepFields
                    ? await this.projectModel.getApiSourceFieldIds(
                          projectUuid,
                          externalConnectionUuid,
                      )
                    : [];
                // A default changed in code can't switch off what the source has today
                const kept = keepFields
                    ? pinBuiltLiveItems({
                          models: getLiveSourceModels(
                              apiSource.connector,
                              loaded,
                          ),
                          toExploreName: (model) =>
                              getLiveExploreName(sourceName, model),
                          builtExploreNames:
                              await this.projectModel.getApiSourceExploreNames(
                                  projectUuid,
                                  externalConnectionUuid,
                              ),
                          builtFieldIds: storedFieldIds,
                          fields: loaded.fields,
                          explores: loaded.explores,
                      })
                    : loaded;
                const isPinned =
                    !isEqual(kept.fields, loaded.fields) ||
                    !isEqual(kept.explores, loaded.explores);
                if (isPinned) {
                    await this.liveSourceModel.updateLiveSourceEdits(
                        externalConnectionUuid,
                        (current) => ({
                            scan: current.scan,
                            fields: kept.fields,
                            explores: kept.explores,
                        }),
                        lockTrx,
                    );
                }
                const state = {
                    ...loaded,
                    fields: kept.fields,
                    explores: kept.explores,
                };
                const buildArgs = {
                    connectionUuid: externalConnectionUuid,
                    sourceName,
                    name: connection.name,
                    apiSource,
                    state,
                    storedModels,
                    aiHint: [
                        describeLiveTarget(
                            apiSource,
                            connection.origin,
                            state.targetLabel,
                        ),
                        ...(state.aiHint ? [state.aiHint] : []),
                    ],
                    accessRule: stored?.accessRule ?? null,
                    tags: state.tags,
                    // Its model documents alone decide what it shows
                    onlyStored: true,
                };
                // Composed fields run in the vendor's dialect where their LQL translates
                const local = buildLiveExplores(buildArgs);
                const vendorSql = await translateLiveComposedSql(local);
                const built =
                    Object.keys(vendorSql).length > 0
                        ? buildLiveExplores({ ...buildArgs, vendorSql })
                        : local;
                // An explore the scan added can't take a name something else in the project has
                const added = getLiveSourceModels(apiSource.connector, state)
                    .filter(({ isDeclared }) => !isDeclared)
                    .map(({ name }) => getLiveExploreName(sourceName, name));
                const taken = new Set(
                    await this.projectModel.findExploreNamesTakenByOthers(
                        projectUuid,
                        externalConnectionUuid,
                        added,
                    ),
                );
                if (taken.size > 0) {
                    this.logger.warn(
                        `Live source ${externalConnectionUuid} left out explores whose names are taken: ${[...taken].join(', ')}`,
                    );
                }
                const explores = built.filter(({ name }) => !taken.has(name));
                if (keepFields) {
                    const lost = getLostLiveFieldIds({
                        storedFieldIds,
                        rebuilt: explores,
                        edits: state.fields,
                        exploreEdits: state.explores,
                        storedModels: Object.keys(storedModels),
                        sourceName,
                        firstModel: getLiveBaseLayer(apiSource.connector)
                            .definitions[0]?.name,
                    });
                    if (lost.length > 0) {
                        throw new UnexpectedServerError(
                            `Rebuilding would remove fields that charts can use: ${lost.join(', ')}`,
                        );
                    }
                }
                await this.projectModel.replaceApiSourceExplores(
                    projectUuid,
                    externalConnectionUuid,
                    explores,
                    lockTrx,
                );
                return explores;
            },
            trx,
        );
    }

    /**
     * Rebuilds every source whose explores no longer match the integration's
     * code. Safe to repeat or overlap: a rebuilt source matches and is
     * skipped, and each source is rebuilt on its own, so a failure only
     * leaves that source's explores as they were until the next run.
     */
    async rebuildOutdatedApiSourceExplores(): Promise<{
        rebuilt: number;
        failed: number;
    }> {
        const sources = await this.liveSourceModel.listLiveSourceRefs();
        const stored = groupBy(
            await this.projectModel.listApiSourceExploreHashes([
                ...new Set(sources.map(({ projectUuid }) => projectUuid)),
            ]),
            'connectionUuid',
        );
        const counts = { rebuilt: 0, failed: 0 };
        /* eslint-disable no-await-in-loop -- one at a time keeps a deploy's rebuilds off the connection pool */
        for (const source of sources) {
            const { externalConnectionUuid } = source;
            try {
                const built = stored[externalConnectionUuid] ?? [];
                const hashes = built.flatMap(({ definitionHash }) =>
                    definitionHash ? [definitionHash] : [],
                );
                // A switched-off explore isn't built, so it has no stored hash
                const expected = Object.values(
                    getLiveSourceDefinitionHashes(
                        source.connector,
                        source.state,
                    ),
                );
                // Explores built before hashes have none, so they're out of date
                const isCurrent =
                    isEqual([...hashes].sort(), [...expected].sort()) &&
                    (hashes.length > 0 || expected.length === 0);
                const hasExplores = built.length > 0;
                // A source with no explores was never built, so leave it to its own flow
                if (hasExplores && !isCurrent) {
                    const connection =
                        await this.externalConnectionModel.findByUuid(
                            externalConnectionUuid,
                        );
                    if (connection?.apiSource) {
                        await this.rebuildApiSourceExplores(
                            connection,
                            connection.apiSource,
                            { keepFields: true },
                        );
                        counts.rebuilt += 1;
                    }
                }
            } catch (error) {
                counts.failed += 1;
                this.logger.error(
                    `Could not rebuild live source ${externalConnectionUuid}; its explores are unchanged: ${getErrorMessage(error)}`,
                );
            }
        }
        /* eslint-enable no-await-in-loop */
        return counts;
    }

    /**
     * Every field of a live source, in use or available. Admins only: everyone
     * else sees just the fields in use, through the source's explore.
     */
    async getLiveSourceFields(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<LiveSourceFields> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        return this.readLiveSourceFields(
            connection,
            LiveSourceService.getLiveSourceSettings(connection),
        );
    }

    /**
     * What a live source's model files are made from: its catalog, its
     * explores in use with their generated YAML, and the YAML people saved.
     */
    private async readLiveSourceModelFiles(
        connection: ExternalConnection,
        /** A model to count as in use, as an uploaded one is. */
        { inUse }: { inUse?: string } = {},
    ): Promise<LiveSourceModelFiles> {
        const apiSource = LiveSourceService.getLiveSourceSettings(connection);
        const sourceName = await this.resolveLiveSourceName(
            connection,
            apiSource,
        );
        const [loaded, stored, documents] = await Promise.all([
            this.liveSourceModel.getLiveSourceFieldState(
                connection.externalConnectionUuid,
            ),
            this.findLiveSourceStoredModels(connection, sourceName),
            this.projectModelDocumentModel.findDocumentsForLiveSource(
                connection.externalConnectionUuid,
            ),
        ]);
        const state =
            inUse === undefined
                ? loaded
                : {
                      ...loaded,
                      explores: withExploreInUse(loaded.explores, inUse),
                  };
        return {
            sourceName,
            refreshed: hasLiveRefresh(loaded),
            turnsOn:
                inUse !== undefined &&
                getLiveSourceModels(apiSource.connector, loaded).some(
                    ({ name, onByDefault }) =>
                        name === inUse &&
                        !isLiveExploreInUse(loaded.explores, name, onByDefault),
                ),
            ...LiveSourceService.toLiveSourceModelFiles({
                connector: apiSource.connector,
                sourceName,
                state,
                stored,
                versions: new Map(
                    documents.map(({ name, version }) => [name, version]),
                ),
            }),
        };
    }

    /** A live source's model files as one state of its catalog makes them. */
    private static toLiveSourceModelFiles({
        connector,
        sourceName,
        state,
        stored,
        versions,
    }: {
        connector: ApiConnectorType;
        sourceName: string;
        state: LiveSourceFieldState;
        stored: LiveSourceStoredModels;
        /** Model document versions by explore name. */
        versions: Map<string, number>;
    }) {
        const catalog = getLiveSourceCatalog(connector, state);
        const tables = new Map(
            getLiveSourceModels(connector, state).map(
                ({ name, definition }) => [
                    name,
                    catalog.tables.find(
                        (table) => table.name === definition.table,
                    ),
                ],
            ),
        );
        const toFile = (
            generated: LiveSourceModelFile,
        ): LiveSourceStoredModelFile => {
            const saved = stored[generated.model];
            const table = tables.get(generated.model);
            const version = versions.get(generated.exploreName) ?? 0;
            if (!saved) {
                return {
                    ...generated,
                    version,
                    stored: false,
                    lastEdit: null,
                    missingUpstream: [],
                };
            }
            const model = parseLiveSourceStoredModel(
                saved.yaml,
                generated.model,
            );
            return {
                ...generated,
                yaml: saved.yaml,
                version,
                stored: true,
                lastEdit: saved.lastEdit,
                missingUpstream:
                    model && table
                        ? getMissingUpstreamFields(model, table)
                        : [],
            };
        };
        return {
            kind: catalog.kind,
            tables,
            generated: renderLiveSourceModels({ connector, sourceName, state }),
            toFile,
        };
    }

    /**
     * The live source's explores in use as model YAML, one file each: the
     * YAML someone saved, or else the generated one with the admin's edits
     * applied. Admins only, like its fields.
     */
    async getLiveSourceModelFiles(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<LiveSourceStoredModelFile[]> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const { generated, toFile } =
            await this.readLiveSourceModelFiles(connection);
        return generated.map(toFile);
    }

    /**
     * Saves YAML for one explore in use of a live source, checked against
     * its catalog: names stay, fields read the table's columns, and on a
     * Reports table metrics agree with how their columns regroup. Refresh
     * never changes it. Refused when the model changed since `baseVersion`.
     */
    async saveLiveSourceModelFile(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        model: string,
        yaml: string,
        baseVersion?: number,
    ): Promise<LiveSourceStoredModelFile> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const files = await this.readLiveSourceModelFiles(connection);
        return this.storeLiveSourceModelFile(account, {
            connection,
            files,
            model,
            yaml,
            source: 'edit',
            baseVersion,
        });
    }

    /**
     * Stores YAML uploaded as code for one explore in use, checked as a save
     * is. YAML that matches the explore's file stores nothing, unless the
     * upload switches its explore on. Warns about fields saved charts use
     * that the upload removes or redefines, and fields whose column is
     * missing upstream.
     */
    async upsertLiveSourceModelAsCode(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        model: string,
        yaml: string,
        baseVersion?: number,
    ): Promise<{
        action: PromotionAction.UPDATE | PromotionAction.NO_CHANGES;
        warnings: string[];
        version: number;
    }> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        // An uploaded model is in use, so a project restored from files shows it
        const files = await this.readLiveSourceModelFiles(connection, {
            inUse: model,
        });
        const file = files.generated.find((each) => each.model === model);
        if (!file && files.refreshed) {
            throw new NotFoundError(
                `This live source's catalog has no table for "${model}"; Refresh it, then upload again`,
            );
        }
        const current = file && files.toFile(file);
        if (current?.yaml.trimEnd() === yaml.trimEnd()) {
            // YAML stored before the first Refresh gets its full check here
            if (current.stored && files.refreshed) {
                LiveSourceService.checkModelFile(files, model, yaml);
            }
            if (!files.turnsOn) {
                return {
                    action: PromotionAction.NO_CHANGES,
                    warnings: [],
                    version: current.version,
                };
            }
            if (current.stored) {
                await this.switchOnLiveSourceExplore(connection, model);
                return {
                    action: PromotionAction.UPDATE,
                    warnings: [],
                    version: current.version,
                };
            }
            // Explores build only from documents, so one switched on stores its YAML
            if (!files.refreshed) {
                return this.storeUnrefreshedLiveSourceModelFile(account, {
                    connection,
                    files,
                    model,
                    yaml,
                    baseVersion,
                });
            }
            const { version } = await this.storeLiveSourceModelFile(account, {
                connection,
                files,
                model,
                yaml,
                source: 'as_code',
                switchOn: true,
                baseVersion,
            });
            return { action: PromotionAction.UPDATE, warnings: [], version };
        }
        if (!current || !files.refreshed) {
            return this.storeUnrefreshedLiveSourceModelFile(account, {
                connection,
                files,
                model,
                yaml,
                declared: current?.yaml,
                baseVersion,
            });
        }
        const saved = await this.storeLiveSourceModelFile(account, {
            connection,
            files,
            model,
            yaml,
            source: 'as_code',
            switchOn: files.turnsOn,
            baseVersion,
        });
        const [diff] = diffLiveSourceModelFiles([current], [saved]);
        const touched = (diff?.fields ?? [])
            .filter(({ kind }) => kind !== 'missing_upstream')
            .slice(0, MAX_REFRESH_USAGE_FIELDS);
        const usage = await runWithConcurrency(touched, 4, ({ fieldId }) =>
            this.findLiveContentUsage(
                account,
                projectUuid,
                saved.exploreName,
                fieldId,
            ),
        );
        const used = touched.flatMap((field, index) => {
            const charts =
                usage[index].charts.length + usage[index].hiddenChartCount;
            if (charts === 0) return [];
            const change =
                field.kind === 'removed' ? 'removed' : 'defined differently';
            return [
                `${model}.yml: "${field.name}" is ${change}, and ${charts} saved chart${charts === 1 ? ' uses' : 's use'} it`,
            ];
        });
        const missing = saved.missingUpstream.map(
            (name) =>
                `${model}.yml: "${name}" reads a column the integration no longer returns, so queries using it refuse`,
        );
        return {
            action: PromotionAction.UPDATE,
            warnings: [...used, ...missing],
            version: saved.version,
        };
    }

    /**
     * Stores YAML uploaded before the live source's first Refresh: the catalog may
     * lack its table or the columns a Refresh adds, so only what doesn't need them is checked.
     */
    private async storeUnrefreshedLiveSourceModelFile(
        account: RegisteredAccount,
        {
            connection,
            files,
            model,
            yaml,
            declared,
            baseVersion,
        }: {
            connection: ExternalConnection;
            files: LiveSourceModelFiles;
            model: string;
            yaml: string;
            /** The YAML a declared model has now; stored YAML is read otherwise. */
            declared?: string;
            /** The model document's version as read; unchecked when omitted. */
            baseVersion?: number;
        },
    ): Promise<{
        action: PromotionAction.UPDATE | PromotionAction.NO_CHANGES;
        warnings: string[];
        version: number;
    }> {
        const exploreName = getLiveExploreName(files.sourceName, model);
        const checked = checkUnrefreshedLiveSourceModelYaml({
            yaml,
            exploreName,
            sourceName: files.sourceName,
            table: files.tables.get(model)?.name,
        });
        const document = await this.projectModelDocumentModel.findLiveDocument(
            connection.externalConnectionUuid,
            exploreName,
        );
        const before = declared ?? document?.content ?? null;
        if (before?.trimEnd() === yaml.trimEnd()) {
            return {
                action: PromotionAction.NO_CHANGES,
                warnings: [],
                version: document?.version ?? 0,
            };
        }
        const { version } = await this.saveLiveSourceModelAndRebuild(
            account,
            connection,
            {
                model,
                exploreName,
                stored: {
                    yaml,
                    lastEdit: LiveSourceService.toModelEditor(account),
                },
                kind: 'as_code',
                switchOn: true,
                baseVersion,
            },
        );
        return {
            action: PromotionAction.UPDATE,
            version,
            warnings: [
                `${model}.yml: saved before the live source's first Refresh; it's built from table "${checked.sql_from}" once a Refresh finds it, and checked in full the next time it's uploaded`,
            ],
        };
    }

    private static toModelEditor(
        account: RegisteredAccount,
    ): LiveSourceFieldEditor {
        return {
            userUuid: account.user.id,
            userName:
                `${account.user.firstName ?? ''} ${account.user.lastName ?? ''}`.trim(),
            at: new Date().toISOString(),
        };
    }

    /** Checks YAML for one explore in use against its catalog table, as a save does. */
    private static checkModelFile(
        files: LiveSourceModelFiles,
        model: string,
        yaml: string,
    ): void {
        const { file, table, current } =
            LiveSourceService.findLiveSourceModelFile(files, model);
        checkLiveSourceModelYaml({
            yaml,
            exploreName: file.exploreName,
            sourceName: files.sourceName,
            kind: files.kind,
            table,
            // Saved YAML a later schema no longer reads is replaced as if generated
            current:
                parseLiveSourceStoredModel(current.yaml, model) ??
                parseLightdashModel(parse(file.yaml), `${model}.yml`),
            // Joins name the source's other explores in use
            joinable: files.generated
                .filter((each) => each.model !== model)
                .map(({ exploreName }) => exploreName),
        });
    }

    /** One explore in use's model file, with the catalog table it reads. */
    private static findLiveSourceModelFile(
        {
            tables,
            generated,
            toFile,
        }: Awaited<ReturnType<LiveSourceService['readLiveSourceModelFiles']>>,
        model: string,
    ) {
        const file = generated.find((each) => each.model === model);
        const table = tables.get(model);
        if (!file || !table) {
            throw new NotFoundError(
                `This live source has no explore in use named "${model}"`,
            );
        }
        return { file, table, current: toFile(file) };
    }

    /**
     * Checks YAML for one explore in use against the live source's catalog,
     * then stores it, rebuilds the explores and records it in the model's
     * history: names stay, fields read the table's columns or other fields,
     * metrics over a Reports column agree with how it regroups, and joins
     * name other models of this live source. Refresh never changes it.
     */
    private async storeLiveSourceModelFile(
        account: RegisteredAccount,
        {
            connection,
            files,
            model,
            yaml,
            source,
            baseVersion,
            switchOn = false,
        }: {
            connection: ExternalConnection;
            files: LiveSourceModelFiles;
            model: string;
            yaml: string;
            source: Extract<LiveSourceModelChangeSource, LiveModelChangeKind>;
            baseVersion?: number;
            switchOn?: boolean;
        },
    ): Promise<LiveSourceStoredModelFile> {
        const connectionUuid = connection.externalConnectionUuid;
        const { file, table, current } =
            LiveSourceService.findLiveSourceModelFile(files, model);
        LiveSourceService.checkModelFile(files, model, yaml);
        const lastEdit = LiveSourceService.toModelEditor(account);
        const { version } = await this.saveLiveSourceModelAndRebuild(
            account,
            connection,
            {
                model,
                exploreName: file.exploreName,
                stored: { yaml, lastEdit },
                kind: source,
                baseVersion: baseVersion ?? current.version,
                checked: true,
                switchOn,
            },
        );
        return {
            ...file,
            yaml,
            version,
            stored: true,
            lastEdit,
            missingUpstream: getMissingUpstreamFields(
                parseLightdashModel(parse(yaml), `${model}.yml`),
                table,
            ),
        };
    }

    /** Removes an explore's saved YAML, so it uses the generated YAML again. */
    async resetLiveSourceModelFile(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        model: string,
    ): Promise<void> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const apiSource = LiveSourceService.getLiveSourceSettings(connection);
        const sourceName = await this.resolveLiveSourceName(
            connection,
            apiSource,
        );
        // A model with no document shows no explore, so a reset stores the generated YAML
        const generatedYaml = (
            await this.readLiveSourceModelFiles(connection)
        ).generated.find((each) => each.model === model)?.yaml;
        await this.saveLiveSourceModelAndRebuild(account, connection, {
            model,
            exploreName: getLiveExploreName(sourceName, model),
            stored: generatedYaml
                ? { yaml: generatedYaml, lastEdit: null }
                : null,
            kind: 'reset',
        });
    }

    /**
     * Replaces a live source's model documents with the generated YAML of
     * each explore in use, as one change set by the account, and rebuilds its
     * explores from them.
     */
    private async replaceWithGeneratedLiveModels(
        account: RegisteredAccount,
        connection: ExternalConnection,
    ): Promise<void> {
        const { externalConnectionUuid, projectUuid } = connection;
        const [documents, { generated }] = await Promise.all([
            this.projectModelDocumentModel.findDocumentsForLiveSource(
                externalConnectionUuid,
            ),
            this.readLiveSourceModelFiles(connection),
        ]);
        const kept = new Set(generated.map(({ exploreName }) => exploreName));
        await this.projectModelDocumentModel.createChangeSet(
            {
                projectUuid,
                userUuid: account.user.id,
                workspaceUuid: null,
                source: { kind: 'edit' },
                readVersions: new Map(
                    documents.map(({ name, version }) => [name, version]),
                ),
                documents: [
                    ...documents
                        .filter(({ name }) => !kept.has(name))
                        .map(({ name }) => ({ name, content: null })),
                    ...generated.map(({ exploreName, yaml }) => ({
                        name: exploreName,
                        content: yaml,
                    })),
                ],
                externalConnectionUuid,
            },
            (trx) =>
                this.rebuildApiSourceExplores(
                    connection,
                    LiveSourceService.getLiveSourceSettings(connection),
                    { trx },
                ),
        );
    }

    /**
     * Stores a live source's starting models, the generated YAML of each
     * explore in use, as one backfill change set by the account that read
     * its integration first, and rebuilds its explores from them. Only for a
     * source with no documents yet. True when it stored any.
     */
    async storeGeneratedLiveModels(
        account: RegisteredAccount,
        connection: ExternalConnection,
    ): Promise<boolean> {
        const { externalConnectionUuid, projectUuid } = connection;
        const documents =
            await this.projectModelDocumentModel.findDocumentsForLiveSource(
                externalConnectionUuid,
            );
        // A source keeps its first models; later Refreshes leave them
        if (documents.length > 0) return false;
        const { generated } = await this.readLiveSourceModelFiles(connection);
        if (generated.length === 0) return false;
        const apiSource = LiveSourceService.getLiveSourceSettings(connection);
        try {
            await this.projectModelDocumentModel.createChangeSet(
                {
                    projectUuid,
                    userUuid: account.user.id,
                    workspaceUuid: null,
                    source: { kind: 'backfill' },
                    readVersions: new Map(),
                    documents: generated.map(({ exploreName, yaml }) => ({
                        name: exploreName,
                        content: yaml,
                    })),
                    externalConnectionUuid,
                },
                (trx) =>
                    this.rebuildApiSourceExplores(connection, apiSource, {
                        trx,
                    }),
            );
        } catch (error) {
            // Another Refresh stored them first
            if (error instanceof ModelDocumentsChangedError) return false;
            throw error;
        }
        return true;
    }

    /**
     * Saves or removes one model's YAML and rebuilds the source's explores
     * from it, together: a failed rebuild leaves both as they were, as does
     * custom SQL in a `checked` explore that DuckDB can't run.
     *
     * The write is one change set on the source's model documents, refused
     * when the model's document moved past `baseVersion`.
     */
    private async saveLiveSourceModelAndRebuild(
        account: RegisteredAccount,
        connection: ExternalConnection,
        {
            model,
            exploreName,
            stored,
            kind,
            baseVersion,
            checked = false,
            switchOn = false,
        }: {
            model: string;
            exploreName: string;
            stored: LiveSourceStoredModel | null;
            kind: LiveModelChangeKind;
            /** The model document's version as read; 0 when it had none. Unchecked when omitted. */
            baseVersion?: number;
            checked?: boolean;
            /** Switches the model's explore on in the same write. */
            switchOn?: boolean;
        },
    ): Promise<{ version: number }> {
        const { externalConnectionUuid, projectUuid } = connection;
        const apiSource = LiveSourceService.getLiveSourceSettings(connection);
        const rebuild = (trx?: Knex.Transaction) =>
            this.liveSourceModel.withLiveSourceBuildLock(
                externalConnectionUuid,
                async (lockTrx) => {
                    if (switchOn) {
                        await this.setLiveSourceExploreInUse(
                            connection,
                            model,
                            lockTrx,
                        );
                    }
                    // A live source not yet connected builds none until it connects
                    if (!connection.hasSecret) return;
                    const explores = await this.rebuildApiSourceExplores(
                        connection,
                        apiSource,
                        { trx: lockTrx },
                    );
                    const explore =
                        checked &&
                        explores.find(({ name }) => name === exploreName);
                    if (explore) await checkLiveLocalSql(explore);
                },
                trx,
            );
        const documents =
            await this.projectModelDocumentModel.findDocumentsForLiveSource(
                externalConnectionUuid,
            );
        const current = documents.find(({ name }) => name === exploreName);
        const stale = new ConflictError(
            `${model}.yml changed since you read it. Reload it and make your change again.`,
        );
        if (
            baseVersion !== undefined &&
            (current?.version ?? 0) !== baseVersion
        ) {
            throw stale;
        }
        const content = stored?.yaml ?? null;
        // Removing a model that has no document leaves the documents as they are
        if (content === null && !current) {
            await rebuild();
            return { version: 0 };
        }
        try {
            await this.projectModelDocumentModel.createChangeSet(
                {
                    projectUuid,
                    userUuid: account.user.id,
                    workspaceUuid: null,
                    source: { kind },
                    readVersions: new Map(
                        documents.map(({ name, version }) => [name, version]),
                    ),
                    documents: [{ name: exploreName, content }],
                    externalConnectionUuid,
                },
                rebuild,
            );
        } catch (error) {
            if (error instanceof ModelDocumentsChangedError) throw stale;
            throw error;
        }
        const written = await this.projectModelDocumentModel.findLiveDocument(
            externalConnectionUuid,
            exploreName,
        );
        return { version: written?.version ?? 0 };
    }

    private async switchOnLiveSourceExplore(
        connection: ExternalConnection,
        model: string,
    ): Promise<void> {
        const apiSource = LiveSourceService.getLiveSourceSettings(connection);
        await this.liveSourceModel.withLiveSourceBuildLock(
            connection.externalConnectionUuid,
            async (trx) => {
                await this.setLiveSourceExploreInUse(connection, model, trx);
                // A live source not yet connected builds none until it connects
                if (!connection.hasSecret) return;
                await this.rebuildApiSourceExplores(connection, apiSource, {
                    trx,
                });
            },
        );
    }

    private async setLiveSourceExploreInUse(
        connection: ExternalConnection,
        model: string,
        trx: Knex.Transaction,
    ): Promise<void> {
        await this.liveSourceModel.updateLiveSourceEdits(
            connection.externalConnectionUuid,
            (current) => ({
                scan: current.scan,
                fields: current.fields,
                explores: withExploreInUse(current.explores, model),
            }),
            trx,
        );
    }

    /**
     * The changes to one model file of a live source, newest first:
     * Refreshes, edits, resets and uploads. Admins only, like its YAML.
     */
    async getLiveSourceModelHistory(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        model: string,
    ): Promise<LiveSourceModelChange[]> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const sourceName = await this.resolveLiveSourceName(
            connection,
            LiveSourceService.getLiveSourceSettings(connection),
        );
        const history = await this.projectModelDocumentModel.findModelHistory(
            projectUuid,
            getLiveExploreName(sourceName, model),
        );
        return history.map(
            ({
                changeSetUuid,
                source,
                createdAt,
                contentBefore,
                contentAfter,
                otherModels,
                by,
                byUserUuid,
            }) => ({
                changeSetUuid,
                // Backfills and Studio edits read as edits on the settings page
                source:
                    source === 'as_code' || source === 'reset'
                        ? source
                        : 'edit',
                createdAt,
                contentBefore,
                contentAfter,
                otherModels,
                by,
                byUserUuid,
            }),
        );
    }

    /**
     * What edits that changed a live source's generated YAML from `before` to
     * `after`, by explore name, change in its model documents: an explore
     * switched off loses its document, one switched on gets the generated
     * YAML, and the rest take the change merged into their saved YAML.
     */
    private static toLiveDocumentChanges({
        documents,
        before,
        after,
    }: {
        documents: ProjectModelDocument[];
        before: Map<string, string>;
        after: Map<string, string>;
    }): { name: string; content: string | null }[] {
        const stored = new Map(
            documents.map(({ name, content }) => [name, content]),
        );
        return [...new Set([...before.keys(), ...after.keys()])].flatMap(
            (name): { name: string; content: string | null }[] => {
                const yamlBefore = before.get(name);
                const yamlAfter = after.get(name);
                const content = stored.get(name);
                if (yamlBefore === yamlAfter) return [];
                if (yamlAfter === undefined) {
                    return content === undefined
                        ? []
                        : [{ name, content: null }];
                }
                if (content === undefined || yamlBefore === undefined) {
                    // A model with no document left was removed on purpose
                    return content === undefined && yamlBefore === undefined
                        ? [{ name, content: yamlAfter }]
                        : [];
                }
                const merged = mergeLiveModelYaml({
                    stored: content,
                    before: yamlBefore,
                    after: yamlAfter,
                });
                return merged === content ? [] : [{ name, content: merged }];
            },
        );
    }

    /**
     * Changes fields and explores of a live source and rebuilds its explores,
     * with the same admin check as refreshing fields. A switched-off explore
     * keeps its field edits, so switching it back on restores them.
     */
    async updateLiveSourceFields(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        changes: LiveSourceFieldChange[],
        exploreChanges: LiveSourceExploreChange[] = [],
    ): Promise<LiveSourceFields> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const apiSource = LiveSourceService.getLiveSourceSettings(connection);
        if (changes.length === 0 && exploreChanges.length === 0) {
            return this.readLiveSourceFields(connection, apiSource);
        }
        const [sourceName, state] = await Promise.all([
            this.resolveLiveSourceName(connection, apiSource),
            this.liveSourceModel.getLiveSourceFieldState(connectionUuid),
        ]);
        const models = getLiveSourceModels(apiSource.connector, state);
        const toModel = (
            exploreName: string | undefined,
        ): LiveSourceExplore => {
            const found =
                exploreName === undefined
                    ? models[0]
                    : models.find(
                          ({ name }) =>
                              getLiveExploreName(sourceName, name) ===
                              exploreName,
                      );
            if (!found) {
                throw new ParameterError(
                    `"${exploreName}" isn't an explore of this source.`,
                );
            }
            return found;
        };
        const toKeys = (model: LiveSourceExplore, names: string[]): string[] =>
            names.map((name) => getLiveFieldEditKey(model.editModel, name));
        const knownNames = new Set(
            models.flatMap((model) =>
                toKeys(
                    model,
                    [
                        ...model.definition.dimensions,
                        ...model.definition.metrics,
                    ].map(({ name }) => name),
                ),
            ),
        );
        const requiredNames = new Set(
            models.flatMap((model) =>
                toKeys(model, getRequiredFieldNames(model.definition)),
            ),
        );
        const keyedChanges = changes.map(({ exploreName, ...change }) => ({
            ...change,
            name: getLiveFieldEditKey(
                toModel(exploreName).editModel,
                change.name,
            ),
        }));
        const modelChanges: LiveSourceExploreModelChange[] = exploreChanges.map(
            ({ exploreName, ...change }) => ({
                ...change,
                model: toModel(exploreName).name,
            }),
        );
        const editor: LiveSourceFieldEditor = {
            userUuid: account.user.id,
            userName:
                `${account.user.firstName ?? ''} ${account.user.lastName ?? ''}`.trim(),
            at: new Date().toISOString(),
        };
        const applyEdits = <
            T extends Pick<LiveSourceFieldState, 'fields' | 'explores'>,
        >(
            current: T,
        ): T => ({
            ...current,
            fields: applyLiveSourceFieldChanges({
                current: current.fields,
                changes: keyedChanges,
                knownNames,
                requiredNames,
                editor,
            }),
            explores: applyLiveSourceExploreChanges({
                current: current.explores,
                changes: modelChanges,
                editor,
            }),
        });
        // Model documents alone decide what explores show, so the edits change them too
        const documents =
            await this.projectModelDocumentModel.findDocumentsForLiveSource(
                connectionUuid,
            );
        const render = (fieldState: LiveSourceFieldState) =>
            new Map(
                renderLiveSourceModels({
                    connector: apiSource.connector,
                    sourceName,
                    state: fieldState,
                }).map(({ exploreName, yaml }) => [exploreName, yaml]),
            );
        const documentChanges = LiveSourceService.toLiveDocumentChanges({
            documents,
            before: render(state),
            after: render(applyEdits(state)),
        });
        // Edits, documents and the rebuild commit together, so a failed rebuild never leaves edits its explores lack
        const saveAndRebuild = async (trx: Knex.Transaction) => {
            await this.liveSourceModel.updateLiveSourceEdits(
                connectionUuid,
                applyEdits,
                trx,
            );
            await this.rebuildApiSourceExplores(
                { ...connection, liveSourceName: sourceName },
                apiSource,
                { trx },
            );
        };
        if (documentChanges.length === 0) {
            await this.liveSourceModel.withLiveSourceBuildLock(
                connectionUuid,
                saveAndRebuild,
            );
        } else {
            await this.projectModelDocumentModel.createChangeSet(
                {
                    projectUuid,
                    userUuid: account.user.id,
                    workspaceUuid: null,
                    source: { kind: 'edit' },
                    readVersions: new Map(
                        documents.map(({ name, version }) => [name, version]),
                    ),
                    documents: documentChanges,
                    externalConnectionUuid: connectionUuid,
                },
                saveAndRebuild,
            );
        }
        this.analytics.track({
            event: 'live_source.fields_updated',
            userId: account.user.id,
            properties: {
                organizationId: connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...connectionKindProperties(connection),
                changeCount: changes.length,
                exploreChangeCount: exploreChanges.length,
                switchedOffExploreCount: exploreChanges.filter(
                    ({ inUse }) => inUse === false,
                ).length,
            },
        });
        return this.readLiveSourceFields(connection, apiSource);
    }

    /**
     * The saved charts on one explore of a live source, or on one of its
     * fields, and their dashboards: what switching it off stops. Needs the
     * same access as editing the source's fields.
     */
    async getLiveSourceContentUsage(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        exploreName: string,
        fieldName: string | null,
    ): Promise<LiveSourceContentUsage> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const apiSource = LiveSourceService.getLiveSourceSettings(connection);
        const [sourceName, state] = await Promise.all([
            this.resolveLiveSourceName(connection, apiSource),
            this.liveSourceModel.getLiveSourceFieldState(connectionUuid),
        ]);
        if (
            !LiveSourceService.getLiveSourceExploreNames(
                apiSource.connector,
                sourceName,
                state,
            ).includes(exploreName)
        ) {
            throw new ParameterError(
                `"${exploreName}" isn't an explore of this source.`,
            );
        }
        return this.findLiveContentUsage(
            account,
            projectUuid,
            exploreName,
            fieldName === null
                ? null
                : getItemId({ table: exploreName, name: fieldName }),
        );
    }

    /** The saved charts on an explore, or on one of its fields, and their dashboards, naming only those the caller can open. */
    private async findLiveContentUsage(
        account: RegisteredAccount,
        projectUuid: string,
        exploreName: string,
        fieldId: string | null,
    ): Promise<LiveSourceContentUsage> {
        const content = await this.savedChartModel.getContentOnExplore(
            projectUuid,
            exploreName,
            fieldId,
        );
        // Name only what the editor can open; the rest is counted
        const viewable = new Set(
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                account.user,
                [
                    ...new Set(
                        [...content.charts, ...content.dashboards].map(
                            ({ spaceUuid }) => spaceUuid,
                        ),
                    ),
                ],
            ),
        );
        const split = (items: typeof content.charts) => {
            const shown = items.filter(({ spaceUuid }) =>
                viewable.has(spaceUuid),
            );
            return {
                shown: shown.map(({ uuid, name }) => ({ uuid, name })),
                hiddenCount: items.length - shown.length,
            };
        };
        const charts = split(content.charts);
        const dashboards = split(content.dashboards);
        return {
            charts: charts.shown,
            hiddenChartCount: charts.hiddenCount,
            dashboards: dashboards.shown,
            hiddenDashboardCount: dashboards.hiddenCount,
        };
    }

    private static getLiveSourceSettings(
        connection: ExternalConnection,
    ): ExternalConnectionApiSource {
        if (connection.kind !== 'live_source' || !connection.apiSource) {
            throw new ParameterError(
                `"${connection.name}" is not a live source`,
            );
        }
        return connection.apiSource;
    }

    private async readLiveSourceFields(
        connection: ExternalConnection,
        apiSource: ExternalConnectionApiSource,
    ): Promise<LiveSourceFields> {
        const { externalConnectionUuid, projectUuid } = connection;
        const [sourceName, state] = await Promise.all([
            this.resolveLiveSourceName(connection, apiSource),
            this.liveSourceModel.getLiveSourceFieldState(
                externalConnectionUuid,
            ),
        ]);
        const usedByChartCount =
            await this.savedChartModel.getChartCountForExplores(
                projectUuid,
                LiveSourceService.getLiveSourceExploreNames(
                    apiSource.connector,
                    sourceName,
                    state,
                ),
            );
        const explores = await Promise.all(
            getLiveSourceModels(apiSource.connector, state).map(
                async (model) => {
                    const exploreName = getLiveExploreName(
                        sourceName,
                        model.name,
                    );
                    const { definition } = model;
                    const exploreEdit = getLiveExploreEdit(
                        state.explores,
                        model.name,
                    );
                    const fieldNames = [
                        ...definition.dimensions,
                        ...definition.metrics,
                    ].map(({ name }) => name);
                    const [exploreChartCount, usage] = await Promise.all([
                        this.savedChartModel.getChartCountForExplores(
                            projectUuid,
                            [exploreName],
                        ),
                        this.savedChartModel.getChartCountPerField(
                            projectUuid,
                            fieldNames.map((name) =>
                                getItemId({ table: exploreName, name }),
                            ),
                        ),
                    ]);
                    return {
                        exploreName,
                        label: exploreEdit?.label ?? definition.label,
                        description:
                            exploreEdit?.description ??
                            definition.description ??
                            '',
                        aiHint:
                            exploreEdit?.aiHint ?? definition.aiHint ?? null,
                        inUse: isLiveExploreInUse(
                            state.explores,
                            model.name,
                            model.onByDefault,
                        ),
                        usedByChartCount: exploreChartCount,
                        lastEdit: exploreEdit?.lastEdit ?? null,
                        canEditFields: true,
                        fields: listLiveSourceFields({
                            definition,
                            declaredNames: model.declaredNames,
                            edits: getLiveModelEdits(
                                state.fields,
                                model.editModel,
                            ),
                            usageByFieldName: Object.fromEntries(
                                usage.map(({ fieldId, count }) => [
                                    fieldId.slice(exploreName.length + 1),
                                    count,
                                ]),
                            ),
                        }),
                    };
                },
            ),
        );
        // An integration whose explores all come from extend may have none
        const [first] = explores;
        return {
            exploreName: first?.exploreName ?? '',
            usedByChartCount,
            scannedAt: state.scan?.at ?? state.legacy?.at ?? null,
            fields: first?.fields ?? [],
            explores,
        };
    }

    /**
     * The explore prefix a source already holds. Sources built before prefixes
     * were stored keep their id-based one.
     */
    private async resolveLiveSourceName(
        connection: ExternalConnection,
        apiSource: ExternalConnectionApiSource,
    ): Promise<string> {
        if (connection.liveSourceName) {
            return connection.liveSourceName;
        }
        const { projectUuid, externalConnectionUuid } = connection;
        const legacyName = getLegacyLiveSourceName(
            apiSource.connector,
            externalConnectionUuid,
        );
        const claim = async (candidates: string[]) =>
            (await this.liveSourceModel.claimLiveSourceName(
                projectUuid,
                externalConnectionUuid,
                candidates,
            )) ?? legacyName;
        if (
            await this.projectModel.hasApiSourceExplores(
                projectUuid,
                externalConnectionUuid,
            )
        ) {
            return claim([legacyName]);
        }
        const prefix = getDefaultExplorePrefix(
            apiSource.connector,
            connection.name,
        );
        const unavailable = await this.findUnavailableExplorePrefixes(
            projectUuid,
            apiSource.connector,
            [prefix],
            externalConnectionUuid,
        );
        return claim(
            unavailable.has(prefix) ? [legacyName] : [prefix, legacyName],
        );
    }

    /**
     * The prefixes another source holds, or whose explore names belong to
     * something else.
     */
    private async findUnavailableExplorePrefixes(
        projectUuid: string,
        connector: ApiConnectorType,
        prefixes: string[],
        connectionUuid: string | null,
    ): Promise<Set<string>> {
        const getNames = (prefix: string) =>
            getLiveExploreNames(connector, prefix);
        const [held, taken] = await Promise.all([
            this.liveSourceModel.listHeldLiveSourceNames(
                projectUuid,
                connectionUuid,
            ),
            this.projectModel.findExploreNamesTakenByOthers(
                projectUuid,
                connectionUuid,
                prefixes.flatMap(getNames),
            ),
        ]);
        const takenNames = new Set(taken);
        return new Set(
            prefixes.filter(
                (prefix) =>
                    held.has(prefix) ||
                    getNames(prefix).some((name) => takenNames.has(name)),
            ),
        );
    }

    private async getExplorePrefixCheck(
        projectUuid: string,
        connector: ApiConnectorType,
        prefix: string,
    ): Promise<ExplorePrefixCheck> {
        const error = getExplorePrefixError(prefix);
        if (error) {
            return {
                prefix,
                exploreNames: [],
                error,
                suggestion: null,
                suggestionExploreNames: [],
            };
        }
        const candidates = [
            prefix,
            ...Array.from(
                { length: MAX_EXPLORE_PREFIX_SUGGESTIONS - 1 },
                (_, index) => {
                    const suffix = `_${index + 2}`;
                    return `${prefix.slice(0, EXPLORE_PREFIX_MAX_LENGTH - suffix.length)}${suffix}`;
                },
            ),
        ];
        const unavailable = await this.findUnavailableExplorePrefixes(
            projectUuid,
            connector,
            candidates,
            null,
        );
        const exploreNames = getLiveExploreNames(connector, prefix);
        const suggestion =
            candidates.find((candidate) => !unavailable.has(candidate)) ?? null;
        return unavailable.has(prefix)
            ? {
                  prefix,
                  exploreNames,
                  error: `"${prefix}" is already used by another source or explore in this project`,
                  suggestion,
                  suggestionExploreNames: suggestion
                      ? getLiveExploreNames(connector, suggestion)
                      : [],
              }
            : {
                  prefix,
                  exploreNames,
                  error: null,
                  suggestion: null,
                  suggestionExploreNames: [],
              };
    }

    /** Whether a new source of this integration can use an explore prefix. */
    async checkExplorePrefix(
        account: RegisteredAccount,
        projectUuid: string,
        connector: ApiConnectorType,
        prefix: string,
    ): Promise<ExplorePrefixCheck> {
        await this.assertCanManageLiveSources(account, projectUuid);
        return this.getExplorePrefixCheck(projectUuid, connector, prefix);
    }

    /** The prefix a new live source will get; refuses one it can't use. */
    async resolveNewExplorePrefix(
        projectUuid: string,
        config: CreateExternalConnection,
    ): Promise<string | null> {
        if (!config.apiSource) {
            return null;
        }
        const { connector } = config.apiSource;
        const prefix =
            config.explorePrefix ??
            getDefaultExplorePrefix(connector, config.name);
        const { error, suggestion } = await this.getExplorePrefixCheck(
            projectUuid,
            connector,
            prefix,
        );
        if (!error) {
            return prefix;
        }
        // Without a form to show a clash on, like onboarding, take the free one
        if (config.explorePrefix === undefined && suggestion) {
            return suggestion;
        }
        if (getExplorePrefixError(prefix)) {
            throw new ParameterError(`Invalid explore prefix: ${error}`);
        }
        throw new AlreadyExistsError(
            suggestion ? `${error}. Try "${suggestion}".` : `${error}.`,
        );
    }

    /** A create that lost the prefix to another one started at the same time is undone. */
    async holdExplorePrefix(
        connection: ExternalConnection,
        explorePrefix: string | null,
    ): Promise<ExternalConnection> {
        if (!explorePrefix) {
            return connection;
        }
        const { projectUuid, externalConnectionUuid } = connection;
        const liveSourceName = await this.liveSourceModel.claimLiveSourceName(
            projectUuid,
            externalConnectionUuid,
            [explorePrefix],
        );
        if (liveSourceName !== explorePrefix) {
            await this.externalConnectionModel.softDelete(
                externalConnectionUuid,
            );
            throw new AlreadyExistsError(
                `"${explorePrefix}" was just taken by another source`,
            );
        }
        return { ...connection, liveSourceName };
    }

    private static isSameLiveSourceTarget(
        source: Pick<DeletedLiveSource, 'origin' | 'apiSource'>,
        connection: ExternalConnection,
        apiSource: ExternalConnectionApiSource,
    ): boolean {
        return (
            source.origin === connection.origin &&
            isEqual(source.apiSource, apiSource)
        );
    }

    /** One deleted source per prefix that no active source has taken back. */
    private async listDeletedSourcesToReattach(
        connection: ExternalConnection,
        connector: ApiConnectorType,
    ): Promise<(DeletedLiveSource & { explorePrefix: string })[]> {
        const { projectUuid, organizationUuid } = connection;
        const [deleted, active] = await Promise.all([
            this.liveSourceModel.listDeletedLiveSources(projectUuid),
            this.externalConnectionModel.list(projectUuid, organizationUuid, {
                kind: 'live_source',
            }),
        ]);
        const activeNames = new Set(
            active.flatMap(({ liveSourceName }) =>
                liveSourceName ? [liveSourceName] : [],
            ),
        );
        const withPrefixes = deleted
            .filter((source) => source.apiSource.connector === connector)
            .map((source) => ({
                ...source,
                explorePrefix:
                    source.sourceName ??
                    getLegacyLiveSourceName(
                        connector,
                        source.externalConnectionUuid,
                    ),
            }))
            .filter(({ explorePrefix }) => !activeNames.has(explorePrefix));
        return uniqBy(withPrefixes, 'explorePrefix');
    }

    /** Deleted sources a new source can reattach to, matching targets first. */
    async listReattachableLiveSources(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ReattachableLiveSource[]> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const apiSource = LiveSourceService.getLiveSourceSettings(connection);
        const disabled =
            await this.featureFlagModel.getDisabledLiveIntegrations(
                connection.organizationUuid,
            );
        if (disabled.has(apiSource.connector)) return [];
        const deleted = await this.listDeletedSourcesToReattach(
            connection,
            apiSource.connector,
        );
        const sources = await Promise.all(
            deleted.map(async (source): Promise<ReattachableLiveSource[]> => {
                const exploreNames =
                    LiveSourceService.getLiveSourceExploreNames(
                        apiSource.connector,
                        source.explorePrefix,
                        source,
                    );
                const usedByChartCount =
                    await this.savedChartModel.getChartCountForExplores(
                        projectUuid,
                        exploreNames,
                    );
                // Never named or charted: there is nothing to reattach to
                if (source.sourceName === null && usedByChartCount === 0) {
                    return [];
                }
                return [
                    {
                        externalConnectionUuid: source.externalConnectionUuid,
                        name: source.name,
                        explorePrefix: source.explorePrefix,
                        exploreNames,
                        apiSource: source.apiSource,
                        deletedAt: source.deletedAt,
                        usedByChartCount,
                        isSameTarget: LiveSourceService.isSameLiveSourceTarget(
                            source,
                            connection,
                            apiSource,
                        ),
                    },
                ];
            }),
        );
        return sortBy(sources.flat(), ({ isSameTarget }) => !isSameTarget);
    }

    /**
     * Gives a new source a deleted source's explore prefix and field edits,
     * so the deleted source's charts work again.
     */
    async reattachLiveSource(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        deletedConnectionUuid: string,
    ): Promise<LiveSource> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const apiSource = LiveSourceService.getLiveSourceSettings(connection);
        const { connector } = apiSource;
        await this.assertLiveIntegrationEnabled(
            connection.organizationUuid,
            connector,
        );
        const deleted = (
            await this.listDeletedSourcesToReattach(connection, connector)
        ).find(
            (source) => source.externalConnectionUuid === deletedConnectionUuid,
        );
        if (!deleted) {
            throw new NotFoundError(
                'That deleted live source cannot be reattached',
            );
        }
        const currentPrefix = await this.resolveLiveSourceName(
            connection,
            apiSource,
        );
        const chartCount = await this.savedChartModel.getChartCountForExplores(
            projectUuid,
            LiveSourceService.getLiveSourceExploreNames(
                connector,
                currentPrefix,
                await this.liveSourceModel.getLiveSourceFieldState(
                    connectionUuid,
                ),
            ),
        );
        if (chartCount > 0) {
            throw new ParameterError(
                `"${connection.name}" can't be reattached because saved charts already use it`,
            );
        }
        const { explorePrefix } = deleted;
        const [clash] = await this.projectModel.findExploreNamesTakenByOthers(
            projectUuid,
            connectionUuid,
            LiveSourceService.getLiveSourceExploreNames(
                connector,
                explorePrefix,
                deleted,
            ),
        );
        if (clash) {
            throw new AlreadyExistsError(`Explore "${clash}" already exists`);
        }
        const isReattached = await this.liveSourceModel.reattachLiveSourceName(
            projectUuid,
            connectionUuid,
            explorePrefix,
            deleted.fieldEdits,
            deleted.exploreEdits,
        );
        if (!isReattached) {
            throw new AlreadyExistsError(
                `"${explorePrefix}" is already used by another source`,
            );
        }
        await this.liveSourceModel.restoreLiveSourceDetails(
            connectionUuid,
            deleted,
        );
        const reattached = {
            ...connection,
            liveSourceName: explorePrefix,
        };
        await this.syncApiSourceExploresAfterChange(
            account,
            reattached,
            'useBaseLayer',
        );
        // Its explores take the deleted source's names, so its models move to them
        await this.replaceWithGeneratedLiveModels(account, reattached);
        this.analytics.track({
            event: 'live_source.reattached',
            userId: account.user.id,
            properties: {
                organizationId: connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...connectionKindProperties(connection),
                isSameTarget: LiveSourceService.isSameLiveSourceTarget(
                    deleted,
                    connection,
                    apiSource,
                ),
            },
        });
        return LiveSourceService.asLiveSource(reattached);
    }

    /** Explore sync after a source changes; a failure never undoes the change. */
    async syncApiSourceExploresAfterChange(
        account: RegisteredAccount,
        connection: ExternalConnection,
        onScanError: 'throw' | 'useBaseLayer',
    ): Promise<void> {
        // A disconnected live source gets its explores once it's connected
        if (connection.kind === 'live_source' && !connection.hasSecret) {
            return;
        }
        try {
            await this.syncApiSourceExplores(account, connection, onScanError);
        } catch (error) {
            this.logger.error(
                `Failed to save the explores of live source ${connection.externalConnectionUuid}: ${getErrorMessage(error)}`,
            );
        }
    }

    private getMeteredLiveSource(
        account: RegisteredAccount,
        projectUuid: string,
        connection: ExternalConnection,
        rateLimitDeadlineMs: number,
    ): MeteredLiveSource {
        const { usage, ...source } = this.createLiveSource(
            account,
            connection,
            { isPerQuery: true, rateLimitDeadlineMs },
        );
        return {
            ...source,
            cache: {
                // Every integration signs in with one credential for the
                // whole source today. Per-viewer sign-in (SPK-3093) must
                // scope to the viewer instead.
                scope: { kind: 'source' },
                ttlSeconds: getLiveSourceCacheTtlSeconds(
                    source.settings.connector,
                    connection.cacheTtlSeconds,
                ),
                purgedAt: connection.cachePurgedAt ?? null,
            },
            usage: () => ({ ...usage }),
            logCall: async (call) => {
                try {
                    await this.liveSourceModel.insertApiSourceCall({
                        external_connection_uuid:
                            connection.externalConnectionUuid,
                        project_uuid: projectUuid,
                        user_uuid: account.user.id,
                        context: call.context,
                        query_uuid: call.queryUuid,
                        query: call.query,
                        row_limit: call.rowLimit,
                        outcome: call.outcome,
                        error_message: call.errorMessage,
                        provider_status: usage.providerStatus,
                        api_calls: usage.apiCalls,
                        duration_ms: call.durationMs,
                        row_count: call.rowCount,
                        column_count: call.columnCount,
                        truncated: call.truncated,
                        response_bytes: usage.responseBytes,
                        cache_hit: call.cacheHit,
                    });
                } catch (error) {
                    this.logger.error(
                        `Failed to log api query ${call.queryUuid} for connection ${connection.externalConnectionUuid}: ${getErrorMessage(error)}`,
                    );
                }
                // The query text stays out of analytics; it can hold filter values.
                const { errorCode } = call;
                this.analytics.trackAccount(account, {
                    event: 'live_source.query_finished',
                    properties: {
                        organizationId: connection.organizationUuid,
                        projectId: projectUuid,
                        externalConnectionUuid:
                            connection.externalConnectionUuid,
                        integration: connection.apiSource?.connector ?? null,
                        context: call.context,
                        outcome: call.outcome,
                        errorOrigin: errorCode
                            ? getLiveSourceErrorOrigin(errorCode)
                            : null,
                        errorCode,
                        cacheHit: call.cacheHit,
                        apiCalls: usage.apiCalls,
                        providerStatus: usage.providerStatus,
                        durationMs: call.durationMs,
                        rowCount: call.rowCount,
                        columnCount: call.columnCount,
                        truncated: call.truncated,
                        responseBytes: usage.responseBytes,
                    },
                });
            },
        };
    }

    /** Queues a schema scan for a PostHog source; a failure to queue never fails the save. */
    async scheduleApiSourceSchemaScan(
        account: RegisteredAccount,
        connection: ExternalConnection,
    ): Promise<void> {
        if (connection.apiSource?.connector !== ApiConnectorType.POSTHOG) {
            return;
        }
        try {
            await this.liveSourceModel.setApiSourceSchema(
                connection.externalConnectionUuid,
                { status: 'pending', requestedAt: new Date() },
            );
            await this.schedulerClient.scanApiSourceSchema({
                organizationUuid: connection.organizationUuid,
                projectUuid: connection.projectUuid,
                userUuid: account.user.id,
                externalConnectionUuid: connection.externalConnectionUuid,
            });
        } catch (error) {
            this.logger.error(
                `Failed to queue a schema scan for connection ${connection.externalConnectionUuid}: ${getErrorMessage(error)}`,
            );
            await this.liveSourceModel
                .setApiSourceSchema(connection.externalConnectionUuid, {
                    status: 'failed',
                    scannedAt: new Date(),
                    error: 'The schema scan could not be queued',
                })
                .catch(() => undefined);
        }
    }

    /** Runs a queued schema scan and stores what it found, or why it failed. */
    async scanApiSourceSchema(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ApiSourceSchemaScan> {
        let scan: ApiSourceSchemaScan;
        try {
            // A scan is part of managing the source, not querying it.
            const connection = await this.getOwnedConnection(
                account,
                projectUuid,
                connectionUuid,
            );
            scan = await scanPostHogSchema(async (args) =>
                runLiveRequest(
                    this.getMeteredLiveSource(
                        account,
                        projectUuid,
                        connection,
                        LIVE_RATE_LIMIT_DEADLINES_MS.background,
                    ),
                    args,
                ),
            );
        } catch (error) {
            scan = toFailedScan(error);
        }
        await this.liveSourceModel.setApiSourceSchema(connectionUuid, scan);
        return scan;
    }

    async getApiSourceSchema(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ApiSourceSchemaScan | null> {
        await this.getViewableConnection(account, projectUuid, connectionUuid);
        const scans = await this.liveSourceModel.getApiSourceSchemas([
            connectionUuid,
        ]);
        return scans.get(connectionUuid) ?? null;
    }

    /** Lightdash's calls against the live source's rate limits, now. */
    async getApiSourceRateLimitUsage(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ExternalConnectionRateLimitUsage> {
        const connection = await this.getViewableConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        if (!connection.apiSource) {
            throw new ParameterError('Rate limits apply only to live sources');
        }
        const target = LiveSourceService.getRateLimitTarget(
            connection,
            connection.apiSource,
        );
        const snapshot = await this.liveSourceModel.getApiSourceRateUsage(
            target.limitKey,
        );
        return toRateLimitUsage({
            integrationLabel: target.label,
            rateLimits: target.rateLimits,
            declared: LiveSourceService.getDeclaredRateLimits(
                connection.apiSource,
            ),
            adminRateLimits: connection.adminRateLimits ?? null,
            snapshot,
        });
    }

    /** Live sources the account may query, each with its last schema scan. */
    async listApiSourceConnectionsWithSchema(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<
        { connection: ExternalConnection; scan: ApiSourceSchemaScan | null }[]
    > {
        const connections = await this.listApiSourceConnections(
            account,
            projectUuid,
        );
        const scans = await this.liveSourceModel.getApiSourceSchemas(
            connections.map(
                ({ externalConnectionUuid }) => externalConnectionUuid,
            ),
        );
        return connections.map((connection) => ({
            connection,
            scan: scans.get(connection.externalConnectionUuid) ?? null,
        }));
    }

    async listApiSourceSchemaTables(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<QuerySourceSchemaTable[]> {
        const sources = await this.listApiSourceConnectionsWithSchema(
            account,
            projectUuid,
        );
        return sources.flatMap(({ connection, scan }) =>
            scan?.status === 'ready' &&
            connection.apiSource?.connector === ApiConnectorType.POSTHOG
                ? [
                      toPostHogSchemaTable(
                          {
                              connectionUuid: connection.externalConnectionUuid,
                              name: connection.name,
                          },
                          scan,
                      ),
                  ]
                : [],
        );
    }

    /** The integration's own limits for a source, before any admin's. */
    private static getDeclaredRateLimits(
        apiSource: ExternalConnectionApiSource,
    ): LiveRateLimits {
        const { concurrentCalls, callsPerSecond, buckets, note, cardNote } =
            getLiveLimits(getLiveIntegration(apiSource.connector), apiSource);
        return { concurrentCalls, callsPerSecond, buckets, note, cardNote };
    }

    /** What the rate-limit gate limits for a live source: the lower of the integration's limits and the admin's. */
    private static getRateLimitTarget(
        connection: Pick<
            ExternalConnection,
            'externalConnectionUuid' | 'timeoutMs' | 'adminRateLimits'
        >,
        apiSource: ExternalConnectionApiSource,
    ): RateLimitTarget {
        return {
            limitKey: connection.externalConnectionUuid,
            integration: apiSource.connector,
            label: getLiveIntegration(apiSource.connector).label,
            ...applyAdminRateLimits(
                LiveSourceService.getDeclaredRateLimits(apiSource),
                connection.adminRateLimits ?? null,
            ),
            timeoutMs: connection.timeoutMs,
        };
    }

    /** Logs and tracks a limit as it fills, once rather than per refused call. */
    private trackReachedRateLimit(
        account: Account,
        connection: ExternalConnection,
        { bucket, isSetByAdmin }: ReachedRateLimit,
    ): void {
        const integration = connection.apiSource?.connector ?? null;
        this.logger.warn(
            `Live source ${connection.externalConnectionUuid} reached its rate limit: integration=${integration} limit=${bucket.capacity} window="${bucket.label}" setByAdmin=${isSetByAdmin}`,
        );
        this.analytics.trackAccount(account, {
            event: 'live_source.rate_limit_reached',
            properties: {
                organizationId: connection.organizationUuid,
                projectId: connection.projectUuid,
                externalConnectionUuid: connection.externalConnectionUuid,
                integration,
                bucket: bucket.id,
                windowMs: bucket.windowMs,
                limit: bucket.capacity,
                isSetByAdmin,
            },
        });
    }

    /**
     * What a live source may send: its integration's rules for its settings
     * and the explores its last Refresh stored, so each one's own paths are
     * allowed.
     */
    async getLiveAccessRules(
        connection: ExternalConnection,
    ): Promise<LiveAccessRule[]> {
        const { apiSource, externalConnectionUuid } = connection;
        if (!apiSource) return [];
        const integration = getLiveIntegration(apiSource.connector);
        // A connection tested before it is saved hasn't been refreshed yet
        const state =
            externalConnectionUuid === UNSAVED_CONNECTION_UUID
                ? { scan: null }
                : await this.liveSourceModel.getLiveSourceFieldState(
                      externalConnectionUuid,
                  );
        return integration.connection.access(apiSource, [
            ...integration.model.explores,
            ...getLiveExtension(apiSource.connector, state).explores,
        ]).rules;
    }

    /**
     * The source's integration with calls over the guarded fetch. A
     * per-query source refuses to make more calls than one query may.
     */
    private createLiveSource(
        account: RegisteredAccount,
        storedConnection: ExternalConnection,
        {
            isPerQuery,
            rateLimitDeadlineMs,
        }: { isPerQuery: boolean; rateLimitDeadlineMs: number },
    ): Pick<
        MeteredLiveSource,
        'integration' | 'settings' | 'runtime' | 'cancel'
    > & {
        usage: LiveCallUsage;
    } {
        const cancellation = new AbortController();
        const { apiSource } = storedConnection;
        if (storedConnection.kind !== 'live_source' || !apiSource) {
            throw new ParameterError(
                `"${storedConnection.name}" is not a live source`,
            );
        }
        // Live source access rules come from the integration, so sources
        // saved before a rule changed get the current rules.
        const connection = withApiSourceAccessRules(storedConnection);
        let callsThisQuery = 0;
        const integration = getLiveIntegration(apiSource.connector);
        const { label } = integration;
        const limits = getLiveLimits(integration);
        // Read once per source, on its first call
        let accessRules: Promise<LiveAccessRule[]> | undefined;
        const usage: LiveCallUsage = {
            apiCalls: 0,
            responseBytes: 0,
            providerStatus: null,
        };
        const sendOnce: LiveTransport = async (request) => {
            const secret =
                await this.externalConnectionModel.getDecryptedSecret(
                    connection.externalConnectionUuid,
                );
            usage.apiCalls += 1;
            try {
                const { response, responseBytes } =
                    await this.connectionFetcher.executeExternalFetch(
                        connection,
                        secret,
                        {
                            method: request.method,
                            path: request.path,
                            query: request.query,
                            rawQuery: request.rawQuery,
                            body: request.body,
                        },
                        {
                            account,
                            appUuid: null,
                            liveAccessRules: await (accessRules ??=
                                this.getLiveAccessRules(connection)),
                            maxTimeoutMs: SECURE_FETCH_HARD_MAX_TIMEOUT_MS,
                        },
                    );
                usage.responseBytes += responseBytes;
                usage.providerStatus = response.status;
                return {
                    status: response.status,
                    headers: response.headers,
                    body: response.body,
                };
            } catch (error) {
                if (error instanceof SecureFetchError) {
                    if (error.reason === 'timeout') {
                        throw new TimeoutError(
                            `Live source "${connection.name}" did not respond within ${
                                getSecureFetchTimeoutMs({
                                    timeoutMs: connection.timeoutMs,
                                    maxTimeoutMs:
                                        SECURE_FETCH_HARD_MAX_TIMEOUT_MS,
                                }) / 1000
                            } seconds`,
                        );
                    }
                    throw new ParameterError(
                        `Request to live source "${connection.name}" was blocked (${error.reason})`,
                    );
                }
                throw error;
            }
        };
        const send: LiveTransport = async (request) => {
            callsThisQuery += 1;
            if (isPerQuery && callsThisQuery > limits.callsPerQuery) {
                throw refuseLiveQuery(
                    'live_source.refused.call_budget',
                    `This query needs more than ${limits.callsPerQuery} ${label} API calls. Narrow it with filters or a shorter time range.`,
                );
            }
            return this.apiSourceCallLimiter.run(
                getCallTarget(
                    LiveSourceService.getRateLimitTarget(connection, apiSource),
                    request.path,
                ),
                () => {
                    // A call that waited for the rate limit is not sent
                    // once its query is cancelled
                    assertLiveQueryRunning(cancellation.signal);
                    return sendOnce(request);
                },
                {
                    deadlineMs: rateLimitDeadlineMs,
                    onLimitReached: (reached) =>
                        this.trackReachedRateLimit(
                            account,
                            connection,
                            reached,
                        ),
                    // Retried here, so a paged read keeps the pages it has
                    readRateLimit: (response) =>
                        readLiveRateLimit(
                            integration,
                            apiSource,
                            response,
                            new Date(),
                        ),
                },
            );
        };
        return {
            integration,
            settings: apiSource,
            runtime: createLiveRuntime(
                integration,
                apiSource,
                send,
                cancellation.signal,
            ),
            usage,
            cancel: () => cancellation.abort(),
        };
    }

    private static isPostHogRegion(region: string): region is PostHogRegion {
        return Object.hasOwn(POSTHOG_REGION_ORIGINS, region);
    }

    private getGoogleClient(): {
        clientId: string;
        clientSecret: string;
    } | null {
        return getGoogleOAuthClient(this.lightdashConfig);
    }

    private getOAuthClientSecret(clientId: string): string | null {
        return getOAuthClientSecret(this.lightdashConfig, clientId);
    }

    getPostHogClientMetadata(): Record<string, unknown> | null {
        if (!this.lightdashConfig.liveSources.posthog.oauthClientId)
            return null;
        return getPostHogClientMetadata(this.lightdashConfig.siteUrl);
    }

    /** Where the sign-in callback lands, with its outcome for that page to show. */
    getLiveSourcesUrl(
        projectUuid: string,
        result:
            | { connectionUuid: string }
            | { error: string }
            | { pickGoogleSource: true },
        returnTo: LiveSourceReturnTo = 'settings',
    ): string {
        const url = new URL(
            returnTo === 'onboarding'
                ? `/onboarding/tools/${projectUuid}`
                : `/projects/${projectUuid}/semantic-layer/kinds/live`,
            this.lightdashConfig.siteUrl,
        );
        if ('error' in result) {
            url.searchParams.set('signInError', result.error);
        } else if ('pickGoogleSource' in result) {
            url.searchParams.set('pickGoogleSource', 'true');
        } else {
            url.searchParams.set('connected', result.connectionUuid);
        }
        return url.href;
    }

    /** Refuses a PostHog reconnect that would point the source at another region or project. */
    private static assertSamePostHogSource(
        existing: ExternalConnection,
        granted: { origin: string; projectId: string | null },
    ): void {
        if (existing.apiSource?.connector !== ApiConnectorType.POSTHOG) {
            throw new ParameterError(
                `Live source "${existing.name}" does not use PostHog`,
            );
        }
        if (existing.origin !== granted.origin) {
            const region = Object.entries(POSTHOG_REGION_ORIGINS).find(
                ([, origin]) => origin === existing.origin,
            )?.[0];
            throw new ParameterError(
                `Pick the ${region?.toUpperCase() ?? existing.origin} PostHog region to reconnect "${existing.name}"`,
            );
        }
        const { projectId } = existing.apiSource;
        if (granted.projectId !== null && granted.projectId !== projectId) {
            throw new ParameterError(
                `Pick project ${projectId} in PostHog to reconnect "${existing.name}"`,
            );
        }
    }

    /** Starts the PostHog sign-in that creates a source, or reconnects one. */
    async startPostHogOAuth(
        account: RegisteredAccount,
        projectUuid: string,
        request: {
            region: string;
            name: string;
            explorePrefix?: string;
            connectionUuid: string | null;
        },
    ): Promise<{
        authorizeUrl: string;
        state: string;
        session: PostHogOAuthSession;
    }> {
        const { oauthClientId } = this.lightdashConfig.liveSources.posthog;
        if (!oauthClientId) {
            throw new MissingConfigError(
                'Signing in to PostHog is not configured on this server',
            );
        }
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
            'live_source',
        );
        await this.assertLiveIntegrationEnabled(
            organizationUuid,
            ApiConnectorType.POSTHOG,
        );
        const { region, connectionUuid, explorePrefix } = request;
        if (!LiveSourceService.isPostHogRegion(region)) {
            throw new ParameterError('Pick the US or EU PostHog region');
        }
        const name = request.name.trim();
        if (!name) {
            throw new ParameterError('Name is required');
        }
        if (connectionUuid) {
            const existing = await this.getOwnedConnection(
                account,
                projectUuid,
                connectionUuid,
            );
            LiveSourceService.assertSamePostHogSource(existing, {
                origin: POSTHOG_REGION_ORIGINS[region],
                projectId: null,
            });
        }

        const state = randomBytes(24).toString('base64url');
        const codeVerifier = randomBytes(32).toString('base64url');
        const redirectUri = getPostHogOAuthRedirectUri(
            this.lightdashConfig.siteUrl,
        );
        return {
            authorizeUrl: buildPostHogAuthorizeUrl({
                origin: POSTHOG_REGION_ORIGINS[region],
                clientId: oauthClientId,
                redirectUri,
                state,
                codeChallenge: createHash('sha256')
                    .update(codeVerifier)
                    .digest('base64url'),
            }),
            state,
            session: {
                projectUuid,
                region,
                name,
                explorePrefix,
                connectionUuid,
                clientId: oauthClientId,
                redirectUri,
                codeVerifier,
            },
        };
    }

    /** Exchanges the sign-in code and stores the tokens on a new or reconnected source. */
    async completePostHogOAuth(
        account: RegisteredAccount,
        session: PostHogOAuthSession,
        code: string,
    ): Promise<ExternalConnection> {
        const { projectUuid } = session;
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
            'live_source',
        );

        const origin = POSTHOG_REGION_ORIGINS[session.region];
        const client: OAuthAuthorizationCodeClientConfig = {
            tokenUrl: getPostHogOAuthEndpoints(origin).tokenUrl,
            clientId: session.clientId,
            clientSecret: this.getOAuthClientSecret(session.clientId),
        };
        let grant: Awaited<
            ReturnType<OAuthAuthorizationCodeTokenClient['exchangeCode']>
        >;
        try {
            grant = await this.oauthAuthorizationCodeTokenClient.exchangeCode(
                client,
                {
                    code,
                    redirectUri: session.redirectUri,
                    codeVerifier: session.codeVerifier,
                },
            );
        } catch (error) {
            this.logger.warn(
                `PostHog sign-in failed: ${getErrorMessage(error)}`,
            );
            throw new WarehouseConnectionError(
                'PostHog did not accept the sign-in. Try connecting again.',
            );
        }
        const projectId = getPostHogGrantedProjectId(grant.response);
        if (!projectId) {
            throw new ParameterError(
                'Pick a single PostHog project when signing in',
            );
        }
        // Reconnect only refreshes the sign-in; another project is another source
        if (session.connectionUuid) {
            const existing = await this.getOwnedConnection(
                account,
                projectUuid,
                session.connectionUuid,
            );
            LiveSourceService.assertSamePostHogSource(existing, {
                origin,
                projectId,
            });
        }

        const config = withApiSourceAccessRules<CreateExternalConnection>({
            name: session.name,
            ...(session.explorePrefix
                ? { explorePrefix: session.explorePrefix }
                : {}),
            type: 'oauth_authorization_code',
            origin,
            secret: serializeStoredOAuthTokens(grant.tokens),
            apiSource: { connector: ApiConnectorType.POSTHOG, projectId },
            oauthTokenUrl: client.tokenUrl,
            oauthClientId: client.clientId,
            oauthClientAuthMethod: null,
            oauthScopes: null,
            apiKeyName: null,
            apiKeyLocation: null,
            allowedPathPrefixes: [],
            allowedMethods: [],
            allowedContentTypes: [],
            allowBrowserImages: false,
            allowDataAppBuilderLinking: false,
            forwardUserIdentity: false,
            instructions: null,
        });
        return this.saveSignedInConnection(account, {
            projectUuid,
            organizationUuid,
            connectionUuid: session.connectionUuid,
            config,
        });
    }

    /** Creates a signed-in source, or replaces the sign-in of the one being reconnected. */
    private async saveSignedInConnection(
        account: RegisteredAccount,
        {
            projectUuid,
            organizationUuid,
            connectionUuid,
            config,
            targetLabel,
        }: {
            projectUuid: string;
            organizationUuid: string;
            connectionUuid: string | null;
            config: CreateExternalConnection;
            targetLabel?: string;
        },
    ): Promise<ExternalConnection> {
        validateExternalConnectionConfig(config, true);
        validateApiSourceConnection(config);
        if (config.apiSource) {
            await this.assertLiveIntegrationEnabled(
                organizationUuid,
                config.apiSource.connector,
            );
        }

        if (connectionUuid) {
            const existing = await this.getOwnedConnection(
                account,
                projectUuid,
                connectionUuid,
            );
            const updated = await this.externalConnectionModel.update(
                existing.externalConnectionUuid,
                account.user.id,
                config,
            );
            await this.purgeAfterCredentialChange(
                existing.externalConnectionUuid,
            );
            this.trackLiveSourceLifecycle(account, 'updated', updated);
            if (targetLabel) {
                await this.liveSourceModel.saveLiveSourceTargetLabel(
                    existing.externalConnectionUuid,
                    targetLabel,
                );
            }
            await this.scheduleApiSourceSchemaScan(account, updated);
            await this.syncApiSourceExploresAfterChange(
                account,
                updated,
                'throw',
            );
            return updated;
        }

        const explorePrefix = await this.resolveNewExplorePrefix(
            projectUuid,
            config,
        );
        const connection = await this.holdExplorePrefix(
            await this.externalConnectionModel.create(
                projectUuid,
                organizationUuid,
                account.user.id,
                config,
            ),
            explorePrefix,
        );
        this.trackLiveSourceLifecycle(account, 'created', connection);
        if (targetLabel) {
            await this.liveSourceModel.saveLiveSourceTargetLabel(
                connection.externalConnectionUuid,
                targetLabel,
            );
        }
        await this.scheduleApiSourceSchemaScan(account, connection);
        await this.syncApiSourceExploresAfterChange(
            account,
            connection,
            'useBaseLayer',
        );
        return connection;
    }

    private async assertCanManageLiveSources(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<string> {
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
            'live_source',
        );
        return organizationUuid;
    }

    private readonly requestGoogleApi = async (
        url: string,
        accessToken: string,
        request: { method: 'GET' } | { method: 'POST'; body: string },
        headers: Record<string, string>,
    ) => {
        const response = await secureFetch(url, {
            ...request,
            headers: { ...headers, Authorization: `Bearer ${accessToken}` },
            timeoutMs: GOOGLE_API_TIMEOUT_MS,
            maxResponseBytes: GOOGLE_API_RESPONSE_MAX_BYTES,
            allowedContentTypes: ['application/json'],
            allowedPrivateHostCidrs: this.allowedPrivateHostCidrs,
        });
        let body: unknown = null;
        try {
            body = JSON.parse(response.bodyText);
        } catch {
            body = null;
        }
        return { status: response.status, body };
    };

    private readonly googleApi: GoogleApi = {
        get: (url, accessToken) =>
            this.requestGoogleApi(url, accessToken, { method: 'GET' }, {}),
        post: (url, accessToken, body, headers) =>
            this.requestGoogleApi(
                url,
                accessToken,
                { method: 'POST', body: JSON.stringify(body) },
                { ...headers, 'Content-Type': 'application/json' },
            ),
    };

    private static assertSameLinkedInAdsSource(
        existing: ExternalConnection,
        adAccountId: string,
    ) {
        if (
            existing.apiSource?.connector !== ApiConnectorType.LINKEDIN_ADS ||
            existing.apiSource.adAccountId !== adAccountId
        ) {
            throw new ParameterError(
                `Live source "${existing.name}" reads a different LinkedIn ad account`,
            );
        }
    }

    /** Starts the LinkedIn sign-in that creates a source, or reconnects one. */
    async startLinkedInAdsOAuth(
        account: RegisteredAccount,
        projectUuid: string,
        request: {
            name: string;
            explorePrefix?: string;
            adAccountId: string;
            connectionUuid: string | null;
        },
    ): Promise<{
        authorizeUrl: string;
        state: string;
        session: LinkedInAdsOAuthSession;
    }> {
        const { oauthClientId, oauthClientSecret } =
            this.lightdashConfig.liveSources.linkedinAds;
        if (!oauthClientId || !oauthClientSecret) {
            throw new MissingConfigError(
                'Signing in to LinkedIn is not configured on this server',
            );
        }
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
            'live_source',
        );
        await this.assertLiveIntegrationEnabled(
            organizationUuid,
            ApiConnectorType.LINKEDIN_ADS,
        );
        const name = request.name.trim();
        if (!name) {
            throw new ParameterError('Name is required');
        }
        const adAccountId = request.adAccountId.trim();
        if (!LINKEDIN_AD_ACCOUNT_ID.test(adAccountId)) {
            throw new ParameterError(
                'The LinkedIn ad account ID must be a number',
            );
        }
        const { connectionUuid } = request;
        if (connectionUuid) {
            LiveSourceService.assertSameLinkedInAdsSource(
                await this.getOwnedConnection(
                    account,
                    projectUuid,
                    connectionUuid,
                ),
                adAccountId,
            );
        }

        const state = randomBytes(24).toString('base64url');
        const redirectUri = getLinkedInAdsOAuthRedirectUri(
            this.lightdashConfig.siteUrl,
        );
        return {
            authorizeUrl: buildLinkedInAdsAuthorizeUrl({
                clientId: oauthClientId,
                redirectUri,
                state,
            }),
            state,
            session: {
                projectUuid,
                name,
                explorePrefix: request.explorePrefix,
                adAccountId,
                connectionUuid,
                clientId: oauthClientId,
                redirectUri,
            },
        };
    }

    /** Refuses a sign-in that can't read the ad account the admin named. */
    private async assertCanReadLinkedInAdAccount(
        adAccountId: string,
        accessToken: string,
    ) {
        const response = await secureFetch(
            `${LINKEDIN_ADS_ORIGIN}${getLinkedInAdsAccountPath(adAccountId)}`,
            {
                method: 'GET',
                headers: {
                    ...LINKEDIN_ADS_REQUEST_HEADERS,
                    Authorization: `Bearer ${accessToken}`,
                },
                timeoutMs: LINKEDIN_ACCOUNT_CHECK_TIMEOUT_MS,
                maxResponseBytes: LINKEDIN_ACCOUNT_CHECK_MAX_BYTES,
                allowedContentTypes: ['application/json'],
                allowedPrivateHostCidrs: this.allowedPrivateHostCidrs,
            },
        );
        if (response.status < 200 || response.status >= 300) {
            this.logger.warn(
                `LinkedIn ad account check returned ${response.status}`,
            );
            throw new WarehouseConnectionError(
                `This LinkedIn member can't read ad account ${adAccountId}. Check the ID in Campaign Manager and that the member has a role on the account.`,
            );
        }
    }

    /** Exchanges the sign-in code and stores the tokens on a new or reconnected source. */
    async completeLinkedInAdsOAuth(
        account: RegisteredAccount,
        session: LinkedInAdsOAuthSession,
        code: string,
    ): Promise<ExternalConnection> {
        const { projectUuid, adAccountId } = session;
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
            'live_source',
        );

        const client: OAuthAuthorizationCodeClientConfig = {
            tokenUrl: LINKEDIN_ADS_TOKEN_URL,
            clientId: session.clientId,
            clientSecret: this.getOAuthClientSecret(session.clientId),
        };
        let grant: Awaited<
            ReturnType<OAuthAuthorizationCodeTokenClient['exchangeCode']>
        >;
        try {
            grant = await this.oauthAuthorizationCodeTokenClient.exchangeCode(
                client,
                { code, redirectUri: session.redirectUri },
            );
        } catch (error) {
            this.logger.warn(
                `LinkedIn sign-in failed: ${getErrorMessage(error)}`,
            );
            throw new WarehouseConnectionError(
                'LinkedIn did not accept the sign-in. Try connecting again.',
            );
        }
        await this.assertCanReadLinkedInAdAccount(
            adAccountId,
            grant.tokens.accessToken,
        );

        const config = withApiSourceAccessRules<CreateExternalConnection>({
            name: session.name,
            ...(session.explorePrefix
                ? { explorePrefix: session.explorePrefix }
                : {}),
            type: 'oauth_authorization_code',
            origin: LINKEDIN_ADS_ORIGIN,
            secret: serializeStoredOAuthTokens(grant.tokens),
            apiSource: {
                connector: ApiConnectorType.LINKEDIN_ADS,
                adAccountId,
            },
            oauthTokenUrl: client.tokenUrl,
            oauthClientId: client.clientId,
            oauthClientAuthMethod: null,
            oauthScopes: null,
            apiKeyName: null,
            apiKeyLocation: null,
            allowedPathPrefixes: [],
            allowedMethods: [],
            allowedContentTypes: [],
            allowBrowserImages: false,
            allowDataAppBuilderLinking: false,
            forwardUserIdentity: false,
            instructions: null,
        });
        return this.saveSignedInConnection(account, {
            projectUuid,
            organizationUuid,
            connectionUuid: session.connectionUuid,
            config,
        });
    }

    /** Refuses a Salesforce reconnect of another kind of source or to another org. */
    private static assertSameSalesforceSource(
        existing: ExternalConnection,
        granted: { origin: string | null },
    ) {
        if (existing.apiSource?.connector !== ApiConnectorType.SALESFORCE) {
            throw new ParameterError(
                `Live source "${existing.name}" isn't a Salesforce source`,
            );
        }
        if (granted.origin !== null && existing.origin !== granted.origin) {
            throw new ParameterError(
                `Sign in to the same Salesforce org to reconnect "${existing.name}" (${existing.origin})`,
            );
        }
    }

    /** Starts the Salesforce sign-in that creates a source, or reconnects one. */
    async startSalesforceOAuth(
        account: RegisteredAccount,
        projectUuid: string,
        request: {
            name: string;
            explorePrefix?: string;
            connectionUuid: string | null;
            /** Ignored on reconnect, which keeps the source's own login host. */
            environment?: string;
        },
    ): Promise<{
        authorizeUrl: string;
        state: string;
        session: SalesforceOAuthSession;
    }> {
        const { oauthClientId, oauthClientSecret } =
            this.lightdashConfig.liveSources.salesforce;
        if (!oauthClientId || !oauthClientSecret) {
            throw new MissingConfigError(
                'Signing in to Salesforce is not configured on this server. Set SALESFORCE_OAUTH_CLIENT_ID and SALESFORCE_OAUTH_CLIENT_SECRET.',
            );
        }
        await this.assertLiveIntegrationEnabled(
            await this.assertCanManageLiveSources(account, projectUuid),
            ApiConnectorType.SALESFORCE,
        );
        const name = request.name.trim();
        if (!name) {
            throw new ParameterError('Name is required');
        }
        const { connectionUuid } = request;
        let environment: SalesforceEnvironment;
        // Set by the first sign-in; a source created from a file has none yet
        let signedInEnvironment: SalesforceEnvironment | null = null;
        if (connectionUuid) {
            const existing = await this.getOwnedConnection(
                account,
                projectUuid,
                connectionUuid,
            );
            LiveSourceService.assertSameSalesforceSource(existing, {
                origin: null,
            });
            signedInEnvironment = getSalesforceEnvironment(
                existing.oauthTokenUrl ?? null,
            );
        }
        if (signedInEnvironment) {
            environment = signedInEnvironment;
        } else if (request.environment === undefined) {
            environment = 'production';
        } else if (isSalesforceEnvironment(request.environment)) {
            environment = request.environment;
        } else {
            throw new ParameterError(
                'Salesforce environment must be production or sandbox',
            );
        }

        const state = randomBytes(24).toString('base64url');
        const codeVerifier = randomBytes(32).toString('base64url');
        const redirectUri = getSalesforceOAuthRedirectUri(
            this.lightdashConfig.siteUrl,
        );
        return {
            authorizeUrl: buildSalesforceAuthorizeUrl({
                clientId: oauthClientId,
                redirectUri,
                state,
                codeChallenge: createHash('sha256')
                    .update(codeVerifier)
                    .digest('base64url'),
                environment,
            }),
            state,
            session: {
                projectUuid,
                name,
                explorePrefix: request.explorePrefix,
                connectionUuid,
                clientId: oauthClientId,
                redirectUri,
                codeVerifier,
                environment,
            },
        };
    }

    /** Whether the signed-in user can read an object's describe. */
    private async canReadSalesforceObject(
        instanceOrigin: string,
        object: SalesforceObject,
        accessToken: string,
    ): Promise<boolean> {
        const response = await secureFetch(
            `${instanceOrigin}${getSalesforceDescribePath(object)}`,
            {
                method: 'GET',
                headers: { Authorization: `Bearer ${accessToken}` },
                timeoutMs: SALESFORCE_OBJECT_CHECK_TIMEOUT_MS,
                maxResponseBytes: SALESFORCE_OBJECT_CHECK_MAX_BYTES,
                allowedContentTypes: ['application/json'],
                allowedPrivateHostCidrs: this.allowedPrivateHostCidrs,
            },
        );
        if (response.status < 200 || response.status >= 300) {
            this.logger.warn(
                `Salesforce ${object} check returned ${response.status}`,
            );
            return false;
        }
        return true;
    }

    /** Refuses a sign-in whose user can read none of the objects a source reads. */
    private async assertCanReadSalesforceObjects(
        instanceOrigin: string,
        accessToken: string,
    ) {
        const readable = await Promise.all(
            SALESFORCE_OBJECTS.map((object) =>
                this.canReadSalesforceObject(
                    instanceOrigin,
                    object,
                    accessToken,
                ),
            ),
        );
        if (!readable.some(Boolean)) {
            throw new WarehouseConnectionError(
                `This Salesforce user can't read ${SALESFORCE_OBJECTS.join(
                    ', ',
                )}. Sign in with a user who has the "API Enabled" permission and read access to them.`,
            );
        }
    }

    /** Exchanges the sign-in code and stores the tokens on a new or reconnected source. */
    async completeSalesforceOAuth(
        account: RegisteredAccount,
        session: SalesforceOAuthSession,
        code: string,
    ): Promise<ExternalConnection> {
        const { projectUuid } = session;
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
            'live_source',
        );

        const client: OAuthAuthorizationCodeClientConfig = {
            // Sessions started before this field existed have none: production
            tokenUrl: getSalesforceTokenUrl(
                session.environment ?? 'production',
            ),
            clientId: session.clientId,
            clientSecret: this.getOAuthClientSecret(session.clientId),
        };
        let grant: Awaited<
            ReturnType<OAuthAuthorizationCodeTokenClient['exchangeCode']>
        >;
        try {
            grant = await this.oauthAuthorizationCodeTokenClient.exchangeCode(
                client,
                {
                    code,
                    redirectUri: session.redirectUri,
                    codeVerifier: session.codeVerifier,
                },
            );
        } catch (error) {
            this.logger.warn(
                `Salesforce sign-in failed: ${getErrorMessage(error)}`,
            );
            throw new WarehouseConnectionError(
                'Salesforce did not accept the sign-in. Try connecting again.',
            );
        }
        // The org's own API host comes with the token, and every call goes there
        const instanceUrl = grant.response.instance_url;
        const origin =
            typeof instanceUrl === 'string'
                ? instanceUrl.replace(/\/+$/, '').toLowerCase()
                : '';
        if (!isSalesforceInstanceOrigin(origin)) {
            throw new WarehouseConnectionError(
                'Salesforce signed in without a My Domain URL the server can call. Check the org has My Domain deployed.',
            );
        }
        if (!grant.tokens.refreshToken) {
            throw new WarehouseConnectionError(
                'Salesforce did not grant a refresh token. Add the "Perform requests at any time (refresh_token, offline_access)" scope to the Connected App.',
            );
        }
        if (session.connectionUuid) {
            LiveSourceService.assertSameSalesforceSource(
                await this.getOwnedConnection(
                    account,
                    projectUuid,
                    session.connectionUuid,
                ),
                { origin },
            );
        }
        await this.assertCanReadSalesforceObjects(
            origin,
            grant.tokens.accessToken,
        );

        const config = withApiSourceAccessRules<CreateExternalConnection>({
            name: session.name,
            ...(session.explorePrefix
                ? { explorePrefix: session.explorePrefix }
                : {}),
            type: 'oauth_authorization_code',
            origin,
            secret: serializeStoredOAuthTokens(grant.tokens),
            apiSource: { connector: ApiConnectorType.SALESFORCE },
            oauthTokenUrl: client.tokenUrl,
            oauthClientId: client.clientId,
            oauthClientAuthMethod: null,
            oauthScopes: null,
            apiKeyName: null,
            apiKeyLocation: null,
            allowedPathPrefixes: [],
            allowedMethods: [],
            allowedContentTypes: [],
            allowBrowserImages: false,
            allowDataAppBuilderLinking: false,
            forwardUserIdentity: false,
            instructions: null,
        });
        return this.saveSignedInConnection(account, {
            projectUuid,
            organizationUuid,
            connectionUuid: session.connectionUuid,
            config,
        });
    }

    /** Starts the Google sign-in that creates a source, or reconnects one. */
    async startGoogleOAuth(
        account: RegisteredAccount,
        projectUuid: string,
        request: {
            connector: string;
            name: string;
            explorePrefix?: string;
            connectionUuid: string | null;
        },
    ): Promise<{
        authorizeUrl: string;
        state: string;
        session: GoogleOAuthSession;
    }> {
        const client = this.getGoogleClient();
        if (!client) {
            throw new MissingConfigError(
                'Signing in with Google is not configured on this server',
            );
        }
        const organizationUuid = await this.assertCanManageLiveSources(
            account,
            projectUuid,
        );
        const { connector, connectionUuid, explorePrefix } = request;
        if (!isGoogleConnector(connector)) {
            throw new ParameterError(
                `${connector} is not a Google integration`,
            );
        }
        await this.assertLiveIntegrationEnabled(organizationUuid, connector);
        const name = request.name.trim();
        if (!name) {
            throw new ParameterError('Name is required');
        }
        if (connectionUuid) {
            const existing = await this.getOwnedConnection(
                account,
                projectUuid,
                connectionUuid,
            );
            if (existing.apiSource?.connector !== connector) {
                throw new ParameterError(
                    `Live source "${existing.name}" does not use ${GOOGLE_CONNECTORS[connector].label}`,
                );
            }
        }

        const state = randomBytes(24).toString('base64url');
        const codeVerifier = randomBytes(32).toString('base64url');
        // The same redirect as Google sign-in, so admins register nothing new.
        const redirectUri = new URL(
            `/api/v1${this.lightdashConfig.auth.google.callbackPath}`,
            this.lightdashConfig.siteUrl,
        ).href;
        return {
            authorizeUrl: buildGoogleAuthorizeUrl({
                clientId: client.clientId,
                redirectUri,
                scope: GOOGLE_CONNECTORS[connector].scope,
                state,
                codeChallenge: createHash('sha256')
                    .update(codeVerifier)
                    .digest('base64url'),
            }),
            state,
            session: {
                projectUuid,
                connector,
                name,
                explorePrefix,
                connectionUuid,
                redirectUri,
                codeVerifier,
            },
        };
    }

    /**
     * Exchanges the sign-in code. Saves the source when there is only one
     * thing it could read, or it is being reconnected; otherwise returns the
     * choices for the admin to pick from.
     */
    async completeGoogleOAuth(
        account: RegisteredAccount,
        session: GoogleOAuthSession,
        code: string,
    ): Promise<
        | { connection: ExternalConnection }
        | { pending: PendingGoogleLiveSource }
    > {
        const client = this.getGoogleClient();
        if (!client) {
            throw new MissingConfigError(
                'Signing in with Google is not configured on this server',
            );
        }
        const { projectUuid, connector } = session;
        const organizationUuid = await this.assertCanManageLiveSources(
            account,
            projectUuid,
        );
        const config = GOOGLE_CONNECTORS[connector];

        let tokens: StoredOAuthTokens;
        try {
            ({ tokens } =
                await this.oauthAuthorizationCodeTokenClient.exchangeCode(
                    { tokenUrl: GOOGLE_TOKEN_URL, ...client },
                    {
                        code,
                        redirectUri: session.redirectUri,
                        codeVerifier: session.codeVerifier,
                    },
                ));
        } catch (error) {
            this.logger.warn(
                `Google sign-in failed: ${getErrorMessage(error)}`,
            );
            throw new WarehouseConnectionError(
                'Google did not accept the sign-in. Try connecting again.',
            );
        }
        if (!tokens.refreshToken) {
            throw new WarehouseConnectionError(
                'Google did not grant offline access. Try connecting again.',
            );
        }
        const choices = await config.listChoices(
            this.googleApi,
            tokens.accessToken,
        );

        if (session.connectionUuid) {
            const existing = await this.getOwnedConnection(
                account,
                projectUuid,
                session.connectionUuid,
            );
            const current = existing.apiSource
                ? config.choiceOf(existing.apiSource)
                : null;
            if (!current || !choices.some(({ value }) => value === current)) {
                throw new ParameterError(
                    `This Google account cannot read ${current ?? 'the source'} in ${config.label}`,
                );
            }
            return {
                connection: await this.saveGoogleConnection(account, {
                    projectUuid,
                    organizationUuid,
                    connector,
                    name: session.name,
                    tokens,
                    choice: current,
                    targetLabel: choices.find(({ value }) => value === current)
                        ?.label,
                    connectionUuid: existing.externalConnectionUuid,
                }),
            };
        }
        if (choices.length === 0) {
            throw new ParameterError(
                `This Google account cannot read anything in ${config.label}`,
            );
        }
        if (choices.length === 1) {
            return {
                connection: await this.saveGoogleConnection(account, {
                    projectUuid,
                    organizationUuid,
                    connector,
                    name: session.name,
                    explorePrefix: session.explorePrefix,
                    tokens,
                    choice: choices[0].value,
                    targetLabel: choices[0].label,
                    connectionUuid: null,
                }),
            };
        }
        return {
            pending: {
                projectUuid,
                connector,
                name: session.name,
                explorePrefix: session.explorePrefix,
                encryptedTokens: this.encryptionUtil
                    .encrypt(serializeStoredOAuthTokens(tokens))
                    .toString('base64'),
                choices,
            },
        };
    }

    /** The choices of a pending Google sign-in, without its tokens. */
    async getPendingGoogleChoice(
        account: RegisteredAccount,
        projectUuid: string,
        pending: PendingGoogleLiveSource | undefined,
    ): Promise<GoogleLiveSourcePendingChoice> {
        await this.assertCanManageLiveSources(account, projectUuid);
        if (!pending || pending.projectUuid !== projectUuid) {
            throw new NotFoundError(
                'No Google sign-in is waiting. Add the source again.',
            );
        }
        return {
            connector: pending.connector,
            name: pending.name,
            choices: pending.choices,
        };
    }

    /** Saves a pending Google sign-in as a source reading the picked property. */
    async finishGoogleOAuth(
        account: RegisteredAccount,
        projectUuid: string,
        pending: PendingGoogleLiveSource | undefined,
        choice: string,
    ): Promise<ExternalConnection> {
        const organizationUuid = await this.assertCanManageLiveSources(
            account,
            projectUuid,
        );
        if (!pending || pending.projectUuid !== projectUuid) {
            throw new NotFoundError(
                'No Google sign-in is waiting. Add the source again.',
            );
        }
        if (!pending.choices.some(({ value }) => value === choice)) {
            throw new ParameterError('Pick one of the listed options');
        }
        const tokens = parseStoredOAuthTokens(
            this.encryptionUtil.decrypt(
                Buffer.from(pending.encryptedTokens, 'base64'),
            ),
        );
        if (!tokens) {
            throw new ParameterError(
                'The Google sign-in expired. Add the source again.',
            );
        }
        return this.saveGoogleConnection(account, {
            projectUuid,
            organizationUuid,
            connector: pending.connector,
            name: pending.name,
            explorePrefix: pending.explorePrefix,
            tokens,
            choice,
            targetLabel: pending.choices.find(({ value }) => value === choice)
                ?.label,
            connectionUuid: null,
        });
    }

    private async saveGoogleConnection(
        account: RegisteredAccount,
        args: {
            projectUuid: string;
            organizationUuid: string;
            connector: GoogleConnectorType;
            name: string;
            explorePrefix?: string;
            tokens: StoredOAuthTokens;
            choice: string;
            targetLabel: string | undefined;
            connectionUuid: string | null;
        },
    ): Promise<ExternalConnection> {
        const client = this.getGoogleClient();
        if (!client) {
            throw new MissingConfigError(
                'Signing in with Google is not configured on this server',
            );
        }
        const google = GOOGLE_CONNECTORS[args.connector];
        const config = withApiSourceAccessRules<CreateExternalConnection>({
            name: args.name,
            ...(args.explorePrefix
                ? { explorePrefix: args.explorePrefix }
                : {}),
            type: 'oauth_authorization_code',
            origin: google.origin,
            secret: serializeStoredOAuthTokens(args.tokens),
            apiSource: google.toApiSource(args.choice),
            oauthTokenUrl: GOOGLE_TOKEN_URL,
            oauthClientId: client.clientId,
            oauthClientAuthMethod: null,
            oauthScopes: null,
            apiKeyName: null,
            apiKeyLocation: null,
            allowedPathPrefixes: [],
            allowedMethods: [],
            allowedContentTypes: [],
            allowBrowserImages: false,
            allowDataAppBuilderLinking: false,
            forwardUserIdentity: false,
            instructions: null,
        });
        return this.saveSignedInConnection(account, {
            projectUuid: args.projectUuid,
            organizationUuid: args.organizationUuid,
            connectionUuid: args.connectionUuid,
            config,
        });
    }
}
