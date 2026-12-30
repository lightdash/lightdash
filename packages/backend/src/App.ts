import './tracing/bootstrap'; // Must run before modules that can load Knex
import {
    AI_THREAD_FILE_MAX_BYTES,
    AI_THREAD_IMAGE_MAX_BYTES,
    AnyType,
    ApiError,
    getErrorMessage,
    isExpectedError,
    LightdashBuildHashHeader,
    LightdashError,
    LightdashMode,
    LightdashVersionHeader,
    MissingConfigError,
    OauthAuthenticationError,
    UnexpectedServerError,
    UPLOAD_GSHEET_FROM_ROWS_MAX_BYTES,
} from '@lightdash/common';
import { MotherduckInstanceCache } from '@lightdash/warehouses';
import { trace } from '@opentelemetry/api';
import * as Sentry from '@sentry/node';
import { ValidateError } from '@tsoa/runtime';
import flash from 'connect-flash';
import cors from 'cors';
import { EventEmitter } from 'events';
import express, { Express, NextFunction, Request, Response } from 'express';
import expressSession from 'express-session';
import helmet from 'helmet';
import { produce } from 'immer';
import { Knex } from 'knex';
import passport from 'passport';
import refresh from 'passport-oauth2-refresh';
import path from 'path';
import reDoc from 'redoc-express';
import { URL } from 'url';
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
import { KnexSessionStore } from './auth/KnexSessionStore';
import { getObservedSessionVersion } from './auth/observedSessionVersion';
import { createCaptureSessionMiddleware } from './auth/operationAccess/captureSession';
import { getFrontendBuildHash } from './buildHash';
import {
    ClientProviderMap,
    ClientRepository,
} from './clients/ClientRepository';
import {
    startDockerHubVersionPolling,
    stopDockerHubVersionPolling,
} from './clients/DockerHub/DockerHub';
import { setGithubRateLimitObserver } from './clients/github/Github';
import { SlackClient } from './clients/Slack/SlackClient';
import { StaticAssetsS3Client } from './clients/StaticAssets/StaticAssetsS3Client';
import { LightdashConfig } from './config/parseConfig';
import {
    apiKeyPassportStrategy,
    createAzureAdPassportStrategy,
    createGenericOidcPassportStrategy,
    googlePassportStrategy,
    invalidUserErrorHandler,
    isAzureAdPassportStrategyAvailableToUse,
    isGenericOidcPassportStrategyAvailableToUse,
    localPassportStrategy,
    oneLoginPassportStrategy,
    OpenIDClientOktaStrategy,
} from './controllers/authentication';
import {
    AGENT_CONNECTION_REQUEST_PATH,
    parseAgentConnectionApprovalBody,
} from './controllers/authentication/agentConnectionApproval';
import { databricksPassportStrategy } from './controllers/authentication/strategies/databricksStrategy';
import { slackPassportStrategy } from './controllers/authentication/strategies/slackStrategy';
import { snowflakePassportStrategy } from './controllers/authentication/strategies/snowflakeStrategy';
import { createDatabase } from './database/createDatabase';
import { MigrationLeaseManager } from './database/migrationLease';
import { errorHandler, scimErrorHandler } from './errors';
import { buildExpressSessionOptions } from './expressSessionOptions';
import { RegisterRoutes } from './generated/routes';
import apiSpec from './generated/swagger.json';
import {
    createProjectOrganizationLookup,
    registerAuditProjectOrganizationLookup,
} from './logging/auditResourceOwner';
import Logger from './logging/logger';
import { redactFileAccessPath } from './logging/redactFileAccessPath';
import {
    expressWinstonMiddleware,
    expressWinstonPreResponseMiddleware,
    requestExecutionContextMiddleware,
} from './logging/winston';
import { sessionAccountMiddleware } from './middlewares/accountMiddleware';
import { captureSessionExpiryMiddleware } from './middlewares/captureSessionExpiry';
import { createCreditGreylistMiddleware } from './middlewares/creditGreylist/creditGreylist';
import { createCrossSiteWriteGuard } from './middlewares/crossSiteWriteGuard/crossSiteWriteGuard';
import { setDefaultCacheControl } from './middlewares/defaultCacheControl/defaultCacheControl';
import { createDemoModeWriteGuard } from './middlewares/demoModeWriteGuard/demoModeWriteGuard';
import { jwtAuthMiddleware } from './middlewares/jwtAuthMiddleware';
import {
    createSpaIndexHandler,
    setDefaultPermissionsPolicy,
} from './middlewares/permissionsPolicy/permissionsPolicy';
import { keepRawThreadFileBodyPrivate } from './middlewares/rawThreadFileBody';
import { createBaseExpressApp } from './middlewares/requestTargetGuard/createBaseExpressApp';
import { createRestrictUnverifiedSessionMiddleware } from './middlewares/restrictUnverifiedSession/restrictUnverifiedSession';
import { DeprecatedRouteUsageFlusher } from './models/DeprecatedRouteUsageModel/DeprecatedRouteUsageFlusher';
import { flush as flushFeatureFlagChecks } from './models/FeatureFlagModel/flagCheckAggregator';
import { ModelProviderMap, ModelRepository } from './models/ModelRepository';
import PrometheusMetrics from './prometheus/PrometheusMetrics';
import { apiV1Router } from './routers/apiV1Router';
import { createAppPreviewRouter } from './routers/appPreviewRouter';
import {
    blockFrontendSourceMaps,
    registerFrontendAssets,
} from './routers/frontendAssets';
import { createMobileAppRedirectHandler } from './routers/mobileApp';
import {
    createAndroidAssetLinksHandler,
    createAppleAppSiteAssociationHandler,
} from './routers/mobileAppAssociation';
import {
    oauthAuthorizationServerHandler,
    oauthProtectedResourceHandler,
} from './routers/oauthRouter';
import { createProbeRouter } from './routers/probeRouter';
import { SchedulerWorker } from './scheduler/SchedulerWorker';
import { SchedulerWorkerHealth } from './scheduler/SchedulerWorkerHealth';
import { createOrganizationNameResolver } from './sentry/organizationNameResolver';
import { InstanceConfigurationService } from './services/InstanceConfigurationService/InstanceConfigurationService';
import { createCorsOptionsDelegate } from './services/OrganizationSettingsService/CorsPolicy';
import { ReadinessService } from './services/ReadinessService/ReadinessService';
import {
    OperationContext,
    ServiceProviderMap,
    ServiceRepository,
} from './services/ServiceRepository';
import {
    getActiveTraceId,
    initOtelTracing,
    shutdownOtelTracing,
} from './tracing/tracing';
import { helmetForInternalHttpHost } from './utils/internalHttpHost';
import { oauthPopupCoopMiddleware } from './utils/oauthPopupCoop';
import { personaliseSharedSignInError } from './utils/sharedSignInExpiry';
import { UtilProviderMap, UtilRepository } from './utils/UtilRepository';
import { VERSION } from './version';

