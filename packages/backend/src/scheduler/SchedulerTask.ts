import {
    AiAccessRefusedError,
    AnyType,
    appendUuidQueryParam,
    applyChartFilterOverrides,
    applyDimensionOverrides,
    assertRegisteredAccount,
    assertUnreachable,
    BackfillDefaultUserSpacesPayload,
    canEmbedViewerResolveTileParameters,
    ChartType,
    CompileProjectPayload,
    convertReplaceableFieldMatchMapToReplaceCustomFields,
    CreateProject,
    CreateSchedulerAndTargets,
    CreateSchedulerLog,
    CreateSchedulerTarget,
    DashboardChartTile,
    DashboardComposerChartTile,
    DashboardFilterRule,
    DashboardFilters,
    DashboardSqlChartTile,
    DateZoom,
    derivePivotConfigurationFromPivotConfig,
    DimensionType,
    DownloadFileType,
    EmailNotificationPayload,
    expandSelectedTabs,
    ExportContentPayload,
    ExportCsvDashboardPayload,
    ExportDocumentPdfPayload,
    FeatureNotEnabledError,
    FieldReferenceError,
    FieldType,
    ForbiddenError,
    formatRows,
    friendlyName,
    getColumnOrderFromVizTableConfig,
    getComposerChartDisplayedQueryUuid,
    getComposerChartExportLabels,
    getConditionalFormattingsFromChartConfig,
    getCronCadence,
    getCustomLabelsFromTableConfig,
    getCustomLabelsFromVizTableConfig,
    getDownloadPivotConfig,
    getDownloadPivotOptions,
    getEmbedExportTileParameters,
    getEmbedParameterValues,
    getErrorMessage,
    getHiddenFieldsFromVizTableConfig,
    getHiddenTableFields,
    getHumanReadableCronExpression,
    getItemMap,
    getPivotConfig,
    getRequestMethod,
    getSchedulerResourceTypeAndId,
    getSchedulerUuid,
    getShowColumnTotalsFromChartConfig,
    getShowSubtotalsFromChartConfig,
    getSourceSchedulerUuid,
    GoogleSheetsQuotaError,
    GoogleSheetsSupersededError,
    GoogleSheetsTransientError,
    GsheetsNotificationPayload,
    isAppCreateScheduler,
    isChartScheduler,
    isChartValidationError,
    isCreateScheduler,
    isCreateSchedulerGoogleChatTarget,
    isCreateSchedulerMsTeamsTarget,
    isCreateSchedulerSlackTarget,
    isDashboardChartTileType,
    isDashboardComposerChartTile,
    isDashboardScheduler,
    isDashboardSqlChartTile,
    isDashboardValidationError,
    isDataAppValidationError,
    isJwtUser,
    isSchedulerCsvOptions,
    isSchedulerGsheetsOptions,
    isSchedulerImageOptions,
    isTableChartConfig,
    isTileInSelectedTabs,
    isVizTableConfig,
    JobStepType,
    LightdashPage,
    MAX_DELIVERY_QUERIES,
    MAX_SAFE_INTEGER,
    MetricType,
    MissingConfigError,
    NotEnoughResults,
    NotFoundError,
    NotificationFrequency,
    NotificationPayloadBase,
    operatorActionValue,
    ParameterError,
    ParametersValuesMap,
    PartialFailureType,
    PersistentDownloadFileAccessMode,
    pivotResultsAsCsv,
    QueryExecutionContext,
    RenameResourcesPayload,
    ReplaceableCustomFields,
    ReplaceCustomFields,
    ReplaceCustomFieldsPayload,
    SavedChartDAO,
    ScheduledDeliveryPayload,
    SCHEDULER_TASKS,
    SchedulerAndTargets,
    SchedulerCreateProjectWithCompilePayload,
    SchedulerFormat,
    SchedulerJobStatus,
    SchedulerLog,
    SchedulerResourceType,
    SendNowScheduler,
    SessionUser,
    SlackInstallationNotFoundError,
    SlackNotificationPayload,
    sleep,
    sortTilesByDashboardOrder,
    SqlRunnerPayload,
    SyncSlackChannelsPayload,
    ThresholdOperator,
    ThresholdOptions,
    ThresholdStatus,
    TimeZone,
    translateSlackError,
    UnexpectedServerError,
    UploadGsheetFromRowsPayload,
    UploadGsheetPayload,
    UploadMetricGsheetPayload,
    ValidateProjectPayload,
    VizColumn,
    XlsxExportContent,
    type Account as AccountType,
    type AgentConnectionTaskEffect,
    type AgentWorkMarker,
    type BatchDeliveryResult,
    type CapturedQuery,
    type DeliveryCaptureManifest,
    type DeliveryNotice,
    type DeliveryResult,
    type DownloadAsyncQueryResultsPayload,
    type EmailBatchNotificationPayload,
    type GoogleChatBatchNotificationPayload,
    type GoogleChatNotificationPayload,
    type GsheetColumn,
    type ItemsMap,
    type LearnSandboxCommandPayload,
    type MaterializePreAggregatePayload,
    type MetricQuery,
    type MsTeamsBatchNotificationPayload,
    type MsTeamsNotificationPayload,
    type PartialFailure,
    type PivotConfiguration,
    type ReadyQueryResultsPage,
    type RegisteredAccount,
    type SchedulerGsheetsOptions,
    type SchedulerIndexCatalogJobPayload,
    type SlackBatchNotificationPayload,
    type TraceTaskBase,
} from '@lightdash/common';
import archiver from 'archiver';
import { createHash } from 'crypto';
import fsSync from 'fs';
import fs from 'fs/promises';
import moment from 'moment';
import { nanoid } from 'nanoid';
import ExecutionContext from 'node-execution-context';
import pLimit from 'p-limit';
import slackifyMarkdown from 'slackify-markdown';
import { Readable } from 'stream';
import {
    DownloadCsv,
    LightdashAnalytics,
    parseAnalyticsLimit,
} from '../analytics/LightdashAnalytics';
import { fromSession, toSessionUser } from '../auth/account';
import { type AgentConnectionGrantService } from '../auth/agentConnectionGrants/AgentConnectionGrantService';
import EmailClient from '../clients/EmailClient/EmailClient';
import { type FileStorageClient } from '../clients/FileStorage/FileStorageClient';
import { GoogleDriveClient } from '../clients/Google/GoogleDriveClient';
import { GoogleChatClient } from '../clients/GoogleChat/GoogleChatClient';
import { MicrosoftTeamsClient } from '../clients/MicrosoftTeams/MicrosoftTeamsClient';
import { SlackClient } from '../clients/Slack/SlackClient';
import {
    getChartAndDashboardBlocks,
    getChartCsvResultsBlocks,
    getChartThresholdAlertBlocks,
    getDashboardCsvResultsBlocks,
    getDeliveryFailureRecipientBlocks,
    getNotificationChannelErrorBlocks,
    sanitizeText,
} from '../clients/Slack/SlackMessageBlocks';
import { LightdashConfig } from '../config/parseConfig';
import type { PreAggregateModel } from '../ee/models/PreAggregateModel';
import { isPreAggregatesEnabled } from '../ee/preAggregates/isPreAggregatesEnabled';
import type { PreAggregateMaterializationService } from '../ee/services/PreAggregateMaterializationService/PreAggregateMaterializationService';
import Logger from '../logging/logger';
import { withStorageAudit } from '../logging/storageAudit';
import type { ExecutionContextInfo } from '../logging/winston';
import { AgentConnectionApprovalRequestModel } from '../models/AgentConnectionApprovalRequestModel';
import { AiUsageLedgerModel } from '../models/AiUsageLedgerModel';
import { AuthRateLimitModel } from '../models/AuthRateLimitModel';
import { type DeprecatedRouteUsageModel } from '../models/DeprecatedRouteUsageModel/DeprecatedRouteUsageModel';
import type { FeatureFlagModel } from '../models/FeatureFlagModel/FeatureFlagModel';
import { MobileAppLinkModel } from '../models/MobileAppLinkModel';
import { MobileSignInCodeModel } from '../models/MobileSignInCodeModel';
import { OrganizationSettingsModel } from '../models/OrganizationSettingsModel';
import { WarehouseConnectCodeModel } from '../models/WarehouseConnectCodeModel';
import {
    AGENT_SUMMARY_REFUSED_MESSAGE,
    parseAgentWorkMarker,
} from '../services/AgentPermissionService/agentWorkAuthority';
import { agentExecutionContext } from '../services/AiAccessService/agentExecutionContext';
import { AsyncQueryService } from '../services/AsyncQueryService/AsyncQueryService';
import {
    getSchedulerPollingOptions,
    type DownloadAsyncQueryResultsArgs,
    type PollingOptions,
} from '../services/AsyncQueryService/types';
import type { CatalogService } from '../services/CatalogService/CatalogService';
import type {
    ComposerChartRunContext,
    ComposerChartService,
} from '../services/ComposerChartService/ComposerChartService';
import { ContentAsCodeWritebackService } from '../services/ContentAsCodeWritebackService/ContentAsCodeWritebackService';
import {
    CsvService,
    getSchedulerCsvLimit,
} from '../services/CsvService/CsvService';
import { DashboardService } from '../services/DashboardService/DashboardService';
import { DeployService } from '../services/DeployService';
import { EmailWhitelabelService } from '../services/EmailWhitelabelService/EmailWhitelabelService';
import { ExcelService } from '../services/ExcelService/ExcelService';
import { WorkbookExportHelper } from '../services/ExcelService/WorkbookExportHelper';
import { LearnSandboxService } from '../services/LearnSandboxService/LearnSandboxService';
import type { NotificationsService } from '../services/NotificationsService/NotificationsService';
import { resolveOrganizationExportLimits } from '../services/OrganizationSettingsService/resolveExportLimits';
import { PersistentDownloadFileService } from '../services/PersistentDownloadFileService/PersistentDownloadFileService';
import {
    getDashboardParametersValuesMap,
    getDashboardTileParameterLayer,
    getDeliveryParameterControls,
} from '../services/ProjectService/parameters';
import {
    ProjectService,
    type IncrementalCompileResult,
} from '../services/ProjectService/ProjectService';
import { RenameService } from '../services/RenameService/RenameService';
import { SchedulerService } from '../services/SchedulerService/SchedulerService';
import {
    ScreenshotContext,
    UnfurlService,
    type StoredPdf,
} from '../services/UnfurlService/UnfurlService';
import { UserService } from '../services/UserService';
import { ValidationService } from '../services/ValidationService/ValidationService';
import {
    captureAgentConnectionTask,
    getAgentConnectionEffectCapabilities,
    normalizeAgentConnectionTaskPayload,
} from '../utils/agentConnectionExecution';
import { EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { sanitizeGenericFileName } from '../utils/FileDownloadUtils/FileDownloadUtils';
import { buildGoogleSheetsFilterSummaryRows } from '../utils/googleSheetsFilterSummary';
import {
    deliveryAuditUuid,
    deliveryTargets,
    logDeliveryTargetOutcome,
} from './deliveryAudit';
import {
    SchedulerClient,
    type SchedulerAiSummaryDelivery,
} from './SchedulerClient';
import {
    getDeliveryErrorPolicy,
    SchedulerDeliveryError,
} from './SchedulerDeliveryError';

// AI augmentation runner. Implemented by the EE SchedulerAiAugmentationService
// and injected only by the commercial worker, so OSS deliveries skip it.

// Reference to a query already executed for the delivery's attachments, so the
// AI summary can read its stored results instead of re-querying the warehouse.
export type SchedulerDeliveryQuery = {
    chartName: string;
    queryUuid: string;
};

export interface SchedulerAiAugmentationResult {
    message: string;
    agentWork: AgentWorkMarker | null;
}

export interface SchedulerAiAugmentationRunner {
    assertDeliveryAllowed(marker: AgentWorkMarker): Promise<void>;
    runForDelivery(args: {
        scheduler: SchedulerAndTargets | SendNowScheduler;
        createdBy: string;
        deliveryQueries?: SchedulerDeliveryQuery[];
    }): Promise<SchedulerAiAugmentationResult | null>;
}

type SlackDeliveryFile = NonNullable<
    NotificationPayloadBase['page']['csvUrls']
>[number];

export type SchedulerTaskArguments = {
    getAgentConnectionGrantService?: () => AgentConnectionGrantService;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    schedulerAiAugmentation?: SchedulerAiAugmentationRunner;
    csvService: CsvService;
    dashboardService: DashboardService;
    deployService: DeployService;
    projectService: ProjectService;
    contentAsCodeWritebackService: ContentAsCodeWritebackService;
    schedulerService: SchedulerService;
    unfurlService: UnfurlService;
    userService: UserService;
    validationService: ValidationService;
    emailClient: EmailClient;
    googleDriveClient: GoogleDriveClient;
    fileStorageClient: FileStorageClient;
    schedulerClient: SchedulerClient;
    slackClient: SlackClient;
    catalogService: CatalogService;
    encryptionUtil: EncryptionUtil;
    msTeamsClient: MicrosoftTeamsClient;
    googleChatClient: GoogleChatClient;
    renameService: RenameService;
    asyncQueryService: AsyncQueryService;
    composerChartService: ComposerChartService;
    persistentDownloadFileService: PersistentDownloadFileService;
    preAggregateModel: PreAggregateModel;
    preAggregateMaterializationService: PreAggregateMaterializationService;
    featureFlagModel: FeatureFlagModel;
    organizationSettingsModel: OrganizationSettingsModel;
    emailWhitelabelService: EmailWhitelabelService;
    mobileAppLinkModel: MobileAppLinkModel;
    warehouseConnectCodeModel: WarehouseConnectCodeModel;
    deprecatedRouteUsageModel: DeprecatedRouteUsageModel;
    mobileSignInCodeModel: MobileSignInCodeModel;
    authRateLimitModel: AuthRateLimitModel;
    agentConnectionApprovalRequestModel: AgentConnectionApprovalRequestModel;
    aiUsageLedgerModel: AiUsageLedgerModel;
    learnSandboxService: LearnSandboxService;
    notificationsService: NotificationsService;
};

/**
 * Builds the scheduler sub-context from a partial set of attribution fields.
 * Pure function — used directly in tests; the default updater calls it.
 *
 * Returns `null` when no fields are populated so callers can short-circuit
 * the ExecutionContext write.
 */
export function buildSchedulerLogContext(args: {
    // graphile-worker types job.id as string but the global pg INT8 parser
    // override (PostgresWarehouseClient) makes it a BigInt at runtime
    jobId?: string | bigint;
    schedulerUuid?: string;
    schedulerName?: string;
    savedSqlUuid?: string | null;
}): NonNullable<ExecutionContextInfo['scheduler']> | null {
    const schedulerCtx: NonNullable<ExecutionContextInfo['scheduler']> = {};
    if (args.schedulerUuid) schedulerCtx.scheduler_uuid = args.schedulerUuid;
    if (args.schedulerName) schedulerCtx.scheduler_name = args.schedulerName;
    if (args.savedSqlUuid) schedulerCtx.saved_sql_uuid = args.savedSqlUuid;
    if (args.jobId) schedulerCtx.job_id = String(args.jobId);
    return Object.keys(schedulerCtx).length === 0 ? null : schedulerCtx;
}

/**
 * Strategy used to write scheduler attribution into the surrounding log
 * context. Injected so tests can supply a spy; the default writes through
 * the AsyncLocalStorage-backed `ExecutionContext`.
 */
export type SchedulerLogContextUpdater = (
    update: Pick<ExecutionContextInfo, 'scheduler'>,
) => void;

const defaultSchedulerLogContextUpdater: SchedulerLogContextUpdater = (
    update,
) => {
    if (!ExecutionContext.exists()) return;
    ExecutionContext.update(update as unknown as Record<string, unknown>);
};

/**
 * Stamps the current job's log context with scheduler/sync attribution so
 * every downstream log line and warehouse `queryTags` row carries the
 * originating scheduler_uuid, scheduler_name, saved_sql_uuid, and job_id.
 *
 * Called once per scheduler task entry point. Replaces any prior scheduler
 * sub-context. Organization context (organization_uuid, organization_name)
 * is set centrally by SchedulerTaskTracer before the task runs.
 *
 * The context updater is injected (default: writes through ExecutionContext)
 * so unit tests can verify the built sub-context without setting up
 * AsyncLocalStorage.
 */
export function setSchedulerJobLogContext(
    args: {
        jobId?: string;
        schedulerUuid?: string;
        schedulerName?: string;
        savedSqlUuid?: string | null;
    },
    update: SchedulerLogContextUpdater = defaultSchedulerLogContextUpdater,
) {
    const scheduler = buildSchedulerLogContext(args);
    if (!scheduler) return;
    update({ scheduler });
}

// Default bounded backoff for the ad-hoc "export to a new Google Sheet"
// flow — interactive, a user is watching a spinner, so failing fast and
// letting them retry beats a long silent wait.
const GSHEET_UPLOAD_RETRY_SCHEDULE_MS = [2000, 4000];
export const GSHEET_UPLOAD_MAX_ATTEMPTS =
    GSHEET_UPLOAD_RETRY_SCHEDULE_MS.length + 1;
// Scheduled background app syncs have nobody watching, so they can afford to
// wait out a full Sheets write-quota window refill (~60s, see
// GSHEETS_WRITES_PER_MINUTE_BUDGET below) when Google gives no Retry-After
// hint to follow instead. Cumulative wait ~65s across 5 retries.
export const GSHEET_UPLOAD_QUOTA_BRIDGE_SCHEDULE_MS = [
    2000, 4000, 8000, 16000, 35000,
];
// googleapis-common turns gaxios retries on by default, so a GET or PUT
// is retried up to 3 times on a 429 or 5xx. GoogleDriveClient turns that
// off for sheet writes (`retry: false`) and retries each write request
// with its own bounded backoff. This wraps the whole write once more. Caps
// how long a single honored Retry-After can make us wait, so a large
// server-suggested delay still hands off to the task's own
// retry/notify-and-disable path instead of stalling the job.
const GSHEET_UPLOAD_RETRY_AFTER_CEILING_MS = 30000;

// A newer run of the same sync took over this tab and writes it. The other
// tabs of this run still go on.
export async function writeGsheetsTabUnlessSuperseded(
    write: () => Promise<unknown>,
    tabName: string,
): Promise<void> {
    try {
        await write();
    } catch (e) {
        if (!(e instanceof GoogleSheetsSupersededError)) throw e;
        Logger.info(`Skipped the Google Sheets tab "${tabName}": ${e.message}`);
    }
}

// The metadata tab is written after the data is in. If it fails, the data
// is still good: log a warning, do not fail or turn off the sync.
export async function writeGsheetsMetadataAfterData(
    write: () => Promise<unknown>,
): Promise<void> {
    try {
        await write();
    } catch (e) {
        Logger.warn(
            `Google Sheets data was written, but the metadata tab was not updated: ${getErrorMessage(e)}`,
        );
    }
}

export async function retryTransientGoogleSheetsWrite(
    write: () => Promise<void>,
    onRetry: (attempt: number) => Promise<void> = async () => {},
    backoffScheduleMs: number[] = GSHEET_UPLOAD_RETRY_SCHEDULE_MS,
    attempt = 1,
): Promise<void> {
    try {
        await write();
    } catch (e) {
        const isTransient =
            e instanceof GoogleSheetsTransientError ||
            e instanceof GoogleSheetsQuotaError;
        if (!isTransient || attempt > backoffScheduleMs.length) {
            throw e;
        }
        // Honor a server-provided Retry-After when Google sends one;
        // otherwise fall back to the caller's backoff schedule.
        const retryAfterMs =
            e instanceof GoogleSheetsQuotaError &&
            typeof e.data?.retryAfterMs === 'number'
                ? Math.min(
                      e.data.retryAfterMs,
                      GSHEET_UPLOAD_RETRY_AFTER_CEILING_MS,
                  )
                : undefined;
        await sleep(retryAfterMs ?? backoffScheduleMs[attempt - 1]);
        await onRetry(attempt + 1);
        await retryTransientGoogleSheetsWrite(
            write,
            onRetry,
            backoffScheduleMs,
            attempt + 1,
        );
    }
}

function gsheetColumnTypeToFieldType(
    columnType: GsheetColumn['type'],
): MetricType | DimensionType {
    switch (columnType) {
        case 'number':
            return MetricType.NUMBER;
        case 'date':
            return DimensionType.DATE;
        case 'timestamp':
            return DimensionType.TIMESTAMP;
        case 'boolean':
            return DimensionType.BOOLEAN;
        default:
            return DimensionType.STRING;
    }
}

export function buildItemMapFromColumns(columns: GsheetColumn[]): ItemsMap {
    // appendToSheet's formatter reads `type` (for date/timestamp parsing) and
    // ignores most other Item fields, so a minimal synthetic shape is enough.
    // Cast via unknown — the real Item union has many required fields, but
    // appendToSheet's formatter only reads `type` and `fieldType`.
    const map: ItemsMap = {};
    for (const col of columns) {
        map[col.key] = {
            name: col.key,
            label: col.label ?? col.key,
            fieldType:
                col.type === 'number' ? FieldType.METRIC : FieldType.DIMENSION,
            type: gsheetColumnTypeToFieldType(col.type),
            table: '',
            tableLabel: '',
            sql: '',
            hidden: false,
        } as unknown as ItemsMap[string];
    }
    return map;
}

// Different labels can sanitize to the same file name (e.g. "Q/A" and "Q:A"), so
// duplicates get a " (n)" suffix before the extension.
export function dedupeArtifactFilename(
    filename: string,
    used: Map<string, number>,
): string {
    const seen = used.get(filename);
    if (seen === undefined) {
        used.set(filename, 1);
        return filename;
    }
    const next = seen + 1;
    used.set(filename, next);
    const dotIndex = filename.lastIndexOf('.');
    return dotIndex === -1
        ? `${filename} (${next})`
        : `${filename.slice(0, dotIndex)} (${next})${filename.slice(dotIndex)}`;
}

// A short, stable-per-query suffix for a gsheets tab name — derived from the
// item's own captureKey (fixed per query) rather than run-order, so a
// duplicate label's tab identity survives items being added/removed/reordered
// between syncs. If a label's duplicate *count* changes run to run (e.g. a
// second same-labeled query is added or removed), the suffixed/unsuffixed
// tab name changes too and the old tab is orphaned — accepted as
// rename-equivalent behavior, the same as a renamed chart leaving its old
// gsheets tab stale rather than deleting/renaming it.
export function captureKeyTabSuffix(captureKey: string): string {
    return createHash('sha256').update(captureKey).digest('hex').slice(0, 4);
}

// Sheets write cost of one app-delivered query in the app gsheets branch
// when its rows fit in one write request, all inside appendCsvToSheet: the
// batchUpdate that adds the hidden staging tab, the values.update, the
// batchUpdate that claims the tab, and the batchUpdate that swaps the data
// into the tab. A dashboard chart costs one more write (createNewTab).
export const GSHEETS_WRITES_PER_APP_ITEM = 4;
// Google's Sheets API write-requests-per-user-per-minute quota is 60
// (developers.google.com/sheets/api/limits) — stay a safety margin under it
// so the fixed metadata-tab writes and any concurrent activity on the same
// account don't tip a paced run over the hard limit.
export const GSHEETS_WRITES_PER_MINUTE_BUDGET = 55;

// Per-item delay that keeps the SUSTAINED write rate at/under budget if kept
// up indefinitely: budget writes/min <=> (60_000 / delayMs) items/min, each
// item costing writesPerItem writes.
export function computeGsheetsPacingDelayMs(
    writesPerItem: number,
    budgetPerMinute: number = GSHEETS_WRITES_PER_MINUTE_BUDGET,
): number {
    return Math.ceil((60_000 * writesPerItem) / budgetPerMinute);
}

// Proactively spaces item processing apart by `pacingDelayMs` (a no-op when
// 0) instead of relying solely on reactive quota-error retries — a large
// manifest bursting all its writes instantly would blow the per-minute quota
// before any single write even fails. Sleep is injectable so tests don't
// real-sleep and can assert on the exact delay used.
export async function processSequentiallyWithPacing<T>(
    items: T[],
    pacingDelayMs: number,
    processItem: (item: T) => Promise<void>,
    sleepFn: (ms: number) => Promise<unknown> = sleep,
): Promise<void> {
    await items.reduce(async (promise, item, index) => {
        await promise;
        if (index > 0 && pacingDelayMs > 0) {
            await sleepFn(pacingDelayMs);
        }
        await processItem(item);
    }, Promise.resolve());
}

export default class SchedulerTask {
    protected readonly lightdashConfig: LightdashConfig;

    protected readonly analytics: LightdashAnalytics;

    protected readonly schedulerAiAugmentation?: SchedulerAiAugmentationRunner;

    protected readonly csvService: CsvService;

    protected readonly dashboardService: DashboardService;

    protected readonly deployService: DeployService;

    protected readonly projectService: ProjectService;

    protected readonly contentAsCodeWritebackService: ContentAsCodeWritebackService;

    protected readonly schedulerService: SchedulerService;

    protected readonly unfurlService: UnfurlService;

    protected readonly userService: UserService;

    protected readonly validationService: ValidationService;

    protected readonly emailClient: EmailClient;

    protected readonly googleDriveClient: GoogleDriveClient;

    protected readonly fileStorageClient: FileStorageClient;

    protected readonly schedulerClient: SchedulerClient;

    protected readonly slackClient: SlackClient;

    private readonly catalogService: CatalogService;

    private readonly encryptionUtil: EncryptionUtil;

    protected readonly msTeamsClient: MicrosoftTeamsClient;

    protected readonly googleChatClient: GoogleChatClient;

    private readonly renameService: RenameService;

    protected readonly asyncQueryService: AsyncQueryService;

    protected readonly persistentDownloadFileService: PersistentDownloadFileService;

    protected readonly preAggregateMaterializationService: PreAggregateMaterializationService;

    protected readonly preAggregateModel: PreAggregateModel;

    protected readonly featureFlagModel: FeatureFlagModel;

    protected readonly organizationSettingsModel: OrganizationSettingsModel;

    protected readonly emailWhitelabelService: EmailWhitelabelService;

    protected readonly mobileAppLinkModel: MobileAppLinkModel;

    protected readonly warehouseConnectCodeModel: WarehouseConnectCodeModel;

    protected readonly deprecatedRouteUsageModel: DeprecatedRouteUsageModel;

    protected readonly mobileSignInCodeModel: MobileSignInCodeModel;

    protected readonly authRateLimitModel: AuthRateLimitModel;

    protected readonly agentConnectionApprovalRequestModel: AgentConnectionApprovalRequestModel;

    protected readonly aiUsageLedgerModel: AiUsageLedgerModel;

    protected readonly learnSandboxService: LearnSandboxService;

    protected readonly notificationsService: NotificationsService;

    protected readonly composerChartService: ComposerChartService;

    private readonly getAgentConnectionGrantService: SchedulerTaskArguments['getAgentConnectionGrantService'];

    constructor(args: SchedulerTaskArguments) {
        this.getAgentConnectionGrantService =
            args.getAgentConnectionGrantService;
        this.lightdashConfig = args.lightdashConfig;
        this.analytics = args.analytics;
        this.schedulerAiAugmentation = args.schedulerAiAugmentation;
        this.csvService = args.csvService;
        this.dashboardService = args.dashboardService;
        this.deployService = args.deployService;
        this.projectService = args.projectService;
        this.schedulerService = args.schedulerService;
        this.unfurlService = args.unfurlService;
        this.userService = args.userService;
        this.validationService = args.validationService;
        this.contentAsCodeWritebackService = args.contentAsCodeWritebackService;
        this.emailClient = args.emailClient;
        this.googleDriveClient = args.googleDriveClient;
        this.fileStorageClient = args.fileStorageClient;
        this.schedulerClient = args.schedulerClient;
        this.slackClient = args.slackClient;
        this.catalogService = args.catalogService;
        this.encryptionUtil = args.encryptionUtil;
        this.msTeamsClient = args.msTeamsClient;
        this.googleChatClient = args.googleChatClient;
        this.renameService = args.renameService;
        this.asyncQueryService = args.asyncQueryService;
        this.persistentDownloadFileService = args.persistentDownloadFileService;
        this.preAggregateModel = args.preAggregateModel;
        this.preAggregateMaterializationService =
            args.preAggregateMaterializationService;
        this.featureFlagModel = args.featureFlagModel;
        this.organizationSettingsModel = args.organizationSettingsModel;
        this.emailWhitelabelService = args.emailWhitelabelService;
        this.mobileAppLinkModel = args.mobileAppLinkModel;
        this.warehouseConnectCodeModel = args.warehouseConnectCodeModel;
        this.deprecatedRouteUsageModel = args.deprecatedRouteUsageModel;
        this.mobileSignInCodeModel = args.mobileSignInCodeModel;
        this.authRateLimitModel = args.authRateLimitModel;
        this.agentConnectionApprovalRequestModel =
            args.agentConnectionApprovalRequestModel;
        this.aiUsageLedgerModel = args.aiUsageLedgerModel;
        this.learnSandboxService = args.learnSandboxService;
        this.notificationsService = args.notificationsService;
        this.composerChartService = args.composerChartService;
    }

    protected get schedulerPollingOptions(): PollingOptions {
        return getSchedulerPollingOptions(this.lightdashConfig);
    }

    /**
     * Effective scheduled-delivery link expiry (seconds) for an org and a
     * delivery channel. Org overrides win over instance env, and a channel
     * override wins over the base, so precedence is:
     *   org channel → org base → env channel → env base.
     * The resulting value flows to `createPersistentUrl`, which transparently
     * switches to persistent download URLs when it exceeds the S3 7-day limit.
     */
    protected async getDeliveryExpirationSeconds(
        organizationUuid: string,
        channel: 'email' | 'slack' | 'msteams' | 'googlechat',
    ): Promise<number> {
        const settings =
            await this.organizationSettingsModel.get(organizationUuid);
        const pdu = this.lightdashConfig.persistentDownloadUrls;
        const orgChannel: number | null = {
            email: settings.scheduledDeliveryExpirationSecondsEmail,
            slack: settings.scheduledDeliveryExpirationSecondsSlack,
            msteams: settings.scheduledDeliveryExpirationSecondsMsTeams,
            googlechat: settings.scheduledDeliveryExpirationSecondsGoogleChat,
        }[channel];
        const envChannel: number | undefined = {
            email: pdu.expirationSecondsEmail,
            slack: pdu.expirationSecondsSlack,
            msteams: pdu.expirationSecondsMsTeams,
            googlechat: undefined,
        }[channel];
        return (
            orgChannel ??
            settings.scheduledDeliveryExpirationSeconds ??
            envChannel ??
            pdu.expirationSeconds
        );
    }

    private static getCsvOptions(
        scheduler: SchedulerAndTargets | SendNowScheduler,
    ) {
        return isSchedulerCsvOptions(scheduler.options)
            ? scheduler.options
            : undefined;
    }

    // Sequential uploads (Slack rate-limits them); a failed file never fails the delivery.
    private async postDeliveryFilesToSlackThread({
        organizationUuid,
        channel,
        threadTs,
        files,
        fileType,
    }: {
        organizationUuid: string;
        channel: string;
        threadTs: string;
        files: SlackDeliveryFile[];
        fileType: SchedulerFormat.CSV | SchedulerFormat.XLSX;
    }): Promise<void> {
        await files.reduce<Promise<void>>(async (previous, file) => {
            await previous;
            if (file.path === '#no-results') return;
            try {
                const response = await fetch(file.localPath);
                if (!response.ok) {
                    throw new Error(
                        `HTTP ${response.status} ${response.statusText}`,
                    );
                }
                const extension = `.${fileType}`;
                await this.slackClient.postFileToThread({
                    organizationUuid,
                    channelId: channel,
                    threadTs,
                    file: Buffer.from(await response.arrayBuffer()),
                    title: file.chartName ?? file.filename,
                    // Dashboard files are named after the chart or workbook; Slack needs the extension to preview them
                    filename: file.filename.endsWith(extension)
                        ? file.filename
                        : `${file.filename}${extension}`,
                    fileType,
                });
            } catch (e) {
                Logger.error(
                    `Failed to attach delivery file "${file.filename}" to the Slack thread: ${getErrorMessage(e)}`,
                    { fileUrl: file.localPath.split('?')[0] },
                );
            }
        }, Promise.resolve());
    }

    protected async getChartOrDashboard(
        chartUuid: string | null,
        dashboardUuid: string | null,
        schedulerUuid: string | undefined,
        context: DownloadCsv['properties']['context'],
        selectedTabs: string[] | null,
        appUuid: string | null = null,
    ) {
        if (appUuid) {
            const app =
                await this.schedulerService.appModel.findAppByUuid(appUuid);
            if (!app) {
                throw new Error(`App not found: ${appUuid}`);
            }
            return {
                url: `${this.lightdashConfig.siteUrl}/projects/${app.project_uuid}/apps/${appUuid}/view`,
                minimalUrl: `${this.lightdashConfig.headlessBrowser.internalLightdashHost}/minimal/projects/${app.project_uuid}/apps/${appUuid}`,
                details: {
                    name: app.name,
                    description: app.description,
                },
                pageType: LightdashPage.APP,
                organizationUuid: app.organization_uuid,
                projectUuid: app.project_uuid,
            };
        }
        if (chartUuid) {
            const chart =
                await this.schedulerService.savedChartModel.getSummary(
                    chartUuid,
                );
            // Saved deliveries hand the headless page the scheduler uuid so it
            // can render with the delivery's filter overrides.
            const chartQueryParams = new URLSearchParams();
            if (context) chartQueryParams.set('context', context);
            if (schedulerUuid) {
                chartQueryParams.set('schedulerUuid', schedulerUuid);
            }
            return {
                url: `${this.lightdashConfig.siteUrl}/projects/${chart.projectUuid}/saved/${chartUuid}`,
                minimalUrl: `${this.lightdashConfig.headlessBrowser.internalLightdashHost}/minimal/projects/${chart.projectUuid}/saved/${chartUuid}?${chartQueryParams.toString()}`,
                details: {
                    name: chart.name,
                    description: chart.description,
                },
                pageType: LightdashPage.CHART,
                organizationUuid: chart.organizationUuid,
                projectUuid: chart.projectUuid,
            };
        }

        if (dashboardUuid) {
            const dashboard =
                await this.schedulerService.dashboardModel.getByIdOrSlug(
                    dashboardUuid,
                );

            const queryParams = new URLSearchParams();
            if (schedulerUuid) queryParams.set('schedulerUuid', schedulerUuid);
            const selectedTabsList = expandSelectedTabs(
                selectedTabs,
                dashboard.tiles,
            );
            if (selectedTabsList.length > 0)
                queryParams.set(
                    'selectedTabs',
                    JSON.stringify(selectedTabsList),
                );
            if (context) queryParams.set('context', context);

            return {
                url: `${this.lightdashConfig.siteUrl}/projects/${dashboard.projectUuid}/dashboards/${dashboardUuid}/view`,
                minimalUrl: `${
                    this.lightdashConfig.headlessBrowser.internalLightdashHost
                }/minimal/projects/${
                    dashboard.projectUuid
                }/dashboards/${dashboardUuid}${
                    queryParams.toString() ? `?${queryParams.toString()}` : ''
                }`,
                details: {
                    name: dashboard.name,
                    description: dashboard.description,
                },
                pageType: LightdashPage.DASHBOARD,
                organizationUuid: dashboard.organizationUuid,
                projectUuid: dashboard.projectUuid,
            };
        }

        throw new Error("Chart or dashboard can't be both undefined");
    }

    // Renders the app once in delivery capture mode and returns the manifest of
    // queries it ran. Must be called once per job, before the per-channel fan-out.
    protected async captureAppDeliveryQueries(
        scheduler: SendNowScheduler,
        jobId: string,
    ): Promise<DeliveryCaptureManifest> {
        if (!isAppCreateScheduler(scheduler)) {
            throw new Error(
                'Delivery capture is only available for app schedulers',
            );
        }
        const { minimalUrl } = await this.getChartOrDashboard(
            null,
            null,
            undefined,
            QueryExecutionContext.SCHEDULED_DELIVERY,
            null,
            scheduler.appUuid,
        );
        const captureUrl = new URL(minimalUrl);
        if (scheduler.appState) {
            captureUrl.searchParams.set(
                'state',
                JSON.stringify(scheduler.appState),
            );
        }
        captureUrl.searchParams.set('captureMode', 'delivery');

        return this.unfurlService.captureAppDeliveryManifest({
            url: captureUrl.href,
            authUserUuid: scheduler.createdBy,
            contextId: jobId,
            deliverySchedulerUuid: deliveryAuditUuid(scheduler),
        });
    }

    private getNotificationPageWithAudit(
        context: Pick<TraceTaskBase, 'organizationUuid' | 'projectUuid'>,
        ...args: Parameters<SchedulerTask['getNotificationPageData']>
    ) {
        const [scheduler, jobId, , , exportOptions, , overrideAccount] = args;
        const purpose = exportOptions
            ? { purpose: ScreenshotContext.EXPORT_DASHBOARD as const }
            : {
                  purpose: ScreenshotContext.SCHEDULED_DELIVERY as const,
                  schedulerUuid: deliveryAuditUuid(scheduler),
              };
        return withStorageAudit(
            {
                ...purpose,
                organizationUuid: context.organizationUuid,
                projectUuid: context.projectUuid,
                userUuid: overrideAccount?.isJwtUser()
                    ? null
                    : scheduler.createdBy,
                jobId: String(jobId),
            },
            () => this.getNotificationPageData(...args),
        );
    }

    protected async getNotificationPageData(
        scheduler: SendNowScheduler,
        jobId: string,
        isFinalAttempt: boolean,
        expirationSecondsOverride?: number,
        exportOptions?: {
            dashboardFilters?: ExportContentPayload['dashboardFilters'];
            dateZoomGranularity?: ExportContentPayload['dateZoomGranularity'];
            parameters?: ExportContentPayload['parameters'];
            tileParameters?: ExportContentPayload['tileParameters'];
        },
        // Captured once per job by captureAppDeliveryQueries — never rendered here,
        // so the per-channel fan-out can't trigger a second app render.
        appCaptureManifest?: DeliveryCaptureManifest,
        // Embed/JWT exports pass a pre-resolved anonymous account (no DB user),
        // used for CSV/XLSX tile queries in place of getAccountByUserUuid.
        overrideAccount?: AccountType,
        downloadAccessMode: Exclude<
            PersistentDownloadFileAccessMode,
            PersistentDownloadFileAccessMode.LEGACY_PUBLIC
        > = PersistentDownloadFileAccessMode.SIGNED,
    ): Promise<
        NotificationPayloadBase['page'] & {
            deliveryQueries?: SchedulerDeliveryQuery[];
        }
    > {
        const {
            createdBy: userUuid,
            savedChartUuid,
            dashboardUuid,
            appUuid,
            format,
            options,
        } = scheduler;
        const captureContext = exportOptions
            ? ScreenshotContext.EXPORT_DASHBOARD
            : ScreenshotContext.SCHEDULED_DELIVERY;
        const useCachedResults = scheduler.useCachedResults === true;

        let imageUrl;
        let imageS3Key;
        let csvUrl;
        let csvUrls;
        let storedPdf: StoredPdf | undefined;
        let pdfPageCount: number | undefined;
        let failures: PartialFailure[] | undefined;
        let notices: DeliveryNotice[] | undefined;
        let deliveryQueries: SchedulerDeliveryQuery[] | undefined;

        const schedulerUuid =
            'schedulerUuid' in scheduler &&
            typeof scheduler.schedulerUuid === 'string'
                ? scheduler.schedulerUuid
                : undefined;

        const sendNowSchedulerFilters =
            !schedulerUuid && isDashboardScheduler(scheduler)
                ? scheduler.filters
                : undefined;

        const chartSchedulerFilters = isChartScheduler(scheduler)
            ? scheduler.filters
            : undefined;
        const chartSchedulerParameters = isChartScheduler(scheduler)
            ? scheduler.parameters
            : undefined;
        const sendNowSchedulerChartFilters = !schedulerUuid
            ? chartSchedulerFilters
            : undefined;

        const sendNowSchedulerParameters =
            exportOptions?.parameters ??
            (!schedulerUuid &&
            (isDashboardScheduler(scheduler) || isChartScheduler(scheduler))
                ? scheduler.parameters
                : undefined);
        const sendNowSchedulerParameterControlValues =
            !schedulerUuid && isDashboardScheduler(scheduler)
                ? scheduler.parameterControlValues
                : undefined;

        const selectedTabs = isDashboardScheduler(scheduler)
            ? (scheduler.selectedTabs ?? null)
            : null;

        const context =
            scheduler.thresholds === undefined ||
            scheduler.thresholds.length === 0
                ? QueryExecutionContext.SCHEDULED_DELIVERY
                : QueryExecutionContext.ALERT;

        const {
            url,
            minimalUrl,
            pageType,
            details,
            organizationUuid,
            projectUuid,
        } = await this.getChartOrDashboard(
            savedChartUuid,
            dashboardUuid,
            schedulerUuid,
            context,
            selectedTabs,
            appUuid,
        );

        const tileParameters =
            dashboardUuid &&
            exportOptions?.tileParameters !== undefined &&
            (format === SchedulerFormat.IMAGE || format === SchedulerFormat.PDF)
                ? exportOptions.tileParameters
                : undefined;

        let deliveryUrl: string;
        if (appUuid) {
            deliveryUrl = `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/apps/${appUuid}/view`;
        } else if (savedChartUuid) {
            deliveryUrl = `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/saved/${savedChartUuid}/view`;
        } else {
            deliveryUrl = `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/dashboards/${dashboardUuid}/view`;
        }
        deliveryUrl = appendUuidQueryParam(
            deliveryUrl,
            'scheduler_uuid',
            schedulerUuid ?? getSourceSchedulerUuid(scheduler),
        );
        const minimalRenderUrl = new URL(minimalUrl);
        if (exportOptions?.dateZoomGranularity !== undefined) {
            // Empty means no date zoom; without the param the default applies
            minimalRenderUrl.searchParams.set(
                'dateZoom',
                exportOptions.dateZoomGranularity?.toLowerCase() ?? '',
            );
        }
        if (useCachedResults) {
            minimalRenderUrl.searchParams.set('useCachedResults', 'true');
        }

        // App schedulers can snapshot the app's shareable URL state: seed the
        // headless render with it and link recipients to the same view.
        const appState = isAppCreateScheduler(scheduler)
            ? scheduler.appState
            : undefined;
        if (appState) {
            const encodedAppState = JSON.stringify(appState);
            minimalRenderUrl.searchParams.set('state', encodedAppState);
            const deliveryUrlObj = new URL(deliveryUrl);
            deliveryUrlObj.searchParams.set('state', encodedAppState);
            deliveryUrl = deliveryUrlObj.toString();
        }

        switch (format) {
            case SchedulerFormat.IMAGE:
                try {
                    const imageId = `slack-image-notification-${nanoid()}`;
                    const imageOptions = isSchedulerImageOptions(
                        scheduler.options,
                    )
                        ? scheduler.options
                        : undefined;
                    const imagePagePerTabPdf =
                        dashboardUuid !== null &&
                        imageOptions?.withPdf === true &&
                        imageOptions?.pagePerTab === true;
                    const unfurlImage = await this.unfurlService.unfurlImage({
                        url: minimalRenderUrl.href,
                        lightdashPage: pageType,
                        imageId,
                        authUserUuid: userUuid,
                        withPdf: imagePagePerTabPdf
                            ? false
                            : imageOptions?.withPdf,
                        gridWidth:
                            isDashboardScheduler(scheduler) &&
                            scheduler.customViewportWidth
                                ? scheduler.customViewportWidth
                                : undefined,
                        context: captureContext,
                        contextId: jobId,
                        deliverySchedulerUuid: deliveryAuditUuid(scheduler),
                        selectedTabs,
                        sendNowSchedulerDashboardFilters:
                            exportOptions?.dashboardFilters,
                        sendNowSchedulerFilters,
                        sendNowSchedulerChartFilters,
                        sendNowSchedulerParameters,
                        sendNowSchedulerParameterControlValues,
                        tileParameters,
                    });
                    if (unfurlImage.imageUrl === undefined) {
                        throw new Error('Unable to unfurl image');
                    }
                    storedPdf = unfurlImage.pdfFile;
                    imageUrl = unfurlImage.imageUrl;
                    imageS3Key = `${imageId}.png`;

                    if (imagePagePerTabPdf && dashboardUuid) {
                        const perTabResult =
                            await this.unfurlService.unfurlPdfCssPaged({
                                minimalUrl: minimalRenderUrl.href,
                                dashboardUuid,
                                imageId,
                                authUserUuid: userUuid,
                                gridWidth:
                                    isDashboardScheduler(scheduler) &&
                                    scheduler.customViewportWidth
                                        ? scheduler.customViewportWidth
                                        : undefined,
                                context: captureContext,
                                contextId: jobId,
                                deliverySchedulerUuid:
                                    deliveryAuditUuid(scheduler),
                                selectedTabs,
                                sendNowSchedulerDashboardFilters:
                                    exportOptions?.dashboardFilters,
                                sendNowSchedulerFilters,
                                sendNowSchedulerParameters,
                                sendNowSchedulerParameterControlValues,
                                tileParameters,
                            });
                        storedPdf = perTabResult.pdfFile;
                        pdfPageCount = perTabResult.pdfPageCount;
                    }

                    if (this.fileStorageClient.isEnabled() && imageUrl) {
                        imageUrl =
                            await this.persistentDownloadFileService.createPersistentUrl(
                                {
                                    s3Key: `${imageId}.png`,
                                    fileType: DownloadFileType.IMAGE,
                                    organizationUuid,
                                    projectUuid,
                                    createdByUserUuid: userUuid,
                                    accessMode: downloadAccessMode,
                                    expirationSeconds:
                                        expirationSecondsOverride,
                                    source: 'scheduler',
                                },
                            );
                    }
                } catch (error) {
                    if (this.slackClient.isEnabled && isFinalAttempt) {
                        await this.slackClient.postMessageToNotificationChannel(
                            {
                                organizationUuid,
                                text: `Error sending Scheduled Delivery: ${scheduler.name}`,
                                blocks: getNotificationChannelErrorBlocks(
                                    scheduler.name,
                                    error,
                                    deliveryUrl,
                                ),
                            },
                        );
                    }

                    throw error;
                }
                break;
            case SchedulerFormat.PDF:
                try {
                    const pdfId = `pdf-notification-${nanoid()}`;
                    const pagePerTab =
                        dashboardUuid !== null &&
                        'pagePerTab' in options &&
                        options.pagePerTab === true;

                    if (appUuid) {
                        // The app builds its own PDF (the Download PDF
                        // builder); the headless render just carries it out.
                        const appPdf = await this.unfurlService.unfurlAppPdf({
                            minimalUrl: minimalRenderUrl.href,
                            appName: details.name,
                            authUserUuid: userUuid,
                            imageId: pdfId,
                            contextId: jobId,
                            organizationUuid,
                            projectUuid,
                            deliverySchedulerUuid: deliveryAuditUuid(scheduler),
                        });
                        storedPdf = appPdf.pdfFile;
                    } else if (pagePerTab && dashboardUuid) {
                        const perTabResult =
                            await this.unfurlService.unfurlPdfCssPaged({
                                minimalUrl: minimalRenderUrl.href,
                                dashboardUuid,
                                imageId: pdfId,
                                authUserUuid: userUuid,
                                gridWidth:
                                    isDashboardScheduler(scheduler) &&
                                    scheduler.customViewportWidth
                                        ? scheduler.customViewportWidth
                                        : undefined,
                                context: captureContext,
                                contextId: jobId,
                                deliverySchedulerUuid:
                                    deliveryAuditUuid(scheduler),
                                selectedTabs,
                                sendNowSchedulerDashboardFilters:
                                    exportOptions?.dashboardFilters,
                                sendNowSchedulerFilters,
                                sendNowSchedulerParameters,
                                sendNowSchedulerParameterControlValues,
                                tileParameters,
                            });
                        storedPdf = perTabResult.pdfFile;
                        pdfPageCount = perTabResult.pdfPageCount;
                    } else {
                        const unfurlPdf = await this.unfurlService.unfurlImage({
                            url: minimalRenderUrl.href,
                            lightdashPage: pageType,
                            imageId: pdfId,
                            authUserUuid: userUuid,
                            outputFormat: 'pdf',
                            gridWidth:
                                isDashboardScheduler(scheduler) &&
                                scheduler.customViewportWidth
                                    ? scheduler.customViewportWidth
                                    : undefined,
                            context: captureContext,
                            contextId: jobId,
                            deliverySchedulerUuid: deliveryAuditUuid(scheduler),
                            selectedTabs,
                            sendNowSchedulerDashboardFilters:
                                exportOptions?.dashboardFilters,
                            sendNowSchedulerFilters,
                            sendNowSchedulerChartFilters,
                            sendNowSchedulerParameters,
                            sendNowSchedulerParameterControlValues,
                            tileParameters,
                        });
                        if (!unfurlPdf.pdfFile) {
                            throw new UnexpectedServerError(
                                'Unable to generate PDF',
                            );
                        }
                        storedPdf = unfurlPdf.pdfFile;
                    }
                } catch (error) {
                    if (this.slackClient.isEnabled && isFinalAttempt) {
                        await this.slackClient.postMessageToNotificationChannel(
                            {
                                organizationUuid,
                                text: `Error sending Scheduled Delivery: ${scheduler.name}`,
                                blocks: getNotificationChannelErrorBlocks(
                                    scheduler.name,
                                    error,
                                    deliveryUrl,
                                ),
                            },
                        );
                    }

                    throw error;
                }
                break;
            case SchedulerFormat.GSHEETS:
                // We don't generate CSV files for Google sheets on handleNotification task,
                // instead we directly upload the data from the row results in the uploadGsheets task
                throw new Error("Don't fetch csv for gsheets");
            case SchedulerFormat.CSV:
            case SchedulerFormat.XLSX:
                const account =
                    overrideAccount ??
                    (await this.userService.getAccountByUserUuid(userUuid));
                const csvOptions = isSchedulerCsvOptions(options)
                    ? options
                    : undefined;

                const downloadFileType: DownloadFileType =
                    format === SchedulerFormat.XLSX
                        ? DownloadFileType.XLSX
                        : DownloadFileType.CSV;
                const exportPivotedData =
                    csvOptions?.exportPivotedData !== false;

                const baseAnalyticsProperties: DownloadCsv['properties'] = {
                    jobId,
                    userId: userUuid,
                    organizationId: account.organization.organizationUuid,
                    projectId: projectUuid,
                    fileType: format,
                    values: csvOptions?.formatted ? 'formatted' : 'raw',
                    limit: parseAnalyticsLimit(csvOptions?.limit),
                    storage: this.fileStorageClient.isEnabled()
                        ? 's3'
                        : 'local',
                    context,
                };

                try {
                    if (appUuid) {
                        if (!appCaptureManifest) {
                            throw new Error(
                                'App delivery requires a capture manifest from the delivery render',
                            );
                        }
                        this.analytics.trackAccount(account, {
                            event: 'download_results.started',
                            userId: account.user.id,
                            properties: baseAnalyticsProperties,
                        });

                        // Files (and workbook sheets) follow the order the app
                        // declared the queries in.
                        const capturedItems = [
                            ...appCaptureManifest.items,
                        ].sort((a, b) => a.order - b.order);
                        const readyItems = capturedItems.filter(
                            (
                                item,
                            ): item is Extract<
                                CapturedQuery,
                                { status: 'ready' }
                            > => item.status === 'ready',
                        );

                        const renderFailures: PartialFailure[] = capturedItems
                            .filter(
                                (
                                    item,
                                ): item is Extract<
                                    CapturedQuery,
                                    { status: 'error' }
                                > => item.status === 'error',
                            )
                            .map((item) => ({
                                type: PartialFailureType.APP_QUERY,
                                stage: 'render',
                                captureKey: item.captureKey,
                                label: item.label,
                                error: item.error,
                            }));
                        if (readyItems.length === 0) {
                            throw new Error(
                                'App delivery render captured no successful queries',
                            );
                        }

                        // limit: 'all' upgrades limit-hit entries to complete
                        // result sets by re-running them unbounded via their
                        // query-history record — never a second app render.
                        // Under-limit entries, and every entry when limit is
                        // 'table', are left untouched.
                        const rerunFailures: PartialFailure[] = [];
                        const rerunOutcomeByCaptureKey = new Map<
                            string,
                            { queryUuid: string; appliedLimit: number }
                        >();
                        const rerunSucceededCaptureKeys = new Set<string>();
                        if (csvOptions?.limit === 'all') {
                            const limitHitItems = readyItems.filter(
                                (item) => item.limitReached,
                            );
                            const rerunSettled = await Promise.allSettled(
                                limitHitItems.map((item) =>
                                    this.asyncQueryService.executeAsyncUnboundedRerunFromQueryHistory(
                                        {
                                            account,
                                            projectUuid,
                                            queryUuid: item.queryUuid,
                                            context:
                                                QueryExecutionContext.SCHEDULED_DELIVERY,
                                            invalidateCache: true,
                                        },
                                    ),
                                ),
                            );
                            rerunSettled.forEach((result, index) => {
                                const item = limitHitItems[index];
                                if (result.status === 'rejected') {
                                    Logger.warn(
                                        `Failed to re-run app delivery query "${item.label}" (${item.queryUuid}) unbounded: ${result.reason}`,
                                    );
                                    rerunFailures.push({
                                        type: PartialFailureType.APP_QUERY,
                                        stage: 'rerun',
                                        captureKey: item.captureKey,
                                        label: item.label,
                                        error: `Could not re-run without a limit, delivered the capped result instead: ${getErrorMessage(
                                            result.reason,
                                        )}`,
                                    });
                                    return;
                                }
                                if (
                                    result.value.outcome ===
                                    'noImprovementPossible'
                                ) {
                                    // A wide query's cell-based export cap
                                    // can land at or below its own captured
                                    // limit — an "upgrade" that returns no
                                    // more rows isn't one. Deliver the
                                    // capped file as-is; nothing failed.
                                    Logger.info(
                                        `Skipping unbounded rerun for app delivery query "${item.label}" (${item.queryUuid}): the export limit would not improve on the captured result`,
                                    );
                                    return;
                                }
                                rerunOutcomeByCaptureKey.set(item.captureKey, {
                                    queryUuid: result.value.queryUuid,
                                    appliedLimit: result.value.appliedLimit,
                                });
                            });
                        }

                        const downloadItemResult = (queryUuid: string) =>
                            this.asyncQueryService.downloadSyncQueryResults(
                                {
                                    account,
                                    accessMode: downloadAccessMode,
                                    projectUuid,
                                    queryUuid,
                                    type: downloadFileType,
                                    onlyRaw: csvOptions?.formatted === false,
                                    expirationSecondsOverride,
                                },
                                this.schedulerPollingOptions,
                            );

                        // Downloads the rerun replacement when one exists,
                        // falling back to the still-valid capped original if
                        // that download fails — same end state as a
                        // rerun-execution failure (capped file, notice kept,
                        // 'rerun'-stage failure), never a lost file just
                        // because the upgraded result couldn't be fetched. A
                        // rerun download that succeeds but still hit its own
                        // (cell-based) row cap keeps the notice too — bigger
                        // file, still truthfully truncated.
                        const downloadAppQueryItem = async (
                            item: Extract<CapturedQuery, { status: 'ready' }>,
                        ) => {
                            const rerunOutcome = rerunOutcomeByCaptureKey.get(
                                item.captureKey,
                            );
                            if (!rerunOutcome) {
                                return {
                                    download: await downloadItemResult(
                                        item.queryUuid,
                                    ),
                                    deliveredQueryUuid: item.queryUuid,
                                };
                            }
                            try {
                                const download = await downloadItemResult(
                                    rerunOutcome.queryUuid,
                                );
                                try {
                                    const { totalRowCount } =
                                        await this.asyncQueryService.getAsyncQueryHistory(
                                            {
                                                account,
                                                projectUuid,
                                                queryUuid:
                                                    rerunOutcome.queryUuid,
                                            },
                                        );
                                    if (
                                        totalRowCount !== null &&
                                        totalRowCount <
                                            rerunOutcome.appliedLimit
                                    ) {
                                        rerunSucceededCaptureKeys.add(
                                            item.captureKey,
                                        );
                                    }
                                } catch (rowCountError) {
                                    // Can't confirm completeness — keep the
                                    // notice (fail closed), but the download
                                    // we already have still ships.
                                    Logger.warn(
                                        `Failed to confirm the row count of the unbounded rerun for "${item.label}" (${rerunOutcome.queryUuid}), keeping the limit-reached notice: ${rowCountError}`,
                                    );
                                }
                                return {
                                    download,
                                    deliveredQueryUuid: rerunOutcome.queryUuid,
                                };
                            } catch (rerunDownloadError) {
                                const download = await downloadItemResult(
                                    item.queryUuid,
                                ).catch(() => {
                                    // Fallback also failed: report the
                                    // original (rerun-result) download
                                    // failure so this becomes a single,
                                    // ordinary 'download'-stage failure with
                                    // no file, not a double-counted one.
                                    throw rerunDownloadError;
                                });
                                rerunFailures.push({
                                    type: PartialFailureType.APP_QUERY,
                                    stage: 'rerun',
                                    captureKey: item.captureKey,
                                    label: item.label,
                                    error: `Could not retrieve the complete result set, delivered the capped result instead: ${getErrorMessage(
                                        rerunDownloadError,
                                    )}`,
                                });
                                return {
                                    download,
                                    deliveredQueryUuid: item.queryUuid,
                                };
                            }
                        };

                        const settled = await Promise.allSettled(
                            readyItems.map((item) =>
                                downloadAppQueryItem(item),
                            ),
                        );

                        // One timestamp for the whole delivery, so labels that
                        // sanitize to the same name collide and get deduped.
                        const fileIdTime = moment();
                        const usedFilenames = new Map<string, number>();
                        const downloadFailures: PartialFailure[] = [];
                        const appCsvUrls: NonNullable<
                            NotificationPayloadBase['page']['csvUrls']
                        > = [];
                        const appDeliveryQueries: SchedulerDeliveryQuery[] = [];
                        const deliveredItems: Extract<
                            CapturedQuery,
                            { status: 'ready' }
                        >[] = [];

                        settled.forEach((result, index) => {
                            const item = readyItems[index];
                            if (result.status === 'rejected') {
                                Logger.warn(
                                    `Failed to download app delivery query "${item.label}" (${item.queryUuid}): ${result.reason}`,
                                );
                                downloadFailures.push({
                                    type: PartialFailureType.APP_QUERY,
                                    stage: 'download',
                                    captureKey: item.captureKey,
                                    label: item.label,
                                    error: getErrorMessage(result.reason),
                                });
                                return;
                            }
                            const { download, deliveredQueryUuid } =
                                result.value;
                            appCsvUrls.push({
                                filename: dedupeArtifactFilename(
                                    downloadFileType === DownloadFileType.XLSX
                                        ? ExcelService.generateFileId(
                                              item.label,
                                              false,
                                              fileIdTime,
                                          )
                                        : CsvService.generateFileId(
                                              item.label,
                                              false,
                                              fileIdTime,
                                          ),
                                    usedFilenames,
                                ),
                                path: download.fileUrl,
                                localPath:
                                    download.s3FileUrl ?? download.fileUrl,
                                chartName: item.label,
                                truncated: false,
                            });
                            appDeliveryQueries.push({
                                chartName: item.label,
                                // The rerun replacement when one was actually
                                // delivered, so AI augmentation reads
                                // whichever result the recipient got.
                                queryUuid: deliveredQueryUuid,
                            });
                            deliveredItems.push(item);
                        });

                        if (appCsvUrls.length === 0) {
                            throw new Error(
                                'All app delivery downloads failed',
                            );
                        }

                        // Only for files that actually shipped, and only when
                        // still capped — a successful unbounded rerun clears
                        // the notice, and one about an unattached file would
                        // just confuse recipients.
                        const appNotices: DeliveryNotice[] = deliveredItems
                            .filter(
                                (item) =>
                                    item.limitReached &&
                                    item.rowCount !== null &&
                                    !rerunSucceededCaptureKeys.has(
                                        item.captureKey,
                                    ),
                            )
                            .map((item) => ({
                                type: 'limit_reached',
                                label: item.label,
                                rowCount: item.rowCount ?? 0,
                            }));
                        if (appNotices.length > 0) {
                            notices = appNotices;
                        }

                        const appFailures = [
                            ...renderFailures,
                            ...rerunFailures,
                            ...downloadFailures,
                            ...(appCaptureManifest.overflowCount > 0
                                ? [
                                      {
                                          type: PartialFailureType.APP_CAPTURE_OVERFLOW,
                                          droppedCount:
                                              appCaptureManifest.overflowCount,
                                      } satisfies PartialFailure,
                                  ]
                                : []),
                        ];
                        if (appFailures.length > 0) {
                            failures = appFailures;
                        }
                        csvUrls = appCsvUrls;
                        deliveryQueries = appDeliveryQueries;

                        if (
                            format === SchedulerFormat.XLSX &&
                            csvOptions?.xlsxFileLayout === 'workbook'
                        ) {
                            csvUrls = await this.buildWorkbookCsvUrls({
                                files: csvUrls,
                                workbookNameBase: details.name,
                                organizationUuid,
                                projectUuid,
                                createdByUserUuid: userUuid,
                                accessMode: downloadAccessMode,
                                expirationSecondsOverride,
                            });
                        }

                        this.analytics.trackAccount(account, {
                            event: 'download_results.completed',
                            userId: account.user.id,
                            properties: {
                                ...baseAnalyticsProperties,
                                numCharts: csvUrls.length,
                                numFailures: appFailures.length,
                            },
                        });
                    } else if (savedChartUuid) {
                        this.analytics.trackAccount(account, {
                            event: 'download_results.started',
                            userId: account.user.id,
                            properties: baseAnalyticsProperties,
                        });
                        const chart =
                            await this.schedulerService.savedChartModel.get(
                                savedChartUuid,
                            );
                        const {
                            pivotConfig: downloadPivotConfig,
                            exportPivotedData: effectiveExportPivotedData,
                        } = getDownloadPivotOptions(chart, exportPivotedData);
                        const shouldPivotResults = !!downloadPivotConfig;
                        // Table charts always export their rows
                        const exportChartAsImage =
                            format === SchedulerFormat.XLSX &&
                            csvOptions?.xlsxContent ===
                                XlsxExportContent.CHART_IMAGE &&
                            chart.chartConfig.type !== ChartType.TABLE;
                        const query =
                            await this.asyncQueryService.executeAsyncSavedChartQuery(
                                {
                                    account,
                                    projectUuid,
                                    chartUuid: savedChartUuid,
                                    invalidateCache: !useCachedResults,
                                    context:
                                        QueryExecutionContext.SCHEDULED_DELIVERY,
                                    limit: getSchedulerCsvLimit(csvOptions),
                                    pivotResults: shouldPivotResults,
                                    schedulerFilters: chartSchedulerFilters,
                                    parameters: chartSchedulerParameters,
                                },
                            );
                        const downloadResult =
                            await this.asyncQueryService.downloadSyncQueryResults(
                                {
                                    account,
                                    accessMode: downloadAccessMode,
                                    projectUuid,
                                    queryUuid: query.queryUuid,
                                    type: downloadFileType,
                                    onlyRaw: csvOptions?.formatted === false,
                                    customLabels:
                                        getCustomLabelsFromTableConfig(
                                            chart.chartConfig.config,
                                        ),
                                    hiddenFields: getHiddenTableFields(
                                        chart.chartConfig,
                                    ),
                                    pivotConfig: downloadPivotConfig,
                                    exportPivotedData:
                                        effectiveExportPivotedData,
                                    columnOrder: chart.tableConfig.columnOrder,
                                    conditionalFormattings:
                                        getConditionalFormattingsFromChartConfig(
                                            chart.chartConfig.config,
                                        ),
                                    showColumnTotals:
                                        getShowColumnTotalsFromChartConfig(
                                            chart.chartConfig.config,
                                        ),
                                    showSubtotals:
                                        getShowSubtotalsFromChartConfig(
                                            chart.chartConfig.config,
                                        ),
                                    expirationSecondsOverride,
                                    ...(exportChartAsImage
                                        ? {
                                              xlsxContent:
                                                  XlsxExportContent.CHART_IMAGE,
                                              chartImageSchedulerFilters:
                                                  chartSchedulerFilters,
                                          }
                                        : {}),
                                },
                                this.schedulerPollingOptions,
                            );
                        csvUrl = {
                            filename:
                                downloadFileType === DownloadFileType.XLSX
                                    ? ExcelService.generateFileId(chart.name)
                                    : CsvService.generateFileId(chart.name),
                            path: downloadResult.fileUrl,
                            localPath:
                                downloadResult.s3FileUrl ??
                                downloadResult.fileUrl,
                            truncated: false,
                        };
                        deliveryQueries = [
                            {
                                chartName: chart.name,
                                queryUuid: query.queryUuid,
                            },
                        ];
                        this.analytics.trackAccount(account, {
                            event: 'download_results.completed',
                            userId: account.user.id,
                            properties: baseAnalyticsProperties,
                        });
                    } else if (dashboardUuid) {
                        this.analytics.trackAccount(account, {
                            event: 'download_results.started',
                            userId: account.user.id,
                            properties: baseAnalyticsProperties,
                        });
                        const dashboard =
                            await this.schedulerService.dashboardModel.getByIdOrSlug(
                                dashboardUuid,
                            );

                        const dashboardFilters =
                            exportOptions?.dashboardFilters ??
                            dashboard.filters;
                        const schedulerFilters = isDashboardScheduler(scheduler)
                            ? scheduler.filters
                            : undefined;
                        const dateZoom = exportOptions?.dateZoomGranularity
                            ? { granularity: exportOptions.dateZoomGranularity }
                            : undefined;

                        if (
                            !exportOptions?.dashboardFilters &&
                            schedulerFilters
                        ) {
                            dashboardFilters.dimensions =
                                applyDimensionOverrides(
                                    dashboard.filters,
                                    schedulerFilters,
                                );
                        }

                        const dashboardParameters = dashboard.parameters || {};
                        const schedulerParameters = isDashboardScheduler(
                            scheduler,
                        )
                            ? scheduler.parameters
                            : undefined;

                        // Convert dashboard parameters to ParametersValuesMap format
                        const convertedDashboardParameters: ParametersValuesMap =
                            Object.fromEntries(
                                Object.entries(dashboardParameters).map(
                                    ([key, param]) => [key, param.value],
                                ),
                            );

                        // An embed export runs with its token's values and only
                        // the viewer's values it allows, over the saved ones.
                        const requestedParameters = isJwtUser(account)
                            ? getEmbedParameterValues(
                                  account.access.parameters,
                                  exportOptions?.parameters,
                              )
                            : exportOptions?.parameters;

                        // Ad-hoc exports send the parameter values currently
                        // applied on the dashboard, which replace the saved
                        // defaults the same way exported filters do.
                        const finalParameters: ParametersValuesMap = isJwtUser(
                            account,
                        )
                            ? {
                                  ...convertedDashboardParameters,
                                  ...requestedParameters,
                              }
                            : (requestedParameters ?? {
                                  ...convertedDashboardParameters,
                                  ...schedulerParameters,
                              });
                        const parameterControls = getDeliveryParameterControls({
                            config: dashboard.config,
                            parameterControlValues: isDashboardScheduler(
                                scheduler,
                            )
                                ? scheduler.parameterControlValues
                                : undefined,
                        });
                        const userParameterNames =
                            parameterControls === null
                                ? []
                                : (
                                      await this.projectService.projectParametersModel.find(
                                          dashboard.projectUuid,
                                      )
                                  ).map(({ name }) => name);
                        // A token that restricts parameters keeps the server's
                        // per-tile resolution, fed with the tile's own values
                        // it allows, as that tile's on-screen query is.
                        const getEmbedTileRequestParameters = (
                            tileUuid: string,
                        ) => {
                            const tile =
                                exportOptions?.tileParameters &&
                                Object.hasOwn(
                                    exportOptions.tileParameters,
                                    tileUuid,
                                )
                                    ? exportOptions.tileParameters[tileUuid]
                                    : undefined;
                            return isJwtUser(account) &&
                                !canEmbedViewerResolveTileParameters(
                                    account.access.parameters,
                                ) &&
                                tile
                                ? getEmbedParameterValues(
                                      account.access.parameters,
                                      tile.parameters,
                                  )
                                : undefined;
                        };
                        const getTileParameters = (tileUuid: string) =>
                            parameterControls === null
                                ? {
                                      ...finalParameters,
                                      ...getEmbedTileRequestParameters(
                                          tileUuid,
                                      ),
                                  }
                                : getDashboardTileParameterLayer({
                                      parameterControls,
                                      dashboardParameters: dashboard.parameters,
                                      tileUuid,
                                      chartSavedValues: {},
                                      requestParameters:
                                          getEmbedTileRequestParameters(
                                              tileUuid,
                                          ) ??
                                          requestedParameters ??
                                          schedulerParameters,
                                      userParameterNames,
                                      pickedControlIds: isDashboardScheduler(
                                          scheduler,
                                      )
                                          ? Object.keys(
                                                scheduler.parameterControlValues ??
                                                    {},
                                            )
                                          : undefined,
                                  }).dashboardValues;

                        const getExportTileParameters = (tileUuid: string) =>
                            !isJwtUser(account) ||
                            canEmbedViewerResolveTileParameters(
                                account.access.parameters,
                            )
                                ? exportOptions?.tileParameters?.[tileUuid]
                                : undefined;

                        // Sheets are added to the workbook in promise order, so
                        // sort tiles by dashboard layout (tab order, then
                        // position) with SQL charts interleaved.
                        const exportableTiles = sortTilesByDashboardOrder(
                            dashboard.tiles.filter(
                                (
                                    tile,
                                ): tile is
                                    | DashboardChartTile
                                    | DashboardSqlChartTile
                                    | DashboardComposerChartTile =>
                                    (isDashboardChartTileType(tile) &&
                                        !!tile.properties.savedChartUuid) ||
                                    (isDashboardSqlChartTile(tile) &&
                                        !!tile.properties.savedSqlUuid) ||
                                    (isDashboardComposerChartTile(tile) &&
                                        !!tile.properties.composerChartUuid),
                            ),
                            dashboard.tabs,
                        ).filter((tile) =>
                            isTileInSelectedTabs(tile, selectedTabs),
                        );

                        // Metadata for tracking failures - order matches the promises
                        const chartMetadata = exportableTiles.map((tile) => {
                            if (isDashboardChartTileType(tile)) {
                                return {
                                    tileUuid: tile.uuid,
                                    chartUuid: tile.properties.savedChartUuid!,
                                    // Use tile name as initial chart name, will be updated with actual chart name on success
                                    chartName:
                                        tile.properties.title ||
                                        tile.properties.chartName ||
                                        'Unknown Chart',
                                    type: 'chart' as const,
                                };
                            }
                            if (isDashboardSqlChartTile(tile)) {
                                return {
                                    tileUuid: tile.uuid,
                                    chartUuid: tile.properties.savedSqlUuid!,
                                    chartName:
                                        tile.properties.title ||
                                        tile.properties.chartName ||
                                        'Unknown SQL Chart',
                                    type: 'sql_chart' as const,
                                };
                            }
                            return {
                                tileUuid: tile.uuid,
                                chartUuid: tile.properties.composerChartUuid!,
                                chartName:
                                    tile.properties.title ||
                                    tile.properties.chartName ||
                                    'Unknown fusion query',
                                type: 'composer_chart' as const,
                            };
                        });

                        const exportChartsAsImages =
                            format === SchedulerFormat.XLSX &&
                            csvOptions?.xlsxContent ===
                                XlsxExportContent.CHART_IMAGE;
                        // Each image is a headless-browser render; run them one
                        // at a time so a large dashboard cannot swamp the browser.
                        let chartImageQueue: Promise<void> = Promise.resolve();
                        const runChartImageExport = <T>(
                            task: () => Promise<T>,
                        ): Promise<T> => {
                            const result = chartImageQueue.then(task);
                            chartImageQueue = result.then(
                                () => undefined,
                                () => undefined,
                            );
                            return result;
                        };

                        const downloadChartTileResults = async ({
                            chartUuid,
                            tileUuid,
                        }: {
                            chartUuid: string;
                            tileUuid: string;
                        }) => {
                            const chartLimit = getSchedulerCsvLimit(csvOptions);
                            const chart =
                                await this.schedulerService.savedChartModel.get(
                                    chartUuid,
                                );
                            const exportAsImage =
                                exportChartsAsImages &&
                                chart.chartConfig.type !== ChartType.TABLE;
                            const {
                                pivotConfig: downloadPivotConfig,
                                exportPivotedData: effectiveExportPivotedData,
                            } = getDownloadPivotOptions(
                                chart,
                                exportPivotedData,
                            );
                            const shouldPivotResults = !!downloadPivotConfig;
                            const query =
                                await this.asyncQueryService.executeAsyncDashboardChartQuery(
                                    {
                                        account,
                                        projectUuid,
                                        tileUuid,
                                        chartUuid,
                                        invalidateCache: !useCachedResults,
                                        context:
                                            QueryExecutionContext.SCHEDULED_DELIVERY,
                                        dashboardUuid,
                                        dashboardFilters,
                                        dashboardSorts: [],
                                        dateZoom,
                                        parameters: getExportTileParameters(
                                            tileUuid,
                                        )
                                            ? getExportTileParameters(tileUuid)!
                                                  .parameters
                                            : getTileParameters(tileUuid),
                                        excludedParameterKeys:
                                            getExportTileParameters(tileUuid)
                                                ?.excludedParameterKeys,
                                        limit: chartLimit,
                                        pivotResults: shouldPivotResults,
                                    },
                                );
                            const downloadTileResults = () =>
                                this.asyncQueryService.downloadSyncQueryResults(
                                    {
                                        account,
                                        accessMode: downloadAccessMode,
                                        projectUuid,
                                        queryUuid: query.queryUuid,
                                        type: downloadFileType,
                                        onlyRaw:
                                            csvOptions?.formatted === false,
                                        customLabels:
                                            getCustomLabelsFromTableConfig(
                                                chart.chartConfig.config,
                                            ),
                                        hiddenFields: getHiddenTableFields(
                                            chart.chartConfig,
                                        ),
                                        pivotConfig: downloadPivotConfig,
                                        exportPivotedData:
                                            effectiveExportPivotedData,
                                        columnOrder:
                                            chart.tableConfig.columnOrder,
                                        conditionalFormattings:
                                            getConditionalFormattingsFromChartConfig(
                                                chart.chartConfig.config,
                                            ),
                                        showColumnTotals:
                                            getShowColumnTotalsFromChartConfig(
                                                chart.chartConfig.config,
                                            ),
                                        showSubtotals:
                                            getShowSubtotalsFromChartConfig(
                                                chart.chartConfig.config,
                                            ),
                                        expirationSecondsOverride,
                                        xlsxContent: exportAsImage
                                            ? XlsxExportContent.CHART_IMAGE
                                            : undefined,
                                    },
                                    this.schedulerPollingOptions,
                                    dashboardUuid,
                                );
                            const downloadResult = exportAsImage
                                ? await runChartImageExport(downloadTileResults)
                                : await downloadTileResults();
                            return {
                                chartName: chart.name,
                                filename: chart.name,
                                path: downloadResult.fileUrl,
                                localPath:
                                    downloadResult.s3FileUrl ??
                                    downloadResult.fileUrl,
                                truncated: false,
                                queryUuid: query.queryUuid,
                            };
                        };
                        const downloadSqlChartTileResults = async ({
                            chartUuid,
                            tileUuid,
                        }: {
                            chartUuid: string;
                            tileUuid: string;
                        }) => {
                            const sqlLimit = getSchedulerCsvLimit(csvOptions);
                            const query =
                                await this.asyncQueryService.executeAsyncDashboardSqlChartQuery(
                                    {
                                        account,
                                        projectUuid,
                                        savedSqlUuid: chartUuid,
                                        invalidateCache: !useCachedResults,
                                        context:
                                            QueryExecutionContext.SCHEDULED_DELIVERY,
                                        dashboardUuid,
                                        tileUuid,
                                        dashboardFilters,
                                        dashboardSorts: [],
                                        parameters: getExportTileParameters(
                                            tileUuid,
                                        )
                                            ? getExportTileParameters(tileUuid)!
                                                  .parameters
                                            : getTileParameters(tileUuid),
                                        excludedParameterKeys:
                                            getExportTileParameters(tileUuid)
                                                ?.excludedParameterKeys,
                                        limit:
                                            sqlLimit === null
                                                ? MAX_SAFE_INTEGER
                                                : sqlLimit,
                                    },
                                );
                            const chart =
                                await this.asyncQueryService.savedSqlModel.getByUuid(
                                    chartUuid,
                                    {
                                        projectUuid,
                                    },
                                );
                            const downloadResult =
                                await this.asyncQueryService.downloadSyncQueryResults(
                                    {
                                        account,
                                        accessMode: downloadAccessMode,
                                        projectUuid,
                                        queryUuid: query.queryUuid,
                                        type: downloadFileType,
                                        onlyRaw:
                                            csvOptions?.formatted === false,
                                        customLabels:
                                            getCustomLabelsFromVizTableConfig(
                                                isVizTableConfig(chart.config)
                                                    ? chart.config
                                                    : undefined,
                                            ),
                                        hiddenFields:
                                            getHiddenFieldsFromVizTableConfig(
                                                isVizTableConfig(chart.config)
                                                    ? chart.config
                                                    : undefined,
                                            ),
                                        columnOrder:
                                            getColumnOrderFromVizTableConfig(
                                                isVizTableConfig(chart.config)
                                                    ? chart.config
                                                    : undefined,
                                            ),
                                        expirationSecondsOverride,
                                    },
                                    this.schedulerPollingOptions,
                                    dashboardUuid,
                                );
                            return {
                                chartName: chart.name,
                                filename: chart.name,
                                path: downloadResult.fileUrl,
                                localPath:
                                    downloadResult.s3FileUrl ??
                                    downloadResult.fileUrl,
                                truncated: false,
                                queryUuid: query.queryUuid,
                            };
                        };

                        const downloadComposerChartTileResults = async ({
                            chartUuid,
                            tileUuid,
                        }: {
                            chartUuid: string;
                            tileUuid: string;
                        }) => {
                            const composerTileParameters =
                                getExportTileParameters(tileUuid);
                            const { chartName, queryUuid, fileUrl, s3FileUrl } =
                                await this.exportComposerChartTile({
                                    account,
                                    projectUuid,
                                    dashboardUuid,
                                    tileUuid,
                                    composerChartUuid: chartUuid,
                                    dashboardFilters,
                                    parameters: composerTileParameters
                                        ? composerTileParameters.parameters
                                        : getTileParameters(tileUuid),
                                    excludedParameterKeys:
                                        composerTileParameters?.excludedParameterKeys ??
                                        [],
                                    invalidateCache: !useCachedResults,
                                    dateZoom: dateZoom ?? null,
                                    context:
                                        QueryExecutionContext.SCHEDULED_DELIVERY,
                                    download: {
                                        accessMode: downloadAccessMode,
                                        type: downloadFileType,
                                        onlyRaw:
                                            csvOptions?.formatted === false,
                                        expirationSecondsOverride,
                                    },
                                });
                            return {
                                chartName,
                                filename: chartName,
                                path: fileUrl,
                                localPath: s3FileUrl ?? fileUrl,
                                truncated: false,
                                queryUuid,
                            };
                        };

                        const results = await Promise.allSettled(
                            chartMetadata.map(
                                ({ type, chartUuid, tileUuid }) => {
                                    switch (type) {
                                        case 'chart':
                                            return downloadChartTileResults({
                                                chartUuid,
                                                tileUuid,
                                            });
                                        case 'sql_chart':
                                            return downloadSqlChartTileResults({
                                                chartUuid,
                                                tileUuid,
                                            });
                                        case 'composer_chart':
                                            return downloadComposerChartTileResults(
                                                { chartUuid, tileUuid },
                                            );
                                        default:
                                            return assertUnreachable(
                                                type,
                                                'Unknown exportable tile type',
                                            );
                                    }
                                },
                            ),
                        );

                        // Separate successes and failures
                        const successfulResults = results.filter(
                            (
                                result,
                            ): result is PromiseFulfilledResult<{
                                chartName: string;
                                filename: string;
                                path: string;
                                localPath: string;
                                truncated: boolean;
                                queryUuid: string;
                            }> => result.status === 'fulfilled',
                        );
                        csvUrls = successfulResults.map(
                            ({ value: { queryUuid, ...csvUrlValue } }) =>
                                csvUrlValue,
                        );
                        deliveryQueries = successfulResults.map(
                            ({ value: { chartName, queryUuid } }) => ({
                                chartName,
                                queryUuid,
                            }),
                        );

                        const csvFailures = results
                            .map((result, index) => ({ result, index }))
                            .filter(
                                (
                                    item,
                                ): item is {
                                    result: PromiseRejectedResult;
                                    index: number;
                                } => item.result.status === 'rejected',
                            )
                            .map(({ result, index }) => {
                                // Look up chart metadata using the index
                                const metadata = chartMetadata[index];
                                Logger.warn(
                                    `Failed to generate CSV for ${metadata.chartName} (${metadata.chartUuid}) in scheduled delivery: ${result.reason}`,
                                );

                                const error = getErrorMessage(result.reason);
                                switch (metadata.type) {
                                    case 'chart':
                                        return {
                                            type: PartialFailureType.DASHBOARD_CHART,
                                            chartUuid: metadata.chartUuid,
                                            chartName: metadata.chartName,
                                            tileUuid: metadata.tileUuid,
                                            error,
                                        } satisfies PartialFailure;
                                    case 'sql_chart':
                                        return {
                                            type: PartialFailureType.DASHBOARD_SQL_CHART,
                                            savedSqlUuid: metadata.chartUuid,
                                            chartName: metadata.chartName,
                                            tileUuid: metadata.tileUuid,
                                            error,
                                        } satisfies PartialFailure;
                                    case 'composer_chart':
                                        return {
                                            type: PartialFailureType.DASHBOARD_COMPOSER_CHART,
                                            composerChartUuid:
                                                metadata.chartUuid,
                                            chartName: metadata.chartName,
                                            tileUuid: metadata.tileUuid,
                                            error,
                                        } satisfies PartialFailure;
                                    default:
                                        return assertUnreachable(
                                            metadata,
                                            'Unknown exportable tile type',
                                        );
                                }
                            });

                        // Log partial failures if any
                        if (csvFailures.length > 0) {
                            Logger.warn(
                                `Scheduled delivery completed with ${csvFailures.length} failed chart(s) out of ${results.length} total`,
                            );
                            failures = csvFailures;
                        }

                        if (
                            format === SchedulerFormat.XLSX &&
                            csvUrls.length > 0 &&
                            csvOptions?.xlsxFileLayout === 'workbook'
                        ) {
                            csvUrls = await this.buildWorkbookCsvUrls({
                                files: csvUrls,
                                workbookNameBase: details.name,
                                organizationUuid,
                                projectUuid,
                                createdByUserUuid: userUuid,
                                accessMode: downloadAccessMode,
                                expirationSecondsOverride,
                            });
                        }

                        this.analytics.trackAccount(account, {
                            event: 'download_results.completed',
                            userId: account.user.id,
                            properties: {
                                ...baseAnalyticsProperties,
                                numCharts: csvUrls.length,
                                numFailures: csvFailures.length,
                            },
                        });
                    } else {
                        throw new Error('Not implemented');
                    }
                } catch (e) {
                    Logger.error(
                        `Unable to download XLSX on scheduled task: ${e}`,
                    );

                    if (this.slackClient.isEnabled && isFinalAttempt) {
                        await this.slackClient.postMessageToNotificationChannel(
                            {
                                organizationUuid,
                                text: `Error sending Scheduled Delivery: ${scheduler.name}`,
                                blocks: getNotificationChannelErrorBlocks(
                                    scheduler.name,
                                    e,
                                    deliveryUrl,
                                ),
                            },
                        );
                    }

                    this.analytics.trackAccount(account, {
                        event: 'download_results.error',
                        userId: account.user.id,
                        properties: {
                            ...baseAnalyticsProperties,
                            error: `${e}`,
                        },
                    });
                    throw e; // cascade error
                }
                break;
            default:
                return assertUnreachable(
                    format,
                    `Format ${format} is not supported for scheduled delivery`,
                );
        }

        const pdfFile = storedPdf && {
            fileName: storedPdf.fileName,
            source: await this.persistentDownloadFileService.createPersistentUrl(
                {
                    s3Key: storedPdf.fileName,
                    fileType: 'pdf',
                    organizationUuid,
                    projectUuid,
                    createdByUserUuid: userUuid,
                    accessMode: downloadAccessMode,
                    expirationSeconds: expirationSecondsOverride,
                    source: 'scheduler',
                },
            ),
        };

        return {
            url,
            pageType,
            details,
            organizationUuid,
            imageUrl,
            imageS3Key,
            csvUrl,
            csvUrls,
            pdfFile,
            pdfPageCount,
            failures,
            notices,
            deliveryQueries,
        };
    }

    // Reads a stored file by key, so attachments never need an HTTP round-trip
    // through a link the worker may not be able to reach.
    private async readStoredFile(key: string): Promise<Buffer> {
        const { stream } = await this.fileStorageClient.getFileStream(key);
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return Buffer.concat(chunks);
    }

    // Returns undefined on any failure so callers can fall back to the image URL.
    private async getImageBufferFromStorage(
        imageS3Key: string | undefined,
    ): Promise<Buffer | undefined> {
        if (!imageS3Key || !this.fileStorageClient.isEnabled()) {
            return undefined;
        }
        try {
            return await this.readStoredFile(imageS3Key);
        } catch (e) {
            Logger.warn(
                `Failed to read image from storage (key: ${imageS3Key}), falling back to external image URL: ${e}`,
            );
            return undefined;
        }
    }

    private async checkSummaryBeforeSend<
        T extends NotificationPayloadBase & TraceTaskBase,
    >(notification: T): Promise<T> {
        try {
            const parsed = parseAgentWorkMarker({
                agentWork: notification.agentWork,
                organizationUuid: notification.organizationUuid,
                projectUuid: notification.projectUuid,
            });
            if (parsed.status !== 'valid' || !this.schedulerAiAugmentation) {
                throw new Error('The summary could not be verified.');
            }
            await this.schedulerAiAugmentation.assertDeliveryAllowed(
                parsed.marker,
            );
            return notification;
        } catch (error) {
            return {
                ...notification,
                agentWork: undefined,
                scheduler: {
                    ...notification.scheduler,
                    message: notification.aiSummaryOriginalMessage ?? undefined,
                },
                page: {
                    ...notification.page,
                    failures: [
                        ...(notification.page.failures ?? []),
                        {
                            type: PartialFailureType.AI_AUGMENTATION,
                            error:
                                error instanceof AiAccessRefusedError
                                    ? AGENT_SUMMARY_REFUSED_MESSAGE
                                    : 'The summary could not be verified.',
                        },
                    ],
                },
            };
        }
    }

    protected async sendSlackNotification(
        jobId: string,
        payload: SlackNotificationPayload,
    ) {
        const notification =
            payload.agentWork === undefined
                ? payload
                : await this.checkSummaryBeforeSend(payload);
        const {
            schedulerUuid,
            schedulerSlackTargetUuid,
            channel,
            scheduledTime,
            scheduler,
        } = notification;
        setSchedulerJobLogContext({
            jobId,
            schedulerUuid,
            schedulerName: scheduler.name,
            savedSqlUuid: scheduler.savedSqlUuid,
        });
        this.analytics.track({
            event: 'scheduler_notification_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: notification.userUuid,
            properties: {
                jobId,
                organizationId: notification.organizationUuid,
                projectId: notification.projectUuid,
                schedulerId: schedulerUuid,
                schedulerTargetId: schedulerSlackTargetUuid,
                groupId: notification.jobGroup,
                type: 'slack',
                sendNow: schedulerUuid === undefined,
                isThresholdAlert: scheduler.thresholds !== undefined,
            },
        });

        let { page } = notification;
        let status: 'sent' | 'failed' = 'failed';
        try {
            if (!this.slackClient.isEnabled) {
                throw new Error('Slack app is not configured');
            }

            const {
                format,
                savedChartUuid,
                dashboardUuid,
                appUuid,
                name,
                cron,
                timezone,
                thresholds,
                includeLinks,
            } = scheduler;

            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_SLACK_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                target: channel,
                targetType: 'slack',
                status: SchedulerJobStatus.STARTED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });

            // Backwards compatibility for old scheduled deliveries
            const slackExpiration = await this.getDeliveryExpirationSeconds(
                notification.organizationUuid,
                'slack',
            );
            page ??= await this.getNotificationPageWithAudit(
                notification,
                scheduler,
                jobId,
                true, // maxAttempts 1 — always the final attempt
                slackExpiration,
            );

            const {
                url,
                details,
                pageType,
                organizationUuid,
                imageUrl,
                imageS3Key,
                csvUrl,
                csvUrls,
                pdfFile,
                pdfPageCount,
                failures,
                notices,
            } = page;

            const defaultSchedulerTimezone =
                await this.schedulerService.getSchedulerDefaultTimezone(
                    schedulerUuid,
                );

            const showExpirationWarning = format !== SchedulerFormat.IMAGE;
            const slackExpirationDays = Math.ceil(slackExpiration / 86400);
            const schedulerFooter = includeLinks
                ? `<${appendUuidQueryParam(
                      url,
                      'scheduler_uuid',
                      schedulerUuid ?? getSourceSchedulerUuid(scheduler),
                  )}|scheduled delivery>`
                : 'scheduled delivery';
            const getBlocksArgs = {
                title: name,
                name: details.name,
                description: details.description,
                message:
                    scheduler.message && slackifyMarkdown(scheduler.message),
                ctaUrl: url,
                footerMarkdown: `This is a ${schedulerFooter} ${getHumanReadableCronExpression(
                    cron,
                    timezone || defaultSchedulerTimezone,
                )} from Lightdash.\n${
                    showExpirationWarning
                        ? `Delivered files expire after *${slackExpirationDays}* days.`
                        : ''
                }`,
                includeLinks,
            };

            if (thresholds !== undefined && thresholds.length > 0) {
                // We assume the threshold is possitive , so we don't need to get results here
                if (savedChartUuid) {
                    const slackImage =
                        await this.slackClient.tryUploadingImageToSlack({
                            organizationUuid,
                            imageUrl,
                            imageBuffer:
                                await this.getImageBufferFromStorage(
                                    imageS3Key,
                                ),
                            title: name,
                        });
                    const thresholdFooter = includeLinks
                        ? `<${appendUuidQueryParam(
                              url,
                              'threshold_uuid',
                              schedulerUuid ??
                                  getSourceSchedulerUuid(scheduler),
                          )}|data alert>`
                        : 'data alert';

                    const expiration =
                        slackImage?.source === 'url'
                            ? `Delivered files expire after ${slackExpirationDays} days.`
                            : '';

                    const blocks = getChartThresholdAlertBlocks({
                        ...getBlocksArgs,
                        footerMarkdown: `This is a ${thresholdFooter} sent by Lightdash. ${expiration}`,
                        image: slackImage,
                        thresholds,
                        includeLinks,
                    });
                    await this.slackClient.postMessage({
                        organizationUuid,
                        text: name,
                        channel,
                        blocks,
                    });
                } else {
                    throw new Error('Not implemented');
                }
            } else if (format === SchedulerFormat.IMAGE) {
                const slackImage =
                    await this.slackClient.tryUploadingImageToSlack({
                        organizationUuid,
                        imageUrl,
                        imageBuffer:
                            await this.getImageBufferFromStorage(imageS3Key),
                        title: name,
                    });

                const expiration =
                    slackImage?.source === 'url'
                        ? `Delivered files expire after ${slackExpirationDays} days.`
                        : '';
                const blocks = getChartAndDashboardBlocks({
                    ...getBlocksArgs,
                    footerMarkdown: `${getBlocksArgs.footerMarkdown} ${expiration}`,
                    image: slackImage,
                });

                const message = await this.slackClient.postMessage({
                    organizationUuid,
                    text: name,
                    channel,
                    blocks,
                });

                if (pdfFile && message.ts) {
                    const { stream: pdfStream } =
                        await this.fileStorageClient.getFileStream(
                            pdfFile.fileName,
                        );
                    await this.slackClient.postFileToThread({
                        organizationUuid,
                        file: pdfStream,
                        title: name,
                        channelId: channel,
                        threadTs: message.ts,
                        filename: `${name}.pdf`,
                        fileType: 'pdf',
                    });
                }
            } else if (format === SchedulerFormat.PDF) {
                if (!pdfFile) {
                    throw new Error('Missing PDF file');
                }

                // Post text message first
                // Note: footerMarkdown already includes expiration warning
                // because showExpirationWarning is true for PDF format
                const blocks = getChartAndDashboardBlocks({
                    ...getBlocksArgs,
                });

                await this.slackClient.postMessage({
                    organizationUuid,
                    text: name,
                    channel,
                    blocks,
                });

                // Post PDF file as a separate message
                const { stream: pdfStream } =
                    await this.fileStorageClient.getFileStream(
                        pdfFile.fileName,
                    );
                await this.slackClient.postFileToThread({
                    organizationUuid,
                    file: pdfStream,
                    title: name,
                    channelId: channel,
                    filename: `${name}.pdf`,
                    fileType: 'pdf',
                });
            } else {
                let blocks;
                let deliveryFiles: SlackDeliveryFile[];
                if (savedChartUuid) {
                    if (csvUrl === undefined) {
                        throw new Error('Missing CSV URL');
                    }

                    blocks = getChartCsvResultsBlocks({
                        ...getBlocksArgs,
                        csvUrl:
                            csvUrl.path !== '#no-results'
                                ? csvUrl.path
                                : undefined,
                    });
                    deliveryFiles = [{ ...csvUrl, chartName: details.name }];
                } else if (dashboardUuid || appUuid) {
                    if (csvUrls === undefined) {
                        throw new Error('Missing CSV URLS');
                    }
                    blocks = getDashboardCsvResultsBlocks({
                        ...getBlocksArgs,
                        csvUrls,
                        failures,
                        notices,
                    });
                    deliveryFiles = csvUrls;
                } else {
                    throw new Error('Not implemented');
                }
                const message = await this.slackClient.postMessage({
                    organizationUuid,
                    text: name,
                    channel,
                    blocks,
                });
                const csvOptions = SchedulerTask.getCsvOptions(scheduler);
                if (
                    message.ts &&
                    (format === SchedulerFormat.CSV ||
                        format === SchedulerFormat.XLSX) &&
                    csvOptions?.asAttachment
                ) {
                    await this.postDeliveryFilesToSlackThread({
                        organizationUuid,
                        channel,
                        threadTs: message.ts,
                        files: deliveryFiles,
                        fileType: format,
                    });
                }
            }
            status = 'sent';
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: schedulerSlackTargetUuid,
                    groupId: notification.jobGroup,
                    type: 'slack',
                    format,
                    pdfPageCount: pdfFile ? pdfPageCount : undefined,
                    ...getSchedulerResourceTypeAndId(scheduler),
                    sendNow: schedulerUuid === undefined,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_SLACK_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,

                scheduledTime,
                target: channel,
                targetType: 'slack',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });
        } catch (e) {
            this.analytics.track({
                event: 'scheduler_notification_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    error: `${e}`,
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: schedulerSlackTargetUuid,
                    groupId: notification.jobGroup,
                    type: 'slack',
                    sendNow: schedulerUuid === undefined,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });

            const translatedSlackError = translateSlackError(e);
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_SLACK_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,

                scheduledTime,
                targetType: 'slack',
                status: SchedulerJobStatus.ERROR,
                details: {
                    error: translatedSlackError?.error ?? getErrorMessage(e),
                    ...(translatedSlackError && {
                        slackErrorCode: translatedSlackError.slackErrorCode,
                    }),
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });

            if (e instanceof SlackInstallationNotFoundError) {
                console.warn(
                    `Disabling scheduler with non-retryable error: ${e}`,
                );
                const user = await this.userService.getSessionByUserUuid(
                    scheduler.createdBy,
                );
                await this.schedulerService.setSchedulerEnabled(
                    user,
                    schedulerUuid!,
                    false,
                    'The Slack workspace is disconnected.',
                );
                return; // Do not cascade error
            }

            throw e; // Cascade error to it can be retried by graphile
        } finally {
            const possibleObjectKeys = [
                page?.imageS3Key,
                page?.pdfFile?.fileName,
            ].filter((key) => key !== undefined);
            logDeliveryTargetOutcome({
                schedulerUuid: schedulerUuid ?? deliveryAuditUuid(scheduler),
                jobId,
                target: { channel },
                status,
                parentJobId: notification.jobGroup,
                objectKeys:
                    possibleObjectKeys.length &&
                    this.fileStorageClient?.isEnabled?.()
                        ? possibleObjectKeys
                        : undefined,
            });
        }
    }

    protected async sendMsTeamsNotification(
        jobId: string,
        payload: MsTeamsNotificationPayload,
    ) {
        const notification =
            payload.agentWork === undefined
                ? payload
                : await this.checkSummaryBeforeSend(payload);
        const {
            schedulerUuid,
            schedulerMsTeamsTargetUuid,
            webhook,
            scheduledTime,
            scheduler,
        } = notification;
        setSchedulerJobLogContext({
            jobId,
            schedulerUuid,
            schedulerName: scheduler.name,
            savedSqlUuid: scheduler.savedSqlUuid,
        });
        this.analytics.track({
            event: 'scheduler_notification_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: notification.userUuid,
            properties: {
                jobId,
                organizationId: notification.organizationUuid,
                projectId: notification.projectUuid,
                schedulerId: schedulerUuid,
                schedulerTargetId: schedulerMsTeamsTargetUuid,
                groupId: notification.jobGroup,
                type: 'msteams',
                sendNow: schedulerUuid === undefined,
                isThresholdAlert: scheduler.thresholds !== undefined,
            },
        });

        let status: 'sent' | 'failed' = 'failed';
        try {
            if (!this.lightdashConfig.microsoftTeams.enabled) {
                throw new MissingConfigError(
                    'Microsoft teams is not configured',
                );
            }

            const {
                format,
                savedChartUuid,
                dashboardUuid,
                appUuid,
                name,
                cron,
                timezone,
                thresholds,
                includeLinks,
            } = scheduler;

            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_MSTEAMS_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                target: webhook,
                targetType: 'msteams',
                status: SchedulerJobStatus.STARTED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });

            // Backwards compatibility for old scheduled deliveries
            const msTeamsExpiration = await this.getDeliveryExpirationSeconds(
                notification.organizationUuid,
                'msteams',
            );
            const notificationPageData =
                notification.page ??
                (await this.getNotificationPageWithAudit(
                    notification,
                    scheduler,
                    jobId,
                    true, // maxAttempts 1 — always the final attempt
                    msTeamsExpiration,
                ));

            const {
                url,
                details,
                pageType,
                organizationUuid,
                imageUrl,
                csvUrl,
                csvUrls,
                pdfFile,
                pdfPageCount,
                failures,
                notices,
            } = notificationPageData;

            const schedulerType =
                thresholds !== undefined && thresholds.length > 0
                    ? 'data alert'
                    : 'scheduled delivery';
            const schedulerFooter = includeLinks
                ? `[${schedulerType}](${url})`
                : schedulerType;

            const defaultSchedulerTimezone =
                await this.schedulerService.getSchedulerDefaultTimezone(
                    schedulerUuid,
                );

            const footer = `This is a ${schedulerFooter} ${getHumanReadableCronExpression(
                cron,
                timezone || defaultSchedulerTimezone,
            )} from Lightdash.`;
            const getBlocksArgs = {
                title: name,
                name: details.name,
                description: details.description,
                message: scheduler.message,
                ctaUrl: url,
                footer,
            };

            if (thresholds !== undefined && thresholds.length > 0) {
                // We assume the threshold is possitive , so we don't need to get results here
                if (savedChartUuid) {
                    if (imageUrl)
                        await this.msTeamsClient.postImageWithWebhook({
                            webhookUrl: webhook,
                            ...getBlocksArgs,
                            image: imageUrl,
                            thresholds,
                        });
                } else {
                    throw new Error('No chart found');
                }
            } else if (format === SchedulerFormat.IMAGE) {
                if (imageUrl)
                    await this.msTeamsClient.postImageWithWebhook({
                        webhookUrl: webhook,
                        ...getBlocksArgs,
                        image: imageUrl,
                        pdfUrl: pdfFile?.source,
                    });
            } else if (format === SchedulerFormat.PDF) {
                throw new ParameterError(
                    'PDF-only format is not supported for MS Teams webhooks',
                );
            } else if (
                format === SchedulerFormat.CSV ||
                format === SchedulerFormat.XLSX
            ) {
                if (savedChartUuid) {
                    if (csvUrl === undefined) {
                        throw new UnexpectedServerError('Missing CSV URL');
                    }
                    await this.msTeamsClient.postCsvWithWebhook({
                        webhookUrl: webhook,
                        ...getBlocksArgs,
                        csvUrl,
                    });
                } else if (dashboardUuid || appUuid) {
                    if (csvUrls === undefined) {
                        throw new UnexpectedServerError('Missing CSV URLS');
                    }
                    await this.msTeamsClient.postCsvsWithWebhook({
                        webhookUrl: webhook,
                        ...getBlocksArgs,
                        csvUrls,
                        failures,
                        notices,
                    });
                } else {
                    throw new UnexpectedServerError('Not implemented');
                }
            }
            status = 'sent';
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: schedulerMsTeamsTargetUuid,
                    groupId: notification.jobGroup,
                    type: 'msteams',
                    format,
                    pdfPageCount: pdfFile ? pdfPageCount : undefined,
                    ...getSchedulerResourceTypeAndId(scheduler),
                    sendNow: schedulerUuid === undefined,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_MSTEAMS_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,

                scheduledTime,
                target: webhook,
                targetType: 'msteams',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });
        } catch (e) {
            this.analytics.track({
                event: 'scheduler_notification_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    error: `${e}`,
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: schedulerMsTeamsTargetUuid,
                    groupId: notification.jobGroup,
                    type: 'msteams',
                    sendNow: schedulerUuid === undefined,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });

            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_MSTEAMS_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,

                scheduledTime,
                targetType: 'msteams',
                status: SchedulerJobStatus.ERROR,
                details: {
                    error: getErrorMessage(e),
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });

            throw e; // Cascade error to it can be retried by graphile
        } finally {
            logDeliveryTargetOutcome({
                schedulerUuid: schedulerUuid ?? deliveryAuditUuid(scheduler),
                jobId,
                target: { webhook },
                status,
            });
        }
    }

    protected async testAndCompileProject(
        jobId: string,
        scheduledTime: Date,
        payload: CompileProjectPayload,
    ) {
        const baseLog: Pick<SchedulerLog, 'task' | 'jobId' | 'scheduledTime'> =
            {
                task: SCHEDULER_TASKS.COMPILE_PROJECT,
                jobId,
                scheduledTime,
            };
        try {
            const user = await this.userService.getSessionByUserUuid(
                payload.createdByUserUuid,
            );

            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                details: {
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                    createdByUserUuid: payload.createdByUserUuid,
                },
                status: SchedulerJobStatus.STARTED,
            });

            await this.projectService.testAndCompileProject(
                user,
                payload.projectUuid,
                getRequestMethod(payload.requestMethod),
                payload.jobUuid,
                payload.compilationSource,
            );

            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                details: {
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                    createdByUserUuid: payload.createdByUserUuid,
                },
                status: SchedulerJobStatus.COMPLETED,
            });
            if (process.env.IS_PULL_REQUEST !== 'true' && !payload.isPreview) {
                void this.schedulerClient.generateValidation({
                    userUuid: payload.createdByUserUuid,
                    projectUuid: payload.projectUuid,
                    context: 'test_and_compile',
                    organizationUuid: payload.organizationUuid,
                });
            }
        } catch (e) {
            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                status: SchedulerJobStatus.ERROR,
                details: {
                    createdByUserUuid: payload.createdByUserUuid,
                    error: getErrorMessage(e),
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                },
            });
            throw e;
        }
    }

    protected async createProjectWithCompile(
        jobId: string,
        scheduledTime: Date,
        payload: SchedulerCreateProjectWithCompilePayload,
    ) {
        const baseLog: Pick<SchedulerLog, 'task' | 'jobId' | 'scheduledTime'> =
            {
                task: SCHEDULER_TASKS.CREATE_PROJECT_WITH_COMPILE,
                jobId,
                scheduledTime,
            };

        try {
            const user = await this.userService.getSessionByUserUuid(
                payload.createdByUserUuid,
            );

            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                details: {
                    createdByUserUuid: payload.createdByUserUuid,
                    projectUuid: undefined,
                    organizationUuid: payload.organizationUuid,
                },
                status: SchedulerJobStatus.STARTED,
            });

            let projectData: CreateProject;
            try {
                projectData = JSON.parse(
                    this.encryptionUtil.decrypt(
                        Buffer.from(payload.data, 'base64'),
                    ),
                ) as CreateProject;
            } catch {
                throw new UnexpectedServerError('Failed to load project data');
            }

            const projectCreationResult = await this.projectService._create(
                user,
                projectData,
                payload.jobUuid,
                getRequestMethod(payload.requestMethod),
            );

            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                details: {
                    projectUuid: projectCreationResult.projectUuid,
                    organizationUuid: payload.organizationUuid,
                    createdByUserUuid: payload.createdByUserUuid,
                },
                status: SchedulerJobStatus.COMPLETED,
            });
        } catch (e) {
            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                status: SchedulerJobStatus.ERROR,
                details: {
                    createdByUserUuid: payload.createdByUserUuid,
                    projectUuid: undefined,
                    organizationUuid: payload.organizationUuid,
                    error: e,
                },
            });
            // Update legacy job
            await this.projectService._markJobAsFailed(payload.jobUuid);
            throw e;
        }
    }

    private runConnectionTask(
        payload: TraceTaskBase,
        jobId: string,
        scheduledTime: Date,
        effect: AgentConnectionTaskEffect,
        run: (
            account: RegisteredAccount | null,
            revalidate: (() => Promise<void>) | null,
        ) => Promise<void>,
    ): Promise<void> {
        if (
            payload.agentConnectionExecution == null &&
            payload.agentConnectionEffect === undefined
        ) {
            return run(null, null);
        }
        return (async () => {
            let setupComplete = false;
            try {
                const normalized = normalizeAgentConnectionTaskPayload(payload);
                if (
                    !normalized.agentConnectionExecution ||
                    normalized.agentConnectionEffect !== effect ||
                    !this.getAgentConnectionGrantService
                )
                    throw new ForbiddenError('Invalid agent connection effect');
                const validate = () =>
                    this.getAgentConnectionGrantService!().assertActiveExecution(
                        normalized.agentConnectionExecution!,
                        {
                            projectUuid: payload.projectUuid,
                            capabilities: getAgentConnectionEffectCapabilities(
                                effect,
                                normalized.agentConnectionExecution!,
                            ),
                            recheckOperation: true,
                        },
                    );
                const { account, scope } = await validate();
                await agentExecutionContext.run(scope, async () => {
                    const revalidate = async () => {
                        await validate();
                        await this.projectService.assertAgentConnectionEffect(
                            payload.projectUuid,
                            effect,
                        );
                    };
                    await this.projectService.assertAgentConnectionEffect(
                        payload.projectUuid,
                        effect,
                    );
                    if (effect === 'compileProject')
                        await this.projectService.assertConnectionPreAggregateRefresh(
                            payload.projectUuid,
                        );
                    setupComplete = true;
                    await run(account, revalidate);
                });
            } catch (error) {
                if (
                    setupComplete &&
                    !(error instanceof ForbiddenError) &&
                    !(error instanceof AiAccessRefusedError)
                )
                    throw error;
                if (
                    effect === 'compileProject' &&
                    'jobUuid' in payload &&
                    typeof payload.jobUuid === 'string'
                )
                    await this.projectService._markJobAsFailed(payload.jobUuid);
                await this.schedulerService.logSchedulerJob({
                    task: effect,
                    jobId,
                    scheduledTime,
                    status: SchedulerJobStatus.ERROR,
                    details: {
                        projectUuid: payload.projectUuid,
                        organizationUuid: payload.organizationUuid,
                        userUuid: payload.userUuid,
                        error: getErrorMessage(error),
                    },
                });
            }
        })();
    }

    protected compileProject(
        jobId: string,
        scheduledTime: Date,
        payload: CompileProjectPayload,
    ) {
        return this.runConnectionTask(
            payload,
            jobId,
            scheduledTime,
            'compileProject',
            async (account, revalidate) => {
                const baseLog: Pick<
                    SchedulerLog,
                    'task' | 'jobId' | 'scheduledTime'
                > = {
                    task: SCHEDULER_TASKS.COMPILE_PROJECT,
                    jobId,
                    scheduledTime,
                };
                try {
                    if (
                        account &&
                        payload.createdByUserUuid !== account.user.id
                    )
                        throw new ForbiddenError(
                            'Invalid agent connection subject',
                        );
                    const user = account
                        ? toSessionUser(account)
                        : await this.userService.getSessionByUserUuid(
                              payload.createdByUserUuid,
                          );

                    if (revalidate) await revalidate();
                    await this.schedulerService.logSchedulerJob({
                        ...baseLog,
                        details: {
                            createdByUserUuid: payload.createdByUserUuid,
                            projectUuid: payload.projectUuid,
                            organizationUuid: payload.organizationUuid,
                        },
                        status: SchedulerJobStatus.STARTED,
                    });

                    if (revalidate) await revalidate();
                    const compileStartedAt = Date.now();
                    let compileMode: 'incremental' | 'full' = 'full';
                    await this.projectService.compileProject(
                        user,
                        payload.projectUuid,
                        getRequestMethod(payload.requestMethod),
                        payload.jobUuid,
                        !account && payload.syncContentAfterCompile
                            ? {
                                  stepType: JobStepType.SYNCING_CONTENT,
                                  run: () =>
                                      this.syncContentFromRepo(
                                          user,
                                          payload.projectUuid,
                                      ),
                              }
                            : undefined,
                        !account && payload.incremental === true
                            ? async () => {
                                  const result =
                                      await this.compileIncrementally(
                                          user,
                                          payload.projectUuid,
                                          payload.jobUuid,
                                      );
                                  if (result) compileMode = 'incremental';
                                  return result;
                              }
                            : undefined,
                    );
                    if (payload.incremental === true) {
                        Logger.info('Compile after a merge timed', {
                            event: 'semantic_studio.publish.timed',
                            projectUuid: payload.projectUuid,
                            jobUuid: payload.jobUuid,
                            mode: compileMode,
                            queuedMs:
                                compileStartedAt -
                                new Date(scheduledTime).getTime(),
                            compileMs: Date.now() - compileStartedAt,
                        });
                    }
                    if (revalidate) await revalidate();
                    await this.schedulerService.logSchedulerJob({
                        ...baseLog,
                        details: {
                            projectUuid: payload.projectUuid,
                            organizationUuid: payload.organizationUuid,
                            createdByUserUuid: payload.createdByUserUuid,
                        },
                        status: SchedulerJobStatus.COMPLETED,
                    });
                    if (
                        process.env.IS_PULL_REQUEST !== 'true' &&
                        (!payload.isPreview ||
                            payload.validateAfterCompile === true)
                    ) {
                        if (revalidate) await revalidate();
                        const validationJob =
                            this.schedulerClient.generateValidation({
                                ...captureAgentConnectionTask(
                                    'validateProject',
                                    payload,
                                ),
                                projectUuid: payload.projectUuid,
                                context: 'dbt_refresh',
                                userUuid: payload.createdByUserUuid,
                                organizationUuid: payload.organizationUuid,
                            });
                        if (account) await validationJob;
                    }
                    // Don't wait for replaceCustomFields response
                    if (revalidate) await revalidate();
                    const replacementJob =
                        this.schedulerClient.replaceCustomFields({
                            ...captureAgentConnectionTask(
                                'replaceCustomFields',
                                payload,
                            ),
                            userUuid: payload.userUuid,
                            projectUuid: payload.projectUuid,
                            organizationUuid: payload.organizationUuid,
                        });
                    if (account) await replacementJob;
                } catch (e) {
                    await this.schedulerService.logSchedulerJob({
                        ...baseLog,
                        status: SchedulerJobStatus.ERROR,
                        details: {
                            userUuid: payload.userUuid,
                            error: getErrorMessage(e),
                            projectUuid: payload.projectUuid,
                            organizationUuid: payload.organizationUuid,
                            createdByUserUuid: payload.createdByUserUuid,
                        },
                    });
                    throw e;
                }
            },
        );
    }

    // Only the commercial worker can patch a dbt manifest, so this one always runs the full compile.
    protected async compileIncrementally(
        _user: SessionUser,
        _projectUuid: string,
        _jobUuid: string,
    ): Promise<IncrementalCompileResult | null> {
        return null;
    }

    // Files that could not be applied fail the step so the job details say why
    private async syncContentFromRepo(
        user: SessionUser,
        projectUuid: string,
    ): Promise<void> {
        const summary = await this.contentAsCodeWritebackService.pullFromGit(
            user,
            fromSession(user),
            projectUuid,
        );
        if (summary.failures.length > 0) {
            throw new Error(
                `Applied ${summary.charts} charts and ${summary.dashboards} dashboards from the repo; ${summary.failures.length} file(s) could not be applied: ${summary.failures
                    .map((failure) => `${failure.file}: ${failure.message}`)
                    .join('; ')}`,
            );
        }
    }

    protected materializePreAggregate(
        jobId: string,
        scheduledTime: Date,
        payload: MaterializePreAggregatePayload,
    ) {
        return this.runConnectionTask(
            payload,
            jobId,
            scheduledTime,
            'materializePreAggregate',
            async (account, revalidate) => {
                setSchedulerJobLogContext({ jobId });
                const baseLog: Pick<
                    SchedulerLog,
                    'task' | 'jobId' | 'scheduledTime'
                > = {
                    task: SCHEDULER_TASKS.MATERIALIZE_PRE_AGGREGATE,
                    jobId,
                    scheduledTime,
                };

                try {
                    if (!isPreAggregatesEnabled(this.lightdashConfig)) {
                        Logger.info(
                            `Skipping pre-aggregate materialization ${payload.preAggregateDefinitionUuid}: pre-aggregates are not enabled on this instance`,
                        );
                        return;
                    }
                    const materializationAccount =
                        account ??
                        (await this.userService.getAccountByUserUuid(
                            payload.userUuid,
                        ));

                    await this.schedulerService.logSchedulerJob({
                        ...baseLog,
                        details: {
                            createdByUserUuid: payload.userUuid,
                            organizationUuid: payload.organizationUuid,
                            projectUuid: payload.projectUuid,
                            preAggregateDefinitionUuid:
                                payload.preAggregateDefinitionUuid,
                            trigger: payload.trigger,
                        },
                        status: SchedulerJobStatus.STARTED,
                    });

                    if (revalidate) await revalidate();
                    const result =
                        await this.preAggregateMaterializationService.materializePreAggregate(
                            {
                                account: materializationAccount,
                                ...(revalidate
                                    ? { beforeEffect: revalidate }
                                    : {}),
                                projectUuid: payload.projectUuid,
                                preAggregateDefinitionUuid:
                                    payload.preAggregateDefinitionUuid,
                                trigger: payload.trigger,
                            },
                        );

                    await this.schedulerService.logSchedulerJob({
                        ...baseLog,
                        details: {
                            createdByUserUuid: payload.userUuid,
                            organizationUuid: payload.organizationUuid,
                            projectUuid: payload.projectUuid,
                            preAggregateDefinitionUuid:
                                payload.preAggregateDefinitionUuid,
                            trigger: payload.trigger,
                            materializationUuid: result.materializationUuid,
                            materializationStatus: result.status,
                            queryUuid: result.queryUuid,
                        },
                        status: SchedulerJobStatus.COMPLETED,
                    });
                } catch (error) {
                    if (
                        payload.trigger === 'cron' &&
                        error instanceof NotFoundError
                    ) {
                        await this.schedulerClient.deleteScheduledPreAggregateCronJobsForDefinition(
                            payload.preAggregateDefinitionUuid,
                        );
                    }

                    await this.schedulerService.logSchedulerJob({
                        ...baseLog,
                        details: {
                            createdByUserUuid: payload.userUuid,
                            organizationUuid: payload.organizationUuid,
                            projectUuid: payload.projectUuid,
                            preAggregateDefinitionUuid:
                                payload.preAggregateDefinitionUuid,
                            trigger: payload.trigger,
                            error: getErrorMessage(error),
                        },
                        status: SchedulerJobStatus.ERROR,
                    });

                    throw error;
                }
            },
        );
    }

    protected async generateDailyPreAggregateMaterializationJobs(
        currentDateStartOfDay: Date,
    ): Promise<void> {
        if (!isPreAggregatesEnabled(this.lightdashConfig)) {
            return;
        }
        const preAggregateSchedulerDetails =
            await this.preAggregateModel.getProjectSchedulerDetailsForPreAggregates();

        let totalScheduledJobs = 0;

        await Promise.all(
            preAggregateSchedulerDetails.map(async (definition) => {
                const { createdByUserUuid } = definition;
                if (!createdByUserUuid) {
                    return;
                }

                try {
                    const scheduledJobs =
                        await this.schedulerClient.schedulePreAggregateCronJobs(
                            [
                                {
                                    organizationUuid:
                                        definition.organizationUuid,
                                    projectUuid: definition.projectUuid,
                                    createdByUserUuid,
                                    preAggregateDefinitionUuid:
                                        definition.preAggregateDefinitionUuid,
                                    refreshCron: definition.refreshCron,
                                    schedulerTimezone:
                                        definition.schedulerTimezone ||
                                        TimeZone.UTC,
                                    preAggExploreName:
                                        definition.preAggExploreName,
                                },
                            ],
                            currentDateStartOfDay,
                            true,
                        );

                    scheduledJobs.forEach(({ jobId, runAt }) => {
                        totalScheduledJobs += 1;

                        Logger.info(
                            `Scheduled pre-aggregate cron materialization job ${jobId}`,
                            {
                                projectUuid: definition.projectUuid,
                                preAggregateDefinitionUuid:
                                    definition.preAggregateDefinitionUuid,
                                preAggregateExploreName:
                                    definition.preAggExploreName,
                                runAt,
                            },
                        );
                    });
                } catch (error) {
                    Logger.error(
                        `Failed scheduling pre-aggregate cron jobs for definition ${definition.preAggregateDefinitionUuid} in project ${definition.projectUuid}: ${getErrorMessage(
                            error,
                        )}`,
                    );
                }
            }),
        );

        Logger.info(
            `Scheduled ${totalScheduledJobs} pre-aggregate cron materialization job(s)`,
        );
    }

    protected validateProject(
        jobId: string,
        scheduledTime: Date,
        payload: ValidateProjectPayload,
    ) {
        return this.runConnectionTask(
            payload,
            jobId,
            scheduledTime,
            'validateProject',
            async (account, revalidate) => {
                await this.schedulerService.logSchedulerJob({
                    task: SCHEDULER_TASKS.VALIDATE_PROJECT,
                    jobId,
                    scheduledTime,
                    status: SchedulerJobStatus.STARTED,
                    details: {
                        projectUuid: payload.projectUuid,
                        organizationUuid: payload.organizationUuid,
                        createdByUserUuid: payload.userUuid,
                        onlyValidateExploresInArgs:
                            payload.onlyValidateExploresInArgs,
                    },
                });

                this.analytics.track({
                    event: 'validation.run',
                    userId: payload.userUuid,
                    properties: {
                        context: payload.context,
                        organizationId: payload.organizationUuid,
                        projectId: payload.projectUuid,
                    },
                });
                try {
                    const validationTargetsSet = new Set(
                        payload.validationTargets,
                    );
                    const errors =
                        await this.validationService.generateValidation(
                            payload.projectUuid,
                            payload.explores,
                            validationTargetsSet,
                            payload.onlyValidateExploresInArgs,
                        );

                    const contentIds = errors.map((validation) => {
                        if (isChartValidationError(validation))
                            return validation.chartUuid;
                        if (isDashboardValidationError(validation))
                            return validation.dashboardUuid;
                        if (isDataAppValidationError(validation))
                            return validation.appUuid;

                        return validation.name;
                    });

                    if (revalidate) await revalidate();
                    await this.validationService.storeValidation(
                        payload.projectUuid,
                        errors,
                        payload.explores ? jobId : undefined,
                    );

                    this.analytics.track({
                        event: 'validation.completed',
                        userId: payload.userUuid,
                        properties: {
                            context: payload.context,
                            organizationId: payload.organizationUuid,
                            projectId: payload.projectUuid,
                            numContentAffected: new Set(contentIds).size,
                            numErrorsDetected: errors.length,
                        },
                    });

                    await this.schedulerService.logSchedulerJob({
                        task: SCHEDULER_TASKS.VALIDATE_PROJECT,
                        jobId,
                        scheduledTime,
                        status: SchedulerJobStatus.COMPLETED,
                        details: {
                            projectUuid: payload.projectUuid,
                            organizationUuid: payload.organizationUuid,
                            createdByUserUuid: payload.userUuid,
                        },
                    });
                } catch (e) {
                    this.analytics.track({
                        event: 'validation.error',
                        userId: payload.userUuid,
                        properties: {
                            context: payload.context,
                            organizationId: payload.organizationUuid,
                            projectId: payload.projectUuid,
                            error: getErrorMessage(e),
                        },
                    });

                    await this.schedulerService.logSchedulerJob({
                        task: SCHEDULER_TASKS.VALIDATE_PROJECT,
                        jobId,
                        scheduledTime,
                        status: SchedulerJobStatus.ERROR,
                        details: {
                            error: getErrorMessage(e),
                            projectUuid: payload.projectUuid,
                            organizationUuid: payload.organizationUuid,
                            createdByUserUuid: payload.userUuid,
                        },
                    });
                    throw e;
                }
            },
        );
    }

    protected async logWrapper<TRecordValues = string>(
        baseLog: Pick<
            SchedulerLog,
            'task' | 'jobId' | 'scheduledTime' | 'details'
        >,
        func: () => Promise<Record<string, TRecordValues> | undefined>, // Returns extra details for the log
    ) {
        try {
            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                status: SchedulerJobStatus.STARTED,
            });

            const details = await func();

            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                details: { ...baseLog.details, ...details },
                status: SchedulerJobStatus.COMPLETED,
            });
        } catch (e) {
            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                status: SchedulerJobStatus.ERROR,
                details: {
                    ...baseLog.details,
                    error: getErrorMessage(e),
                    ...(e instanceof Error && 'data' in e && e?.data
                        ? e.data
                        : {}),
                },
            });
            Logger.error(`Error in scheduler task: ${e}`);
            throw e;
        }
    }

    protected async sqlRunner(
        jobId: string,
        scheduledTime: Date,
        payload: SqlRunnerPayload,
    ) {
        await this.logWrapper<string | VizColumn[]>(
            {
                task: SCHEDULER_TASKS.SQL_RUNNER,
                jobId,
                scheduledTime,
                details: {
                    createdByUserUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                },
            },
            async () => {
                const { fileUrl, columns } =
                    await this.projectService.streamSqlQueryIntoFile(payload);
                return { fileUrl, columns };
            },
        );
    }

    protected async uploadGsheetFromQuery(
        jobId: string,
        scheduledTime: Date,
        payload: UploadGsheetPayload,
    ) {
        setSchedulerJobLogContext({ jobId });
        const baseLog: Pick<SchedulerLog, 'task' | 'jobId' | 'scheduledTime'> =
            {
                task: SCHEDULER_TASKS.UPLOAD_GSHEET_FROM_QUERY,
                jobId,
                scheduledTime,
            };

        const analyticsProperties: DownloadCsv['properties'] = {
            jobId,
            userId: payload.userUuid,
            organizationId: payload.organizationUuid,
            projectId: payload.projectUuid,
            fileType: SchedulerFormat.GSHEETS,
        };

        let failureStage: 'query' | 'upload' = 'query';

        try {
            if (!this.googleDriveClient.isEnabled) {
                throw new Error(
                    'Unable to upload Google Sheet, Google Drive is not enabled',
                );
            }

            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                details: {
                    createdByUserUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                    progress: { phase: 'query', attempt: 1 },
                },
                status: SchedulerJobStatus.STARTED,
            });

            const account = await this.userService.getAccountByUserUuid(
                payload.userUuid,
            );
            this.analytics.trackAccount(account, {
                event: 'download_results.started',
                userId: payload.userUuid,
                properties: analyticsProperties,
            });

            if (payload.source === 'rows') {
                // Rows path has no query phase — go straight to upload.
                failureStage = 'upload';
                await this.uploadGsheetFromRowsInner(
                    payload,
                    baseLog,
                    analyticsProperties,
                    account,
                    jobId,
                );
            } else {
                await this.uploadGsheetFromMetricQueryInner(
                    payload,
                    baseLog,
                    analyticsProperties,
                    account,
                    jobId,
                    () => {
                        failureStage = 'upload';
                    },
                );
            }

            this.analytics.trackAccount(account, {
                event: 'download_results.completed',
                userId: account.user.id,
                properties: analyticsProperties,
            });
        } catch (e) {
            const userFacingError =
                failureStage === 'query'
                    ? "This export couldn't be completed because the query took too long or failed."
                    : "We couldn't write the results to Google Sheets.";

            await this.schedulerService.logSchedulerJob({
                ...baseLog,
                status: SchedulerJobStatus.ERROR,
                details: {
                    createdByUserUuid: payload.userUuid,
                    error: getErrorMessage(e),
                    userFacingError,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                },
            });

            this.analytics.track({
                event: 'download_results.error',
                userId: payload.userUuid,
                properties: analyticsProperties,
            });

            throw e;
        }
    }

    private async uploadResultsToGoogleSheet({
        jobId,
        refreshToken,
        spreadsheetId,
        rows,
        itemMap,
        pivotDetails,
        displayTimezone,
        payload,
    }: {
        jobId: string;
        refreshToken: string;
        spreadsheetId: string;
        rows: Record<string, unknown>[];
        itemMap: ItemsMap;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        displayTimezone: string | null;
        payload: UploadMetricGsheetPayload;
    }): Promise<void> {
        const onRetry = (attempt: number) =>
            this.schedulerService.updateGsheetExportProgress(jobId, {
                phase: 'upload',
                attempt,
            });

        if (payload.pivotConfig) {
            if (!pivotDetails) {
                throw new UnexpectedServerError(
                    'Cannot export pivoted results without SQL pivot details',
                );
            }
            // pivotResultsAsCsv expects a formatted ResultRow[] type, so we need to convert it first
            const formattedRows = formatRows(
                rows,
                itemMap,
                undefined,
                undefined,
                displayTimezone ?? undefined,
            );

            const pivotedResults = pivotResultsAsCsv({
                pivotConfig: payload.pivotConfig,
                rows: formattedRows,
                itemMap,
                customLabels: payload.customLabels,
                onlyRaw: true,
                pivotDetails,
                timezone: displayTimezone ?? undefined,
            });

            await retryTransientGoogleSheetsWrite(
                () =>
                    this.googleDriveClient.appendCsvToSheet(
                        refreshToken,
                        spreadsheetId,
                        pivotedResults,
                    ),
                onRetry,
            );
            return;
        }

        await retryTransientGoogleSheetsWrite(
            () =>
                this.googleDriveClient.appendToSheet(
                    refreshToken,
                    spreadsheetId,
                    rows,
                    itemMap,
                    payload.showTableNames,
                    undefined, // tabName
                    payload.columnOrder,
                    payload.customLabels,
                    payload.hiddenFields,
                    displayTimezone ?? undefined,
                ),
            onRetry,
        );
    }

    private async uploadGsheetFromMetricQueryInner(
        payload: UploadMetricGsheetPayload,
        baseLog: Pick<SchedulerLog, 'task' | 'jobId' | 'scheduledTime'>,
        analyticsProperties: DownloadCsv['properties'],
        account: AccountType,
        jobId: string,
        onQueryComplete: () => void,
    ) {
        const metricQuery: MetricQuery = {
            ...payload.metricQuery,
            exploreName: payload.exploreId,
        };

        let pivotConfiguration: PivotConfiguration | undefined;
        if (payload.pivotConfig) {
            const explore = await this.projectService.getExplore(
                account,
                payload.projectUuid,
                payload.exploreId,
            );
            const fields = getItemMap(
                explore,
                metricQuery.additionalMetrics,
                metricQuery.tableCalculations,
            );
            pivotConfiguration = derivePivotConfigurationFromPivotConfig(
                payload.pivotConfig,
                metricQuery,
                fields,
            );
        }

        const {
            rows,
            fields: itemMap,
            pivotDetails,
            displayTimezone,
        } = await this.asyncQueryService.executeMetricQueryAndGetResults(
            {
                account,
                projectUuid: payload.projectUuid,
                metricQuery,
                context: QueryExecutionContext.GSHEETS,
                pivotConfiguration,
                parameters: payload.parameters,
            },
            this.schedulerPollingOptions,
        );

        onQueryComplete();
        await this.schedulerService.updateGsheetExportProgress(jobId, {
            phase: 'upload',
            attempt: 1,
        });

        const refreshToken = await this.userService.getRefreshToken(
            payload.userUuid,
        );
        const { spreadsheetId, spreadsheetUrl } =
            await this.googleDriveClient.createNewSheet(
                refreshToken,
                payload.exploreId,
            );

        if (!spreadsheetId) {
            throw new Error('Unable to create new sheet');
        }

        await this.uploadResultsToGoogleSheet({
            jobId,
            refreshToken,
            spreadsheetId,
            rows,
            itemMap,
            pivotDetails,
            displayTimezone,
            payload,
        });

        const { csvCellsLimit } = await resolveOrganizationExportLimits(
            this.organizationSettingsModel,
            this.lightdashConfig.query,
            payload.organizationUuid,
        );
        const truncated = this.csvService.couldBeTruncated(rows, csvCellsLimit);

        await this.schedulerService.logSchedulerJob({
            ...baseLog,
            details: {
                fileUrl: spreadsheetUrl,
                createdByUserUuid: payload.userUuid,
                truncated,
                projectUuid: payload.projectUuid,
                organizationUuid: payload.organizationUuid,
            },
            status: SchedulerJobStatus.COMPLETED,
        });
    }

    private async uploadGsheetFromRowsInner(
        payload: UploadGsheetFromRowsPayload,
        baseLog: Pick<SchedulerLog, 'task' | 'jobId' | 'scheduledTime'>,
        analyticsProperties: DownloadCsv['properties'],
        account: AccountType,
        jobId: string,
    ) {
        // Rows path has no warehouse query step — we're already in the upload
        // phase from the outer wrapper's perspective. Report progress + retry
        // the Sheets write on transient errors, same as the metric-query path.
        await this.schedulerService.updateGsheetExportProgress(jobId, {
            phase: 'upload',
            attempt: 1,
        });

        const refreshToken = await this.userService.getRefreshToken(
            payload.userUuid,
        );
        const { spreadsheetId, spreadsheetUrl } =
            await this.googleDriveClient.createNewSheet(
                refreshToken,
                payload.title,
            );

        if (!spreadsheetId) {
            throw new Error('Unable to create new sheet');
        }

        const itemMap = buildItemMapFromColumns(payload.columns);
        const columnOrder = payload.columns.map((c) => c.key);
        const customLabels = Object.fromEntries(
            payload.columns
                .filter((c) => c.label)
                .map((c) => [c.key, c.label as string]),
        );

        await retryTransientGoogleSheetsWrite(
            () =>
                this.googleDriveClient.appendToSheet(
                    refreshToken,
                    spreadsheetId,
                    payload.rows,
                    itemMap,
                    false, // showTableNames — no table context for app-supplied rows
                    undefined, // tabName
                    columnOrder,
                    customLabels,
                    [], // hiddenFields
                    undefined, // timezone
                ),
            (attempt) =>
                this.schedulerService.updateGsheetExportProgress(jobId, {
                    phase: 'upload',
                    attempt,
                }),
        );

        await this.schedulerService.logSchedulerJob({
            ...baseLog,
            details: {
                fileUrl: spreadsheetUrl,
                createdByUserUuid: payload.userUuid,
                truncated: false,
                projectUuid: payload.projectUuid,
                organizationUuid: payload.organizationUuid,
            },
            status: SchedulerJobStatus.COMPLETED,
        });
    }

    protected async sendEmailNotification(
        jobId: string,
        payload: EmailNotificationPayload,
    ) {
        const notification =
            payload.agentWork === undefined
                ? payload
                : await this.checkSummaryBeforeSend(payload);
        const {
            schedulerUuid,
            schedulerEmailTargetUuid,
            recipient,
            scheduledTime,
            scheduler,
        } = notification;

        setSchedulerJobLogContext({
            jobId,
            schedulerUuid,
            schedulerName: scheduler.name,
            savedSqlUuid: scheduler.savedSqlUuid,
        });

        this.analytics.track({
            event: 'scheduler_notification_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: notification.userUuid,
            properties: {
                jobId,
                organizationId: notification.organizationUuid,
                projectId: notification.projectUuid,
                schedulerId: schedulerUuid,
                schedulerTargetId: schedulerEmailTargetUuid,
                groupId: notification.jobGroup,
                type: 'email',
                sendNow: schedulerUuid === undefined,
                isThresholdAlert: scheduler.thresholds !== undefined,
            },
        });

        let status: 'sent' | 'failed' = 'failed';
        try {
            const {
                format,
                savedChartUuid,
                dashboardUuid,
                appUuid,
                name,
                thresholds,
                includeLinks,
                plainTextEmail,
            } = scheduler;

            // Email-only: strips the branded template in favour of a text body.
            const plainText = plainTextEmail
                ? {
                      cadence: scheduler.cron
                          ? getCronCadence(scheduler.cron)
                          : undefined,
                  }
                : undefined;

            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_EMAIL_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
                scheduledTime,
                target: recipient,
                targetType: 'email',
                status: SchedulerJobStatus.STARTED,
            });

            // Backwards compatibility for old scheduled deliveries
            const emailExpiration = await this.getDeliveryExpirationSeconds(
                notification.organizationUuid,
                'email',
            );
            const notificationPageData =
                notification.page ??
                (await this.getNotificationPageWithAudit(
                    notification,
                    scheduler,
                    jobId,
                    true, // maxAttempts 1 — always the final attempt
                    emailExpiration,
                ));

            const {
                url,
                details,
                pageType,
                imageUrl,
                imageS3Key,
                csvUrl,
                csvUrls,
                pdfFile,
                pdfPageCount,
                failures,
                notices,
            } = notificationPageData;

            const imageBuffer =
                this.lightdashConfig.smtp?.inlineImageCid === true
                    ? await this.getImageBufferFromStorage(imageS3Key)
                    : undefined;

            const schedulerUrl = appendUuidQueryParam(
                url,
                'scheduler_uuid',
                schedulerUuid ?? getSourceSchedulerUuid(scheduler),
            );

            const defaultSchedulerTimezone =
                await this.schedulerService.getSchedulerDefaultTimezone(
                    schedulerUuid,
                );

            // Email whitelabelling: send from the org's verified domain when
            // enabled, otherwise fall back to the Lightdash identity (with the
            // customer address as reply-to while setup is in progress).
            const senderIdentity =
                await this.emailWhitelabelService.resolveSenderIdentity(
                    notification.organizationUuid,
                );

            if (thresholds !== undefined && thresholds.length > 0) {
                // We assume the threshold is possitive , so we don't need to get results here
                if (imageUrl === undefined) {
                    throw new Error('Missing image URL');
                }
                if (scheduler.message) {
                    throw new Error(
                        'Message not supported on threshold alerts',
                    );
                }
                // Reuse message from imageNotification for threshold information
                const thresholdMessageList = thresholds.map(
                    (threshold) =>
                        `- **${friendlyName(
                            threshold.fieldId,
                        )}** ${operatorActionValue(
                            threshold.operator,
                            threshold.value,
                            '**',
                        )}`,
                );
                const thresholdMessage = `Your results for the chart **${
                    details.name
                }** triggered the following alerts:\n${thresholdMessageList.join(
                    '\n',
                )}`;
                await this.emailClient.sendImageNotificationEmail(
                    recipient,
                    `Lightdash Data Alert`,
                    name,
                    details.description || '',
                    thresholdMessage,
                    new Date().toLocaleDateString('en-GB'),
                    `Delivered files expire after ${Math.ceil(emailExpiration / 86400)} days`,
                    imageUrl,
                    url,
                    schedulerUrl,
                    includeLinks,
                    pdfFile?.fileName,
                    undefined, // expiration days
                    'This is a data alert sent by Lightdash',
                    imageBuffer,
                    senderIdentity,
                    plainText,
                );
            } else if (
                format === SchedulerFormat.IMAGE ||
                format === SchedulerFormat.PDF
            ) {
                if (
                    format === SchedulerFormat.IMAGE &&
                    imageUrl === undefined
                ) {
                    throw new Error('Missing image URL');
                }
                if (format === SchedulerFormat.PDF && !pdfFile) {
                    throw new Error('Missing PDF file');
                }
                await this.emailClient.sendImageNotificationEmail(
                    recipient,
                    name,
                    details.name,
                    details.description || '',
                    scheduler.message,
                    new Date().toLocaleDateString('en-GB'),
                    getHumanReadableCronExpression(
                        scheduler.cron,
                        scheduler.timezone || defaultSchedulerTimezone,
                    ),
                    imageUrl,
                    url,
                    schedulerUrl,
                    includeLinks,
                    pdfFile?.fileName,
                    Math.ceil(emailExpiration / 86400),
                    undefined, // deliveryType
                    format === SchedulerFormat.IMAGE ? imageBuffer : undefined,
                    senderIdentity,
                    plainText,
                    !!appUuid && format === SchedulerFormat.IMAGE,
                );
            } else if (savedChartUuid) {
                if (csvUrl === undefined) {
                    throw new Error('Missing CSV URL');
                }
                const csvOptions = SchedulerTask.getCsvOptions(scheduler);
                await this.emailClient.sendChartCsvNotificationEmail(
                    recipient,
                    name,
                    details.name,
                    details.description || '',
                    scheduler.message,
                    new Date().toLocaleDateString('en-GB'),
                    getHumanReadableCronExpression(
                        scheduler.cron,
                        scheduler.timezone || defaultSchedulerTimezone,
                    ),
                    csvUrl,
                    url,
                    schedulerUrl,
                    includeLinks,
                    Math.ceil(emailExpiration / 86400),
                    csvOptions?.asAttachment,
                    format,
                    senderIdentity,
                    plainText,
                );
            } else if (dashboardUuid || appUuid) {
                if (csvUrls === undefined) {
                    throw new Error('Missing CSV URLS');
                }
                const csvOptions = SchedulerTask.getCsvOptions(scheduler);

                await this.emailClient.sendDashboardCsvNotificationEmail(
                    recipient,
                    name,
                    details.name,
                    details.description || '',
                    scheduler.message,
                    new Date().toLocaleDateString('en-GB'),
                    getHumanReadableCronExpression(
                        scheduler.cron,
                        scheduler.timezone || defaultSchedulerTimezone,
                    ),
                    csvUrls,
                    url,
                    schedulerUrl,
                    includeLinks,
                    Math.ceil(emailExpiration / 86400),
                    csvOptions?.asAttachment,
                    format,
                    failures,
                    notices,
                    senderIdentity,
                    !!appUuid,
                    plainText,
                );
            } else {
                throw new Error('Not implemented');
            }

            status = 'sent';
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: schedulerEmailTargetUuid,
                    groupId: notification.jobGroup,
                    type: 'email',
                    format,
                    withPdf: pdfFile !== undefined,
                    pdfPageCount: pdfFile ? pdfPageCount : undefined,
                    ...getSchedulerResourceTypeAndId(scheduler),
                    sendNow: schedulerUuid === undefined,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_EMAIL_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
                scheduledTime,
                target: recipient,
                targetType: 'email',
                status: SchedulerJobStatus.COMPLETED,
            });
        } catch (e) {
            this.analytics.track({
                event: 'scheduler_notification_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    error: `${e}`,
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: schedulerEmailTargetUuid,
                    groupId: notification.jobGroup,
                    type: 'email',
                    sendNow: schedulerUuid === undefined,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_EMAIL_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'email',
                status: SchedulerJobStatus.ERROR,
                details: {
                    error: getErrorMessage(e),
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
                target: recipient,
            });

            throw e; // Cascade error to it can be retried by graphile
        } finally {
            logDeliveryTargetOutcome({
                schedulerUuid: schedulerUuid ?? deliveryAuditUuid(scheduler),
                jobId,
                target: { recipient },
                status,
            });
        }
    }

    // eslint-disable-next-line consistent-return -- we throw in the default case. tsc doesn't like it.
    static evaluateThreshold(
        thresholds: ThresholdOptions[],
        results: Record<string, AnyType>[],
    ): {
        met: boolean;
        fieldId: string | null;
        operator: ThresholdOperator | null;
        thresholdValue: number | null;
        rowCount: number;
        evaluatedRawValue: AnyType;
        evaluatedParsedValue: number | null;
        previousRawValue?: AnyType;
        previousParsedValue?: number | null;
    } {
        const rowCount = results.length;

        if (thresholds.length < 1 || rowCount < 1) {
            return {
                met: false,
                fieldId: thresholds[0]?.fieldId ?? null,
                operator: thresholds[0]?.operator ?? null,
                thresholdValue: thresholds[0]?.value ?? null,
                rowCount,
                evaluatedRawValue: undefined,
                evaluatedParsedValue: null,
            };
        }

        const { fieldId, operator, value: thresholdValue } = thresholds[0];

        const getRawAndParsed = (resultIdx: number) => {
            if (resultIdx >= results.length) {
                throw new NotEnoughResults(
                    `Threshold alert error: Expected at least ${resultIdx} rows, but only ${results.length} row(s) were returned.`,
                );
            }

            const result = results[resultIdx];

            if (!(fieldId in result)) {
                // This error will disable the scheduler
                throw new FieldReferenceError(
                    `Threshold alert error: Tried to reference field with unknown id: ${fieldId}`,
                );
            }
            return {
                raw: result[fieldId],
                parsed: parseFloat(result[fieldId]),
            };
        };

        const latest = getRawAndParsed(0);
        const evaluatedRawValue = latest.raw;
        const evaluatedParsedValue = latest.parsed;

        switch (operator) {
            case ThresholdOperator.GREATER_THAN:
                return {
                    met: evaluatedParsedValue > thresholdValue,
                    fieldId,
                    operator,
                    thresholdValue,
                    rowCount,
                    evaluatedRawValue,
                    evaluatedParsedValue,
                };

            case ThresholdOperator.LESS_THAN:
                return {
                    met: evaluatedParsedValue < thresholdValue,
                    fieldId,
                    operator,
                    thresholdValue,
                    rowCount,
                    evaluatedRawValue,
                    evaluatedParsedValue,
                };

            case ThresholdOperator.INCREASED_BY:
            case ThresholdOperator.DECREASED_BY:
                if (rowCount < 2) {
                    throw new NotEnoughResults(
                        `Threshold alert error: Increase/decrease comparison requires at least two rows, but only ${rowCount} row(s) were returned.`,
                    );
                }
                const previous = getRawAndParsed(1);
                const percentage =
                    operator === ThresholdOperator.INCREASED_BY
                        ? ((evaluatedParsedValue - previous.parsed) /
                              previous.parsed) *
                          100
                        : ((previous.parsed - evaluatedParsedValue) /
                              previous.parsed) *
                          100;
                return {
                    met: percentage > thresholdValue,
                    fieldId,
                    operator,
                    thresholdValue,
                    rowCount,
                    evaluatedRawValue,
                    evaluatedParsedValue,
                    previousRawValue: previous.raw,
                    previousParsedValue: previous.parsed,
                };

            default:
                return assertUnreachable(
                    operator,
                    `Unknown threshold alert operator: ${operator}`,
                );
        }
    }

    static isPositiveThresholdAlert(
        thresholds: ThresholdOptions[],
        results: Record<string, AnyType>[],
    ): boolean {
        return SchedulerTask.evaluateThreshold(thresholds, results).met;
    }

    protected async uploadGsheets(
        jobId: string,
        notification: GsheetsNotificationPayload,
        isFinalAttempt = false,
    ) {
        const {
            schedulerUuid,
            cronScheduledAt,
            jobGroup = jobId,
        } = notification;
        const scheduledTime = cronScheduledAt
            ? new Date(cronScheduledAt)
            : notification.scheduledTime;

        setSchedulerJobLogContext({
            jobId,
            schedulerUuid,
        });

        this.analytics.track({
            event: 'scheduler_notification_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: notification.userUuid,
            properties: {
                jobId,
                organizationId: notification.organizationUuid,
                projectId: notification.projectUuid,
                schedulerId: schedulerUuid,
                schedulerTargetId: undefined,
                groupId: jobGroup,
                type: 'gsheets',
                sendNow: schedulerUuid === undefined,
            },
        });
        let sessionUser: SessionUser | undefined;
        let account: AccountType | undefined;
        let scheduler: SendNowScheduler | undefined;
        let sheetsOptions: SchedulerGsheetsOptions | undefined;
        let status: 'sent' | 'failed' | 'skipped' = 'failed';
        let rowCount: number | undefined;

        let deliveryUrl = appendUuidQueryParam(
            `${this.lightdashConfig.siteUrl}/generalSettings/projectManagement/${notification.projectUuid}/scheduledDeliveries?tab=scheduled-deliveries`,
            'schedulerUuid',
            schedulerUuid,
        );
        try {
            scheduler =
                notification.scheduler !== undefined
                    ? notification.scheduler
                    : await this.schedulerService.schedulerModel.getSchedulerAndTargets(
                          notification.schedulerUuid,
                      );
            sheetsOptions = isSchedulerGsheetsOptions(scheduler.options)
                ? scheduler.options
                : undefined;
            if (!this.googleDriveClient.isEnabled) {
                throw new MissingConfigError(
                    'Unable to upload Google Sheet from scheduler, Google Drive is not enabled',
                );
            }
            const updateFrequency = notification.scheduler
                ? 'One-time sync'
                : getHumanReadableCronExpression(
                      scheduler.cron,
                      scheduler.timezone ||
                          (await this.schedulerService.getSchedulerDefaultTimezone(
                              schedulerUuid,
                          )),
                  );
            const invalidateCache = scheduler.useCachedResults !== true;

            const {
                format,
                savedChartUuid,
                dashboardUuid,
                appUuid,
                thresholds,
            } = scheduler;

            const gdriveId = sheetsOptions?.gdriveId;
            if (gdriveId === undefined) {
                throw new Error('Missing gdriveId');
            }

            const tabName = sheetsOptions?.tabName;
            const showFilters = sheetsOptions?.showFilters === true;

            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.UPLOAD_GSHEETS,
                schedulerUuid,
                jobId,
                jobGroup,
                scheduledTime,
                target: gdriveId,
                targetType: 'gsheets',
                status: SchedulerJobStatus.STARTED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });
            sessionUser = await this.userService.getSessionByUserUuid(
                scheduler.createdBy,
            );
            account = await this.userService.getAccountByUserUuid(
                scheduler.createdBy,
            );

            if (format !== SchedulerFormat.GSHEETS) {
                throw new UnexpectedServerError(
                    `Unable to process format ${format} on sendGdriveNotification`,
                );
            } else if (savedChartUuid) {
                const chart =
                    await this.schedulerService.savedChartModel.get(
                        savedChartUuid,
                    );
                deliveryUrl = appendUuidQueryParam(
                    `${this.lightdashConfig.siteUrl}/projects/${chart.projectUuid}/saved/${savedChartUuid}/view?isSync=true`,
                    'scheduler_uuid',
                    schedulerUuid,
                );

                const shouldPivot =
                    isTableChartConfig(chart.chartConfig.config) &&
                    !!getPivotConfig(chart);
                const chartSchedulerFilters = isChartScheduler(scheduler)
                    ? scheduler.filters
                    : undefined;

                const {
                    rows,
                    fields: itemMap,
                    pivotDetails,
                    displayTimezone,
                } = await this.asyncQueryService.executeSavedChartQueryAndGetResults(
                    {
                        account,
                        projectUuid: chart.projectUuid,
                        chartUuid: savedChartUuid,
                        invalidateCache,
                        context:
                            QueryExecutionContext.SCHEDULED_GSHEETS_DASHBOARD,
                        pivotResults: shouldPivot,
                        schedulerFilters: chartSchedulerFilters,
                        parameters: isChartScheduler(scheduler)
                            ? scheduler.parameters
                            : undefined,
                    },
                    this.schedulerPollingOptions,
                );

                if (thresholds !== undefined && thresholds.length > 0) {
                    throw new UnexpectedServerError(
                        'Thresholds not implemented for google sheets',
                    );
                }
                const showTableNames = isTableChartConfig(
                    chart.chartConfig.config,
                )
                    ? (chart.chartConfig.config.showTableNames ?? false)
                    : true;
                const customLabels = getCustomLabelsFromTableConfig(
                    chart.chartConfig.config,
                );

                const refreshToken = await this.userService.getRefreshToken(
                    scheduler.createdBy,
                );

                const reportUrl = appendUuidQueryParam(
                    `${this.lightdashConfig.siteUrl}/projects/${chart.projectUuid}/saved/${chart.uuid}/view?isSync=true`,
                    'scheduler_uuid',
                    schedulerUuid,
                );
                const pivotConfig = getPivotConfig(chart);
                const filterSummaryRows = showFilters
                    ? buildGoogleSheetsFilterSummaryRows(
                          chartSchedulerFilters
                              ? applyChartFilterOverrides(
                                    chart.metricQuery.filters,
                                    chartSchedulerFilters,
                                )
                              : chart.metricQuery.filters,
                          itemMap,
                      )
                    : [];
                rowCount = rows.length;
                if (
                    pivotConfig &&
                    pivotDetails &&
                    isTableChartConfig(chart.chartConfig.config)
                ) {
                    // pivotResultsAsCsv expects a formatted ResultRow[] type, so we need to convert it first
                    const formattedRows = formatRows(
                        rows,
                        itemMap,
                        undefined,
                        undefined,
                        displayTimezone ?? undefined,
                    );

                    const pivotedResults = pivotResultsAsCsv({
                        pivotConfig,
                        rows: formattedRows,
                        itemMap,
                        customLabels,
                        onlyRaw: true,
                        pivotDetails,
                        timezone: displayTimezone ?? undefined,
                    });
                    await this.googleDriveClient.appendCsvToSheet(
                        refreshToken,
                        gdriveId,
                        [...filterSummaryRows, ...pivotedResults],
                        tabName,
                    );
                } else {
                    await this.googleDriveClient.appendToSheet(
                        refreshToken,
                        gdriveId,
                        rows,
                        itemMap,
                        showTableNames,
                        tabName,
                        chart.tableConfig.columnOrder,
                        customLabels,
                        getHiddenTableFields(chart.chartConfig),
                        displayTimezone ?? undefined,
                        filterSummaryRows,
                    );
                }
                // Only after the data is in: a failed run must not show a
                // new "Time of last sync".
                await writeGsheetsMetadataAfterData(() =>
                    this.googleDriveClient.uploadMetadata(
                        refreshToken,
                        gdriveId,
                        updateFrequency,
                        undefined,
                        reportUrl,
                    ),
                );
            } else if (dashboardUuid) {
                const dashboard = await this.dashboardService.getByIdOrSlug(
                    sessionUser,
                    dashboardUuid,
                );
                deliveryUrl = appendUuidQueryParam(
                    `${this.lightdashConfig.siteUrl}/projects/${dashboard.projectUuid}/dashboards/${dashboardUuid}/view?isSync=true`,
                    'scheduler_uuid',
                    schedulerUuid,
                );

                const chartTiles = dashboard.tiles
                    .filter(isDashboardChartTileType)
                    .filter((tile) => tile.properties.savedChartUuid);

                const refreshToken = await this.userService.getRefreshToken(
                    scheduler.createdBy,
                );

                const chartNames = chartTiles.reduce<Record<string, string>>(
                    (acc, tile) => {
                        const chartUuid = tile.properties.savedChartUuid!;
                        return {
                            ...acc,
                            [chartUuid]:
                                tile.properties.title ||
                                tile.properties.chartName ||
                                chartUuid,
                        };
                    },
                    {},
                );

                Logger.debug(
                    `Uploading dashboard with ${chartTiles.length} charts to Google Sheets`,
                );

                // Extract dashboard filters and apply scheduler filter overrides
                const dashboardFilters = dashboard.filters;
                const schedulerFilters = isDashboardScheduler(scheduler)
                    ? scheduler.filters
                    : undefined;

                if (schedulerFilters) {
                    dashboardFilters.dimensions = applyDimensionOverrides(
                        dashboard.filters,
                        schedulerFilters,
                    );
                }

                const schedulerParameters = isDashboardScheduler(scheduler)
                    ? scheduler.parameters
                    : undefined;
                const dashboardParameters: ParametersValuesMap = {
                    ...getDashboardParametersValuesMap(dashboard),
                    ...schedulerParameters,
                };
                const parameterControlValues = isDashboardScheduler(scheduler)
                    ? scheduler.parameterControlValues
                    : undefined;
                const parameterControls = getDeliveryParameterControls({
                    config: dashboard.config,
                    parameterControlValues,
                });

                const userParameterNames =
                    parameterControls === null
                        ? []
                        : (
                              await this.projectService.projectParametersModel.find(
                                  dashboard.projectUuid,
                              )
                          ).map(({ name }) => name);

                // We want to process all charts in sequence, so we don't load all chart results in memory
                await chartTiles
                    .reduce(async (promise, tile) => {
                        await promise;
                        const chartUuid = tile.properties.savedChartUuid!;
                        const chart =
                            await this.schedulerService.savedChartModel.get(
                                chartUuid,
                            );
                        const shouldPivotChart =
                            isTableChartConfig(chart.chartConfig.config) &&
                            !!getPivotConfig(chart);

                        const {
                            rows,
                            fields: itemMap,
                            pivotDetails,
                            displayTimezone,
                        } = await this.asyncQueryService.executeDashboardChartQueryAndGetResults(
                            {
                                account: account!,
                                projectUuid: dashboard.projectUuid,
                                tileUuid: tile.uuid,
                                chartUuid,
                                dashboardUuid,
                                dashboardFilters,
                                dashboardSorts: [],
                                invalidateCache,
                                context:
                                    QueryExecutionContext.SCHEDULED_GSHEETS_DASHBOARD,
                                pivotResults: shouldPivotChart,
                                parameters:
                                    parameterControls === null
                                        ? dashboardParameters
                                        : getDashboardTileParameterLayer({
                                              parameterControls,
                                              dashboardParameters:
                                                  dashboard.parameters,
                                              tileUuid: tile.uuid,
                                              chartSavedValues: {},
                                              requestParameters:
                                                  schedulerParameters,
                                              userParameterNames,
                                              pickedControlIds: Object.keys(
                                                  parameterControlValues ?? {},
                                              ),
                                          }).dashboardValues,
                            },
                            this.schedulerPollingOptions,
                        );
                        const showTableNames = isTableChartConfig(
                            chart.chartConfig.config,
                        )
                            ? (chart.chartConfig.config.showTableNames ?? false)
                            : true;
                        const customLabels = getCustomLabelsFromTableConfig(
                            chart.chartConfig.config,
                        );

                        const chartTabName =
                            await this.googleDriveClient.createNewTab(
                                refreshToken,
                                gdriveId,
                                chartNames[chartUuid] || chartUuid,
                            );
                        const pivotConfig = getPivotConfig(chart);
                        if (
                            pivotConfig &&
                            pivotDetails &&
                            isTableChartConfig(chart.chartConfig.config)
                        ) {
                            // pivotResultsAsCsv expects a formatted ResultRow[] type, so we need to convert it first
                            const formattedRows = formatRows(
                                rows,
                                itemMap,
                                undefined,
                                undefined,
                                displayTimezone ?? undefined,
                            );

                            const pivotedResults = pivotResultsAsCsv({
                                pivotConfig,
                                rows: formattedRows,
                                itemMap,
                                customLabels,
                                onlyRaw: true,
                                pivotDetails,
                                timezone: displayTimezone ?? undefined,
                            });

                            await writeGsheetsTabUnlessSuperseded(
                                () =>
                                    this.googleDriveClient.appendCsvToSheet(
                                        refreshToken,
                                        gdriveId,
                                        pivotedResults,
                                        chartTabName,
                                    ),
                                chartTabName,
                            );
                        } else {
                            await writeGsheetsTabUnlessSuperseded(
                                () =>
                                    this.googleDriveClient.appendToSheet(
                                        refreshToken,
                                        gdriveId,
                                        rows,
                                        itemMap,
                                        showTableNames,
                                        chartTabName,
                                        chart.tableConfig.columnOrder,
                                        customLabels,
                                        getHiddenTableFields(chart.chartConfig),
                                        displayTimezone ?? undefined,
                                    ),
                                chartTabName,
                            );
                        }
                    }, Promise.resolve())
                    .catch((error) => {
                        Logger.debug('Error processing charts:', error);
                        throw error;
                    });
                await writeGsheetsMetadataAfterData(() =>
                    this.googleDriveClient.uploadMetadata(
                        refreshToken,
                        gdriveId,
                        updateFrequency,
                        Object.values(chartNames),
                    ),
                );
            } else if (scheduler.savedSqlUuid) {
                const sqlChart =
                    await this.asyncQueryService.savedSqlModel.getByUuid(
                        scheduler.savedSqlUuid,
                        {},
                    );
                deliveryUrl = appendUuidQueryParam(
                    `${this.lightdashConfig.siteUrl}/projects/${sqlChart.project.projectUuid}/sql-runner/${sqlChart.slug}?isSync=true`,
                    'scheduler_uuid',
                    schedulerUuid,
                );

                const refreshToken = await this.userService.getRefreshToken(
                    scheduler.createdBy,
                );

                // Execute the SQL chart query using the chart's visualization config
                // This produces the same pivoted/aggregated results that the chart shows
                const { rows } =
                    await this.asyncQueryService.executeSqlChartQueryAndGetResults(
                        {
                            account,
                            projectUuid: sqlChart.project.projectUuid,
                            savedSqlUuid: scheduler.savedSqlUuid,
                            invalidateCache,
                            context:
                                QueryExecutionContext.SCHEDULED_GSHEETS_SQL_CHART,
                        },
                        this.schedulerPollingOptions,
                    );

                // Preserve numeric and boolean cell types for Sheets' RAW writes.
                rowCount = rows.length;
                const columnNames = rows.length > 0 ? Object.keys(rows[0]) : [];
                const headerRow = columnNames;
                const dataRows = rows.map((row) =>
                    columnNames.map((col) => {
                        const value = row[col];
                        if (value === null || value === undefined) return '';
                        if (value instanceof Date) return value.toISOString();
                        if (
                            typeof value === 'number' ||
                            typeof value === 'boolean'
                        ) {
                            return value;
                        }
                        return String(value);
                    }),
                );
                const csvData = [headerRow, ...dataRows];

                await this.googleDriveClient.appendCsvToSheet(
                    refreshToken,
                    gdriveId,
                    csvData,
                    tabName,
                );
                await writeGsheetsMetadataAfterData(() =>
                    this.googleDriveClient.uploadMetadata(
                        refreshToken,
                        gdriveId,
                        updateFrequency,
                        undefined,
                        deliveryUrl,
                    ),
                );
            } else if (appUuid) {
                const { url: appUrl, projectUuid: appProjectUuid } =
                    await this.getChartOrDashboard(
                        null,
                        null,
                        schedulerUuid,
                        QueryExecutionContext.SCHEDULED_DELIVERY,
                        null,
                        appUuid,
                    );
                deliveryUrl = appendUuidQueryParam(
                    `${appUrl}?isSync=true`,
                    'scheduler_uuid',
                    schedulerUuid,
                );

                const refreshToken = await this.userService.getRefreshToken(
                    scheduler.createdBy,
                );

                // Capture once, same as the CSV/XLSX app branch — a second
                // render could tag a different query set than the tabs we
                // build from this one.
                const appCaptureManifest = await this.captureAppDeliveryQueries(
                    scheduler,
                    jobId,
                );
                const sortedCapturedItems = [...appCaptureManifest.items].sort(
                    (a, b) => a.order - b.order,
                );

                // A capture error is a runtime query failure, not a missing
                // widget — same as a dashboard tile whose query throws. gsheets
                // has no partial-failure channel to report it silently, so it
                // must fail the whole sync (matching the dashboard branch's
                // reduce().catch(rethrow)), not skip the tab and stay quiet.
                const errorItems = sortedCapturedItems.filter(
                    (
                        item,
                    ): item is Extract<CapturedQuery, { status: 'error' }> =>
                        item.status === 'error',
                );
                if (errorItems.length > 0) {
                    throw new Error(
                        `App delivery render failed for: ${errorItems
                            .map((item) => sanitizeText(item.label))
                            .join(', ')}`,
                    );
                }

                const readyItems = sortedCapturedItems.filter(
                    (
                        item,
                    ): item is Extract<CapturedQuery, { status: 'ready' }> =>
                        item.status === 'ready',
                );
                if (readyItems.length === 0) {
                    throw new Error(
                        'App delivery render captured no successful queries',
                    );
                }

                // Overflow queries are silently dropped at capture time (see
                // MAX_DELIVERY_QUERIES) — gsheets has no partial-failure
                // channel to surface that, so a dropped query would
                // otherwise be missing a tab forever with nothing to say why.
                if (appCaptureManifest.overflowCount > 0) {
                    throw new Error(
                        `App delivery render dropped ${
                            appCaptureManifest.overflowCount
                        } ${
                            appCaptureManifest.overflowCount === 1
                                ? 'query'
                                : 'queries'
                        } from capture (limit ${MAX_DELIVERY_QUERIES})`,
                    );
                }

                // A duplicate label's tab suffix must not depend on this
                // run's item order/cardinality — positional numbering (like
                // the CSV path's dedupeArtifactFilename) would let "Revenue
                // (2)" silently point at a different query on a later run
                // when items are added/removed/reordered. Deriving the
                // suffix from the item's own stable captureKey instead keeps
                // a duplicate label's tab identity fixed run over run.
                // Unique labels this run keep the plain sanitized name.
                // (Duplicate-count changes across runs: see captureKeyTabSuffix.)
                const sanitizedLabelCounts = new Map<string, number>();
                readyItems.forEach((item) => {
                    const sanitizedLabel = item.label.replaceAll(':', '.');
                    sanitizedLabelCounts.set(
                        sanitizedLabel,
                        (sanitizedLabelCounts.get(sanitizedLabel) ?? 0) + 1,
                    );
                });
                const tabNameForReadyItem = (
                    item: (typeof readyItems)[number],
                ) => {
                    const sanitizedLabel = item.label.replaceAll(':', '.');
                    const isDuplicateLabel =
                        (sanitizedLabelCounts.get(sanitizedLabel) ?? 0) > 1;
                    return isDuplicateLabel
                        ? `${sanitizedLabel} (${captureKeyTabSuffix(
                              item.captureKey,
                          )})`
                        : sanitizedLabel;
                };
                // The metadata tab must list what was actually written, not
                // the raw labels — a label gets sanitized and possibly
                // suffixed before it becomes a real tab name.
                const readyItemTabNames = readyItems.map((item) =>
                    tabNameForReadyItem(item),
                );

                // Write-quota invariant (Sheets API: 60 write requests per
                // user per minute — developers.google.com/sheets/api/limits).
                // Each ready item costs GSHEETS_WRITES_PER_APP_ITEM (3)
                // writes below when it fits in one write request (see the
                // constant) — plus a fixed 3 writes for this one-off
                // metadata tab.
                // writes(N) = 3N + 3 scales past the quota well within
                // MAX_DELIVERY_QUERIES (50 -> 153 writes), so a manifest of
                // any size up to that cap is proactively paced (below) to
                // keep the SUSTAINED rate at/under
                // GSHEETS_WRITES_PER_MINUTE_BUDGET — this isn't just an
                // observed ceiling, pacing plus the quota-bridging retry
                // schedule enforce it. retryTransientGoogleSheetsWrite still
                // absorbs any transient 429/500 that gets through with
                // bounded backoff before the task's own retry/notify-and-
                // disable path takes over.
                const plannedWrites =
                    GSHEETS_WRITES_PER_APP_ITEM * readyItems.length + 3;
                const pacingDelayMs =
                    plannedWrites > GSHEETS_WRITES_PER_MINUTE_BUDGET
                        ? computeGsheetsPacingDelayMs(
                              GSHEETS_WRITES_PER_APP_ITEM,
                          )
                        : 0;

                Logger.debug(
                    `Uploading app with ${readyItems.length} queries to Google Sheets`,
                );

                // We want to process all queries in sequence, so we don't load all query results in memory
                await processSequentiallyWithPacing(
                    readyItems,
                    pacingDelayMs,
                    async (item) => {
                        const { rows, fields, displayTimezone, metricQuery } =
                            await this.asyncQueryService.getRawAsyncQueryResults(
                                {
                                    account: account!,
                                    projectUuid: appProjectUuid,
                                    queryUuid: item.queryUuid,
                                },
                            );

                        const itemTabName = tabNameForReadyItem(item);
                        const columnNames =
                            rows.length > 0 ? Object.keys(rows[0]) : [];
                        const dataRows = rows.map((row) =>
                            columnNames.map((col) =>
                                GoogleDriveClient.formatCell(
                                    row[col],
                                    fields[col],
                                    displayTimezone ?? undefined,
                                ),
                            ),
                        );
                        const filterSummaryRows = showFilters
                            ? buildGoogleSheetsFilterSummaryRows(
                                  metricQuery?.filters,
                                  fields,
                              )
                            : [];

                        // appendCsvToSheet creates the tab itself when given
                        // a tabName — itemTabName is already fully
                        // sanitized+deduped, so a separate explicit
                        // createNewTab call first (like the dashboard
                        // branch's chartTabName pattern) would just be a
                        // second identical write request against the quota
                        // budget above for no benefit.
                        await writeGsheetsTabUnlessSuperseded(
                            () =>
                                retryTransientGoogleSheetsWrite(
                                    () =>
                                        this.googleDriveClient.appendCsvToSheet(
                                            refreshToken,
                                            gdriveId,
                                            [
                                                ...filterSummaryRows,
                                                columnNames,
                                                ...dataRows,
                                            ],
                                            itemTabName,
                                        ),
                                    undefined,
                                    GSHEET_UPLOAD_QUOTA_BRIDGE_SCHEDULE_MS,
                                ),
                            itemTabName,
                        );
                    },
                ).catch((error) => {
                    Logger.debug('Error processing app queries:', error);
                    throw error;
                });
                await writeGsheetsMetadataAfterData(() =>
                    retryTransientGoogleSheetsWrite(
                        () =>
                            this.googleDriveClient.uploadMetadata(
                                refreshToken,
                                gdriveId,
                                updateFrequency,
                                readyItemTabNames,
                                deliveryUrl,
                            ),
                        undefined,
                        GSHEET_UPLOAD_QUOTA_BRIDGE_SCHEDULE_MS,
                    ),
                );
            } else {
                throw new UnexpectedServerError('Not implemented');
            }

            status = 'sent';
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: undefined,
                    groupId: jobGroup,
                    type: 'gsheets',
                    format,
                    ...getSchedulerResourceTypeAndId(scheduler),
                    sendNow: schedulerUuid === undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.UPLOAD_GSHEETS,
                schedulerUuid,
                jobId,
                jobGroup,
                scheduledTime,
                target: gdriveId,
                targetType: 'gsheets',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    ...(cronScheduledAt && { terminalScheduledRun: true }),
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });
        } catch (e) {
            if (e instanceof GoogleSheetsSupersededError) {
                status = 'skipped';
                // A newer run of this sync writes the tab. This run did not
                // complete, but it is not a failure: no retry, no email, and
                // the sync stays on.
                Logger.info(
                    `Google Sheets sync ${schedulerUuid} job ${jobId} superseded: ${e.message}`,
                );
                await this.schedulerService.logSchedulerJob({
                    task: SCHEDULER_TASKS.UPLOAD_GSHEETS,
                    schedulerUuid,
                    jobId,
                    jobGroup,
                    scheduledTime,
                    targetType: 'gsheets',
                    status: SchedulerJobStatus.ERROR,
                    details: {
                        error: e.message,
                        superseded: true,
                        ...(cronScheduledAt && { terminalScheduledRun: true }),
                        projectUuid: notification.projectUuid,
                        organizationUuid: notification.organizationUuid,
                        createdByUserUuid: notification.userUuid,
                    },
                });
                return;
            }
            this.analytics.track({
                event: 'scheduler_notification_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    error: `${e}`,
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: undefined,
                    groupId: jobGroup,
                    type: 'gsheets',
                    sendNow: schedulerUuid === undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.UPLOAD_GSHEETS,
                schedulerUuid,
                jobId,
                jobGroup,
                scheduledTime,
                targetType: 'gsheets',
                status: SchedulerJobStatus.ERROR,
                details: {
                    error: getErrorMessage(e),
                    ...(cronScheduledAt &&
                        isFinalAttempt && { terminalScheduledRun: true }),
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });

            // Notify/disable is the worker's job (it knows the attempt count);
            // here we just report the failure with the context it needs.
            throw new SchedulerDeliveryError({
                cause: e,
                createdByUserUuid:
                    scheduler?.createdBy ?? notification.userUuid,
                notification: {
                    organizationUuid: account?.organization?.organizationUuid,
                    recipientEmail: account?.user.email,
                    schedulerName: scheduler?.name ?? 'Unknown',
                    deliveryUrl,
                },
            });
        } finally {
            if (scheduler && sheetsOptions?.gdriveId !== undefined) {
                logDeliveryTargetOutcome({
                    schedulerUuid:
                        schedulerUuid ?? deliveryAuditUuid(scheduler),
                    jobId,
                    target: sheetsOptions,
                    status,
                    ...(status === 'sent' && { rowCount }),
                });
            }
        }
    }

    protected async notifyGsheetsDeliveryFailure(
        err: SchedulerDeliveryError,
        jobId: string,
    ): Promise<void> {
        const { notification } = err;
        const isNonRetryable = err.policy.type === 'pauseImmediately';
        const { organizationUuid, recipientEmail, schedulerName, deliveryUrl } =
            notification;

        if (this.slackClient.isEnabled && organizationUuid) {
            await this.slackClient.postMessageToNotificationChannel({
                organizationUuid,
                text: `Error uploading Google Sheets: ${schedulerName}`,
                blocks: getNotificationChannelErrorBlocks(
                    schedulerName,
                    err.cause,
                    deliveryUrl,
                    'Google Sync',
                    isNonRetryable,
                ),
            });
        }

        try {
            if (recipientEmail) {
                await this.emailClient.sendGoogleSheetsErrorNotificationEmail(
                    recipientEmail,
                    schedulerName,
                    deliveryUrl,
                    getErrorMessage(err.cause),
                    isNonRetryable,
                    jobId,
                );
            }
        } catch (emailError) {
            Logger.error(
                `Failed to send Google Sheets failure email: ${emailError}`,
            );
        }
    }

    protected async disableGsheetsScheduler(
        schedulerUuid: string,
        createdByUserUuid: string,
        disableReason: string,
        context: Pick<
            GsheetsNotificationPayload,
            'organizationUuid' | 'projectUuid' | 'cronScheduledAt'
        >,
    ): Promise<void> {
        if (context.cronScheduledAt) {
            await this.schedulerService.schedulerModel.pauseScheduledSheetsForError(
                {
                    schedulerUuid,
                    ownerUuid: createdByUserUuid,
                    projectUuid: context.projectUuid,
                    organizationUuid: context.organizationUuid,
                    scheduledTime: new Date(context.cronScheduledAt),
                    reason: disableReason,
                },
            );
            return;
        }
        const sessionUser =
            await this.userService.getSessionByUserUuid(createdByUserUuid);
        await this.schedulerService.setSchedulerEnabled(
            sessionUser,
            schedulerUuid,
            false,
            disableReason,
        );
    }

    protected async logScheduledTarget(
        format: SchedulerFormat,
        target: CreateSchedulerTarget | undefined,
        targetJobId: string,
        schedulerUuid: string | undefined,
        jobId: string,
        scheduledTime: Date,
        details: {
            projectUuid: string;
            organizationUuid: string;
            createdByUserUuid: string;
        },
    ) {
        if (format === SchedulerFormat.GSHEETS) {
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.UPLOAD_GSHEETS,
                target: undefined,
                targetType: 'gsheets',
                jobId: targetJobId,
                schedulerUuid,
                jobGroup: jobId,
                scheduledTime,
                status: SchedulerJobStatus.SCHEDULED,
                details,
            });
            return;
        }
        if (target === undefined) {
            Logger.error(`Missing target for scheduler format ${format}`);
            return;
        }
        const getTargetDetails = (): Pick<
            CreateSchedulerLog,
            'task' | 'target' | 'targetType'
        > => {
            if (isCreateSchedulerSlackTarget(target)) {
                return {
                    task: SCHEDULER_TASKS.SEND_SLACK_NOTIFICATION,
                    target: target.channel,
                    targetType: 'slack',
                };
            }

            if (isCreateSchedulerMsTeamsTarget(target)) {
                return {
                    task: SCHEDULER_TASKS.SEND_MSTEAMS_NOTIFICATION,
                    target: target.webhook,
                    targetType: 'msteams',
                };
            }
            if (isCreateSchedulerGoogleChatTarget(target)) {
                return {
                    task: SCHEDULER_TASKS.SEND_GOOGLE_CHAT_NOTIFICATION,
                    target: target.googleChatWebhook,
                    targetType: 'googlechat',
                };
            }
            return {
                task: SCHEDULER_TASKS.SEND_EMAIL_NOTIFICATION,
                target: target.recipient,
                targetType: 'email',
            };
        };
        const { task, target: jobTarget, targetType } = getTargetDetails();

        await this.schedulerService.logSchedulerJob({
            task,
            target: jobTarget,
            targetType,
            jobId: targetJobId,
            schedulerUuid,
            jobGroup: jobId,
            scheduledTime,
            status: SchedulerJobStatus.SCHEDULED,
            details,
        });
    }

    protected async handleScheduledDelivery(
        jobId: string,
        scheduledTime: Date,
        schedulerPayload: ScheduledDeliveryPayload,
        isFinalAttempt: boolean,
        jobCreatedAt: Date = scheduledTime,
    ) {
        const schedulerUuid = getSchedulerUuid(schedulerPayload);
        const isInlineScheduler = isCreateScheduler(schedulerPayload);

        const persistedOrInlineScheduler:
            | SchedulerAndTargets
            | SendNowScheduler = isInlineScheduler
            ? schedulerPayload
            : await this.schedulerService.schedulerModel.getSchedulerAndTargets(
                  schedulerPayload.schedulerUuid,
              );

        const schedulerOwnerUuid = persistedOrInlineScheduler.createdBy;
        const executionUserUuid = isInlineScheduler
            ? undefined
            : schedulerPayload.executionUserUuid;
        const userUuid = executionUserUuid ?? schedulerOwnerUuid;
        const scheduler = executionUserUuid
            ? {
                  ...persistedOrInlineScheduler,
                  createdBy: userUuid,
              }
            : persistedOrInlineScheduler;
        const useCachedResults = scheduler.useCachedResults === true;

        const logSkippedTargets = () => {
            for (const target of deliveryTargets(scheduler)) {
                logDeliveryTargetOutcome({
                    schedulerUuid: deliveryAuditUuid(scheduler),
                    jobId,
                    target,
                    status: 'skipped',
                });
            }
        };

        if (!scheduler.enabled) {
            logSkippedTargets();
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                schedulerUuid,
                jobId,
                jobGroup: jobId,
                scheduledTime,
                status: SchedulerJobStatus.ERROR,
                details: {
                    error: `Scheduler is disabled, skipping scheduled delivery.`,
                    projectUuid: schedulerPayload.projectUuid,
                    organizationUuid: schedulerPayload.organizationUuid,
                    createdByUserUuid: schedulerPayload.userUuid,
                },
            });
            return;
        }

        const {
            savedChartUuid,
            dashboardUuid,
            thresholds,
            notificationFrequency,
            targets,
        } = scheduler;

        // If the scheduler is not a gsheets and has no targets, we skip the delivery
        if (
            scheduler.format !== SchedulerFormat.GSHEETS &&
            targets.length === 0
        ) {
            let reportMissingTargets = true;
            if (!isInlineScheduler) {
                if (thresholds?.length) {
                    const owner =
                        await this.userService.getSessionByUserUuid(
                            schedulerOwnerUuid,
                        );
                    await this.schedulerService.setSchedulerEnabled(
                        owner,
                        schedulerPayload.schedulerUuid,
                        false,
                        'The delivery has no recipients or destinations.',
                    );
                } else {
                    reportMissingTargets =
                        await this.schedulerService.schedulerModel.pauseDeliveryWithoutTargets(
                            schedulerPayload.schedulerUuid,
                            schedulerPayload.cronScheduledAt
                                ? new Date(schedulerPayload.cronScheduledAt)
                                : jobCreatedAt,
                            undefined,
                            {
                                actorUserUuid: null,
                                organizationUuid:
                                    schedulerPayload.organizationUuid,
                                projectUuid: schedulerPayload.projectUuid,
                            },
                        );
                }
            }

            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                schedulerUuid,
                jobId,
                jobGroup: jobId,
                scheduledTime,
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    partialFailures: reportMissingTargets
                        ? [
                              {
                                  type: PartialFailureType.MISSING_TARGETS,
                              },
                          ]
                        : [],
                    projectUuid: schedulerPayload.projectUuid,
                    organizationUuid: schedulerPayload.organizationUuid,
                    createdByUserUuid: schedulerPayload.userUuid,
                },
            });
            return;
        }

        const sessionUser =
            await this.userService.getSessionByUserUuid(userUuid);
        // The daily generation already leaves these out; this covers a job
        // queued before the user was deactivated or the account expired.
        if (!(await this.userService.canRunJobsAs(sessionUser))) {
            logSkippedTargets();
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                schedulerUuid,
                jobId,
                jobGroup: jobId,
                scheduledTime,
                status: SchedulerJobStatus.ERROR,
                details: {
                    error: `The delivery's user is deactivated or its service account has expired, skipping scheduled delivery.`,
                    projectUuid: schedulerPayload.projectUuid,
                    organizationUuid: schedulerPayload.organizationUuid,
                    createdByUserUuid: schedulerPayload.userUuid,
                },
            });
            return;
        }
        const account = await this.userService.getAccountByUserUuid(userUuid);

        this.analytics.track({
            event: 'scheduler_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: schedulerPayload.userUuid,
            properties: {
                jobId,
                organizationId: schedulerPayload.organizationUuid,
                projectId: schedulerPayload.projectUuid,
                schedulerId: schedulerUuid,
                groupId: jobId,
                sendNow: schedulerUuid === undefined,
                isThresholdAlert: scheduler.thresholds !== undefined,
                useCachedResults,
            },
        });
        await this.schedulerService.logSchedulerJob({
            task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
            schedulerUuid,
            jobId,
            jobGroup: jobId,
            scheduledTime,
            status: SchedulerJobStatus.STARTED,
            details: {
                projectUuid: schedulerPayload.projectUuid,
                organizationUuid: schedulerPayload.organizationUuid,
                createdByUserUuid: schedulerPayload.userUuid,
            },
        });

        const traceProperties = {
            organizationUuid: schedulerPayload.organizationUuid,
            projectUuid: schedulerPayload.projectUuid,
            userUuid: schedulerPayload.userUuid,
        };

        const chartFilterOverrides = isChartScheduler(scheduler)
            ? scheduler.filters
            : undefined;
        const chartParameterOverrides = isChartScheduler(scheduler)
            ? scheduler.parameters
            : undefined;

        try {
            if (thresholds !== undefined && thresholds.length > 0) {
                // TODO add multiple AND conditions
                if (savedChartUuid) {
                    // We are fetching here the results before getting image or CSV
                    const { queryUuid, rows } =
                        await this.asyncQueryService.executeSavedChartQueryAndGetResults(
                            {
                                account,
                                projectUuid: schedulerPayload.projectUuid,
                                chartUuid: savedChartUuid,
                                context: QueryExecutionContext.SCHEDULED_CHART,
                                schedulerFilters: chartFilterOverrides,
                                parameters: chartParameterOverrides,
                            },
                            this.schedulerPollingOptions,
                        );

                    const evaluation = SchedulerTask.evaluateThreshold(
                        thresholds,
                        rows,
                    );
                    const firstRow: Record<string, AnyType> | undefined =
                        rows[0];
                    const dimensionFieldIds = firstRow
                        ? Object.keys(firstRow).filter(
                              (k) => k !== evaluation.fieldId,
                          )
                        : [];
                    const firstRowDimensions = firstRow
                        ? Object.fromEntries(
                              Object.entries(firstRow).filter(
                                  ([k]) => k !== evaluation.fieldId,
                              ),
                          )
                        : {};
                    Logger.info('scheduler.threshold_evaluated', {
                        schedulerUuid,
                        jobId,
                        savedChartUuid,
                        queryUuid,
                        fieldId: evaluation.fieldId,
                        operator: evaluation.operator,
                        thresholdValue: evaluation.thresholdValue,
                        rowCount: evaluation.rowCount,
                        evaluatedRawValue: evaluation.evaluatedRawValue,
                        evaluatedParsedValue: evaluation.evaluatedParsedValue,
                        previousRawValue: evaluation.previousRawValue,
                        previousParsedValue: evaluation.previousParsedValue,
                        dimensionFieldIds,
                        firstRowDimensions,
                        result: evaluation.met
                            ? ThresholdStatus.MET
                            : ThresholdStatus.NOT_MET,
                    });

                    if (evaluation.met) {
                        // If the delivery frequency is once, we disable the scheduler.
                        // It will get sent once this time.
                        if (
                            notificationFrequency ===
                                NotificationFrequency.ONCE &&
                            schedulerUuid
                        ) {
                            console.debug(
                                'Alert is set to ONCE, disabling scheduler after delivery',
                            );
                            await this.schedulerService.setSchedulerEnabled(
                                sessionUser,
                                schedulerUuid,
                                false,
                            );
                        }
                        console.debug(
                            'Positive threshold alert, continue with notification',
                        );
                    } else {
                        console.debug(
                            'Negative threshold alert, skipping notification',
                        );
                        logSkippedTargets();
                        await this.schedulerService.logSchedulerJob({
                            task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                            schedulerUuid,
                            jobId,
                            jobGroup: jobId,
                            scheduledTime,
                            status: SchedulerJobStatus.COMPLETED,
                            details: {
                                projectUuid: schedulerPayload.projectUuid,
                                organizationUuid:
                                    schedulerPayload.organizationUuid,
                                createdByUserUuid: schedulerPayload.userUuid,
                                thresholdStatus: ThresholdStatus.NOT_MET,
                                thresholdFieldId: evaluation.fieldId,
                                thresholdOperator: evaluation.operator,
                                thresholdValue: evaluation.thresholdValue,
                                evaluatedParsedValue:
                                    evaluation.evaluatedParsedValue,
                                rowCount: evaluation.rowCount,
                            },
                        });
                        this.analytics.track({
                            event: 'scheduler_job.completed',
                            anonymousId: LightdashAnalytics.anonymousId,
                            userId: schedulerPayload.userUuid,
                            properties: {
                                jobId,
                                organizationId:
                                    schedulerPayload.organizationUuid,
                                projectId: schedulerPayload.projectUuid,
                                schedulerId: schedulerUuid,
                                groupId: jobId,
                                isThresholdAlert: true,
                                thresholdStatus: ThresholdStatus.NOT_MET,
                                useCachedResults,
                            },
                        });
                        return;
                    }
                } else if (dashboardUuid) {
                    throw new Error(
                        'Threshold alert not implemented for dashboards',
                    );
                }
            }

            let page: NotificationPayloadBase['page'] | undefined;
            let deliveryQueries: SchedulerDeliveryQuery[] | undefined;
            let appCaptureManifest: DeliveryCaptureManifest | undefined;
            let perChannelPages:
                | {
                      email?: NotificationPayloadBase['page'];
                      slack?: NotificationPayloadBase['page'];
                      msteams?: NotificationPayloadBase['page'];
                      googlechat?: NotificationPayloadBase['page'];
                  }
                | undefined;

            if (scheduler.format === SchedulerFormat.GSHEETS) {
                page = undefined;
            } else {
                // Effective per-channel expiry (org override → org base → env
                // channel → env base), resolved per channel so a delivery can
                // last longer on, say, Slack than email.
                const [
                    emailExpiration,
                    slackExpiration,
                    msTeamsExpiration,
                    googleChatExpiration,
                ] = await Promise.all([
                    this.getDeliveryExpirationSeconds(
                        schedulerPayload.organizationUuid,
                        'email',
                    ),
                    this.getDeliveryExpirationSeconds(
                        schedulerPayload.organizationUuid,
                        'slack',
                    ),
                    this.getDeliveryExpirationSeconds(
                        schedulerPayload.organizationUuid,
                        'msteams',
                    ),
                    this.getDeliveryExpirationSeconds(
                        schedulerPayload.organizationUuid,
                        'googlechat',
                    ),
                ]);

                const hasEmail = targets.some(
                    (t) =>
                        !isCreateSchedulerSlackTarget(t) &&
                        !isCreateSchedulerMsTeamsTarget(t) &&
                        !isCreateSchedulerGoogleChatTarget(t),
                );
                const hasSlack = targets.some(isCreateSchedulerSlackTarget);
                const hasMsTeams = targets.some(isCreateSchedulerMsTeamsTarget);
                const hasGoogleChat = targets.some(
                    isCreateSchedulerGoogleChatTarget,
                );

                const expirationToChannels = new Map<
                    number,
                    Set<'email' | 'slack' | 'msteams' | 'googlechat'>
                >();
                const addToMap = (
                    expiration: number,
                    channel: 'email' | 'slack' | 'msteams' | 'googlechat',
                ) => {
                    const existing = expirationToChannels.get(expiration);
                    if (existing) {
                        existing.add(channel);
                    } else {
                        expirationToChannels.set(
                            expiration,
                            new Set([channel]),
                        );
                    }
                };
                if (hasEmail) addToMap(emailExpiration, 'email');
                if (hasSlack) addToMap(slackExpiration, 'slack');
                if (hasMsTeams) addToMap(msTeamsExpiration, 'msteams');
                if (hasGoogleChat) addToMap(googleChatExpiration, 'googlechat');

                // Captured once: the fan-out builds a page per distinct expiry,
                // and a second render would hand recipients different data.
                appCaptureManifest =
                    isAppCreateScheduler(scheduler) &&
                    (scheduler.format === SchedulerFormat.CSV ||
                        scheduler.format === SchedulerFormat.XLSX)
                        ? await this.captureAppDeliveryQueries(scheduler, jobId)
                        : undefined;

                const pageByChannel = await Array.from(
                    expirationToChannels.entries(),
                ).reduce(
                    async (accPromise, [expiration, channels]) => {
                        const acc = await accPromise;
                        // deliveryQueries is stripped so it never gets
                        // serialised into the notification job payloads; it
                        // only feeds the AI augmentation below.
                        const {
                            deliveryQueries: pageDeliveryQueries,
                            ...channelPage
                        } = await this.getNotificationPageWithAudit(
                            schedulerPayload,
                            scheduler,
                            jobId,
                            isFinalAttempt,
                            expiration,
                            undefined,
                            appCaptureManifest,
                        );
                        deliveryQueries ??= pageDeliveryQueries;
                        for (const channel of channels) {
                            acc[channel] = channelPage;
                        }
                        return acc;
                    },
                    Promise.resolve(
                        {} as Record<string, NotificationPayloadBase['page']>,
                    ),
                );

                perChannelPages = pageByChannel;
                page =
                    pageByChannel.email ??
                    pageByChannel.slack ??
                    pageByChannel.msteams ??
                    pageByChannel.googlechat;
            }

            // Generate the AI report (if this delivery is augmented) as the
            // creator and use it as the message. Runs after the page render so
            // the summary is never staler than the attachment. A failure
            // degrades to a partial failure — appended to the page(s) so
            // recipients see it in-channel — and the delivery still ships with
            // the stored message. GSHEETS carries no message so it is skipped,
            // and the threshold gate has already run so unmet alerts never pay
            // for it.
            let deliveryScheduler = scheduler;
            let aiSummaryDelivery: SchedulerAiSummaryDelivery | undefined;
            const aiPartialFailures: PartialFailure[] = [];
            if (
                this.schedulerAiAugmentation &&
                scheduler.format !== SchedulerFormat.GSHEETS
            ) {
                try {
                    const aiMessage =
                        await this.schedulerAiAugmentation.runForDelivery({
                            scheduler,
                            createdBy: userUuid,
                            deliveryQueries,
                        });
                    if (aiMessage !== null) {
                        deliveryScheduler = {
                            ...scheduler,
                            message: aiMessage.message,
                        };
                        if (aiMessage.agentWork) {
                            aiSummaryDelivery = {
                                agentWork: aiMessage.agentWork,
                                aiSummaryOriginalMessage:
                                    scheduler.message ?? null,
                            };
                        }
                    }
                } catch (e) {
                    Logger.error(
                        `AI augmentation failed for scheduler ${schedulerUuid}: ${getErrorMessage(
                            e,
                        )}`,
                    );
                    aiPartialFailures.push({
                        type: PartialFailureType.AI_AUGMENTATION,
                        error: getErrorMessage(e),
                    });
                }
            }
            if (aiPartialFailures.length > 0) {
                // Channels can share a page object (same expiration); the map
                // keeps that sharing so each page is augmented exactly once.
                const augmentedPages = new Map<
                    NotificationPayloadBase['page'],
                    NotificationPayloadBase['page']
                >();
                const withAiFailures = (
                    channelPage: NotificationPayloadBase['page'] | undefined,
                ): NotificationPayloadBase['page'] | undefined => {
                    if (!channelPage) return channelPage;
                    const existing = augmentedPages.get(channelPage);
                    if (existing) return existing;
                    const augmented = {
                        ...channelPage,
                        failures: [
                            ...(channelPage.failures ?? []),
                            ...aiPartialFailures,
                        ],
                    };
                    augmentedPages.set(channelPage, augmented);
                    return augmented;
                };
                page = withAiFailures(page);
                if (perChannelPages) {
                    perChannelPages = {
                        email: withAiFailures(perChannelPages.email),
                        slack: withAiFailures(perChannelPages.slack),
                        msteams: withAiFailures(perChannelPages.msteams),
                        googlechat: withAiFailures(perChannelPages.googlechat),
                    };
                }
            }

            const scheduledJobs =
                await this.schedulerClient.generateJobsForSchedulerTargets(
                    scheduledTime,
                    deliveryScheduler,
                    page,
                    jobId,
                    traceProperties,
                    perChannelPages,
                    aiSummaryDelivery,
                    !isInlineScheduler
                        ? schedulerPayload.cronScheduledAt
                        : undefined,
                    {
                        sendNow:
                            isInlineScheduler ||
                            executionUserUuid !== undefined,
                        createdBy: schedulerOwnerUuid,
                    },
                );

            // The notification jobs are now queued: nothing below may
            // rethrow, or the retry budget (maxAttempts > 1) would re-run the
            // whole body and queue a SECOND set of them — duplicate sends.
            // A partial enqueue inside generateJobsForSchedulerTargets remains
            // a narrow pre-existing window, shared with dashboard image jobs.
            try {
                // Create scheduled jobs for targets
                await Promise.all(
                    scheduledJobs.map(({ target, jobId: targetJobId }) => {
                        if (!target) {
                            return Promise.resolve();
                        }

                        return this.logScheduledTarget(
                            scheduler.format,
                            target,
                            targetJobId,
                            schedulerUuid,
                            jobId,
                            scheduledTime,
                            {
                                projectUuid: schedulerPayload.projectUuid,
                                organizationUuid:
                                    schedulerPayload.organizationUuid,
                                createdByUserUuid: schedulerPayload.userUuid,
                            },
                        );
                    }),
                );

                // Page render failures; any AI-augmentation failure was already
                // appended to the page above.
                const partialFailures = page?.failures ?? [];

                // Recipients are still told which charts failed, but a run
                // that delivered no content is a failed run, not a partial one.
                const countFailedCharts = (
                    channelPage: NotificationPayloadBase['page'],
                ) =>
                    (channelPage.failures ?? []).filter(
                        (failure) =>
                            failure.type ===
                                PartialFailureType.DASHBOARD_CHART ||
                            failure.type ===
                                PartialFailureType.DASHBOARD_SQL_CHART ||
                            failure.type ===
                                PartialFailureType.DASHBOARD_COMPOSER_CHART,
                    ).length;
                // Channels with different link expirations export separately,
                // so one can deliver files while another delivers none.
                const exportedPages = [
                    ...new Set(
                        [page, ...Object.values(perChannelPages ?? {})].filter(
                            (channelPage) => channelPage !== undefined,
                        ),
                    ),
                ];
                const nothingDelivered =
                    exportedPages.length > 0 &&
                    exportedPages.every(
                        (channelPage) =>
                            countFailedCharts(channelPage) > 0 &&
                            channelPage.csvUrls?.length === 0,
                    );
                const failedChartCount = page ? countFailedCharts(page) : 0;

                await this.schedulerService.logSchedulerJob({
                    task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                    schedulerUuid,
                    jobId,
                    jobGroup: jobId,
                    scheduledTime,
                    status: nothingDelivered
                        ? SchedulerJobStatus.ERROR
                        : SchedulerJobStatus.COMPLETED,
                    details: {
                        projectUuid: schedulerPayload.projectUuid,
                        organizationUuid: schedulerPayload.organizationUuid,
                        createdByUserUuid: schedulerPayload.userUuid,
                        ...(partialFailures.length > 0 && { partialFailures }),
                        ...(nothingDelivered && {
                            error:
                                failedChartCount === 1
                                    ? 'The only chart in this delivery failed'
                                    : `All ${failedChartCount} charts in this delivery failed`,
                        }),
                    },
                });

                // App deliveries: how much of the captured render actually shipped.
                const appQueryFailures = (
                    stage: 'render' | 'download' | 'rerun',
                ) =>
                    partialFailures.filter(
                        (failure) =>
                            failure.type === PartialFailureType.APP_QUERY &&
                            failure.stage === stage,
                    ).length;
                const appDeliveryProperties = appCaptureManifest
                    ? {
                          capturedQueryCount: appCaptureManifest.items.length,
                          deliveredFileCount: page?.csvUrls?.length ?? 0,
                          renderFailureCount: appQueryFailures('render'),
                          downloadFailureCount: appQueryFailures('download'),
                          rerunFailureCount: appQueryFailures('rerun'),
                          noticeCount: page?.notices?.length ?? 0,
                          captureOverflow: appCaptureManifest.overflowCount > 0,
                      }
                    : {};

                this.analytics.track({
                    event: 'scheduler_job.completed',
                    anonymousId: LightdashAnalytics.anonymousId,
                    userId: schedulerPayload.userUuid,
                    properties: {
                        jobId,
                        organizationId: schedulerPayload.organizationUuid,
                        projectId: schedulerPayload.projectUuid,
                        schedulerId: schedulerUuid,
                        groupId: jobId,
                        isThresholdAlert: scheduler.thresholds !== undefined,
                        hasPartialFailures:
                            partialFailures && partialFailures.length > 0,
                        partialFailuresCount: partialFailures?.length ?? 0,
                        useCachedResults,
                        ...appDeliveryProperties,
                    },
                });
            } catch (tailError) {
                Logger.error(
                    `Scheduled delivery ${jobId} was delivered but its completion bookkeeping failed: ${getErrorMessage(
                        tailError,
                    )}`,
                );
            }
        } catch (e) {
            this.analytics.track({
                event: 'scheduler_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: schedulerPayload.userUuid,
                properties: {
                    jobId,
                    organizationId: schedulerPayload.organizationUuid,
                    projectId: schedulerPayload.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: jobId,
                    error: `${e}`,
                    useCachedResults,
                },
            });
            const translatedSlackError = translateSlackError(e);
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                schedulerUuid,
                jobId,
                jobGroup: jobId,
                scheduledTime,
                status: SchedulerJobStatus.ERROR,
                details: {
                    error: translatedSlackError?.error ?? getErrorMessage(e),
                    ...(translatedSlackError && {
                        slackErrorCode: translatedSlackError.slackErrorCode,
                    }),
                    projectUuid: schedulerPayload.projectUuid,
                    organizationUuid: schedulerPayload.organizationUuid,
                    createdByUserUuid: schedulerPayload.userUuid,
                },
            });

            const policy = getDeliveryErrorPolicy('preparation', e);
            const pausesSheets =
                !!schedulerUuid &&
                scheduler.format === SchedulerFormat.GSHEETS &&
                policy.type === 'pauseImmediately';
            // The Sheets pause queues the owner notification in the same transaction.
            try {
                const user =
                    await this.userService.getSessionByUserUuid(
                        schedulerOwnerUuid,
                    );
                if (!pausesSheets && user.email) {
                    const schedulerUrl =
                        scheduler.savedChartUuid || scheduler.dashboardUuid
                            ? appendUuidQueryParam(
                                  `${this.lightdashConfig.siteUrl}/projects/${
                                      schedulerPayload.projectUuid
                                  }/${
                                      scheduler.savedChartUuid
                                          ? 'saved'
                                          : 'dashboards'
                                  }/${
                                      scheduler.savedChartUuid ||
                                      scheduler.dashboardUuid
                                  }/view`,
                                  'scheduler_uuid',
                                  schedulerUuid,
                              )
                            : this.lightdashConfig.siteUrl;

                    await this.emailClient.sendScheduledDeliveryFailureEmail(
                        user.email,
                        scheduler.name,
                        schedulerUrl,
                        translatedSlackError?.error ?? getErrorMessage(e),
                        jobId,
                    );
                }
            } catch (emailError) {
                Logger.error(
                    `Failed to send scheduled delivery failure email: ${emailError}`,
                );
                // Don't throw - we still want to handle the original error
            }

            // Notify recipients of failure (project-level setting)
            try {
                const projectSettings =
                    await this.projectService.getSchedulerSettingsForWorker(
                        schedulerPayload.projectUuid,
                    );

                if (projectSettings.schedulerFailureNotifyRecipients) {
                    let contactSentence: string | null = null;
                    if (projectSettings.schedulerFailureIncludeContact) {
                        if (projectSettings.schedulerFailureContactOverride) {
                            contactSentence =
                                projectSettings.schedulerFailureContactOverride;
                        } else {
                            try {
                                const owner =
                                    await this.userService.getSessionByUserUuid(
                                        schedulerOwnerUuid,
                                    );
                                const ownerName =
                                    `${owner.firstName} ${owner.lastName}`.trim();
                                const ownerContact = owner.email
                                    ? `${ownerName} (${owner.email})`
                                    : ownerName;
                                contactSentence = `You can also reach out to ${ownerContact} for details.`;
                            } catch (ownerError) {
                                // Owner may have been deleted; fall back to no
                                // contact line rather than failing the whole
                                // recipient notification fan-out.
                                Logger.warn(
                                    `Could not fetch owner info for scheduler ${schedulerUuid}: ${ownerError}`,
                                );
                            }
                        }
                    }

                    const contentName: string | null =
                        'savedChartName' in scheduler
                            ? (scheduler.savedChartName ??
                              scheduler.dashboardName ??
                              scheduler.savedSqlName ??
                              null)
                            : null;

                    await Promise.all(
                        targets.map(async (target) => {
                            try {
                                if (isCreateSchedulerSlackTarget(target)) {
                                    if (!this.slackClient.isEnabled) return;
                                    const blocks =
                                        getDeliveryFailureRecipientBlocks(
                                            contentName,
                                            contactSentence,
                                        );
                                    await this.slackClient.postMessage({
                                        organizationUuid:
                                            schedulerPayload.organizationUuid,
                                        text: contentName
                                            ? `Scheduled delivery for "${contentName}" failed to run`
                                            : 'A scheduled delivery failed to run',
                                        channel: target.channel,
                                        blocks,
                                    });
                                } else if (
                                    isCreateSchedulerMsTeamsTarget(target)
                                ) {
                                    await this.msTeamsClient.postDeliveryFailureNotificationToRecipient(
                                        {
                                            webhookUrl: target.webhook,
                                            contentName,
                                            contactSentence,
                                        },
                                    );
                                } else if (
                                    isCreateSchedulerGoogleChatTarget(target)
                                ) {
                                    await this.googleChatClient.postDeliveryFailureNotificationToRecipient(
                                        {
                                            webhookUrl:
                                                target.googleChatWebhook,
                                            contentName,
                                            contactSentence,
                                        },
                                    );
                                } else if ('recipient' in target) {
                                    await this.emailClient.sendDeliveryFailureNotificationToRecipient(
                                        target.recipient,
                                        contentName,
                                        contactSentence,
                                    );
                                }
                            } catch (notifyError) {
                                Logger.error(
                                    `Failed to send recipient failure notification for scheduler ${schedulerUuid}: ${notifyError}`,
                                );
                            }
                        }),
                    );
                }
            } catch (notifyError) {
                Logger.error(
                    `Failed to fan out recipient failure notifications for scheduler ${schedulerUuid}: ${notifyError}`,
                );
            }

            if (e instanceof NotEnoughResults) {
                Logger.warn(
                    `Scheduler ${schedulerUuid} did not return enough results for threshold alert`,
                );
                // We don't want to retry the error now, but we are not going to disable the scheduler.
                return; // Do not cascade error
            }

            if (pausesSheets) {
                await this.disableGsheetsScheduler(
                    schedulerUuid,
                    schedulerOwnerUuid,
                    policy.reason,
                    {
                        projectUuid: schedulerPayload.projectUuid,
                        organizationUuid: schedulerPayload.organizationUuid,
                        cronScheduledAt: !isInlineScheduler
                            ? schedulerPayload.cronScheduledAt
                            : undefined,
                    },
                );
                return;
            }

            if (policy.type === 'pauseImmediately') {
                Logger.warn(
                    `Disabling scheduler with non-retryable error: ${e}`,
                );
                const user =
                    await this.userService.getSessionByUserUuid(
                        schedulerOwnerUuid,
                    );
                await this.schedulerService.setSchedulerEnabled(
                    user,
                    schedulerUuid!,
                    false,
                    policy.reason,
                );
                return; // Do not cascade error
            }
            throw e; // Cascade error to it can be retried by graphile
        }
    }

    protected async indexCatalog(
        jobId: string,
        scheduledTime: Date,
        payload: SchedulerIndexCatalogJobPayload,
    ) {
        await this.logWrapper(
            {
                task: SCHEDULER_TASKS.INDEX_CATALOG,
                jobId,
                scheduledTime,
                details: {
                    createdByUserUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                },
            },
            async () => {
                const metadata = payload.refreshMetadataBeforeIndex
                    ? await this.catalogService.getIndexCatalogMetadata(
                          payload.projectUuid,
                      )
                    : payload;
                const { catalogFieldMap } =
                    await this.catalogService.indexCatalog(
                        payload.projectUuid,
                        payload.userUuid,
                    );

                await this.catalogService.migrateCatalogItemTags(
                    payload.projectUuid,
                    metadata.prevCatalogItemsWithTags,
                );

                await this.catalogService.migrateCatalogItemIcons(
                    payload.projectUuid,
                    metadata.prevCatalogItemsWithIcons,
                );

                await this.catalogService.migrateMetricsTreeEdges(
                    payload.projectUuid,
                    metadata.prevMetricTreeEdges,
                );

                await this.catalogService.migrateMetricsTreeNodes(
                    payload.projectUuid,
                    metadata.prevMetricsTreeNodes,
                );

                await this.catalogService.setChartUsages(
                    payload.projectUuid,
                    catalogFieldMap,
                );

                return {}; // Don't pollute with more details
            },
        );
    }

    protected async learnSandboxCommand(
        jobId: string,
        scheduledTime: Date,
        payload: LearnSandboxCommandPayload,
    ) {
        await this.logWrapper(
            {
                task: SCHEDULER_TASKS.LEARN_SANDBOX_COMMAND,
                jobId,
                scheduledTime,
                details: {
                    createdByUserUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                    commandUuid: payload.commandUuid,
                },
            },
            async () => {
                await this.learnSandboxService.runCommand(payload);
                return {};
            },
        );
    }

    private createAuditedZipDownloadUrl(
        jobId: string,
        options: Parameters<SchedulerTask['createZipDownloadUrl']>[0],
    ) {
        return withStorageAudit(
            {
                purpose: ScreenshotContext.EXPORT_DASHBOARD,
                jobId: String(jobId),
                organizationUuid: options.organizationUuid,
                projectUuid: options.projectUuid,
                userUuid: options.createdByUserUuid,
            },
            () => this.createZipDownloadUrl(options),
        );
    }

    private async createZipDownloadUrl({
        files,
        fileType,
        zipNameBase,
        organizationUuid,
        projectUuid,
        createdByUserUuid,
        accessMode,
        logContext,
    }: {
        files: {
            entryNameBase: string;
            localPath: string;
            chartName?: string;
        }[];
        fileType: SchedulerFormat.CSV | SchedulerFormat.XLSX;
        zipNameBase: string;
        organizationUuid: string;
        projectUuid: string;
        createdByUserUuid: string | null;
        accessMode: Exclude<
            PersistentDownloadFileAccessMode,
            PersistentDownloadFileAccessMode.LEGACY_PUBLIC
        >;
        logContext?: string;
    }) {
        if (!this.fileStorageClient.isEnabled()) {
            throw new MissingConfigError('Cloud storage is not enabled');
        }

        if (files.length === 0) {
            throw new UnexpectedServerError('No files to include in zip');
        }

        const zipPath = `/tmp/${nanoid()}.zip`;
        let zipFileName: string;
        try {
            const zipWriteStream = fsSync.createWriteStream(zipPath);
            const archive = archiver('zip', {
                zlib: { level: 9 },
            });

            const zipDone = new Promise<void>((resolve, reject) => {
                zipWriteStream.on('close', resolve);
                zipWriteStream.on('error', reject);
                archive.on('error', reject);
            });
            archive.pipe(zipWriteStream);

            const streams = await Promise.all(
                files.map(async (file) => {
                    const fetchUrl = file.localPath;
                    try {
                        const response = await fetch(fetchUrl);
                        if (!response.ok || !response.body) {
                            Logger.warn(
                                `Failed to fetch export file "${file.entryNameBase}": HTTP ${response.status} ${response.statusText}`,
                            );
                            return null;
                        }

                        return {
                            entryNameBase: file.entryNameBase,
                            stream: Readable.fromWeb(
                                response.body as Parameters<
                                    typeof Readable.fromWeb
                                >[0],
                            ),
                        };
                    } catch (e) {
                        const cause =
                            e instanceof Error && e.cause ? e.cause : undefined;
                        Logger.error(
                            `Failed to fetch export file "${file.entryNameBase}": ${getErrorMessage(e)}`,
                            {
                                chartName: file.chartName,
                                fileUrl: fetchUrl.split('?')[0],
                                cause:
                                    cause instanceof Error
                                        ? {
                                              message: cause.message,
                                              code: (
                                                  cause as NodeJS.ErrnoException
                                              ).code,
                                          }
                                        : cause,
                            },
                        );
                        return null;
                    }
                }),
            );

            const validStreams = streams.filter(
                (
                    stream,
                ): stream is { entryNameBase: string; stream: Readable } =>
                    stream !== null,
            );

            if (validStreams.length === 0) {
                throw new UnexpectedServerError(
                    'All file downloads failed — no files to include in zip',
                );
            }

            const usedNames = new Set<string>();
            const deduplicateName = (baseName: string): string => {
                const extension = `.${fileType}`;
                const base = sanitizeGenericFileName(baseName);
                let name = `${base}${extension}`;
                if (usedNames.has(name)) {
                    let suffix = 2;
                    while (usedNames.has(`${base}_${suffix}${extension}`))
                        suffix += 1;
                    name = `${base}_${suffix}${extension}`;
                }
                usedNames.add(name);
                return name;
            };

            validStreams.forEach((file) => {
                archive.append(file.stream, {
                    name: deduplicateName(file.entryNameBase),
                });
            });

            await archive.finalize();
            await zipDone;

            if (logContext) {
                Logger.info(
                    `Generated zip of ${validStreams.length} ${fileType}s for ${logContext}`,
                );
            }

            zipFileName = `${sanitizeGenericFileName(
                zipNameBase,
            )}-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`;

            // The key stays sanitised and timestamped; the download name keeps
            // the dashboard name as typed.
            await this.fileStorageClient.uploadZip(
                fsSync.createReadStream(zipPath),
                zipFileName,
                `${zipNameBase}.zip`,
            );
        } finally {
            await fs.unlink(zipPath).catch(() => {});
        }

        return this.persistentDownloadFileService.createPersistentUrl({
            s3Key: zipFileName,
            fileType: 'zip',
            organizationUuid,
            projectUuid,
            createdByUserUuid,
            accessMode,
            source: 'scheduler',
        });
    }

    // Collapses per-query XLSX files into the single multi-sheet workbook the
    // delivery attaches instead of them.
    private async buildWorkbookCsvUrls(args: {
        files: NonNullable<NotificationPayloadBase['page']['csvUrls']>;
        workbookNameBase: string;
        organizationUuid: string;
        projectUuid: string;
        createdByUserUuid: string;
        accessMode: Exclude<
            PersistentDownloadFileAccessMode,
            PersistentDownloadFileAccessMode.LEGACY_PUBLIC
        >;
        expirationSecondsOverride?: number;
    }): Promise<NonNullable<NotificationPayloadBase['page']['csvUrls']>> {
        const workbookResult = await this.createWorkbookDownloadUrl(args);
        return [
            {
                filename: args.workbookNameBase,
                path: workbookResult.url,
                localPath: workbookResult.s3FileUrl,
                truncated: false,
            },
        ];
    }

    private async createWorkbookDownloadUrl({
        files,
        workbookNameBase,
        organizationUuid,
        projectUuid,
        createdByUserUuid,
        accessMode,
        expirationSecondsOverride,
    }: {
        files: NonNullable<NotificationPayloadBase['page']['csvUrls']>;
        workbookNameBase: string;
        organizationUuid: string;
        projectUuid: string;
        createdByUserUuid: string;
        accessMode: Exclude<
            PersistentDownloadFileAccessMode,
            PersistentDownloadFileAccessMode.LEGACY_PUBLIC
        >;
        expirationSecondsOverride?: number;
    }) {
        if (!this.fileStorageClient.isEnabled()) {
            throw new MissingConfigError('Cloud storage is not enabled');
        }

        if (files.length === 0) {
            throw new UnexpectedServerError('No files to include in workbook');
        }

        const workbookPath = `/tmp/${nanoid()}.xlsx`;
        let workbookFileName: string;
        let s3FileUrl: string;
        let workbookResult: Awaited<
            ReturnType<typeof WorkbookExportHelper.createWorkbookFile>
        >;
        try {
            workbookResult = await WorkbookExportHelper.createWorkbookFile({
                files: files.map((file) => ({
                    filename: file.filename,
                    sheetName: file.chartName ?? file.filename,
                    localPath: file.localPath,
                })),
                outputPath: workbookPath,
                onFileError: (filename, error) => {
                    Logger.warn(
                        `Failed to add XLSX file "${filename}" to workbook: ${error}`,
                    );
                },
            });

            if (workbookResult.worksheetCount === 0) {
                throw new UnexpectedServerError(
                    'All XLSX downloads failed — no files to include in workbook',
                );
            }

            workbookFileName = `${sanitizeGenericFileName(
                workbookNameBase,
            )}-${new Date().toISOString().replace(/[:.]/g, '-')}.xlsx`;

            s3FileUrl = await this.fileStorageClient.uploadExcel(
                fsSync.createReadStream(workbookPath),
                workbookFileName,
                `${workbookNameBase}.xlsx`,
            );
        } finally {
            await fs.unlink(workbookPath).catch(() => {});
        }

        return {
            url: await this.persistentDownloadFileService.createPersistentUrl({
                s3Key: workbookFileName,
                fileType: DownloadFileType.XLSX,
                organizationUuid,
                projectUuid,
                createdByUserUuid,
                accessMode,
                expirationSeconds: expirationSecondsOverride,
                source: 'scheduler',
            }),
            s3FileUrl,
            numFileFailures: workbookResult.failedFileCount,
        };
    }

    protected async exportContent(
        jobId: string,
        scheduledTime: Date,
        payload: ExportContentPayload,
        // Embed/JWT exports pass a pre-resolved anonymous account so the tile
        // queries run under the token's access instead of a DB user.
        overrideAccount?: AccountType,
    ) {
        await this.logWrapper<string | number>(
            {
                task: SCHEDULER_TASKS.EXPORT_CONTENT,
                jobId,
                scheduledTime,
                details: {
                    createdByUserUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                },
            },
            async () => {
                if (payload.resourceType !== SchedulerResourceType.DASHBOARD) {
                    throw new ParameterError(
                        'Only dashboard export is supported',
                    );
                }

                const isEmbedRender =
                    (payload.format === SchedulerFormat.PDF ||
                        payload.format === SchedulerFormat.IMAGE) &&
                    !!overrideAccount?.isJwtUser() &&
                    !!payload.encodedJwt;

                if (
                    (payload.format === SchedulerFormat.PDF || isEmbedRender) &&
                    !this.fileStorageClient.isEnabled()
                ) {
                    throw new MissingConfigError(
                        'Cloud storage is not enabled',
                    );
                }

                if (isEmbedRender && payload.encodedJwt) {
                    // The rendered embed page queries with this token, so
                    // the server filters these values again per tile.
                    const tileParameters =
                        payload.tileParameters !== undefined &&
                        isJwtUser(overrideAccount)
                            ? getEmbedExportTileParameters(
                                  overrideAccount.access.parameters,
                                  payload.tileParameters,
                              )
                            : undefined;
                    const embedExportArgs = {
                        projectUuid: payload.projectUuid,
                        dashboardUuid: payload.resourceUuid,
                        embedToken: payload.encodedJwt,
                        externalId: payload.userUuid,
                        selectedTabs: payload.selectedTabs ?? null,
                        dashboardFilters: payload.dashboardFilters ?? null,
                        parameters: payload.parameters ?? null,
                        tileParameters,
                        dateZoomGranularity: payload.dateZoomGranularity,
                        gridWidth: payload.customViewportWidth ?? null,
                        contextId: jobId,
                    };
                    const s3Key =
                        payload.format === SchedulerFormat.PDF
                            ? (
                                  await this.unfurlService.exportEmbedDashboardPdf(
                                      embedExportArgs,
                                  )
                              ).fileName
                            : await this.unfurlService.exportEmbedDashboardImage(
                                  embedExportArgs,
                              );
                    // Embed viewers have no account: anyone with the link.
                    const url =
                        await this.persistentDownloadFileService.createPersistentUrl(
                            {
                                s3Key,
                                fileType:
                                    payload.format === SchedulerFormat.PDF
                                        ? 'pdf'
                                        : DownloadFileType.IMAGE,
                                organizationUuid: payload.organizationUuid,
                                projectUuid: payload.projectUuid,
                                createdByUserUuid: null,
                                accessMode:
                                    PersistentDownloadFileAccessMode.SIGNED,
                                source: 'dashboard',
                            },
                        );
                    return {
                        url,
                        fileType: payload.format,
                        numFailures: 0,
                    };
                }

                const scheduler = {
                    name: 'Content export',
                    createdBy: payload.userUuid,
                    format: payload.format,
                    options: payload.options,
                    cron: '* * * * *',
                    timezone: 'UTC',
                    savedChartUuid: null,
                    dashboardUuid: payload.resourceUuid,
                    savedSqlUuid: null,
                    appUuid: null,
                    appName: null,
                    enabled: true,
                    includeLinks: false,
                    plainTextEmail: false,
                    projectUuid: payload.projectUuid,
                    targets: [],
                    customViewportWidth: payload.customViewportWidth,
                    selectedTabs: payload.selectedTabs ?? null,
                    filters: payload.dashboardFilters?.dimensions,
                } satisfies CreateSchedulerAndTargets & {
                    dashboardUuid: string;
                    customViewportWidth?: number;
                    selectedTabs: string[] | null;
                    filters?: DashboardFilterRule[];
                };

                const page = await this.getNotificationPageWithAudit(
                    payload,
                    scheduler,
                    jobId,
                    false,
                    undefined,
                    {
                        dashboardFilters: payload.dashboardFilters,
                        dateZoomGranularity: payload.dateZoomGranularity,
                        parameters: payload.parameters,
                        tileParameters: payload.tileParameters,
                    },
                    undefined,
                    overrideAccount,
                    overrideAccount?.isJwtUser()
                        ? PersistentDownloadFileAccessMode.SIGNED
                        : PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
                );

                if (payload.format === SchedulerFormat.PDF) {
                    if (!page.pdfFile) {
                        throw new UnexpectedServerError(
                            'Dashboard PDF export failed',
                        );
                    }

                    return {
                        url: page.pdfFile.source,
                        fileType: payload.format,
                        numFailures: page.failures?.length ?? 0,
                    };
                }

                if (payload.format === SchedulerFormat.IMAGE) {
                    if (!page.imageUrl) {
                        throw new UnexpectedServerError(
                            'Dashboard image export failed',
                        );
                    }

                    return {
                        url: page.imageUrl,
                        fileType: payload.format,
                        numFailures: page.failures?.length ?? 0,
                    };
                }

                if (
                    payload.format === SchedulerFormat.CSV ||
                    payload.format === SchedulerFormat.XLSX
                ) {
                    if (!page.csvUrls) {
                        throw new UnexpectedServerError(
                            'Dashboard data export failed',
                        );
                    }

                    const shouldCreateWorkbook =
                        payload.format === SchedulerFormat.XLSX &&
                        isSchedulerCsvOptions(payload.options) &&
                        payload.options.xlsxFileLayout === 'workbook';

                    if (shouldCreateWorkbook) {
                        const workbookUrl = page.csvUrls[0]?.path;
                        if (!workbookUrl) {
                            throw new UnexpectedServerError(
                                'Dashboard workbook export failed',
                            );
                        }

                        return {
                            url: workbookUrl,
                            fileType: DownloadFileType.XLSX,
                            numFailures: page.failures?.length ?? 0,
                        };
                    }

                    const url = await this.createAuditedZipDownloadUrl(jobId, {
                        files: page.csvUrls.map((file) => ({
                            entryNameBase: file.filename,
                            localPath: file.localPath,
                        })),
                        fileType: payload.format,
                        zipNameBase: page.details.name,
                        organizationUuid: payload.organizationUuid,
                        projectUuid: payload.projectUuid,
                        // JWT/embed callers have no DB user row to reference.
                        createdByUserUuid: overrideAccount
                            ? null
                            : payload.userUuid,
                        accessMode: overrideAccount?.isJwtUser()
                            ? PersistentDownloadFileAccessMode.SIGNED
                            : PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
                    });

                    return {
                        url,
                        fileType: 'zip',
                        numFailures: page.failures?.length ?? 0,
                    };
                }

                return assertUnreachable(
                    payload.format,
                    `Format ${payload.format} is not supported for export`,
                );
            },
        );
    }

    protected async exportDocumentPdf(
        jobId: string,
        scheduledTime: Date,
        payload: ExportDocumentPdfPayload,
    ) {
        await this.logWrapper<string | number>(
            {
                task: SCHEDULER_TASKS.EXPORT_DOCUMENT_PDF,
                jobId,
                scheduledTime,
                details: {
                    createdByUserUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                },
            },
            async () => {
                if (!this.fileStorageClient.isEnabled()) {
                    throw new MissingConfigError(
                        'Cloud storage is not enabled',
                    );
                }
                const { pdfFile, numFailures } =
                    await this.unfurlService.exportDocumentPdf({
                        projectUuid: payload.projectUuid,
                        documentUuid: payload.documentUuid,
                        versionUuid: payload.versionUuid,
                        documentName: payload.documentName,
                        authUserUuid: payload.userUuid,
                        organizationUuid: payload.organizationUuid,
                        context: ScreenshotContext.EXPORT_DOCUMENT,
                        contextId: jobId,
                    });
                const url =
                    await this.persistentDownloadFileService.createPersistentUrl(
                        {
                            s3Key: pdfFile.fileName,
                            fileType: 'pdf',
                            organizationUuid: payload.organizationUuid,
                            projectUuid: payload.projectUuid,
                            createdByUserUuid: payload.userUuid,
                            accessMode:
                                PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
                            source: 'other',
                        },
                    );
                return {
                    url,
                    fileType: SchedulerFormat.PDF,
                    numFailures,
                };
            },
        );
    }

    protected async exportCsvDashboard(
        jobId: string,
        scheduledTime: Date,
        payload: ExportCsvDashboardPayload,
    ) {
        setSchedulerJobLogContext({
            jobId,
        });
        await this.logWrapper(
            {
                task: SCHEDULER_TASKS.EXPORT_CSV_DASHBOARD,
                jobId,
                scheduledTime,
                details: {
                    createdByUserUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                },
            },
            async () => {
                if (!this.fileStorageClient.isEnabled()) {
                    throw new MissingConfigError(
                        'Cloud storage is not enabled',
                    );
                }

                const {
                    dashboardUuid,
                    dashboardFilters,
                    dateZoomGranularity,
                    selectedTabs,
                    userUuid,
                    organizationUuid,
                    projectUuid,
                } = payload;

                const account =
                    await this.userService.getAccountByUserUuid(userUuid);
                const dashboard =
                    await this.schedulerService.dashboardModel.getByIdOrSlug(
                        dashboardUuid,
                    );

                const baseAnalyticsProperties: DownloadCsv['properties'] = {
                    jobId,
                    userId: userUuid,
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    fileType: SchedulerFormat.CSV,
                    values: 'formatted',
                    limit: 'results',
                    storage: 's3',
                    context: 'dashboard csv zip',
                };

                this.analytics.trackAccount(account, {
                    event: 'download_results.started',
                    userId: account.user.id,
                    properties: baseAnalyticsProperties,
                });

                const dateZoom = dateZoomGranularity
                    ? { granularity: dateZoomGranularity }
                    : undefined;

                const limit = pLimit(5);

                const isInSelectedTab = (tile: { tabUuid?: string | null }) =>
                    isTileInSelectedTabs(tile, selectedTabs);

                const chartTilePromises = dashboard.tiles
                    .filter(isDashboardChartTileType)
                    .filter((tile) => tile.properties.savedChartUuid)
                    .filter(isInSelectedTab)
                    .map((tile) =>
                        limit(() =>
                            this.exportCsvForChartTile({
                                account,
                                projectUuid,
                                dashboardUuid,
                                dashboardFilters,
                                dateZoom,
                                chartUuid: tile.properties.savedChartUuid!,
                                tileUuid: tile.uuid,
                            }),
                        ),
                    );

                const sqlChartTilePromises = dashboard.tiles
                    .filter(isDashboardSqlChartTile)
                    .filter((tile) => !!tile.properties.savedSqlUuid)
                    .filter(isInSelectedTab)
                    .map((tile) =>
                        limit(() =>
                            this.exportCsvForSqlChartTile({
                                account,
                                projectUuid,
                                dashboardUuid,
                                dashboardFilters,
                                chartUuid: tile.properties.savedSqlUuid!,
                                tileUuid: tile.uuid,
                            }),
                        ),
                    );

                const composerChartTilePromises = dashboard.tiles
                    .filter(isDashboardComposerChartTile)
                    .filter((tile) => !!tile.properties.composerChartUuid)
                    .filter(isInSelectedTab)
                    .map((tile) =>
                        limit(async () => {
                            const { chartName, fileUrl, s3FileUrl } =
                                await this.exportComposerChartTile({
                                    account,
                                    projectUuid,
                                    dashboardUuid,
                                    tileUuid: tile.uuid,
                                    composerChartUuid:
                                        tile.properties.composerChartUuid!,
                                    dashboardFilters,
                                    parameters: {},
                                    excludedParameterKeys: [],
                                    invalidateCache: true,
                                    dateZoom: dateZoom ?? null,
                                    context: QueryExecutionContext.CSV,
                                    download: {
                                        accessMode:
                                            PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
                                        type: DownloadFileType.CSV,
                                        onlyRaw: false,
                                    },
                                });
                            return {
                                chartName,
                                filename: chartName,
                                fileUrl,
                                s3FileUrl,
                            };
                        }),
                    );

                const results = await Promise.allSettled([
                    ...chartTilePromises,
                    ...sqlChartTilePromises,
                    ...composerChartTilePromises,
                ]);

                const successfulResults = results.filter(
                    (
                        result,
                    ): result is PromiseFulfilledResult<{
                        chartName: string;
                        filename: string;
                        fileUrl: string;
                        s3FileUrl?: string;
                    }> => result.status === 'fulfilled',
                );

                const failedCount = results.filter(
                    (r) => r.status === 'rejected',
                ).length;
                if (failedCount > 0) {
                    Logger.warn(
                        `Dashboard CSV export completed with ${failedCount} failed chart(s) out of ${results.length} total`,
                    );
                }

                if (successfulResults.length === 0) {
                    throw new UnexpectedServerError(
                        'All chart queries failed — no CSVs to export',
                    );
                }

                const url = await this.createAuditedZipDownloadUrl(jobId, {
                    files: successfulResults.map((r) => ({
                        entryNameBase: r.value.chartName,
                        localPath: r.value.s3FileUrl ?? r.value.fileUrl,
                        chartName: r.value.chartName,
                    })),
                    fileType: SchedulerFormat.CSV,
                    zipNameBase: dashboard.name,
                    organizationUuid,
                    projectUuid,
                    createdByUserUuid: userUuid,
                    accessMode:
                        PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
                    logContext: `dashboard ${dashboardUuid}`,
                });

                this.analytics.trackAccount(account, {
                    event: 'download_results.completed',
                    userId: account.user.id,
                    properties: {
                        ...baseAnalyticsProperties,
                        numCharts: successfulResults.length,
                        numFailures: failedCount,
                    },
                });

                return { url, numFailures: failedCount };
            },
        );
    }

    private async exportComposerChartTile({
        account,
        projectUuid,
        dashboardUuid,
        tileUuid,
        composerChartUuid,
        dashboardFilters,
        parameters,
        excludedParameterKeys,
        invalidateCache,
        dateZoom,
        context,
        download,
    }: {
        account: AccountType;
        projectUuid: string;
        dashboardUuid: string;
        tileUuid: string;
        composerChartUuid: string;
        dashboardFilters: DashboardFilters;
        parameters: ParametersValuesMap;
        excludedParameterKeys: string[];
        invalidateCache: boolean;
        dateZoom: DateZoom | null;
        context: ComposerChartRunContext;
        download: Pick<
            DownloadAsyncQueryResultsArgs,
            'accessMode' | 'type' | 'onlyRaw' | 'expirationSecondsOverride'
        >;
    }): Promise<{
        chartName: string;
        queryUuid: string;
        fileUrl: string;
        s3FileUrl?: string;
    }> {
        assertRegisteredAccount(account);
        const chart = await this.composerChartService.get(
            account,
            projectUuid,
            composerChartUuid,
        );
        const run = await this.composerChartService
            .run(
                account,
                projectUuid,
                composerChartUuid,
                {
                    dashboardUuid,
                    tileUuid,
                    dashboardFilters,
                    parameters,
                    excludedParameterKeys,
                    invalidateCache,
                    dateZoom,
                },
                context,
            )
            .catch((error) => {
                if (error instanceof FeatureNotEnabledError) {
                    throw new ForbiddenError(
                        'Not included: saved fusion queries are not enabled for this account',
                    );
                }
                throw error;
            });
        const queryUuid = getComposerChartDisplayedQueryUuid(
            run,
            chart.pipeline.terminalNodeId,
        );
        if (!queryUuid) {
            throw new UnexpectedServerError(
                'The fusion query run returned no result to export',
            );
        }
        const { fileUrl, s3FileUrl } =
            await this.asyncQueryService.downloadSyncQueryResults(
                {
                    ...download,
                    account,
                    projectUuid,
                    queryUuid,
                    customLabels: getComposerChartExportLabels(run.fields),
                },
                this.schedulerPollingOptions,
            );
        return { chartName: chart.name, queryUuid, fileUrl, s3FileUrl };
    }

    private async exportCsvForChartTile({
        account,
        projectUuid,
        dashboardUuid,
        dashboardFilters,
        dateZoom,
        chartUuid,
        tileUuid,
    }: {
        account: AccountType;
        projectUuid: string;
        dashboardUuid: string;
        dashboardFilters: DashboardFilters;
        dateZoom: DateZoom | undefined;
        chartUuid: string;
        tileUuid: string;
    }): Promise<{
        chartName: string;
        filename: string;
        fileUrl: string;
        s3FileUrl?: string;
    }> {
        const chart =
            await this.schedulerService.savedChartModel.get(chartUuid);
        const downloadPivotConfig = getDownloadPivotConfig(chart);
        const shouldPivotResults = !!downloadPivotConfig;
        const query =
            await this.asyncQueryService.executeAsyncDashboardChartQuery({
                account,
                projectUuid,
                tileUuid,
                chartUuid,
                invalidateCache: true,
                context: QueryExecutionContext.CSV,
                dashboardUuid,
                dashboardFilters,
                dashboardSorts: [],
                dateZoom,
                limit: getSchedulerCsvLimit({
                    formatted: true,
                    limit: 'table',
                }),
                pivotResults: shouldPivotResults,
            });
        const downloadResult =
            await this.asyncQueryService.downloadSyncQueryResults(
                {
                    account,
                    accessMode: account.isJwtUser()
                        ? PersistentDownloadFileAccessMode.SIGNED
                        : PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
                    projectUuid,
                    queryUuid: query.queryUuid,
                    type: DownloadFileType.CSV,
                    onlyRaw: false,
                    customLabels: getCustomLabelsFromTableConfig(
                        chart.chartConfig.config,
                    ),
                    hiddenFields: getHiddenTableFields(chart.chartConfig),
                    pivotConfig: downloadPivotConfig,
                    columnOrder: chart.tableConfig.columnOrder,
                },
                this.schedulerPollingOptions,
            );
        return {
            chartName: chart.name,
            filename: chart.name,
            fileUrl: downloadResult.fileUrl,
            s3FileUrl: downloadResult.s3FileUrl,
        };
    }

    private async exportCsvForSqlChartTile({
        account,
        projectUuid,
        dashboardUuid,
        dashboardFilters,
        chartUuid,
        tileUuid,
    }: {
        account: AccountType;
        projectUuid: string;
        dashboardUuid: string;
        dashboardFilters: DashboardFilters;
        chartUuid: string;
        tileUuid: string;
    }): Promise<{
        chartName: string;
        filename: string;
        fileUrl: string;
        s3FileUrl?: string;
    }> {
        const query =
            await this.asyncQueryService.executeAsyncDashboardSqlChartQuery({
                account,
                projectUuid,
                savedSqlUuid: chartUuid,
                invalidateCache: true,
                context: QueryExecutionContext.CSV,
                dashboardUuid,
                tileUuid,
                dashboardFilters,
                dashboardSorts: [],
                limit:
                    getSchedulerCsvLimit({
                        formatted: true,
                        limit: 'table',
                    }) ?? MAX_SAFE_INTEGER,
            });
        const chart = await this.asyncQueryService.savedSqlModel.getByUuid(
            chartUuid,
            {
                projectUuid,
            },
        );
        const downloadResult =
            await this.asyncQueryService.downloadSyncQueryResults(
                {
                    account,
                    accessMode: account.isJwtUser()
                        ? PersistentDownloadFileAccessMode.SIGNED
                        : PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
                    projectUuid,
                    queryUuid: query.queryUuid,
                    type: DownloadFileType.CSV,
                    onlyRaw: false,
                    customLabels: getCustomLabelsFromVizTableConfig(
                        isVizTableConfig(chart.config)
                            ? chart.config
                            : undefined,
                    ),
                    hiddenFields: getHiddenFieldsFromVizTableConfig(
                        isVizTableConfig(chart.config)
                            ? chart.config
                            : undefined,
                    ),
                    columnOrder: getColumnOrderFromVizTableConfig(
                        isVizTableConfig(chart.config)
                            ? chart.config
                            : undefined,
                    ),
                },
                this.schedulerPollingOptions,
            );
        return {
            chartName: chart.name,
            filename: chart.name,
            fileUrl: downloadResult.fileUrl,
            s3FileUrl: downloadResult.s3FileUrl,
        };
    }

    protected async warmWarehouseTablesCache(
        jobId: string,
        scheduledTime: Date,
        payload: TraceTaskBase,
    ) {
        await this.logWrapper(
            {
                task: SCHEDULER_TASKS.WARM_WAREHOUSE_TABLES_CACHE,
                jobId,
                scheduledTime,
                details: {
                    userUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                    createdByUserUuid: payload.userUuid,
                },
            },
            async () => {
                const user = await this.userService.getSessionByUserUuid(
                    payload.userUuid,
                );
                await this.projectService.populateWarehouseTablesCache(
                    user,
                    payload.projectUuid,
                );
            },
        );
    }

    protected async backfillDefaultUserSpaces(
        jobId: string,
        scheduledTime: Date,
        payload: BackfillDefaultUserSpacesPayload,
    ) {
        await this.logWrapper(
            {
                task: SCHEDULER_TASKS.BACKFILL_DEFAULT_USER_SPACES,
                jobId,
                scheduledTime,
                details: {
                    userUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                    createdByUserUuid: payload.userUuid,
                },
            },
            async () =>
                this.userService.ensureDefaultUserSpacesForOrganizationMembers(
                    payload.organizationUuid,
                ),
        );
    }

    protected replaceCustomFields(
        jobId: string,
        scheduledTime: Date,
        payload: ReplaceCustomFieldsPayload,
    ) {
        return this.runConnectionTask(
            payload,
            jobId,
            scheduledTime,
            'replaceCustomFields',
            async (account, revalidate) => {
                await this.logWrapper(
                    {
                        task: SCHEDULER_TASKS.REPLACE_CUSTOM_FIELDS,
                        jobId,
                        scheduledTime,
                        details: {
                            userUuid: payload.userUuid,
                            projectUuid: payload.projectUuid,
                            organizationUuid: payload.organizationUuid,
                            createdByUserUuid: payload.userUuid,
                        },
                    },
                    async (): Promise<{
                        replaceableCustomFields: ReplaceableCustomFields;
                        replaceFields: ReplaceCustomFields;
                        updatedCharts: Array<
                            Pick<SavedChartDAO, 'uuid' | 'name'>
                        >;
                    }> => {
                        const replaceableCustomFields =
                            await this.projectService.findReplaceableCustomFields(
                                payload,
                            );
                        const replaceFields =
                            convertReplaceableFieldMatchMapToReplaceCustomFields(
                                replaceableCustomFields,
                            );
                        if (revalidate) await revalidate();
                        const updatedCharts =
                            await this.projectService.replaceCustomFields({
                                ...(revalidate
                                    ? { beforeEffect: revalidate }
                                    : {}),
                                userUuid: payload.userUuid,
                                projectUuid: payload.projectUuid,
                                organizationUuid: payload.organizationUuid,
                                replaceFields,
                                skipChartsUpdatedAfter: scheduledTime,
                            });
                        return {
                            replaceableCustomFields,
                            replaceFields,
                            updatedCharts,
                        };
                    },
                );
            },
        );
    }

    protected async renameResources(
        jobId: string,
        scheduledTime: Date,
        payload: RenameResourcesPayload,
    ) {
        await this.logWrapper(
            {
                task: SCHEDULER_TASKS.RENAME_RESOURCES,
                jobId,
                scheduledTime,
                details: {
                    createdByUserUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                },
            },
            async () => {
                const results =
                    await this.renameService.runScheduledRenameResources(
                        payload,
                    );
                return { results };
            },
        );
    }

    protected async downloadAsyncQueryResults(
        jobId: string,
        scheduledTime: Date,
        payload: DownloadAsyncQueryResultsPayload,
    ) {
        await this.logWrapper(
            {
                task: SCHEDULER_TASKS.DOWNLOAD_ASYNC_QUERY_RESULTS,
                jobId,
                scheduledTime,
                details: {
                    createdByUserUuid: payload.userUuid,
                    projectUuid: payload.projectUuid,
                    organizationUuid: payload.organizationUuid,
                },
            },
            async () => {
                const { fileAccessMode, personalAccessToken, ...downloadArgs } =
                    payload;
                const account = personalAccessToken
                    ? await this.userService.getAccountForScheduledPatDownload(
                          payload.userUuid,
                          payload.organizationUuid,
                          personalAccessToken,
                      )
                    : await this.userService.getAccountByUserUuid(
                          payload.userUuid,
                      );
                return this.asyncQueryService.download({
                    account,
                    accessMode:
                        fileAccessMode ??
                        PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
                    ...downloadArgs,
                });
            },
        );
    }

    // ==================== Batch Notification Methods ====================
    // These methods handle multiple targets of the same type in a single job,
    // providing aggregated result reporting for better failure notification handling.
    private async sendDeliveryFailureNotification(
        scheduler: SchedulerAndTargets,
        batchResult: BatchDeliveryResult,
        projectUuid: string | undefined,
    ): Promise<void> {
        if (batchResult.failed === 0) return; // No failures, nothing to send

        try {
            const user = await this.userService.getSessionByUserUuid(
                scheduler.createdBy,
            );
            if (!user.email) {
                Logger.warn(
                    `Cannot send failure notification - scheduler creator has no email`,
                );
                return;
            }

            const resourceUuid =
                scheduler.savedChartUuid || scheduler.dashboardUuid;
            const resourceType = scheduler.savedChartUuid
                ? 'saved'
                : 'dashboards';

            let schedulerUrl = this.lightdashConfig.siteUrl;
            if (resourceUuid && projectUuid) {
                schedulerUrl = appendUuidQueryParam(
                    `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/${resourceType}/${resourceUuid}/view`,
                    'scheduler_uuid',
                    scheduler.schedulerUuid,
                );
            }

            const failedTargets = batchResult.results
                .filter((r) => !r.success)
                .map((r) => ({ target: r.target, error: r.error }));

            await this.emailClient.sendScheduledDeliveryTargetFailureEmail(
                user.email,
                scheduler.name,
                schedulerUrl,
                batchResult.type,
                failedTargets,
                batchResult.total,
            );

            Logger.info(
                `Sent delivery failure notification for scheduler ${scheduler.schedulerUuid} to ${user.email}`,
            );
        } catch (emailError) {
            Logger.error(
                `Failed to send delivery failure notification: ${emailError}`,
            );
        }
    }

    protected async sendSlackBatchNotification(
        jobId: string,
        payload: SlackBatchNotificationPayload,
    ): Promise<BatchDeliveryResult> {
        const notification =
            payload.agentWork === undefined
                ? payload
                : await this.checkSummaryBeforeSend(payload);
        const { schedulerUuid, targets, scheduledTime, scheduler, page } =
            notification;

        const results: DeliveryResult[] = [];

        setSchedulerJobLogContext({
            jobId,
            schedulerUuid,
            schedulerName: scheduler.name,
            savedSqlUuid: scheduler.savedSqlUuid,
        });

        this.analytics.track({
            event: 'scheduler_notification_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: notification.userUuid,
            properties: {
                jobId,
                organizationId: notification.organizationUuid,
                projectId: notification.projectUuid,
                schedulerId: schedulerUuid,
                groupId: notification.jobGroup,
                type: 'slack',
                targetCount: targets.length,
                sendNow: false,
                isThresholdAlert: scheduler.thresholds !== undefined,
            },
        });

        await this.schedulerService.logSchedulerJob({
            task: SCHEDULER_TASKS.SEND_SLACK_BATCH_NOTIFICATION,
            schedulerUuid,
            jobId,
            jobGroup: notification.jobGroup,
            scheduledTime,
            targetType: 'slack',
            status: SchedulerJobStatus.STARTED,
            details: {
                projectUuid: notification.projectUuid,
                organizationUuid: notification.organizationUuid,
                createdByUserUuid: notification.userUuid,
                targetCount: targets.length,
            },
        });

        // Process all targets in parallel, catching errors per-target
        const settledResults = await Promise.allSettled(
            targets.map(async (target) => {
                const singleTargetPayload: SlackNotificationPayload = {
                    ...notification,
                    schedulerSlackTargetUuid: target.schedulerSlackTargetUuid,
                    channel: target.channel,
                };
                await this.sendSlackNotification(jobId, singleTargetPayload);
                return target;
            }),
        );

        // Collect results from settled promises
        settledResults.forEach((result, index) => {
            const target = targets[index];
            if (result.status === 'fulfilled') {
                results.push({
                    target: target.channel,
                    targetUuid: target.schedulerSlackTargetUuid,
                    success: true,
                });
            } else {
                results.push({
                    target: target.channel,
                    targetUuid: target.schedulerSlackTargetUuid,
                    success: false,
                    error: getErrorMessage(result.reason),
                });
            }
        });

        // Determine overall status
        const succeeded = results.filter((r) => r.success).length;
        const failed = results.filter((r) => !r.success).length;

        const batchResult: BatchDeliveryResult = {
            type: 'slack',
            total: targets.length,
            succeeded,
            failed,
            results,
        };

        if (failed === 0) {
            // All succeeded
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'slack',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_SLACK_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'slack',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    batchResult,
                },
            });
        } else if (succeeded === 0) {
            // All failed - total failure
            const translatedByCode = new Map<string, string>();
            for (const r of settledResults) {
                if (r.status === 'rejected') {
                    const t = translateSlackError(r.reason);
                    if (t) translatedByCode.set(t.slackErrorCode, t.error);
                }
            }
            const batchErrorMessage =
                translatedByCode.size > 0
                    ? `All Slack deliveries failed: ${[
                          ...translatedByCode.values(),
                      ].join(' ')}`
                    : 'All Slack deliveries failed';
            const slackErrorCodes = [...translatedByCode.keys()];
            this.analytics.track({
                event: 'scheduler_notification_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'slack',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                    error: batchErrorMessage,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_SLACK_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'slack',
                status: SchedulerJobStatus.ERROR,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    error: batchErrorMessage,
                    ...(slackErrorCodes.length > 0 && { slackErrorCodes }),
                    batchResult,
                },
            });
            await this.sendDeliveryFailureNotification(
                scheduler,
                batchResult,
                notification.projectUuid,
            );
        } else {
            // Partial failure - some succeeded, some failed
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'slack',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    partialFailure: true,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_SLACK_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'slack',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    partialFailure: true,
                    batchResult,
                },
            });
            await this.sendDeliveryFailureNotification(
                scheduler,
                batchResult,
                notification.projectUuid,
            );
        }

        return batchResult;
    }

    protected async sendEmailBatchNotification(
        jobId: string,
        payload: EmailBatchNotificationPayload,
    ): Promise<BatchDeliveryResult> {
        const notification =
            payload.agentWork === undefined
                ? payload
                : await this.checkSummaryBeforeSend(payload);
        const { schedulerUuid, targets, scheduledTime, scheduler, page } =
            notification;

        const results: DeliveryResult[] = [];

        setSchedulerJobLogContext({
            jobId,
            schedulerUuid,
            schedulerName: scheduler.name,
            savedSqlUuid: scheduler.savedSqlUuid,
        });

        this.analytics.track({
            event: 'scheduler_notification_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: notification.userUuid,
            properties: {
                jobId,
                organizationId: notification.organizationUuid,
                projectId: notification.projectUuid,
                schedulerId: schedulerUuid,
                groupId: notification.jobGroup,
                type: 'email',
                targetCount: targets.length,
                sendNow: false,
                isThresholdAlert: scheduler.thresholds !== undefined,
            },
        });

        await this.schedulerService.logSchedulerJob({
            task: SCHEDULER_TASKS.SEND_EMAIL_BATCH_NOTIFICATION,
            schedulerUuid,
            jobId,
            jobGroup: notification.jobGroup,
            scheduledTime,
            targetType: 'email',
            status: SchedulerJobStatus.STARTED,
            details: {
                projectUuid: notification.projectUuid,
                organizationUuid: notification.organizationUuid,
                createdByUserUuid: notification.userUuid,
                targetCount: targets.length,
            },
        });

        // Process all targets in parallel, catching errors per-target
        const settledResults = await Promise.allSettled(
            targets.map(async (target) => {
                const singleTargetPayload: EmailNotificationPayload = {
                    ...notification,
                    schedulerEmailTargetUuid: target.schedulerEmailTargetUuid,
                    recipient: target.recipient,
                };
                await this.sendEmailNotification(jobId, singleTargetPayload);
                return target;
            }),
        );

        // Collect results from settled promises
        settledResults.forEach((result, index) => {
            const target = targets[index];
            if (result.status === 'fulfilled') {
                results.push({
                    target: target.recipient,
                    targetUuid: target.schedulerEmailTargetUuid,
                    success: true,
                });
            } else {
                results.push({
                    target: target.recipient,
                    targetUuid: target.schedulerEmailTargetUuid,
                    success: false,
                    error: getErrorMessage(result.reason),
                });
            }
        });

        // Determine overall status
        const succeeded = results.filter((r) => r.success).length;
        const failed = results.filter((r) => !r.success).length;

        const batchResult: BatchDeliveryResult = {
            type: 'email',
            total: targets.length,
            succeeded,
            failed,
            results,
        };

        if (failed === 0) {
            // All succeeded
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'email',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_EMAIL_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'email',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    batchResult,
                },
            });
        } else if (succeeded === 0) {
            // All failed - total failure
            this.analytics.track({
                event: 'scheduler_notification_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'email',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                    error: 'All email deliveries failed',
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_EMAIL_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'email',
                status: SchedulerJobStatus.ERROR,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    error: 'All email deliveries failed',
                    batchResult,
                },
            });
            await this.sendDeliveryFailureNotification(
                scheduler,
                batchResult,
                notification.projectUuid,
            );
            throw new Error(
                `All email deliveries failed: ${results
                    .map((r) => r.error)
                    .join(', ')}`,
            );
        } else {
            // Partial failure - some succeeded, some failed
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'email',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    partialFailure: true,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_EMAIL_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'email',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    partialFailure: true,
                    batchResult,
                },
            });
            await this.sendDeliveryFailureNotification(
                scheduler,
                batchResult,
                notification.projectUuid,
            );
        }

        return batchResult;
    }

    protected async sendMsTeamsBatchNotification(
        jobId: string,
        payload: MsTeamsBatchNotificationPayload,
    ): Promise<BatchDeliveryResult> {
        const notification =
            payload.agentWork === undefined
                ? payload
                : await this.checkSummaryBeforeSend(payload);
        const { schedulerUuid, targets, scheduledTime, scheduler, page } =
            notification;

        const results: DeliveryResult[] = [];

        setSchedulerJobLogContext({
            jobId,
            schedulerUuid,
            schedulerName: scheduler.name,
            savedSqlUuid: scheduler.savedSqlUuid,
        });

        this.analytics.track({
            event: 'scheduler_notification_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: notification.userUuid,
            properties: {
                jobId,
                organizationId: notification.organizationUuid,
                projectId: notification.projectUuid,
                schedulerId: schedulerUuid,
                groupId: notification.jobGroup,
                type: 'msteams',
                targetCount: targets.length,
                sendNow: false,
                isThresholdAlert: scheduler.thresholds !== undefined,
            },
        });

        await this.schedulerService.logSchedulerJob({
            task: SCHEDULER_TASKS.SEND_MSTEAMS_BATCH_NOTIFICATION,
            schedulerUuid,
            jobId,
            jobGroup: notification.jobGroup,
            scheduledTime,
            targetType: 'msteams',
            status: SchedulerJobStatus.STARTED,
            details: {
                projectUuid: notification.projectUuid,
                organizationUuid: notification.organizationUuid,
                createdByUserUuid: notification.userUuid,
                targetCount: targets.length,
            },
        });

        // Process all targets in parallel, catching errors per-target
        const settledResults = await Promise.allSettled(
            targets.map(async (target) => {
                const singleTargetPayload: MsTeamsNotificationPayload = {
                    ...notification,
                    schedulerMsTeamsTargetUuid:
                        target.schedulerMsTeamsTargetUuid,
                    webhook: target.webhook,
                };
                await this.sendMsTeamsNotification(jobId, singleTargetPayload);
                return target;
            }),
        );

        // Collect results from settled promises
        settledResults.forEach((result, index) => {
            const target = targets[index];
            if (result.status === 'fulfilled') {
                results.push({
                    target: target.webhook,
                    targetUuid: target.schedulerMsTeamsTargetUuid,
                    success: true,
                });
            } else {
                results.push({
                    target: target.webhook,
                    targetUuid: target.schedulerMsTeamsTargetUuid,
                    success: false,
                    error: getErrorMessage(result.reason),
                });
            }
        });

        // Determine overall status
        const succeeded = results.filter((r) => r.success).length;
        const failed = results.filter((r) => !r.success).length;

        const batchResult: BatchDeliveryResult = {
            type: 'msteams',
            total: targets.length,
            succeeded,
            failed,
            results,
        };

        if (failed === 0) {
            // All succeeded
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'msteams',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_MSTEAMS_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'msteams',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    batchResult,
                },
            });
        } else if (succeeded === 0) {
            // All failed - total failure
            this.analytics.track({
                event: 'scheduler_notification_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'msteams',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                    error: 'All MS Teams deliveries failed',
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_MSTEAMS_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'msteams',
                status: SchedulerJobStatus.ERROR,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    error: 'All MS Teams deliveries failed',
                    batchResult,
                },
            });
            await this.sendDeliveryFailureNotification(
                scheduler,
                batchResult,
                notification.projectUuid,
            );
        } else {
            // Partial failure - some succeeded, some failed
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'msteams',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    partialFailure: true,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_MSTEAMS_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'msteams',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    partialFailure: true,
                    batchResult,
                },
            });
            await this.sendDeliveryFailureNotification(
                scheduler,
                batchResult,
                notification.projectUuid,
            );
        }

        return batchResult;
    }

    protected async sendGoogleChatNotification(
        jobId: string,
        payload: GoogleChatNotificationPayload,
    ) {
        const notification =
            payload.agentWork === undefined
                ? payload
                : await this.checkSummaryBeforeSend(payload);
        const {
            schedulerUuid,
            schedulerGoogleChatTargetUuid,
            googleChatWebhook,
            scheduledTime,
            scheduler,
        } = notification;
        setSchedulerJobLogContext({
            jobId,
            schedulerUuid,
            schedulerName: scheduler.name,
            savedSqlUuid: scheduler.savedSqlUuid,
        });
        this.analytics.track({
            event: 'scheduler_notification_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: notification.userUuid,
            properties: {
                jobId,
                organizationId: notification.organizationUuid,
                projectId: notification.projectUuid,
                schedulerId: schedulerUuid,
                schedulerTargetId: schedulerGoogleChatTargetUuid,
                groupId: notification.jobGroup,
                type: 'googlechat',
                sendNow: schedulerUuid === undefined,
                isThresholdAlert: scheduler.thresholds !== undefined,
            },
        });

        let status: 'sent' | 'failed' = 'failed';
        try {
            const {
                format,
                savedChartUuid,
                dashboardUuid,
                appUuid,
                name,
                cron,
                timezone,
                thresholds,
                includeLinks,
            } = scheduler;

            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_GOOGLE_CHAT_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                target: googleChatWebhook,
                targetType: 'googlechat',
                status: SchedulerJobStatus.STARTED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });

            // Backwards compatibility for old scheduled deliveries
            const googleChatExpiration =
                await this.getDeliveryExpirationSeconds(
                    notification.organizationUuid,
                    'googlechat',
                );
            const notificationPageData =
                notification.page ??
                (await this.getNotificationPageWithAudit(
                    notification,
                    scheduler,
                    jobId,
                    true, // maxAttempts 1 — always the final attempt
                    googleChatExpiration,
                ));

            const {
                url,
                details,
                pageType,
                organizationUuid,
                imageUrl,
                csvUrl,
                csvUrls,
                pdfFile,
                pdfPageCount,
                failures,
                notices,
            } = notificationPageData;

            const schedulerType =
                thresholds !== undefined && thresholds.length > 0
                    ? 'data alert'
                    : 'scheduled delivery';
            const schedulerFooter = includeLinks
                ? `<a href="${url}">${schedulerType}</a>`
                : schedulerType;

            const defaultSchedulerTimezone =
                await this.schedulerService.getSchedulerDefaultTimezone(
                    schedulerUuid,
                );

            const footer = `This is a ${schedulerFooter} ${getHumanReadableCronExpression(
                cron,
                timezone || defaultSchedulerTimezone,
            )} from Lightdash.`;
            const getBlocksArgs = {
                title: name,
                name: details.name,
                description: details.description,
                message: scheduler.message,
                ctaUrl: url,
                footer,
            };

            if (thresholds !== undefined && thresholds.length > 0) {
                // We assume the threshold is possitive , so we don't need to get results here
                if (savedChartUuid) {
                    if (imageUrl)
                        await this.googleChatClient.postImageWithWebhook({
                            webhookUrl: googleChatWebhook,
                            ...getBlocksArgs,
                            image: imageUrl,
                            thresholds,
                        });
                } else {
                    throw new Error('No chart found');
                }
            } else if (format === SchedulerFormat.IMAGE) {
                if (imageUrl)
                    await this.googleChatClient.postImageWithWebhook({
                        webhookUrl: googleChatWebhook,
                        ...getBlocksArgs,
                        image: imageUrl,
                        pdfUrl: pdfFile?.source,
                    });
            } else if (format === SchedulerFormat.PDF) {
                throw new ParameterError(
                    'PDF-only format is not supported for Google Chat webhooks',
                );
            } else if (
                format === SchedulerFormat.CSV ||
                format === SchedulerFormat.XLSX
            ) {
                if (savedChartUuid) {
                    if (csvUrl === undefined) {
                        throw new UnexpectedServerError('Missing CSV URL');
                    }
                    await this.googleChatClient.postCsvWithWebhook({
                        webhookUrl: googleChatWebhook,
                        ...getBlocksArgs,
                        csvUrl,
                    });
                } else if (dashboardUuid || appUuid) {
                    if (csvUrls === undefined) {
                        throw new UnexpectedServerError('Missing CSV URLS');
                    }
                    await this.googleChatClient.postCsvsWithWebhook({
                        webhookUrl: googleChatWebhook,
                        ...getBlocksArgs,
                        csvUrls,
                        failures,
                        notices,
                    });
                } else {
                    throw new UnexpectedServerError('Not implemented');
                }
            }
            status = 'sent';
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: schedulerGoogleChatTargetUuid,
                    groupId: notification.jobGroup,
                    type: 'googlechat',
                    format,
                    pdfPageCount: pdfFile ? pdfPageCount : undefined,
                    ...getSchedulerResourceTypeAndId(scheduler),
                    sendNow: schedulerUuid === undefined,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_GOOGLE_CHAT_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,

                scheduledTime,
                target: googleChatWebhook,
                targetType: 'googlechat',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });
        } catch (e) {
            this.analytics.track({
                event: 'scheduler_notification_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    error: `${e}`,
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    schedulerTargetId: schedulerGoogleChatTargetUuid,
                    groupId: notification.jobGroup,
                    type: 'googlechat',
                    sendNow: schedulerUuid === undefined,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });

            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_GOOGLE_CHAT_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,

                scheduledTime,
                targetType: 'googlechat',
                status: SchedulerJobStatus.ERROR,
                details: {
                    error: getErrorMessage(e),
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                },
            });

            throw e; // Cascade error to it can be retried by graphile
        } finally {
            logDeliveryTargetOutcome({
                schedulerUuid: schedulerUuid ?? deliveryAuditUuid(scheduler),
                jobId,
                target: { googleChatWebhook },
                status,
            });
        }
    }

    protected async sendGoogleChatBatchNotification(
        jobId: string,
        payload: GoogleChatBatchNotificationPayload,
    ): Promise<BatchDeliveryResult> {
        const notification =
            payload.agentWork === undefined
                ? payload
                : await this.checkSummaryBeforeSend(payload);
        const { schedulerUuid, targets, scheduledTime, scheduler, page } =
            notification;

        const results: DeliveryResult[] = [];

        setSchedulerJobLogContext({
            jobId,
            schedulerUuid,
            schedulerName: scheduler.name,
            savedSqlUuid: scheduler.savedSqlUuid,
        });

        this.analytics.track({
            event: 'scheduler_notification_job.started',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: notification.userUuid,
            properties: {
                jobId,
                organizationId: notification.organizationUuid,
                projectId: notification.projectUuid,
                schedulerId: schedulerUuid,
                groupId: notification.jobGroup,
                type: 'googlechat',
                targetCount: targets.length,
                sendNow: false,
                isThresholdAlert: scheduler.thresholds !== undefined,
            },
        });

        await this.schedulerService.logSchedulerJob({
            task: SCHEDULER_TASKS.SEND_GOOGLE_CHAT_BATCH_NOTIFICATION,
            schedulerUuid,
            jobId,
            jobGroup: notification.jobGroup,
            scheduledTime,
            targetType: 'googlechat',
            status: SchedulerJobStatus.STARTED,
            details: {
                projectUuid: notification.projectUuid,
                organizationUuid: notification.organizationUuid,
                createdByUserUuid: notification.userUuid,
                targetCount: targets.length,
            },
        });

        // Process all targets in parallel, catching errors per-target
        const settledResults = await Promise.allSettled(
            targets.map(async (target) => {
                const singleTargetPayload: GoogleChatNotificationPayload = {
                    ...notification,
                    schedulerGoogleChatTargetUuid:
                        target.schedulerGoogleChatTargetUuid,
                    googleChatWebhook: target.googleChatWebhook,
                };
                await this.sendGoogleChatNotification(
                    jobId,
                    singleTargetPayload,
                );
                return target;
            }),
        );

        // Collect results from settled promises
        settledResults.forEach((result, index) => {
            const target = targets[index];
            if (result.status === 'fulfilled') {
                results.push({
                    target: target.googleChatWebhook,
                    targetUuid: target.schedulerGoogleChatTargetUuid,
                    success: true,
                });
            } else {
                results.push({
                    target: target.googleChatWebhook,
                    targetUuid: target.schedulerGoogleChatTargetUuid,
                    success: false,
                    error: getErrorMessage(result.reason),
                });
            }
        });

        // Determine overall status
        const succeeded = results.filter((r) => r.success).length;
        const failed = results.filter((r) => !r.success).length;

        const batchResult: BatchDeliveryResult = {
            type: 'googlechat',
            total: targets.length,
            succeeded,
            failed,
            results,
        };

        if (failed === 0) {
            // All succeeded
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'googlechat',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_GOOGLE_CHAT_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'googlechat',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    batchResult,
                },
            });
        } else if (succeeded === 0) {
            // All failed - total failure
            this.analytics.track({
                event: 'scheduler_notification_job.failed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'googlechat',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                    error: 'All Google Chat deliveries failed',
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_GOOGLE_CHAT_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'googlechat',
                status: SchedulerJobStatus.ERROR,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    error: 'All Google Chat deliveries failed',
                    batchResult,
                },
            });
            await this.sendDeliveryFailureNotification(
                scheduler,
                batchResult,
                notification.projectUuid,
            );
        } else {
            // Partial failure - some succeeded, some failed
            this.analytics.track({
                event: 'scheduler_notification_job.completed',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: notification.userUuid,
                properties: {
                    jobId,
                    organizationId: notification.organizationUuid,
                    projectId: notification.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: notification.jobGroup,
                    type: 'googlechat',
                    targetCount: targets.length,
                    succeeded,
                    failed,
                    partialFailure: true,
                    sendNow: false,
                    isThresholdAlert: scheduler.thresholds !== undefined,
                },
            });
            await this.schedulerService.logSchedulerJob({
                task: SCHEDULER_TASKS.SEND_GOOGLE_CHAT_BATCH_NOTIFICATION,
                schedulerUuid,
                jobId,
                jobGroup: notification.jobGroup,
                scheduledTime,
                targetType: 'googlechat',
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    projectUuid: notification.projectUuid,
                    organizationUuid: notification.organizationUuid,
                    createdByUserUuid: notification.userUuid,
                    partialFailure: true,
                    batchResult,
                },
            });
            await this.sendDeliveryFailureNotification(
                scheduler,
                batchResult,
                notification.projectUuid,
            );
        }

        return batchResult;
    }

    protected async syncSlackChannels(
        jobId: string,
        payload: SyncSlackChannelsPayload,
    ) {
        const { organizationUuid } = payload;

        await this.logWrapper(
            {
                task: SCHEDULER_TASKS.SYNC_SLACK_CHANNELS,
                jobId,
                scheduledTime: new Date(),
                details: {
                    organizationUuid,
                },
            },
            async () => this.slackClient.syncChannelsToCache(organizationUuid),
        );
    }
}
