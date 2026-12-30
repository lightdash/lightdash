import './tracing/bootstrap'; // Must run before modules that can load Knex
import { createTerminus } from '@godaddy/terminus';
import { MotherduckInstanceCache } from '@lightdash/warehouses';
import * as Sentry from '@sentry/node';
import { EventEmitter } from 'events';
import express from 'express';
import http from 'http';
import { Knex } from 'knex';
import {
    createAiUsageLedgerSink,
    registerAiUsageLedger,
    registerAiUsageTracker,
} from './analytics/aiUsage';
import { BufferedEventStreamWriter } from './analytics/eventStream/BufferedEventStreamWriter';
import { createEventStreamWriter } from './analytics/eventStream/createEventStreamWriter';
import { EventStreamSink } from './analytics/eventStream/EventStreamSink';
import { eventStreamRegistry } from './analytics/eventStream/registry';
import { LightdashAnalytics } from './analytics/LightdashAnalytics';
import { registerOAuthRefreshStrategies } from './auth/registerOAuthRefreshStrategies';
import {
    ClientProviderMap,
    ClientRepository,
} from './clients/ClientRepository';
import { setGithubRateLimitObserver } from './clients/github/Github';
import { LightdashConfig } from './config/parseConfig';
import { createDatabase } from './database/createDatabase';
import {
    createProjectOrganizationLookup,
    registerAuditProjectOrganizationLookup,
} from './logging/auditResourceOwner';
import Logger from './logging/logger';
import { rejectNonOriginFormRequestTarget } from './middlewares/requestTargetGuard/requestTargetGuard';
import { flush as flushFeatureFlagChecks } from './models/FeatureFlagModel/flagCheckAggregator';
import { ModelProviderMap, ModelRepository } from './models/ModelRepository';
import { initOtelHttpMetrics } from './prometheus/otelHttpMetrics';
import PrometheusMetrics from './prometheus/PrometheusMetrics';
import { SchedulerWorker } from './scheduler/SchedulerWorker';
import schedulerWorkerEventEmitter, {
    wireWorkerHealthEvents,
} from './scheduler/SchedulerWorkerEventEmitter';
import {
    derivePoolIdFromEnv,
    SchedulerWorkerHealth,
} from './scheduler/SchedulerWorkerHealth';
import { errorsOnlyIntegrations } from './sentry';
import { dropIgnoredErrors } from './sentry/ignoredErrors';
import { createOrganizationNameResolver } from './sentry/organizationNameResolver';
import { scrubOutboundQuery } from './sentry/scrubConnectionCredentials';
import {
    OperationContext,
    ServiceProviderMap,
    ServiceRepository,
} from './services/ServiceRepository';
import {
    initOtelTracing,
    otelTracingEnabled,
    shutdownOtelTracing,
} from './tracing/tracing';
import { UtilProviderMap, UtilRepository } from './utils/UtilRepository';
import { VERSION } from './version';

const FEATURE_FLAG_CHECK_FLUSH_INTERVAL_MS = 15 * 60 * 1000;

// Delay between the pool-dead latch firing and the fallback process.exit(1).
// The PRIMARY restart path is the liveness probe: the latch flips
// /api/v1/health to 503 immediately, the orchestrator SIGTERMs the pod, and
// terminus runs worker.stop(), which skips the drain on a dead pool and
// graphile fail_job-releases any in-flight jobs for immediate retry
// (relevant when a single worker died while siblings still process — the
// latch also fires there). The hard exit only
// covers deployments with no liveness probe. It must stay comfortably above
// the helm chart's scheduler liveness window (~305s: failureThreshold 20 x
// periodSeconds 15) so the probe path, which shuts down cleanly, always wins
// where configured.
const POOL_DEAD_EXIT_DELAY_MS = 10 * 60_000;

type SchedulerAppArguments = {
    lightdashConfig: LightdashConfig;
    port: string | number;
    environment?: 'production' | 'development';
    serviceProviders?: ServiceProviderMap;
    knexConfig: {
        production: Knex.Config<Knex.PgConnectionConfig>;
        development: Knex.Config<Knex.PgConnectionConfig>;
    };
    clientProviders?: ClientProviderMap;
    modelProviders?: ModelProviderMap;
    utilProviders?: UtilProviderMap;
    schedulerWorkerFactory?: typeof schedulerWorkerFactory;
};

