import { type AiReviewNotificationEvent } from '../ee/types/aiReviewNotification';
import assertUnreachable from '../utils/assertUnreachable';
import {
    type AgentConnectionExecution,
    type AgentConnectionTaskEffect,
} from './agentConnectionGrants';
import { type AnyType } from './any';
import { type ApiSuccess } from './api/success';
import { type ConditionalFormattingConfig } from './conditionalFormatting';
import { type ContentReviewNotificationEvent } from './contentReviewRequests';
import type { DownloadFileType, XlsxExportContent } from './downloadFile';
import { type Explore, type ExploreError } from './explore';
import {
    type DashboardFilterRule,
    type DashboardFilters,
    type Filters,
} from './filter';
import { type KnexPaginatedData } from './knex-paginate';
import { type ParametersValuesMap, type ParameterValue } from './parameters';
import { type PersistentDownloadFileAccessMode } from './persistentDownloadFile';
import { type PersonalAccessTokenReference } from './personalAccessToken';
import { type PivotConfig } from './pivot';
import type { CompilationSource } from './projectCompileLogs';
import { SchedulerResourceType } from './schedulerLog';
import type { PartialFailure, SchedulerRun } from './schedulerLog';
import { type DateGranularity } from './timeFrames';
import { type ValidationTarget } from './validation';

export type SchedulerCsvOptions = {
    formatted: boolean;
    limit: 'table' | 'all' | number;
    asAttachment?: boolean;
    exportPivotedData?: boolean;
    xlsxFileLayout?: 'zip' | 'workbook';
    // XLSX dashboard exports: CHART_IMAGE renders non-table chart tiles as
    // pictures; table tiles and SQL charts always export rows.
    xlsxContent?: XlsxExportContent;
};

export type SchedulerImageOptions = {
    withPdf?: boolean;
    pagePerTab?: boolean;
};

export type SchedulerGsheetsOptions = {
    gdriveId: string;
    gdriveName: string;
    gdriveOrganizationName: string;
    url: string;
    tabName?: string;
    showFilters?: boolean;
};
export type SchedulerPdfOptions = {
    pagePerTab?: boolean;
};
export type SchedulerOptions =
    | SchedulerCsvOptions
    | SchedulerImageOptions
    | SchedulerGsheetsOptions
    | SchedulerPdfOptions;

export enum SchedulerJobStatus {
    SCHEDULED = 'scheduled',
    STARTED = 'started',
    COMPLETED = 'completed',
    ERROR = 'error',
}

export enum SchedulerFormat {
    CSV = 'csv',
    XLSX = 'xlsx',
    IMAGE = 'image',
    GSHEETS = 'gsheets',
    PDF = 'pdf',
}

export enum JobPriority {
    HIGH = 0, // UI-waiting jobs (queries, download csv, compile)
    MEDIUM = 1, // Related jobs (validate/catalogindex)
    LOW = 2, // Background jobs (scheduled deliveries, sheets sync)
}

export enum ThresholdOperator {
    GREATER_THAN = 'greaterThan',
    LESS_THAN = 'lessThan',
    INCREASED_BY = 'increasedBy',
    DECREASED_BY = 'decreasedBy',
    // HAS_CHANGED = '=',
}

export enum NotificationFrequency {
    ALWAYS = 'always',
    ONCE = 'once',
    // DAILY = 'daily',
}
export const operatorActionValue = (
    operator: ThresholdOperator,
    value: number | string,
    highlight: string = '*',
) => {
    switch (operator) {
        case ThresholdOperator.GREATER_THAN:
            return `exceeded ${highlight}${value}${highlight}`;
        case ThresholdOperator.LESS_THAN:
            return `fell below ${highlight}${value}${highlight}`;
        case ThresholdOperator.INCREASED_BY:
            return `increased by ${highlight}${value}%${highlight} or more`;
        case ThresholdOperator.DECREASED_BY:
            return `decreased by ${highlight}${value}%${highlight} or less`;
        default:
            assertUnreachable(
                operator,
                `Unknown threshold operator: ${operator}`,
            );
    }
    return '';
};

export type ThresholdOptions = {
    operator: ThresholdOperator;
    fieldId: string;
    value: number;
};

