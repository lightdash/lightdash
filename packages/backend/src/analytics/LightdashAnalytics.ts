/// <reference path="../@types/rudder-sdk-node.d.ts" />
import {
    Account,
    AdminNotificationType,
    AgentIdentityConnectEntryPoint,
    AgentIdentityConnectFailureReason,
    AI_WRITEBACK_STAGES,
    AiAccessRefusalReason,
    AiAgentSkillVersionSource,
    AiCreditAllowanceAlertThreshold,
    AnyType,
    ApiConnectorType,
    CacheMetadata,
    CartesianSeriesType,
    ChartKind,
    ChartType,
    ContentReviewContentType,
    ContentReviewNotificationEvent,
    ContentType,
    DbtProjectType,
    ExternalSourceScope,
    ExternalSourceType,
    getRequestMethod,
    InviteLinkPurpose,
    LightdashAppUuidHeader,
    LightdashInstallType,
    LightdashMode,
    LightdashPage,
    LightdashRequestMethodHeader,
    LightdashUser,
    LiveSourceErrorCode,
    LiveSourceErrorOrigin,
    LiveSourceRefusalCode,
    MergeJoinType,
    MergeQueryErrorKind,
    MobileAppPlatform,
    OpenIdIdentityIssuerType,
    OrganizationMemberRole,
    PinnedItem,
    ProjectMemberRole,
    QueryExecutionContext,
    QueryHistoryStatus,
    QuerySurface,
    RequestMethod,
    SchedulerFormat,
    SchedulerResourceType,
    SearchItemType,
    TableSelectionType,
    ValidateProjectPayload,
    WarehouseTypes,
    type AgentActorSurface,
    type AgentSuggestionsResponseSource,
    type AgentSuggestionsSource,
    type AiAgentMemoryConsolidationTrigger,
    type AiAgentMemoryScope,
    type AiAgentMemoryStatus,
    type AiAgentReviewItemStatus,
    type AiAgentReviewItemWritebackBlockedReason,
    type AiAgentReviewItemWritebackStrategy,
    type AiAgentRootCause,
    type AiDeepResearchEntryPoint,
    type AiDeepResearchFailureStage,
    type AiDeepResearchTerminalReason,
    type AiDeepResearchTerminalStatus,
    type AiIdentitySource,
    type AiRouterDecisionConfidence,
    type AiRouterRouteNextAction,
    type AiWritebackFailureStage,
    type AiWritebackWorkstream,
    type AnalyticsProjectView,
    type AppVersionDependencyEntry,
    type DataAppClaudeEffort,
    type DataAppClaudeModel,
    type DataAppCodingAgent,
    type DataAppCodingAgentModel,
    type DataAppCompactionResult,
    type DataAppCreationExperience,
    type DataAppTemplate,
    type DataAppViewContext,
    type DataAppViewOutcome,
    type EmbeddedUsageAttribution,
    type FunnelChartDataInput,
    type MapChartLocation,
    type MapChartType,
    type MapTileBackground,
    type PersistentDownloadFileAccessMode,
    type PlaygroundProjectTrigger,
    type PullRequestProvider,
    type ResultsCacheStatsDays,
    type SearchSource,
    type SemanticLayerApplyMode,
    type SemanticQueryUsage,
    type SqlApprovalToolName,
    type WarehousePhaseTimings,
} from '@lightdash/common';
import Analytics, {
    Track as AnalyticsTrack,
} from '@rudderstack/rudder-sdk-node';
import { EventEmitter } from 'events';
import { Request } from 'express';
import ExecutionContext from 'node-execution-context';
import { v4 as uuidv4 } from 'uuid';
import { LightdashConfig } from '../config/parseConfig';
import { type ExternalConnectionEvent } from '../ee/analytics';
import { type SuggestionFallbackReason } from '../ee/services/ai/agents/suggestionErrors';
import type { AiAgentToolCallCompletedProperties } from '../ee/services/ai/analytics/toolCallEvent';
import Logger from '../logging/logger';
import type { ExecutionContextInfo } from '../logging/winston';
import type { FeatureFlagCheckAggregateEntry } from '../models/FeatureFlagModel/flagCheckAggregator';
import type { QueryCostEstimateSource } from '../services/AsyncQueryService/queryCostEstimateTypes';
import { type PersistentDownloadFileSource } from '../services/PersistentDownloadFileService/PersistentDownloadFileService';
import type { LiveQueryOutcome } from '../services/QuerySourceService/live/query/outcome';
import type { LiveQueryShape } from '../services/QuerySourceService/live/query/queryShape';
import { VERSION } from '../version';
import {
    isAiUsageEvent,
    omitExternalUserId,
    type AiKeyManagement,
    type AiUsageEvent,
} from './aiUsage';
import { getEmbeddedUsageAttribution } from './embeddedUsage';
import type { ContentViewMetadata } from './eventStream/contentViewsStream';
import type { EventStreamSink } from './eventStream/EventStreamSink';
import type {
    UpgradeEventName,
    UpgradeEventProperties,
} from './upgradeTelemetryEvents';

type Identify = {
    userId: string;
    traits: {
        email?: string;
        first_name?: string;
        last_name?: string;
        is_tracking_anonymized: boolean;
        is_marketing_opted_in?: boolean;
    };
};
export type BaseTrack = Omit<AnalyticsTrack, 'context'>;
export const ANONYMOUS_TRACKING_UUID = '00000000-0000-0000-0000-000000000000';
// Every flow is the new onboarding; the property stays so events keep their shape
export type OnboardingFlow = 'new';
export type OneTimePasscodePurpose =
    | 'signup_verification'
    | 'login'
    | 'email_change';
export type OneTimePasscodeFailureReason =
    | 'invalid'
    | 'expired'
    | 'max_attempts';
type Group = {
    userId: string;
    groupId: string;
    traits: {
        name?: string;
    };
};
type TrackSimpleEvent = BaseTrack & {
    event:
        | 'password.updated'
        | 'invite_link.all_revoked'
        | 'password_reset_link.created'
        | 'password_reset_link.used'
        | 'personal_access_token.deleted'
        | 'personal_access_token.rotated';
};

type InviteLinkCreatedEvent = BaseTrack & {
    event: 'invite_link.created';
    properties: {
        organizationId: string;
        purpose: InviteLinkPurpose;
    };
};

type PersonalAccessTokenEvent = BaseTrack & {
    event: 'personal_access_token.created';
    properties: {
        userId: string;
        autoGenerated: boolean;
        method: RequestMethod;
    };
};

type DbtCloudIntegration = BaseTrack & {
    event: 'dbt_cloud_integration.updated' | 'dbt_cloud_integration.deleted';
    properties: {
        projectId: string;
    };
};

type LoginEvent = BaseTrack & {
    event: 'user.logged_in';
    properties: {
        loginProvider:
            | 'password'
            | 'email_otp'
            | 'invite_link'
            | OpenIdIdentityIssuerType;
    };
};

type IdentityLinkedEvent = BaseTrack & {
    event: 'user.identity_linked' | 'user.identity_removed';
    properties: {
        loginProvider: OpenIdIdentityIssuerType;
    };
};

export type CreateUserEvent = BaseTrack & {
    event: 'user.created';
    userId?: string;
    properties: {
        createdUserId: string;
        organizationId: string | undefined; // undefined because they can join an org later
        userConnectionType:
            | 'password'
            | 'email_only'
            | OpenIdIdentityIssuerType;
    } & (
        | {
              context: 'registration' | 'accept_invite';
              onboardingFlow: OnboardingFlow;
              isOrganizationCreator: boolean;
          }
        | { context: 'scim' }
    );
};

export type DeleteUserEvent = BaseTrack & {
    event: 'user.deleted';
    userId?: string;
    properties: {
        context: string; // context on where/why this user was delete
        firstName: string;
        lastName: string;
        email: string | undefined;
        organizationId: string | undefined;
        deletedUserId: string;
        isTrackingAnonymized: boolean;
    };
};

function isUserDeletedEvent(event: BaseTrack): event is DeleteUserEvent {
    return event.event === 'user.deleted';
}

export type UpdateUserEvent = BaseTrack & {
    event: 'user.updated';
    userId?: string;
    properties: Omit<LightdashUser, 'userUuid' | 'organizationUuid'> & {
        updatedUserId: string;
        organizationId: string | undefined;
        jobTitle?: string;
        context: string; // context on where/why this user was updated
    };
};

type HearAboutUsSubmittedEvent = BaseTrack & {
    event: 'hear_about_us.submitted';
    userId: string;
    properties: {
        organizationId: string;
        onboardingFlow: OnboardingFlow;
        answered: boolean;
        answer: string | null;
    };
};

function isUserUpdatedEvent(event: BaseTrack): event is UpdateUserEvent {
    return event.event === 'user.updated';
}

type VerifiedUserEvent = BaseTrack & {
    event: 'user.verified';
    properties: {
        isTrackingAnonymized: boolean;
        email?: string;
        location: 'onboarding' | 'settings';
        method: 'otp' | 'link' | 'sso';
        onboardingFlow: OnboardingFlow;
    };
};

type OneTimePasscodeSentEvent = BaseTrack & {
    event: 'one_time_passcode.sent';
    userId: string;
    properties: {
        purpose: OneTimePasscodePurpose;
        isResend: boolean;
        onboardingFlow: OnboardingFlow;
    };
};

type OneTimePasscodeFailedEvent = BaseTrack & {
    event: 'one_time_passcode.failed';
    userId: string;
    properties: {
        purpose: OneTimePasscodePurpose;
        reason: OneTimePasscodeFailureReason;
        onboardingFlow: OnboardingFlow;
    };
};

function isUserVerifiedEvent(event: BaseTrack): event is VerifiedUserEvent {
    return event.event === 'user.verified';
}

type OnboardingStepCompletedEvent = BaseTrack & {
    event: 'onboarding.step_completed';
    properties: {
        step:
            | 'signup'
            | 'verified'
            | 'org_created'
            | 'warehouse_connected'
            | 'first_query';
        stepIndex: number;
        onboardingFlow: OnboardingFlow;
        organizationId?: string;
    };
};

type SetupInviteAcceptedEvent = BaseTrack & {
    event: 'setup_invite.accepted';
    userId: string;
    properties: {
        organizationId: string;
        invitePurpose: InviteLinkPurpose.Setup;
        onboardingFlow: OnboardingFlow;
        /** Null for links created before the inviter was stored */
        invitedByUserId: string | null;
    };
};

type UserWarehouseCredentialsEvent = BaseTrack & {
    event:
        | 'user_warehouse_credentials.created'
        | 'user_warehouse_credentials.updated';
    properties: {
        credentialsId: string;
        warehouseType: WarehouseTypes;
    };
};

type UserWarehouseCredentialsDeleteEvent = BaseTrack & {
    event: 'user_warehouse_credentials.deleted';
    properties: {
        credentialsId: string;
    };
};

type MobileAppLinkCreatedEvent = BaseTrack & {
    event: 'mobile_app_link.created';
    properties: {
        userId: string;
        organizationId: string;
        linkUuid: string;
    };
};

type MobileAppLinkOpenedEvent = BaseTrack & {
    event: 'mobile_app_link.opened';
    properties: {
        userId: string;
        organizationId: string;
        linkUuid: string;
        platform: MobileAppPlatform;
        secondsSinceCreated: number;
        isFirstScan: boolean;
    };
};

type WarehouseConnectEvent = BaseTrack & {
    event:
        | 'warehouse_connect_code.created'
        | 'warehouse_connect.deposited'
        | 'warehouse_connect.claimed';
    userId: string;
    properties: {
        organizationId: string;
        userId?: string;
        warehouseType?: WarehouseTypes.SNOWFLAKE;
        authenticationMethod?: 'private_key' | 'password';
    };
};

type MobileSignInCodeEvent = BaseTrack & {
    event:
        | 'mobile_sign_in_code.created'
        | 'mobile_sign_in_code.claimed'
        | 'mobile_sign_in_code.approved'
        | 'mobile_sign_in_code.declined'
        | 'mobile_sign_in_code.redeemed';
    userId: string;
    properties: {
        organizationId: string;
        codeUuid: string;
        reason: 'show' | 'auto_refresh' | null;
        platform: string | null;
        declinedBy: 'web' | 'phone' | 'failed_redeems' | null;
    };
};

export type ConnectionTestStage = 'warehouse' | 'dbt';

export type ConnectionTestErrorCategory =
    | 'authentication'
    | 'network'
    | 'permission'
    | 'not_found'
    | 'timeout'
    | 'dbt'
    | 'unknown';

type WarehouseConnectionTestedEvent = BaseTrack & {
    event: 'warehouse_connection.tested';
    userId: string;
    properties: {
        organizationId: string | null;
        projectId: string | null;
        warehouseType: WarehouseTypes;
        authenticationType: string | null;
        result: 'success' | 'failure';
        stage: ConnectionTestStage;
        errorType?: string;
        errorCategory: ConnectionTestErrorCategory | null;
        context: 'project_create' | 'project_update';
        method: RequestMethod;
        onboardingFlow: OnboardingFlow;
    };
};

type WarehouseProjectAnalyticsProperties =
    WarehouseConnectionAnalyticsProperties & {
        organizationId: string;
        projectId: string;
    };

type WarehouseConnectionEventProperties =
    WarehouseProjectAnalyticsProperties & {
        credentialSource: 'project' | 'organization' | null;
    };

type WarehouseConnectionChangedEvent = BaseTrack & {
    event:
        | 'warehouse_connection.added'
        | 'warehouse_connection.updated'
        | 'warehouse_connection.renamed'
        | 'warehouse_connection.removed';
    userId: string;
    properties: WarehouseConnectionEventProperties & {
        listAllDatabases: boolean | null;
        additionalDatabaseCount: number | null;
        changedCredentials: boolean | null;
        changedDatabaseSettings: boolean | null;
    };
};

type AgentIdentityServiceAccountEventProperties = {
    organizationId: string;
    projectId: string;
    userId: string;
    warehouseType: WarehouseTypes;
};

type AgentIdentityServiceAccountSavedEvent = BaseTrack & {
    event: 'agent_identity.service_account_saved';
    userId: string;
    properties: AgentIdentityServiceAccountEventProperties & {
        operation: 'created' | 'updated';
    };
};

type AgentIdentityServiceAccountTestedEvent = BaseTrack & {
    event: 'agent_identity.service_account_tested';
    userId: string;
    properties: AgentIdentityServiceAccountEventProperties & {
        result: 'success' | 'failure';
        failureReason: 'connection_failed' | 'query_failed' | null;
        credentialSource: 'submitted' | 'saved';
        inheritedFromProjectUuid: string | null;
    };
};

type AgentIdentityServiceAccountDeletedEvent = BaseTrack & {
    event: 'agent_identity.service_account_deleted';
    userId: string;
    properties: AgentIdentityServiceAccountEventProperties;
};

type WarehouseConnectionTestCompletedEvent = BaseTrack & {
    event: 'warehouse_connection.test_completed';
    userId: string;
    properties: WarehouseConnectionEventProperties & {
        operation: 'add' | 'update' | 'switch_preview' | 'switch';
        result: 'success' | 'failure';
        reason: 'connection_test_failed' | 'connection_test_error' | null;
    };
};

type WarehouseConnectionActionRefusedEvent = BaseTrack & {
    event: 'warehouse_connection.action_refused';
    userId: string;
    properties: WarehouseConnectionEventProperties & {
        operation:
            | 'add'
            | 'update'
            | 'remove'
            | 'rebind'
            | 'switch_preview'
            | 'switch';
        reason:
            | 'already_multi'
            | 'unsupported_project'
            | 'organization_credentials'
            | 'license_required'
            | 'feature_disabled'
            | 'warehouse_type_mismatch'
            | 'plan_changed'
            | 'original_connection'
            | 'bound_content'
            | 'name_conflict'
            | 'primary_source';
    };
};

type WarehouseConnectionSwitchEvent = BaseTrack & {
    event:
        | 'warehouse_connections.switch_previewed'
        | 'warehouse_connections.switched_to_multi';
    userId: string;
    properties: WarehouseConnectionEventProperties & {
        originalContentCount: number;
        personalCredentialsUserCount: number;
        listAllDatabases: boolean;
        additionalDatabaseCount: number;
    };
};

type WarehouseConnectionSwitchPreviewFailedEvent = BaseTrack & {
    event: 'warehouse_connections.switch_preview_failed';
    userId: string;
    properties: WarehouseConnectionEventProperties & {
        reason:
            | 'invalid_request'
            | 'name_conflict'
            | 'warehouse_type_mismatch'
            | 'access_denied'
            | 'other';
    };
};

type WarehouseConnectionDbtSourceReboundEvent = BaseTrack & {
    event: 'warehouse_connection.dbt_source_rebound';
    userId: string;
    properties: WarehouseConnectionEventProperties & {
        dbtSourceId: string;
        previousWarehouseConnectionId: string | null;
    };
};

type WarehouseConnectionCompileWarningEvent = BaseTrack & {
    event: 'warehouse_connection.compile_warning';
    properties: WarehouseConnectionEventProperties & {
        reason: 'extra_connection_failed';
        outcome: 'previous_explores_kept';
    };
};

type SqlRunnerDatabaseListEvent = BaseTrack & {
    event: 'sql_runner.database_list_succeeded';
    properties: WarehouseProjectAnalyticsProperties & {
        entryPoint: 'sql_runner_sidebar';
        databaseCount: number;
        truncated: boolean;
        limit: number;
    };
};

type SqlRunnerDatabaseListFailedEvent = BaseTrack & {
    event: 'sql_runner.database_list_failed';
    properties: WarehouseProjectAnalyticsProperties & {
        entryPoint: 'sql_runner_sidebar';
        reason: 'athena_glue_list_databases_denied' | 'other';
    };
};

type WarehouseConnectionCredentialsRequiredEvent = BaseTrack & {
    event: 'warehouse_connection.credentials_required';
    properties: WarehouseProjectAnalyticsProperties & {
        entryPoint: 'query';
        reason:
            | 'missing_personal_credentials'
            | 'host_mismatch'
            | 'service_account_requires_personal_credentials';
    };
};

type ProjectDeploymentEvent = BaseTrack & {
    event: 'project.deployment_succeeded';
    properties: WarehouseProjectAnalyticsProperties & {
        entryPoint: 'cli_source';
        reason: null;
    };
};

type ProjectDeploymentFailedEvent = BaseTrack & {
    event: 'project.deployment_failed';
    properties: WarehouseProjectAnalyticsProperties & {
        entryPoint: 'cli_source';
        reason:
            | 'source_not_found'
            | 'target_mismatch'
            | 'incomplete_source'
            | 'other';
    };
};

type ContentAsCodeConnectionBindingUploadRefusedEvent = BaseTrack & {
    event: 'content_as_code.connection_binding_upload_refused';
    userId: string;
    properties: WarehouseConnectionEventProperties & {
        contentType: 'chart' | 'dashboard';
        reason: 'connection_not_found' | 'connection_outside_project';
    };
};

