import { includes } from 'es-toolkit/compat';
import {
    type AiAgentEvalRunJobPayload,
    type AiAgentReviewClassifierJobPayload,
    type AiAgentReviewRemediationCompileJobPayload,
    type AiAgentReviewRemediationPreviewJobPayload,
    type AiAgentReviewRemediationRunJobPayload,
    type AiAgentReviewWritebackJobPayload,
    type AiDeepResearchJobPayload,
    type AiWritebackSource,
    type ChartReference,
    type DashboardBlueprint,
    type DataAppClaudeEffort,
    type DataAppClaudeModel,
    type DataAppCodexModel,
    type DataAppCreationExperience,
    type DataAppInstructionInvestigateJobPayload,
    type DataAppInvestigateJobPayload,
    type DataAppTemplate,
    type SlackPromptJobPayload,
} from '../ee';
import { type UUID } from './api/uuid';
import { type SchedulerIndexCatalogJobPayload } from './catalog';
import { type UploadGsheetPayload } from './gdrive';
import { type NotificationEvent } from './notificationEvents';
import { type SwitchableChannelId } from './notificationPreferences';
import { type RenameResourcesPayload } from './rename';
import {
    type BackfillDefaultUserSpacesPayload,
    type CompileProjectPayload,
    type CopyPreviewContentPayload,
    type CreateReviewJiraIssuePayload,
    type CreateReviewLinearIssuePayload,
    type DownloadAsyncQueryResultsPayload,
    type EmailBatchNotificationPayload,
    type EmailNotificationPayload,
    type ExportContentPayload,
    type ExportCsvDashboardPayload,
    type ExportDocumentPdfPayload,
    type GoogleChatBatchNotificationPayload,
    type GoogleChatNotificationPayload,
    type GsheetsNotificationPayload,
    type IngestExternalSourceJobPayload,
    type ManagedAgentHeartbeatPayload,
    type MaterializePreAggregatePayload,
    type MsTeamsBatchNotificationPayload,
    type MsTeamsNotificationPayload,
    type PublishAnnouncementPayload,
    type ReplaceCustomFieldsPayload,
    type ScanApiSourceSchemaJobPayload,
    type ScheduledDeliveryPayload,
    type SchedulerCreateProjectWithCompilePayload,
    type SendContentReviewNotificationPayload,
    type SendReviewNotificationPayload,
    type SlackBatchNotificationPayload,
    type SlackNotificationPayload,
    type SyncSlackChannelsPayload,
    type TraceTaskBase,
    type ValidateProjectPayload,
} from './scheduler';
import {
    type SqlRunnerPayload,
    type SqlRunnerPivotQueryPayload,
} from './sqlRunner';

export type AppGeneratePipelineJobPayload = TraceTaskBase & {
    appUuid: string;
    version: number;
    prompt: string;
    // AI-generation surface for this version. Optional so jobs queued before this field
    // shipped remain valid while workers are rolling forward.
    creationExperience?: DataAppCreationExperience;
    template?: DataAppTemplate; // starter template selected on creation; absent on iteration
    /** @deprecated Use `fileIds` — still read so jobs enqueued before the
     *  rename keep working after a deploy. */
    imageIds?: string[];
    // Staged attachment ids (images, PDFs, text files). Type and filename are
    // resolved from the staged S3 object's ContentType/metadata at write time.
    fileIds?: string[];
    isIteration: boolean;
    // Upgrade-as-iteration: the worker destroys the app's sandbox (carrying
    // the Claude session best-effort) so this run cold-starts on the current
    // template image. Absent on ordinary jobs.
    isUpgrade?: boolean;
    /** Deterministic completion copy for upgrade surfaces that do not render
     *  the coding agent's final response (currently reusable chart types). */
    upgradeStatusMessage?: string;
    chartReferences?: ChartReference[];
    // Structural snapshot of the attached dashboard (tabs, tile layout,
    // filters). Written into the sandbox as a layout blueprint alongside the
    // flattened chartReferences. Absent when no dashboard was attached.
    dashboardBlueprint?: DashboardBlueprint;
    // Claude model the user picked for this version. Absent on jobs enqueued
    // before the picker shipped — the pipeline falls back to
    // DEFAULT_DATA_APP_CLAUDE_MODEL in that case.
    claudeModel?: DataAppClaudeModel;
    // Codex model selected for this version. Only used by Codex workers;
    // absent jobs fall back to DEFAULT_DATA_APP_CODEX_MODEL.
    codexModel?: DataAppCodexModel;
    // Reasoning effort resolved at enqueue time, where the app's template is
    // known. Absent on jobs enqueued before this field shipped — the pipeline
    // resolves it from the app row instead.
    claudeEffort?: DataAppClaudeEffort;
    // Theme (org design) resolved at enqueue time. `null` means no theme was
    // chosen and no org default exists — the worker skips the sandbox copy
    // and system-prompt augmentation entirely. Absent on jobs enqueued
    // before the theme picker shipped.
    designUuid?: string | null;
    // The AI agent tool call that started this build; the worker patches its
    // pending result on the terminal transition. Absent on builder-started jobs.
    aiAgentToolCall?: { promptUuid: string; toolCallId: string };
};