export type SchedulerBase = {
    schedulerUuid: string;
    slug: string;
    name: string;
    message?: string;
    createdAt: Date;
    updatedAt: Date;
    createdBy: string;
    createdByName: string | null;
    format: SchedulerFormat;
    cron: string;
    timezone?: string;
    projectSchedulerTimezone?: string;
    savedChartUuid: string | null;
    savedChartName: string | null;
    dashboardUuid: string | null;
    dashboardName: string | null;
    savedSqlUuid: string | null;
    savedSqlName: string | null;
    appUuid: string | null;
    appName: string | null;
    options: SchedulerOptions;
    thresholds?: ThresholdOptions[]; // it can ben an array of AND conditions
    enabled: boolean;
    automaticallyDisabledReason?: string;
    notificationFrequency?: NotificationFrequency;
    includeLinks: boolean;
    /**
     * Email targets only: send a bare text/plain email (no HTML template, no
     * Lightdash branding) with the file attached. Slack and webhook targets are
     * unaffected.
     */
    plainTextEmail: boolean;
    /**
     * Read query results from the results cache when a valid entry exists,
     * instead of always running a fresh warehouse query.
     */
    useCachedResults: boolean;
    projectUuid?: string | null;
    projectName?: string | null;
};

export type ChartScheduler = SchedulerBase & {
    savedChartUuid: string;
    dashboardUuid: null;
    savedSqlUuid: null;
    appUuid: null;
    filters?: Filters;
    parameters?: ParametersValuesMap;
};

/** A delivery cannot clear a control: no entry means the control's saved value */
export type SchedulerParameterControlValues = Record<string, ParameterValue>;

export const isDashboardScheduler = (
    scheduler: Scheduler | CreateSchedulerAndTargets | SendNowScheduler,
): scheduler is DashboardScheduler | InlineDashboardScheduler =>
    'dashboardUuid' in scheduler && !!scheduler.dashboardUuid;

export type DashboardScheduler = SchedulerBase & {
    savedChartUuid: null;
    dashboardUuid: string;
    savedSqlUuid: null;
    appUuid: null;
    filters?: DashboardFilterRule[];
    parameters?: ParametersValuesMap;
    /** Values by dashboard parameter control id, under `parameters` and over each control's saved value */
    parameterControlValues?: SchedulerParameterControlValues;
    customViewportWidth?: number;
    selectedTabs: string[] | null;
};

// Filter overrides by scheduler type: chart-native Filters for charts,
// DashboardFilterRule[] for dashboards.
export type SchedulerFilters = Filters | DashboardFilterRule[];

export type SqlChartScheduler = SchedulerBase & {
    savedChartUuid: null;
    dashboardUuid: null;
    savedSqlUuid: string;
    appUuid: null;
};

/**
 * A data app's shareable URL state (the page's `?state=` param, parsed),
 * snapshotted onto the scheduler so the delivery renders that view.
 * Keep the size cap in sync with MAX_URL_STATE_CHARS in
 * packages/query-sdk/src/urlState.ts and useAppUrlStateSync.
 */
export type SchedulerAppState = Record<string, unknown>;

export const MAX_SCHEDULER_APP_STATE_CHARS = 4096;

export const isValidSchedulerAppState = (
    value: unknown,
): value is SchedulerAppState =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    JSON.stringify(value).length <= MAX_SCHEDULER_APP_STATE_CHARS;

export type AppScheduler = SchedulerBase & {
    savedChartUuid: null;
    dashboardUuid: null;
    savedSqlUuid: null;
    appUuid: string;
    appState?: SchedulerAppState;
};

export const isAppScheduler = (
    data: Scheduler | CreateSchedulerAndTargets | SendNowScheduler,
): data is AppScheduler | InlineAppScheduler =>
    'appUuid' in data && !!data.appUuid;

export const isSqlChartScheduler = (
    scheduler: Scheduler | CreateSchedulerAndTargets | SendNowScheduler,
): scheduler is SqlChartScheduler | InlineSqlChartScheduler =>
    'savedSqlUuid' in scheduler && !!scheduler.savedSqlUuid;

export type Scheduler =
    | ChartScheduler
    | DashboardScheduler
    | SqlChartScheduler
    | AppScheduler;

export type SchedulerAndTargets = Scheduler & {
    targets: (
        | SchedulerSlackTarget
        | SchedulerEmailTarget
        | SchedulerMsTeamsTarget
        | SchedulerGoogleChatTarget
    )[];
    latestRun?: SchedulerRun | null;
};

export type SchedulerAiAugmentationType = 'agent' | 'fast_model';

/**
 * Enterprise-only AI augmentation attached to a scheduled delivery. On each
 * fire the agent (or ambient fast model) writes the delivery message from the
 * delivery's content and the prompt. Persisted in the EE `scheduler_ai_augmentation`
 * satellite table, not on the scheduler itself, so OSS carries none of it.
 */
export type SchedulerAiAugmentation =
    | {
          type: 'agent';
          prompt: string;
          agentUuid: string;
          sourceThreadUuid: string | null;
      }
    | {
          type: 'fast_model';
          prompt: string;
      };