// Express Request/User type augmentations live in src/@types/express.d.ts
// so they're picked up as ambient declarations regardless of which file is
// the compilation entry point (e.g. knex seed/migrate via sucrase).

initOtelTracing();

const FEATURE_FLAG_CHECK_FLUSH_INTERVAL_MS = 15 * 60 * 1000;

const schedulerWorkerFactory = (context: {
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    serviceRepository: ServiceRepository;
    models: ModelRepository;
    clients: ClientRepository;
    utils: UtilRepository;
    // Optional only so the EE factory override (which reads context.workerHealth) typechecks against this shape.
    workerHealth?: SchedulerWorkerHealth;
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
        msTeamsClient: context.clients.getMsTeamsClient(),
        googleChatClient: context.clients.getGoogleChatClient(),
        catalogService: context.serviceRepository.getCatalogService(),
        encryptionUtil: context.utils.getEncryptionUtil(),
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
        resolveOrganizationName: createOrganizationNameResolver(
            context.models.getOrganizationModel(),
        ),
        prometheusMetrics: context.prometheusMetrics,
    });

/**
 * Minimal lifecycle contract for a TCP server the App can start/stop without
 * importing its implementation. The Postgres wire protocol server (EE-only) is
 * supplied via `pgWireServerFactory` so the semantic-layer endpoint stays in
 * the enterprise codebase and is only wired up under a valid license.
 */
export interface PgWireServerInstance {
    listen(port: number, host?: string): Promise<void>;
    close(): Promise<void>;
}

export type AppArguments = {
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
    customExpressMiddlewares?: Array<(app: Express) => void>; // Array of custom middleware functions
    pgWireServerFactory?: (
        serviceRepository: ServiceRepository,
        analytics: LightdashAnalytics,
    ) => PgWireServerInstance;
    beforeShutdown?: (serviceRepository: ServiceRepository) => Promise<void>;
};

export default class App {
    private readonly serviceRepository: ServiceRepository;

    private readonly lightdashConfig: LightdashConfig;

    private readonly analytics: LightdashAnalytics;

    private readonly port: string | number;

    private readonly environment: 'production' | 'development';

    private schedulerWorker: SchedulerWorker | undefined;

    private pgWireServer: PgWireServerInstance | undefined;

    private readonly pgWireServerFactory: AppArguments['pgWireServerFactory'];

    private readonly beforeShutdown:
        | ((serviceRepository: ServiceRepository) => Promise<void>)
        | undefined;

    private readonly clients: ClientRepository;

    private readonly utils: UtilRepository;

    private readonly models: ModelRepository;

    private readonly database: Knex;

    private readonly schedulerWorkerFactory: typeof schedulerWorkerFactory;

    private readonly prometheusMetrics: PrometheusMetrics;

    private readonly eventStreamWriter: BufferedEventStreamWriter | null;

    private readonly customExpressMiddlewares: Array<(app: Express) => void>;

    private readonly analyticsEventEmitter: EventEmitter;

    private readonly readinessService: ReadinessService;

    private featureFlagCheckFlushInterval: NodeJS.Timeout | undefined;

    private readonly deprecatedRouteUsageFlusher: DeprecatedRouteUsageFlusher;