export type AppBuildFromSourceJobPayload = TraceTaskBase & {
    appUuid: string;
    version: number;
};

// `userUuid` is the version's creator, whom the capture renders as.
/**
 * @deprecated Automatic thumbnails are removed; the worker only drains jobs an
 * older release enqueued. Remove with the task next release.
 */
export type AppCaptureThumbnailJobPayload = TraceTaskBase & {
    appUuid: string;
    version: number;
};

export type AiWritebackPipelineJobPayload = TraceTaskBase & {
    agentPermissionsApply?: boolean;
    aiWritebackRunUuid: string;
    prompt: string;
    aiThreadUuid?: string;
    dbtSourceUuid?: string;
    prUrl?: string | null;
    startNewPullRequest?: boolean;
    source: AiWritebackSource;
};

export type AiDeepResearchPipelineJobPayload = TraceTaskBase &
    AiDeepResearchJobPayload;

export type AiAgentEditDbtProjectPipelineJobPayload = TraceTaskBase & {
    aiWritebackRunUuid: string;
    // Serializes back-to-back edits in the same thread: the pipeline job runs on
    // a per-thread graphile queue keyed by this, so a second edit waits for the
    // first to finish instead of racing it into the workstream lock.
    aiThreadUuid: string;
    promptUuid: string;
    isSlackPrompt: boolean;
    toolCallId: string;
    writebackPrompt: string;
    dbtSourceUuid?: string;
    source: AiWritebackSource;
    prUrl: string | null;
    startNewPullRequest: boolean | null;
    suppressWritebackPreview?: boolean;
    // A code mode script to save instead of a sandbox run; absent on jobs queued before it existed.
    script?: string | null;
};

export type MobilePushLiveActivityJobPayload = TraceTaskBase & {
    liveActivityUuid: UUID;
};

export const MOBILE_PUSH_LIVE_ACTIVITY_START_MAX_ATTEMPTS = 5;

export type MobilePushLiveActivityStartJobPayload = TraceTaskBase & {
    liveActivityStartAttemptUuid: UUID;
};

export type LearnSandboxCommandPayload = TraceTaskBase & {
    commandUuid: string;
    projectUuid: string;
    organizationUuid: string;
    userUuid: string;
};

export type CompactUsageEventsPayload = TraceTaskBase & {
    includeHistory?: boolean;
};

export type ReconcileAnalyticsContentPayload = Partial<TraceTaskBase>;

export type SyncAnalyticsContentPayload = Partial<TraceTaskBase> & {
    organizationUuid: string;
};

/** Compiles a Semantic Studio change's branch; only a compile for the latest request is kept. */
export type CompileSemanticStudioBranchPayload = TraceTaskBase & {
    workspaceUuid: string;
    compileRequestUuid: string;
};