export type SchedulerSlackTarget = {
    schedulerSlackTargetUuid: string;
    createdAt: Date;
    updatedAt: Date;
    schedulerUuid: string;
    channel: string;
};
export type SchedulerMsTeamsTarget = {
    schedulerMsTeamsTargetUuid: string;
    createdAt: Date;
    updatedAt: Date;
    schedulerUuid: string;
    webhook: string;
};
export type SchedulerGoogleChatTarget = {
    schedulerGoogleChatTargetUuid: string;
    createdAt: Date;
    updatedAt: Date;
    schedulerUuid: string;
    googleChatWebhook: string;
};
export type SchedulerEmailTarget = {
    schedulerEmailTargetUuid: string;
    createdAt: Date;
    updatedAt: Date;
    schedulerUuid: string;
    recipient: string;
};

export type CreateSchedulerTarget =
    | Pick<SchedulerSlackTarget, 'channel'>
    | Pick<SchedulerMsTeamsTarget, 'webhook'>
    | Pick<SchedulerGoogleChatTarget, 'googleChatWebhook'>
    | Pick<SchedulerEmailTarget, 'recipient'>;

export const getSchedulerTargetUuid = (
    target:
        | SchedulerSlackTarget
        | SchedulerMsTeamsTarget
        | SchedulerGoogleChatTarget
        | SchedulerEmailTarget
        | CreateSchedulerTarget,
): string | undefined => {
    if ('schedulerSlackTargetUuid' in target) {
        return target.schedulerSlackTargetUuid;
    }
    if ('schedulerMsTeamsTargetUuid' in target) {
        return target.schedulerMsTeamsTargetUuid;
    }
    if ('schedulerGoogleChatTargetUuid' in target) {
        return target.schedulerGoogleChatTargetUuid;
    }
    if ('schedulerEmailTargetUuid' in target) {
        return target.schedulerEmailTargetUuid;
    }
    return undefined;
};

export type UpdateSchedulerSlackTarget = Pick<
    SchedulerSlackTarget,
    'schedulerSlackTargetUuid' | 'channel'
>;

export type UpdateSchedulerMsTeamsTarget = Pick<
    SchedulerMsTeamsTarget,
    'schedulerMsTeamsTargetUuid' | 'webhook'
>;

export type UpdateSchedulerGoogleChatTarget = Pick<
    SchedulerGoogleChatTarget,
    'schedulerGoogleChatTargetUuid' | 'googleChatWebhook'
>;

export type UpdateSchedulerEmailTarget = Pick<
    SchedulerEmailTarget,
    'schedulerEmailTargetUuid' | 'recipient'
>;

export type CreateSchedulerAndTargets = Omit<
    Scheduler,
    | 'schedulerUuid'
    | 'slug'
    | 'createdAt'
    | 'updatedAt'
    | 'createdByName'
    | 'automaticallyDisabledReason'
    | 'savedChartName'
    | 'dashboardName'
    | 'savedSqlName'
    | 'plainTextEmail'
    | 'useCachedResults'
> & {
    // Optional on the wire so existing API clients keep working; absent means
    // the branded HTML email, which is what they already get.
    plainTextEmail?: boolean;
    // Absent means a fresh query on every run.
    useCachedResults?: boolean;
    slug?: string;
    targets: CreateSchedulerTarget[];
    // Transient: carries the AI augmentation for an unsaved "send now" so the
    // worker can run it without a persisted row. Never written to the scheduler
    // table (persisted separately via the ai-augmentation sub-resource).
    aiAugmentation?: SchedulerAiAugmentation | null;
    // Transient: "send now" from the edit modal of a saved scheduler carries
    // that scheduler's uuid so delivery links can open the delivery. Only used
    // for link building — must not reclassify the payload as a saved scheduler
    // (send-now filter/batch semantics key off schedulerUuid being absent).
    sourceSchedulerUuid?: string;
};

type InlineSchedulerBase = Omit<
    CreateSchedulerAndTargets,
    'cron' | 'savedChartUuid' | 'dashboardUuid' | 'savedSqlUuid' | 'appUuid'
> & {
    // Inline deliveries do not need a recurring schedule.
    cron?: string;
};

type InlineChartScheduler = InlineSchedulerBase &
    Pick<
        ChartScheduler,
        | 'savedChartUuid'
        | 'dashboardUuid'
        | 'savedSqlUuid'
        | 'appUuid'
        | 'filters'
        | 'parameters'
    >;

type InlineDashboardScheduler = InlineSchedulerBase &
    Pick<
        DashboardScheduler,
        | 'savedChartUuid'
        | 'dashboardUuid'
        | 'savedSqlUuid'
        | 'appUuid'
        | 'filters'
        | 'parameters'
        | 'parameterControlValues'
        | 'customViewportWidth'
    > & {
        selectedTabs?: string[] | null;
    };

type InlineSqlChartScheduler = InlineSchedulerBase &
    Pick<
        SqlChartScheduler,
        'savedChartUuid' | 'dashboardUuid' | 'savedSqlUuid' | 'appUuid'
    >;