const schedulerWorkerFactory = (context: {
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    serviceRepository: ServiceRepository;
    models: ModelRepository;
    clients: ClientRepository;
    utils: UtilRepository;
    workerHealth: SchedulerWorkerHealth;
    prometheusMetrics?: PrometheusMetrics;
}) =>
    new SchedulerWorker({
        getAgentConnectionGrantService: () =>
            context.serviceRepository.getAgentConnectionGrantService(),
        agentActionLogModel: context.models.getAgentActionLogModel(),
        usageDimensionsModel: context.models.getUsageDimensionsModel(),
        usageHistoryModel: context.models.getUsageHistoryModel(),
        usageProcessingModel: context.models.getUsageProcessingModel(),
        featureFlagModel: context.models.getFeatureFlagModel(),
        lightdashConfig: context.lightdashConfig,
        analytics: context.analytics,
        // SlackClient should initialize before UnfurlService and AiAgentService
        slackClient: context.clients.getSlackClient(),
        unfurlService: context.serviceRepository.getUnfurlService(),
        csvService: context.serviceRepository.getCsvService(),
        dashboardService: context.serviceRepository.getDashboardService(),
        deployService: context.serviceRepository.getDeployService(),
        projectService: context.serviceRepository.getProjectService(),
        contentAsCodeWritebackService:
            context.serviceRepository.getContentAsCodeWritebackService(),
        schedulerService: context.serviceRepository.getSchedulerService(),
        validationService: context.serviceRepository.getValidationService(),
        userService: context.serviceRepository.getUserService(),
        emailClient: context.clients.getEmailClient(),
        googleDriveClient: context.clients.getGoogleDriveClient(),
        fileStorageClient: context.clients.getFileStorageClient(),
        schedulerClient: context.clients.getSchedulerClient(),
        catalogService: context.serviceRepository.getCatalogService(),
        encryptionUtil: context.utils.getEncryptionUtil(),
        msTeamsClient: context.clients.getMsTeamsClient(),
        googleChatClient: context.clients.getGoogleChatClient(),
        renameService: context.serviceRepository.getRenameService(),
        asyncQueryService: context.serviceRepository.getAsyncQueryService(),
        persistentDownloadFileService:
            context.serviceRepository.getPersistentDownloadFileService(),
        preAggregateModel: context.models.getPreAggregateModel(),
        preAggregateMaterializationService:
            context.serviceRepository.getPreAggregateMaterializationService(),
        organizationSettingsModel:
            context.models.getOrganizationSettingsModel(),
        emailWhitelabelService:
            context.serviceRepository.getEmailWhitelabelService(),
        mobileAppLinkModel: context.models.getMobileAppLinkModel(),
        oauthModel: context.models.getOauthModel(),
        warehouseConnectCodeModel:
            context.models.getWarehouseConnectCodeModel(),
        deprecatedRouteUsageModel:
            context.models.getDeprecatedRouteUsageModel(),
        mobileSignInCodeModel: context.models.getMobileSignInCodeModel(),
        authRateLimitModel: context.models.getAuthRateLimitModel(),
        agentConnectionApprovalRequestModel:
            context.models.getAgentConnectionApprovalRequestModel(),
        aiUsageLedgerModel: context.models.getAiUsageLedgerModel(),
        learnSandboxService: context.serviceRepository.getLearnSandboxService(),
        notificationsService:
            context.serviceRepository.getNotificationService(),
        composerChartService:
            context.serviceRepository.getComposerChartService(),
        workerHealth: context.workerHealth,
        resolveOrganizationName: createOrganizationNameResolver(
            context.models.getOrganizationModel(),
        ),
        prometheusMetrics: context.prometheusMetrics,
    });

export default class SchedulerApp {
    private readonly serviceRepository: ServiceRepository;

    private readonly lightdashConfig: LightdashConfig;

    private readonly analytics: LightdashAnalytics;

    private readonly port: string | number;

    private readonly environment: 'production' | 'development';

    private readonly clients: ClientRepository;

    private readonly utils: UtilRepository;

    private readonly prometheusMetrics: PrometheusMetrics;

    private readonly eventStreamWriter: BufferedEventStreamWriter | null;

    private readonly models: ModelRepository;

    private readonly database: Knex;

    private readonly schedulerWorkerFactory: typeof schedulerWorkerFactory;

    private readonly analyticsEventEmitter: EventEmitter;

    private featureFlagCheckFlushInterval: NodeJS.Timeout | undefined;