export const EE_SCHEDULER_TASKS = {
    CHECK_SEMANTIC_LAYER_DRAFT_IMPACT: 'checkSemanticLayerDraftImpact',
    COMPILE_SEMANTIC_STUDIO_BRANCH: 'compileSemanticStudioBranch',
    RECONCILE_ANALYTICS_CONTENT: 'reconcileAnalyticsContent',
    SYNC_ANALYTICS_CONTENT: 'syncAnalyticsContent',
    SLACK_AI_PROMPT: 'slackAiPrompt',
    SLACK_AI_ARTIFACT_IMAGES: 'slackAiArtifactImages',
    SWEEP_SLACK_AI_ARTIFACT_IMAGES: 'sweepSlackAiArtifactImages',
    AI_AGENT_EVAL_RESULT: 'aiAgentEvalResult',
    AI_AGENT_REVIEW_CLASSIFIER: 'aiAgentReviewClassifier',
    AI_AGENT_REVIEW_WRITEBACK: 'aiAgentReviewWriteback',
    AI_AGENT_REVIEW_REMEDIATION_PREVIEW: 'aiAgentReviewRemediationPreview',
    AI_AGENT_REVIEW_REMEDIATION_COMPILE: 'aiAgentReviewRemediationCompile',
    AI_AGENT_REVIEW_REMEDIATION_RUN: 'aiAgentReviewRemediationRun',
    SEND_REVIEW_NOTIFICATION: 'sendReviewNotification',
    SEND_CONTENT_REVIEW_NOTIFICATION: 'sendContentReviewNotification',
    CREATE_REVIEW_JIRA_ISSUE: 'createReviewJiraIssue',
    CREATE_REVIEW_LINEAR_ISSUE: 'createReviewLinearIssue',
    APP_GENERATE_PIPELINE: 'appGeneratePipeline',
    APP_BUILD_FROM_SOURCE: 'appBuildFromSource',
    APP_CAPTURE_THUMBNAIL: 'appCaptureThumbnail',
    AI_WRITEBACK_PIPELINE: 'aiWritebackPipeline',
    AI_DEEP_RESEARCH: 'aiDeepResearch',
    DATA_APP_INVESTIGATE: 'dataAppInvestigate',
    DATA_APP_INSTRUCTION_INVESTIGATE: 'dataAppInstructionInvestigate',
    AI_AGENT_EDIT_DBT_PROJECT_PIPELINE: 'aiAgentEditDbtProjectPipeline',
    SWEEP_STALE_APP_LOCKS: 'sweepStaleAppLocks',
    SWEEP_STALE_AI_WRITEBACK_RUNS: 'sweepStaleAiWritebackRuns',
    SWEEP_STALE_AI_DEEP_RESEARCH_RUNS: 'sweepStaleAiDeepResearchRuns',
    SWEEP_STALE_AI_EVAL_RUNS: 'sweepStaleAiEvalRuns',
    SWEEP_AI_AGENT_MEMORY_THREADS: 'sweepAiAgentMemoryThreads',
    AI_AGENT_MEMORY_DISTILL: 'aiAgentMemoryDistill',
    CONSOLIDATE_AI_AGENT_MEMORIES: 'consolidateAiAgentMemories',
    CONSOLIDATE_AI_AGENT_MEMORY_PARTITION: 'consolidateAiAgentMemoryPartition',
    CLEAN_MCP_TOOL_CALLS: 'cleanMcpToolCalls',
    SUMMARIZE_QUERY_USAGE: 'summarizeQueryUsage',
    CLEAN_RATE_COUNTERS: 'cleanRateCounters',
    CLEAN_API_SOURCE_RATE_LIMITS: 'cleanApiSourceRateLimits',
    REBUILD_OUTDATED_API_SOURCE_EXPLORES: 'rebuildOutdatedApiSourceExplores',
    CLEAN_DATA_APP_ANALYSES: 'cleanDataAppAnalyses',
    CLEAN_AI_AGENT_THREADS: 'cleanAiAgentThreads',
    CLEAN_SCIM_REQUEST_LOGS: 'cleanScimRequestLogs',
    CLEAN_APP_STATE_HISTORY: 'cleanAppStateHistory',
    PUBLISH_ANNOUNCEMENT: 'publishAnnouncement',
    SWEEP_DUE_ANNOUNCEMENTS: 'sweepDueAnnouncements',
    SEND_AI_CREDIT_ALLOWANCE_ALERTS: 'sendAiCreditAllowanceAlerts',
    INGEST_EXTERNAL_SOURCE: 'ingestExternalSource',
    INGEST_EXTERNAL_SOURCE_ATTACHMENT: 'ingestExternalSourceAttachment',
    MAINTAIN_EXTERNAL_SOURCES: 'maintainExternalSources',
    SCAN_API_SOURCE_SCHEMA: 'scanApiSourceSchema',
    SWEEP_UNCLAIMED_AI_THREAD_FILES: 'sweepUnclaimedAiThreadFiles',
    MOBILE_PUSH_LIVE_ACTIVITY_START: 'mobilePushLiveActivityStart',
    MOBILE_PUSH_LIVE_ACTIVITY: 'mobilePushLiveActivity',
    SWEEP_MOBILE_PUSH_LIVE_ACTIVITIES: 'sweepMobilePushLiveActivities',
} as const;

export type SchedulerPauseNotice = {
    schedulerUuid: string;
    event: { type: 'deliveryPaused'; notificationId: string; reason: string };
};

export type SheetsFailureNotice = {
    schedulerUuid: string;
    event: { type: 'paused'; scheduledTime: string; reason: string };
};

export type SheetsFailureNoticePayload = SheetsFailureNotice &
    Partial<TraceTaskBase> & {
        channel: 'email' | 'slack';
    };

export type HandleNotificationEventPayload = TraceTaskBase & {
    event: NotificationEvent;
};