type UserJoinOrganizationEvent = BaseTrack & {
    event: 'user.joined_organization';
    properties: {
        organizationId: string;
        role: OrganizationMemberRole;
        projectIds: string[];
    };
};

type UserLeftOrganizationEvent = BaseTrack & {
    event: 'user.left_organization';
    userId: string;
    properties: {
        organizationId: string;
        wasOrganizationAdmin: boolean;
    };
};

export const getContextFromHeader = (req: Request) => {
    const method = getRequestMethod(req.header(LightdashRequestMethodHeader));
    switch (method) {
        case RequestMethod.CLI:
        case RequestMethod.CLI_CI:
            return QueryExecutionContext.CLI;
        case RequestMethod.GSHEETS_ADDON:
            return QueryExecutionContext.GSHEETS_ADDON;
        case RequestMethod.DESKTOP:
            return QueryExecutionContext.DESKTOP;
        case RequestMethod.UNKNOWN:
            // The data app SDK bridge sends no request method, only the app header
            return req.header(LightdashAppUuidHeader)
                ? QueryExecutionContext.DATA_APP
                : QueryExecutionContext.API;
        default:
            return undefined;
    }
};

export const getContextFromQueryOrHeader = (
    req: Request,
): QueryExecutionContext | undefined => {
    const context: QueryExecutionContext | undefined =
        typeof req.query.context === 'string'
            ? (req.query.context as QueryExecutionContext)
            : undefined;
    if (context) {
        for (const [key, value] of Object.entries(QueryExecutionContext)) {
            if (value.toLowerCase() === context.toLowerCase()) {
                return value as QueryExecutionContext;
            }
        }
        console.warn('Invalid query execution context', context);
    }
    return getContextFromHeader(req);
};

export type MetricQueryExecutionProperties = {
    exploreName: string;
    dashboardId: string | null;
    chartId?: string;
    metricsCount: number;
    dimensionsCount: number;
    tableCalculationsCount: number;
    tableCalculationsPercentFormatCount: number;
    tableCalculationsCurrencyFormatCount: number;
    tableCalculationsNumberFormatCount: number;
    tableCalculationCustomFormatCount: number;
    filtersCount: number;
    convertTimezoneOptOutFiltersCount: number;
    sortsCount: number;
    additionalMetricsCount: number;
    additionalMetricsFilterCount: number;
    additionalMetricsPercentFormatCount: number;
    additionalMetricsCurrencyFormatCount: number;
    additionalMetricsNumberFormatCount: number;
    additionalMetricsCustomFormatCount: number;
    periodOverPeriodMetricsCount: number;
    numFixedWidthBinCustomDimensions: number;
    numFixedBinsBinCustomDimensions: number;
    numCustomRangeBinCustomDimensions: number;
    numCustomSqlDimensions: number;
    dateZoomGranularity: string | null;
    timezone?: string;
    virtualViewId?: string;
    metricOverridesCount: number;
    limit: number;
    parametersCount: number;
    semiAdditiveMetricsCount: number;
    levelOfDetailMetricsCount: number;
};

type PaginatedMetricQueryExecutionProperties =
    MetricQueryExecutionProperties & {
        queryId: string;
        warehouseType: WarehouseTypes;
        resolvedQueryTimezone: string | null;
        dataTimezone: string | null;
    };

type SqlExecutionProperties = {
    sqlChartId?: string;
    usingStreaming: boolean;
};

export type WarehouseConnectionAnalyticsProperties = {
    warehouseConnectionId: string | null;
    connectionKind: 'primary' | 'extra' | null;
    warehouseType: WarehouseTypes | null;
    connectionCount: number | null;
};

type QueryExecutionEvent = BaseTrack & {
    event: 'query.executed';
    properties: {
        inheritedFromProjectUuid: string | null;
        context: QueryExecutionContext;
        organizationId: string;
        projectId: string;
        onboardingFlow: OnboardingFlow;
        executionSource?: QueryExecutionSource;
        cacheMetadata?: CacheMetadata;
    } & WarehouseConnectionAnalyticsProperties &
        (
            | PaginatedMetricQueryExecutionProperties
            | MetricQueryExecutionProperties
            | SqlExecutionProperties
        );
};

type QueryExecutionSource =
    | 'warehouse'
    | 'pre_aggregate_duckdb'
    | 'pre_aggregate_warehouse'
    | 'external_source_duckdb'
    | 'composer_duckdb'
    | 'live_source';

type QueryReadyEvent = BaseTrack & {
    event: 'query.ready';
    properties: {
        inheritedFromProjectUuid: string | null;
        queryId: string;
        organizationId: string;
        projectId: string;
        warehouseType: WarehouseTypes;
        executionSource: QueryExecutionSource;
        warehouseExecutionTimeMs: number | null;
        totalRowCount: number | null;
        columnsCount: number | null;
    };
};

type QueryErrorEvent = BaseTrack & {
    event: 'query.error';
    properties: {
        inheritedFromProjectUuid: string | null;
        queryId: string;
        organizationId: string;
        projectId: string;
        warehouseType: WarehouseTypes | undefined;
        executionSource: QueryExecutionSource;
    };
};

/**
 * Single terminal event per async query, emitted once the outcome is known
 * (warehouse completion, cache hit, or pre-execution error). This is the
 * only query event consumed by the usage event stream sink.
 */
export type QueryCompletedEvent = BaseTrack & {
    event: 'query.completed';
    properties: {
        inheritedFromProjectUuid: string | null;
        queryId: string;
        organizationId: string;
        projectId: string;
        isPreviewProject: boolean;
        status: 'success' | 'error';
        context: QueryExecutionContext;
        onboardingFlow: OnboardingFlow;
        exploreName: string | null;
        chartId: string | null;
        dashboardId: string | null;
        cacheHit: boolean;
        executionSource: QueryExecutionSource | null;
        warehouseType: WarehouseTypes | null;
        connectionWarehouseType: WarehouseTypes | null;
        warehouseConnectionId: string | null;
        connectionKind: 'primary' | 'extra' | null;
        connectionCount: number | null;
        responseTimeMs?: number | null;
        responseTimingBasis?: 'request' | 'query_submission' | null;
        workloadOrigin?: string;
        dashboardTileId?: string | null;
        chartKind?: 'classic_chart' | 'composer_chart' | null;
        appId?: string | null;
        appVersion?: number | null;
        requestId?: string | null;
        parentOperationId?: string | null;
        initiatingActorType?: string | null;
        schedulerId?: string | null;
        /** Usage-store only; stripped before product analytics/event metrics. */
        semanticUsage?: SemanticQueryUsage;
        /** Usage-store only; stripped before product analytics/event metrics. */
        embeddedUsage?: EmbeddedUsageAttribution;
        /** Usage-store only; never sent to product analytics/event metrics. */
        errorMessage?: string | null;
        warehouseExecutionTimeMs: number | null;
        // Phase breakdown of warehouseExecutionTimeMs. Absent phases mean the
        // adapter does not report them.
        warehousePhaseTimings: WarehousePhaseTimings | null;
        totalRowCount: number | null;
        columnsCount: number | null;
        // Set only when executionSource is 'live_source'.
        integration?: ApiConnectorType;
        apiQueryOutcome?: LiveQueryOutcome;
        /** Set only when a live_source query failed. */
        errorCode?: LiveSourceErrorCode;
        errorOrigin?: LiveSourceErrorOrigin;
        truncated?: boolean;
    };
};

/** One reason Lightdash refused a live source query before calling its API. */
export type LiveSourceQueryRefusedEvent = BaseTrack & {
    event: 'live_source.query_refused';
    properties: {
        organizationId: string;
        projectId: string;
        externalConnectionUuid: string;
        integration: ApiConnectorType;
        exploreName: string;
        errorOrigin: 'refused';
        errorCode: LiveSourceRefusalCode;
        fieldId: string | null;
        /** What the query asked for, with no filter values or custom SQL. */
        queryShape: LiveQueryShape;
        querySurface: QuerySurface | null;
        context: QueryExecutionContext;
    };
};

/** One composer batch; counts say which sources a question combined. */
export type QuerySourcesSubmittedEvent = BaseTrack & {
    event: 'query_sources.submitted';
    properties: {
        organizationId: string;
        projectId: string;
        context: QueryExecutionContext;
        aiAgentId: string | null;
        threadId: string | null;
        promptId: string | null;
        nodeCount: number;
        semanticLayerNodeCount: number;
        sqlNodeCount: number;
        duckdbNodeCount: number;
        externalNodeCount: number;
        pythonNodeCount: number;
        apiNodeCount: number;
        mergeNodeCount: number;
    };
};

type PreAggregateQueryEvent = BaseTrack & {
    event: 'pre_aggregate.hit' | 'pre_aggregate.miss';
    properties: {
        organizationId: string | undefined;
        projectId: string;
        context: QueryExecutionContext;
        exploreName: string;
        routingTarget: 'warehouse' | 'pre_aggregate' | 'materialization';
        routeMode?: 'required' | 'opportunistic';
        preAggregateName?: string;
        chartId?: string;
        dashboardId?: string;
        missReason?: string;
    };
};

type MaterializationEvent = BaseTrack & {
    event: 'materialization.completed' | 'materialization.failed';
    properties: {
        organizationId: string | undefined;
        materializationUuid: string;
        projectId: string;
        preAggregateDefinitionUuid: string;
        preAggregateName?: string;
        trigger: string;
        queryId?: string;
        materializationStatus?: 'active' | 'superseded' | 'failed';
        queryStatus?: QueryHistoryStatus;
        format?: 'jsonl' | 'parquet';
        rowCount?: number | null;
        columnCount?: number | null;
        totalBytes?: number | null;
        warehouseExecutionTimeMs?: number | null;
        totalDurationMs: number;
        errorMessage?: string;
    };
};

type QueryPageEvent = BaseTrack & {
    event: 'query_page.fetched';
    properties: {
        queryId: string;
        projectId: string;
        warehouseType: WarehouseTypes | null;
        page: number;
        columnsCount: number;
        totalRowCount: number;
        totalPageCount: number;
        resultsPageSize: number;
        resultsPageExecutionMs: number;
        status: QueryHistoryStatus;
        cacheMetadata: Omit<CacheMetadata, 'cacheHit'> | null;
    };
};

type ResultsCacheCreateEvent = BaseTrack & {
    event: 'results_cache.create';
    properties: {
        projectId: string;
        cacheKey: string;
        totalRowCount: number | null;
        createdAt: Date;
        expiresAt: Date;
    };
};

type ResultsCacheWriteEvent = BaseTrack & {
    event: 'results_cache.write';
    properties: {
        queryId: string;
        projectId: string;
        cacheKey: string;
        executionSource: QueryExecutionSource;
        totalRowCount: number | null;
    };
};

type ResultsCacheReadEvent = BaseTrack & {
    event: 'results_cache.read';
    properties: {
        queryId: string;
        projectId: string;
        cacheKey: string;
        page: number;
        requestedPageSize: number;
        rowCount: number;
        resultsPageExecutionMs: number;
    };
};

type ResultsCacheDeleteEvent = BaseTrack & {
    event: 'results_cache.delete';
    properties: {
        queryId: string;
        projectId: string;
        cacheKey: string;
    };
};

type ResultsCacheInvalidatedEvent = BaseTrack & {
    event: 'results_cache.invalidated';
    properties: {
        organizationId: string;
        projectId: string;
        scope: 'project' | 'chart' | 'dashboard' | 'explores';
        contentUuid: string | null;
        trigger?: 'schedule';
        exploreNames?: string[];
    };
};

type ResultsCacheToggledEvent = BaseTrack & {
    event: 'results_cache.toggled';
    properties: {
        organizationId: string;
        projectId: string;
        enabled: boolean;
    };
};

type ResultsCacheTtlUpdatedEvent = BaseTrack & {
    event: 'results_cache.ttl_updated';
    properties: {
        organizationId: string;
        projectId: string;
        // null means the project uses the instance default TTL
        ttlSeconds: number | null;
        previousTtlSeconds: number | null;
    };
};

type ResultsCacheStatsViewedEvent = BaseTrack & {
    event: 'results_cache.stats_viewed';
    properties: {
        organizationId: string;
        projectId: string;
        days: ResultsCacheStatsDays;
    };
};

type ResultsCacheClearScheduleUpdatedEvent = BaseTrack & {
    event: 'results_cache.clear_schedule_updated';
    properties: {
        organizationId: string;
        projectId: string;
        enabled: boolean;
        cron: string;
    };
};

/** The one engine merges run on; kept as a property so the event shape holds. */
export type MergeEngine = 'compose';
export type MergeSourceKind = 'metric' | 'result';
/** The row cap has no compile-time kind: a leg is known to have reached it only once it has run. */
export type MergeRefusalKind = MergeQueryErrorKind | 'row_cap';

export type MergeQueryShapeProperties = {
    organizationId: string;
    projectId: string;
    context: QueryExecutionContext;
    joinType: MergeJoinType;
    sourceKinds: MergeSourceKind[];
    sourceCount: number;
    joinKeyCount: number;
    tableCalculationCount: number;
};

export type MergeQueryExecutedEvent = BaseTrack & {
    event: 'merge_query.executed';
    properties: MergeQueryShapeProperties & {
        queryId: string;
        engine: MergeEngine;
        status: 'ready' | 'error' | 'cancelled';
        /** Whether the merged result itself was served from cache. */
        cacheHit: boolean;
        /** Legs this merge ran; referenced results run nothing. */
        legCount: number;
        legCacheHitCount: number;
        rowCount: number | null;
        /** Submission to terminal state, including waiting on the legs. */
        durationMs: number | null;
        joinExecutionTimeMs: number | null;
    };
};

export type MergeQueryRefusedEvent = BaseTrack & {
    event: 'merge_query.refused';
    properties: MergeQueryShapeProperties & {
        kind: MergeRefusalKind;
        kinds: MergeRefusalKind[];
        refusalCount: number;
        /** Set when the refusal arrived as the merged query's error, as the row cap does. */
        queryId: string | null;
    };
};

export type PgWireAuthMethod = 'service_account' | 'personal_access_token';

export type PgWireAuthenticationFailureReason =
    | 'missing_password'
    | 'invalid_token'
    | 'scim_only_token'
    | 'disabled_for_organization'
    | 'database_not_found'
    | 'database_ambiguous'
    | 'project_inaccessible';

/** `metadata` covers session statements and catalog lookups answered in memory. */
export type PgWireStatementKind = 'explore' | 'schema_probe' | 'metadata';

export type PgWireConnectedEvent = BaseTrack & {
    event: 'pgwire.connected';
    properties: {
        organizationId: string;
        projectId: string;
        authMethod: PgWireAuthMethod;
        applicationName: string | null;
        exploreCount: number;
    };
};

export type PgWireAuthenticationFailedEvent = BaseTrack & {
    event: 'pgwire.authentication_failed';
    properties: {
        /** Known only once the token resolved to an account. */
        organizationId: string | null;
        authMethod: PgWireAuthMethod | null;
        reason: PgWireAuthenticationFailureReason;
        applicationName: string | null;
    };
};

export type PgWireQueryExecutedEvent = BaseTrack & {
    event: 'pgwire.query_executed';
    properties: {
        organizationId: string;
        projectId: string;
        /** Null when the statement failed before it was classified. */
        statementKind: PgWireStatementKind | null;
        exploreName: string | null;
        status: 'success' | 'error';
        /** SQLSTATE returned to the client. */
        errorCode: string | null;
        rowCount: number | null;
        durationMs: number;
        applicationName: string | null;
    };
};

export type QueryCostEstimateAgentRefusedEvent = BaseTrack & {
    event: 'query_cost_estimate.agent_refused';
    properties: {
        organizationId: string;
        projectId: string;
        queryContext: QueryExecutionContext | null;
        queryUuid: string;
        estimatedBytes: number;
        limitBytes: number;
        cacheHit: boolean;
        warehouseType: WarehouseTypes;
    };
};

export type QueryCostEstimateCompletedEvent = BaseTrack & {
    event: 'query_cost_estimate.completed';
    properties: {
        organizationId: string;
        projectId: string;
        source: Exclude<QueryCostEstimateSource, 'agent_limit'>;
        outcome: 'ok' | 'error' | 'unavailable';
        estimatedBytes: number | null;
        confirmEstimatedBytesAbove: number | null;
        requiresConfirmation: boolean | null;
        cacheHit: boolean | null;
        dryRunDurationMs: number | null;
        warehouseType: WarehouseTypes;
    };
};

type SubtotalQueryEvent = BaseTrack & {
    event: 'query.subtotal';
    properties: {
        context: QueryExecutionContext.CALCULATE_SUBTOTAL;
        organizationId: string;
        projectId: string;
        exploreName: string;
        subtotalDimensionGroups: string[];
        subtotalQueryCount: number;
    };
};

type CreateOrganizationEvent = BaseTrack & {
    event: 'organization.created';
    properties: {
        type: string;
        organizationId: string;
        organizationName: string;
        onboardingFlow: OnboardingFlow;
    };
};

type UpdateOrganizationEvent = BaseTrack & {
    event: 'organization.updated';
    properties: {
        type: string;
        organizationId: string;
        organizationName: string;
        defaultProjectUuid: string | undefined;
        defaultColourPaletteUpdated: boolean;
        defaultProjectUuidUpdated: boolean;
    };
};

type DeleteOrganizationEvent = BaseTrack & {
    event: 'organization.deleted';
    properties: {
        type: string;
        organizationId: string;
        organizationName: string;
    };
};

type OrganizationAllowedEmailDomainUpdatedEvent = BaseTrack & {
    event: 'organization_allowed_email_domains.updated';
    properties: {
        organizationId: string;
        emailDomainsCount: number;
        role: OrganizationMemberRole;
        projectIds: string[];
        projectRoles: ProjectMemberRole[];
    };
};

type OrganizationColorPaletteEvent = BaseTrack & {
    event:
        | 'organization_color_palette.created'
        | 'organization_color_palette.activated';
    userId: string;
    properties: {
        organizationId: string;
        colorPaletteId: string;
    };
};

type EmailWhitelabelDomainCreatedEvent = BaseTrack & {
    event: 'email_whitelabel_domain.created';
    properties: {
        organizationId: string;
    };
};

type MetricFlowQueryEvent = BaseTrack & {
    event: 'metricflow_query.executed';
    properties: {
        organizationId: string;
        projectId: string;
    };
};

type ModeDashboardChartEvent = BaseTrack & {
    event: 'dashboard_chart.moved';
    properties: {
        projectId: string;
        savedQueryId: string;
        dashboardId: string;
        spaceId: string;
    };
};

type UpdateSavedChartEvent = BaseTrack & {
    event: 'saved_chart.updated';
    properties: {
        projectId: string;
        savedQueryId: string;
        dashboardId: string | undefined;
        virtualViewId: string | undefined;
        hasRowLimit: boolean;
        rowLimitCount: number | null;
        hasColumnLimit: boolean;
        columnLimit: number | null;
        customColumnWidthsCount: number;
        tableCalculationFunctions: string[];
        hasAverageDistinctAdditionalMetric: boolean;
        numCustomGroupBinCustomDimensions: number;
        // True when a direct dashboard grant was present in the authorizing
        // context; grantOnly when it was the user's only access path.
        viaDashboardGrant: boolean;
        grantOnly: boolean;
    };
};