    constructor(args: AppArguments) {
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
        this.utils = new UtilRepository({
            utilProviders: args.utilProviders,
            lightdashConfig: this.lightdashConfig,
        });
        this.models = new ModelRepository({
            modelProviders: args.modelProviders,
            lightdashConfig: this.lightdashConfig,
            database: this.database,
            utils: this.utils,
        });
        registerAiUsageLedger(createAiUsageLedgerSink(this.models));
        registerAuditProjectOrganizationLookup(
            createProjectOrganizationLookup(this.database),
        );
        this.deprecatedRouteUsageFlusher = new DeprecatedRouteUsageFlusher({
            deprecatedRouteUsageModel:
                this.models.getDeprecatedRouteUsageModel(),
        });
        this.readinessService = new ReadinessService({
            migrationModel: this.models.getMigrationModel(),
            migrationRunLedger: new MigrationLeaseManager({
                database: this.database,
            }),
            ttlMs: this.lightdashConfig.database.readinessProbeTtlMs,
        });
        this.clients = new ClientRepository({
            clientProviders: args.clientProviders,
            context: new OperationContext({
                operationId: 'App#ctor',
                lightdashAnalytics: this.analytics,
                lightdashConfig: this.lightdashConfig,
            }),
            models: this.models,
        });
        this.serviceRepository = new ServiceRepository({
            serviceProviders: args.serviceProviders,
            context: new OperationContext({
                operationId: 'App#ctor',
                lightdashAnalytics: this.analytics,
                lightdashConfig: this.lightdashConfig,
            }),
            clients: this.clients,
            models: this.models,
            utils: this.utils,
            prometheusMetrics: this.prometheusMetrics,
            readinessService: this.readinessService,
        });
        this.schedulerWorkerFactory =
            args.schedulerWorkerFactory || schedulerWorkerFactory;
        this.customExpressMiddlewares = args.customExpressMiddlewares || [];
        this.pgWireServerFactory = args.pgWireServerFactory;
        this.beforeShutdown = args.beforeShutdown;
    }

    async start() {
        this.featureFlagCheckFlushInterval = setInterval(() => {
            try {
                this.analytics.trackFeatureFlagChecks(
                    flushFeatureFlagChecks(),
                    'api',
                );
            } catch {
                // telemetry must never break the app
            }
        }, FEATURE_FLAG_CHECK_FLUSH_INTERVAL_MS);
        this.featureFlagCheckFlushInterval.unref();
        this.deprecatedRouteUsageFlusher.start();

        this.prometheusMetrics.start();
        if (this.lightdashConfig.updateCheck.enabled) {
            startDockerHubVersionPolling();
        }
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

        const expressApp = createBaseExpressApp();

        expressApp.use('/api/v1', createProbeRouter(this.readinessService));

        // Slack must be initialized before our own middleware / routes, which cause the slack app to fail
        this.initSlack(expressApp).catch((e) => {
            Logger.error('Error starting slack bot', e);
        });

        Sentry.setTags({
            k8s_pod_name: this.lightdashConfig.k8s.podName,
            k8s_pod_namespace: this.lightdashConfig.k8s.podNamespace,
            k8s_node_name: this.lightdashConfig.k8s.nodeName,
            lightdash_cloud_instance:
                this.lightdashConfig.lightdashCloudInstance,
        });

        // Load Lightdash middleware/routes last
        await this.initExpress(expressApp);

        // Postgres wire protocol endpoint for the semantic layer (experimental,
        // enterprise-only). The factory is supplied by the EE bootstrap under a
        // valid license; without it the endpoint stays disabled.
        const pgWirePort = this.lightdashConfig.pgWire.port;
        if (pgWirePort && this.pgWireServerFactory) {
            this.pgWireServer = this.pgWireServerFactory(
                this.serviceRepository,
                this.analytics,
            );
            await this.pgWireServer.listen(pgWirePort);
            Logger.info(
                `Postgres wire protocol server listening on port ${pgWirePort}`,
            );
        } else if (pgWirePort) {
            Logger.warn(
                'PGWIRE_PORT is set but the Postgres wire protocol server is an enterprise feature; set a valid license key to enable it.',
            );
        }

        if (this.lightdashConfig.scheduler?.enabled) {
            this.initSchedulerWorker();
            this.prometheusMetrics.monitorQueues(
                this.clients.getSchedulerClient(),
            );
        }

        try {
            const instanceConfigurationService =
                this.serviceRepository.getInstanceConfigurationService<InstanceConfigurationService>();
            await instanceConfigurationService.initializeInstance();
            await instanceConfigurationService.updateInstanceConfiguration();
        } catch (e) {
            if (e instanceof MissingConfigError) {
                Logger.debug(
                    `No instance configuration service found: ${getErrorMessage(
                        e,
                    )}`,
                );
            } else {
                throw e;
            }
        }
    }