/** Whose waiting messages to send, and on which channel. */
export type NotificationDigestKey = {
    organizationUuid: string;
    userUuid: string;
    channel: SwitchableChannelId;
};

export const SCHEDULER_TASKS = {
    NOTIFY_RECIPIENTS: 'notifyRecipients',
    // Queued by the previous release; remove one release after NOTIFY_RECIPIENTS
    HANDLE_NOTIFICATION_EVENT: 'handleNotificationEvent',
    SEND_NOTIFICATION_DIGEST: 'sendNotificationDigest',
    NOTIFY_SCHEDULER_PAUSE_IN_APP: 'notifySchedulerPauseInApp',
    NOTIFY_SHEETS_FAILURE: 'notifySheetsFailure',
    NOTIFY_SHEETS_PAUSE_IN_APP: 'notifySheetsPauseInApp',
    HANDLE_SCHEDULED_DELIVERY: 'handleScheduledDelivery',
    // Legacy individual notification tasks (deprecated, kept for backwards compatibility)
    SEND_SLACK_NOTIFICATION: 'sendSlackNotification',
    SEND_EMAIL_NOTIFICATION: 'sendEmailNotification',
    SEND_MSTEAMS_NOTIFICATION: 'sendMsTeamsNotification',
    SEND_GOOGLE_CHAT_NOTIFICATION: 'sendGoogleChatNotification',
    // Batch notification tasks - one job per delivery type
    SEND_SLACK_BATCH_NOTIFICATION: 'sendSlackBatchNotification',
    SEND_EMAIL_BATCH_NOTIFICATION: 'sendEmailBatchNotification',
    SEND_MSTEAMS_BATCH_NOTIFICATION: 'sendMsTeamsBatchNotification',
    SEND_GOOGLE_CHAT_BATCH_NOTIFICATION: 'sendGoogleChatBatchNotification',
    UPLOAD_GSHEETS: 'uploadGsheets',
    UPLOAD_GSHEET_FROM_QUERY: 'uploadGsheetFromQuery',
    VALIDATE_PROJECT: 'validateProject',
    COMPILE_PROJECT: 'compileProject',
    COPY_PREVIEW_CONTENT: 'copyPreviewContent',
    CREATE_PROJECT_WITH_COMPILE: 'createProjectWithCompile',
    TEST_AND_COMPILE_PROJECT: 'testAndCompileProject',
    SQL_RUNNER: 'sqlRunner',
    SQL_RUNNER_PIVOT_QUERY: 'sqlRunnerPivotQuery',
    REPLACE_CUSTOM_FIELDS: 'replaceCustomFields',
    INDEX_CATALOG: 'indexCatalog',
    GENERATE_DAILY_JOBS: 'generateDailyJobs',
    EXPORT_CSV_DASHBOARD: 'exportCsvDashboard',
    EXPORT_CONTENT: 'exportContent',
    EXPORT_DOCUMENT_PDF: 'exportDocumentPdf',
    RENAME_RESOURCES: 'renameResources',
    MATERIALIZE_PRE_AGGREGATE: 'materializePreAggregate',
    CLEAN_QUERY_HISTORY: 'cleanQueryHistory',
    CLEAN_AI_USAGE_LEDGER: 'cleanAiUsageLedger',
    DOWNLOAD_ASYNC_QUERY_RESULTS: 'downloadAsyncQueryResults',
    SYNC_SLACK_CHANNELS: 'syncSlackChannels',
    GENERATE_SLACK_CHANNEL_SYNC_JOBS: 'generateSlackChannelSyncJobs',
    CHECK_FOR_STUCK_JOBS: 'checkForStuckJobs',
    CLEAN_DEPLOY_SESSIONS: 'cleanDeploySessions',
    MANAGED_AGENT_HEARTBEAT: 'managedAgentHeartbeat',
    CLEAN_EXPIRED_PREVIEWS: 'cleanExpiredPreviews',
    INGEST_PROJECT_CONTEXT: 'ingestProjectContext',
    COMPACT_USAGE_EVENTS: 'compactUsageEvents',
    BACKFILL_USAGE_QUERY_HISTORY: 'backfillUsageQueryHistory',
    POLL_EMAIL_WHITELABEL: 'pollEmailWhitelabelVerification',
    CLEAN_MOBILE_APP_LINKS: 'cleanMobileAppLinks',
    CLEAN_WAREHOUSE_CONNECT_CODES: 'cleanWarehouseConnectCodes',
    CLEAR_DUE_RESULTS_CACHES: 'clearDueResultsCaches',
    CLEAN_AGENT_CONNECTION_APPROVAL_REQUESTS:
        'cleanAgentConnectionApprovalRequests',
    RECONCILE_PLAYGROUND_BUNDLES: 'reconcilePlaygroundBundles',
    BACKFILL_DEFAULT_USER_SPACES: 'backfillDefaultUserSpaces',
    WARM_WAREHOUSE_TABLES_CACHE: 'warmWarehouseTablesCache',
    LEARN_SANDBOX_COMMAND: 'learnSandboxCommand',
    ...EE_SCHEDULER_TASKS,
} as const;