type SavedChartExploreChangedEvent = BaseTrack & {
    event: 'saved_chart.explore_changed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        savedChartId: string;
    };
};
type DeleteSavedChartEvent = BaseTrack & {
    event: 'saved_chart.deleted';
    properties: {
        projectId: string;
        savedQueryId: string;
        softDelete: boolean;
        viaDashboardGrant: boolean;
        grantOnly: boolean;
    };
};

type RestoredSavedChartEvent = BaseTrack & {
    event: 'saved_chart.restored';
    properties: {
        projectId: string;
        savedQueryId: string;
    };
};

type FormulaTableCalculationSavedEvent = BaseTrack & {
    event: 'formula_table_calculation.saved';
    properties: {
        organizationId: string;
        projectId: string;
        savedChartUuid: string;
        // `created` covers first-time chart creation AND duplication; `updated`
        // covers saveVersion (the path that persists table-calc edits on an
        // existing chart). The two together let us separate adopters from
        // iterators in Lightdash analytics.
        action: 'created' | 'updated';
        formulaCount: number;
        totalTableCalculationCount: number;
    };
};

type SqlTableCalculationSavedEvent = BaseTrack & {
    event: 'sql_table_calculation.saved';
    properties: {
        organizationId: string;
        projectId: string;
        savedChartUuid: string;
        action: 'created' | 'updated';
        sqlCount: number;
        totalTableCalculationCount: number;
    };
};

type TemplateTableCalculationSavedEvent = BaseTrack & {
    event: 'template_table_calculation.saved';
    properties: {
        organizationId: string;
        projectId: string;
        savedChartUuid: string;
        action: 'created' | 'updated';
        templateCount: number;
        totalTableCalculationCount: number;
    };
};

type ChartHistoryEvent = BaseTrack & {
    event: 'saved_chart_history.view';
    properties: {
        projectId: string;
        savedQueryId: string;
        versionCount: number;
    };
};

type ViewChartVersionEvent = BaseTrack & {
    event: 'saved_chart_version.view';
    properties: {
        projectId: string;
        savedQueryId: string;
        versionId: string;
    };
};

type RollbackChartVersionEvent = BaseTrack & {
    event: 'saved_chart_version.rollback';
    properties: {
        projectId: string;
        savedQueryId: string;
        versionId: string;
    };
};

type DashboardHistoryEvent = BaseTrack & {
    event: 'dashboard_history.view';
    properties: {
        projectId: string;
        dashboardId: string;
        versionCount: number;
    };
};

type RollbackDashboardVersionEvent = BaseTrack & {
    event: 'dashboard_version.rollback';
    properties: {
        projectId: string;
        dashboardId: string;
        versionId: string;
    };
};

export type CreateSavedChartVersionEvent = BaseTrack & {
    event: 'saved_chart_version.created';
    properties: {
        title: string;
        description: string | undefined;
        projectId: string;
        savedQueryId: string;
        dimensionsCount: number;
        metricsCount: number;
        filtersCount: number;
        sortsCount: number;
        tableCalculationsCount: number;
        additionalMetricsCount: number;
        periodOverPeriodMetricsCount: number;
        pivotCount: number;
        chartType: ChartType;
        cartesian?: {
            xAxisCount: number;
            yAxisCount: number;
            seriesCount: number;
            seriesTypes: CartesianSeriesType[];
            referenceLinesCount: number;
            margins: string;
            showLegend: boolean;
            hasCustomTooltip: boolean;
            hasDateXAxis: boolean;
        };
        pie?: {
            isDonut: boolean;
        };
        funnel?: {
            dataInput: FunnelChartDataInput | undefined;
        };
        treemap?: {
            visibleMin: number | undefined;
            leafDepth: number | undefined;
            dimensionCount: number;
            startColor: string | undefined;
            endColor: string | undefined;
            useDynamicColors: boolean | undefined;
            startColorThreshold: number | undefined;
            endColorThreshold: number | undefined;
        };
        map?: {
            mapType: MapChartLocation | undefined;
            locationType: MapChartType | undefined;
            hasCustomGeoJson: boolean;
            tileBackground: MapTileBackground | null;
            darkModeTileBackground: MapTileBackground | null;
            savesMapExtent: boolean;
        };
        table?: {
            conditionalFormattingRulesCount: number;
            hasMetricsAsRows: boolean;
            hasRowCalculation: boolean;
            hasColumnCalculations: boolean;
        };
        bigValue?: {
            hasBigValueComparison?: boolean;
        };
        custom?: {
            size: number;
            type: string;
        };
        // Join key linking a saved chart to its data app viz
        dataAppViz?: {
            dataAppVizUuid: string;
            mappedFieldCount: number;
            changedOptionCount: number;
        };
        numFixedWidthBinCustomDimensions: number;
        numFixedBinsBinCustomDimensions: number;
        numCustomRangeBinCustomDimensions: number;
        numCustomGroupBinCustomDimensions: number;
        numCustomSqlDimensions: number;
        parametersCount: number;
        hasRowLimit: boolean;
        rowLimitCount: number | null;
        hasColumnLimit: boolean;
        columnLimit: number | null;
        customColumnWidthsCount: number;
        tableCalculationFunctions: string[];
        hasAverageDistinctAdditionalMetric: boolean;
        viaDashboardGrant: boolean;
        grantOnly: boolean;
    };
};

export type CreateSavedChartEvent = BaseTrack & {
    event: 'saved_chart.created';
    properties: CreateSavedChartVersionEvent['properties'] & {
        dashboardId: string | undefined;
        duplicated?: boolean;
        virtualViewId: string | undefined;
    };
};

export type DuplicatedChartCreatedEvent = BaseTrack & {
    event: 'duplicated_chart_created';
    properties: {
        projectId: string;
        newSavedQueryId: string;
        duplicateOfSavedQueryId: string;
        dimensionsCount: number;
        metricsCount: number;
        filtersCount: number;
        sortsCount: number;
        tableCalculationsCount: number;
        pivotCount: number;
        chartType: ChartType;
        cartesian?: {
            xAxisCount: number;
            yAxisCount: number;
            seriesCount: number;
            seriesTypes: CartesianSeriesType[];
        };
    };
};

export type ConditionalFormattingRuleSavedEvent = BaseTrack & {
    event: 'conditional_formatting_rule.saved';
    userId: string;
    properties: {
        projectId: string;
        organizationId: string;
        savedQueryId: string;
        type: 'single color' | 'color range';
        numConditions: number;
    };
};

export type ProjectEvent = BaseTrack & {
    event: 'project.updated';
    userId: string;
    properties: {
        projectName: string;
        projectId: string;
        projectType: DbtProjectType;
        warehouseConnectionType?: WarehouseTypes;
        organizationId: string;
        dbtConnectionType: DbtProjectType;
        isPreview: boolean;
        method: RequestMethod;
        copiedFromProjectUuid?: string;
        authenticationType?: string;
        requireUserCredentials?: boolean;
        onboardingFlow: OnboardingFlow;
    };
};

export type ProjectCreatedEvent = BaseTrack & {
    event: 'project.created';
    userId: string;
    properties: ProjectEvent['properties'] & {
        provisioningSource: 'playground' | 'training' | 'analytics' | null;
        isFirstProject: boolean;
    };
};

type OrganizationHomepageSettingsUpdatedEvent = BaseTrack & {
    event: 'organization_homepage_settings.updated';
    userId: string;
    properties: {
        organizationId: string;
        enabled: boolean;
        opening: 'ask-first' | 'content-first' | null;
        previouslyEnabled: boolean;
    };
};

type HomepagePublishedEvent = BaseTrack & {
    event: 'homepage.published';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        homepageUuid: string;
        audienceType: 'everyone' | 'groups' | 'roles';
        blockTypeCounts: Record<string, number>;
        openingBlockType: string | null;
    };
};

type PlaygroundProjectProvisionedEvent = BaseTrack & {
    event: 'playground_project.provisioned';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        trigger: PlaygroundProjectTrigger;
        onboardingFlow: OnboardingFlow;
        contentSeedErrorType: string | null;
        catalogIndexErrorType: string | null;
    };
};

export type PlaygroundProjectSkippedReason =
    | 'playground_already_exists'
    | 'organization_has_project'
    | 'no_project_access'
    | 'playground_previously_removed';

type PlaygroundProjectSkippedEvent = BaseTrack & {
    event: 'playground_project.skipped';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        trigger: PlaygroundProjectTrigger;
        onboardingFlow: OnboardingFlow;
        reason: PlaygroundProjectSkippedReason;
    };
};

type PlaygroundProjectFailedEvent = BaseTrack & {
    event: 'playground_project.failed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        trigger: PlaygroundProjectTrigger;
        onboardingFlow: OnboardingFlow;
        errorType: string;
    };
};

type TrainingProjectProvisionedEvent = BaseTrack & {
    event: 'training_project.provisioned';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        contentSeedErrorType: string | null;
        catalogIndexErrorType: string | null;
    };
};

export type TrainingProjectSkippedReason = 'training_project_already_exists';

type TrainingProjectSkippedEvent = BaseTrack & {
    event: 'training_project.skipped';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        reason: TrainingProjectSkippedReason;
    };
};

type TrainingProjectFailedEvent = BaseTrack & {
    event: 'training_project.failed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        errorType: string;
    };
};

type ProjectDeletedEvent = BaseTrack & {
    event: 'project.deleted';
    userId: string;
    properties: {
        projectId: string;
        isPreview: boolean;
    };
};

type ProjectTablesConfigurationEvent = BaseTrack & {
    event: 'project_tables_configuration.updated';
    userId: string;
    properties: {
        projectId: string;
        project_table_selection_type: TableSelectionType;
    };
};

type ProjectCompiledEvent = BaseTrack & {
    event: 'project.compiled';
    userId?: string;
    properties: {
        requestMethod: RequestMethod;
        projectId: string;
        projectName: string;
        projectType: DbtProjectType;
        warehouseType?: WarehouseTypes;
        modelsCount: number;
        modelsWithErrorsCount: number;
        modelsWithGroupLabelCount: number;
        metricsCount: number;
        packagesCount?: number;
        roundCount?: number;
        formattedFieldsCount?: number;
        urlsCount?: number;
        modelsWithSqlFiltersCount: number;
        columnAccessFiltersCount: number;
        additionalDimensionsCount: number;
        nestedFieldsCount: number;
        semiAdditiveMetricsCount: number;
        levelOfDetailMetricsCount: number;
        hasProjectContext: boolean;
        dbtSourceCount: number;
    };
};

type DbtSourceEvent = BaseTrack & {
    event: 'dbt_source_added' | 'dbt_source_removed';
    userId?: string;
    properties: {
        organizationId: string;
        projectId: string;
        dbtSourceCount: number;
    };
};

type ProjectErrorEvent = BaseTrack & {
    event: 'project.error';
    userId?: string;
    properties: {
        requestMethod: RequestMethod;
        projectId: string;
        name: string;
        statusCode: number;
        projectType: DbtProjectType;
        warehouseType?: WarehouseTypes;
    };
};

type DeletedDashboardEvent = BaseTrack & {
    event: 'dashboard.deleted';
    userId: string;
    properties: {
        projectId: string;
        dashboardId: string;
        softDelete: boolean;
    };
};

type RestoredDashboardEvent = BaseTrack & {
    event: 'dashboard.restored';
    userId: string;
    properties: {
        projectId: string;
        dashboardId: string;
    };
};

type UpdatedDashboardEvent = BaseTrack & {
    event: 'dashboard.updated';
    userId: string;
    properties: {
        projectId: string;
        dashboardId: string;
        tilesCount: number;
        chartTilesCount: number;
        markdownTilesCount: number;
        loomTilesCount: number;
        filtersCount: number;
        dimensionFilterCount: number;
        metricFilterCount: number;
        lockedFilterCount: number;
        sectionsCount: number;
        sectionedFiltersCount: number;
        collapsedByDefaultSectionsCount: number;
        parameterControlsCount: number;
        parameterControlsWithNonAllTargetsCount: number;
        filtersWithCustomTileTargetsCount: number;
    };
};

export type CreateDashboardOrVersionEvent = BaseTrack & {
    event: 'dashboard.created' | 'dashboard_version.created';
    properties: {
        title: string;
        description: string | undefined;
        projectId: string;
        dashboardId: string;
        filtersCount: number;
        dimensionFilterCount: number;
        metricFilterCount: number;
        tilesCount: number;
        chartTilesCount: number;
        sqlChartTilesCount: number;
        markdownTilesCount: number;
        loomTilesCount: number;
        duplicated?: boolean;
        tabsCount?: number;
        parametersCount: number;
        isDateZoomDisabled: boolean;
        dateZoomGranularitiesCount: number;
        defaultDateZoomGranularity: string | null;
        dateZoomControlsCount: number;
        hiddenDateZoomControlsCount: number;
        dateZoomTileTargetsCount: number;
        sectionsCount: number;
        sectionedFiltersCount: number;
        collapsedByDefaultSectionsCount: number;
        parameterControlsCount: number;
        parameterControlsWithNonAllTargetsCount: number;
        filtersWithCustomTileTargetsCount: number;
    };
};

export type DuplicatedDashboardCreatedEvent = BaseTrack & {
    event: 'duplicated_dashboard_created';
    properties: {
        projectId: string;
        newDashboardId: string;
        duplicateOfDashboardId: string;
        filtersCount: number;
        tilesCount: number;
        chartTilesCount: number;
        markdownTilesCount: number;
        loomTilesCount: number;
    };
};

type ApiErrorEvent = BaseTrack & {
    event: 'api.error';
    userId?: string;
    anonymousId?: string;
    properties: {
        name: string;
        statusCode: number;
        route: string;
        method: string;
    };
};

type SpaceEvent = BaseTrack & {
    event: 'space.created' | 'space.updated';
    userId?: string;
    anonymousId?: string;
    properties: {
        name: string;
        spaceId: string;
        projectId: string;
        inheritParentPermissions: boolean;
        userAccessCount: number;
        isNested: boolean;
    };
};

type SpaceDeleted = BaseTrack & {
    event: 'space.deleted';
    userId?: string;
    anonymousId?: string;
    properties: {
        name: string;
        spaceId: string;
        projectId: string;
        isNested: boolean;
        softDelete: boolean;
    };
};

type SpaceRestored = BaseTrack & {
    event: 'space.restored';
    properties: {
        name: string;
        spaceId: string;
        projectId: string;
    };
};

export type UsageSearchMetadata = {
    organizationId: string;
    searchSessionId: string;
    normalizedQuery: string;
    resultCount: number;
    resultType?: SearchItemType;
    resultId?: string;
};

export type ProjectSearchEvent = BaseTrack & {
    event: 'project.search';
    userId?: string;
    properties: {
        projectId: string;
        spacesResultsCount: number;
        dashboardsResultsCount: number;
        savedChartsResultsCount: number;
        sqlChartsResultsCount: number;
        tablesResultsCount: number;
        fieldsResultsCount: number;
        dashboardTabsResultsCount: number;
        dataAppsResultsCount?: number;
        source: SearchSource;
        verifiedOnly: boolean;
        typeFilter: string | null;
        usageSearch?: UsageSearchMetadata;
    };
};

export type SearchResultOpenedEvent = BaseTrack & {
    event: 'search.result_opened';
    userId?: string;
    properties: {
        projectId: string;
        source: SearchSource;
        resultType: SearchItemType;
        resultId: string;
        usageSearch: UsageSearchMetadata;
    };
};
type DashboardUpdateMultiple = BaseTrack & {
    event: 'dashboard.updated_multiple';
    userId?: string;
    anonymousId?: string;
    properties: {
        dashboardIds: string[];
        projectId: string;
    };
};
type SavedChartUpdateMultiple = BaseTrack & {
    event: 'saved_chart.updated_multiple';
    userId?: string;
    anonymousId?: string;
    properties: {
        savedChartIds: string[];
        projectId: string;
    };
};

type PermissionsUpdated = BaseTrack & {
    event: 'permission.updated';
    userId?: string;
    anonymousId?: string;
    properties: {
        userId: string;
        userIdUpdated: string;
        organizationPermissions: OrganizationMemberRole;
        projectPermissions: Record<string, string>;
        newUser: boolean;
        generatedInvite: boolean;
    };
};

type FieldValueSearch = BaseTrack & {
    event: 'field_value.search';
    userId?: string;
    properties: {
        projectId: string;
        fieldId: string;
        searchCharCount: number;
        resultsCount: number;
        searchLimit: number;
    };
};

type ShareUrl = BaseTrack & {
    event: 'share_url.created' | 'share_url.used';
    userId: string;
    properties: {
        organizationId: string;
        path: string;
    };
};

type AiAgentThreadShareEvent = BaseTrack & {
    event: 'ai_agent_thread_share.created' | 'ai_agent_thread_share.cloned';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        threadId: string;
        aiThreadShareId: string;
    };
};

type ShareSlack = BaseTrack & {
    event:
        | 'share_slack.unfurl'
        | 'share_slack.unfurl_completed'
        | 'share_slack.unfurl_error'
        | 'share_slack.install'
        | 'share_slack.install_error'
        | 'share_slack.delete';
    userId?: string;
    anonymousId?: string;
    properties: {
        pageType?: string;
        error?: string;
        organizationId?: string;
    };
};

// Incidence measure for the app screenshot ready-indicator wait in
// UnfurlService: whether the indicator was detected before the timeout, and
// how long the wait took.
type AppReadyWaitEvent = BaseTrack & {
    event: 'headless_browser.app_ready_wait';
    anonymousId: string;
    properties: {
        ready: boolean;
        waitMs: number;
        context: string;
        imageId: string;
    };
};

export type SavedChartView = BaseTrack & {
    event: 'saved_chart.view';
    userId?: string;
    properties: {
        savedChartId: string;
        projectId: string;
        organizationId: string;
        parametersCount: number;
        chartType: ChartType;
    };
};

/** Where a Document change came from. */
export type DocumentChangeSource =
    | 'editor'
    | 'api'
    | 'ai_agent'
    | 'mcp'
    | 'duplicate'
    | 'promotion';

/** Cell counts of a Document version; never its content. */
export type DocumentChartCounts = {
    chartCount: number;
    customChartCount: number;
    mergeChartCount: number;
    sqlChartCount: number;
    savedChartLinkCount: number;
    markdownLength: number;
};

export type DocumentCreatedEvent = BaseTrack & {
    event: 'document.created';
    userId: string;
    properties: DocumentChartCounts & {
        organizationId: string;
        projectId: string;
        documentId: string;
        source: DocumentChangeSource;
        schemaVersion: number;
        /** Set when an AI agent or MCP client wrote the Document; joins to
         * `ai_agent.step_completed` for the write-up turn's latency. */
        aiPromptId?: string;
        aiThreadId?: string;
    };
};