type InlineAppScheduler = InlineSchedulerBase &
    Pick<
        AppScheduler,
        | 'savedChartUuid'
        | 'dashboardUuid'
        | 'savedSqlUuid'
        | 'appUuid'
        | 'appState'
    >;

export type SendNowScheduler =
    | InlineChartScheduler
    | InlineDashboardScheduler
    | InlineSqlChartScheduler
    | InlineAppScheduler;

export type CreateSchedulerAndTargetsWithoutIds = Omit<
    CreateSchedulerAndTargets,
    'savedChartUuid' | 'dashboardUuid' | 'savedSqlUuid' | 'createdBy'
>;

export type UpdateSchedulerAndTargets = Pick<
    Scheduler,
    | 'schedulerUuid'
    | 'name'
    | 'message'
    | 'cron'
    | 'timezone'
    | 'format'
    | 'options'
    | 'thresholds'
    | 'notificationFrequency'
    | 'includeLinks'
> & {
    plainTextEmail?: boolean;
    useCachedResults?: boolean;
    filters?: SchedulerFilters;
    parameters?: ParametersValuesMap;
    parameterControlValues?: SchedulerParameterControlValues;
    customViewportWidth?: number;
    selectedTabs?: string[] | null;
    appState?: SchedulerAppState | null;
    targets: Array<
        | CreateSchedulerTarget
        | UpdateSchedulerSlackTarget
        | UpdateSchedulerEmailTarget
        | UpdateSchedulerMsTeamsTarget
        | UpdateSchedulerGoogleChatTarget
    >;
};

export type UpdateSchedulerAndTargetsWithoutId = Omit<
    UpdateSchedulerAndTargets,
    'schedulerUuid'
>;

export const isUpdateSchedulerSlackTarget = (
    data: CreateSchedulerTarget | UpdateSchedulerSlackTarget,
): data is UpdateSchedulerSlackTarget =>
    'schedulerSlackTargetUuid' in data && !!data.schedulerSlackTargetUuid;

export const isUpdateSchedulerMsTeamsTarget = (
    data: CreateSchedulerTarget | UpdateSchedulerSlackTarget,
): data is UpdateSchedulerMsTeamsTarget =>
    'schedulerMsTeamsTargetUuid' in data && !!data.schedulerMsTeamsTargetUuid;

export const isUpdateSchedulerGoogleChatTarget = (
    data:
        | CreateSchedulerTarget
        | UpdateSchedulerSlackTarget
        | UpdateSchedulerGoogleChatTarget,
): data is UpdateSchedulerGoogleChatTarget =>
    'schedulerGoogleChatTargetUuid' in data &&
    !!data.schedulerGoogleChatTargetUuid;

export const isUpdateSchedulerEmailTarget = (
    data: CreateSchedulerTarget | UpdateSchedulerEmailTarget,
): data is UpdateSchedulerEmailTarget =>
    'schedulerEmailTargetUuid' in data && !!data.schedulerEmailTargetUuid;

export const isChartScheduler = (
    data: Scheduler | CreateSchedulerAndTargets | SendNowScheduler,
): data is ChartScheduler | InlineChartScheduler =>
    'savedChartUuid' in data && !!data.savedChartUuid;

export const getSchedulerResourcePath = (
    projectUuid: string,
    resourceType: SchedulerResourceType,
    resourceUuid: string,
): string => {
    const project = `/projects/${projectUuid}`;
    switch (resourceType) {
        case SchedulerResourceType.CHART:
            return `${project}/saved/${resourceUuid}/view`;
        case SchedulerResourceType.SQL_CHART:
            return `${project}/sql-runner/${resourceUuid}`;
        case SchedulerResourceType.DASHBOARD:
            return `${project}/dashboards/${resourceUuid}/view`;
        case SchedulerResourceType.APP:
            return `${project}/apps/${resourceUuid}/view`;
        default:
            return assertUnreachable(
                resourceType,
                'Unknown scheduler resource type',
            );
    }
};

export const getSchedulerResourceTypeAndId = (
    scheduler: Scheduler | CreateSchedulerAndTargets | SendNowScheduler,
): { resourceType: SchedulerResourceType; resourceId: string } => {
    if (isChartScheduler(scheduler)) {
        return {
            resourceType: SchedulerResourceType.CHART,
            resourceId: scheduler.savedChartUuid,
        };
    }
    if (isSqlChartScheduler(scheduler)) {
        return {
            resourceType: SchedulerResourceType.SQL_CHART,
            resourceId: scheduler.savedSqlUuid,
        };
    }
    if (isDashboardScheduler(scheduler)) {
        return {
            resourceType: SchedulerResourceType.DASHBOARD,
            resourceId: scheduler.dashboardUuid,
        };
    }
    if (isAppScheduler(scheduler)) {
        return {
            resourceType: SchedulerResourceType.APP,
            resourceId: scheduler.appUuid,
        };
    }
    throw new Error('Unknown scheduler resource type');
};