export const ALL_TASK_NAMES: SchedulerTaskName[] =
    Object.values(SCHEDULER_TASKS);

// Map each task to its payload type
export interface TaskPayloadMap {
    [SCHEDULER_TASKS.RECONCILE_ANALYTICS_CONTENT]: ReconcileAnalyticsContentPayload;
    [SCHEDULER_TASKS.SYNC_ANALYTICS_CONTENT]: SyncAnalyticsContentPayload;
    [SCHEDULER_TASKS.CHECK_SEMANTIC_LAYER_DRAFT_IMPACT]: TraceTaskBase;
    [SCHEDULER_TASKS.COMPILE_SEMANTIC_STUDIO_BRANCH]: CompileSemanticStudioBranchPayload;
    [SCHEDULER_TASKS.NOTIFY_RECIPIENTS]: HandleNotificationEventPayload;
    [SCHEDULER_TASKS.HANDLE_NOTIFICATION_EVENT]: HandleNotificationEventPayload;
    [SCHEDULER_TASKS.SEND_NOTIFICATION_DIGEST]: NotificationDigestKey &
        Partial<TraceTaskBase>;
    [SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY]: ScheduledDeliveryPayload;
    // Legacy individual notification tasks (deprecated)
    [SCHEDULER_TASKS.SEND_SLACK_NOTIFICATION]: SlackNotificationPayload;
    [SCHEDULER_TASKS.SEND_EMAIL_NOTIFICATION]: EmailNotificationPayload;
    [SCHEDULER_TASKS.SEND_MSTEAMS_NOTIFICATION]: MsTeamsNotificationPayload;
    [SCHEDULER_TASKS.SEND_GOOGLE_CHAT_NOTIFICATION]: GoogleChatNotificationPayload;
    // Batch notification tasks
    [SCHEDULER_TASKS.SEND_SLACK_BATCH_NOTIFICATION]: SlackBatchNotificationPayload;
    [SCHEDULER_TASKS.SEND_EMAIL_BATCH_NOTIFICATION]: EmailBatchNotificationPayload;
    [SCHEDULER_TASKS.SEND_MSTEAMS_BATCH_NOTIFICATION]: MsTeamsBatchNotificationPayload;
    [SCHEDULER_TASKS.SEND_GOOGLE_CHAT_BATCH_NOTIFICATION]: GoogleChatBatchNotificationPayload;
    [SCHEDULER_TASKS.NOTIFY_SCHEDULER_PAUSE_IN_APP]: SchedulerPauseNotice &
        Partial<TraceTaskBase>;
    [SCHEDULER_TASKS.NOTIFY_SHEETS_FAILURE]: SheetsFailureNoticePayload;
    [SCHEDULER_TASKS.NOTIFY_SHEETS_PAUSE_IN_APP]: SheetsFailureNotice &
        Partial<TraceTaskBase>;
    [SCHEDULER_TASKS.UPLOAD_GSHEETS]: GsheetsNotificationPayload;
    [SCHEDULER_TASKS.UPLOAD_GSHEET_FROM_QUERY]: UploadGsheetPayload;
    [SCHEDULER_TASKS.VALIDATE_PROJECT]: ValidateProjectPayload;
    [SCHEDULER_TASKS.COMPILE_PROJECT]: CompileProjectPayload;
    [SCHEDULER_TASKS.COPY_PREVIEW_CONTENT]: CopyPreviewContentPayload;
    [SCHEDULER_TASKS.CREATE_PROJECT_WITH_COMPILE]: SchedulerCreateProjectWithCompilePayload;
    [SCHEDULER_TASKS.TEST_AND_COMPILE_PROJECT]: CompileProjectPayload;
    [SCHEDULER_TASKS.SQL_RUNNER]: SqlRunnerPayload;
    [SCHEDULER_TASKS.SQL_RUNNER_PIVOT_QUERY]: SqlRunnerPivotQueryPayload;
    [SCHEDULER_TASKS.REPLACE_CUSTOM_FIELDS]: ReplaceCustomFieldsPayload;
    [SCHEDULER_TASKS.INDEX_CATALOG]: SchedulerIndexCatalogJobPayload;
    [SCHEDULER_TASKS.GENERATE_DAILY_JOBS]: TraceTaskBase;
    [SCHEDULER_TASKS.EXPORT_CSV_DASHBOARD]: ExportCsvDashboardPayload;
    [SCHEDULER_TASKS.EXPORT_CONTENT]: ExportContentPayload;
    [SCHEDULER_TASKS.EXPORT_DOCUMENT_PDF]: ExportDocumentPdfPayload;
    [SCHEDULER_TASKS.SLACK_AI_PROMPT]: SlackPromptJobPayload;
    [SCHEDULER_TASKS.SLACK_AI_ARTIFACT_IMAGES]: SlackPromptJobPayload;
    [SCHEDULER_TASKS.SWEEP_SLACK_AI_ARTIFACT_IMAGES]: TraceTaskBase;
    [SCHEDULER_TASKS.RENAME_RESOURCES]: RenameResourcesPayload;
    [SCHEDULER_TASKS.MATERIALIZE_PRE_AGGREGATE]: MaterializePreAggregatePayload;
    [SCHEDULER_TASKS.CLEAN_QUERY_HISTORY]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_AI_USAGE_LEDGER]: TraceTaskBase;
    [SCHEDULER_TASKS.DOWNLOAD_ASYNC_QUERY_RESULTS]: DownloadAsyncQueryResultsPayload;
    [SCHEDULER_TASKS.SYNC_SLACK_CHANNELS]: SyncSlackChannelsPayload;
    [SCHEDULER_TASKS.GENERATE_SLACK_CHANNEL_SYNC_JOBS]: TraceTaskBase;
    [SCHEDULER_TASKS.CHECK_FOR_STUCK_JOBS]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_DEPLOY_SESSIONS]: TraceTaskBase;
    [SCHEDULER_TASKS.MANAGED_AGENT_HEARTBEAT]: ManagedAgentHeartbeatPayload;
    [SCHEDULER_TASKS.CLEAN_EXPIRED_PREVIEWS]: TraceTaskBase;
    [SCHEDULER_TASKS.INGEST_PROJECT_CONTEXT]: TraceTaskBase;
    [SCHEDULER_TASKS.COMPACT_USAGE_EVENTS]: CompactUsageEventsPayload;
    [SCHEDULER_TASKS.BACKFILL_USAGE_QUERY_HISTORY]: TraceTaskBase;
    [SCHEDULER_TASKS.POLL_EMAIL_WHITELABEL]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_MOBILE_APP_LINKS]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_WAREHOUSE_CONNECT_CODES]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAR_DUE_RESULTS_CACHES]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_AGENT_CONNECTION_APPROVAL_REQUESTS]: TraceTaskBase;
    [SCHEDULER_TASKS.RECONCILE_PLAYGROUND_BUNDLES]: TraceTaskBase;
    [SCHEDULER_TASKS.BACKFILL_DEFAULT_USER_SPACES]: BackfillDefaultUserSpacesPayload;
    [SCHEDULER_TASKS.WARM_WAREHOUSE_TABLES_CACHE]: TraceTaskBase;
    [SCHEDULER_TASKS.LEARN_SANDBOX_COMMAND]: LearnSandboxCommandPayload;
    [SCHEDULER_TASKS.AI_AGENT_EVAL_RESULT]: AiAgentEvalRunJobPayload;
    [SCHEDULER_TASKS.AI_AGENT_REVIEW_CLASSIFIER]: AiAgentReviewClassifierJobPayload;
    [SCHEDULER_TASKS.AI_AGENT_REVIEW_WRITEBACK]: AiAgentReviewWritebackJobPayload;
    [SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_PREVIEW]: AiAgentReviewRemediationPreviewJobPayload;
    [SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_COMPILE]: AiAgentReviewRemediationCompileJobPayload;
    [SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_RUN]: AiAgentReviewRemediationRunJobPayload;
    [SCHEDULER_TASKS.DATA_APP_INVESTIGATE]: DataAppInvestigateJobPayload;
    [SCHEDULER_TASKS.DATA_APP_INSTRUCTION_INVESTIGATE]: DataAppInstructionInvestigateJobPayload;
    [SCHEDULER_TASKS.SEND_REVIEW_NOTIFICATION]: SendReviewNotificationPayload;
    [SCHEDULER_TASKS.SEND_CONTENT_REVIEW_NOTIFICATION]: SendContentReviewNotificationPayload;
    [SCHEDULER_TASKS.CREATE_REVIEW_JIRA_ISSUE]: CreateReviewJiraIssuePayload;
    [SCHEDULER_TASKS.CREATE_REVIEW_LINEAR_ISSUE]: CreateReviewLinearIssuePayload;
    [SCHEDULER_TASKS.APP_GENERATE_PIPELINE]: AppGeneratePipelineJobPayload;
    [SCHEDULER_TASKS.APP_BUILD_FROM_SOURCE]: AppBuildFromSourceJobPayload;
    [SCHEDULER_TASKS.APP_CAPTURE_THUMBNAIL]: AppCaptureThumbnailJobPayload;
    [SCHEDULER_TASKS.SWEEP_STALE_APP_LOCKS]: TraceTaskBase;
    [SCHEDULER_TASKS.SWEEP_STALE_AI_WRITEBACK_RUNS]: TraceTaskBase;
    [SCHEDULER_TASKS.SWEEP_STALE_AI_DEEP_RESEARCH_RUNS]: TraceTaskBase;
    [SCHEDULER_TASKS.SWEEP_STALE_AI_EVAL_RUNS]: TraceTaskBase;
    [SCHEDULER_TASKS.SWEEP_AI_AGENT_MEMORY_THREADS]: TraceTaskBase;
    [SCHEDULER_TASKS.AI_AGENT_MEMORY_DISTILL]: TraceTaskBase;
    [SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORIES]: TraceTaskBase;
    [SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORY_PARTITION]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_MCP_TOOL_CALLS]: TraceTaskBase;
    [SCHEDULER_TASKS.SUMMARIZE_QUERY_USAGE]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_RATE_COUNTERS]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_API_SOURCE_RATE_LIMITS]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_DATA_APP_ANALYSES]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_AI_AGENT_THREADS]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_SCIM_REQUEST_LOGS]: TraceTaskBase;
    [SCHEDULER_TASKS.CLEAN_APP_STATE_HISTORY]: TraceTaskBase;
    [SCHEDULER_TASKS.PUBLISH_ANNOUNCEMENT]: PublishAnnouncementPayload;
    [SCHEDULER_TASKS.SWEEP_DUE_ANNOUNCEMENTS]: TraceTaskBase;
    [SCHEDULER_TASKS.SEND_AI_CREDIT_ALLOWANCE_ALERTS]: TraceTaskBase;
    [SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE]: IngestExternalSourceJobPayload;
    [SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE_ATTACHMENT]: IngestExternalSourceJobPayload;
    [SCHEDULER_TASKS.MAINTAIN_EXTERNAL_SOURCES]: Record<string, never>;
    [SCHEDULER_TASKS.REBUILD_OUTDATED_API_SOURCE_EXPLORES]: Record<
        string,
        never
    >;
    [SCHEDULER_TASKS.SCAN_API_SOURCE_SCHEMA]: ScanApiSourceSchemaJobPayload;
    [SCHEDULER_TASKS.SWEEP_UNCLAIMED_AI_THREAD_FILES]: Record<string, never>;
    [SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY_START]: MobilePushLiveActivityStartJobPayload;
    [SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY]: MobilePushLiveActivityJobPayload;
    [SCHEDULER_TASKS.SWEEP_MOBILE_PUSH_LIVE_ACTIVITIES]: Record<string, never>;
    [SCHEDULER_TASKS.AI_WRITEBACK_PIPELINE]: AiWritebackPipelineJobPayload;
    [SCHEDULER_TASKS.AI_DEEP_RESEARCH]: AiDeepResearchPipelineJobPayload;
    [SCHEDULER_TASKS.AI_AGENT_EDIT_DBT_PROJECT_PIPELINE]: AiAgentEditDbtProjectPipelineJobPayload;
}

