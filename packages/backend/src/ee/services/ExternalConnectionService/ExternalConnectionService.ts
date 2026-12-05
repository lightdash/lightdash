import { subject, type Ability } from '@casl/ability';
import {
    AlreadyExistsError,
    ApiConnectorType,
    assertIsAccountWithOrg,
    assertRegisteredAccount,
    assertUnreachable,
    DATA_APP_VIZ_TEMPLATE,
    EMPTY_LIVE_SOURCE_ACCESS_RULE,
    EXPLORE_PREFIX_MAX_LENGTH,
    EXTERNAL_CONNECTION_DEFAULTS,
    EXTERNAL_CONNECTION_IDENTITY_HEADERS,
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
    isJwtUser,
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
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    type Account,
    type ApiSaveExternalConnectionSampleRequest,
    type ApiSourceSchemaScan,
    type ApiUpdateLiveSourceCacheRequest,
    type ApiUpdateLiveSourceRateLimitsRequest,
    type CreateExternalConnection,
    type Explore,
    type ExplorePrefixCheck,
    type ExternalConnection,
    type ExternalConnectionApiSource,
    type ExternalConnectionApiUsage,
    type ExternalConnectionAuthType,
    type ExternalConnectionConfigProposal,
    type ExternalConnectionKind,
    type ExternalConnectionLinkedApps,
    type ExternalConnectionListItem,
    type ExternalConnectionMethod,
    type ExternalConnectionRateLimitUsage,
    type ExternalConnectionSample,
    type ExternalConnectionSampleRequest,
    type ExternalConnectionTestResponse,
    type ExternalFetchRequest,
    type ExternalFetchResponse,
    type GoogleLiveSourceChoice,
    type GoogleLiveSourcePendingChoice,
    type LightdashModel,
    type LiveSourceAccess,
    type LiveSourceAccessRule,
    type LiveSourceCatalogChangeImpact,
    type LiveSourceContentUsage,
    type LiveSourceExploreChange,
    type LiveSourceExploreFields,
    type LiveSourceFieldChange,
    type LiveSourceFieldEditor,
    type LiveSourceFields,
    type LiveSourceModelChange,
    type LiveSourceModelChangeSource,
    type LiveSourceModelFile,
    type LiveSourceRefresh,
    type LiveSourceRefreshSummary,
    type LiveSourceStoredModelFile,
    type LiveStorageBrowsePage,
    type QuerySourceSchemaTable,
    type ReattachableLiveSource,
    type RegisteredAccount,
    type SalesforceEnvironment,
    type SalesforceObject,
    type UpdateExternalConnection,
} from '@lightdash/common';
import { parseLightdashModel } from '@lightdash/common/lightdash/loader';
import { groupBy, isEqual, sortBy, uniqBy } from 'es-toolkit/compat';
import { type Knex } from 'knex';
import { createHash, randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { parse } from 'yaml';
import { LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
import { toSessionUser } from '../../../auth/account';
import { type LightdashConfig } from '../../../config/parseConfig';
import type { CaslAuditWrapper } from '../../../logging/caslAuditWrapper';
import { type AppModel } from '../../../models/AppModel';
import type { FeatureFlagModel } from '../../../models/FeatureFlagModel/FeatureFlagModel';
import type { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import type { SavedChartModel } from '../../../models/SavedChartModel';
import type { UserAttributesModel } from '../../../models/UserAttributesModel';
import type PrometheusMetrics from '../../../prometheus/PrometheusMetrics';
import { BaseService } from '../../../services/BaseService';
import {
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
    getMissingUpstreamFields,
} from '../../../services/QuerySourceService/live/explores/check';
import { type LiveExploreDefinition } from '../../../services/QuerySourceService/live/explores/definition';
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
    type LiveSourceExploreModelChange,
} from '../../../services/QuerySourceService/live/explores/fields';
import {
    checkLiveExtension,
    getLiveExtension,
    getLiveRefreshSummary,
    getLiveSourceCatalog,
    getLiveSourceModels,
    hasLiveRefresh,
    pinBuiltLiveItems,
    pinLiveDefaults,
    type LiveSourceFieldState,
    type LiveSourceModel,
} from '../../../services/QuerySourceService/live/explores/source';
import {
    parseLiveSourceStoredModel,
    type LiveSourceStoredModel,
    type LiveSourceStoredModels,
} from '../../../services/QuerySourceService/live/explores/stored';
import { renderLiveSourceModels } from '../../../services/QuerySourceService/live/explores/yaml';
import {
    extendLiveModel,
    findAccessRule,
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
import { browseStorage } from '../../../services/QuerySourceService/live/storage/browse';
import { type StorageCopies } from '../../../services/QuerySourceService/live/storage/copy';
import { createStorageRuntime } from '../../../services/QuerySourceService/live/storage/runtime';
import {
    getLiveSourceTestCheck,
    getLiveSourceTestRequest,
} from '../../../services/QuerySourceService/live/testCheck';
import {
    type LiveAccessRule,
    type LiveIntegration,
    type LiveRuntime,
    type LiveStorageRuntime,
} from '../../../services/QuerySourceService/live/types';
import type { SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
import { checkUserAttributesAccess } from '../../../services/UserAttributesService/UserAttributeUtils';
import {
    normalizeCredentialUrlHref,
    normalizeCredentialUrlOrigin,
} from '../../../utils/credentialDestination';
import type { EncryptionUtil } from '../../../utils/EncryptionUtil/EncryptionUtil';
import { runWithConcurrency } from '../../../utils/runWithConcurrency';
import {
    createSecureHttpsAgent,
    getSecureFetchTimeoutMs,
    SECURE_FETCH_HARD_MAX_TIMEOUT_MS,
    secureFetch,
    SecureFetchError,
    type AllowedPrivateHostCidrs,
} from '../../../utils/secureFetch/secureFetch';
import {
    type DeletedLiveSource,
    type ExternalConnectionModel,
    type LiveSourceEdits,
} from '../../models/ExternalConnectionModel';
import { type CommercialSchedulerClient } from '../../scheduler/SchedulerClient';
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
import { type EmbedService } from '../EmbedService/EmbedService';
import {
    ApiSourceCallLimiter,
    getCallTarget,
    type RateLimitTarget,
    type ReachedRateLimit,
} from './ApiSourceCallLimiter';
import {
    assertSupabaseKey,
    validateApiSourceConnection,
    withApiSourceAccessRules,
} from './apiSourceConnection';
import {
    getConnectionKind,
    getConnectionSubject,
    getExternalConnectionSubject,
    getRequestedConnectionKind,
} from './externalConnectionAuthz';
import {
    validateExternalConnectionConfig,
    validateServiceAccountKeyfile,
} from './externalConnectionConfigValidation';
import {
    buildGoogleAuthorizeUrl,
    GOOGLE_CONNECTORS,
    isGoogleConnector,
    type GoogleApi,
    type GoogleConnectorType,
} from './googleOAuth';
import { type GoogleServiceAccountTokenProvider } from './GoogleServiceAccountTokenProvider';
import {
    buildLinkedInAdsAuthorizeUrl,
    getLinkedInAdsOAuthRedirectUri,
} from './linkedInAdsOAuth';
import {
    isAccessTokenFresh,
    OAuthGrantRejectedError,
    parseStoredOAuthTokens,
    serializeStoredOAuthTokens,
    type OAuthAuthorizationCodeClientConfig,
    type OAuthAuthorizationCodeTokenClient,
    type StoredOAuthTokens,
} from './OAuthAuthorizationCodeTokenClient';
import {
    type OAuthClientCredentialsConfig,
    type OAuthClientCredentialsTokenProvider,
} from './OAuthClientCredentialsTokenProvider';
import {
    buildPostHogAuthorizeUrl,
    getPostHogClientMetadata,
    getPostHogGrantedProjectId,
    getPostHogOAuthRedirectUri,
} from './postHogOAuth';
import {
    assertSafeApiKeyHeaderName,
    buildOutboundUrl,
    computeMinuteWindow,
    filterExternalResponseHeaders,
    normalizeAndValidatePath,
    serializeRequestBody,
    validateCustomHeaders,
} from './proxyValidation';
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

type ExternalConnectionServiceArguments = {
    allowedPrivateHostCidrs: AllowedPrivateHostCidrs;
    analytics: LightdashAnalytics;
    externalConnectionModel: ExternalConnectionModel;
    appModel: AppModel;
    appGenerateService: AppGenerateService;
    embedService: EmbedService;
    spacePermissionService: SpacePermissionService;
    googleTokenProvider: GoogleServiceAccountTokenProvider;
    oauthClientCredentialsTokenProvider: OAuthClientCredentialsTokenProvider;
    oauthAuthorizationCodeTokenClient: OAuthAuthorizationCodeTokenClient;
    orgAiCopilotConfigResolver: OrgAiCopilotConfigResolver;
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
    /** Copies of storage sources' files; absent, storage sources can't query. */
    storageCopies?: StorageCopies;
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

/** Stands in for the uuid of a connection tested before it is saved. */
const UNSAVED_CONNECTION_UUID = 'unsaved';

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

export class ExternalConnectionService extends BaseService {
    private readonly allowedPrivateHostCidrs: AllowedPrivateHostCidrs;

    private readonly analytics: LightdashAnalytics;

    private readonly externalConnectionModel: ExternalConnectionModel;

    private readonly appModel: AppModel;

    private readonly appGenerateService: AppGenerateService;

    private readonly embedService: EmbedService;

    private readonly spacePermissionService: SpacePermissionService;

    private readonly googleTokenProvider: GoogleServiceAccountTokenProvider;

    private readonly oauthClientCredentialsTokenProvider: OAuthClientCredentialsTokenProvider;

    private readonly oauthAuthorizationCodeTokenClient: OAuthAuthorizationCodeTokenClient;

    private readonly lightdashConfig: Pick<
        LightdashConfig,
        'siteUrl' | 'liveSources' | 'auth' | 'scheduler'
    >;

    private readonly encryptionUtil: Pick<
        EncryptionUtil,
        'encrypt' | 'decrypt'
    >;

    private readonly apiSourceCallLimiter: ApiSourceCallLimiter;

    private readonly orgAiCopilotConfigResolver: OrgAiCopilotConfigResolver;

    private readonly schedulerClient: ExternalConnectionServiceArguments['schedulerClient'];
    private readonly projectModel: ExternalConnectionServiceArguments['projectModel'];

    private readonly userAttributesModel: ExternalConnectionServiceArguments['userAttributesModel'];

    private readonly savedChartModel: ExternalConnectionServiceArguments['savedChartModel'];

    private readonly featureFlagModel: ExternalConnectionServiceArguments['featureFlagModel'];

    private readonly storageCopies: StorageCopies | undefined;

    private static readonly MAX_PROPOSAL_DESCRIPTION_CHARS = 2_000;

    constructor(args: ExternalConnectionServiceArguments) {
        super();
        this.allowedPrivateHostCidrs = args.allowedPrivateHostCidrs;
        this.analytics = args.analytics;
        this.externalConnectionModel = args.externalConnectionModel;
        this.appModel = args.appModel;
        this.appGenerateService = args.appGenerateService;
        this.embedService = args.embedService;
        this.spacePermissionService = args.spacePermissionService;
        this.googleTokenProvider = args.googleTokenProvider;
        this.oauthClientCredentialsTokenProvider =
            args.oauthClientCredentialsTokenProvider;
        this.oauthAuthorizationCodeTokenClient =
            args.oauthAuthorizationCodeTokenClient;
        this.lightdashConfig = args.lightdashConfig;
        this.encryptionUtil = args.encryptionUtil;
        this.apiSourceCallLimiter = new ApiSourceCallLimiter({
            model: args.externalConnectionModel,
            metrics: args.prometheusMetrics,
        });
        this.orgAiCopilotConfigResolver = args.orgAiCopilotConfigResolver;
        this.schedulerClient = args.schedulerClient;
        this.projectModel = args.projectModel;
        this.userAttributesModel = args.userAttributesModel;
        this.savedChartModel = args.savedChartModel;
        this.featureFlagModel = args.featureFlagModel;
        this.storageCopies = args.storageCopies;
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

    /**
     * Refuses an integration the organization has turned off: nothing new
     * can be added, and existing sources of it can't be queried or synced
     * until it is turned back on. Nothing stored changes.
     */
    private async assertLiveIntegrationEnabled(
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
    private async withoutDisabledIntegrations<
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

    /** Trimmed, without blanks or repeats; empty clears them. */
    private static parseLiveSourceTags(tags: string[] | null): string[] {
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

    private static assertNotSignInType(type: ExternalConnectionAuthType) {
        if (type === 'oauth_authorization_code') {
            throw new ParameterError(
                'Signed-in connections are set up by signing in from Live sources',
            );
        }
    }

    /** Live sources need `manage:LiveSource`; data app connections `manage:ExternalConnection`. */
    private assertCanManage(
        account: RegisteredAccount,
        projectUuid: string,
        organizationUuid: string,
        kind: ExternalConnectionKind,
    ): void {
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'manage',
                getConnectionSubject(kind, { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError(
                kind === 'live_source'
                    ? 'You do not have permission to manage live sources'
                    : 'You do not have permission to manage external connections',
            );
        }
    }

    /**
     * Data app connections are viewable when linking is on. Live sources
     * have no view scope: reading one's settings takes `manage:LiveSource`,
     * and querying it takes access to its explores (`getLiveSource`).
     */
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
        errorMessage = 'You do not have permission to view this external connection',
    ): void {
        const kind = getConnectionKind(connection);
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                kind === 'live_source' ? 'manage' : 'view',
                getConnectionSubject(kind, connection),
            )
        ) {
            throw new ForbiddenError(errorMessage);
        }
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
            await this.assertLiveIntegrationEnabled(
                organizationUuid,
                config.apiSource.connector,
            );
        }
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
        this.analytics.track({
            event: 'external_connection.created',
            userId: account.user.id,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connection.externalConnectionUuid,
                ...ExternalConnectionService.kindProperties(connection),
                authType: connection.type,
            },
        });
        await this.scheduleApiSourceSchemaScan(account, connection);
        await this.syncApiSourceExploresAfterChange(
            account,
            connection,
            'useBaseLayer',
        );
        return connection;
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
        this.analytics.track({
            event: 'external_connection.created',
            userId: account.user.id,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connection.externalConnectionUuid,
                ...ExternalConnectionService.kindProperties(connection),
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

        const connections = await this.withoutDisabledIntegrations(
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
        const connection =
            await this.externalConnectionModel.findByUuid(connectionUuid);
        if (!connection || connection.projectUuid !== projectUuid) {
            throw new NotFoundError('External connection not found');
        }
        return connection;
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

    private static kindProperties(
        connection: Pick<ExternalConnection, 'kind' | 'apiSource'>,
    ) {
        return {
            connectionKind: connection.kind ?? 'data_app',
            integration: connection.apiSource?.connector ?? null,
        };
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
            await this.assertLiveIntegrationEnabled(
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
                : ExternalConnectionService.parseLiveSourceTags(data.tags);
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
            await this.purgeAfterCredentialChange(connectionUuid);
        }
        this.analytics.track({
            event: 'external_connection.updated',
            userId: account.user.id,
            properties: {
                organizationId: existing.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...ExternalConnectionService.kindProperties(updated),
            },
        });
        if (
            data.secret !== undefined ||
            !isEqual(updated.apiSource, existing.apiSource)
        ) {
            await this.scheduleApiSourceSchemaScan(account, updated);
        }
        if (changesOnlyExploreDetails && updated.apiSource) {
            await this.rebuildAfterExploreDetailsChange(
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
            hasLiveRefresh(
                await this.externalConnectionModel.getLiveSourceFieldState(
                    connectionUuid,
                ),
            );
        await this.syncApiSourceExploresAfterChange(
            account,
            updated,
            hasSavedScan ? 'useBaseLayer' : 'throw',
        );
        return updated;
    }

    /**
     * A hint or tags need no scan. A hint reaches the prompt either way, so a
     * failed rebuild only logs. Tags decide which agents see the explores, so
     * a failed rebuild puts the old tags and hint back to match them.
     */
    private async rebuildAfterExploreDetailsChange(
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
            await this.projectModel.deleteApiSourceExplores(
                projectUuid,
                connectionUuid,
            );
            if (
                existing.apiSource &&
                getLiveIntegration(existing.apiSource.connector).storage
            ) {
                // The source is gone either way: copies left behind are
                // pending delete, so cleanup retries them
                await this.storageCopies
                    ?.deleteSource({ projectUuid, sourceUuid: connectionUuid })
                    .catch((error) =>
                        this.logger.warn(
                            `Failed to delete the file copies of live source ${connectionUuid}: ${getErrorMessage(error)}`,
                        ),
                    );
            }
        }
        this.analytics.track({
            event: 'external_connection.deleted',
            userId: account.user.id,
            properties: {
                organizationId: existing.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...ExternalConnectionService.kindProperties(existing),
            },
        });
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
            await this.purgeAfterCredentialChange(connectionUuid);
        }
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
        const usage = await this.externalConnectionModel.getApiSourceUsage(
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
        if (!(await this.canQueryLiveSource(account, connection))) {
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
        account: RegisteredAccount,
        connection: ExternalConnection,
    ): Promise<boolean> {
        if (!(await this.passesLiveSourceAccessRule(account, connection))) {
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
        account: RegisteredAccount,
        connection: ExternalConnection,
    ): Promise<boolean> {
        return (
            !connection.accessRule ||
            checkUserAttributesAccess(
                connection.accessRule.required,
                connection.accessRule.any,
                await this.userAttributesModel.getAttributeValuesForOrgMember({
                    organizationUuid: connection.organizationUuid,
                    userUuid: account.user.id,
                }),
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
     * callers MUST authorize the account for the explore first.
     */
    async getLiveSourceForExplore(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        rateLimitDeadlineMs: number,
    ): Promise<MeteredLiveSource> {
        const connection = await this.loadConnection(
            projectUuid,
            connectionUuid,
        );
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
    ): Promise<ExternalConnection> {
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
        await this.externalConnectionModel.setLiveSourceCacheTtl(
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
                ...ExternalConnectionService.kindProperties(connection),
                ttlSeconds,
            },
        });
        return this.loadConnection(projectUuid, connectionUuid);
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
    ): Promise<ExternalConnection> {
        const connection = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        const settings = { buckets, callsPerSecond, concurrentCalls };
        const declared = ExternalConnectionService.getDeclaredRateLimits(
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
            await this.externalConnectionModel.deleteApiSourceRateBucket(
                connectionUuid,
                LIVE_SOURCE_DAILY_RATE_LIMIT.id,
            );
        }
        await this.externalConnectionModel.setLiveSourceRateLimits(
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
                ...ExternalConnectionService.kindProperties(connection),
                ...settings,
            },
        });
        return this.loadConnection(projectUuid, connectionUuid);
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
        await this.externalConnectionModel.setLiveSourceAccessRule(
            connectionUuid,
            accessRule,
        );
        try {
            const updated = await this.loadConnection(
                projectUuid,
                connectionUuid,
            );
            if (updated.apiSource) {
                await this.rebuildApiSourceExplores(updated, updated.apiSource);
            }
        } catch (error) {
            // The explores still carry the old rule, so the stored rule goes back to match them.
            await this.externalConnectionModel.setLiveSourceAccessRule(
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
                ...ExternalConnectionService.kindProperties(connection),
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
    private async purgeAfterCredentialChange(
        connectionUuid: string,
    ): Promise<void> {
        await this.externalConnectionModel.purgeLiveSourceCache(
            connectionUuid,
            new Date(),
        );
    }

    /** Makes the next query on a live source call its integration, for everyone. */
    async purgeLiveSourceCache(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ExternalConnection> {
        const connection = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        await this.externalConnectionModel.purgeLiveSourceCache(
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
                ...ExternalConnectionService.kindProperties(connection),
            },
        });
        return this.loadConnection(projectUuid, connectionUuid);
    }

    private async getOwnedLiveSource(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<
        ExternalConnection & { apiSource: ExternalConnectionApiSource }
    > {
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
        return { ...connection, apiSource: connection.apiSource };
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
        const previous =
            await this.externalConnectionModel.getLiveSourceFieldState(
                externalConnectionUuid,
            );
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
                ...(await this.externalConnectionModel.updateLiveSourceEdits(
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
        await this.rebuildApiSourceExplores(
            { ...connection, liveSourceName: sourceName },
            apiSource,
        );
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
            ExternalConnectionService.getLiveSourceSettings(connection);
        const catalogChanges = diffLiveCatalogs(
            getLiveSourceCatalog(connector, previous),
            getLiveSourceCatalog(connector, current),
        );
        if (catalogChanges.length === 0) return [];
        const stored =
            await this.externalConnectionModel.getLiveSourceStoredModels(
                externalConnectionUuid,
            );
        const toFiles = (state: LiveSourceFieldState) => {
            const { generated, toFile } =
                ExternalConnectionService.toLiveSourceModelFiles({
                    connector,
                    sourceName,
                    state,
                    stored,
                });
            return generated.map(toFile);
        };
        const modelDiff = diffLiveSourceModelFiles(
            toFiles(previous),
            toFiles(current),
        );
        const refreshUuid =
            await this.externalConnectionModel.recordLiveSourceRefresh({
                externalConnectionUuid,
                userUuid: account.user.id,
                changes: catalogChanges,
            });
        await this.externalConnectionModel.recordLiveSourceModelChanges({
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
        return this.externalConnectionModel.getLiveSourceRefreshes(
            connectionUuid,
        );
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
        return this.externalConnectionModel.withLiveSourceBuildLock(
            externalConnectionUuid,
            async (lockTrx) => {
                const [sourceName, loaded, stored, storedModels] =
                    await Promise.all([
                        this.resolveLiveSourceName(connection, apiSource),
                        this.externalConnectionModel.getLiveSourceFieldState(
                            externalConnectionUuid,
                            lockTrx,
                        ),
                        // The rule stored now, not the one the caller loaded
                        this.externalConnectionModel.findByUuid(
                            externalConnectionUuid,
                        ),
                        this.externalConnectionModel.getLiveSourceStoredModels(
                            externalConnectionUuid,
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
                    await this.externalConnectionModel.updateLiveSourceEdits(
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
        const sources = await this.externalConnectionModel.listLiveSourceRefs();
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
            ExternalConnectionService.getLiveSourceSettings(connection),
        );
    }

    /**
     * What a live source's model files are made from: its catalog, its
     * explores in use with their generated YAML, and the YAML people saved.
     */
    private async readLiveSourceModelFiles(connection: ExternalConnection) {
        const apiSource =
            ExternalConnectionService.getLiveSourceSettings(connection);
        const [sourceName, state, stored] = await Promise.all([
            this.resolveLiveSourceName(connection, apiSource),
            this.externalConnectionModel.getLiveSourceFieldState(
                connection.externalConnectionUuid,
            ),
            this.externalConnectionModel.getLiveSourceStoredModels(
                connection.externalConnectionUuid,
            ),
        ]);
        return {
            sourceName,
            ...ExternalConnectionService.toLiveSourceModelFiles({
                connector: apiSource.connector,
                sourceName,
                state,
                stored,
            }),
        };
    }

    /** A live source's model files as one state of its catalog makes them. */
    private static toLiveSourceModelFiles({
        connector,
        sourceName,
        state,
        stored,
    }: {
        connector: ApiConnectorType;
        sourceName: string;
        state: LiveSourceFieldState;
        stored: LiveSourceStoredModels;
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
            if (!saved) {
                return {
                    ...generated,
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
     * never changes it.
     */
    async saveLiveSourceModelFile(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        model: string,
        yaml: string,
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
        });
    }

    /**
     * Stores YAML uploaded as code for one explore in use, checked as a save
     * is. YAML that matches the explore's file stores nothing, even forced:
     * storing generated YAML would stop it picking up new defaults. Warns about fields saved charts use
     * that the upload removes or redefines, and fields whose column is
     * missing upstream.
     */
    async upsertLiveSourceModelAsCode(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        model: string,
        yaml: string,
    ): Promise<{
        action: PromotionAction.UPDATE | PromotionAction.NO_CHANGES;
        warnings: string[];
    }> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const files = await this.readLiveSourceModelFiles(connection);
        const { current } = ExternalConnectionService.findLiveSourceModelFile(
            files,
            model,
        );
        if (current.yaml.trimEnd() === yaml.trimEnd()) {
            return { action: PromotionAction.NO_CHANGES, warnings: [] };
        }
        const saved = await this.storeLiveSourceModelFile(account, {
            connection,
            files,
            model,
            yaml,
            source: 'as_code',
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
        };
    }

    /** One explore in use's model file, with the catalog table it reads. */
    private static findLiveSourceModelFile(
        {
            tables,
            generated,
            toFile,
        }: Awaited<
            ReturnType<ExternalConnectionService['readLiveSourceModelFiles']>
        >,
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
        }: {
            connection: ExternalConnection;
            files: Awaited<
                ReturnType<
                    ExternalConnectionService['readLiveSourceModelFiles']
                >
            >;
            model: string;
            yaml: string;
            source: LiveSourceModelChangeSource;
        },
    ): Promise<LiveSourceStoredModelFile> {
        const connectionUuid = connection.externalConnectionUuid;
        const { file, table, current } =
            ExternalConnectionService.findLiveSourceModelFile(files, model);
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
        const lastEdit: LiveSourceFieldEditor = {
            userUuid: account.user.id,
            userName:
                `${account.user.firstName ?? ''} ${account.user.lastName ?? ''}`.trim(),
            at: new Date().toISOString(),
        };
        await this.saveLiveSourceModelAndRebuild(
            connection,
            model,
            { yaml, lastEdit },
            file.exploreName,
        );
        await this.externalConnectionModel.recordLiveSourceModelChanges({
            externalConnectionUuid: connectionUuid,
            source,
            userUuid: account.user.id,
            changes: [
                { model, contentBefore: current.yaml, contentAfter: yaml },
            ],
        });
        return {
            ...file,
            yaml,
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
        const saved = (
            await this.externalConnectionModel.getLiveSourceStoredModels(
                connectionUuid,
            )
        )[model];
        await this.saveLiveSourceModelAndRebuild(connection, model, null);
        if (!saved) return;
        // History only: a source that can't render its YAML still resets
        const generated = await this.readLiveSourceModelFiles(connection)
            .then((files) =>
                files.generated.find((each) => each.model === model),
            )
            .catch(() => undefined);
        if (generated) {
            await this.externalConnectionModel.recordLiveSourceModelChanges({
                externalConnectionUuid: connectionUuid,
                source: 'reset',
                userUuid: account.user.id,
                changes: [
                    {
                        model,
                        contentBefore: saved.yaml,
                        contentAfter: generated.yaml,
                    },
                ],
            });
        }
    }

    /**
     * Saves or removes one model's YAML and rebuilds the source's explores
     * from it, together: a failed rebuild leaves both as they were, as does
     * custom SQL in the `checked` explore that DuckDB can't run.
     */
    private async saveLiveSourceModelAndRebuild(
        connection: ExternalConnection,
        model: string,
        stored: LiveSourceStoredModel | null,
        checked?: string,
    ): Promise<void> {
        const apiSource =
            ExternalConnectionService.getLiveSourceSettings(connection);
        await this.externalConnectionModel.withLiveSourceBuildLock(
            connection.externalConnectionUuid,
            async (trx) => {
                await this.externalConnectionModel.saveLiveSourceStoredModel(
                    connection.externalConnectionUuid,
                    model,
                    stored,
                    trx,
                );
                const explores = await this.rebuildApiSourceExplores(
                    connection,
                    apiSource,
                    { trx },
                );
                const explore = explores.find(({ name }) => name === checked);
                if (explore) await checkLiveLocalSql(explore);
            },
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
        await this.getOwnedConnection(account, projectUuid, connectionUuid);
        return this.externalConnectionModel.getLiveSourceModelHistory(
            connectionUuid,
            model,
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
        const apiSource =
            ExternalConnectionService.getLiveSourceSettings(connection);
        if (changes.length === 0 && exploreChanges.length === 0) {
            return this.readLiveSourceFields(connection, apiSource);
        }
        const [sourceName, state] = await Promise.all([
            this.resolveLiveSourceName(connection, apiSource),
            this.externalConnectionModel.getLiveSourceFieldState(
                connectionUuid,
            ),
        ]);
        const models = getLiveSourceModels(apiSource.connector, state);
        const toModel = (exploreName: string | undefined): LiveSourceModel => {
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
        const toKeys = (model: LiveSourceModel, names: string[]): string[] =>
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
        // Edits and the rebuild commit together, so a failed rebuild never leaves edits its explores lack
        await this.externalConnectionModel.withLiveSourceBuildLock(
            connectionUuid,
            async (trx) => {
                await this.externalConnectionModel.updateLiveSourceEdits(
                    connectionUuid,
                    (current) => ({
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
                    }),
                    trx,
                );
                await this.rebuildApiSourceExplores(
                    { ...connection, liveSourceName: sourceName },
                    apiSource,
                    { trx },
                );
            },
        );
        this.analytics.track({
            event: 'live_source.fields_updated',
            userId: account.user.id,
            properties: {
                organizationId: connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...ExternalConnectionService.kindProperties(connection),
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
        const apiSource =
            ExternalConnectionService.getLiveSourceSettings(connection);
        const [sourceName, state] = await Promise.all([
            this.resolveLiveSourceName(connection, apiSource),
            this.externalConnectionModel.getLiveSourceFieldState(
                connectionUuid,
            ),
        ]);
        if (
            !ExternalConnectionService.getLiveSourceExploreNames(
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
            this.externalConnectionModel.getLiveSourceFieldState(
                externalConnectionUuid,
            ),
        ]);
        const usedByChartCount =
            await this.savedChartModel.getChartCountForExplores(
                projectUuid,
                ExternalConnectionService.getLiveSourceExploreNames(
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
            (await this.externalConnectionModel.claimLiveSourceName(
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
            this.externalConnectionModel.listHeldLiveSourceNames(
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
    private async resolveNewExplorePrefix(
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
    private async holdExplorePrefix(
        connection: ExternalConnection,
        explorePrefix: string | null,
    ): Promise<ExternalConnection> {
        if (!explorePrefix) {
            return connection;
        }
        const { projectUuid, externalConnectionUuid } = connection;
        const liveSourceName =
            await this.externalConnectionModel.claimLiveSourceName(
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
            this.externalConnectionModel.listDeletedLiveSources(projectUuid),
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
        const apiSource =
            ExternalConnectionService.getLiveSourceSettings(connection);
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
                    ExternalConnectionService.getLiveSourceExploreNames(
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
                        isSameTarget:
                            ExternalConnectionService.isSameLiveSourceTarget(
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
    ): Promise<ExternalConnection> {
        const connection = await this.getOwnedConnection(
            account,
            projectUuid,
            connectionUuid,
        );
        const apiSource =
            ExternalConnectionService.getLiveSourceSettings(connection);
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
            ExternalConnectionService.getLiveSourceExploreNames(
                connector,
                currentPrefix,
                await this.externalConnectionModel.getLiveSourceFieldState(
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
            ExternalConnectionService.getLiveSourceExploreNames(
                connector,
                explorePrefix,
                deleted,
            ),
        );
        if (clash) {
            throw new AlreadyExistsError(`Explore "${clash}" already exists`);
        }
        const isReattached =
            await this.externalConnectionModel.reattachLiveSourceName(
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
        await this.externalConnectionModel.restoreLiveSourceDetails(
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
        this.analytics.track({
            event: 'live_source.reattached',
            userId: account.user.id,
            properties: {
                organizationId: connection.organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connectionUuid,
                ...ExternalConnectionService.kindProperties(connection),
                isSameTarget: ExternalConnectionService.isSameLiveSourceTarget(
                    deleted,
                    connection,
                    apiSource,
                ),
            },
        });
        return reattached;
    }

    /** Explore sync after a source changes; a failure never undoes the change. */
    private async syncApiSourceExploresAfterChange(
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
                    await this.externalConnectionModel.insertApiSourceCall({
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
    private async scheduleApiSourceSchemaScan(
        account: RegisteredAccount,
        connection: ExternalConnection,
    ): Promise<void> {
        if (connection.apiSource?.connector !== ApiConnectorType.POSTHOG) {
            return;
        }
        try {
            await this.externalConnectionModel.setApiSourceSchema(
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
            await this.externalConnectionModel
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
        await this.externalConnectionModel.setApiSourceSchema(
            connectionUuid,
            scan,
        );
        return scan;
    }

    async getApiSourceSchema(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
    ): Promise<ApiSourceSchemaScan | null> {
        await this.getViewableConnection(account, projectUuid, connectionUuid);
        const scans = await this.externalConnectionModel.getApiSourceSchemas([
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
        const target = ExternalConnectionService.getRateLimitTarget(
            connection,
            connection.apiSource,
        );
        const snapshot =
            await this.externalConnectionModel.getApiSourceRateUsage(
                target.limitKey,
            );
        return toRateLimitUsage({
            integrationLabel: target.label,
            rateLimits: target.rateLimits,
            declared: ExternalConnectionService.getDeclaredRateLimits(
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
        const scans = await this.externalConnectionModel.getApiSourceSchemas(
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
                ExternalConnectionService.getDeclaredRateLimits(apiSource),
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
    private async getLiveAccessRules(
        connection: ExternalConnection,
    ): Promise<LiveAccessRule[]> {
        const { apiSource, externalConnectionUuid } = connection;
        if (!apiSource) return [];
        const integration = getLiveIntegration(apiSource.connector);
        // A connection tested before it is saved hasn't been refreshed yet
        const state =
            externalConnectionUuid === UNSAVED_CONNECTION_UUID
                ? { scan: null }
                : await this.externalConnectionModel.getLiveSourceFieldState(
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
    ): Pick<MeteredLiveSource, 'integration' | 'settings' | 'runtime'> & {
        usage: LiveCallUsage;
    } {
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
                    await this.executeExternalFetch(
                        connection,
                        secret,
                        {
                            method: request.method,
                            path: request.path,
                            query: request.query,
                            rawQuery: request.rawQuery,
                            body: request.body,
                            binary: request.binary,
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
                    ExternalConnectionService.getRateLimitTarget(
                        connection,
                        apiSource,
                    ),
                    request.path,
                ),
                () => sendOnce(request),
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
        const httpRuntime = createLiveRuntime(integration, apiSource, send);
        // A storage integration whose SDK makes its own requests reads the
        // secret and a vetted agent here
        const runtime: LiveRuntime = integration.storage
            ? {
                  ...httpRuntime,
                  storageHost: {
                      readSecret: () =>
                          this.externalConnectionModel.getDecryptedSecret(
                              connection.externalConnectionUuid,
                          ),
                      httpsAgent: (url) =>
                          createSecureHttpsAgent(
                              url,
                              this.allowedPrivateHostCidrs,
                          ).catch((error) => {
                              // A refused address is the source's settings, not a server fault
                              throw error instanceof SecureFetchError
                                  ? new ParameterError(error.message)
                                  : error;
                          }),
                      maxFileBytes:
                          this.lightdashConfig.liveSources.storage
                              .maxFileSizeBytes,
                      timeoutMs: connection.timeoutMs,
                  },
              }
            : httpRuntime;
        return {
            integration,
            settings: apiSource,
            runtime: integration.storage
                ? {
                      ...runtime,
                      storage: this.createStorageRuntime(
                          connection,
                          integration,
                          apiSource,
                          runtime,
                      ),
                  }
                : runtime,
            usage,
        };
    }

    /**
     * One page of a folder of a storage source, for its file picker: what
     * the source's sign-in can see, with files no format reads marked.
     */
    async browseLiveStorage(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        {
            parentId,
            cursor,
        }: { parentId: string | null; cursor: string | null },
    ): Promise<LiveStorageBrowsePage> {
        const connection = await this.getOwnedLiveSource(
            account,
            projectUuid,
            connectionUuid,
        );
        await this.assertLiveIntegrationEnabled(
            connection.organizationUuid,
            connection.apiSource.connector,
        );
        const { integration, settings, runtime } = this.createLiveSource(
            account,
            connection,
            {
                isPerQuery: false,
                rateLimitDeadlineMs: LIVE_RATE_LIMIT_DEADLINES_MS.sync,
            },
        );
        const { storage } = integration;
        if (!storage) {
            throw new ParameterError(`"${connection.name}" doesn't read files`);
        }
        return browseStorage({
            client: storage.system.connect({ settings, runtime }),
            formats: storage.formats,
            parentId,
            cursor,
        });
    }

    /**
     * A storage source's runtime: SQL over its tables, read from copies of
     * its files at their current versions, each version checked at most
     * once per the source's cache window.
     */
    private createStorageRuntime(
        connection: ExternalConnection,
        integration: LiveIntegration,
        apiSource: ExternalConnectionApiSource,
        runtime: LiveRuntime,
    ): LiveStorageRuntime | undefined {
        const { storage } = integration;
        const copies = this.storageCopies;
        if (!storage || !copies) return undefined;
        return createStorageRuntime({
            storage,
            client: storage.system.connect({ settings: apiSource, runtime }),
            copies,
            source: {
                organizationUuid: connection.organizationUuid,
                projectUuid: connection.projectUuid,
                sourceUuid: connection.externalConnectionUuid,
                versionTtlSeconds: getLiveSourceCacheTtlSeconds(
                    apiSource.connector,
                    connection.cacheTtlSeconds,
                ),
            },
            loadTables: async () =>
                getLiveSourceCatalog(
                    apiSource.connector,
                    await this.externalConnectionModel.getLiveSourceFieldState(
                        connection.externalConnectionUuid,
                    ),
                ).tables,
        });
    }

    private static isPostHogRegion(region: string): region is PostHogRegion {
        return Object.hasOwn(POSTHOG_REGION_ORIGINS, region);
    }

    private getGoogleClient(): {
        clientId: string;
        clientSecret: string;
    } | null {
        const { oauth2ClientId, oauth2ClientSecret } =
            this.lightdashConfig.auth.google;
        return oauth2ClientId && oauth2ClientSecret
            ? { clientId: oauth2ClientId, clientSecret: oauth2ClientSecret }
            : null;
    }

    /** The secret of whichever configured sign-in client issued a connection's tokens. */
    private getOAuthClientSecret(clientId: string): string | null {
        const { oauthClientId, oauthClientSecret } =
            this.lightdashConfig.liveSources.posthog;
        if (clientId === oauthClientId) return oauthClientSecret ?? null;
        const linkedInAds = this.lightdashConfig.liveSources.linkedinAds;
        if (clientId === linkedInAds.oauthClientId) {
            return linkedInAds.oauthClientSecret ?? null;
        }
        const { salesforce } = this.lightdashConfig.liveSources;
        if (clientId === salesforce.oauthClientId) {
            return salesforce.oauthClientSecret ?? null;
        }
        const google = this.getGoogleClient();
        return google && clientId === google.clientId
            ? google.clientSecret
            : null;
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
        if (!ExternalConnectionService.isPostHogRegion(region)) {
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
            ExternalConnectionService.assertSamePostHogSource(existing, {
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
            ExternalConnectionService.assertSamePostHogSource(existing, {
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
            this.analytics.track({
                event: 'external_connection.updated',
                userId: account.user.id,
                properties: {
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    externalConnectionUuid: existing.externalConnectionUuid,
                    ...ExternalConnectionService.kindProperties(updated),
                },
            });
            if (targetLabel) {
                await this.externalConnectionModel.saveLiveSourceTargetLabel(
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
        this.analytics.track({
            event: 'external_connection.created',
            userId: account.user.id,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                externalConnectionUuid: connection.externalConnectionUuid,
                ...ExternalConnectionService.kindProperties(connection),
                authType: connection.type,
            },
        });
        if (targetLabel) {
            await this.externalConnectionModel.saveLiveSourceTargetLabel(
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
            ExternalConnectionService.assertSameLinkedInAdsSource(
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
            ExternalConnectionService.assertSameSalesforceSource(existing, {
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
                'Salesforce signed in without a My Domain URL Lightdash can call. Check the org has My Domain deployed.',
            );
        }
        if (!grant.tokens.refreshToken) {
            throw new WarehouseConnectionError(
                'Salesforce did not grant a refresh token. Add the "Perform requests at any time (refresh_token, offline_access)" scope to the Connected App.',
            );
        }
        if (session.connectionUuid) {
            ExternalConnectionService.assertSameSalesforceSource(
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
                    existingApiSource: existing.apiSource,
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
            /** On a reconnect: the source's settings, which a reconnect keeps. */
            existingApiSource?: ExternalConnectionApiSource | null;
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
            apiSource: google.toApiSource(args.choice, args.existingApiSource),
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

    private static signInExpiredError(connection: ExternalConnection) {
        return new WarehouseConnectionError(
            `The sign-in for live source "${connection.name}" expired or was revoked. Reconnect it in Live sources.`,
        );
    }

    /**
     * A usable access token. Refreshes run under the secret's row lock:
     * refresh tokens rotate, so two concurrent refreshes would lock each other out.
     */
    private async getAuthorizationCodeAccessToken(
        connection: ExternalConnection,
        secret: string | null,
        rejectedAccessToken: string | null,
    ): Promise<string> {
        const stored = parseStoredOAuthTokens(secret);
        if (!stored || !connection.oauthTokenUrl || !connection.oauthClientId) {
            throw ExternalConnectionService.signInExpiredError(connection);
        }
        if (
            rejectedAccessToken === null &&
            isAccessTokenFresh(stored, Date.now())
        ) {
            return stored.accessToken;
        }
        const knownAccessToken = rejectedAccessToken ?? stored.accessToken;
        const client: OAuthAuthorizationCodeClientConfig = {
            tokenUrl: connection.oauthTokenUrl,
            clientId: connection.oauthClientId,
            clientSecret: this.getOAuthClientSecret(connection.oauthClientId),
        };

        let latestSecret: string | null;
        try {
            latestSecret =
                await this.externalConnectionModel.updateSecretLocked(
                    connection.externalConnectionUuid,
                    async (current) => {
                        const latest = parseStoredOAuthTokens(current);
                        // Another request refreshed while this one waited for the lock.
                        if (
                            latest &&
                            latest.accessToken !== knownAccessToken &&
                            isAccessTokenFresh(latest, Date.now())
                        ) {
                            return null;
                        }
                        if (!latest?.refreshToken) {
                            throw new OAuthGrantRejectedError(
                                'No refresh token is stored',
                            );
                        }
                        return serializeStoredOAuthTokens(
                            await this.oauthAuthorizationCodeTokenClient.refresh(
                                client,
                                latest.refreshToken,
                            ),
                        );
                    },
                );
        } catch (error) {
            if (error instanceof OAuthGrantRejectedError) {
                throw ExternalConnectionService.signInExpiredError(connection);
            }
            this.logger.warn(
                `Refreshing the access token of connection ${
                    connection.externalConnectionUuid
                } failed: ${getErrorMessage(error)}`,
            );
            throw new UnexpectedServerError(
                `Could not refresh the sign-in for live source "${connection.name}". Try again shortly.`,
            );
        }
        const latest = parseStoredOAuthTokens(latestSecret);
        if (!latest) {
            throw ExternalConnectionService.signInExpiredError(connection);
        }
        return latest.accessToken;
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
                this.executeExternalFetch(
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
                ? await this.apiSourceCallLimiter.run(
                      getCallTarget(
                          ExternalConnectionService.getRateLimitTarget(
                              connection,
                              apiSource,
                          ),
                          req.path,
                      ),
                      fetchOnce,
                      {
                          onLimitReached: (reached) =>
                              this.trackReachedRateLimit(
                                  account,
                                  connection,
                                  reached,
                              ),
                      },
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
     * Validate + build + inject + fetch + bound. NO authz, NO rate limit, NO
     * alias resolution — those live in the caller so M5's testConnection can
     * reuse this exact path with an admin-supplied connection.
     */
    private async executeExternalFetch(
        connection: ExternalConnection,
        secret: string | null,
        req: {
            method: ExternalConnectionMethod;
            path: string;
            query?: Record<string, string>;
            /** Set only by connectors, never by a proxy caller. */
            rawQuery?: string;
            body?: unknown;
            /** A file download: the body comes back as a Buffer. Set only by connectors. */
            binary?: boolean;
        },
        context: {
            account: Account;
            appUuid: string | null;
            /** A live source's rules, when the caller already read them. */
            liveAccessRules?: LiveAccessRule[];
            /** Set by the integration transport, which may wait longer than other callers. */
            maxTimeoutMs?: number;
        },
    ): Promise<{
        response: ExternalFetchResponse;
        requestBytes: number;
        responseBytes: number;
    }> {
        // Validate + normalize the path against the allowlist. A live
        // source allows a method and path together, by its access rules.
        const liveAccessRules = connection.apiSource
            ? (context.liveAccessRules ??
              (await this.getLiveAccessRules(connection)))
            : null;
        const validatedPath = normalizeAndValidatePath(
            req.path,
            liveAccessRules
                ? (path) =>
                      findAccessRule(liveAccessRules, {
                          method: req.method as LiveAccessRule['method'],
                          path,
                      }) !== undefined
                : connection.allowedPathPrefixes,
        );

        // Start from the app's query; add api_key-in-query if configured.
        const query: Record<string, string> = { ...(req.query ?? {}) };
        const headers: Record<string, string> = {};
        let oauthAccessToken: string | null = null;

        // Admin-configured static headers (e.g. anthropic-version), applied
        // BEFORE auth and Content-Type so proxy-set headers always win.
        // Re-validated at send time so a bad stored row fails closed.
        if (connection.customHeaders) {
            validateCustomHeaders(
                connection.customHeaders,
                connection.apiKeyLocation === 'header'
                    ? connection.apiKeyName
                    : null,
            );
            Object.assign(headers, connection.customHeaders);
        }

        if (connection.type === 'bearer_token') {
            // Fail closed: an authenticated connection must never fall through
            // to an unauthenticated upstream call.
            if (!secret) {
                throw new ParameterError(
                    'Connection is missing its bearer token',
                );
            }
            headers.Authorization = `Bearer ${secret}`;
        } else if (connection.type === 'api_key') {
            if (!secret || !connection.apiKeyName) {
                throw new ParameterError(
                    'Connection is missing its api key configuration',
                );
            }
            if (connection.apiKeyLocation === 'header') {
                // Stored config controls this header name, and the proxy is
                // where it becomes an outbound request — reject sensitive and
                // hop-by-hop headers (Host, Cookie, Content-Length, ...).
                assertSafeApiKeyHeaderName(connection.apiKeyName);
                headers[connection.apiKeyName] = secret;
            } else if (connection.apiKeyLocation === 'query') {
                query[connection.apiKeyName] = secret;
            } else {
                throw new ParameterError(
                    'Connection has an invalid api key location',
                );
            }
        } else if (connection.type === 'google_service_account') {
            // Fail closed: mint a short-lived Google access token from the stored
            // service account keyfile + scopes and inject it as a bearer token.
            if (!secret) {
                throw new ParameterError(
                    'Connection is missing its service account key',
                );
            }
            const scopes = connection.oauthScopes ?? [];
            if (scopes.length === 0) {
                throw new ParameterError(
                    'Connection is missing its OAuth scopes',
                );
            }
            let accessToken: string;
            try {
                accessToken = await this.googleTokenProvider.getAccessToken(
                    secret,
                    scopes,
                );
            } catch {
                // No library/upstream detail reaches the client.
                throw new ParameterError(
                    'Failed to obtain Google access token',
                );
            }
            headers.Authorization = `Bearer ${accessToken}`;
        } else if (connection.type === 'oauth_client_credentials') {
            if (
                !secret ||
                !connection.oauthTokenUrl ||
                !connection.oauthClientId ||
                !connection.oauthClientAuthMethod
            ) {
                throw new ParameterError(
                    'Connection is missing its OAuth client credentials configuration',
                );
            }
            try {
                oauthAccessToken =
                    await this.oauthClientCredentialsTokenProvider.getAccessToken(
                        {
                            tokenUrl: connection.oauthTokenUrl,
                            clientId: connection.oauthClientId,
                            clientAuthMethod: connection.oauthClientAuthMethod,
                            scopes: connection.oauthScopes ?? [],
                        },
                        secret,
                    );
                headers.Authorization = `Bearer ${oauthAccessToken}`;
            } catch {
                throw new ParameterError('Failed to obtain OAuth access token');
            }
        } else if (connection.type === 'oauth_authorization_code') {
            oauthAccessToken = await this.getAuthorizationCodeAccessToken(
                connection,
                secret,
                null,
            );
            headers.Authorization = `Bearer ${oauthAccessToken}`;
        }
        // type === 'none' → no auth injected.

        // Identity comes only from the authenticated principal and the resolved
        // connection/app context. Missing attributes are omitted, not invented.
        // In particular, embed user IDs are not Lightdash user UUIDs.
        if (connection.forwardUserIdentity === true) {
            const { user } = context.account;
            headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.organizationId] =
                connection.organizationUuid;
            headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.projectId] =
                connection.projectUuid;
            if (context.appUuid) {
                headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.appId] =
                    context.appUuid;
            }
            if (user.type === 'registered') {
                headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.userId] =
                    user.userUuid;
            }
            if (user.email) {
                headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.userEmail] =
                    user.email;
            }
        }

        // Build the outbound URL server-side (host pinned to origin).
        let url: string;
        try {
            url = buildOutboundUrl(
                connection.origin,
                validatedPath,
                query,
                req.rawQuery,
            );
        } catch (error) {
            if (error instanceof ParameterError) {
                throw error;
            }
            throw new ParameterError('Failed to build outbound URL');
        }

        // Cap the serialized query string length for all methods (incl. GET).
        const urlObj = new URL(url);
        if (
            Buffer.byteLength(urlObj.search, 'utf8') >
            connection.requestMaxBytes
        ) {
            throw new ParameterError(
                `Query string exceeds the maximum of ${connection.requestMaxBytes} bytes`,
            );
        }

        // Non-GET body: server-serialized JSON with server-set Content-Type.
        let body: string | undefined;
        let requestBytes = 0;
        if (req.method !== 'GET') {
            const serialized = serializeRequestBody(req.body);
            if (serialized.bytes > connection.requestMaxBytes) {
                throw new ParameterError(
                    `Request body exceeds the maximum of ${connection.requestMaxBytes} bytes`,
                );
            }
            body = serialized.json;
            requestBytes = serialized.bytes;
            headers['Content-Type'] = 'application/json';
        }

        // Delegate to the SSRF-hardened fetch
        const fetchResource = () =>
            secureFetch(url, {
                method: req.method,
                body,
                headers,
                timeoutMs: connection.timeoutMs,
                maxTimeoutMs: context.maxTimeoutMs,
                // A file can be larger than an API response
                maxResponseBytes: req.binary
                    ? Math.max(
                          connection.responseMaxBytes,
                          this.lightdashConfig.liveSources.storage
                              .maxFileSizeBytes,
                      )
                    : connection.responseMaxBytes,
                allowedContentTypes: connection.allowedContentTypes,
                allowedPrivateHostCidrs: this.allowedPrivateHostCidrs,
                binary: req.binary,
                followSignedRedirect: req.binary,
            });

        let fetched;
        try {
            fetched = await fetchResource();

            // A resource server can revoke a cached token before its advertised
            // expiry. Refresh and replay once; never loop on persistent 401s.
            if (
                fetched.status === 401 &&
                connection.type === 'oauth_client_credentials' &&
                secret &&
                connection.oauthTokenUrl &&
                connection.oauthClientId &&
                connection.oauthClientAuthMethod
            ) {
                const oauthConfig: OAuthClientCredentialsConfig = {
                    tokenUrl: connection.oauthTokenUrl,
                    clientId: connection.oauthClientId,
                    clientAuthMethod: connection.oauthClientAuthMethod,
                    scopes: connection.oauthScopes ?? [],
                };
                if (oauthAccessToken) {
                    this.oauthClientCredentialsTokenProvider.invalidateAccessToken(
                        oauthConfig,
                        secret,
                        oauthAccessToken,
                    );
                }
                oauthAccessToken =
                    await this.oauthClientCredentialsTokenProvider.getAccessToken(
                        oauthConfig,
                        secret,
                    );
                headers.Authorization = `Bearer ${oauthAccessToken}`;
                fetched = await fetchResource();
            } else if (
                fetched.status === 401 &&
                connection.type === 'oauth_authorization_code' &&
                oauthAccessToken
            ) {
                oauthAccessToken = await this.getAuthorizationCodeAccessToken(
                    connection,
                    secret,
                    oauthAccessToken,
                );
                headers.Authorization = `Bearer ${oauthAccessToken}`;
                fetched = await fetchResource();
            }
        } catch (error) {
            // SecureFetchError propagates: the caller decides how much detail
            // to expose (runtime proxy: reason only; admin test tool: message).
            if (error instanceof SecureFetchError) {
                throw error;
            }
            throw new ParameterError('Upstream request failed');
        }

        // Parse body by content type. Recognize application/json and any
        // structured-syntax "+json" suffix (RFC 6839), e.g. application/geo+json.
        const mediaType = fetched.contentType
            .split(';')[0]
            .trim()
            .toLowerCase();
        const isJson =
            mediaType === 'application/json' || mediaType.endsWith('+json');
        // An upstream can echo request headers. Remove the exact minted token
        // before any response reaches an app, browser, or saved test sample.
        const safeBodyText = oauthAccessToken
            ? fetched.bodyText.split(oauthAccessToken).join('[REDACTED]')
            : fetched.bodyText;
        let parsedBody: unknown = fetched.bodyBytes ?? safeBodyText;
        if (isJson && !fetched.bodyBytes) {
            try {
                parsedBody = JSON.parse(safeBodyText);
            } catch {
                parsedBody = safeBodyText; // fall back to raw string
            }
        }

        return {
            response: {
                status: fetched.status,
                contentType: fetched.contentType,
                headers: filterExternalResponseHeaders({
                    headers: fetched.headers,
                    requestUrl: url,
                    queryApiKeyName:
                        connection.type === 'api_key' &&
                        connection.apiKeyLocation === 'query'
                            ? connection.apiKeyName
                            : null,
                }),
                body: parsedBody,
            },
            requestBytes,
            responseBytes:
                fetched.bodyBytes?.length ??
                Buffer.byteLength(fetched.bodyText, 'utf8'),
        };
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
            const { response } = await this.executeExternalFetch(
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
            await this.assertLiveIntegrationEnabled(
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
            await this.assertLiveIntegrationEnabled(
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