export const isChartCreateScheduler = (
    data: CreateSchedulerAndTargets | SendNowScheduler,
): data is
    | (ChartScheduler & { targets: CreateSchedulerTarget[] })
    | InlineChartScheduler => 'savedChartUuid' in data && !!data.savedChartUuid;

export const isDashboardCreateScheduler = (
    data: CreateSchedulerAndTargets | SendNowScheduler,
): data is
    | (DashboardScheduler & { targets: CreateSchedulerTarget[] })
    | InlineDashboardScheduler =>
    'dashboardUuid' in data && !!data.dashboardUuid;

export const isAppCreateScheduler = (
    data: CreateSchedulerAndTargets | SendNowScheduler,
): data is
    | (AppScheduler & { targets: CreateSchedulerTarget[] })
    | InlineAppScheduler => 'appUuid' in data && !!data.appUuid;

export const isSlackTarget = (
    target:
        | SchedulerSlackTarget
        | SchedulerEmailTarget
        | SchedulerMsTeamsTarget
        | SchedulerGoogleChatTarget,
): target is SchedulerSlackTarget => 'channel' in target;

export const isMsTeamsTarget = (
    target:
        | SchedulerSlackTarget
        | SchedulerEmailTarget
        | SchedulerMsTeamsTarget
        | SchedulerGoogleChatTarget,
): target is SchedulerMsTeamsTarget => 'webhook' in target;

export const isGoogleChatTarget = (
    target:
        | SchedulerSlackTarget
        | SchedulerEmailTarget
        | SchedulerMsTeamsTarget
        | SchedulerGoogleChatTarget,
): target is SchedulerGoogleChatTarget => 'googleChatWebhook' in target;

export const isEmailTarget = (
    target:
        | SchedulerSlackTarget
        | SchedulerEmailTarget
        | SchedulerMsTeamsTarget
        | SchedulerGoogleChatTarget,
): target is SchedulerEmailTarget => 'recipient' in target;

export const isCreateSchedulerSlackTarget = (
    target:
        | Pick<SchedulerSlackTarget, 'channel'>
        | Pick<SchedulerEmailTarget, 'recipient'>
        | Pick<SchedulerMsTeamsTarget, 'webhook'>
        | Pick<SchedulerGoogleChatTarget, 'googleChatWebhook'>,
): target is Pick<SchedulerSlackTarget, 'channel'> => 'channel' in target;

export const isCreateSchedulerMsTeamsTarget = (
    target:
        | Pick<SchedulerSlackTarget, 'channel'>
        | Pick<SchedulerEmailTarget, 'recipient'>
        | Pick<SchedulerMsTeamsTarget, 'webhook'>
        | Pick<SchedulerGoogleChatTarget, 'googleChatWebhook'>,
): target is Pick<SchedulerMsTeamsTarget, 'webhook'> => 'webhook' in target;

export const isCreateSchedulerGoogleChatTarget = (
    target:
        | Pick<SchedulerSlackTarget, 'channel'>
        | Pick<SchedulerEmailTarget, 'recipient'>
        | Pick<SchedulerMsTeamsTarget, 'webhook'>
        | Pick<SchedulerGoogleChatTarget, 'googleChatWebhook'>,
): target is Pick<SchedulerGoogleChatTarget, 'googleChatWebhook'> =>
    'googleChatWebhook' in target;

export const isSchedulerCsvOptions = (
    options:
        | SchedulerCsvOptions
        | SchedulerImageOptions
        | SchedulerGsheetsOptions,
): options is SchedulerCsvOptions => options && 'limit' in options;

export const isSchedulerImageOptions = (
    options:
        | SchedulerCsvOptions
        | SchedulerImageOptions
        | SchedulerGsheetsOptions,
): options is SchedulerImageOptions => options && 'withPdf' in options;

export const isSchedulerGsheetsOptions = (
    options:
        | SchedulerCsvOptions
        | SchedulerImageOptions
        | SchedulerGsheetsOptions,
): options is SchedulerGsheetsOptions => options && 'gdriveId' in options;

export type ApiSchedulerAndTargetsResponse = {
    status: 'ok';
    results: SchedulerAndTargets;
};

export type ApiSchedulerAiAugmentationResponse = {
    status: 'ok';
    results: SchedulerAiAugmentation | null;
};

export type ApiAppSchedulersResponse = {
    status: 'ok';
    results: SchedulerAndTargets[];
};

export type ApiCreateAppSchedulerResponse = ApiSchedulerAndTargetsResponse;

