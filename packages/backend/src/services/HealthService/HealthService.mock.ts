import {
    AnyType,
    HealthState,
    LightdashMode,
    SessionUser,
} from '@lightdash/common';

export const BaseResponse: HealthState = {
    healthy: true,
    hasManagedAnalytics: false,
    requiresMigration: false,
    migrationWarnings: undefined,
    license: {
        hasLicenseKey: false,
        valid: false,
    },
    version: '0.1.0',
    mode: LightdashMode.DEFAULT,
    demo: {
        projectPickerProjectUuids: [],
    },
    mobile: {
        minimumSupportedVersion: {
            android: null,
            ios: null,
        },
    },
    isAuthenticated: false,
    requiresOrgRegistration: false,
    instanceBrand: null,
    localDbtEnabled: true,
    defaultProject: undefined,
    siteUrl: 'https://test.lightdash.cloud',
    staticIp: '',
    signupUrl: undefined,
    helpMenuUrl: undefined,
    hasEmailClient: false,
    hasPlaygroundProjects: false,
    hasEmailWhitelabel: false,
    hasExtendedUsageAnalytics: false,
    hasMicrosoftTeams: false,
    hasGithub: false,
    hasGitlab: false,
    hasJira: true,
    hasLinear: true,
    hasPostHogOAuth: false,
    hasLinkedInAdsOAuth: false,
    hasSalesforceOAuth: false,
    hasGoogleLiveSources: false,
    hasHeadlessBrowser: false,
    hasSlack: false,
    auth: {
        disablePasswordAuthentication: false,
        requireWorkEmailSignup: false,
        google: {
            enabled: false,
            loginPath: '',
            oauth2ClientId: undefined,
            googleDriveApiKey: undefined,
            enableGCloudADC: false,
        },
        okta: {
            enabled: false,
            loginPath: '',
        },
        oneLogin: {
            enabled: false,
            loginPath: '',
        },
        azuread: {
            enabled: false,
            loginPath: '',
        },
        oidc: {
            enabled: false,
            loginPath: '',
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
        mobileLogin: {
            loginExperienceVersion: 1,
            available: true,
        },
    },
    intercom: {
        apiBase: '',
        appId: '',
    },
    latest: {
        version: '0.2.7',
    },
    pivotTable: {
        maxColumnLimit: 0,
    },
    pylon: {
        appId: '',
        verificationHash: undefined,
    },
    headway: {
        enabled: false,
    },
    query: {
        csvCellsLimit: 100000,
        exportTimeoutMs: 0,
        csvMaxLimit: 5000000,
        maxLimit: 5000,
        queryMaxLimit: 5000,
        maxPageSize: 2500,
        defaultLimit: 500,
        retryQueryOnTransientErrors: true,
    },
    dashboard: {
        maxTilesPerTab: 50,
        maxTabsPerDashboard: 20,
        maxConcurrentTileQueries: null,
        disableSentryTracking: false,
    },
    rudder: {
        dataPlaneUrl: '',
        writeKey: '',
    },
    sentry: {
        environment: '',
        frontend: {
            dsn: '',
        },
        release: '',
        tracesSampleRate: 0,
        profilesSampleRate: 0,
    },
    hasCacheAutocompleResults: false,
    appearance: {
        overrideColorPalette: undefined,
        overrideColorPaletteName: undefined,
    },
    hasBrandfetch: false,
    isAthenaWarehouseIamRoleAuthEnabled: false,
    isSaveCredentialsFormEnabled: false,
    isCustomRolesEnabled: false,
    embedding: { events: undefined },
    ai: {
        analyticsProjectUuid: undefined,
        analyticsDashboardUuid: undefined,
        isAmbientAiEnabled: false,
        threadDumpEnabled: false,
        fastDecisionsEnabled: false,
        voiceTranscriptionAvailable: true,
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
};

export const userMock = {
    userUuid: 'uuid',
    organizationUuid: 'orguuid',
} as AnyType as SessionUser;