    constructor(args: SchedulerAppArguments) {
        this.lightdashConfig = args.lightdashConfig;
        this.port = args.port;
        this.environment = args.environment || 'production';
        this.analyticsEventEmitter = new EventEmitter();
        this.prometheusMetrics = new PrometheusMetrics(
            this.lightdashConfig.prometheus,
        );
        this.eventStreamWriter = createEventStreamWriter(
            this.lightdashConfig,
            this.prometheusMetrics,
        );
        this.analytics = new LightdashAnalytics({
            lightdashConfig: this.lightdashConfig,
            writeKey: this.lightdashConfig.rudder.writeKey || 'notrack',
            dataPlaneUrl: this.lightdashConfig.rudder.dataPlaneUrl
                ? this.lightdashConfig.rudder.dataPlaneUrl
                : 'notrack',
            options: {
                enable:
                    this.lightdashConfig.rudder.writeKey &&
                    this.lightdashConfig.rudder.dataPlaneUrl,
            },
            eventEmitter: this.analyticsEventEmitter,
            eventStreamSink: this.eventStreamWriter
                ? new EventStreamSink(
                      eventStreamRegistry,
                      this.eventStreamWriter,
                  )
                : undefined,
        });
        registerAiUsageTracker((event) => this.analytics.track(event));

        this.database = createDatabase(
            this.environment === 'production'
                ? args.knexConfig.production
                : args.knexConfig.development,
            {
                logRollbacks:
                    this.lightdashConfig.database.logTransactionRollbacks,
                slowTransactionThresholdMs:
                    this.lightdashConfig.database.slowTransactionThresholdMs,
            },
        );

        const utils = new UtilRepository({
            utilProviders: args.utilProviders,
            lightdashConfig: this.lightdashConfig,
        });
        this.models = new ModelRepository({
            modelProviders: args.modelProviders,
            lightdashConfig: this.lightdashConfig,
            database: this.database,
            utils,
        });
        registerAiUsageLedger(createAiUsageLedgerSink(this.models));
        registerAuditProjectOrganizationLookup(
            createProjectOrganizationLookup(this.database),
        );

        this.clients = new ClientRepository({
            clientProviders: args.clientProviders,
            context: new OperationContext({
                operationId: 'SchedulerApp#ctor',
                lightdashAnalytics: this.analytics,
                lightdashConfig: this.lightdashConfig,
            }),
            models: this.models,
        });
        this.serviceRepository = new ServiceRepository({
            serviceProviders: args.serviceProviders,
            context: new OperationContext({
                lightdashAnalytics: this.analytics,
                lightdashConfig: this.lightdashConfig,
                operationId: 'SchedulerApp#ctor',
            }),
            clients: this.clients,
            models: this.models,
            utils,
            prometheusMetrics: this.prometheusMetrics,
        });
        this.schedulerWorkerFactory =
            args.schedulerWorkerFactory || schedulerWorkerFactory;
        this.utils = utils;
    }

    public async start() {
        this.featureFlagCheckFlushInterval = setInterval(() => {
            try {
                this.analytics.trackFeatureFlagChecks(
                    flushFeatureFlagChecks(),
                    'scheduler',
                );
            } catch {
                // telemetry must never break the app
            }
        }, FEATURE_FLAG_CHECK_FLUSH_INTERVAL_MS);
        this.featureFlagCheckFlushInterval.unref();

        registerOAuthRefreshStrategies();

        this.prometheusMetrics.start();
        MotherduckInstanceCache.configure(
            this.lightdashConfig.motherduckInstanceCache,
        );
        MotherduckInstanceCache.setObserver((event) =>
            this.prometheusMetrics.observeMotherduckCacheEvent(event),
        );
        setGithubRateLimitObserver((rl) =>
            this.prometheusMetrics.observeGithubRateLimit(rl),
        );
        this.prometheusMetrics.monitorDatabase(this.database);
        this.prometheusMetrics.monitorPreAggregates(this.database);
        this.prometheusMetrics.monitorEventMetrics(this.analyticsEventEmitter);
        // @ts-ignore
        // eslint-disable-next-line no-extend-native, func-names
        BigInt.prototype.toJSON = function () {
            return this.toString();
        };
        await this.initSentry();
        const { worker, workerHealth } = await this.initWorker();
        this.prometheusMetrics.monitorQueues(this.clients.getSchedulerClient());
        await this.initServer(worker, workerHealth);
    }

    private async initSentry() {
        initOtelHttpMetrics(this.lightdashConfig.prometheus, {
            recordServerRequests: !otelTracingEnabled(),
        });
        Sentry.init({
            release: VERSION,
            dsn: this.lightdashConfig.sentry.backend.dsn,
            environment:
                this.environment === 'development'
                    ? 'development'
                    : this.lightdashConfig.mode,
            skipOpenTelemetrySetup: otelTracingEnabled(),
            registerEsmLoaderHooks: !otelTracingEnabled(),
            // OTel mode owns traces; strip Sentry's span-emitting default
            // integrations (postgres etc.) so the worker is errors-only.
            integrations: otelTracingEnabled() ? errorsOnlyIntegrations : [],
            beforeSend: dropIgnoredErrors,
            // Workers run live queries, whose requests can carry an API key
            beforeBreadcrumb: scrubOutboundQuery,
        });
        initOtelTracing();
    }