    private async initExpress(expressApp: Express) {
        // Lets a caller find the request's trace in their own trace store; the
        // browser-sent sentry-trace ID is not continued in OTel mode.
        expressApp.use((_req, res, next) => {
            const traceId = getActiveTraceId();
            if (traceId) res.setHeader('x-trace-id', traceId);
            next();
        });

        // First, so it also covers routes mounted before the session.
        expressApp.use(setDefaultCacheControl);

        // Short-circuit CORS preflights for data-app iframe asset fetches.
        //
        // The data-app preview iframe uses `sandbox="allow-scripts allow-modals"`
        // (no `allow-same-origin`), so subresource fetches originate from the
        // opaque origin `null`. The global `cors()` middleware below ends those
        // preflights with 204 but, because `null` doesn't match the configured
        // allow-list, omits `Access-Control-Allow-Origin` — which blocks the
        // subsequent asset GET and renders the iframe (and any scheduled
        // screenshot of it) as a blank page. The appPreviewRouter has its own
        // permissive CORS handler for these URLs, but it never runs because
        // `cors()` short-circuits the preflight first. Handling OPTIONS here
        // restores the intended behaviour without widening CORS for any other
        // route. The matching GET handler remains auth-gated by `requireToken`.
        if (this.lightdashConfig.appRuntime.s3) {
            expressApp.options(
                '/api/apps/:appUuid/versions/:version/t/:token/assets/:filename',
                (_req, res) => {
                    res.setHeader('Access-Control-Allow-Origin', '*');
                    res.setHeader(
                        'Access-Control-Allow-Methods',
                        'GET, OPTIONS',
                    );
                    res.setHeader('Access-Control-Allow-Headers', '*');
                    res.setHeader('Access-Control-Max-Age', '86400');
                    res.status(204).end();
                },
            );
        }

        // Cross-Origin Resource Sharing policy (CORS)
        // WARNING: this middleware should be mounted before the helmet middleware
        // (ideally at the top of the middleware stack)
        expressApp.use(
            cors(
                createCorsOptionsDelegate({
                    lightdashConfig: this.lightdashConfig,
                    organizationSettingsModel:
                        this.models.getOrganizationSettingsModel(),
                }),
            ),
        );

        // Demo mode: refuse every write that is not on the allow list, before
        // any router or controller sees it. Does nothing outside demo mode.
        expressApp.use(
            createDemoModeWriteGuard({ mode: this.lightdashConfig.mode }),
        );

        const store = new KnexSessionStore(this.database);

        // Use custom middlewares if provided
        this.customExpressMiddlewares.forEach((middleware) =>
            middleware(expressApp),
        );

        if (this.lightdashConfig.prometheus.extendedMetricsEnabled) {
            expressApp.use(
                this.prometheusMetrics.httpServerRequestMetricsMiddleware(),
            );
        }

        expressApp.post(
            [
                AGENT_CONNECTION_REQUEST_PATH,
                `${AGENT_CONNECTION_REQUEST_PATH}/:requestUuid/decision`,
            ],
            parseAgentConnectionApprovalBody,
        );

        // Raise body-parser limit for the data-apps gsheet export route only.
        // Must run BEFORE the global parser below — `express.json()` is a no-op
        // when `req.body` is already populated, so whichever parser sees the
        // request first wins.
        expressApp.use(
            '/api/v1/gdrive/upload-gsheet-from-rows',
            express.json({ limit: UPLOAD_GSHEET_FROM_ROWS_MAX_BYTES }),
        );
        // Capture the raw request body for the dbt Cloud webhook so its HMAC
        // signature can be verified against the exact bytes that were signed.
        expressApp.use((req, res, next) => {
            if (req.path.endsWith('/dbt-cloud/webhook')) {
                express.json({
                    limit: this.lightdashConfig.maxPayloadSize,
                    verify: (request, _res, buf) => {
                        (request as Request).rawBody = buf;
                    },
                })(req, res, next);
            } else {
                next();
            }
        });
        // Agent conversation documents arrive as a raw body of any content
        // type. Parsing them here keeps the global JSON parser from consuming
        // (or rejecting) `application/json` uploads, and body-parser aborts
        // the request at the size limit instead of draining it. Keep private-body
        // custody directly after these parsers, ahead of JSON/error middleware:
        // Sentry's Express integration otherwise re-captures the parsed req.body.
        expressApp.use(
            '/api/v1/aiAgents/thread-files/images',
            express.raw({ type: () => true, limit: AI_THREAD_IMAGE_MAX_BYTES }),
        );
        expressApp.use(
            '/api/v1/aiAgents/thread-files',
            express.raw({ type: () => true, limit: AI_THREAD_FILE_MAX_BYTES }),
        );
        expressApp.use(
            '/api/v1/aiAgents/thread-files',
            keepRawThreadFileBodyPrivate,
        );
        expressApp.use(
            express.json({ limit: this.lightdashConfig.maxPayloadSize }),
        );

        const reportUris: URL[] = [];
        try {
            if (this.lightdashConfig.sentry.backend.securityReportUri) {
                const sentryReportUri = new URL(
                    this.lightdashConfig.sentry.backend.securityReportUri,
                );
                sentryReportUri.searchParams.set(
                    'sentry_environment',
                    this.environment === 'development'
                        ? 'development'
                        : this.lightdashConfig.mode,
                );
                sentryReportUri.searchParams.set('sentry_release', VERSION);
                reportUris.push(sentryReportUri);
            }
            if (this.lightdashConfig.security.contentSecurityPolicy.reportUri) {
                reportUris.push(
                    new URL(
                        this.lightdashConfig.security.contentSecurityPolicy
                            .reportUri,
                    ),
                );
            }
        } catch (e) {
            Logger.warn('Invalid security report URI', e);
        }

        const contentSecurityPolicyAllowedDomains: string[] = [
            'https://*.sentry.io',
            'https://analytics.lightdash.com',
            'https://*.usepylon.com',
            'https://*.pusher.com', // used by pylon
            'wss://*.pusher.com', // used by pylon
            'https://*.headwayapp.co',
            'https://headway-widget.net',
            'https://*.rudderlabs.com',
            'https://www.googleapis.com',
            'https://apis.google.com',
            'https://accounts.google.com',
            'https://vega.github.io',
            'https://*.lightdash.cloud',
            ...this.lightdashConfig.security.contentSecurityPolicy
                .allowedDomains,
        ];

        const recaptchaSources = this.lightdashConfig.auth.recaptcha?.enabled
            ? [
                  'https://www.google.com/recaptcha/',
                  'https://www.gstatic.com/recaptcha/',
              ]
            : [];

        const helmetConfig = {
            contentSecurityPolicy: {
                directives: {
                    'default-src': [
                        "'self'",
                        ...contentSecurityPolicyAllowedDomains,
                        ...recaptchaSources,
                    ],
                    'img-src': ["'self'", 'data:', 'blob:', 'https://*'],
                    'frame-src': ["'self'", 'https://*'],
                    'frame-ancestors': ["'self'"] as string[],
                    'worker-src': [
                        "'self'",
                        'blob:',
                        ...contentSecurityPolicyAllowedDomains,
                    ],
                    'child-src': [
                        // Fallback of worker-src for safari older than 15.5
                        "'self'",
                        'blob:',
                        ...contentSecurityPolicyAllowedDomains,
                    ],
                    'script-src': [
                        "'self'",
                        "'unsafe-eval'",
                        ...contentSecurityPolicyAllowedDomains,
                        ...recaptchaSources,
                    ],
                    'script-src-elem': [
                        "'self'",
                        "'unsafe-inline'",
                        ...contentSecurityPolicyAllowedDomains,
                        ...recaptchaSources,
                    ],
                    'form-action': [
                        "'self'",
                        ...contentSecurityPolicyAllowedDomains,
                    ],
                    'report-uri': reportUris.map((uri) => uri.href),
                },
                reportOnly:
                    this.lightdashConfig.security.contentSecurityPolicy
                        .reportOnly,
            },
            strictTransportSecurity: {
                maxAge: 31536000,
                includeSubDomains: true,
                preload: true,
            },
            referrerPolicy: {
                policy: 'strict-origin-when-cross-origin',
            },
            noSniff: true,
            xFrameOptions: false,
            crossOriginOpenerPolicy: {
                policy: [LightdashMode.DEMO, LightdashMode.PR].includes(
                    this.lightdashConfig.mode,
                )
                    ? 'unsafe-none'
                    : 'same-origin',
            },
        } as const;

        const helmetForRequest = (config: typeof helmetConfig) =>
            helmetForInternalHttpHost(
                config,
                this.lightdashConfig.headlessBrowser.internalLightdashHost,
            );

        expressApp.use(helmetForRequest(helmetConfig));
        // Popup-based OAuth clients need window.opener to survive sign-in
        expressApp.use(oauthPopupCoopMiddleware);

        // Allow site icons to be embedded cross-origin so MCP hosts
        // (e.g. claude.ai) can display them in connector listings. Claude
        // reads /favicon.ico from the server origin; the rest are the icons
        // the MCP server advertises in its initialize response.
        expressApp.use(
            [
                '/favicon.ico',
                '/favicon-16x16.png',
                '/favicon-32x32.png',
                '/apple-touch-icon.png',
                '/logo-icon.svg',
            ],
            helmet.crossOriginResourcePolicy({ policy: 'cross-origin' }),
        );

        const { frameAncestors } =
            this.lightdashConfig.security.contentSecurityPolicy;
        const embedFrameAncestors = [
            "'self'",
            ...(frameAncestors.length > 0 ? frameAncestors : ['https://*']),
        ];
        const helmetConfigForEmbeds = produce(helmetConfig, (draft) => {
            // eslint-disable-next-line no-param-reassign
            draft.contentSecurityPolicy.directives['frame-ancestors'] =
                embedFrameAncestors;
        });

        expressApp.use('/embed/*', helmetForRequest(helmetConfigForEmbeds));

        expressApp.use('/api/v1/file/*', (_req, res, next) => {
            res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            next();
        });

        const frontendBuildHash = getFrontendBuildHash();

        // Permissions-Policy header that is not yet supported by helmet. More details here: https://github.com/helmetjs/helmet/issues/234
        // The app's HTML page may allow more; see createSpaIndexHandler.
        expressApp.use(setDefaultPermissionsPolicy);
        expressApp.use((req, res, next) => {
            res.setHeader(LightdashVersionHeader, VERSION);
            if (frontendBuildHash) {
                res.setHeader(LightdashBuildHashHeader, frontendBuildHash);
            }
            next();
        });

        // App runtime preview routes — stateless, no session/auth.
        // Registered before session middleware so preview requests
        // never touch the DB for session lookups.
        // Always registered when S3 is configured so the preview router
        // is available regardless of whether the feature is enabled via
        // APPS_RUNTIME_ENABLED env var or the enable-data-apps feature flag.
        if (this.lightdashConfig.appRuntime.s3) {
            const analyticsModel = this.models.getAnalyticsModel();
            expressApp.use(
                '/api/apps',
                createAppPreviewRouter(
                    this.lightdashConfig.appRuntime,
                    this.lightdashConfig.lightdashSecrets,
                    embedFrameAncestors,
                    (p, navigationId) => {
                        void analyticsModel
                            .addAppViewEvent(p.appUuid, p.userUuid)
                            .catch(() =>
                                Logger.warn('Failed to record app view'),
                            );
                        this.analytics.track({
                            event: 'data_app.view',
                            userId: p.userUuid,
                            properties: {
                                organizationId: p.organizationUuid,
                                projectId: p.projectUuid,
                                appUuid: p.appUuid,
                                appSlug: p.appSlug,
                                viewContext: p.viewContext,
                                version: p.version,
                                navigationId,
                            },
                        });
                    },
                    (p, navigationId, outcome) => {
                        this.analytics.track({
                            event: 'data_app.view_outcome',
                            userId: p.userUuid,
                            properties: {
                                organizationId: p.organizationUuid,
                                projectId: p.projectUuid,
                                appUuid: p.appUuid,
                                viewContext: p.viewContext,
                                version: p.version,
                                navigationId,
                                outcome,
                            },
                        });
                    },
                ),
            );
        }

        expressApp.use(express.json());
        expressApp.use(express.urlencoded({ extended: false }));

        registerFrontendAssets(expressApp, {
            assetsDir: path.join(__dirname, '../../frontend/build/assets'),
            staticAssetsClient: new StaticAssetsS3Client({
                lightdashConfig: this.lightdashConfig,
            }),
        });

        expressApp.use(
            expressSession(
                buildExpressSessionOptions(
                    this.lightdashConfig,
                    store,
                    this.port,
                ),
            ),
        );
        expressApp.use(captureSessionExpiryMiddleware);
        expressApp.use(flash());
        expressApp.use(passport.initialize());
        expressApp.use(passport.session());
        // After the session is loaded: the guard only acts on signed-in requests.
        expressApp.use(
            createCrossSiteWriteGuard({
                siteUrl: this.lightdashConfig.siteUrl,
                internalLightdashHost:
                    this.lightdashConfig.headlessBrowser.internalLightdashHost,
            }),
        );

        expressApp.use(expressWinstonPreResponseMiddleware); // log request before response is sent
        expressApp.use(expressWinstonMiddleware); // log request + response
        const creditGreylistMode =
            this.lightdashConfig.security.creditGreylist.mode;
        if (creditGreylistMode !== 'off') {
            expressApp.use(
                createCreditGreylistMiddleware({
                    mode: creditGreylistMode,
                    database: this.database,
                    trustProxy: this.lightdashConfig.trustProxy,
                    trustProxyHops: this.lightdashConfig.trustProxyHops,
                    appOrigins: {
                        siteUrl: this.lightdashConfig.siteUrl,
                        internalLightdashHost:
                            this.lightdashConfig.headlessBrowser
                                .internalLightdashHost,
                    },
                }),
            );
        }

        // After the session, so the page knows whose organisation it serves.
        const serveSpaIndex = createSpaIndexHandler({
            indexPath: path.join(
                __dirname,
                '../../frontend/build',
                'index.html',
            ),
            featureFlagModel: this.models.getFeatureFlagModel(),
        });
        expressApp.get('/', serveSpaIndex);

        /**
         * Service Container
         *
         * In a future iteration, the service repository will be aware of the surrounding
         * request context - for now we simply proxy the existing service repository singleton.
         */
        expressApp.use((req, res, next) => {
            req.services = this.serviceRepository;
            next();
        });

        // Add JWT parsing here so we can get services off the request
        // We'll also be able to add the user to Sentry for embedded users.
        expressApp.use(jwtAuthMiddleware);
        expressApp.use(sessionAccountMiddleware);
        expressApp.use(
            createRestrictUnverifiedSessionMiddleware({
                hasEmailClient: Boolean(this.lightdashConfig.smtp),
            }),
        );
        // Must run after auth so req.user is populated. Stamps every downstream
        // log line with organization_uuid + organization_name via ExecutionContext.
        expressApp.use(requestExecutionContextMiddleware);

        expressApp.use((req, res, next) => {
            if (req.user) {
                Sentry.setUser({
                    id: req.user.userUuid,
                    organization: req.user.organizationUuid,
                    email: req.user.email,
                    username: req.user.email,
                });
                if (req.user.organizationUuid) {
                    Sentry.setTag(
                        'organization.uuid',
                        req.user.organizationUuid,
                    );
                }
                if (req.user.organizationName) {
                    Sentry.setTag(
                        'organization.name',
                        req.user.organizationName,
                    );
                }
                // Sentry tags are error-scope only; stamp the same attribution
                // on the request span so it's queryable in the trace backend.
                trace.getActiveSpan()?.setAttributes({
                    'user.uuid': req.user.userUuid,
                    ...(req.user.organizationUuid && {
                        'organization.uuid': req.user.organizationUuid,
                    }),
                    ...(req.user.organizationName && {
                        'organization.name': req.user.organizationName,
                    }),
                });
            }
            next();
        });

        expressApp.use(
            createCaptureSessionMiddleware({
                featureFlagModel: this.models.getFeatureFlagModel(),
            }),
        );

        // api router
        expressApp.use('/api/v1', apiV1Router);
        RegisterRoutes(expressApp);
        // Api docs
        if (
            this.lightdashConfig.mode === LightdashMode.PR ||
            this.environment !== 'production'
        ) {
            expressApp.get('/api/docs/openapi.json', (req, res) => {
                res.send(apiSpec);
            });
            expressApp.get(
                '/api/docs',
                reDoc({
                    title: 'Lightdash API Docs',
                    specUrl: '/api/docs/openapi.json',
                }),
            );
        }

        // Root-level .well-known endpoints for OAuth discovery (required by many MCP clients)
        // Use the same handlers as the API-level endpoints to ensure consistency
        expressApp.get(
            '/.well-known/oauth-authorization-server',
            oauthAuthorizationServerHandler,
        );
        expressApp.get(
            '/.well-known/oauth-authorization-server/api/v1/mcp',
            oauthAuthorizationServerHandler,
        );

        expressApp.get(
            '/.well-known/oauth-protected-resource',
            oauthProtectedResourceHandler,
        );
        expressApp.get(
            '/.well-known/oauth-protected-resource/api/v1/mcp',
            oauthProtectedResourceHandler,
        );

        const appleAppSiteAssociationHandler =
            createAppleAppSiteAssociationHandler(
                this.lightdashConfig.mobileAppAssociation,
            );
        expressApp.get(
            '/.well-known/apple-app-site-association',
            appleAppSiteAssociationHandler,
        );
        expressApp.get(
            '/apple-app-site-association',
            appleAppSiteAssociationHandler,
        );
        expressApp.get(
            '/.well-known/assetlinks.json',
            createAndroidAssetLinksHandler(
                this.lightdashConfig.mobileAppAssociation,
            ),
        );
        // Outside the app-link paths so a scan always reaches the server.
        expressApp.get(
            '/m/app/:scanId',
            createMobileAppRedirectHandler(
                this.serviceRepository.getMobileAppService(),
                this.lightdashConfig.mobileAppStores,
                this.lightdashConfig.trustProxy,
                this.lightdashConfig.trustProxyHops,
            ),
        );

        // OpenAI Apps domain verification: serves the portal-issued token so
        // OpenAI can confirm we control the domain hosting the MCP server
        const { openaiAppsChallengeToken } = this.lightdashConfig;
        if (openaiAppsChallengeToken) {
            expressApp.get('/.well-known/openai-apps-challenge', (req, res) => {
                res.type('text/plain').send(openaiAppsChallengeToken);
            });
        }

        // frontend static files - no cache
        expressApp.use(
            blockFrontendSourceMaps,
            express.static(path.join(__dirname, '../../frontend/build'), {
                setHeaders: (res) => {
                    // private - browsers can cache but not CDNs
                    // no-cache - caches must revalidate with the origin server before using a cached copy
                    res.setHeader('Cache-Control', 'no-cache, private');
                },
            }),
        );

        // handling api 404s before frontend catch all
        expressApp.use('/api/*', (req, res) => {
            const apiErrorResponse = {
                status: 'error',
                error: {
                    statusCode: 404,
                    name: 'NotFoundError',
                    message: `API endpoint not found`,
                    data: {},
                },
            } satisfies ApiError;
            res.status(404).json(apiErrorResponse);
        });

        // no-cache - browsers revalidate on every request but can cache
        // private - no cdn caching
        expressApp.get('*', serveSpaIndex);

        // Start the server
        const server = expressApp.listen(this.port, () => {
            if (this.environment === 'production') {
                Logger.info(
                    `\n   |     |     |     |     |     |     |\n   |     |     |     |     |     |     |\n   |     |     |     |     |     |     |  \n \\ | / \\ | / \\ | / \\ | / \\ | / \\ | / \\ | /\n  \\|/   \\|/   \\|/   \\|/   \\|/   \\|/   \\|/\n------------------------------------------\nLaunch lightdash at http://localhost:${this.port}\n------------------------------------------\n  /|\\   /|\\   /|\\   /|\\   /|\\   /|\\   /|\\\n / | \\ / | \\ / | \\ / | \\ / | \\ / | \\ / | \\\n   |     |     |     |     |     |     |\n   |     |     |     |     |     |     |\n   |     |     |     |     |     |     |`,
                );
            }
        });
        server.keepAliveTimeout =
            this.lightdashConfig.httpServer.keepAliveTimeoutMs;

        // Errors
        Sentry.setupExpressErrorHandler(expressApp);
        expressApp.use(scimErrorHandler); // SCIM error check before general error handler
        expressApp.use(invalidUserErrorHandler);
        expressApp.use(
            (rawError: Error, req: Request, res: Response, _: NextFunction) => {
                const error = personaliseSharedSignInError(
                    rawError,
                    req.account?.isRegisteredUser()
                        ? req.account.user.id
                        : null,
                );
                const errorResponse = errorHandler(error);
                // A validation error holds the submitted values, which can
                // be credentials: it is logged below without them
                if (
                    error instanceof UnexpectedServerError ||
                    !(
                        error instanceof LightdashError ||
                        error instanceof ValidateError
                    )
                ) {
                    // This intentionally uses console vs. winston because of problems from some error/JSON payloads.
                    console.error(error);
                }
                if (!isExpectedError(errorResponse)) {
                    Logger.error(
                        `Handled error of type ${errorResponse.name} on [${req.method}] ${redactFileAccessPath(req.path)}`,
                        errorResponse,
                    );

                    if (process.env.NODE_ENV === 'development') {
                        Logger.error(error.stack);
                    }

                    this.analytics.track({
                        event: 'api.error',
                        userId: req.user?.userUuid,
                        anonymousId: !req.user?.userUuid
                            ? LightdashAnalytics.anonymousId
                            : undefined,
                        properties: {
                            name: errorResponse.name,
                            statusCode: errorResponse.statusCode,
                            route: redactFileAccessPath(req.path),
                            method: req.method,
                        },
                    });
                }

                // Check if this is an OAuth endpoint and return OAuth2-compliant error response
                if (error instanceof OauthAuthenticationError) {
                    const oauthErrorResponse = {
                        error: errorResponse.data?.error || 'server_error',
                        error_description: errorResponse.message,
                    };
                    res.status(errorResponse.statusCode).send(
                        oauthErrorResponse,
                    );
                    return;
                }

                const apiErrorResponse: ApiError = {
                    status: 'error',
                    error: {
                        statusCode: errorResponse.statusCode,
                        name: errorResponse.name,
                        message: errorResponse.message,
                        data: errorResponse.data,
                        sentryTraceId:
                            // Only return the Sentry trace ID for unexpected server errors
                            errorResponse.statusCode === 500
                                ? Sentry.getActiveSpan()?.spanContext().traceId
                                : undefined,
                        sentryEventId:
                            // Only return the Sentry event ID for unexpected server errors
                            errorResponse.statusCode === 500
                                ? Sentry.lastEventId()
                                : undefined,
                    },
                };

                res.status(errorResponse.statusCode).send(apiErrorResponse);
            },
        );

        // Authentication
        const userService = this.serviceRepository.getUserService();

        passport.use(apiKeyPassportStrategy({ userService }));
        passport.use(
            localPassportStrategy({
                userService,
            }),
        );

        // Refresh strategies also need to be registered on SchedulerApp
        if (googlePassportStrategy) {
            passport.use(googlePassportStrategy);
            refresh.use(googlePassportStrategy);
        }
        // Always register the Okta strategy: it resolves its config per
        // request (per-org DB config by email, else instance env config), so
        // it must be available even when no instance-level Okta env config is
        // set.
        passport.use('okta', new OpenIDClientOktaStrategy());
        if (oneLoginPassportStrategy) {
            passport.use('oneLogin', oneLoginPassportStrategy);
        }
        if (isAzureAdPassportStrategyAvailableToUse) {
            passport.use('azuread', await createAzureAdPassportStrategy());
        }
        if (isGenericOidcPassportStrategyAvailableToUse) {
            passport.use('oidc', await createGenericOidcPassportStrategy());
        }
        if (snowflakePassportStrategy) {
            passport.use('snowflake', snowflakePassportStrategy);
            refresh.use('snowflake', snowflakePassportStrategy);
        }

        if (databricksPassportStrategy) {
            passport.use('databricks', databricksPassportStrategy);
            refresh.use('databricks', databricksPassportStrategy);
        }
        if (slackPassportStrategy) {
            passport.use('slack', slackPassportStrategy);
        }

        passport.serializeUser((user, done) => {
            // On login (user changes), user.userUuid is written to the session store in the `sess.passport.data` field
            // A password sign-in keeps the version its password was checked at
            const observedVersion = getObservedSessionVersion(user);
            (observedVersion === undefined
                ? userService.getSessionVersion(user.userUuid)
                : Promise.resolve(observedVersion)
            )
                .then((sessionVersion) =>
                    done(null, {
                        id: user.userUuid,
                        organization: user.organizationUuid,
                        // Start of the session, for the per-org maximum session length
                        loginAt: Date.now(),
                        // Lets every session of the user be ended at once
                        sessionVersion,
                    }),
                )
                .catch(done);

            // Fire-and-forget: run once-per-login setup tasks
            void userService.onLogin(user).catch((err) => {
                Logger.error('Failed to run onLogin tasks', err);
            });
        });

        // Before each request handler we read `sess.passport.user` from the session store
        passport.deserializeUser(
            async (
                req: express.Request,
                passportUser: {
                    id: string;
                    organization: string;
                    loginAt?: number;
                    sessionVersion?: number;
                },
                done: (err: unknown, user?: Express.User | false) => void,
            ) => {
                try {
                    const sessionUser = await userService.resolveSessionUser(
                        passportUser,
                        req.session?.impersonation,
                        () => {
                            delete req.session.impersonation;
                        },
                    );
                    done(null, sessionUser);
                } catch (e) {
                    done(e);
                }
            },
        );

        return expressApp;
    }

