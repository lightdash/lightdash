import {
    ApiConnectorType,
    HealthState,
    LightdashInstallType,
    LightdashMode,
    SessionUser,
} from '@lightdash/common';
import { createHmac } from 'crypto';
import { getDockerHubVersion } from '../../clients/DockerHub/DockerHub';
import { isAppRuntimeConfigured } from '../../config/appRuntimeAvailability';
import { LightdashConfig } from '../../config/parseConfig';
import { isSnowflakeAgentConfigured } from '../../config/snowflakeAgentConfiguration';
import { isPreAggregatesEnabled } from '../../ee/preAggregates/isPreAggregatesEnabled';
import type { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { MigrationModel } from '../../models/MigrationModel/MigrationModel';
import { OrganizationModel } from '../../models/OrganizationModel';
import { OrganizationSettingsModel } from '../../models/OrganizationSettingsModel';
import { getDuckdbRuntimeConfig } from '../../utils/duckdb/getDuckdbRuntimeConfig';
import { VERSION } from '../../version';
import { BaseService } from '../BaseService';
import type { InstanceBrandService } from '../InstanceBrandService/InstanceBrandService';
import type { LearnSandboxService } from '../LearnSandboxService/LearnSandboxService';
import { LicenseService } from '../LicenseService/LicenseService';
import { resolveOrganizationExportLimits } from '../OrganizationSettingsService/resolveExportLimits';
import { isAnalyticsProjectAvailable } from '../ProjectService/analyticsProject/analyticsProjectAvailability';
import { isLiveIntegrationRegistered } from '../QuerySourceService/live/registry';
import type { ReadinessService } from '../ReadinessService/ReadinessService';

type HealthServiceArguments = {
    lightdashConfig: LightdashConfig;
    licenseService: LicenseService;
    organizationModel: OrganizationModel;
    migrationModel: MigrationModel;
    organizationSettingsModel: OrganizationSettingsModel;
    featureFlagModel: FeatureFlagModel;
    readinessService?: Pick<ReadinessService, 'getReadiness'>;
    learnSandboxService: Pick<LearnSandboxService, 'isRuntimeAvailable'>;
    instanceBrandService: Pick<InstanceBrandService, 'getInstanceBrand'>;
};

export class HealthService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly licenseService: LicenseService;

    private readonly organizationModel: OrganizationModel;

    private readonly migrationModel: MigrationModel;

    private readonly organizationSettingsModel: OrganizationSettingsModel;

    private readonly featureFlagModel: FeatureFlagModel;

    private readonly readinessService?: Pick<ReadinessService, 'getReadiness'>;

    private readonly learnSandboxService: Pick<
        LearnSandboxService,
        'isRuntimeAvailable'
    >;

    private readonly instanceBrandService: Pick<
        InstanceBrandService,
        'getInstanceBrand'
    >;

    constructor({
        organizationModel,
        migrationModel,
        lightdashConfig,
        licenseService,
        organizationSettingsModel,
        featureFlagModel,
        readinessService,
        learnSandboxService,
        instanceBrandService,
    }: HealthServiceArguments) {
        super();
        this.lightdashConfig = lightdashConfig;
        this.licenseService = licenseService;
        this.organizationModel = organizationModel;
        this.migrationModel = migrationModel;
        this.organizationSettingsModel = organizationSettingsModel;
        this.featureFlagModel = featureFlagModel;
        this.readinessService = readinessService;
        this.learnSandboxService = learnSandboxService;
        this.instanceBrandService = instanceBrandService;
    }

    private isEnterpriseEnabled(): boolean {
        return this.lightdashConfig.license.licenseKey !== undefined;
    }

    async getHealthState(
        user: SessionUser | undefined,
        _options: { skipMigrationCheck: boolean } = {
            skipMigrationCheck: false,
        },
    ): Promise<HealthState> {
        const isAuthenticated: boolean = !!user?.userUuid;

        // Resolve the query/CSV limits for the requesting org (override ?? the
        // instance env default). Unauthenticated callers (e.g. the login page)
        // have no org, so they see the instance defaults — unchanged behavior.
        const {
            maxLimit: effectiveMaxLimit,
            csvCellsLimit: effectiveCsvCellsLimit,
        } = user?.organizationUuid
            ? await resolveOrganizationExportLimits(
                  this.organizationSettingsModel,
                  this.lightdashConfig.query,
                  user.organizationUuid,
              )
            : {
                  maxLimit: this.lightdashConfig.query.maxLimit,
                  csvCellsLimit: this.lightdashConfig.query.csvCellsLimit,
              };

        const preAggregatesEnabled = isPreAggregatesEnabled(
            this.lightdashConfig,
        );

        const migrationStartTime = performance.now();
        const { status: migrationStatus, currentVersion } =
            await this.migrationModel.getMigrationStatus();
        const migrationExecutionTime = performance.now() - migrationStartTime;
        const requiresMigration = migrationStatus < 0;
        const readiness = await this.readinessService?.getReadiness();

        if (migrationStatus > 0) {
            console.warn(
                `There are more DB migrations than defined in the code (you are running old code against a newer DB). Current version: ${currentVersion}`,
            );
        }

        const hasOrgsStartTime = performance.now();
        const requiresOrgRegistration =
            !(await this.organizationModel.hasOrgs());
        const hasOrgsExecutionTime = performance.now() - hasOrgsStartTime;

        const localDbtEnabled =
            process.env.LIGHTDASH_INSTALL_TYPE !==
                LightdashInstallType.HEROKU &&
            this.lightdashConfig.mode !== LightdashMode.CLOUD_BETA;

        const getDockerHubVersionStartTime = performance.now();
        const dockerHubVersion = getDockerHubVersion();
        const getDockerHubVersionExecutionTime =
            performance.now() - getDockerHubVersionStartTime;

        this.logger.info(
            `Health check execution times: getMigrationStatus ${migrationExecutionTime.toFixed(
                2,
            )}ms, hasOrgs ${hasOrgsExecutionTime.toFixed(
                2,
            )}ms, getDockerHubVersion ${getDockerHubVersionExecutionTime.toFixed(
                2,
            )}ms`,
        );

        const { recaptcha } = this.lightdashConfig.auth;
        const recaptchaSiteKey = recaptcha?.enabled
            ? recaptcha.siteKey
            : undefined;

        return {
            healthy: true,
            requiresMigration,
            migrationWarnings:
                readiness?.status === 'ready' ? readiness.warnings : undefined,
            license: this.licenseService.getLicenseStatus(),
            mode: this.lightdashConfig.mode,
            demo: {
                projectPickerProjectUuids:
                    this.lightdashConfig.mode === LightdashMode.DEMO
                        ? this.lightdashConfig.demo.projectPickerProjectUuids
                        : [],
            },
            version: VERSION,
            mobile: this.lightdashConfig.mobile,
            localDbtEnabled,
            defaultProject: undefined,
            isAuthenticated,
            requiresOrgRegistration,
            instanceBrand: this.instanceBrandService.getInstanceBrand(),
            latest: { version: dockerHubVersion },
            rudder: this.lightdashConfig.rudder,
            sentry: {
                frontend: this.lightdashConfig.sentry.frontend,
                environment: this.lightdashConfig.sentry.environment,
                release: this.lightdashConfig.sentry.release,
                tracesSampleRate: this.lightdashConfig.sentry.tracesSampleRate,
                profilesSampleRate:
                    this.lightdashConfig.sentry.profilesSampleRate,
            },
            pylon: {
                appId: this.lightdashConfig.pylon.appId,
                verificationHash: this.getPylonVerificationHash(user?.email),
            },
            headway: {
                enabled: this.lightdashConfig.headway.enabled,
            },
            siteUrl: this.lightdashConfig.siteUrl,
            staticIp: this.lightdashConfig.staticIp,
            signupUrl: this.lightdashConfig.signupUrl,
            signupMode: this.lightdashConfig.signupMode,
            helpMenuUrl: this.lightdashConfig.helpMenuUrl,
            query: {
                // Effective for this org (override ?? env default).
                csvCellsLimit: effectiveCsvCellsLimit,
                exportTimeoutMs: this.lightdashConfig.scheduler.jobTimeout,
                maxLimit: effectiveMaxLimit,
                // The instance ceilings an org admin can set the per-org limits
                // to (the env values) — used by the admin panel's "Up to" hints.
                csvMaxLimit: Math.max(
                    this.lightdashConfig.query.csvMaxLimit,
                    this.lightdashConfig.query.csvCellsLimit,
                ),
                queryMaxLimit: this.lightdashConfig.query.maxLimit,
                maxPageSize: this.lightdashConfig.query.maxPageSize,
                // The new-query default, never above this org's effective max.
                defaultLimit: Math.min(
                    this.lightdashConfig.query.defaultLimit,
                    effectiveMaxLimit,
                ),
                retryQueryOnTransientErrors:
                    this.lightdashConfig.query.retryQueryOnTransientErrors,
            },
            dashboard: this.lightdashConfig.dashboard,
            pivotTable: this.lightdashConfig.pivotTable,
            hasSlack: this.hasSlackConfig(),
            hasGithub: process.env.GITHUB_PRIVATE_KEY !== undefined,
            hasGitlab:
                this.lightdashConfig.gitlab.clientId !== undefined &&
                this.lightdashConfig.gitlab.clientSecret !== undefined,
            hasJira: true,
            hasLinear: true,
            hasPostHogOAuth:
                this.lightdashConfig.liveSources.posthog.oauthClientId !==
                undefined,
            hasLinkedInAdsOAuth:
                !!this.lightdashConfig.liveSources.linkedinAds.oauthClientId &&
                !!this.lightdashConfig.liveSources.linkedinAds
                    .oauthClientSecret,
            hasSalesforceOAuth:
                !!this.lightdashConfig.liveSources.salesforce.oauthClientId &&
                !!this.lightdashConfig.liveSources.salesforce.oauthClientSecret,
            hasGoogleLiveSources:
                !!this.lightdashConfig.auth.google.oauth2ClientId &&
                !!this.lightdashConfig.auth.google.oauth2ClientSecret,
            auth: {
                disablePasswordAuthentication:
                    this.lightdashConfig.auth.disablePasswordAuthentication,
                recaptchaSiteKey,
                passwordResetRecaptchaSiteKey: recaptchaSiteKey,
                google: {
                    loginPath: this.lightdashConfig.auth.google.loginPath,
                    oauth2ClientId:
                        this.lightdashConfig.auth.google.oauth2ClientId,
                    googleDriveApiKey:
                        this.lightdashConfig.auth.google.googleDriveApiKey,
                    enabled: this.isGoogleSSOEnabled(),
                    enableGCloudADC:
                        this.lightdashConfig.auth.google.enableGCloudADC,
                },
                okta: {
                    loginPath: this.lightdashConfig.auth.okta.loginPath,
                    enabled: !!this.lightdashConfig.auth.okta.oauth2ClientId,
                },
                oneLogin: {
                    loginPath: this.lightdashConfig.auth.oneLogin.loginPath,
                    enabled:
                        !!this.lightdashConfig.auth.oneLogin.oauth2ClientId,
                },
                azuread: {
                    loginPath: this.lightdashConfig.auth.azuread.loginPath,
                    enabled: !!this.lightdashConfig.auth.azuread.oauth2ClientId,
                },
                oidc: {
                    loginPath: this.lightdashConfig.auth.oidc.loginPath,
                    enabled: !!this.lightdashConfig.auth.oidc.clientId,
                },
                pat: {
                    maxExpirationTimeInDays:
                        this.lightdashConfig.auth.pat.maxExpirationTimeInDays,
                },
                snowflake: {
                    enabled:
                        !!this.lightdashConfig.auth.snowflake.clientId &&
                        this.isEnterpriseEnabled(),
                },
                snowflakeAi: {
                    enabled: isSnowflakeAgentConfigured(this.lightdashConfig),
                },
                databricks: {
                    // Databricks OAuth browser flow requires a configured client ID.
                    enabled:
                        !!this.lightdashConfig.auth.databricks.clientId &&
                        this.isEnterpriseEnabled(),
                    // Not isEnterpriseEnabled(): that is true without a license.
                    allowProjectOauthClient:
                        !!this.lightdashConfig.license.licenseKey,
                },
                mobileLogin: {
                    loginExperienceVersion: 1,
                    available: this.lightdashConfig.auth.mobileLogin.enabled,
                },
            },
            hasEmailClient: !!this.lightdashConfig.smtp,
            // Deliberately not isEnterpriseEnabled(): that check is `!==
            // undefined` against a string|null config value, so it is true
            // even without a license. Existing consumers rely on that
            // behaviour; this new field must not (see PROD-9154).
            hasPlaygroundProjects: !!this.lightdashConfig.license.licenseKey,
            hasEmailWhitelabel: !!this.lightdashConfig.postmark.accountToken,
            hasHeadlessBrowser:
                this.lightdashConfig.headlessBrowser?.host !== undefined,
            hasManagedAnalytics: isAnalyticsProjectAvailable(
                this.lightdashConfig,
                this.licenseService,
            ),
            hasExtendedUsageAnalytics:
                this.lightdashConfig.extendedUsageAnalytics.enabled,
            hasCacheAutocompleResults: false,
            appearance: {
                overrideColorPalette:
                    this.lightdashConfig.appearance.overrideColorPalette,
                overrideColorPaletteName: this.lightdashConfig.appearance
                    .overrideColorPaletteName
                    ? this.lightdashConfig.appearance.overrideColorPaletteName
                    : undefined,
            },
            hasBrandfetch: !!this.lightdashConfig.brandfetch?.apiKey,
            hasMicrosoftTeams: this.lightdashConfig.microsoftTeams.enabled,
            isAthenaWarehouseIamRoleAuthEnabled:
                this.lightdashConfig.athenaWarehouseIamRoleAuth.enabled,
            isSaveCredentialsFormEnabled:
                this.lightdashConfig.saveCredentialsForm.enabled,
            isCustomRolesEnabled:
                this.isEnterpriseEnabled() &&
                this.lightdashConfig.customRoles.enabled,
            embedding: {
                events: this.isEnterpriseEnabled()
                    ? this.lightdashConfig.embedding.events
                    : undefined,
            },
            ai: {
                // Internal identifiers: never sent to signed-out callers.
                analyticsProjectUuid: isAuthenticated
                    ? this.lightdashConfig.ai.analyticsProjectUuid
                    : undefined,
                analyticsDashboardUuid: isAuthenticated
                    ? this.lightdashConfig.ai.analyticsDashboardUuid
                    : undefined,
                // Ambient AI endpoints only exist under a valid licence.
                isAmbientAiEnabled:
                    this.licenseService.getLicenseStatus().valid &&
                    !!this.lightdashConfig.ai.copilot.providers.anthropic
                        ?.apiKey,
                threadDumpEnabled:
                    this.isEnterpriseEnabled() &&
                    this.lightdashConfig.ai.copilot.threadDumpEnabled,
                fastDecisionsEnabled:
                    !!this.lightdashConfig.ai.decisions.apiKey,
                // Same provider config transcribeCapture reads.
                voiceTranscriptionAvailable:
                    !!this.lightdashConfig.ai.copilot.providers.openai?.apiKey,
            },
            echarts6: {
                enabled: false,
            },
            funnelBuilder: {
                enabled: this.lightdashConfig.funnelBuilder.enabled,
            },
            softDelete: {
                enabled: this.lightdashConfig.softDelete.enabled,
                retentionDays: this.lightdashConfig.softDelete.retentionDays,
            },
            dashboardComments: {
                enabled: this.lightdashConfig.dashboardComments.enabled,
            },
            mergeQueryAuthoring: {
                enabled: this.lightdashConfig.mergeQueryAuthoring.enabled,
            },
            preAggregates: {
                enabled: preAggregatesEnabled,
            },
            externalSources: {
                engineAvailable:
                    getDuckdbRuntimeConfig(
                        this.lightdashConfig.preAggregates.s3,
                    ) !== undefined,
            },
            dataApps: {
                previewOrigin: this.lightdashConfig.appRuntime.previewOrigin,
                sampleDataEnabled:
                    this.lightdashConfig.appRuntime.sampleDataEnabled,
                capturesEnabled:
                    this.lightdashConfig.appRuntime.capturesEnabled,
                runtimeAvailable:
                    this.licenseService.getLicenseStatus().valid &&
                    isAppRuntimeConfigured(this.lightdashConfig),
            },
            learnSandbox: {
                enabled: await this.learnSandboxService.isRuntimeAvailable(),
            },
        };
    }

    private hasSlackConfig(): boolean {
        return (
            this.lightdashConfig.slack?.clientId !== undefined &&
            this.lightdashConfig.slack.signingSecret !== undefined
        );
    }

    private isGoogleSSOEnabled(): boolean {
        return (
            this.lightdashConfig.auth.google.oauth2ClientId !== undefined &&
            this.lightdashConfig.auth.google.oauth2ClientSecret !== undefined &&
            this.lightdashConfig.auth.google.enabled
        );
    }

    private getPylonVerificationHash(email: string | undefined) {
        if (!this.lightdashConfig.pylon.identityVerificationSecret || !email) {
            return undefined;
        }

        const secretBytes = Buffer.from(
            this.lightdashConfig.pylon.identityVerificationSecret,
            'hex',
        );

        return createHmac('sha256', secretBytes).update(email).digest('hex');
    }
}
