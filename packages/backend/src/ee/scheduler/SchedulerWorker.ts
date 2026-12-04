import {
    ConflictError,
    EE_SCHEDULER_TASKS,
    getErrorMessage,
    getManagedAgentScheduleCron,
    isSchedulerTaskName,
    JobPriority,
    PersistentDownloadFileAccessMode,
    SCHEDULER_TASKS,
    SchedulerJobStatus,
    type AnonymousAccount,
    type SessionUser,
} from '@lightdash/common';
import Logger from '../../logging/logger';
import { type ContentReviewRequestModel } from '../../models/ContentReviewRequestModel';
import { type ContentReviewSettingsModel } from '../../models/ContentReviewSettingsModel';
import { type OpenIdIdentityModel } from '../../models/OpenIdIdentitiesModel';
import { type ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { type UserModel } from '../../models/UserModel';
import { SchedulerClient } from '../../scheduler/SchedulerClient';
import { tryJobOrTimeout } from '../../scheduler/SchedulerJobTimeout';
import {
    SchedulerWorker,
    SchedulerWorkerArguments,
} from '../../scheduler/SchedulerWorker';
import { TypedEETaskList } from '../../scheduler/types';
import { type JiraAppService } from '../../services/JiraAppService/JiraAppService';
import { type LinearAppService } from '../../services/LinearAppService/LinearAppService';
import { type IncrementalCompileResult } from '../../services/ProjectService/ProjectService';
import { toFailedScan } from '../../services/QuerySourceService/live/integrations/postHog/catalog';
import { type AiAgentReviewClassifierModel } from '../models/AiAgentReviewClassifierModel';
import { type AiAgentReviewNotificationModel } from '../models/AiAgentReviewNotificationModel';
import { type AiOrganizationSettingsModel } from '../models/AiOrganizationSettingsModel';
import { type AppStateModel } from '../models/AppStateModel';
import {
    API_SOURCE_SCHEMA_SCAN_TIMEOUT_MS,
    type ExternalConnectionModel,
} from '../models/ExternalConnectionModel';
import { type McpToolCallModel } from '../models/McpToolCallModel';
import { type ScimRequestLogModel } from '../models/ScimRequestLogModel';
import { AiAgentAdminService } from '../services/AiAgentAdminService';
import { AiAgentMemoryService } from '../services/AiAgentMemoryService/AiAgentMemoryService';
import { AiAgentReviewClassifierService } from '../services/AiAgentReviewClassifierService';
import { type AiAgentReviewNotificationService } from '../services/AiAgentReviewNotificationService';
import { AiAgentService } from '../services/AiAgentService/AiAgentService';
import { type AiDeepResearchService } from '../services/AiDeepResearchService/AiDeepResearchService';
import type { AiThreadFileService } from '../services/AiThreadFileService';
import type { AiWritebackService } from '../services/AiWritebackService/AiWritebackService';
import type { AnalyticsProjectService } from '../services/AnalyticsProjectService/AnalyticsProjectService';
import { AppGenerateService } from '../services/AppGenerateService/AppGenerateService';
import type { DataAppAnalysisService } from '../services/DataAppAnalysisService/DataAppAnalysisService';
import type { EmbedService } from '../services/EmbedService/EmbedService';
import type { ExternalConnectionService } from '../services/ExternalConnectionService/ExternalConnectionService';
import type { ExternalSourceService } from '../services/ExternalSourceService/ExternalSourceService';
import { ManagedAgentService } from '../services/ManagedAgentService/ManagedAgentService';
import { type MobilePushNotificationService } from '../services/MobilePushNotificationService/MobilePushNotificationService';
import { ProjectContextService } from '../services/ProjectContextService/ProjectContextService';
import type { ProjectHomepageService } from '../services/ProjectHomepageService';
import { type IncrementalDbtCompileService } from '../services/SemanticStudioService/IncrementalDbtCompileService';
import { type SemanticStudioCheckoutService } from '../services/SemanticStudioService/SemanticStudioCheckoutService';
import { type SemanticStudioService } from '../services/SemanticStudioService/SemanticStudioService';
import { createReviewJiraIssue } from './tasks/createReviewJiraIssue';
import { createReviewLinearIssue } from './tasks/createReviewLinearIssue';
import { scanApiSourceSchema } from './tasks/scanApiSourceSchema';
import { sendContentReviewNotification } from './tasks/sendContentReviewNotification';
import { sendReviewNotification } from './tasks/sendReviewNotification';

const MCP_TOOL_CALL_RETENTION_DAYS = 90;
const AI_THREAD_RETENTION_CLEANUP_BATCH_SIZE = 500;
const AI_AGENT_EVAL_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
const AI_AGENT_REVIEW_REMEDIATION_RUN_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
const DATA_APP_INVESTIGATE_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes
const AI_AGENT_REVIEW_CLASSIFIER_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes
const AI_AGENT_REVIEW_WRITEBACK_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const AI_AGENT_MEMORY_LLM_TIMEOUT_MS = 4 * 60 * 1000; // 4 minutes
const AI_AGENT_MEMORY_DISTILL_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const AI_AGENT_MEMORY_SWEEP_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
// Two curator attempts at the per-call ceiling, plus reads and the apply.
const AI_AGENT_MEMORY_CONSOLIDATE_LLM_TIMEOUT_MS = 25 * 60 * 1000; // 25 minutes
const AI_AGENT_MEMORY_CONSOLIDATE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const APP_GENERATE_TIMEOUT_MS = 60 * 60 * 1000; // 60 minutes
const AI_WRITEBACK_TIMEOUT_MS = 30 * 60 * 1000;
const EXTERNAL_SOURCE_INGEST_TIMEOUT_MS = 30 * 60 * 1000;

type CommercialSchedulerWorkerArguments = SchedulerWorkerArguments & {
    analyticsProjectService: Pick<
        AnalyticsProjectService,
        'reconcileContent' | 'syncContent'
    >;
    aiAgentService: AiAgentService;
    semanticStudioService: SemanticStudioService;
    semanticStudioCheckoutService: SemanticStudioCheckoutService;
    incrementalDbtCompileService: IncrementalDbtCompileService;
    dataAppAnalysisService: DataAppAnalysisService;
    aiAgentMemoryService: AiAgentMemoryService;
    aiWritebackService: AiWritebackService;
    aiDeepResearchService: AiDeepResearchService;
    aiAgentReviewClassifierService: AiAgentReviewClassifierService;
    aiAgentReviewClassifierModel: AiAgentReviewClassifierModel;
    aiAgentReviewNotificationModel: AiAgentReviewNotificationModel;
    aiOrganizationSettingsModel: AiOrganizationSettingsModel;
    aiAgentReviewNotificationService: AiAgentReviewNotificationService;
    jiraAppService: JiraAppService;
    linearAppService: LinearAppService;
    aiAgentAdminService: AiAgentAdminService;
    embedService: EmbedService;
    managedAgentService: ManagedAgentService;
    appGenerateService: AppGenerateService;
    projectContextService: ProjectContextService;
    projectModel: ProjectModel;
    openIdIdentityModel: OpenIdIdentityModel;
    mcpToolCallModel: McpToolCallModel;
    externalConnectionModel: ExternalConnectionModel;
    scimRequestLogModel: ScimRequestLogModel;
    appStateModel: AppStateModel;
    projectHomepageService: Pick<
        ProjectHomepageService,
        'publishScheduledAnnouncement' | 'sweepDueAnnouncements'
    >;
    externalSourceService: Pick<
        ExternalSourceService,
        'runIngest' | 'markIngestError' | 'maintain'
    >;
    aiThreadFileService: Pick<AiThreadFileService, 'sweepExpiredUnclaimed'>;
    externalConnectionService: Pick<
        ExternalConnectionService,
        'scanApiSourceSchema' | 'rebuildOutdatedApiSourceExplores'
    >;
    mobilePushNotificationService: Pick<
        MobilePushNotificationService,
        | 'deliverLiveActivityStart'
        | 'reconcileLiveActivity'
        | 'sweepLiveActivities'
    >;
    contentReviewRequestModel: ContentReviewRequestModel;
    contentReviewSettingsModel: ContentReviewSettingsModel;
    userModel: UserModel;
    sendAiCreditAllowanceAlerts: () => Promise<void>;
    findAiUsageLedgerRetainedOrganizations: () => Promise<string[]>;
};

const API_SOURCE_RATE_LIMIT_RETENTION_MS = 2 * 24 * 60 * 60 * 1000;

export class CommercialSchedulerWorker extends SchedulerWorker {
    // Saves this worker is running, so one a shutdown cuts short fails now and not when the sweep finds it.
    private readonly activeWritebackRuns = new Map<
        string,
        { promptUuid: string; toolCallId: string }
    >();

    async stop() {
        await super.stop();
        await Promise.all(
            [...this.activeWritebackRuns].map(
                async ([aiWritebackRunUuid, { promptUuid, toolCallId }]) => {
                    try {
                        const marked =
                            await this.aiWritebackService.markRunInterrupted(
                                aiWritebackRunUuid,
                            );
                        if (!marked) return;
                        await this.aiAgentService.markEditDbtProjectToolResultError(
                            promptUuid,
                            toolCallId,
                            'Error running AI writeback: the run stopped unexpectedly before it finished.',
                        );
                    } catch (error) {
                        Logger.warn(
                            `Failed to fail interrupted writeback run ${aiWritebackRunUuid}: ${getErrorMessage(error)}`,
                        );
                    }
                },
            ),
        );
    }

    protected readonly analyticsProjectService: CommercialSchedulerWorkerArguments['analyticsProjectService'];

    protected readonly aiAgentService: AiAgentService;

    protected readonly semanticStudioService: SemanticStudioService;

    protected readonly semanticStudioCheckoutService: SemanticStudioCheckoutService;

    protected readonly incrementalDbtCompileService: IncrementalDbtCompileService;

    protected readonly dataAppAnalysisService: DataAppAnalysisService;

    protected readonly aiAgentMemoryService: AiAgentMemoryService;

    protected readonly aiWritebackService: AiWritebackService;

    protected readonly aiDeepResearchService: AiDeepResearchService;

    protected readonly aiAgentReviewClassifierService: AiAgentReviewClassifierService;

    protected readonly aiAgentReviewClassifierModel: AiAgentReviewClassifierModel;

    protected readonly aiAgentReviewNotificationModel: AiAgentReviewNotificationModel;

    protected readonly aiOrganizationSettingsModel: AiOrganizationSettingsModel;

    protected readonly aiAgentReviewNotificationService: AiAgentReviewNotificationService;

    protected readonly jiraAppService: JiraAppService;

    protected readonly linearAppService: LinearAppService;

    protected readonly aiAgentAdminService: AiAgentAdminService;

    protected readonly embedService: EmbedService;

    protected readonly managedAgentService: ManagedAgentService;

    protected readonly appGenerateService: AppGenerateService;

    protected readonly projectContextService: ProjectContextService;

    protected readonly projectModel: ProjectModel;

    protected readonly openIdIdentityModel: OpenIdIdentityModel;

    protected readonly mcpToolCallModel: McpToolCallModel;

    protected readonly externalConnectionModel: ExternalConnectionModel;

    protected readonly scimRequestLogModel: ScimRequestLogModel;

    protected readonly appStateModel: AppStateModel;

    protected readonly projectHomepageService: CommercialSchedulerWorkerArguments['projectHomepageService'];

    protected readonly externalSourceService: CommercialSchedulerWorkerArguments['externalSourceService'];

    protected readonly aiThreadFileService: CommercialSchedulerWorkerArguments['aiThreadFileService'];

    protected readonly externalConnectionService: CommercialSchedulerWorkerArguments['externalConnectionService'];

    protected readonly mobilePushNotificationService: CommercialSchedulerWorkerArguments['mobilePushNotificationService'];

    protected readonly contentReviewRequestModel: ContentReviewRequestModel;

    protected readonly contentReviewSettingsModel: ContentReviewSettingsModel;

    protected readonly userModel: UserModel;

    private readonly sendAiCreditAllowanceAlerts: () => Promise<void>;

    private readonly findRetainedOrganizations: () => Promise<string[]>;

    constructor(args: CommercialSchedulerWorkerArguments) {
        super(args);
        this.analyticsProjectService = args.analyticsProjectService;
        this.aiAgentService = args.aiAgentService;
        this.semanticStudioService = args.semanticStudioService;
        this.semanticStudioCheckoutService = args.semanticStudioCheckoutService;
        this.incrementalDbtCompileService = args.incrementalDbtCompileService;
        this.dataAppAnalysisService = args.dataAppAnalysisService;
        this.aiAgentMemoryService = args.aiAgentMemoryService;
        this.aiWritebackService = args.aiWritebackService;
        this.aiDeepResearchService = args.aiDeepResearchService;
        this.aiAgentReviewClassifierService =
            args.aiAgentReviewClassifierService;
        this.aiAgentReviewClassifierModel = args.aiAgentReviewClassifierModel;
        this.aiAgentReviewNotificationModel =
            args.aiAgentReviewNotificationModel;
        this.aiOrganizationSettingsModel = args.aiOrganizationSettingsModel;
        this.aiAgentReviewNotificationService =
            args.aiAgentReviewNotificationService;
        this.jiraAppService = args.jiraAppService;
        this.linearAppService = args.linearAppService;
        this.aiAgentAdminService = args.aiAgentAdminService;
        this.embedService = args.embedService;
        this.managedAgentService = args.managedAgentService;
        this.appGenerateService = args.appGenerateService;
        this.projectContextService = args.projectContextService;
        this.projectModel = args.projectModel;
        this.openIdIdentityModel = args.openIdIdentityModel;
        this.mcpToolCallModel = args.mcpToolCallModel;
        this.externalConnectionModel = args.externalConnectionModel;
        this.scimRequestLogModel = args.scimRequestLogModel;
        this.appStateModel = args.appStateModel;
        this.projectHomepageService = args.projectHomepageService;
        this.externalSourceService = args.externalSourceService;
        this.aiThreadFileService = args.aiThreadFileService;
        this.externalConnectionService = args.externalConnectionService;
        this.mobilePushNotificationService = args.mobilePushNotificationService;
        this.contentReviewRequestModel = args.contentReviewRequestModel;
        this.contentReviewSettingsModel = args.contentReviewSettingsModel;
        this.userModel = args.userModel;
        this.sendAiCreditAllowanceAlerts = args.sendAiCreditAllowanceAlerts;
        this.findRetainedOrganizations =
            args.findAiUsageLedgerRetainedOrganizations;
    }

    protected findAiUsageLedgerRetainedOrganizations(): Promise<string[]> {
        return this.findRetainedOrganizations();
    }

    protected compileIncrementally(
        user: SessionUser,
        projectUuid: string,
        jobUuid: string,
    ): Promise<IncrementalCompileResult | null> {
        return this.incrementalDbtCompileService.compileAfterMerge(
            user,
            projectUuid,
            jobUuid,
        );
    }

    protected getCronItems() {
        return [
            ...super.getCronItems(),
            {
                task: EE_SCHEDULER_TASKS.SWEEP_SLACK_AI_ARTIFACT_IMAGES,
                pattern: '* * * * *',
                options: { backfillPeriod: 5 * 60 * 1000, maxAttempts: 1 },
            },
            {
                task: EE_SCHEDULER_TASKS.MAINTAIN_EXTERNAL_SOURCES,
                pattern: '*/5 * * * *',
                options: {
                    backfillPeriod: 10 * 60 * 1000,
                    maxAttempts: 3,
                },
            },
            {
                // A cron rather than a startup job: graphile runs each tick
                // once across workers, a failed source is retried next tick,
                // and a rollback is repaired the same way.
                task: EE_SCHEDULER_TASKS.REBUILD_OUTDATED_API_SOURCE_EXPLORES,
                pattern: '*/15 * * * *',
                options: {
                    backfillPeriod: 0,
                    maxAttempts: 1,
                    priority: JobPriority.LOW,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.SWEEP_UNCLAIMED_AI_THREAD_FILES,
                pattern: '15 * * * *', // Hourly
                options: {
                    backfillPeriod: 60 * 60 * 1000,
                    maxAttempts: 1,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.SWEEP_STALE_APP_LOCKS,
                pattern: '*/2 * * * *', // Every 2 minutes
                options: {
                    backfillPeriod: 5 * 60 * 1000, // 5 min
                    maxAttempts: 1,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.SEND_AI_CREDIT_ALLOWANCE_ALERTS,
                pattern: '*/5 * * * *',
                options: {
                    backfillPeriod: 10 * 60 * 1000,
                    maxAttempts: 1,
                },
            },
            {
                // Backstop for scheduled announcement publishes whose one-shot
                // job was lost (deploy, crash): late, never lost.
                task: EE_SCHEDULER_TASKS.SWEEP_DUE_ANNOUNCEMENTS,
                pattern: '*/10 * * * *', // Every 10 minutes
                options: {
                    backfillPeriod: 10 * 60 * 1000, // 10 min
                    maxAttempts: 1,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.SWEEP_STALE_AI_WRITEBACK_RUNS,
                pattern: '*/2 * * * *', // Every 2 minutes
                options: {
                    backfillPeriod: 5 * 60 * 1000, // 5 min
                    maxAttempts: 1,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.SWEEP_STALE_AI_EVAL_RUNS,
                pattern: '*/2 * * * *',
                options: {
                    backfillPeriod: 5 * 60 * 1000,
                    maxAttempts: 1,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.SWEEP_STALE_AI_DEEP_RESEARCH_RUNS,
                pattern: '*/2 * * * *',
                options: {
                    backfillPeriod: 5 * 60 * 1000,
                    maxAttempts: 1,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.SWEEP_AI_AGENT_MEMORY_THREADS,
                pattern: '0 */3 * * *',
                options: {
                    backfillPeriod: 6 * 60 * 60 * 1000,
                    maxAttempts: 1,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.SWEEP_MOBILE_PUSH_LIVE_ACTIVITIES,
                pattern: '*/2 * * * *',
                options: {
                    backfillPeriod: 5 * 60 * 1000,
                    maxAttempts: 1,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORIES,
                pattern: '30 1 * * *', // 01:30 UTC daily
                options: {
                    backfillPeriod: 24 * 60 * 60 * 1000, // 24 hours
                    maxAttempts: 1,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.CLEAN_MCP_TOOL_CALLS,
                pattern: '45 0 * * *', // 00:45 UTC daily
                options: {
                    backfillPeriod: 24 * 3600 * 1000, // 24 hours in ms
                    maxAttempts: 3,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.SUMMARIZE_QUERY_USAGE,
                pattern: '5 1 * * *', // 01:05 UTC daily, after the midnight Autopilot runs
                options: {
                    backfillPeriod: 24 * 3600 * 1000,
                    maxAttempts: 3,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.CLEAN_RATE_COUNTERS,
                pattern: '50 0 * * *', // 00:50 UTC daily
                options: {
                    backfillPeriod: 24 * 3600 * 1000,
                    maxAttempts: 3,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.CLEAN_API_SOURCE_RATE_LIMITS,
                pattern: '20 1 * * *', // 01:20 UTC daily
                options: {
                    backfillPeriod: 24 * 3600 * 1000,
                    maxAttempts: 3,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.CLEAN_DATA_APP_ANALYSES,
                pattern: '55 0 * * *', // 00:55 UTC daily
                options: {
                    backfillPeriod: 24 * 3600 * 1000,
                    maxAttempts: 3,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.CLEAN_AI_AGENT_THREADS,
                pattern: '17 * * * *',
                options: {
                    backfillPeriod: 2 * 60 * 60 * 1000,
                    maxAttempts: 3,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.CLEAN_SCIM_REQUEST_LOGS,
                pattern: '10 2 * * *', // 02:10 UTC daily
                options: {
                    backfillPeriod: 24 * 3600 * 1000, // 24 hours in ms
                    maxAttempts: 3,
                },
            },
            {
                task: EE_SCHEDULER_TASKS.CLEAN_APP_STATE_HISTORY,
                pattern: '20 2 * * *', // 02:20 UTC daily
                options: {
                    backfillPeriod: 24 * 3600 * 1000, // 24 hours in ms
                    maxAttempts: 3,
                },
            },
        ];
    }

    protected getTaskList(): Partial<TypedEETaskList> {
        return Object.fromEntries(
            Object.entries(this.getFullTaskList()).filter(
                ([taskKey]) =>
                    isSchedulerTaskName(taskKey) &&
                    this.enabledTasks.includes(taskKey),
            ),
        );
    }

    protected getFullTaskList(): TypedEETaskList {
        const externalSourceIngestTask =
            (
                taskName:
                    | typeof EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE
                    | typeof EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE_ATTACHMENT,
            ): TypedEETaskList[typeof EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE] =>
            async (payload, helpers) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        taskName,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        () => this.externalSourceService.runIngest(payload),
                    ),
                    helpers.job,
                    EXTERNAL_SOURCE_INGEST_TIMEOUT_MS,
                    async (_job, error) =>
                        this.externalSourceService.markIngestError(
                            payload.attemptUuid,
                            error,
                        ),
                );
            };

        return {
            ...super.getFullTaskList(),
            [EE_SCHEDULER_TASKS.RECONCILE_ANALYTICS_CONTENT]: async (
                payload,
            ) => {
                await this.analyticsProjectService.reconcileContent({
                    organizationUuid: payload.organizationUuid ?? null,
                });
            },
            [EE_SCHEDULER_TASKS.SYNC_ANALYTICS_CONTENT]: async (payload) => {
                await this.analyticsProjectService.syncContent(payload);
            },
            [EE_SCHEDULER_TASKS.SLACK_AI_PROMPT]: async (payload, _helpers) => {
                await this.aiAgentService.replyToSlackPrompt(
                    payload.slackPromptUuid,
                    payload.slackAppId ?? null,
                );
            },
            [EE_SCHEDULER_TASKS.SLACK_AI_ARTIFACT_IMAGES]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    this.aiAgentService.deliverSlackArtifactImages(payload),
                    helpers.job,
                    60_000,
                );
            },
            [EE_SCHEDULER_TASKS.SWEEP_SLACK_AI_ARTIFACT_IMAGES]: async () => {
                await this.aiAgentService.sweepSlackArtifactImages();
            },
            [EE_SCHEDULER_TASKS.CLEAN_MCP_TOOL_CALLS]: async () => {
                Logger.info('Starting MCP tool call cleanup job');
                const deleted =
                    await this.mcpToolCallModel.deleteToolCallsOlderThan(
                        MCP_TOOL_CALL_RETENTION_DAYS,
                    );
                const deletedSessionClientInfo =
                    await this.mcpToolCallModel.deleteSessionClientInfoOlderThan(
                        MCP_TOOL_CALL_RETENTION_DAYS,
                    );
                Logger.info(
                    `MCP tool call cleanup completed. Records deleted: ${deleted}; session client info deleted: ${deletedSessionClientInfo}`,
                );
            },
            [EE_SCHEDULER_TASKS.SUMMARIZE_QUERY_USAGE]: async () => {
                const { writtenDays, deletedDays } =
                    await this.managedAgentService.summarizeDailyQueryUsage();
                Logger.info(
                    `Query usage summary completed. Days written: ${writtenDays.join(', ') || 'none'}; days past retention deleted: ${deletedDays}`,
                );
            },
            [EE_SCHEDULER_TASKS.CLEAN_RATE_COUNTERS]: async () => {
                // One clock for both tables so their windows line up.
                const now = new Date();
                const analysis =
                    await this.dataAppAnalysisService.cleanRateCounters(now);
                const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
                const external =
                    await this.externalConnectionModel.deleteRateCountersBefore(
                        dayAgo,
                    );
                Logger.info(
                    `Rate counter cleanup completed. Analysis windows deleted: ${analysis}; external connection windows deleted: ${external}`,
                );
            },
            [EE_SCHEDULER_TASKS.CLEAN_API_SOURCE_RATE_LIMITS]: async () => {
                // Rows are reused in place, so only deleted integrations leave rows behind.
                const cutoff = new Date(
                    Date.now() - API_SOURCE_RATE_LIMIT_RETENTION_MS,
                );
                const deleted =
                    await this.externalConnectionModel.deleteApiSourceRateLimitsBefore(
                        cutoff,
                    );
                Logger.info(
                    `Live source rate-limit cleanup completed. Rows deleted: ${deleted}`,
                );
            },
            [EE_SCHEDULER_TASKS.CLEAN_DATA_APP_ANALYSES]: async (
                _payload,
                helpers,
            ) => {
                const result =
                    await this.dataAppAnalysisService.cleanExpiredAnalyses();
                Logger.info(
                    `Data app analysis retention cleanup completed. Rows deleted: ${result.deleted}`,
                );
                if (result.hitBatchLimit) {
                    await helpers.addJob(
                        EE_SCHEDULER_TASKS.CLEAN_DATA_APP_ANALYSES,
                        {},
                        { maxAttempts: 3 },
                    );
                }
            },
            [EE_SCHEDULER_TASKS.CLEAN_AI_AGENT_THREADS]: async (
                _payload,
                helpers,
            ) => {
                Logger.info('Starting AI thread retention cleanup job');
                const result = await this.aiAgentService.cleanExpiredThreads(
                    AI_THREAD_RETENTION_CLEANUP_BATCH_SIZE,
                );
                Logger.info(
                    `AI thread retention cleanup completed. Threads deleted: ${result.threadsDeleted}; derived memories deleted: ${result.memoriesDeleted}`,
                );
                if (result.hitBatchLimit) {
                    await helpers.addJob(
                        EE_SCHEDULER_TASKS.CLEAN_AI_AGENT_THREADS,
                        {},
                        { maxAttempts: 3 },
                    );
                }
            },
            [EE_SCHEDULER_TASKS.CLEAN_SCIM_REQUEST_LOGS]: async () => {
                const cleanupConfig =
                    this.lightdashConfig.scheduler.scimRequestLogs.cleanup;
                if (!cleanupConfig.enabled) {
                    Logger.info('SCIM request log cleanup job is disabled');
                    return;
                }
                Logger.info('Starting SCIM request log cleanup job');
                const cutoffDate = new Date(
                    Date.now() - cleanupConfig.retentionDays * 24 * 3600 * 1000,
                );
                const { totalDeleted, batchCount } =
                    await this.scimRequestLogModel.cleanupBatch(cutoffDate, {
                        batchSize: cleanupConfig.batchSize,
                        delayMs: cleanupConfig.delayMs,
                        maxBatches: cleanupConfig.maxBatches,
                    });
                Logger.info(
                    `SCIM request log cleanup completed. Records deleted: ${totalDeleted} in ${batchCount} batches`,
                );
            },
            [EE_SCHEDULER_TASKS.CLEAN_APP_STATE_HISTORY]: async () => {
                const cleanupConfig =
                    this.lightdashConfig.scheduler.appStateHistory.cleanup;
                if (!cleanupConfig.enabled) {
                    Logger.info('App state history cleanup job is disabled');
                    return;
                }
                Logger.info('Starting app state history cleanup job');
                const cutoffDate = new Date(
                    Date.now() - cleanupConfig.retentionDays * 24 * 3600 * 1000,
                );
                const { totalDeleted, batchCount, completed } =
                    await this.appStateModel.cleanupHistoryBatch(
                        cutoffDate,
                        cleanupConfig.keepVersions,
                        {
                            batchSize: cleanupConfig.batchSize,
                            delayMs: cleanupConfig.delayMs,
                            maxBatches: cleanupConfig.maxBatches,
                        },
                    );
                Logger.info(
                    `App state history cleanup completed. Records deleted: ${totalDeleted} in ${batchCount} batches`,
                );
                if (!completed) {
                    Logger.warn(
                        'App state history cleanup stopped at the batch cap; rows remain to be pruned',
                    );
                }
            },
            [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_PREVIEW]: async (
                payload,
                _helpers,
            ) => {
                await this.aiAgentAdminService.pollReviewRemediationPreview(
                    payload,
                );
            },
            [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_COMPILE]: async (
                payload,
                _helpers,
            ) => {
                await this.aiAgentAdminService.pollReviewRemediationCompile(
                    payload,
                );
            },
            [EE_SCHEDULER_TASKS.DATA_APP_INVESTIGATE]: async (
                payload,
                helpers,
            ) => {
                // The timeout must stop the agent, not just report it.
                const abort = new AbortController();
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.DATA_APP_INVESTIGATE,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            await this.dataAppAnalysisService.runInvestigation(
                                payload,
                                helpers.job.id,
                                helpers.job.run_at,
                                abort.signal,
                            );
                        },
                    ),
                    helpers.job,
                    DATA_APP_INVESTIGATE_TIMEOUT_MS,
                    async (job, e) => {
                        abort.abort();
                        await this.dataAppAnalysisService.trackInvestigationTimeout(
                            payload,
                            DATA_APP_INVESTIGATE_TIMEOUT_MS,
                        );
                        await this.schedulerService.logSchedulerJob({
                            task: EE_SCHEDULER_TASKS.DATA_APP_INVESTIGATE,
                            jobId: job.id,
                            scheduledTime: job.run_at,
                            status: SchedulerJobStatus.ERROR,
                            details: {
                                error: getErrorMessage(e),
                                projectUuid: payload.projectUuid,
                                organizationUuid: payload.organizationUuid,
                                createdByUserUuid: payload.userUuid,
                                analysisId: payload.analysisId,
                                anomalyId: payload.anomalyId,
                            },
                        });
                    },
                );
            },
            [EE_SCHEDULER_TASKS.DATA_APP_INSTRUCTION_INVESTIGATE]: async (
                payload,
                helpers,
            ) => {
                // The timeout must stop the agent, not just report it.
                const abort = new AbortController();
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.DATA_APP_INSTRUCTION_INVESTIGATE,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            await this.dataAppAnalysisService.runInstructionInvestigation(
                                payload,
                                helpers.job.id,
                                helpers.job.run_at,
                                abort.signal,
                            );
                        },
                    ),
                    helpers.job,
                    DATA_APP_INVESTIGATE_TIMEOUT_MS,
                    async (job, e) => {
                        abort.abort();
                        await this.dataAppAnalysisService.trackInstructionInvestigationTimeout(
                            payload,
                            DATA_APP_INVESTIGATE_TIMEOUT_MS,
                        );
                        await this.schedulerService.logSchedulerJob({
                            task: EE_SCHEDULER_TASKS.DATA_APP_INSTRUCTION_INVESTIGATE,
                            jobId: job.id,
                            scheduledTime: job.run_at,
                            status: SchedulerJobStatus.ERROR,
                            details: {
                                error: getErrorMessage(e),
                                projectUuid: payload.projectUuid,
                                organizationUuid: payload.organizationUuid,
                                createdByUserUuid: payload.userUuid,
                            },
                        });
                    },
                );
            },
            [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_RUN]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_RUN,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            if (payload.agentWork !== undefined) {
                                await this.aiAgentService.executeReviewRemediationRun(
                                    payload,
                                    () =>
                                        this.aiAgentAdminService.recordReviewRemediationVerified(
                                            payload,
                                        ),
                                );
                                return;
                            }
                            await this.aiAgentService.executeReviewRemediationRun(
                                payload,
                            );
                            await this.aiAgentAdminService.recordReviewRemediationVerified(
                                payload,
                            );
                        },
                    ),
                    helpers.job,
                    AI_AGENT_REVIEW_REMEDIATION_RUN_TIMEOUT_MS,
                    async (job, e) => {
                        // The preview stays usable on failure — the admin can
                        // still retry the question manually from the thread.
                        await this.schedulerService.logSchedulerJob({
                            task: EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_REMEDIATION_RUN,
                            jobId: job.id,
                            scheduledTime: job.run_at,
                            status: SchedulerJobStatus.ERROR,
                            details: {
                                error: getErrorMessage(e),
                                projectUuid: payload.projectUuid,
                                organizationUuid: payload.organizationUuid,
                                createdByUserUuid: payload.userUuid,
                                agentUuid: payload.agentUuid,
                                threadUuid: payload.threadUuid,
                                remediationUuid: payload.remediationUuid,
                                fingerprint: payload.fingerprint,
                            },
                        });
                    },
                );
            },
            [EE_SCHEDULER_TASKS.CHECK_SEMANTIC_LAYER_DRAFT_IMPACT]: async (
                payload,
            ) => {
                await this.semanticStudioService.checkDraftImpact(payload);
            },
            [EE_SCHEDULER_TASKS.COMPILE_SEMANTIC_STUDIO_BRANCH]: async (
                payload,
            ) => {
                await this.semanticStudioCheckoutService.compileBranch(payload);
            },
            [EE_SCHEDULER_TASKS.AI_AGENT_EVAL_RESULT]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.AI_AGENT_EVAL_RESULT,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            await this.aiAgentService.executeEvalResult(
                                payload,
                            );
                        },
                    ),
                    helpers.job,
                    AI_AGENT_EVAL_TIMEOUT_MS,
                    async (job, e) => {
                        await this.aiAgentService.updateEvalRunResult(
                            payload.evalRunUuid,
                            payload.evalRunResultUuid,
                            new Error('Evaluation task timed out', {
                                cause: e,
                            }),
                        );
                        await this.schedulerService.logSchedulerJob({
                            task: EE_SCHEDULER_TASKS.AI_AGENT_EVAL_RESULT,
                            jobId: job.id,
                            scheduledTime: job.run_at,
                            status: SchedulerJobStatus.ERROR,
                            details: {
                                error: getErrorMessage(e),
                                projectUuid: payload.projectUuid,
                                organizationUuid: payload.organizationUuid,
                                createdByUserUuid: payload.userUuid,
                                agentUuid: payload.agentUuid,
                                evalRunUuid: payload.evalRunUuid,
                                evalRunResultUuid: payload.evalRunResultUuid,
                            },
                        });
                    },
                );
            },
            [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_CLASSIFIER]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_CLASSIFIER,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            await this.aiAgentReviewClassifierService.runLiveEvent(
                                {
                                    ...payload,
                                    requestedByUserUuid: payload.userUuid,
                                },
                            );
                        },
                    ),
                    helpers.job,
                    AI_AGENT_REVIEW_CLASSIFIER_TIMEOUT_MS,
                    async (job, e) => {
                        await this.schedulerService.logSchedulerJob({
                            task: EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_CLASSIFIER,
                            jobId: job.id,
                            scheduledTime: job.run_at,
                            status: SchedulerJobStatus.ERROR,
                            details: {
                                error: getErrorMessage(e),
                                projectUuid: payload.projectUuid,
                                organizationUuid: payload.organizationUuid,
                                agentUuid: payload.agentUuid,
                                threadUuid: payload.threadUuid,
                                promptUuid: payload.promptUuid,
                                eventType: payload.eventType,
                            },
                        });
                    },
                );
            },
            [EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_WRITEBACK]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_WRITEBACK,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            await this.aiAgentAdminService.runReviewItemWritebackJob(
                                payload,
                            );
                        },
                    ),
                    helpers.job,
                    AI_AGENT_REVIEW_WRITEBACK_TIMEOUT_MS,
                    async (job, e) => {
                        await this.aiAgentAdminService.failReviewItemWritebackJob(
                            {
                                fingerprint: payload.fingerprint,
                                organizationUuid: payload.organizationUuid,
                                message: getErrorMessage(e),
                            },
                        );
                        await this.schedulerService.logSchedulerJob({
                            task: EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_WRITEBACK,
                            jobId: job.id,
                            scheduledTime: job.run_at,
                            status: SchedulerJobStatus.ERROR,
                            details: {
                                error: getErrorMessage(e),
                                organizationUuid: payload.organizationUuid,
                                projectUuid: payload.projectUuid,
                                fingerprint: payload.fingerprint,
                            },
                        });
                    },
                );
            },
            [SCHEDULER_TASKS.MANAGED_AGENT_HEARTBEAT]: async (payload) => {
                const { projectUuid } = payload;
                const triggeredBy = payload.triggeredBy ?? 'cron';
                const settings = (
                    await this.managedAgentService.getEnabledProjects()
                ).find((project) => project.projectUuid === projectUuid);

                if (!settings) {
                    Logger.info(
                        `Managed agent disabled for project ${projectUuid}, stopping heartbeat loop`,
                    );
                    return;
                }

                // Re-arm before running so a worker crash mid-run cannot drop
                // the schedule; the locked job is left alone by the same key.
                if (triggeredBy === 'cron') {
                    const schedule =
                        getManagedAgentScheduleCron(settings.schedule) ??
                        this.lightdashConfig.managedAgent.schedule;
                    await this.schedulerClient.scheduleManagedAgentHeartbeat(
                        schedule,
                        projectUuid,
                    );
                }

                const autopilotAvailable =
                    await this.managedAgentService.isAutopilotAvailableForProject(
                        settings,
                    );
                if (!autopilotAvailable) {
                    Logger.info(
                        `AI is not enabled for the organization of project ${projectUuid}, skipping managed agent heartbeat`,
                    );
                    return;
                }

                Logger.info(
                    `Running managed agent heartbeat for project ${projectUuid} (${triggeredBy})`,
                );

                let runUuid: string;
                try {
                    ({ runUuid } = await this.managedAgentService.startRun(
                        projectUuid,
                        triggeredBy,
                    ));
                } catch (error) {
                    if (error instanceof ConflictError) {
                        Logger.info(
                            `Managed agent heartbeat already running for project ${projectUuid}, skipping (${triggeredBy})`,
                        );
                        return;
                    }
                    throw error;
                }

                try {
                    await this.managedAgentService.runHeartbeat(
                        projectUuid,
                        runUuid,
                    );
                    Logger.info(
                        `Heartbeat completed for project ${projectUuid}`,
                    );
                } catch (error) {
                    Logger.error(
                        `Error during heartbeat for project ${projectUuid}:`,
                        error,
                    );
                }
            },
            [EE_SCHEDULER_TASKS.APP_GENERATE_PIPELINE]: async (
                payload,
                helpers,
            ) => {
                const schedulerWaitMs = Math.max(
                    Date.now() - helpers.job.run_at.getTime(),
                    0,
                );
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.APP_GENERATE_PIPELINE,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            try {
                                await this.appGenerateService.runPipeline(
                                    payload,
                                    schedulerWaitMs,
                                );
                            } finally {
                                // Pipeline exited (ready, error or cancelled):
                                // record the outcome on the starting tool call.
                                await this.aiAgentService.recordDataAppBuildOutcome(
                                    payload,
                                );
                            }
                        },
                    ),
                    helpers.job,
                    APP_GENERATE_TIMEOUT_MS,
                    async (_job, e) => {
                        const marked = await this.appGenerateService.markError(
                            payload.appUuid,
                            payload.version,
                            e,
                            'Build timed out. Please try again.',
                        );
                        if (marked) {
                            await this.appGenerateService.trackTimeoutFailure(
                                payload,
                                e,
                                schedulerWaitMs,
                            );
                            await this.aiAgentService.recordDataAppBuildOutcome(
                                payload,
                            );
                        }
                    },
                );
            },
            [EE_SCHEDULER_TASKS.APP_BUILD_FROM_SOURCE]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.APP_BUILD_FROM_SOURCE,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            await this.appGenerateService.runBuildFromSourcePipeline(
                                payload,
                            );
                        },
                    ),
                    helpers.job,
                    APP_GENERATE_TIMEOUT_MS,
                    async (_job, e) => {
                        // trackTimeoutFailure is typed to AppGeneratePipelineJobPayload and
                        // cannot accept AppBuildFromSourceJobPayload, so omitted here.
                        await this.appGenerateService.markError(
                            payload.appUuid,
                            payload.version,
                            e,
                            'Build timed out. Please try again.',
                        );
                    },
                );
            },
            // Automatic thumbnails are removed. Drains jobs that an older
            // release enqueued during a rolling deploy; remove next release.
            [EE_SCHEDULER_TASKS.APP_CAPTURE_THUMBNAIL]: async (payload) => {
                Logger.info(
                    `App ${payload.appUuid}: skipped thumbnail capture for version ${payload.version} (automatic thumbnails are removed)`,
                );
            },
            [EE_SCHEDULER_TASKS.AI_WRITEBACK_PIPELINE]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.AI_WRITEBACK_PIPELINE,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            await this.aiWritebackService.runPipeline(payload);
                        },
                    ),
                    helpers.job,
                    AI_WRITEBACK_TIMEOUT_MS,
                    async (_job, e) => {
                        await this.aiWritebackService.markRunError(
                            payload.aiWritebackRunUuid,
                            getErrorMessage(e),
                        );
                    },
                );
            },
            [EE_SCHEDULER_TASKS.AI_DEEP_RESEARCH]: async (payload, helpers) => {
                await SchedulerClient.processJob(
                    EE_SCHEDULER_TASKS.AI_DEEP_RESEARCH,
                    helpers.job.id,
                    helpers.job.run_at,
                    payload,
                    async () => {
                        await this.aiDeepResearchService.executeRun(payload);
                    },
                );
            },
            [EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE]:
                externalSourceIngestTask(
                    EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE,
                ),
            [EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE_ATTACHMENT]:
                externalSourceIngestTask(
                    EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE_ATTACHMENT,
                ),
            [EE_SCHEDULER_TASKS.MAINTAIN_EXTERNAL_SOURCES]: async () => {
                await this.externalSourceService.maintain();
            },
            [EE_SCHEDULER_TASKS.REBUILD_OUTDATED_API_SOURCE_EXPLORES]:
                async () => {
                    const { rebuilt, failed } =
                        await this.externalConnectionService.rebuildOutdatedApiSourceExplores();
                    if (rebuilt > 0 || failed > 0) {
                        Logger.info(
                            `Rebuilt ${rebuilt} live sources after a code change; ${failed} failed`,
                        );
                    }
                },
            [EE_SCHEDULER_TASKS.SCAN_API_SOURCE_SCHEMA]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.SCAN_API_SOURCE_SCHEMA,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        () =>
                            scanApiSourceSchema({
                                userService: this.userService,
                                externalConnectionService:
                                    this.externalConnectionService,
                                externalConnectionModel:
                                    this.externalConnectionModel,
                            })(payload),
                    ),
                    helpers.job,
                    API_SOURCE_SCHEMA_SCAN_TIMEOUT_MS,
                    async (_job, error) =>
                        this.externalConnectionModel.setApiSourceSchema(
                            payload.externalConnectionUuid,
                            toFailedScan(error),
                        ),
                );
            },
            [EE_SCHEDULER_TASKS.SWEEP_UNCLAIMED_AI_THREAD_FILES]: async () => {
                await this.aiThreadFileService.sweepExpiredUnclaimed();
            },
            [EE_SCHEDULER_TASKS.AI_AGENT_EDIT_DBT_PROJECT_PIPELINE]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.AI_AGENT_EDIT_DBT_PROJECT_PIPELINE,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            this.activeWritebackRuns.set(
                                payload.aiWritebackRunUuid,
                                payload,
                            );
                            try {
                                await this.aiAgentService.runEditDbtProjectPipeline(
                                    payload,
                                );
                            } finally {
                                this.activeWritebackRuns.delete(
                                    payload.aiWritebackRunUuid,
                                );
                            }
                        },
                    ),
                    helpers.job,
                    AI_WRITEBACK_TIMEOUT_MS,
                    async (_job, e) => {
                        const runMarkedError =
                            await this.aiWritebackService.markRunError(
                                payload.aiWritebackRunUuid,
                                getErrorMessage(e),
                            );
                        if (runMarkedError) {
                            await this.aiAgentService.markEditDbtProjectToolResultError(
                                payload.promptUuid,
                                payload.toolCallId,
                                `Error running AI writeback: ${getErrorMessage(e)}`,
                            );
                        }
                    },
                );
            },
            [EE_SCHEDULER_TASKS.SWEEP_STALE_APP_LOCKS]: async () => {
                await this.appGenerateService.sweepStaleLocks();
            },
            [EE_SCHEDULER_TASKS.PUBLISH_ANNOUNCEMENT]: async (payload) => {
                await this.projectHomepageService.publishScheduledAnnouncement(
                    payload,
                );
            },
            [EE_SCHEDULER_TASKS.SWEEP_DUE_ANNOUNCEMENTS]: async () => {
                await this.projectHomepageService.sweepDueAnnouncements();
            },
            [EE_SCHEDULER_TASKS.SEND_AI_CREDIT_ALLOWANCE_ALERTS]: async () => {
                await this.sendAiCreditAllowanceAlerts();
            },
            [EE_SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY]: async (
                payload,
                helpers,
            ) => {
                await SchedulerClient.processJob(
                    EE_SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY,
                    helpers.job.id,
                    helpers.job.run_at,
                    payload,
                    async () => {
                        await this.mobilePushNotificationService.reconcileLiveActivity(
                            payload.liveActivityUuid,
                        );
                    },
                );
            },
            [EE_SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY_START]: async (
                payload,
                helpers,
            ) => {
                await SchedulerClient.processJob(
                    EE_SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY_START,
                    helpers.job.id,
                    helpers.job.run_at,
                    payload,
                    async () => {
                        await this.mobilePushNotificationService.deliverLiveActivityStart(
                            payload.liveActivityStartAttemptUuid,
                        );
                    },
                );
            },
            [EE_SCHEDULER_TASKS.SWEEP_MOBILE_PUSH_LIVE_ACTIVITIES]:
                async () => {
                    await this.mobilePushNotificationService.sweepLiveActivities();
                },
            [EE_SCHEDULER_TASKS.SWEEP_STALE_AI_WRITEBACK_RUNS]: async () => {
                const swept = await this.aiWritebackService.sweepStaleRuns();
                // A chat run's card reflects the tool-result row, not the run
                // row, so marking the run errored alone would leave it stuck on
                // "Working on the change". Fail the card too — mirrors the
                // dual-recovery the pipeline's timeout callback already does.
                const chatRuns = swept.filter(
                    (run) => run.promptUuid && run.toolCallId,
                );
                for (const run of chatRuns) {
                    try {
                        // eslint-disable-next-line no-await-in-loop
                        await this.aiAgentService.markEditDbtProjectToolResultError(
                            run.promptUuid!,
                            run.toolCallId!,
                            'Error running AI writeback: the run stopped unexpectedly before it finished.',
                        );
                    } catch (error) {
                        Logger.warn(
                            `Failed to fail stale writeback tool-result card for run ${run.aiWritebackRunUuid}: ${getErrorMessage(
                                error,
                            )}`,
                        );
                    }
                }
            },
            [EE_SCHEDULER_TASKS.SWEEP_STALE_AI_DEEP_RESEARCH_RUNS]:
                async () => {
                    await this.aiDeepResearchService.sweepStaleRuns();
                },
            [EE_SCHEDULER_TASKS.SWEEP_STALE_AI_EVAL_RUNS]: async () => {
                await this.aiAgentService.sweepStaleEvalRuns();
            },
            [EE_SCHEDULER_TASKS.SWEEP_AI_AGENT_MEMORY_THREADS]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.SWEEP_AI_AGENT_MEMORY_THREADS,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            await this.aiAgentMemoryService.sweep();
                        },
                    ),
                    helpers.job,
                    AI_AGENT_MEMORY_SWEEP_TIMEOUT_MS,
                );
            },
            [EE_SCHEDULER_TASKS.AI_AGENT_MEMORY_DISTILL]: async (
                payload,
                helpers,
            ) => {
                const controller = new AbortController();
                const abortSignal = AbortSignal.any([
                    controller.signal,
                    AbortSignal.timeout(AI_AGENT_MEMORY_LLM_TIMEOUT_MS),
                ]);
                const distillPromise = SchedulerClient.processJob(
                    EE_SCHEDULER_TASKS.AI_AGENT_MEMORY_DISTILL,
                    helpers.job.id,
                    helpers.job.run_at,
                    payload,
                    async () => {
                        await this.aiAgentMemoryService.distillThread(
                            payload,
                            abortSignal,
                        );
                    },
                );
                await tryJobOrTimeout(
                    distillPromise,
                    helpers.job,
                    AI_AGENT_MEMORY_DISTILL_TIMEOUT_MS,
                    async (_job, error) => {
                        controller.abort(error);
                        await distillPromise;
                    },
                );
            },
            [EE_SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORIES]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        EE_SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORIES,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            // Retire first, so the curator selects from the
                            // cleaned corpus.
                            await this.aiAgentMemoryService.sweepUnresolvedObjectMemories();
                            await this.aiAgentMemoryService.sweepConsolidationPartitions();
                        },
                    ),
                    helpers.job,
                    AI_AGENT_MEMORY_SWEEP_TIMEOUT_MS,
                );
            },
            [EE_SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORY_PARTITION]: async (
                payload,
                helpers,
            ) => {
                const controller = new AbortController();
                const abortSignal = AbortSignal.any([
                    controller.signal,
                    AbortSignal.timeout(
                        AI_AGENT_MEMORY_CONSOLIDATE_LLM_TIMEOUT_MS,
                    ),
                ]);
                const consolidatePromise = SchedulerClient.processJob(
                    EE_SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORY_PARTITION,
                    helpers.job.id,
                    helpers.job.run_at,
                    payload,
                    async () => {
                        await this.aiAgentMemoryService.consolidateScheduledPartition(
                            payload,
                            abortSignal,
                        );
                    },
                );
                await tryJobOrTimeout(
                    consolidatePromise,
                    helpers.job,
                    AI_AGENT_MEMORY_CONSOLIDATE_TIMEOUT_MS,
                    async (_job, error) => {
                        controller.abort(error);
                        await consolidatePromise;
                    },
                );
            },
            [EE_SCHEDULER_TASKS.SEND_REVIEW_NOTIFICATION]: async (payload) => {
                await sendReviewNotification({
                    siteUrl: this.lightdashConfig.siteUrl,
                    model: this.aiAgentReviewNotificationModel,
                    service: this.aiAgentReviewNotificationService,
                    aiAgentReviewClassifierModel:
                        this.aiAgentReviewClassifierModel,
                    projectModel: this.projectModel,
                    openIdIdentityModel: this.openIdIdentityModel,
                    slackClient: this.slackClient,
                    analytics: this.analytics,
                })(payload);
            },
            [EE_SCHEDULER_TASKS.SEND_CONTENT_REVIEW_NOTIFICATION]: async (
                payload,
            ) => {
                await sendContentReviewNotification({
                    siteUrl: this.lightdashConfig.siteUrl,
                    contentReviewRequestModel: this.contentReviewRequestModel,
                    contentReviewSettingsModel: this.contentReviewSettingsModel,
                    projectModel: this.projectModel,
                    userModel: this.userModel,
                    openIdIdentityModel: this.openIdIdentityModel,
                    emailClient: this.emailClient,
                    slackClient: this.slackClient,
                    analytics: this.analytics,
                })(payload);
            },
            [EE_SCHEDULER_TASKS.CREATE_REVIEW_LINEAR_ISSUE]: async (
                payload,
            ) => {
                await createReviewLinearIssue({
                    siteUrl: this.lightdashConfig.siteUrl, // pragma: allowlist secret
                    model: this.aiAgentReviewNotificationModel,
                    aiOrganizationSettingsModel:
                        this.aiOrganizationSettingsModel,
                    aiAgentReviewClassifierModel:
                        this.aiAgentReviewClassifierModel,
                    projectModel: this.projectModel,
                    linearAppService: this.linearAppService,
                    analytics: this.analytics,
                })(payload);
            },
            [EE_SCHEDULER_TASKS.CREATE_REVIEW_JIRA_ISSUE]: async (payload) => {
                await createReviewJiraIssue({
                    siteUrl: this.lightdashConfig.siteUrl, // pragma: allowlist secret
                    model: this.aiAgentReviewNotificationModel,
                    aiOrganizationSettingsModel:
                        this.aiOrganizationSettingsModel,
                    aiAgentReviewClassifierModel:
                        this.aiAgentReviewClassifierModel,
                    projectModel: this.projectModel,
                    jiraAppService: this.jiraAppService,
                    analytics: this.analytics,
                })(payload);
            },
            [SCHEDULER_TASKS.INGEST_PROJECT_CONTEXT]: async (
                payload,
                helpers,
            ) => {
                try {
                    const user =
                        await this.userService.getSessionByUserUuidAndOrg(
                            payload.userUuid,
                            payload.organizationUuid,
                        );
                    await this.projectContextService.ingestProjectContext(
                        user,
                        payload.projectUuid,
                    );
                } catch (e) {
                    await this.schedulerService.logSchedulerJob({
                        task: SCHEDULER_TASKS.INGEST_PROJECT_CONTEXT,
                        jobId: helpers.job.id,
                        scheduledTime: helpers.job.run_at,
                        status: SchedulerJobStatus.ERROR,
                        details: {
                            error: getErrorMessage(e),
                            projectUuid: payload.projectUuid,
                            organizationUuid: payload.organizationUuid,
                        },
                    });
                    throw e;
                }
            },
            [SCHEDULER_TASKS.DOWNLOAD_ASYNC_QUERY_RESULTS]: async (
                payload,
                helpers,
            ) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        SCHEDULER_TASKS.DOWNLOAD_ASYNC_QUERY_RESULTS,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async (): Promise<void> => {
                            const { encodedJwt, ...rest } = payload;
                            if (encodedJwt) {
                                // For JWT users, wrap in logWrapper so it works with scheduler logs and we can poll
                                await this.logWrapper(
                                    {
                                        task: SCHEDULER_TASKS.DOWNLOAD_ASYNC_QUERY_RESULTS,
                                        jobId: helpers.job.id,
                                        scheduledTime: helpers.job.run_at,
                                        details: {
                                            createdByUserUuid: payload.userUuid,
                                            projectUuid: payload.projectUuid,
                                            organizationUuid:
                                                payload.organizationUuid,
                                        },
                                    },
                                    async () => {
                                        const account =
                                            await this.embedService.getAccountFromJwt(
                                                rest.projectUuid,
                                                encodedJwt,
                                            );
                                        return this.asyncQueryService.download({
                                            account,
                                            accessMode:
                                                PersistentDownloadFileAccessMode.SIGNED,
                                            ...payload,
                                        });
                                    },
                                );
                            } else {
                                // For non-JWT users, reuse the existing task
                                await this.downloadAsyncQueryResults(
                                    helpers.job.id,
                                    helpers.job.run_at,
                                    payload,
                                );
                            }
                        },
                    ),
                    helpers.job,
                    this.lightdashConfig.scheduler.jobTimeout,
                    async (job, e) => {
                        await this.schedulerService.logSchedulerJob({
                            task: SCHEDULER_TASKS.DOWNLOAD_ASYNC_QUERY_RESULTS,
                            jobId: job.id,
                            scheduledTime: job.run_at,
                            status: SchedulerJobStatus.ERROR,
                            details: {
                                createdByUserUuid: payload.userUuid,
                                error: getErrorMessage(e),
                                projectUuid: payload.projectUuid,
                                organizationUuid: payload.organizationUuid,
                            },
                        });
                    },
                );
            },
            [SCHEDULER_TASKS.EXPORT_CONTENT]: async (payload, helpers) => {
                await tryJobOrTimeout(
                    SchedulerClient.processJob(
                        SCHEDULER_TASKS.EXPORT_CONTENT,
                        helpers.job.id,
                        helpers.job.run_at,
                        payload,
                        async () => {
                            const { encodedJwt } = payload;
                            if (!encodedJwt) {
                                await this.exportContent(
                                    helpers.job.id,
                                    helpers.job.run_at,
                                    payload,
                                );
                                return;
                            }
                            // Embed export: run tile queries under the
                            // JWT's access instead of a DB user.
                            let account: AnonymousAccount;
                            try {
                                account =
                                    await this.embedService.getAccountForDashboardExport(
                                        payload,
                                        encodedJwt,
                                    );
                            } catch (e) {
                                // Log before exportContent's logWrapper so a
                                // rejected token writes a job ERROR row.
                                await this.schedulerService.logSchedulerJob({
                                    task: SCHEDULER_TASKS.EXPORT_CONTENT,
                                    jobId: helpers.job.id,
                                    scheduledTime: helpers.job.run_at,
                                    status: SchedulerJobStatus.ERROR,
                                    details: {
                                        createdByUserUuid: payload.userUuid,
                                        projectUuid: payload.projectUuid,
                                        organizationUuid:
                                            payload.organizationUuid,
                                        error: getErrorMessage(e),
                                    },
                                });
                                throw e;
                            }
                            await this.exportContent(
                                helpers.job.id,
                                helpers.job.run_at,
                                payload,
                                account,
                            );
                        },
                    ),
                    helpers.job,
                    this.lightdashConfig.scheduler.jobTimeout,
                    async (job, e) => {
                        await this.schedulerService.logSchedulerJob({
                            task: SCHEDULER_TASKS.EXPORT_CONTENT,
                            jobId: job.id,
                            scheduledTime: job.run_at,
                            status: SchedulerJobStatus.ERROR,
                            details: {
                                userUuid: payload.userUuid,
                                projectUuid: payload.projectUuid,
                                organizationUuid: payload.organizationUuid,
                                error: getErrorMessage(e),
                                createdByUserUuid: payload.userUuid,
                            },
                        });
                    },
                );
            },
        };
    }
}