export type ApiSchedulersResponse = ApiSuccess<
    KnexPaginatedData<SchedulerAndTargets[]>
>;

export type ScheduledJobs = {
    date: Date;
    id: string;
};
export type ApiScheduledJobsResponse = {
    status: 'ok';
    results: ScheduledJobs[];
};

export type ApiTestSchedulerResponse = {
    status: 'ok';
    results: {
        jobId: string;
    };
};

export type ReassignSchedulerOwnerRequest = {
    schedulerUuids: string[];
    newOwnerUserUuid: string;
};

export type ApiReassignSchedulerOwnerResponse = ApiSuccess<
    SchedulerAndTargets[]
>;

export type UserSchedulersSummary = {
    totalCount: number;
    hasGsheetsSchedulers: boolean;
    byProject: Array<{
        projectUuid: string;
        projectName: string;
        count: number;
    }>;
};

export type ReassignUserSchedulersRequest = {
    newOwnerUserUuid: string;
};

export type ApiUserSchedulersSummaryResponse =
    ApiSuccess<UserSchedulersSummary>;

export type ApiReassignUserSchedulersResponse = ApiSuccess<{
    reassignedCount: number;
}>;

export type AgentWorkMarker = {
    userUuid: string;
    organizationUuid: string;
    projectUuid: string;
};

export type TraceTaskBase = {
    agentConnectionExecution?: AgentConnectionExecution | null;
    agentConnectionEffect?: AgentConnectionTaskEffect;
    agentWork?: AgentWorkMarker;
    organizationUuid: string;
    projectUuid: string;
    userUuid: string;
    schedulerUuid?: string;
};

export type PublishAnnouncementPayload = TraceTaskBase & {
    announcementUuid: string;
};

export type IngestExternalSourceJobPayload = TraceTaskBase & {
    attemptUuid: string;
    sourceUuid: string;
};

export type ScanApiSourceSchemaJobPayload = TraceTaskBase & {
    externalConnectionUuid: string;
};

export type ManagedAgentHeartbeatTriggeredBy = 'cron' | 'manual' | 'on_enable';

export type ManagedAgentHeartbeatPayload = TraceTaskBase & {
    triggeredBy?: ManagedAgentHeartbeatTriggeredBy;
};

export type QueueTraceProperties = {
    traceHeader?: string;
    baggageHeader?: string;
    otelTraceparent?: string;
    otelBaggage?: string;
    sentryMessageId?: string;
};

// Scheduler task types
export type ScheduledDeliveryPayload = TraceTaskBase &
    (
        | SendNowScheduler
        | (Pick<Scheduler, 'schedulerUuid'> & {
              executionUserUuid?: string;
              cronScheduledAt?: string;
          })
    );

export const isCreateScheduler = (
    data: ScheduledDeliveryPayload,
): data is SendNowScheduler & TraceTaskBase => 'targets' in data;
export const hasSchedulerUuid = (
    data: SchedulerAndTargets | CreateSchedulerAndTargets | SendNowScheduler,
): data is SchedulerAndTargets => 'schedulerUuid' in data;

export const getSchedulerUuid = (
    data:
        | CreateSchedulerAndTargets
        | SendNowScheduler
        | Pick<Scheduler, 'schedulerUuid'>,
): string | undefined =>
    'schedulerUuid' in data ? data.schedulerUuid : undefined;

export const getSourceSchedulerUuid = (
    data:
        | CreateSchedulerAndTargets
        | SendNowScheduler
        | Pick<Scheduler, 'schedulerUuid'>,
): string | undefined =>
    'sourceSchedulerUuid' in data ? data.sourceSchedulerUuid : undefined;

export enum LightdashPage {
    DASHBOARD = 'dashboard',
    CHART = 'chart',
    EXPLORE = 'explore',
    SQL_CHART = 'sql_chart',
    APP = 'app',
    AI_ARTIFACT = 'ai_artifact',
    DOCUMENT = 'document',
}

// Info-only delivery notice — never a failure, must not affect run status.
export type DeliveryNotice = {
    type: 'limit_reached';
    label: string;
    rowCount: number;
};

export type NotificationPayloadBase = {
    aiSummaryOriginalMessage?: string | null;
    schedulerUuid?: string;
    scheduledTime: Date;
    jobGroup: string;
    page: {
        url: string;
        details: {
            name: string;
            description: string | undefined;
        };
        pageType: LightdashPage;
        organizationUuid: string;
        imageUrl?: string;
        imageS3Key?: string;
        csvUrl?: {
            path: string;
            filename: string;
            localPath: string;
            truncated: boolean;
        };
        csvUrls?: {
            path: string;
            filename: string;
            chartName?: string;
            localPath: string;
            truncated: boolean;
        }[];
        pdfFile?: {
            source: string;
            fileName: string;
        };
        pdfPageCount?: number;
        failures?: PartialFailure[];
        notices?: DeliveryNotice[];
    };
    scheduler: SchedulerAndTargets | SendNowScheduler;
};

