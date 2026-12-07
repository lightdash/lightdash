import { LightdashMode, type HealthState } from '@lightdash/common';

export default function mockHealthResponse(
    overrides: Partial<HealthState> = {},
): HealthState {
    return {
        healthy: true,
        requiresMigration: false,
        license: {
            hasLicenseKey: false,
            valid: false,
        },
        mode: LightdashMode.CLOUD_BETA,
        version: '0.0.0',
        mobile: {
            minimumSupportedVersion: {
                android: null,
                ios: null,
            },
        },
        localDbtEnabled: true,
        isAuthenticated: true,
        requiresOrgRegistration: false,
        instanceBrand: null,
        latest: {
            version: '0.0.0',
        },
        rudder: {
            dataPlaneUrl: '',
            writeKey: '',
        },
        sentry: {
            frontend: {
                dsn: '',
            },
            tracesSampleRate: 0,
            profilesSampleRate: 0,
            release: '',
            environment: '',
        },
        intercom: {
            appId: '',
            apiBase: '',
        },
        pylon: {
            appId: '',
        },
        headway: {
            enabled: false,
        },
        demo: {
            projectPickerProjectUuids: [],
        },
        siteUrl: 'http://localhost:3000',
        staticIp: '',
        signupUrl: undefined,
        helpMenuUrl: undefined,
        query: {
            maxPageSize: 2500,
            maxLimit: 1000000,
            queryMaxLimit: 1000000,
            defaultLimit: 500,
            csvCellsLimit: 100,
            exportTimeoutMs: 600000,
            csvMaxLimit: 5000000,
            retryQueryOnTransientErrors: true,
        },
        dashboard: {
            maxTilesPerTab: 50,
            maxTabsPerDashboard: 20,
            maxConcurrentTileQueries: null,
            disableSentryTracking: false,
        },
        pivotTable: {
            maxColumnLimit: 100,
        },
        hasSlack: false,
        auth: {
            disablePasswordAuthentication: false,
            requireWorkEmailSignup: false,
            google: {
                googleDriveApiKey: '',
                oauth2ClientId: '',
                loginPath: '/login/google',
                enabled: false,
                enableGCloudADC: false,
            },
            okta: {
                loginPath: '/login/okta',
                enabled: false,
            },
            oneLogin: {
                loginPath: '/login/oneLogin',
                enabled: false,
            },
            azuread: {
                loginPath: '/login/azuread',
                enabled: false,
            },
            oidc: {
                loginPath: '/login/oidc',
                enabled: false,
            },
            pat: {
                maxExpirationTimeInDays: undefined,
            },
            snowflake: {
                enabled: false,
            },
            snowflakeAi: {
                enabled: false,
            },
            databricks: {
                enabled: false,
                allowProjectOauthClient: false,
            },
        },
        hasEmailClient: false,
        hasPlaygroundProjects: false,
        hasEmailWhitelabel: false,
        hasHeadlessBrowser: false,
        hasExtendedUsageAnalytics: false,
        hasGithub: false,
        hasGitlab: false,
        hasJira: false,
        hasLinear: false,
        hasPostHogOAuth: false,
        hasLinkedInAdsOAuth: false,
        hasSalesforceOAuth: false,
        hasGoogleLiveSources: false,
        hasCacheAutocompleResults: false,
        hasMicrosoftTeams: false,
        appearance: {
            overrideColorPalette: undefined,
            overrideColorPaletteName: undefined,
        },
        hasBrandfetch: false,
        isAthenaWarehouseIamRoleAuthEnabled: false,
        isSaveCredentialsFormEnabled: false,
        isCustomRolesEnabled: false,
        embedding: {
            events: undefined,
        },
        ai: {
            analyticsProjectUuid: undefined,
            analyticsDashboardUuid: undefined,
            isAmbientAiEnabled: false,
            threadDumpEnabled: false,
            fastDecisionsEnabled: false,
            voiceTranscriptionAvailable: false,
        },
        echarts6: {
            enabled: false,
        },
        funnelBuilder: {
            enabled: false,
        },
        softDelete: {
            enabled: false,
            retentionDays: 30,
        },
        learnSandbox: {
            enabled: false,
        },
        dashboardComments: {
            enabled: true,
        },
        mergeQueryAuthoring: {
            enabled: true,
        },
        preAggregates: {
            enabled: false,
        },
        externalSources: {
            engineAvailable: true,
        },
        dataApps: {
            previewOrigin: null,
            sampleDataEnabled: true,
            capturesEnabled: true,
            runtimeAvailable: false,
        },
        ...overrides,
    };
}