export type DocumentUpdatedEvent = BaseTrack & {
    event: 'document.updated';
    userId: string;
    properties: Partial<DocumentChartCounts> & {
        organizationId: string;
        projectId: string;
        documentId: string;
        source: DocumentChangeSource;
        change: 'content' | 'metadata';
        /** The new version, for content changes. */
        versionNumber?: number;
        aiPromptId?: string;
        aiThreadId?: string;
    };
};

export type DocumentDeletedEvent = BaseTrack & {
    event: 'document.deleted';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        documentId: string;
        softDelete: boolean;
    };
};

export type DocumentViewEvent = BaseTrack & {
    event: 'document.view';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        documentId: string;
    };
};

export type DocumentMovedEvent = BaseTrack & {
    event: 'document.moved';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        documentId: string;
        /** Null when a personal Document was saved to a Space. */
        sourceSpaceId: string | null;
        targetSpaceId: string;
        source: DocumentChangeSource;
        aiPromptId?: string;
        aiThreadId?: string;
    };
};

export type DocumentRestoredEvent = BaseTrack & {
    event: 'document.restored';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        documentId: string;
    };
};

export type DashboardView = BaseTrack & {
    event: 'dashboard.view';
    userId: string;
    properties: {
        dashboardId: string;
        dashboardSlug?: string;
        projectId: string;
        organizationId: string;
        parametersCount: number;
    };
};

export type ViewSqlChart = BaseTrack & {
    event: 'sql_chart.view';
    userId: string;
    properties: {
        chartId: string;
        projectId: string;
        organizationId: string;
    };
};

type CreateSqlChartEvent = BaseTrack & {
    event: 'sql_chart.created';
    userId: string;
    properties: {
        chartId: string;
        projectId: string;
        organizationId: string;
    };
};

type UpdateSqlChartEvent = BaseTrack & {
    event: 'sql_chart.updated';
    userId: string;
    properties: {
        chartId: string;
        projectId: string;
        organizationId: string;
    };
};

type DeleteSqlChartEvent = BaseTrack & {
    event: 'sql_chart.deleted';
    userId: string;
    properties: {
        chartId: string;
        projectId: string;
        organizationId: string;
        softDelete: boolean;
    };
};

type RestoredSqlChartEvent = BaseTrack & {
    event: 'sql_chart.restored';
    userId: string;
    properties: {
        chartId: string;
        projectId: string;
        organizationId: string;
    };
};

export type CreateSqlChartVersionEvent = BaseTrack & {
    event: 'sql_chart_version.created';
    userId: string;
    properties: {
        chartId: string;
        versionId: string;
        projectId: string;
        organizationId: string;
        chartKind: ChartKind;
        barChart?: {
            groupByCount: number;
            yAxisCount: number;
            aggregationTypes: string[];
        };
        lineChart?: {
            groupByCount: number;
            yAxisCount: number;
            aggregationTypes: string[];
        };
        pieChart?: {
            groupByCount: number;
        };
        bigNumber?: {
            hasComparison: boolean;
            aggregationTypes: string[];
        };
    };
};

type PromoteContent = BaseTrack & {
    event: 'promote.executed' | 'promote.error';
    userId: string;
    properties: {
        chartId?: string;
        dashboardId?: string;
        fromProjectId: string;
        toProjectId?: string;
        organizationId: string;
        slug?: string;
        withNewSpace?: boolean;
        hasExistingContent?: boolean;
        chartsCount?: number;
        error?: string;
    };
};

type AnalyticsProjectViewedEvent = BaseTrack & {
    event: 'analytics_project.viewed';
    userId: string;
    properties: {
        projectId: string | null;
        organizationId: string;
        source: AnalyticsProjectView['source'];
    };
};

type AnalyticsDashboardView = BaseTrack & {
    event: 'usage_analytics.dashboard_viewed' | 'usage_analytics.csv_download';
    userId: string;
    properties: {
        projectId: string;
        organizationId: string;
        dashboardType: 'user_activity';
    };
};

type SchedulerDashboardView = BaseTrack & {
    event: 'scheduled_deliveries.dashboard_viewed';
    userId: string;
    properties: {
        projectId: string;
        organizationId?: string;
        numScheduledDeliveries: number;
    };
};

type PinnedListUpdated = BaseTrack & {
    event: 'pinned_list.updated';
    userId: string;
    properties: {
        projectId: string;
        organizationId: string;
        location: 'homepage';
        pinnedListId: string;
        pinnedItems: PinnedItem[];
    };
};

type FavoriteToggled = BaseTrack & {
    event: 'favorite.toggled';
    userId: string;
    properties: {
        projectId: string;
        organizationId: string;
        contentType: string;
        isFavorite: boolean;
    };
};

export type SchedulerUpsertEvent = BaseTrack & {
    event: 'scheduler.created' | 'scheduler.updated';
    userId: string;
    properties: {
        projectId: string;
        organizationId: string;
        schedulerId: string;
        resourceType: SchedulerResourceType;
        cronExpression: string;
        cronString: string;
        resourceId: string;
        format: SchedulerFormat;
        targets: Array<{
            schedulerTargetId: string;
            type: 'slack' | 'email' | 'msteams' | 'googlechat';
        }>;
        timeZone: string | undefined;
        includeLinks: boolean;
        plainTextEmail: boolean;
        isThresholdAlert: boolean;
        useCachedResults: boolean;
    };
};
export type SchedulerTimezoneUpdateEvent = BaseTrack & {
    event: 'default_scheduler_time_zone.updated';
    userId: string;
    properties: {
        projectId: string;
        organizationId?: string;
        timeZone: string;
    };
};

type DefaultUserSpacesUpdatedEvent = BaseTrack & {
    event: 'default_user_spaces.updated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        hasDefaultUserSpaces: boolean;
    };
};

export type SchedulerDashboardUpsertEvent = SchedulerUpsertEvent & {
    properties: SchedulerUpsertEvent['properties'] & {
        filtersUpdatedNum: number;
    };
};

export type SchedulerDeleteEvent = BaseTrack & {
    event: 'scheduler.deleted';
    userId: string;
    properties: {
        projectId: string;
        organizationId: string;
        schedulerId: string;
        resourceType: SchedulerResourceType;
        resourceId: string;
        softDelete: boolean;
    };
};

export type SchedulerRestoredEvent = BaseTrack & {
    event: 'scheduler.restored';
    properties: {
        projectId: string;
        organizationId: string;
        schedulerId: string;
        resourceType: SchedulerResourceType;
        resourceId: string;
    };
};

export type SchedulerJobEvent = BaseTrack & {
    event:
        | 'scheduler_job.created'
        | 'scheduler_job.deleted'
        | 'scheduler_job.started'
        | 'scheduler_job.completed'
        | 'scheduler_job.failed';
    anonymousId: string;
    properties: {
        jobId: string;
        organizationId: string;
        projectId: string;
        schedulerId: string | undefined;
        groupId: string | undefined;
        sendNow?: boolean;
        isThresholdAlert?: boolean;
        // Absent where the scheduler is not loaded, e.g. scheduler_job.deleted
        useCachedResults?: boolean;
        error?: string;
        // App csv/xlsx deliveries only: shape of what the capture render
        // produced and how much of it reached recipients.
        capturedQueryCount?: number;
        deliveredFileCount?: number;
        renderFailureCount?: number;
        downloadFailureCount?: number;
        noticeCount?: number;
        captureOverflow?: boolean;
    };
};

export type SchedulerNotificationJobEvent = BaseTrack & {
    event:
        | 'scheduler_notification_job.created'
        | 'scheduler_notification_job.started'
        | 'scheduler_notification_job.completed'
        | 'scheduler_notification_job.failed';
    anonymousId: string;
    properties: {
        jobId: string;
        organizationId: string;
        projectId: string;
        schedulerId?: string;
        schedulerTargetId?: string;
        groupId: string | undefined;
        resourceType?: SchedulerResourceType;
        resourceId?: string;
        type: 'slack' | 'email' | 'gsheets' | 'msteams' | 'googlechat';
        format?: SchedulerFormat;
        withPdf?: boolean;
        pdfPageCount?: number;
        sendNow: boolean;
        isThresholdAlert?: boolean;
        targetCount?: number;
        succeeded?: number;
        failed?: number;
        partialFailure?: boolean;
        error?: string;
    };
};

export type DataAppCreatedEvent = BaseTrack & {
    event: 'data_app.created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        promptLength: number;
        imageCount: number;
        fileCount: number;
        template: DataAppTemplate | null;
        claudeModel?: DataAppClaudeModel;
        codingAgent: DataAppCodingAgent;
        codingAgentModel: DataAppCodingAgentModel;
        samplesRequested: number;
        samplesAvailable: number;
        clarificationCount: number;
        claudeEffort: DataAppClaudeEffort;
        creationExperience: DataAppCreationExperience | null;
    };
};

export type DataAppIteratedEvent = BaseTrack & {
    event: 'data_app.iterated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        iterationNumber: number;
        promptLength: number;
        imageCount: number;
        fileCount: number;
        claudeModel?: DataAppClaudeModel;
        codingAgent: DataAppCodingAgent;
        codingAgentModel: DataAppCodingAgentModel;
        themeChanged: boolean;
        designUuid: string | null;
        claudeEffort: DataAppClaudeEffort;
        previousVersionStatus: string | null;
        msSinceLastVersion: number | null;
        samplesRequested: number;
        samplesAvailable: number;
        creationExperience: DataAppCreationExperience | null;
    };
};

export type DataAppUpgradeRequestedEvent = BaseTrack & {
    event: 'data_app.upgrade_requested';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        /** What the app's bundle self-reported; null for older bundles. */
        reportedSdkVersion: string | null;
        reportedFeatureCount: number | null;
        /** Feature keys the frontend computed as possibly-new — what this
         *  upgrade can newly enable. Compare with the app's next
         *  reportedFeatures to measure adoption. Null for older clients. */
        candidateFeatureKeys: string[] | null;
    };
};

export type DataAppVersionCancelledEvent = BaseTrack & {
    event: 'data_app.version.cancelled';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        stageAtCancellation: string;
        msElapsedBeforeCancel: number;
        creationExperience: DataAppCreationExperience | null;
    };
};

export type DataAppVersionCompletedEvent = BaseTrack & {
    event: 'data_app.version.completed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        isIteration: boolean;
        isUpgrade: boolean;
        claudeModel?: DataAppClaudeModel;
        codingAgent: DataAppCodingAgent;
        codingAgentModel: DataAppCodingAgentModel;
        claudeProvider: 'anthropic' | 'bedrock' | 'openai';
        schedulerWaitMs: number;
        claudeEffort: DataAppClaudeEffort;
        wasResumed: boolean;
        totalDurationMs: number;
        sandboxMs?: number;
        resumeMs?: number;
        restoreMs?: number;
        catalogMs?: number;
        compactMs?: number;
        generateMs?: number;
        buildMs?: number;
        metadataMs?: number;
        packageMs?: number;
        uploadMs?: number;
        buildFixAttempts: number;
        buildFixGenerationMs: number;
        toolCallCount: number;
        // Token/turn/cost usage summed across every coding-agent invocation and
        // retry in the build (main generation + build-fix + metadata). Used
        // to decompose `generateMs` into output volume vs turn count and to
        // confirm prompt caching is landing (`cacheReadInputTokens > 0`).
        inputTokens: number;
        outputTokens: number;
        cacheReadInputTokens: number;
        cacheCreationInputTokens: number;
        cacheCreation1hInputTokens: number;
        cacheCreation5mInputTokens: number;
        numTurns: number;
        durationApiMs: number;
        totalCostUsd: number | null;
        generationAttemptCount: number;
        // Latency shape of the logical main generation, including retries:
        // time-to-first-token and the slowest single turn. Not combined with
        // build-fix or metadata calls.
        timeToFirstTokenMs: number | null;
        slowestTurnMs: number;
        catalogTableCount: number;
        catalogDimensionCount: number;
        catalogMetricCount: number;
        catalogYamlBytes: number;
        compactionAttempted: boolean;
        compactionResult: DataAppCompactionResult | null;
        // What the compaction threshold was compared against.
        contextTokensPerTurn: number | null;
        // Null unless this build ran `/compact`.
        compactInputTokens: number | null;
        compactOutputTokens: number | null;
        compactCacheReadInputTokens: number | null;
        compactCacheCreationInputTokens: number | null;
        compactCostUsd: number | null;
        distBytes: number;
        sourceBytes: number;
        creationExperience: DataAppCreationExperience | null;
    };
};

export type DataAppVersionFailedEvent = BaseTrack & {
    event: 'data_app.version.failed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        isIteration: boolean;
        isUpgrade: boolean;
        claudeModel?: DataAppClaudeModel;
        codingAgent?: DataAppCodingAgent;
        codingAgentModel?: DataAppCodingAgentModel;
        claudeProvider?: 'anthropic' | 'bedrock' | 'openai';
        schedulerWaitMs?: number;
        claudeEffort: DataAppClaudeEffort;
        failureStage:
            | 'authorization'
            | 'sandbox'
            | 'catalog'
            | 'generating'
            | 'building'
            | 'packaging'
            | 'db'
            | 'config'
            | 'timeout';
        errorMessage: string;
        buildFixAttempts: number;
        totalDurationMs: number;
        wasResumed?: boolean;
        sandboxMs?: number;
        resumeMs?: number;
        restoreMs?: number;
        catalogMs?: number;
        compactMs?: number;
        generateMs?: number;
        buildMs?: number;
        metadataMs?: number;
        packageMs?: number;
        uploadMs?: number;
        buildFixGenerationMs?: number;
        toolCallCount?: number;
        inputTokens?: number;
        outputTokens?: number;
        cacheReadInputTokens?: number;
        cacheCreationInputTokens?: number;
        numTurns?: number;
        durationApiMs?: number;
        totalCostUsd?: number | null;
        generationAttemptCount?: number;
        timeToFirstTokenMs?: number | null;
        slowestTurnMs?: number;
        creationExperience: DataAppCreationExperience | null;
    };
};

export type DataAppFileUploadedEvent = BaseTrack & {
    event: 'data_app.file_uploaded';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid?: string;
        fileId: string;
        category: 'image' | 'pdf' | 'text';
        mimeType: string;
        sizeBytes?: number;
    };
};

export type DataAppAnalysisOutcome =
    | 'ok'
    | 'cached'
    | 'denied'
    | 'rate_limited'
    | 'budget'
    /** The worker's wall-clock limit stopped an investigation. */
    | 'timeout'
    /** Anything unexpected, from the model call to storing the row. */
    | 'error';

/** One per AI analysis operation on a data app or dashboard, whatever the outcome. */
export type DataAppAnalysisCompletedEvent = BaseTrack & {
    event: 'data_app_analysis.completed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        targetKind: 'app' | 'dashboard';
        appUuid: string | null;
        dashboardUuid: string | null;
        appVersion: number | null;
        operation:
            | 'detect'
            | 'prompt'
            | 'investigate'
            | 'investigate_instruction';
        outcome: DataAppAnalysisOutcome;
        sourceCount: number | null;
        truncated: boolean | null;
        model: string | null;
        keyManagement: AiKeyManagement | null;
        agentUuid: string | null;
        threadUuid: string | null;
        queriesRun: number | null;
        partial: boolean | null;
        latencyMs: number;
        inputTokens: number | null;
        outputTokens: number | null;
    };
};

export type DataAppViewedEvent = BaseTrack & {
    event: 'data_app.view';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        appSlug?: string;
        viewContext?: DataAppViewContext | 'embed' | 'mcp';
        version?: number;
        navigationId?: string | null;
    };
};

export type DataAppViewOutcomeEvent = BaseTrack & {
    event: 'data_app.view_outcome';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        viewContext: DataAppViewContext | 'embed' | 'mcp';
        navigationId: string | null;
        outcome: DataAppViewOutcome;
    };
};

type DataAppStateEventProperties = {
    organizationId: string;
    projectId: string;
    appUuid: string;
};

// App state events never carry keys or values: both are user content.
export type DataAppStateReadEvent = BaseTrack & {
    event: 'data_app.state.read';
    userId: string;
    properties: DataAppStateEventProperties & {
        viewer: 'user' | 'embed';
        userKeyCount: number;
        sharedKeyCount: number;
    };
};

export type DataAppStateSetEvent = BaseTrack & {
    event: 'data_app.state.set';
    userId: string;
    properties: DataAppStateEventProperties & {
        scope: 'user' | 'shared';
        valueBytes: number;
    };
};

export type DataAppStateDeletedEvent = BaseTrack & {
    event: 'data_app.state.deleted';
    userId: string;
    properties: DataAppStateEventProperties & {
        scope: 'user' | 'shared';
    };
};

export type DataAppVersionRestoredEvent = BaseTrack & {
    event: 'data_app.version.restored';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        restoredFromVersion: number;
    };
};

export type DataAppThreadClearedEvent = BaseTrack & {
    event: 'data_app.thread.cleared';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        threadNumber: number;
        // null when the app had no sandbox to destroy
        sandboxDestroyed: boolean | null;
    };
};

export type DataAppThreadSessionLostEvent = BaseTrack & {
    event: 'data_app.thread.session_lost';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        threadNumber: number;
        previousSessionId: string;
    };
};

export type DataAppDuplicatedEvent = BaseTrack & {
    event: 'data_app.duplicated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        duplicatedFromAppUuid: string;
        duplicatedFromVersion: number;
        // Non-null = fork of a registry-installed official chart type.
        duplicatedFromRegistrySlug: string | null;
    };
};

export type DataAppDeletedEvent = BaseTrack & {
    event: 'data_app.deleted';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        softDelete: boolean;
        // Non-null = uninstall of a registry-installed official chart type.
        registrySlug: string | null;
    };
};

export type DataAppPromotedEvent = BaseTrack & {
    event: 'data_app.promoted';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        action: 'create' | 'update';
        promotedFromAppUuid: string;
        promotedFromProjectId: string;
    };
};

export type DataAppDownloadedEvent = BaseTrack & {
    event: 'data_app.downloaded';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        // true when the caller pinned an explicit version rather than
        // resolving to the latest ready one.
        versionPinned: boolean;
        fileCount: number;
        sourceBytes: number;
        hasCustomDependencies: boolean;
    };
};

// How the upload was matched to an app: 'slug' (manifest slug, the current
// path), 'uuid-fallback' (pre-slug bundle with targetAppUuid), 'none'
// (pre-slug bundle with no target — fresh create), 'create-new' (--create-new).
// 'uuid-fallback' + 'none' measure pre-slug bundle usage; the targetAppUuid
// fallback can be removed once they decay to zero.
export type DataAppUploadIdentitySource =
    | 'slug'
    | 'uuid-fallback'
    | 'create-new'
    | 'none';