    private async initSlack(expressApp: Express) {
        const slackClient = this.clients.getSlackClient();
        await slackClient.start(expressApp);

        const slackService = this.serviceRepository.getSlackService();
        slackService.setupEventListeners();
    }

    private initSchedulerWorker() {
        this.schedulerWorker = this.schedulerWorkerFactory({
            lightdashConfig: this.lightdashConfig,
            analytics: this.analytics,
            serviceRepository: this.serviceRepository,
            models: this.models,
            clients: this.clients,
            utils: this.utils,
            prometheusMetrics: this.prometheusMetrics,
        });

        this.schedulerWorker.run().catch((e) => {
            Logger.error('Error starting scheduler worker', e);
        });
    }

    async stop() {
        try {
            await this.beforeShutdown?.(this.serviceRepository);
        } catch (error) {
            Logger.error('Error running pre-shutdown hook', error);
        }

        if (this.featureFlagCheckFlushInterval) {
            clearInterval(this.featureFlagCheckFlushInterval);
            this.featureFlagCheckFlushInterval = undefined;
        }
        stopDockerHubVersionPolling();
        await this.deprecatedRouteUsageFlusher.stop();
        try {
            this.analytics.trackFeatureFlagChecks(
                flushFeatureFlagChecks(),
                'api',
            );
            await this.analytics.flushEvents();
        } catch {
            // telemetry must never break shutdown
        }
        if (this.pgWireServer) {
            await this.pgWireServer.close();
            Logger.info('Stopped Postgres wire protocol server');
        }
        if (this.eventStreamWriter) {
            await this.eventStreamWriter.close();
            Logger.info('Flushed usage event stream writer');
        }
        await MotherduckInstanceCache.closeAll('shutdown');
        await this.prometheusMetrics.stop();
        await shutdownOtelTracing();
        if (this.schedulerWorker) {
            try {
                await this.schedulerWorker.stop();
                Logger.info('Stopped scheduler worker');
            } catch (e) {
                Logger.error('Error stopping scheduler worker', e);
            }
        }
    }

    getServiceRepository() {
        return this.serviceRepository;
    }

    getModels() {
        return this.models;
    }

    getClients() {
        return this.clients;
    }

    getDatabase() {
        return this.database;
    }

    getEventStreamWriter() {
        return this.eventStreamWriter;
    }
}