export type SlackNotificationPayload = TraceTaskBase &
    NotificationPayloadBase & {
        schedulerSlackTargetUuid?: string;
        channel: string;
    };
export type MsTeamsNotificationPayload = TraceTaskBase &
    NotificationPayloadBase & {
        schedulerMsTeamsTargetUuid?: string;
        webhook: string;
    };

export type EmailNotificationPayload = TraceTaskBase &
    NotificationPayloadBase & {
        schedulerEmailTargetUuid?: string;
        recipient: string;
    };

export type GsheetsNotificationPayload = TraceTaskBase & {
    scheduledTime: Date;
} & (
        | {
              schedulerUuid: string;
              jobGroup: string;
              // Original cron occurrence; absent on manual and previously queued jobs.
              cronScheduledAt?: string;
              scheduler?: never;
          }
        | {
              scheduler: SendNowScheduler;
              schedulerUuid?: never;
              jobGroup?: never;
              cronScheduledAt?: never;
          }
    );

// Batch notification payloads - one job per delivery type instead of per recipient
export type SlackBatchNotificationPayload = TraceTaskBase &
    Omit<NotificationPayloadBase, 'scheduler'> & {
        targets: SchedulerSlackTarget[];
        scheduler: SchedulerAndTargets;
    };

export type EmailBatchNotificationPayload = TraceTaskBase &
    Omit<NotificationPayloadBase, 'scheduler'> & {
        targets: SchedulerEmailTarget[];
        scheduler: SchedulerAndTargets;
    };

export type MsTeamsBatchNotificationPayload = TraceTaskBase &
    Omit<NotificationPayloadBase, 'scheduler'> & {
        targets: SchedulerMsTeamsTarget[];
        scheduler: SchedulerAndTargets;
    };

export type GoogleChatNotificationPayload = TraceTaskBase &
    NotificationPayloadBase & {
        schedulerGoogleChatTargetUuid?: string;
        googleChatWebhook: string;
    };

export type GoogleChatBatchNotificationPayload = TraceTaskBase &
    Omit<NotificationPayloadBase, 'scheduler'> & {
        targets: SchedulerGoogleChatTarget[];
        scheduler: SchedulerAndTargets;
    };

// Result tracking for batch deliveries
export type DeliveryResult = {
    target: string; // channel ID, email, or webhook URL
    targetUuid?: string;
    success: boolean;
    error?: string;
};

export type BatchDeliveryResult = {
    type: 'slack' | 'email' | 'msteams' | 'googlechat';
    total: number;
    succeeded: number;
    failed: number;
    results: DeliveryResult[];
};

export type GsheetExportProgress = {
    phase: 'query' | 'upload';
    attempt: number;
};

export type ApiCsvUrlResponse = {
    status: 'ok';
    results: {
        url: string;
        status: string;
        truncated: boolean;
        progress: GsheetExportProgress | null;
    };
};

export type SchedulerCreateProjectWithCompilePayload = Omit<
    TraceTaskBase,
    'projectUuid'
> & {
    createdByUserUuid: string;
    requestMethod: string;
    isPreview: boolean;
    data: string; // base64 string (CreateProject)
    jobUuid: string;
    projectUuid: undefined; // New project uuid is not known at this point
};

export type CopyPreviewContentPayload = TraceTaskBase & {
    upstreamProjectUuid: string;
    jobUuid: string;
    requestMethod: string;
    compile: {
        jobUuid: string;
        validateAfterCompile: boolean;
    } | null;
};

export type CompileProjectPayload = TraceTaskBase & {
    createdByUserUuid: string;
    requestMethod: string;
    jobUuid: string;
    isPreview: boolean;
    validateAfterCompile?: boolean;
    // Apply charts and dashboards as code from the repo once compiled
    syncContentAfterCompile?: boolean;
    compilationSource?: CompilationSource;
    // Saves only what changed since the last compile when the worker can tell; full otherwise
    incremental?: boolean;
};

export type PreAggregateMaterializationTrigger =
    | 'compile'
    | 'cron'
    | 'manual'
    | 'webhook';

export type MaterializePreAggregatePayload = TraceTaskBase & {
    preAggregateDefinitionUuid: string;
    trigger: PreAggregateMaterializationTrigger;
};

export type ReplaceCustomFieldsPayload = TraceTaskBase;

export type BackfillDefaultUserSpacesPayload = TraceTaskBase;

export type ValidateProjectPayload = TraceTaskBase & {
    context: 'lightdash_app' | 'dbt_refresh' | 'test_and_compile' | 'cli';
    explores?: (Explore | ExploreError)[];
    validationTargets?: ValidationTarget[];
    onlyValidateExploresInArgs?: boolean;
};