export type DataAppUploadedEvent = BaseTrack & {
    event: 'data_app.uploaded';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        version: number;
        // 'unchanged' = bundle matched the latest version; no build ran and
        // `version` is the matched version, not a new one.
        action: 'create' | 'append' | 'unchanged';
        identitySource: DataAppUploadIdentitySource;
        template: Exclude<DataAppTemplate, 'custom'> | null;
        sourceFileCount: number;
        sourceBytes: number;
        hasCustomDependencies: boolean;
        // The version's full custom set (delta vs the template baseline),
        // not just packages new since the previous version.
        customDependencyCount: number;
        customDependencies: AppVersionDependencyEntry[];
        lockfileHash?: string;
        // Set when the upload re-installed a library chart type instead of building.
        registrySlug?: string;
        registryVersion?: string;
    };
};

export type DataAppUploadRejectedEvent = BaseTrack & {
    event: 'data_app.upload_rejected';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        targetAppUuid?: string;
        reason:
            | 'dependency_validation'
            | 'insufficient_permissions'
            | 'custom_dependencies_disabled_org'
            | 'min_release_age'
            | 'malware';
        customDependencyCount?: number;
        customDependencies?: AppVersionDependencyEntry[];
        error?: string;
    };
};

export type DataAppRegistryInstalledEvent = BaseTrack & {
    event: 'data_app.registry_installed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        appUuid: string;
        chartSlug: string;
        version: number;
        registryVersion: string;
        action: 'installed' | 'upgraded';
        /** The install revived a soft-deleted copy instead of creating one. */
        revived: boolean;
        /** Saved charts repinned by the upgrade-consuming-charts sweep. */
        upgradedChartCount: number;
    };
};

export type DataAppEvent =
    | DataAppCreatedEvent
    | DataAppIteratedEvent
    | DataAppUpgradeRequestedEvent
    | DataAppVersionCancelledEvent
    | DataAppVersionCompletedEvent
    | DataAppVersionFailedEvent
    | DataAppFileUploadedEvent
    | DataAppViewedEvent
    | DataAppViewOutcomeEvent
    | DataAppStateReadEvent
    | DataAppStateSetEvent
    | DataAppStateDeletedEvent
    | DataAppVersionRestoredEvent
    | DataAppThreadClearedEvent
    | DataAppThreadSessionLostEvent
    | DataAppDuplicatedEvent
    | DataAppDeletedEvent
    | DataAppPromotedEvent
    | DataAppDownloadedEvent
    | DataAppUploadedEvent
    | DataAppUploadRejectedEvent
    | DataAppRegistryInstalledEvent;

export type AiWritebackStartedEvent = BaseTrack & {
    event: 'ai_writeback.started';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        threadId: string | null;
        promptId: string | null;
        owner: string;
        repo: string;
        workstream: AiWritebackWorkstream;
        // Whether this turn resumed an existing conversation (and its sandbox)
        // rather than starting a fresh one.
        isResume: boolean;
    };
};

export type AiWritebackCompletedEvent = BaseTrack & {
    event: 'ai_writeback.completed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        threadId: string | null;
        promptId: string | null;
        owner: string;
        repo: string;
        workstream: AiWritebackWorkstream;
        isResume: boolean;
        exitCode: number;
        // Whether the agent changed any files. When false no PR is opened.
        hasChanges: boolean;
        prCreated: boolean;
        totalDurationMs: number;
        // AI usage/spend for the run, parsed from the agent's stream-json
        // `result` event (mirrors data apps' data_app.version.completed). Null
        // when the agent crashed before emitting a result. Field names match
        // ClaudeGenerationUsage so spend dashboards can union both features.
        costUsd: number | null;
        inputTokens: number | null;
        outputTokens: number | null;
        cacheReadInputTokens: number | null;
        cacheCreationInputTokens: number | null;
        numTurns: number | null;
        // Time (ms) spent in LLM API calls — the rest is local tool execution.
        durationApiMs: number | null;
        repoContextBytes: number | null;
        repoContextCapped: boolean | null;
        repoContextFileCount: number | null;
    };
};

// Pipeline stage that was running when an AI writeback run failed.
export { AI_WRITEBACK_STAGES };
export type { AiWritebackFailureStage };

export type AiWritebackFailedEvent = BaseTrack & {
    event: 'ai_writeback.failed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        threadId: string | null;
        promptId: string | null;
        owner: string;
        repo: string;
        workstream: AiWritebackWorkstream;
        isResume: boolean;
        failureStage: AiWritebackFailureStage;
        errorMessage: string;
        totalDurationMs: number;
        repoContextBytes: number | null;
        repoContextCapped: boolean | null;
        repoContextFileCount: number | null;
    };
};

// Fired when a user merges a write-back PR from the chat PR card. Only
// successful merges are tracked — the merge endpoint throws on conflicts,
// stale heads, or blocked branches, so this is a server-authoritative count of
// PRs that actually landed (not merge-button clicks).
export type AiWritebackMergedEvent = BaseTrack & {
    event: 'ai_writeback.merged';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        threadId: string | null;
        promptId: string | null;
        prUrl: string;
        // Parsed from the PR URL; null when it isn't a recognised
        // github.com/owner/repo/pull/N link (e.g. a GitLab MR).
        owner: string | null;
        repo: string | null;
        pullNumber: number | null;
        // The merge commit SHA the provider returned, when available.
        mergeCommitSha: string | null;
        // Whether a dbt recompile was scheduled after the merge. Only
        // git-connected projects re-clone on compile, so others are skipped.
        compileScheduled: boolean;
        workstream: AiWritebackWorkstream;
    };
};

export type AiWritebackEvent =
    | AiWritebackStartedEvent
    | AiWritebackCompletedEvent
    | AiWritebackFailedEvent
    | AiWritebackMergedEvent;

/** How a Studio change was made: by hand in the editor, or proposed by the chat. */
export type SemanticStudioChangeSource = 'hand' | 'chat';

export type SemanticStudioChangeFailureReason =
    | 'stale'
    | 'invalid'
    | 'renamed'
    | 'no_change'
    | 'check_failed'
    | 'unsupported_part';

/** One Studio action each; counts and enums only, never model names, YAML, SQL or message text. */
export type SemanticStudioActivity =
    | {
          event: 'semantic_studio.draft_started';
          properties: { trigger: 'explicit' | 'first_change' | 'file_edit' };
      }
    | {
          event: 'semantic_studio.draft_switched';
          properties: { to: 'draft' | 'live' };
      }
    | {
          event: 'semantic_studio.change_saved';
          properties: {
              source: SemanticStudioChangeSource;
              // Null for a file edit, which is not split into models.
              modelCount: number | null;
              failedModelCount: number;
              startedDraft: boolean;
          };
      }
    | {
          event: 'semantic_studio.change_failed';
          properties: {
              source: SemanticStudioChangeSource;
              reason: SemanticStudioChangeFailureReason;
              modelCount: number | null;
          };
      }
    | {
          event: 'semantic_studio.draft_published';
          properties: {
              outcome: 'live' | 'pull_request' | 'merged';
              scope: 'draft' | 'model';
          };
      }
    | {
          event: 'semantic_studio.publish_failed';
          properties: {
              reason: 'check_failed' | 'merge_refused';
              scope: 'draft' | 'model';
          };
      }
    | {
          event: 'semantic_studio.draft_discarded';
          properties: { scope: 'draft' | 'change' | 'model' | 'stale_model' };
      };

export type SemanticStudioEvent = BaseTrack & {
    event: SemanticStudioActivity['event'];
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        // Where the project's models live: kept here, a YAML repo, or a dbt repo.
        appliesAs: SemanticLayerApplyMode;
    } & SemanticStudioActivity['properties'];
};

export type CommentsEvent = BaseTrack & {
    event:
        | 'comment.created'
        | 'comment.deleted'
        | 'comment.resolved'
        | 'comment.unresolved';
    userId: string;
    properties: {
        dashboardTileUuid: string;
        dashboardUuid: string;
        isReply: boolean;
        hasMention: boolean;
        isOwner?: boolean;
    };
};

export type ManagedAgentSettingsCreatedEvent = BaseTrack & {
    event: 'managed_agent.settings_created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        enabled: boolean;
        schedule: string;
        hasSlackChannel: boolean;
        enabledTools: string[];
        disabledTools: string[];
    };
};

export type ManagedAgentSettingsUpdatedEvent = BaseTrack & {
    event: 'managed_agent.settings_updated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        enabled: boolean;
        schedule: string;
        hasSlackChannel: boolean;
        enabledTools: string[];
        disabledTools: string[];
        changes: Array<
            'enabled' | 'disabled' | 'schedule' | 'slack_channel' | 'tools'
        >;
        previousEnabled: boolean;
        previousSchedule: string;
    };
};

export type ManagedAgentRunNowTriggeredEvent = BaseTrack & {
    event: 'managed_agent.run_now_triggered';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        schedule: string;
    };
};

export type ManagedAgentActionReversedEvent = BaseTrack & {
    event: 'managed_agent.action_reversed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        actionType: string;
        actionCategory: 'undo' | 'dismiss';
        targetType: string;
        sessionId: string;
        actionAgeMs: number;
    };
};

export type ManagedAgentRunStartedEvent = BaseTrack & {
    event: 'managed_agent.run_started';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        runUuid: string;
        triggeredBy: 'cron' | 'manual' | 'on_enable';
        schedule: string;
        hasSlackChannel: boolean;
    };
};

export type ManagedAgentRunCompletedEvent = BaseTrack & {
    event: 'managed_agent.run_completed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        runUuid: string;
        triggeredBy: 'cron' | 'manual' | 'on_enable';
        status: 'completed' | 'error';
        provider: string | null;
        model: string | null;
        keyManagement: AiKeyManagement | null;
        durationMs: number;
        actionCount: number;
        actionCountsByType: Record<string, number>;
        slackPosted: boolean;
        error: string | null;
    };
};

export type ManagedAgentActionCreatedEvent = BaseTrack & {
    event: 'managed_agent.action_created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        runUuid: string | null;
        sessionId: string;
        actionType: string;
        targetType: string;
    };
};

export type ManagedAgentEvent =
    | ManagedAgentSettingsCreatedEvent
    | ManagedAgentSettingsUpdatedEvent
    | ManagedAgentRunNowTriggeredEvent
    | ManagedAgentActionReversedEvent
    | ManagedAgentRunStartedEvent
    | ManagedAgentRunCompletedEvent
    | ManagedAgentActionCreatedEvent;

type AiDeepResearchRunDimensions = {
    organizationId: string;
    projectId: string;
    runUuid: string;
    threadId: string;
    aiAgentId: string;
    entryPoint: AiDeepResearchEntryPoint;
    provider: string | null;
    model: string | null;
    keyManagement: 'lightdash-managed' | 'self-managed' | null;
    attachedMcpServerCount: number;
};

export type AiDeepResearchRunStartedEvent = BaseTrack & {
    event: 'ai_deep_research.run_started';
    userId: string;
    properties: AiDeepResearchRunDimensions;
};

export type AiDeepResearchRunCompletedEvent = BaseTrack & {
    event: 'ai_deep_research.run_completed';
    userId: string;
    properties: AiDeepResearchRunDimensions & {
        status: AiDeepResearchTerminalStatus;
        /**
         * Stable cohorting field for reliability reporting. A partial run is
         * useful only when it produced a report; otherwise it is an empty
         * failure from the user's perspective.
         */
        completionClass:
            | 'strict_success'
            | 'useful_partial'
            | 'empty_failure'
            | 'cancelled';
        terminalReason: AiDeepResearchTerminalReason | null;
        failureStage: AiDeepResearchFailureStage | null;
        durationMs: number | null;
        inputTokens: number | null;
        outputTokens: number | null;
        cacheReadTokens: number | null;
        cacheWriteTokens: number | null;
        reasoningTokens: number | null;
        totalTokens: number | null;
        tokenUsageComplete: boolean | null;
        toolCallCount: number | null;
        toolErrorCount: number | null;
        warehouseQueryCount: number | null;
        findingsCount: number | null;
        hasReport: boolean;
        reportOutcome: 'report' | 'empty';
        chartCount: number | null;
        reportStructureValid: boolean;
        reportEvidenceGrounded: boolean;
        reportReproducible: boolean;
        reportQualityClass: 'strong' | 'partial' | 'none';
        failureCategory:
            | 'none'
            | 'user'
            | 'budget'
            | 'provider'
            | 'data'
            | 'internal';
        warehouseLimitPreventedCount: number | null;
        warehouseLimitRetryCount: number | null;
        warehouseLimitRecoveredCount: number | null;
        warehouseLimitUnrecoveredCount: number | null;
    };
};

export type AiDeepResearchEvent =
    | AiDeepResearchRunStartedEvent
    | AiDeepResearchRunCompletedEvent;

export const parseAnalyticsLimit = (
    limit: 'table' | 'all' | number | null | undefined,
) => {
    switch (limit) {
        case 'all':
        case null:
            return 'all';
        case 'table':
        case undefined:
            return 'results';
        default:
            return 'custom';
    }
};
export type DownloadCsv = BaseTrack & {
    event:
        | 'download_results.started'
        | 'download_results.completed'
        | 'download_results.error';
    userId: string;
    properties: {
        /** Usage-store only; stripped before product analytics/event metrics. */
        embeddedUsage?: EmbeddedUsageAttribution;
        jobId?: string;
        queryId?: string;
        organizationId?: string;
        projectId: string;
        tableId?: string;
        fileType:
            | SchedulerFormat.CSV
            | SchedulerFormat.XLSX
            | SchedulerFormat.GSHEETS;
        values?: 'raw' | 'formatted';
        limit?: 'results' | 'all' | 'custom';
        context?:
            | 'results'
            | 'chart'
            | QueryExecutionContext.ALERT
            | QueryExecutionContext.SCHEDULED_DELIVERY
            | 'sql runner'
            | 'dashboard csv zip';
        storage?: 'local' | 's3';
        numCharts?: number;
        numRows?: number;
        numColumns?: number;
        error?: string;
        numPivotDimensions?: number;
    };
};

export type PersistentFileGenerationRequestedEvent = BaseTrack & {
    event: 'persistent_file.generation_requested';
    userId?: string;
    properties: {
        fileUuid: string;
        organizationId: string;
        projectId: string | null;
        createdByUserUuid: string | null;
        fileType: string;
        source: PersistentDownloadFileSource;
        accessMode: PersistentDownloadFileAccessMode;
        expirationSeconds: number;
    };
};

export type PersistentFileGenerationCompletedEvent = BaseTrack & {
    event: 'persistent_file.generation_completed';
    userId?: string;
    properties: {
        fileUuid: string;
        organizationId: string;
        projectId: string | null;
        createdByUserUuid: string | null;
        fileType: string;
        source: PersistentDownloadFileSource;
        accessMode: PersistentDownloadFileAccessMode;
        expirationSeconds: number;
        durationMs: number;
    };
};

export type PersistentFileUrlRequestedEvent = BaseTrack & {
    event: 'persistent_file.url_requested';
    userId?: string;
    properties: {
        fileUuid: string;
        organizationId: string;
        projectId: string | null;
        createdByUserUuid: string | null;
        requestedByUserUuid: string | null;
        accessMode: PersistentDownloadFileAccessMode;
        source: 'api';
    };
};

export type PersistentFileUrlRespondedEvent = BaseTrack & {
    event: 'persistent_file.url_responded';
    userId?: string;
    properties: {
        fileUuid: string;
        organizationId: string;
        projectId: string | null;
        createdByUserUuid: string | null;
        requestedByUserUuid: string | null;
        accessMode: PersistentDownloadFileAccessMode;
        source: 'api';
        statusCode: number;
        responseMs: number;
    };
};

export type Validation = BaseTrack & {
    event:
        | 'validation.page_viewed'
        | 'validation.run'
        | 'validation.completed'
        | 'validation.error';
    userId: string;
    properties: {
        organizationId?: string;
        projectId: string;
        validationRunId?: number;
        context?: ValidateProjectPayload['context'];
        numErrorsDetected?: number;
        numContentAffected?: number;
        error?: string;
    };
};

export type ValidationErrorDismissed = BaseTrack & {
    event: 'validation.error_dismissed';
    userId: string;
    properties: {
        organizationId?: string;
        projectId: string;
    };
};

export type UserAttributesPageEvent = BaseTrack & {
    event: 'user_attributes.page_viewed';
    userId: string;
    properties: {
        organizationId: string;
        userAttributesCount: number;
    };
};

export type RoadmapViewedEvent = BaseTrack & {
    event: 'roadmap.viewed';
    userId: string;
    properties: {
        organizationId: string;
    };
};

export type RoadmapProjectFollowRequestedEvent = BaseTrack & {
    event: 'roadmap.project_follow_requested';
    userId: string;
    properties: {
        organizationId: string;
        roadmapProjectId: string;
        noteLength: number;
    };
};

export type BillingPortalLinkCreatedEvent = BaseTrack & {
    event: 'billing_portal.link_created';
    userId: string;
    properties: {
        organizationId: string;
    };
};

export type UserAttributeCreateAndUpdateEvent = BaseTrack & {
    event: 'user_attribute.created' | 'user_attribute.updated';
    userId: string;
    properties: {
        organizationId: string;
        attributeId: string;
        name: string;
        description?: string;
        values: {
            userIds: string[];
            values: string[];
            groupIds: string[];
            groupValues: string[];
        };
        defaultValue: string[] | null;
    };
};

export type UserAttributeDeleteEvent = BaseTrack & {
    event: 'user_attribute.deleted';
    userId: string;
    properties: {
        organizationId: string;
        attributeId: string;
    };
};

export type GroupCreateAndUpdateEvent = BaseTrack & {
    event: 'group.created' | 'group.updated';
    userId?: string;
    properties: {
        context: string; // context on where/why this group was created/updated
        organizationId: string;
        groupId: string;
        name: string;
        countUsersInGroup: number;
        viaSso: boolean;
    };
};

export type GroupDeleteEvent = BaseTrack & {
    event: 'group.deleted';
    userId?: string;
    properties: {
        context: string; // context on where/why this group was deleted
        organizationId: string;
        groupId: string;
    };
};

export type VirtualViewEvent = BaseTrack & {
    event:
        | 'virtual_view.created'
        | 'virtual_view.updated'
        | 'virtual_view.deleted';
    userId: string;
    properties: {
        virtualViewId: string;
        projectId: string;
        organizationId: string;
        name?: string;
    };
};

export type GithubInstallEvent = BaseTrack & {
    event:
        | 'github_install.started'
        | 'github_install.completed'
        | 'github_install.error';
    userId: string;
    properties: {
        organizationId: string;
        byAdmin?: boolean;
        error?: string; // only for error
    };
};

export type GithubUserLinkEvent = BaseTrack & {
    event:
        | 'github_user_link.started'
        | 'github_user_link.completed'
        | 'github_user_link.error'
        | 'github_user_link.revoked';
    userId: string;
    properties: {
        organizationId: string;
        error?: string; // only for error
    };
};

export type WriteBackEvent = BaseTrack & {
    event: 'write_back.created' | 'write_back.previewed';
    userId: string;
    properties: {
        name: string;
        organizationId: string;
        projectId: string;
        context: QueryExecutionContext;
        customMetricsCount?: number;
    };
};

export type WriteBackErrorEvent = BaseTrack & {
    event: 'write_back.error';
    userId: string;
    properties: {
        name: string;
        organizationId: string;
        projectId: string;
        context: QueryExecutionContext;
        error: string;
    };
};