export interface EETaskPayloadMap {
    [EE_SCHEDULER_TASKS.RECONCILE_ANALYTICS_CONTENT]: ReconcileAnalyticsContentPayload;
    [EE_SCHEDULER_TASKS.SYNC_ANALYTICS_CONTENT]: SyncAnalyticsContentPayload;
    [EE_SCHEDULER_TASKS.CHECK_SEMANTIC_LAYER_DRAFT_IMPACT]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.COMPILE_SEMANTIC_STUDIO_BRANCH]: CompileSemanticStudioBranchPayload;
    [EE_SCHEDULER_TASKS.SLACK_AI_PROMPT]: SlackPromptJobPayload;
    [EE_SCHEDULER_TASKS.SLACK_AI_ARTIFACT_IMAGES]: SlackPromptJobPayload;
    [EE_SCHEDULER_TASKS.SWEEP_SLACK_AI_ARTIFACT_IMAGES]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.AI_AGENT_EVAL_RESULT]: AiAgentEvalRunJobPayload;
    [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_CLASSIFIER]: AiAgentReviewClassifierJobPayload;
    [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_WRITEBACK]: AiAgentReviewWritebackJobPayload;
    [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_PREVIEW]: AiAgentReviewRemediationPreviewJobPayload;
    [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_COMPILE]: AiAgentReviewRemediationCompileJobPayload;
    [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_RUN]: AiAgentReviewRemediationRunJobPayload;
    [EE_SCHEDULER_TASKS.DATA_APP_INVESTIGATE]: DataAppInvestigateJobPayload;
    [EE_SCHEDULER_TASKS.DATA_APP_INSTRUCTION_INVESTIGATE]: DataAppInstructionInvestigateJobPayload;
    [EE_SCHEDULER_TASKS.SEND_REVIEW_NOTIFICATION]: SendReviewNotificationPayload;
    [EE_SCHEDULER_TASKS.SEND_CONTENT_REVIEW_NOTIFICATION]: SendContentReviewNotificationPayload;
    [EE_SCHEDULER_TASKS.CREATE_REVIEW_JIRA_ISSUE]: CreateReviewJiraIssuePayload;
    [EE_SCHEDULER_TASKS.CREATE_REVIEW_LINEAR_ISSUE]: CreateReviewLinearIssuePayload;
    [EE_SCHEDULER_TASKS.APP_GENERATE_PIPELINE]: AppGeneratePipelineJobPayload;
    [EE_SCHEDULER_TASKS.APP_BUILD_FROM_SOURCE]: AppBuildFromSourceJobPayload;
    [EE_SCHEDULER_TASKS.APP_CAPTURE_THUMBNAIL]: AppCaptureThumbnailJobPayload;
    [EE_SCHEDULER_TASKS.SWEEP_STALE_APP_LOCKS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.SWEEP_STALE_AI_WRITEBACK_RUNS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.SWEEP_STALE_AI_DEEP_RESEARCH_RUNS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.SWEEP_STALE_AI_EVAL_RUNS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.SWEEP_AI_AGENT_MEMORY_THREADS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.AI_AGENT_MEMORY_DISTILL]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORIES]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORY_PARTITION]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.CLEAN_MCP_TOOL_CALLS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.SUMMARIZE_QUERY_USAGE]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.CLEAN_RATE_COUNTERS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.CLEAN_API_SOURCE_RATE_LIMITS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.CLEAN_DATA_APP_ANALYSES]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.CLEAN_AI_AGENT_THREADS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.CLEAN_SCIM_REQUEST_LOGS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.CLEAN_APP_STATE_HISTORY]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.PUBLISH_ANNOUNCEMENT]: PublishAnnouncementPayload;
    [EE_SCHEDULER_TASKS.SWEEP_DUE_ANNOUNCEMENTS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.SEND_AI_CREDIT_ALLOWANCE_ALERTS]: TraceTaskBase;
    [EE_SCHEDULER_TASKS.AI_WRITEBACK_PIPELINE]: AiWritebackPipelineJobPayload;
    [EE_SCHEDULER_TASKS.AI_DEEP_RESEARCH]: AiDeepResearchPipelineJobPayload;
    [EE_SCHEDULER_TASKS.AI_AGENT_EDIT_DBT_PROJECT_PIPELINE]: AiAgentEditDbtProjectPipelineJobPayload;
    [EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE]: IngestExternalSourceJobPayload;
    [EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE_ATTACHMENT]: IngestExternalSourceJobPayload;
    [EE_SCHEDULER_TASKS.MAINTAIN_EXTERNAL_SOURCES]: Record<string, never>;
    [EE_SCHEDULER_TASKS.REBUILD_OUTDATED_API_SOURCE_EXPLORES]: Record<
        string,
        never
    >;
    [EE_SCHEDULER_TASKS.SCAN_API_SOURCE_SCHEMA]: ScanApiSourceSchemaJobPayload;
    [EE_SCHEDULER_TASKS.SWEEP_UNCLAIMED_AI_THREAD_FILES]: Record<string, never>;
    [EE_SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY_START]: MobilePushLiveActivityStartJobPayload;
    [EE_SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY]: MobilePushLiveActivityJobPayload;
    [EE_SCHEDULER_TASKS.SWEEP_MOBILE_PUSH_LIVE_ACTIVITIES]: Record<
        string,
        never
    >;
}

export type SchedulerTaskName =
    (typeof SCHEDULER_TASKS)[keyof typeof SCHEDULER_TASKS];

export const isSchedulerTaskName = (task: string): task is SchedulerTaskName =>
    includes(ALL_TASK_NAMES, task); // Had to use includes to avoid type error from Object.values().includes(string) related to union types https://github.com/microsoft/TypeScript/issues/46186