export type ApiJobScheduledResponse = {
    status: 'ok';
    results: {
        jobId: string;
    };
};

export type ApiJobStatusResponse = {
    status: 'ok';
    results: {
        status: SchedulerJobStatus;
        details: Record<string, AnyType> | null;
    };
};

export type SchedulerCronUpdate = { schedulerUuid: string; cron: string };

export type ExportCsvDashboardPayload = TraceTaskBase & {
    dashboardUuid: string;
    dashboardFilters: DashboardFilters;
    selectedTabs: string[] | null;
    dateZoomGranularity?: DateGranularity | string;
};

export type ExportContentFormat =
    | SchedulerFormat.IMAGE
    | SchedulerFormat.PDF
    | SchedulerFormat.CSV
    | SchedulerFormat.XLSX;

export type ExportContentPayload = TraceTaskBase & {
    resourceType: SchedulerResourceType.DASHBOARD | SchedulerResourceType.CHART;
    resourceUuid: string;
    format: ExportContentFormat;
    options: SchedulerCsvOptions | SchedulerImageOptions;
    dashboardFilters?: DashboardFilters;
    dateZoomGranularity?: DateGranularity | string | null;
    customViewportWidth?: number;
    selectedTabs?: string[] | null;
    parameters?: ParametersValuesMap;
    tileParameters?: Record<
        string,
        { parameters: ParametersValuesMap; excludedParameterKeys: string[] }
    >;
    // Set for embed/JWT exports so the scheduler worker can rebuild the
    // anonymous account (no DB user) and run each tile query under it.
    encodedJwt?: string;
};

export type ExportContentRequest = {
    format: ExportContentFormat;
    options?: SchedulerCsvOptions | SchedulerImageOptions;
    dashboardFilters?: DashboardFilters;
    /** Omit to use the dashboard's default date zoom; null for no date zoom */
    dateZoomGranularity?: DateGranularity | string | null;
    customViewportWidth?: number;
    selectedTabs?: string[] | null;
    parameters?: ParametersValuesMap;
    tileParameters?: Record<
        string,
        { parameters: ParametersValuesMap; excludedParameterKeys: string[] }
    >;
};

/** Renders one saved version of a Document to PDF as the requesting user. */
export type ExportDocumentPdfPayload = TraceTaskBase & {
    documentUuid: string;
    versionUuid: string;
    documentName: string;
};

export type DownloadAsyncQueryResultsPayload = TraceTaskBase & {
    personalAccessToken?: PersonalAccessTokenReference;
    queryUuid: string;
    type?: DownloadFileType;
    onlyRaw?: boolean;
    showTableNames?: boolean;
    customLabels?: Record<string, string>;
    columnOrder?: string[];
    hiddenFields?: string[];
    pivotConfig?: PivotConfig;
    exportPivotedData?: boolean;
    attachmentDownloadName?: string;
    conditionalFormattings?: ConditionalFormattingConfig[];
    showColumnTotals?: boolean;
    xlsxContent?: XlsxExportContent;
    showSubtotals?: boolean;
    encodedJwt?: string;
    /**
     * Access mode for the persistent URL of the exported file. Set to SIGNED
     * for downloads scheduled through the data-app SDK bridge, whose final
     * file fetch happens in a sandboxed, credential-less context. Absent on
     * jobs from other callers (and all jobs queued before this field existed),
     * which keep the AUTHENTICATED_CREATOR default.
     */
    fileAccessMode?: Exclude<
        PersistentDownloadFileAccessMode,
        PersistentDownloadFileAccessMode.LEGACY_PUBLIC
    >;
};

export type SyncSlackChannelsPayload = Pick<
    TraceTaskBase,
    'organizationUuid' | 'schedulerUuid'
> & {
    projectUuid: undefined;
    userUuid: undefined;
};

export type SendReviewNotificationPayload = {
    organizationUuid: string;
    event: AiReviewNotificationEvent;
    fingerprints: string[];
    projectUuid: string;
    assigneeUserUuid: string | null;
    reviewRunUuid: string | null;
    schedulerUuid?: string;
    userUuid?: string;
};

export type SendContentReviewNotificationPayload = {
    organizationUuid: string;
    projectUuid: string;
    requestUuid: string;
    event: ContentReviewNotificationEvent;
    recipientUserUuids: string[];
    userUuid: string;
    schedulerUuid?: string;
};

export type CreateReviewLinearIssuePayload = {
    organizationUuid: string;
    projectUuid: string;
    fingerprints: string[];
    reviewRunUuid: string | null;
    schedulerUuid?: string;
    userUuid?: string;
};

export type CreateReviewJiraIssuePayload = CreateReviewLinearIssuePayload;