export type SourceCodeEvent = BaseTrack & {
    event: 'source_code.viewed' | 'source_code.pull_request_created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        exploreName?: string;
        filePath: string;
        fileSize: number;
        gitProvider: DbtProjectType.GITHUB | DbtProjectType.GITLAB;
    };
};

export type SourceCodeBranchPullRequestEvent = BaseTrack & {
    event: 'source_code.branch_pull_request_created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        branch: string;
        baseBranch: string;
        gitProvider: DbtProjectType.GITHUB | DbtProjectType.GITLAB;
    };
};

type CreateTagEvent = BaseTrack & {
    event: 'category.created';
    userId: string;
    properties: {
        name: string;
        projectId: string;
        organizationId: string;
        context: 'yaml' | 'ui';
    };
};

export type CategoriesAppliedEvent = BaseTrack & {
    event: 'categories.applied';
    userId: string;
    properties: {
        count: number;
        projectId: string;
        organizationId: string;
        context: 'ui' | 'yaml';
    };
};

export type CustomFieldsReplaced = BaseTrack & {
    event: 'custom_fields.replaced';
    userId: string;
    properties: {
        projectId: string;
        organizationId: string;
        chartsCount: number;
    };
};

export type DeprecatedRouteCalled = BaseTrack & {
    event: 'deprecated_route.called';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        route: string;
        context: string;
    };
};

export type AiAgentCreatedEvent = BaseTrack & {
    event: 'ai_agent.created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        agentName: string;
        tagsCount: number;
        integrationsCount: number;
        modelProvider: string | null;
        modelName: string | null;
        reasoningEnabled: boolean | null;
        contentToolsEnabled: boolean;
        autoProvisioned?: boolean;
    };
};

// Content-free audit trail for on-demand thread deletion.
export type AiAgentThreadDeletedEvent = BaseTrack & {
    event: 'ai_agent.thread_deleted';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string | null;
        threadId: string;
        memoriesDeleted: number;
        deletedVia: 'admin' | 'owner';
    };
};

export type AiAgentThreadPinnedEvent = BaseTrack & {
    event: 'ai_agent.thread_pinned';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        threadId: string;
        pinned: boolean;
    };
};

export type AiAgentThreadRenamedEvent = BaseTrack & {
    event: 'ai_agent.thread_renamed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        threadId: string;
        titleLength: number;
    };
};

/** One row per SQL approval outcome: the first recorded decision per tool call, or a timeout. */
export type AiAgentSqlApprovalDecidedEvent = BaseTrack & {
    event: 'ai_agent.sql_approval_decided';
    // Decider, or the asked user on timeout; anonymousId when absent.
    userId?: string;
    anonymousId?: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        threadId: string;
        toolCallId: string;
        toolName: SqlApprovalToolName;
        decision: 'approved' | 'rejected' | 'approved_always' | 'timed_out';
        // same_turn_approval: the same SQL was approved earlier in the turn.
        source:
            | 'web'
            | 'slack'
            | 'auto_approve'
            | 'thread_auto_approve'
            | 'same_turn_approval';
        isAutoApproved: boolean;
        isThreadAutoApproval: boolean;
    };
};

export type AiAgentThreadsRetentionCleanedEvent = BaseTrack & {
    event: 'ai_agent.threads_retention_cleaned';
    anonymousId: string;
    properties: {
        organizationId: string;
        threadsDeleted: number;
        memoriesDeleted: number;
    };
};

type AiAgentProvisioningFailedEvent = BaseTrack & {
    event: 'ai_agent.provisioning_failed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        error: string;
    };
};

export type AiAgentGithubMcpConnectedEvent = BaseTrack & {
    event: 'ai_agent.github_mcp_connected';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        mcpServerId: string;
        method:
            | 'one_click'
            | 'one_click_reconnect'
            | 'one_click_app'
            | 'one_click_app_reconnect';
    };
};

export type AiAgentDeletedEvent = BaseTrack & {
    event: 'ai_agent.deleted';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        agentName: string;
    };
};

export type AiAgentUpdatedEvent = BaseTrack & {
    event: 'ai_agent.updated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | undefined;
        aiAgentId: string;
        agentName: string | undefined;
        tagsCount: number;
        integrationsCount: number;
        modelProvider: string | null;
        modelName: string | null;
        reasoningEnabled: boolean | null;
        contentToolsEnabled: boolean;
    };
};

export type AiAgentSlackChannelLinkedEvent = BaseTrack & {
    event: 'ai_agent.slack_channel_linked';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
    };
};

export type AiAgentDocumentCreatedEvent = BaseTrack & {
    event: 'ai_agent_document.created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        documentId: string;
        mimeType: string;
        contentSizeBytes: number;
        agentAccessCount: number;
    };
};

export type AiAgentDocumentUpdatedEvent = BaseTrack & {
    event: 'ai_agent_document.updated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        documentId: string;
        contentChanged: boolean;
        contentSizeBytes: number;
    };
};

export type AiAgentDocumentDeletedEvent = BaseTrack & {
    event: 'ai_agent_document.deleted';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        documentId: string;
    };
};

type AiAgentSkillAuthoringSource = Extract<
    AiAgentSkillVersionSource,
    'ui' | 'as_code'
>;

export type AiAgentSkillCreatedEvent = BaseTrack & {
    event: 'ai_agent_skill.created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        skillId: string;
        source: AiAgentSkillAuthoringSource;
        resourceCount: number;
        agentCount: number;
    };
};

export type AiAgentSkillUpdatedEvent = BaseTrack & {
    event: 'ai_agent_skill.updated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        skillId: string;
        source: AiAgentSkillAuthoringSource;
        versionNumber: number;
        contentChanged: boolean;
    };
};

export type AiAgentSkillRestoredEvent = BaseTrack & {
    event: 'ai_agent_skill.restored';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        skillId: string;
        restoredFromVersion: number;
        versionNumber: number;
        contentChanged: boolean;
        revived: boolean;
    };
};

export type AiAgentSkillDeletedEvent = BaseTrack & {
    event: 'ai_agent_skill.deleted';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        skillId: string;
        unboundAgentCount: number;
    };
};

export type AiAgentSkillBindingsUpdatedEvent = BaseTrack & {
    event: 'ai_agent_skill.bindings_updated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        boundCount: number;
        addedCount: number;
        removedCount: number;
    };
};

export type AiAgentPromptCreatedEvent = BaseTrack & {
    event: 'ai_agent_prompt.created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        threadId: string | undefined;
        // Joins turn start to its steps, tool calls and response.
        promptId: string;
        context: 'slack' | 'web_app';
        /** Where the thread was started, so a surface such as Semantic Studio can be told apart. */
        threadCreatedFrom: string;
        /** The model the prompt runs on; null when the instance default is used. */
        modelProvider: string | null;
        modelName: string | null;
        reasoningEnabled: boolean | null;
        hasPinnedContext: boolean;
        pinnedContextCount: number;
        pinnedChartCount: number;
        pinnedDashboardCount: number;
        pinnedSkillCount: number;
    };
};

/** Request lifecycle facts contain IDs and outcomes only, never prompt text. */
export type AiAgentRequestLifecycleEvent = BaseTrack & {
    event:
        | 'ai_agent_request.outcome'
        | 'ai_agent_request.retry_started'
        | 'ai_agent_request.clarification_requested'
        | 'ai_agent_request.interrupted'
        | 'ai_agent_request.feedback_updated';
    userId?: string;
    properties: {
        eventId: string;
        organizationId: string;
        projectId: string;
        aiAgentId: string | null;
        threadId: string;
        promptId: string;
        outcome?: 'success' | 'error';
        humanScore?: number;
    };
};

/** One row per JEV turn decision, including turns JEV answered without the agent. */
export type AiAgentTurnDecisionEvent = BaseTrack & {
    event: 'ai_agent.turn_decision';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string | null;
        promptId: string;
        threadId: string;
        operation: 'chart-intent' | 'document-edit' | 'model-routing';
        outcome: string;
        applied: boolean;
        fallbackReason: string | null;
        latencyMs: number;
        serviceMs: number | null;
        jevModel: string;
    };
};

export type AiAgentPromptFeedbackEvent = BaseTrack & {
    event: 'ai_agent_prompt.feedback';
    userId: string | undefined;
    properties: {
        organizationId: string | undefined;
        humanScore: number;
        messageId: string;
        context: 'slack' | 'web_app';
    };
};

export type AiAgentResponseStreamed = BaseTrack & {
    event: 'ai_agent.response_streamed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        agentName: string;
        promptId: string;
        threadId: string;
        usageTokensCount: number;
        inputTokens: number | null;
        outputTokens: number | null;
        cacheReadTokens: number | null;
        cacheWriteTokens: number | null;
        reasoningTokens: number | null;
        totalTokens: number | null;
        stepsCount: number;
        model: string;
        modelProvider: string | null;
        finishReason: string;
        stepCapReached: boolean;
        timeToFirstTokenMs: number | null;
        durationMs: number;
        preparationMs: number;
        providerMs: number | null;
        queryMs: number;
        apiMs: number;
        renderMs: number;
        queryCacheHits: number;
        queryReuseHits: number;
        fastDecisionsEnabled: boolean;
        fastToolModelEnabled: boolean;
        decisionInputTokens: number | null;
        decisionOutputTokens: number | null;
        decisionServiceMs: number | null;
        turnIntent: string | null;
        surface: 'slack' | 'web_app';
        executionMode: 'standard' | 'deep_research';
        // Document nudges: applied to this turn, reply ended with the offer, or this turn saved a Document the previous reply offered.
        documentNudgesEnabled: boolean;
        documentOfferShown: boolean;
        documentOfferAccepted: boolean;
    };
};

/**
 * One row per iteration of the agent loop. `toolWallMs` is wall time, not the
 * sum of the step's tool durations, so a concurrent fan-out counts once.
 */
export type AiAgentStepCompletedEvent = BaseTrack & {
    event: 'ai_agent.step_completed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        promptId: string;
        threadId: string;
        stepIndex: number;
        model: string;
        modelProvider: string | null;
        // Order steps by this, not event timestamps, which carry ingestion jitter.
        stepOffsetMs: number;
        stepTotalMs: number;
        // Null when the transport hid the decide/execute boundary.
        inferenceMs: number | null;
        toolWallMs: number | null;
        ttftMs: number | null;
        toolCallCount: number;
        reasoningChars: number;
        inputTokens: number | null;
        outputTokens: number | null;
        cacheReadTokens: number | null;
        cacheWriteTokens: number | null;
        reasoningTokens: number | null;
        totalTokens: number | null;
    };
};

export type AiAgentEvalCreatedEvent = BaseTrack & {
    event: 'ai_agent_eval.created';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        evalId: string;
        promptsCount: number;
    };
};

export type AiAgentEvalRunEvent = BaseTrack & {
    event: 'ai_agent_eval.run';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        evalId: string;
        runId: string;
        promptsCount: number;
    };
};

export type AiAgentEvalAppendedEvent = BaseTrack & {
    event: 'ai_agent_eval.appended';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        evalId: string;
        promptsCount: number;
    };
};

export type RenameResourceEvent = BaseTrack & {
    event:
        | 'rename_chart.executed'
        | 'rename_resource.executed'
        | 'rename_resource.error';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | undefined;
        context: string;
        renamedCharts?: number;
        renamedDashboards?: number;
        renamedAlerts?: number;
        renamedDashboardSchedulers?: number;
        from: string;
        to: string;
        type: string;
        error?: string;
        dryRun?: boolean;
        chartId?: string; // for rename_chart
        withValidationWarning?: boolean; // for rename_resource.error
    };
};

type AdminNotificationSentEvent = BaseTrack & {
    event: 'admin_notification.sent';
    userId?: string;
    properties: {
        organizationId: string;
        projectId: string | undefined;
        notificationType: AdminNotificationType;
    };
};

export type SupportShareEvent = BaseTrack & {
    event: 'support.share';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | undefined;
        page: LightdashPage | undefined;
        withScreenshot: boolean;
        canImpersonate: boolean;
    };
};

export type McpToolCallEvent = BaseTrack & {
    event: 'mcp_tool_call';
    userId: string;
    properties: {
        organizationId: string;
        toolCallId: string;
        actorType: 'user' | 'service_account';
        queryId?: string;
        projectId?: string;
        agentId?: string;
        toolName: string;
        status: 'success' | 'error';
        durationMs: number;
        authType: string;
        clientName?: string;
        clientVersion?: string;
        userAgent?: string;
        protocolVersion?: string;
        sessionId?: string;
    };
};

export type AiAgentToolCallEvent = BaseTrack & {
    event: 'ai_agent_tool_call';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        agentName: string;
        toolName: string;
        threadId: string;
        promptId: string;
        toolCallId: string;
        // Calls sharing a stepIndex ran concurrently; do not sum their durations.
        stepIndex: number;
    };
};

/**
 * Its own event rather than a second `ai_agent_tool_call`, which stays
 * one-row-per-call for the models that count it; join on `toolCallId`. A call
 * that never returns has no row here, so left join, not inner.
 */
export type AiAgentToolCallCompletedEvent = BaseTrack & {
    event: 'ai_agent.tool_call_completed';
    userId: string;
    properties: AiAgentToolCallCompletedProperties;
};

// A tool returned an error to the model. Most of these are the model's own
// mistakes that it retries, so they are tracked here as a rate rather than
// reported to Sentry.
export type AiAgentToolCallFailedEvent = BaseTrack & {
    event: 'ai_agent_tool_call_failed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        agentName: string;
        toolName: string;
        threadId: string;
        promptId: string;
    };
};

export type ContentVerificationEvent = BaseTrack & {
    event: 'content_verification.created' | 'content_verification.deleted';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        contentType: ContentType;
        contentId: string;
    };
};

export type ContentReviewNotificationSentEvent = BaseTrack & {
    event:
        | 'content_review_notification.sent'
        | 'content_review_notification.errored';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        channel: 'email' | 'slack_channel' | 'slack_dm';
        notificationEvent: ContentReviewNotificationEvent;
        recipientCount: number;
        error: string | undefined;
    };
};

export type AiCreditAllowanceAlertSentEvent = BaseTrack & {
    event: 'ai_credit_allowance_alert.sent';
    anonymousId: string;
    properties: {
        organizationId: string;
        thresholdPercent: AiCreditAllowanceAlertThreshold;
        allowanceCredits: number;
        usedCredits: number;
        periodEnd: string;
        recipientCount: number;
    };
};

export type ContentReviewRequestEvent = BaseTrack & {
    event:
        | 'content_review_request.submitted'
        | 'content_review_request.approved'
        | 'content_review_request.rejected'
        | 'content_review_request.cancelled';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        contentType: ContentReviewContentType;
        contentId: string;
        targetSpaceId: string | null;
        routedTo?: 'space_editors' | 'group';
        reviewerCount?: number;
        movedItemCount?: number;
        similarContentShown?: number;
        verified?: boolean;
        turnaroundSeconds?: number;
    };
};

export type ContentReviewSettingsUpdatedEvent = BaseTrack & {
    event: 'content_review_settings.updated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        routedTo: 'space_editors' | 'group';
        verifyOnApproveDefault: boolean;
        slackNotificationsEnabled: boolean;
    };
};

export type ContentReviewSimilarContentFoundEvent = BaseTrack & {
    event: 'content_review_request.similar_content_found';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        contentType: ContentReviewContentType;
        contentId: string | null;
        matchCount: number;
        verifiedMatchCount: number;
    };
};

/**
 * The browser fetching an artifact's chart data. Runs after the turn closed,
 * re-executing the query from the persisted config, so it is on the user's
 * path to the chart but outside the turn's duration. `queryId` joins to
 * `query.completed` for cache-hit and warehouse timings.
 */
export type AiAgentArtifactVizQueryEvent = BaseTrack & {
    event: 'ai_agent.artifact_viz_query';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        agentName: string;
        artifactId: string;
        artifactVersionId: string;
        vizType: string;
        source: string;
        // Null for artifacts persisted without a prompt.
        promptId: string | null;
        // Time to submit the query (every node, for composer runs), not to results.
        durationMs: number;
        queryId: string | null;
        // Composer runs only, tracked once the run settles or the wait caps:
        // nodes in the pipeline, nodes that reached a terminal status, and
        // settled nodes served from cache.
        nodeCount: number | null;
        settledNodeCount: number | null;
        cachedNodeCount: number | null;
    };
};

export type AiAgentFindContentCoverage = {
    searchQuery: string;
    totalResultCount: number;
    verifiedResultCount: number;
    topResultVerified: boolean;
    verifiedOnly: boolean;
};

export type AiAgentFindContentCoverageEvent = BaseTrack & {
    event: 'ai_agent.find_content_coverage';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        agentName: string;
        threadId: string;
        promptId: string;
    } & AiAgentFindContentCoverage;
};

export type AiAgentSuggestionsGeneratedEvent = BaseTrack & {
    event: 'ai_agent.suggestions_generated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        chipCount: number;
        exploreCount: number;
        latencyMs: number;
        modelId: string;
        usingFallback: boolean;
        outcome: AgentSuggestionsSource | 'error';
        source: AgentSuggestionsResponseSource;
        fallbackReason: SuggestionFallbackReason | null;
        droppedChipCount: number;
        client: string;
        clientVersion: string | null;
        clientBuild: string | null;
        // Server-added "Save this analysis as a Document" chip.
        documentChipShown: boolean;
    };
};

export type AiAgentSuggestionImpressionEvent = BaseTrack & {
    event: 'ai_agent.suggestion_impression';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        chipCount: number;
    };
};

export type AiAgentSuggestionClickEvent = BaseTrack & {
    event: 'ai_agent.suggestion_click';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        chipLabel: string;
        chipTool: string;
        chipIndex: number;
    };
};

export type AiAgentSuggestionSubmitEvent = BaseTrack & {
    event: 'ai_agent.suggestion_submit';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        toolHints: string[];
    };
};

export type AiAgentPullRequestViewedEvent = BaseTrack & {
    event: 'ai_agent.pull_request_viewed';
    userId: string;
    properties: {
        organizationId: string;
        prUrl: string | null;
    };
};

export type AiAgentReviewItemsListedEvent = BaseTrack & {
    event: 'ai_agent_review_items.listed';
    userId: string;
    properties: {
        organizationId: string;
        totalCount: number;
        eligibleCount: number;
        statuses: AiAgentReviewItemStatus[] | null;
        blockedReasons: Partial<
            Record<AiAgentReviewItemWritebackBlockedReason, number>
        >;
    };
};

export type AiAgentReviewItemStatusChangedEvent = BaseTrack & {
    event: 'ai_agent_review_item.status_changed';
    userId: string;
    properties: {
        organizationId: string;
        fingerprint: string;
        rootCause: AiAgentRootCause;
        previousStatus: AiAgentReviewItemStatus;
        newStatus: AiAgentReviewItemStatus;
    };
};