    private async initWorker() {
        const workerHealth = new SchedulerWorkerHealth(derivePoolIdFromEnv());
        // Crash-only recovery: a terminated graphile-worker pool cannot be
        // rebuilt in-process (0.13 never respawns dead workers), and queued
        // jobs are durable, so the correct move is to get this process
        // replaced. The probe flips 503 immediately via the poolDead latch and
        // the liveness probe restarts the pod gracefully; the delayed exit is
        // the belt-and-braces path for deployments without a liveness probe.
        // Fires at most once.
        workerHealth.onPoolDead((reason) => {
            Logger.error(
                `[scheduler-health] worker pool is dead (${reason}); health probe now reports 503, fallback exit in ${POOL_DEAD_EXIT_DELAY_MS}ms`,
            );
            Sentry.captureException(
                new Error(`Scheduler worker pool dead: ${reason}`),
                { extra: { poolId: workerHealth.getPoolId() } },
            );
            setTimeout(() => {
                process.exit(1);
            }, POOL_DEAD_EXIT_DELAY_MS).unref();
        });
        wireWorkerHealthEvents(schedulerWorkerEventEmitter, workerHealth);
        const worker = this.schedulerWorkerFactory({
            lightdashConfig: this.lightdashConfig,
            analytics: this.analytics,
            serviceRepository: this.serviceRepository,
            models: this.models,
            clients: this.clients,
            utils: this.utils,
            workerHealth,
            prometheusMetrics: this.prometheusMetrics,
        });
        await worker.run();
        return { worker, workerHealth };
    }

    private async initServer(
        worker: SchedulerWorker,
        workerHealth: SchedulerWorkerHealth,
    ) {
        const app = express();
        app.use(rejectNonOriginFormRequestTarget);
        if (this.lightdashConfig.prometheus.extendedMetricsEnabled) {
            app.use(
                this.prometheusMetrics.httpServerRequestMetricsMiddleware(),
            );
        }
        const server = http.createServer(app);
        server.keepAliveTimeout =
            this.lightdashConfig.httpServer.keepAliveTimeoutMs;

        createTerminus(server, {
            signals: ['SIGUSR2', 'SIGTERM', 'SIGINT', 'SIGHUP', 'SIGABRT'],
            healthChecks: {
                '/api/v1/health': () => {
                    const status = worker.isQuiesced
                        ? workerHealth.isHealthyWhileQuiesced()
                        : workerHealth.isHealthy();
                    if (worker.isQuiesced && status.ok) {
                        return Promise.resolve(
                            'Scheduler worker is quiesced for migration',
                        );
                    }
                    const runnerUp = Boolean(
                        worker?.runner && worker.isRunning,
                    );
                    if (runnerUp && status.ok) {
                        return Promise.resolve('Scheduler worker is running');
                    }
                    const reason = !runnerUp
                        ? 'runner not running (worker.isRunning=false or runner=undefined)'
                        : (status.reason ?? 'unknown');
                    Logger.warn(
                        `[scheduler-health] probe=503 poolId=${workerHealth.getPoolId()} reason="${reason}" runnerUp=${runnerUp}`,
                    );
                    return Promise.reject(new Error(reason));
                },
                '/api/v1/livez': () => Promise.resolve(),
            },
            beforeShutdown: async () => {
                Logger.debug('Shutdown signal received');
                Logger.info('Shutting down gracefully');
                worker.logInFlightJobs('received a shutdown signal');
            },
            onSignal: async () => {
                if (this.featureFlagCheckFlushInterval) {
                    clearInterval(this.featureFlagCheckFlushInterval);
                    this.featureFlagCheckFlushInterval = undefined;
                }
                try {
                    this.analytics.trackFeatureFlagChecks(
                        flushFeatureFlagChecks(),
                        'scheduler',
                    );
                    await this.analytics.flushEvents();
                } catch {
                    // telemetry must never break shutdown
                }
                if (this.eventStreamWriter) {
                    Logger.info('Flushing usage event stream writer');
                    await this.eventStreamWriter.close();
                }
                await MotherduckInstanceCache.closeAll('shutdown');
                Logger.info('Stopping Prometheus metrics');
                await this.prometheusMetrics.stop();
                await shutdownOtelTracing();
                if (worker) {
                    Logger.info('Stopping scheduler worker');
                    // worker.stop() (not runner.stop()) so the settling runner
                    // promise is recognised as graceful, not a pool crash.
                    await worker.stop();
                }
            },
            onShutdown: async () => {
                Logger.info('Shutdown complete');
            },
            useExit0: true,
            logger: Logger.error,
            sendFailuresDuringShutdown: true,
            onSendFailureDuringShutdown: async () => {
                Logger.debug('Returning 503 due to shutdown');
            },
        });

        server.listen(this.port);
    }

    public getEventStreamWriter() {
        return this.eventStreamWriter;
    }
}