export type AiAgentReviewItemWritebackQueuedEvent = BaseTrack & {
    event: 'ai_agent_review_item.writeback_queued';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        fingerprint: string;
        rootCause: AiAgentRootCause;
        strategy: AiAgentReviewItemWritebackStrategy;
        provider: PullRequestProvider;
    };
};

export type AiAgentReviewItemWritebackPreviewViewedEvent = BaseTrack & {
    event: 'ai_agent_review_item.writeback_preview_viewed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string | null;
        fingerprint: string;
        rootCause: AiAgentRootCause;
        available: boolean;
        strategy: AiAgentReviewItemWritebackStrategy | null;
    };
};

export type AiAgentReviewItemWritebackCompletedEvent = BaseTrack & {
    event: 'ai_agent_review_item.writeback_completed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        fingerprint: string;
        rootCause: AiAgentRootCause;
        strategy: AiAgentReviewItemWritebackStrategy;
        prCreated: boolean;
    };
};

export type AiAgentReviewItemWritebackFailedEvent = BaseTrack & {
    event: 'ai_agent_review_item.writeback_failed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        fingerprint: string;
        rootCause: AiAgentRootCause;
        strategy: AiAgentReviewItemWritebackStrategy | null;
        errorMessage: string;
    };
};

// Audit trail for conversation data leaving the instance as a debug dump.
export type AiAgentThreadDumpDownloadedEvent = BaseTrack & {
    event: 'ai_agent.thread_dump_downloaded';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        threadId: string;
        agentId: string | null;
        turnCount: number;
    };
};

export type AiAgentPromptInputRequestClassifiedEvent = BaseTrack & {
    event: 'ai_agent.prompt_input_request_classified';
    userId: string;
    properties: {
        organizationUuid: string;
        projectUuid: string;
        agentUuid: string;
        threadUuid: string;
        promptUuid: string;
        gateFired: boolean;
        classified: boolean | null;
        model: string | null;
        durationMs: number;
    };
};

export type AiAgentReviewEvent =
    | AiAgentReviewItemsListedEvent
    | AiAgentReviewItemStatusChangedEvent
    | AiAgentReviewItemWritebackQueuedEvent
    | AiAgentReviewItemWritebackPreviewViewedEvent
    | AiAgentReviewItemWritebackCompletedEvent
    | AiAgentReviewItemWritebackFailedEvent;

export type AiAgentMemoryGeneratedEvent = BaseTrack & {
    event: 'ai_agent_memory.generated';
    anonymousId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string | null;
        memoryId: string;
        channel: 'web' | 'slack';
        isRedistill: boolean;
        scope: AiAgentMemoryScope;
        objectCount: number;
        unresolvedObjectCount: number;
    };
};

export type AiAgentMemoryGenerationFailedEvent = BaseTrack & {
    event: 'ai_agent_memory.generation_failed';
    anonymousId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string | null;
        channel: 'web' | 'slack';
        failureStage: 'distillation' | 'persistence';
        errorType: string;
    };
};

export type AiAgentMemoryPromotionNominatedEvent = BaseTrack & {
    event: 'ai_agent_memory.promotion_nominated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        memoryId: string;
    };
};

export type AiAgentMemoryPromotionAuthoringFailedEvent = BaseTrack & {
    event: 'ai_agent_memory.promotion_authoring_failed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        memoryId: string;
        attempts: number;
        reasons: string[];
    };
};

export type AiAgentMemoryCitedEvent = BaseTrack & {
    event: 'ai_agent_memory.cited';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        memoryId: string;
        citationCount: number;
        channel: 'web' | 'slack';
    };
};

export type AiAgentMemoryViewedEvent = BaseTrack & {
    event: 'ai_agent_memory.viewed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string | null;
        memoryId: string;
        status: AiAgentMemoryStatus;
        provenanceType: 'source_thread' | 'consolidated';
    };
};

/**
 * The consolidation pass is scheduled work, so the organization is the actor.
 * Memory text, titles, terms, object names, slugs and operation reasons never
 * leave the process: only identifiers, counts and closed enumerations do.
 */
export type AiAgentMemoryConsolidatedEvent = BaseTrack & {
    event: 'ai_agent_memory.consolidated';
    anonymousId: string;
    properties: {
        organizationId: string;
        projectId: string;
        ownerUserId: string;
        trigger: AiAgentMemoryConsolidationTrigger;
        // `applied` is impossible on a dry run, so a query that counts curation
        // stays correct even if it ignores `dryRun`.
        outcome: 'applied' | 'proposed' | 'no_operations';
        dryRun: boolean;
        inputCount: number;
        mergeCount: number;
        promoteCount: number;
        supersedeCount: number;
        retireCount: number;
        rejectedCount: number;
        // Promotion nominations: how many `project`-scope rows curation saw, how
        // many merges kept that scope, and how many merges silently dropped it.
        projectScopeInputCount: number;
        projectScopeMergeCount: number;
        scopeDowngradedMergeCount: number;
    };
};

export type AiAgentMemoryConsolidationFailedEvent = BaseTrack & {
    event: 'ai_agent_memory.consolidation_failed';
    anonymousId: string;
    properties: {
        organizationId: string;
        projectId: string;
        ownerUserId: string;
        trigger: AiAgentMemoryConsolidationTrigger;
        dryRun: boolean;
        failureStage: 'selection' | 'consolidation' | 'persistence';
        errorType: string;
    };
};

/** A partition that never reached the curator, kept apart from an empty run. */
export type AiAgentMemoryConsolidationSkippedEvent = BaseTrack & {
    event: 'ai_agent_memory.consolidation_skipped';
    anonymousId: string;
    properties: {
        organizationId: string;
        projectId: string;
        ownerUserId: string;
        trigger: AiAgentMemoryConsolidationTrigger;
        reason: 'clean' | 'catalog_unavailable' | 'objects_unresolved';
        inputCount: number;
    };
};

export type AiAgentMemoryEvent =
    | AiAgentMemoryGeneratedEvent
    | AiAgentMemoryGenerationFailedEvent
    | AiAgentMemoryPromotionNominatedEvent
    | AiAgentMemoryPromotionAuthoringFailedEvent
    | AiAgentMemoryCitedEvent
    | AiAgentMemoryViewedEvent
    | AiAgentMemoryConsolidatedEvent
    | AiAgentMemoryConsolidationFailedEvent
    | AiAgentMemoryConsolidationSkippedEvent;

export type AiRouterConfigUpdatedEvent = BaseTrack & {
    event: 'ai_router.config_updated';
    userId: string;
    properties: {
        organizationId: string;
        enabled: boolean;
        projectsCount: number;
    };
};

export type AiRouterInstructionsUpdatedEvent = BaseTrack & {
    event: 'ai_router.instructions_updated';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        instructionLength: number;
        taggedAgentsCount: number;
    };
};

export type AiRouterMessageRoutedEvent = BaseTrack & {
    event: 'ai_router.message_routed';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        confidence: AiRouterDecisionConfidence;
        nextAction: AiRouterRouteNextAction;
        candidatesCount: number;
    };
};

export type SchedulerOwnershipReassignedEvent = BaseTrack & {
    event: 'scheduler.ownership_reassigned';
    properties: {
        organizationId: string;
        projectId: string;
        schedulerUuids: string[];
        newOwnerUserUuid: string;
    };
};

export type DashboardOwnershipReassignedEvent = BaseTrack & {
    event: 'dashboard.ownership_reassigned';
    properties: {
        organizationId: string;
        fromUserUuid: string;
        newOwnerUserUuid: string;
        reassignedCount: number;
    };
};

type ContentAsCodeContentType = 'chart' | 'dashboard';

type ContentDraftProperties = {
    projectId: string;
    draftId: string;
    contentType: ContentAsCodeContentType;
    contentId: string;
};

export type ContentDraftSavedEvent = BaseTrack & {
    event: 'content_draft.saved';
    userId: string;
    properties: ContentDraftProperties & {
        draftedFieldCount: number;
    };
};

export type ContentDraftWrittenBackEvent = BaseTrack & {
    event: 'content_draft.written_back';
    userId: string;
    properties: ContentDraftProperties & {
        writebackId: string;
        prNumber: number | null;
    };
};

export type ContentDraftDismissedEvent = BaseTrack &
    ({ userId: string } | { anonymousId: string }) & {
        event: 'content_draft.dismissed';
        properties: ContentDraftProperties & {
            reason: 'reviewer' | 'pull_request_closed';
        };
    };

export type ContentDraftReopenedEvent = BaseTrack & {
    event: 'content_draft.reopened';
    userId: string;
    properties: ContentDraftProperties;
};

export type ContentDraftRebasedEvent = BaseTrack & {
    event: 'content_draft.rebased';
    userId: string;
    properties: ContentDraftProperties & {
        conflictingFieldCount: number;
        keptLatestCount: number;
        keptDraftCount: number;
    };
};

export type ContentAsCodeProposedEvent = BaseTrack & {
    event: 'content_as_code.proposed';
    userId: string;
    properties: {
        projectId: string;
        contentType: ContentAsCodeContentType;
        contentId: string;
        addToGit: boolean;
        writebackId: string;
        prNumber: number | null;
    };
};

export type ContentAsCodeWritebackFailedEvent = BaseTrack & {
    event: 'content_as_code_writeback.failed';
    userId: string;
    properties: {
        projectId: string;
        contentType: ContentAsCodeContentType;
        contentId: string;
        isDraft: boolean;
        error: string;
        reason: 'writeback_error';
    };
};

export type ContentAsCodeWritebackPullRequestEvent = BaseTrack & {
    event:
        | 'content_as_code_writeback.pull_request_merged'
        | 'content_as_code_writeback.pull_request_closed';
    anonymousId: string;
    properties: {
        projectId: string;
        writebackId: string;
        contentType: ContentAsCodeContentType;
        prNumber: number;
        hadDraft: boolean;
    };
};

export type ContentAsCodePulledFromGitEvent = BaseTrack & {
    event: 'content_as_code.pulled_from_git';
    userId: string;
    properties: {
        projectId: string;
        chartsCount: number;
        dashboardsCount: number;
        failureCount: number;
    };
};

export type ContentAsCodeSettingsStampedEvent = BaseTrack & {
    event: 'content_as_code.settings_stamped';
    userId: string;
    properties: {
        projectId: string;
        syncEnabled: boolean;
        pathConfigured: boolean;
    };
};

export type ExternalSourceProperties = {
    organizationId: string;
    projectId: string;
    externalSourceId: string;
    sourceType: ExternalSourceType;
    scope: ExternalSourceScope;
};

export type ExternalSourceStagedEvent = BaseTrack & {
    event: 'external_source.staged';
    userId: string;
    properties: ExternalSourceProperties & {
        fileSizeBytes: number;
        columnCount: number;
    };
};

export type ExternalSourceLifecycleEvent = BaseTrack & {
    event:
        | 'external_source.created'
        | 'external_source.refreshed'
        | 'external_source.reconnected'
        | 'external_source.replaced'
        | 'external_source.renamed'
        | 'external_source.deleted';
    userId: string;
    properties: ExternalSourceProperties;
};

export type ExternalSourceIngestCompletedEvent = BaseTrack & {
    event: 'external_source.ingest_completed';
    anonymousId: string;
    properties: ExternalSourceProperties & {
        rowCount: number;
        totalBytes: number;
        columnCount: number;
        durationMs: number;
    };
};

export type ExternalSourceIngestFailedEvent = BaseTrack & {
    event: 'external_source.ingest_failed';
    anonymousId: string;
    properties: ExternalSourceProperties & {
        durationMs: number;
        timedOut: boolean;
        error: string;
    };
};

export type DashboardOwnerAssignedEvent = BaseTrack & {
    event: 'dashboard.owner_assigned';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        dashboardId: string;
        ownerUserUuid: string | null;
        previousOwnerUserUuid: string | null;
    };
};

export type DocumentOwnerAssignedEvent = BaseTrack & {
    event: 'document.owner_assigned';
    userId: string;
    properties: {
        organizationId: string;
        projectId: string;
        documentId: string;
        ownerUserUuid: string | null;
        previousOwnerUserUuid: string | null;
    };
};

export type ImpersonationEvent = BaseTrack & {
    event: 'user.impersonation_started' | 'user.impersonation_stopped';
    properties: {
        adminUserUuid: string;
        targetUserUuid: string;
        organizationUuid: string;
    };
};

export type PromptFetchedEvent = BaseTrack & {
    event: 'prompt.fetched';
    anonymousId: string;
    properties: {
        promptName: string;
    };
};

export type FeatureFlagCheckProcessType = 'api' | 'scheduler' | null;

type UpgradeTelemetryAnalyticsEvent = BaseTrack & {
    event: UpgradeEventName;
    anonymousId: string;
    properties: UpgradeEventProperties;
};

export type FeatureFlagCheckedAggregatedEvent = BaseTrack & {
    event: 'feature_flag.checked_aggregated';
    properties: {
        flagId: string;
        checkCount: number;
        enabledCount: number;
        disabledCount: number;
        uniqueOrgCount: number;
        orgUuids: string[];
        orgUuidsTruncated: boolean;
        windowStartAt: string;
        windowEndAt: string;
        processType: FeatureFlagCheckProcessType;
    };
};

export type MobilePushNotificationEvent =
    | (BaseTrack & {
          event: 'mobile_push.installation_registered';
          userId: string;
          properties: {
              organizationId: string;
              installationId: string;
              platform: 'ios' | 'android';
              environment: 'sandbox' | 'production';
          };
      })
    | (BaseTrack & {
          event: 'mobile_push.live_activity_registered';
          userId: string;
          properties: {
              organizationId: string;
              projectId: string;
              agentId: string;
              threadId: string;
              promptId: string;
              installationId: string;
              liveActivityId: string;
              platform: 'ios' | 'android';
              environment: 'sandbox' | 'production';
          };
      })
    | (BaseTrack & {
          event: 'mobile_push.live_activity_delivery';
          userId: string;
          properties: {
              organizationId: string;
              projectId: string;
              agentId: string;
              threadId: string;
              promptId: string;
              installationId: string;
              liveActivityId: string;
              platform: 'ios' | 'android';
              environment: 'sandbox' | 'production';
              state: 'working' | 'waiting_for_you' | 'idle';
              activityEvent: 'update' | 'end';
              outcome: 'sent' | 'invalid_token' | 'retryable' | 'failed';
          };
      })
    | (BaseTrack & {
          event: 'mobile_push.completion_alert_delivery';
          userId: string;
          properties: {
              organizationId: string;
              projectId: string;
              agentId: string;
              threadId: string;
              promptId: string;
              installationId: string;
              liveActivityId: string;
              platform: 'ios' | 'android';
              environment: 'sandbox' | 'production';
              outcome: 'sent' | 'invalid_token' | 'retryable' | 'failed';
          };
      });

type AgentIdentityTrack = BaseTrack &
    (
        | {
              userId: string;
              anonymousId?: never;
          }
        | {
              userId?: never;
              anonymousId: string;
          }
    );

export type AgentIdentityRuleUpdatedEvent = AgentIdentityTrack & {
    event: 'agent_identity.rule_updated';
    properties: {
        organizationId: string;
        userId: string | null;
        warehouseType: WarehouseTypes;
        source: AiIdentitySource;
        previousSource: AiIdentitySource;
    };
};

export type AgentQueryRefusedProperties = {
    inheritedFromProjectUuid: string | null;
    actor: { surface: AgentActorSurface; clientId: string | null } | null;
    organizationId: string;
    projectId: string;
    userId: string | null;
    warehouseConnectionId: string | null;
    surface: QuerySurface;
    warehouseType: WarehouseTypes;
    reason: AiAccessRefusalReason;
};

export type AgentQueryRefusedEvent = AgentIdentityTrack & {
    event: 'query.refused';
    properties: AgentQueryRefusedProperties;
};

export type AgentIdentityConnectProperties = {
    organizationId: string;
    userId: string;
    projectId: string | null;
    entryPoint: AgentIdentityConnectEntryPoint;
    warehouseType: WarehouseTypes.SNOWFLAKE;
    connectAttemptId: string;
};

export type AgentIdentityConnectStartedEvent = AgentIdentityTrack & {
    event: 'agent_identity.connect_started';
    properties: AgentIdentityConnectProperties;
};

export type AgentIdentityConnectedEvent = AgentIdentityTrack & {
    event: 'agent_identity.connected';
    properties: AgentIdentityConnectProperties & {
        failureReason: null;
    };
};

export type AgentIdentityConnectFailedEvent = AgentIdentityTrack & {
    event: 'agent_identity.connect_failed';
    properties: AgentIdentityConnectProperties & {
        failureReason: AgentIdentityConnectFailureReason;
    };
};

export type AgentIdentityDisconnectedEvent = AgentIdentityTrack & {
    event: 'agent_identity.disconnected';
    properties: {
        organizationId: string | null;
        userId: string;
        projectId: string | null;
        warehouseType: WarehouseTypes;
    };
};

export type AgentIdentityExpiredEvent = AgentIdentityTrack & {
    event: 'agent_identity.expired';
    properties: Omit<AgentQueryRefusedProperties, 'reason'> & {
        reason: AiAccessRefusalReason.SIGN_IN_EXPIRED;
    };
};

export type AgentIdentitySnowflakeClientSavedEvent = AgentIdentityTrack & {
    event: 'agent_identity.snowflake_client_saved';
    properties: {
        organizationId: string;
        userId: string;
        warehouseType: WarehouseTypes.SNOWFLAKE;
        action: 'created' | 'replaced' | 'unchanged';
    };
};

type AgentIdentityEvent =
    | AgentIdentitySnowflakeClientSavedEvent
    | AgentIdentityRuleUpdatedEvent
    | AgentQueryRefusedEvent
    | AgentIdentityConnectStartedEvent
    | AgentIdentityConnectedEvent
    | AgentIdentityConnectFailedEvent
    | AgentIdentityDisconnectedEvent
    | AgentIdentityExpiredEvent;

type TypedEvent =
    | AgentIdentityEvent
    | AgentIdentityServiceAccountSavedEvent
    | AgentIdentityServiceAccountTestedEvent
    | AgentIdentityServiceAccountDeletedEvent
    | TrackSimpleEvent
    | InviteLinkCreatedEvent
    | CreateUserEvent
    | UpdateUserEvent
    | HearAboutUsSubmittedEvent
    | DeleteUserEvent
    | VerifiedUserEvent
    | OneTimePasscodeSentEvent
    | OneTimePasscodeFailedEvent
    | OnboardingStepCompletedEvent
    | SetupInviteAcceptedEvent
    | UserJoinOrganizationEvent
    | UserLeftOrganizationEvent
    | QueryExecutionEvent
    | QueryReadyEvent
    | QueryErrorEvent
    | QueryCompletedEvent
    | QuerySourcesSubmittedEvent
    | PreAggregateQueryEvent
    | MaterializationEvent
    | QueryPageEvent
    | ResultsCacheCreateEvent
    | ResultsCacheWriteEvent
    | ResultsCacheReadEvent
    | ResultsCacheDeleteEvent
    | ResultsCacheInvalidatedEvent
    | ResultsCacheClearScheduleUpdatedEvent
    | ResultsCacheToggledEvent
    | ResultsCacheTtlUpdatedEvent
    | ResultsCacheStatsViewedEvent
    | ModeDashboardChartEvent
    | UpdateSavedChartEvent
    | SavedChartExploreChangedEvent
    | DeleteSavedChartEvent
    | RestoredSavedChartEvent
    | FormulaTableCalculationSavedEvent
    | SqlTableCalculationSavedEvent
    | TemplateTableCalculationSavedEvent
    | CreateSavedChartEvent
    | ChartHistoryEvent
    | ViewChartVersionEvent
    | RollbackChartVersionEvent
    | CreateSavedChartVersionEvent
    | DashboardHistoryEvent
    | RollbackDashboardVersionEvent
    | ProjectErrorEvent
    | ApiErrorEvent
    | ProjectEvent
    | ProjectCreatedEvent
    | OrganizationHomepageSettingsUpdatedEvent
    | HomepagePublishedEvent
    | PlaygroundProjectProvisionedEvent
    | PlaygroundProjectSkippedEvent
    | PlaygroundProjectFailedEvent
    | TrainingProjectProvisionedEvent
    | TrainingProjectSkippedEvent
    | TrainingProjectFailedEvent
    | ProjectDeletedEvent
    | ProjectCompiledEvent
    | DbtSourceEvent
    | UpdatedDashboardEvent
    | DeletedDashboardEvent
    | RestoredDashboardEvent
    | CreateDashboardOrVersionEvent
    | ProjectTablesConfigurationEvent
    | CreateOrganizationEvent
    | UpdateOrganizationEvent
    | DeleteOrganizationEvent
    | OrganizationAllowedEmailDomainUpdatedEvent
    | OrganizationColorPaletteEvent
    | EmailWhitelabelDomainCreatedEvent
    | UserWarehouseCredentialsEvent
    | UserWarehouseCredentialsDeleteEvent
    | MobileAppLinkCreatedEvent
    | MobileAppLinkOpenedEvent
    | WarehouseConnectEvent
    | MobileSignInCodeEvent
    | WarehouseConnectionTestedEvent
    | WarehouseConnectionChangedEvent
    | WarehouseConnectionTestCompletedEvent
    | WarehouseConnectionActionRefusedEvent
    | WarehouseConnectionSwitchEvent
    | WarehouseConnectionSwitchPreviewFailedEvent
    | WarehouseConnectionDbtSourceReboundEvent
    | WarehouseConnectionCompileWarningEvent
    | SqlRunnerDatabaseListEvent
    | SqlRunnerDatabaseListFailedEvent
    | WarehouseConnectionCredentialsRequiredEvent
    | ProjectDeploymentEvent
    | ProjectDeploymentFailedEvent
    | ContentAsCodeConnectionBindingUploadRefusedEvent
    | LoginEvent
    | IdentityLinkedEvent
    | DbtCloudIntegration
    | PersonalAccessTokenEvent
    | DuplicatedChartCreatedEvent
    | DuplicatedDashboardCreatedEvent
    | ProjectSearchEvent
    | SearchResultOpenedEvent
    | SpaceEvent
    | SpaceDeleted
    | SpaceRestored
    | DashboardUpdateMultiple
    | SavedChartUpdateMultiple
    | FieldValueSearch
    | PermissionsUpdated
    | ShareUrl
    | AiAgentThreadShareEvent
    | ShareSlack
    | AppReadyWaitEvent
    | SavedChartView
    | DashboardView
    | PromoteContent
    | AnalyticsDashboardView
    | AnalyticsProjectViewedEvent
    | SchedulerUpsertEvent
    | SchedulerDeleteEvent
    | SchedulerRestoredEvent
    | SchedulerJobEvent
    | SchedulerNotificationJobEvent
    | DataAppEvent
    | ExternalConnectionEvent
    | AiWritebackEvent
    | SemanticStudioEvent
    | PinnedListUpdated
    | FavoriteToggled
    | DownloadCsv
    | SchedulerDashboardView
    | Validation
    | ValidationErrorDismissed
    | UserAttributesPageEvent
    | RoadmapViewedEvent
    | RoadmapProjectFollowRequestedEvent
    | BillingPortalLinkCreatedEvent
    | UserAttributeCreateAndUpdateEvent
    | UserAttributeDeleteEvent
    | MetricFlowQueryEvent
    | GroupCreateAndUpdateEvent
    | GroupDeleteEvent
    | ConditionalFormattingRuleSavedEvent
    | AdminNotificationSentEvent
    | ViewSqlChart
    | CreateSqlChartEvent
    | UpdateSqlChartEvent
    | DeleteSqlChartEvent
    | RestoredSqlChartEvent
    | CreateSqlChartVersionEvent
    | CommentsEvent
    | ManagedAgentEvent
    | AiDeepResearchEvent
    | VirtualViewEvent
    | GithubInstallEvent
    | GithubUserLinkEvent
    | WriteBackEvent
    | WriteBackErrorEvent
    | SourceCodeEvent
    | SourceCodeBranchPullRequestEvent
    | SchedulerTimezoneUpdateEvent
    | DefaultUserSpacesUpdatedEvent
    | CreateTagEvent
    | CategoriesAppliedEvent
    | CustomFieldsReplaced
    | SubtotalQueryEvent
    | MergeQueryExecutedEvent
    | MergeQueryRefusedEvent
    | PgWireConnectedEvent
    | PgWireAuthenticationFailedEvent
    | PgWireQueryExecutedEvent
    | QueryCostEstimateAgentRefusedEvent
    | QueryCostEstimateCompletedEvent
    | DeprecatedRouteCalled
    | AiAgentCreatedEvent
    | AiAgentThreadDeletedEvent
    | AiAgentThreadPinnedEvent
    | AiAgentThreadRenamedEvent
    | AiAgentSqlApprovalDecidedEvent
    | AiAgentThreadsRetentionCleanedEvent
    | AiAgentProvisioningFailedEvent
    | AiAgentGithubMcpConnectedEvent
    | AiAgentDeletedEvent
    | AiAgentUpdatedEvent
    | AiAgentSlackChannelLinkedEvent
    | AiAgentDocumentCreatedEvent
    | AiAgentDocumentUpdatedEvent
    | AiAgentDocumentDeletedEvent
    | DocumentCreatedEvent
    | DocumentUpdatedEvent
    | DocumentOwnerAssignedEvent
    | DocumentDeletedEvent
    | DocumentMovedEvent
    | DocumentRestoredEvent
    | DocumentViewEvent
    | AiAgentSkillCreatedEvent
    | AiAgentSkillUpdatedEvent
    | AiAgentSkillRestoredEvent
    | AiAgentSkillDeletedEvent
    | AiAgentSkillBindingsUpdatedEvent
    | AiAgentPromptCreatedEvent
    | AiAgentRequestLifecycleEvent
    | AiAgentTurnDecisionEvent
    | AiAgentPromptFeedbackEvent
    | AiAgentEvalCreatedEvent
    | AiAgentEvalRunEvent
    | AiAgentEvalAppendedEvent
    | McpToolCallEvent
    | AiAgentToolCallEvent
    | AiAgentToolCallCompletedEvent
    | AiAgentToolCallFailedEvent
    | AiAgentStepCompletedEvent
    | AiAgentArtifactVizQueryEvent
    | AiAgentFindContentCoverageEvent
    | AiAgentSuggestionsGeneratedEvent
    | AiAgentSuggestionImpressionEvent
    | AiAgentSuggestionClickEvent
    | AiAgentSuggestionSubmitEvent
    | AiAgentPullRequestViewedEvent
    | AiAgentReviewEvent
    | AiAgentThreadDumpDownloadedEvent
    | AiAgentPromptInputRequestClassifiedEvent
    | AiAgentMemoryEvent
    | AiRouterConfigUpdatedEvent
    | AiRouterInstructionsUpdatedEvent
    | AiRouterMessageRoutedEvent
    | ContentVerificationEvent
    | ContentReviewRequestEvent
    | ContentReviewSettingsUpdatedEvent
    | ContentReviewSimilarContentFoundEvent
    | ContentReviewNotificationSentEvent
    | AiCreditAllowanceAlertSentEvent
    | SchedulerOwnershipReassignedEvent
    | DashboardOwnershipReassignedEvent
    | DashboardOwnerAssignedEvent
    | ContentDraftSavedEvent
    | ContentDraftWrittenBackEvent
    | ContentDraftDismissedEvent
    | ContentDraftReopenedEvent
    | ContentDraftRebasedEvent
    | ContentAsCodeProposedEvent
    | ContentAsCodeWritebackFailedEvent
    | ContentAsCodeWritebackPullRequestEvent
    | ContentAsCodePulledFromGitEvent
    | ContentAsCodeSettingsStampedEvent
    | ExternalSourceStagedEvent
    | ExternalSourceLifecycleEvent
    | ExternalSourceIngestCompletedEvent
    | ExternalSourceIngestFailedEvent
    | ImpersonationEvent
    | PromptFetchedEvent
    | FeatureFlagCheckedAggregatedEvent
    | MobilePushNotificationEvent
    | PersistentFileGenerationRequestedEvent
    | PersistentFileGenerationCompletedEvent
    | PersistentFileUrlRequestedEvent
    | PersistentFileUrlRespondedEvent
    | UpgradeTelemetryAnalyticsEvent
    | DataAppAnalysisCompletedEvent
    | AiUsageEvent;

type UntypedEvent<T extends BaseTrack> = Omit<BaseTrack, 'event'> &
    T & {
        event: Exclude<T['event'], TypedEvent['event']>;
    };

type LightdashAnalyticsArguments = {
    lightdashConfig: LightdashConfig;
    writeKey: string;
    dataPlaneUrl: string;
    options?: ConstructorParameters<typeof Analytics>[1];
    eventEmitter?: EventEmitter;
    eventStreamSink?: EventStreamSink;
};

export class LightdashAnalytics extends Analytics {
    private readonly lightdashConfig: LightdashConfig;

    private readonly lightdashContext: Record<string, AnyType>;

    private readonly eventEmitter?: EventEmitter;

    private readonly eventStreamSink?: EventStreamSink;

    constructor({
        lightdashConfig,
        writeKey,
        dataPlaneUrl,
        options,
        eventEmitter,
        eventStreamSink,
    }: LightdashAnalyticsArguments) {
        super(writeKey, { ...options, dataPlaneUrl });

        this.lightdashConfig = lightdashConfig;
        this.eventEmitter = eventEmitter;
        this.eventStreamSink = eventStreamSink;
        this.lightdashContext = {
            app: {
                namespace: 'lightdash',
                name: 'lightdash_server',
                version: VERSION,
                mode: lightdashConfig.mode,
                siteUrl:
                    lightdashConfig.mode === LightdashMode.CLOUD_BETA ||
                    lightdashConfig.mode === LightdashMode.DEMO
                        ? lightdashConfig.siteUrl
                        : null,
                installId: process.env.LIGHTDASH_INSTALL_ID || uuidv4(),
                installType:
                    process.env.LIGHTDASH_INSTALL_TYPE ||
                    LightdashInstallType.UNKNOWN,
                installChartVersion:
                    process.env.LIGHTDASH_HELM_CHART_VERSION || null,
            },
        };
    }

    static anonymousId = process.env.LIGHTDASH_INSTALL_ID || uuidv4();

    // A fresh object per call, because rudderstack manipulates the arg.
    // Events tracked while handling a request also say which client made it
    // (web app, CLI, Desktop...), so any event can be filtered by client.
    private eventContext(): Record<string, AnyType> {
        const requestMethod = ExecutionContext.exists()
            ? ExecutionContext.get<ExecutionContextInfo>().request_method
            : undefined;
        return {
            ...this.lightdashContext,
            ...(requestMethod ? { requestMethod } : {}),
        };
    }

    identify(payload: Identify) {
        if (!this.lightdashConfig.rudder.writeKey) return; // Tracking disabled

        super.identify({
            ...payload,
            context: this.eventContext(),
        });
    }

    // RudderStack asserts that every event carries a userId or anonymousId.
    // A system event that forgot its actor lands under the instance id
    // instead of throwing inside the request that emitted it.
    private static ensureActor<T extends BaseTrack>(payload: T): T {
        if (payload.userId || payload.anonymousId) return payload;
        Logger.warn(
            `Analytics event ${payload.event} has no userId or anonymousId; using the instance anonymous id`,
        );
        return { ...payload, anonymousId: LightdashAnalytics.anonymousId };
    }

    track<T extends BaseTrack>(
        originalPayload: TypedEvent | UntypedEvent<T>,
        contentView?: ContentViewMetadata,
    ) {
        let payload = originalPayload;
        // Enrich only the usage copy; RudderStack and event metrics retain their payloads.
        this.eventStreamSink?.handle(
            contentView
                ? {
                      ...payload,
                      properties: {
                          ...payload.properties,
                          contentView: {
                              ...contentView,
                              eventId: uuidv4(),
                              occurredAt: new Date().toISOString(),
                          },
                      },
                  }
                : payload,
        );

        if (payload.properties && 'embeddedUsage' in payload.properties) {
            const { embeddedUsage, ...properties } = payload.properties;
            payload = { ...payload, properties } as typeof payload;
        }

        if (payload.properties && 'usageSearch' in payload.properties) {
            const { usageSearch, ...properties } = payload.properties;
            payload = { ...payload, properties } as typeof payload;
        }

        if (
            payload.event === 'query.completed' &&
            payload.properties &&
            ('semanticUsage' in payload.properties ||
                'errorMessage' in payload.properties)
        ) {
            const { semanticUsage, errorMessage, ...properties } =
                payload.properties as QueryCompletedEvent['properties'];
            payload = { ...payload, properties } as QueryCompletedEvent;
        }

        if (
            this.lightdashConfig.prometheus.enabled &&
            this.lightdashConfig.prometheus.eventMetricsEnabled
        ) {
            this.eventEmitter?.emit(
                `analytics.track.${payload.event}`,
                payload,
            );
        }

        if (!this.lightdashConfig.rudder.writeKey) return; // Tracking disabled
        if (isUserUpdatedEvent(payload)) {
            const basicEventProperties = {
                is_tracking_anonymized: payload.properties.isTrackingAnonymized,
                is_marketing_opted_in: payload.properties.isMarketingOptedIn,
                job_title: payload.properties.jobTitle,
                is_setup_complete: payload.properties.isSetupComplete,
            };

            super.track({
                ...LightdashAnalytics.ensureActor(payload),
                event: `${this.lightdashContext.app.name}.${payload.event}`,
                context: this.eventContext(),
                properties: payload.properties.isTrackingAnonymized
                    ? basicEventProperties
                    : {
                          ...basicEventProperties,
                          email: payload.properties.email,
                          first_name: payload.properties.firstName,
                          last_name: payload.properties.lastName,
                      },
            });
            return;
        }
        if (isUserVerifiedEvent(payload)) {
            super.track({
                ...LightdashAnalytics.ensureActor(payload),
                event: `${this.lightdashContext.app.name}.${payload.event}`,
                context: this.eventContext(),
                properties: {
                    ...payload.properties,
                    email: payload.properties.isTrackingAnonymized
                        ? undefined
                        : payload.properties.email,
                },
            });
            return;
        }
        if (isUserDeletedEvent(payload)) {
            const basicEventProperties = {
                context: payload.properties.context,
                organizationId: payload.properties.organizationId,
                deletedUserId: payload.properties.deletedUserId,
                is_tracking_anonymized: payload.properties.isTrackingAnonymized,
            };

            super.track({
                ...LightdashAnalytics.ensureActor(payload),
                event: `${this.lightdashContext.app.name}.${payload.event}`,
                context: this.eventContext(),
                properties: payload.properties.isTrackingAnonymized
                    ? basicEventProperties
                    : {
                          ...basicEventProperties,
                          firstName: payload.properties.firstName,
                          lastName: payload.properties.lastName,
                          email: payload.properties.email,
                      },
            });
            return;
        }

        if (isAiUsageEvent(payload)) {
            super.track({
                ...LightdashAnalytics.ensureActor(payload),
                event: `${this.lightdashContext.app.name}.${payload.event}`,
                context: this.eventContext(),
                properties: omitExternalUserId(payload.properties),
            });
            return;
        }

        super.track({
            ...LightdashAnalytics.ensureActor(payload),
            event: `${this.lightdashContext.app.name}.${payload.event}`,
            context: this.eventContext(),
        });
    }

    group(payload: Group) {
        if (!this.lightdashConfig.rudder.writeKey) return; // Tracking disabled

        super.group({
            ...payload,
            context: this.eventContext(),
        });
    }

    /**
     * Drains queued events over the wire. track() only enqueues, so without
     * this anything tracked during shutdown dies with the process. flush()
     * sends at most `flushAt` events per call, hence the loop.
     */
    async flushEvents(timeoutMs: number = 5000): Promise<void> {
        if (!this.lightdashConfig.rudder.writeKey) return; // Tracking disabled

        const deadline = Date.now() + timeoutMs;
        try {
            do {
                // eslint-disable-next-line no-await-in-loop
                await this.flush();
            } while (this.queue.length > 0 && Date.now() < deadline);
            // track() auto-flushes on its own once the queue reaches flushAt,
            // so an empty queue can still have requests in flight. Flushing an
            // empty queue resolves only once that pending chain settles.
            await this.flush();
        } catch (e) {
            Logger.warn(`Failed to flush analytics events: ${e}`);
        }
    }

    trackFeatureFlagChecks(
        entries: FeatureFlagCheckAggregateEntry[],
        processType: FeatureFlagCheckProcessType,
    ) {
        entries.forEach((entry) => {
            this.track({
                event: 'feature_flag.checked_aggregated',
                anonymousId: LightdashAnalytics.anonymousId,
                properties: {
                    ...entry,
                    processType,
                },
            });
        });
    }

    /**
     * Track events from an account. This lets us centralize common properties that are found in req.account.
     */
    trackAccount<T extends BaseTrack>(
        account: Account,
        basePayload: TypedEvent | UntypedEvent<T>,
        contentView?: ContentViewMetadata,
    ) {
        const payload = {
            ...basePayload,
        };

        if (!payload.properties) {
            payload.properties = {};
        }

        if (account.user.type === 'registered') {
            payload.userId = account.user.id;
        } else {
            payload.anonymousId = 'embed';
            payload.properties.externalId = account.user.id;
        }

        // TODO: Could these be top-level fields rather than properties?
        payload.properties.organizationId =
            account.organization.organizationUuid;

        if (
            this.lightdashConfig.usageEvents.enabled &&
            ((payload.event === 'embed_dashboard.viewed' &&
                contentView?.context === 'embed') ||
                payload.event === 'download_results.started' ||
                payload.event === 'download_results.completed' ||
                payload.event === 'download_results.error')
        ) {
            const embeddedUsage = getEmbeddedUsageAttribution(account);
            if (embeddedUsage) {
                payload.properties = { ...payload.properties, embeddedUsage };
            }
        }

        if (contentView) this.track(payload, contentView);
        else this.track(payload);
    }
}
