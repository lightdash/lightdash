// Every route that answers without login middleware. routeInventory.test.ts
// fails on an unlisted route without login, and on an entry that no longer matches one.
export type PublicRouteKind =
    // Answers anyone the same way.
    | 'anonymous'
    // Answers anyone; a login or token changes the answer.
    | 'optional-login'
    // Starts or finishes a sign-in, sign-up or OAuth flow.
    | 'sign-in'
    // Needs a code, token or signature that the handler or service checks.
    | 'secret'
    // The handler or service refuses callers without a login or embed token.
    | 'handler-check'
    // Middleware only; another route answers.
    | 'pass-through';

export type PublicRoute = {
    kind: PublicRouteKind;
    reason: string;
};

const embedRoute: PublicRoute = {
    kind: 'handler-check',
    reason: 'Embed JWT from the global middleware; the handler asserts embedded auth.',
};
const oauthDiscovery: PublicRoute = {
    kind: 'anonymous',
    reason: 'OAuth discovery metadata.',
};
const scimDiscovery: PublicRoute = {
    kind: 'anonymous',
    reason: 'SCIM discovery document (RFC 7644).',
};
const integrationCallback: PublicRoute = {
    kind: 'handler-check',
    reason: 'Integration OAuth callback; the handler requires a registered account and the session OAuth state.',
};
const appPreview: PublicRoute = {
    kind: 'secret',
    reason: 'Data app preview under /api/apps; HS256 preview token in the path.',
};
const headlessTestRoute: PublicRoute = {
    kind: 'anonymous',
    reason: 'Headless browser test helper, registered only in PR mode.',
};
const sso = (provider: string, step: 'start' | 'callback'): PublicRoute => ({
    kind: 'sign-in',
    reason: `${provider} sign-in ${step}.`,
});

export const PUBLIC_ROUTES: Readonly<Record<string, PublicRoute>> = {
    // TSOA controllers
    'AppGenerateController.recordViewOutcome': {
        kind: 'secret',
        reason: 'Data app preview token bound to the app, version and project.',
    },
    'EmbedController.embedCalculateSubtotalsFromQuery': embedRoute,
    'EmbedController.embedCalculateTotalFromQuery': embedRoute,
    'EmbedController.embedCalculateTotalFromSavedChart': embedRoute,
    'EmbedController.executeAsyncDashboardSqlChartTileQuery': embedRoute,
    'EmbedController.executeAsyncDashboardTileQuery': embedRoute,
    'EmbedController.getEmbedAppPreviewToken': embedRoute,
    'EmbedController.getEmbedChartResults': embedRoute,
    'EmbedController.getEmbedDashboard': embedRoute,
    'EmbedController.getEmbedDashboardAvailableFilters': embedRoute,
    'EmbedController.getEmbedDashboardSqlChartTile': embedRoute,
    'EmbedController.getEmbedDataAppVizPreviewToken': embedRoute,
    'EmbedController.getEmbedDataAppVizRenderMetadata': embedRoute,
    'EmbedController.getEmbedProjectDataAppVisualization': embedRoute,
    'EmbedController.getEmbedProjectDataAppVizPreviewToken': embedRoute,
    'EmbedController.getEmbedProjectDataAppVizRenderMetadata': embedRoute,
    'EmbedController.getEmbedUserInfo': embedRoute,
    'EmbedController.listEmbedProjectDataAppVisualizations': embedRoute,
    'EmbedController.searchFilterValues': embedRoute,
    'FeatureFlagController.getFeatureFlag': {
        kind: 'optional-login',
        reason: 'Login and invite pages read flags; the CLI sends a token.',
    },
    'FileController.getFile': {
        kind: 'secret',
        reason: "Persistent download link; the service enforces the file's access mode (signed token, login or project access) and expiry.",
    },
    'GithubInstallController.githubOauthCallback': integrationCallback,
    'GitlabController.gitlabOauthCallback': integrationCallback,
    'InviteLinksController.activateInviteLink': {
        kind: 'secret',
        reason: 'Invite code; creates the invited user and signs them in.',
    },
    'InviteLinksController.getInviteLink': {
        kind: 'secret',
        reason: 'Invite code; returns the invite for the sign-up page.',
    },
    'JiraController.jiraOauthCallback': integrationCallback,
    'LinearController.linearOauthCallback': integrationCallback,
    'MobileSignInCapabilitiesController.getCapabilities': {
        kind: 'anonymous',
        reason: 'Sign-in capabilities for the mobile app.',
    },
    'OrganizationBrandController.getInstanceBrandLogo': {
        kind: 'anonymous',
        reason: 'Instance logo for the login page.',
    },
    'OrganizationBrandController.getOrganizationBrandFavicon': {
        kind: 'optional-login',
        reason: "The organization's favicon when logged in, the default otherwise.",
    },
    'PostHogOAuthController.getPostHogOAuthClientMetadata': {
        kind: 'anonymous',
        reason: 'OAuth client metadata document.',
    },
    'ProjectController.testWebhook': {
        kind: 'secret',
        reason: 'dbt Cloud webhook; the service checks an HMAC signature over the raw body.',
    },
    'PromptController.getPrompt': {
        kind: 'anonymous',
        reason: 'Public prompt instructions as markdown.',
    },
    'ProvisioningController.provisionOrganization': {
        kind: 'secret',
        reason: 'Off unless a trusted provisioner is configured; verifies a single-use identity token.',
    },
    'ProvisioningControllerV2.provisionInvitedOrganization': {
        kind: 'secret',
        reason: 'Off unless a trusted provisioner is configured; verifies a single-use identity token.',
    },
    'ScimRootController.getResourceType': scimDiscovery,
    'ScimRootController.getResourceTypes': scimDiscovery,
    'ScimRootController.getSchema': scimDiscovery,
    'ScimRootController.getSchemas': scimDiscovery,
    'ScimRootController.getServiceProviderConfig': scimDiscovery,
    'SlackController.getCardImage': {
        kind: 'secret',
        reason: 'Slack unfurl card image by 21-character id.',
    },
    'SlackController.getPreview': {
        kind: 'secret',
        reason: 'Slack unfurl preview by 21-character id.',
    },
    'UserController.createPendingSignup': {
        kind: 'sign-in',
        reason: 'Starts an email-verified sign-up.',
    },
    'UserController.getLoginOptions': {
        kind: 'sign-in',
        reason: 'Login page asks which sign-in methods apply to an email.',
    },
    'UserController.registerUser': {
        kind: 'sign-in',
        reason: 'Sign-up; the service checks that registration is open.',
    },
    'UserController.requestEmailOtpLogin': {
        kind: 'sign-in',
        reason: 'Sends a one-time sign-in code.',
    },
    'UserController.verifyEmailOtpLogin': {
        kind: 'sign-in',
        reason: 'Signs in with a one-time code.',
    },
    'UserController.verifyPendingSignup': {
        kind: 'sign-in',
        reason: 'Verifies a pending sign-up code.',
    },
    'WarehouseConnectController.deposit': {
        kind: 'secret',
        reason: 'Deposits warehouse credentials against a single-use connect code.',
    },

    // Express routes: `<router variable> <METHOD> <path relative to its mount>`
    'aiAgentMcpOAuthCallbackRouter GET /aiAgents/mcp/oauth/authorize': {
        kind: 'handler-check',
        reason: 'MCP server OAuth start under /api/v1; the handler sends anonymous callers to login.',
    },
    'aiAgentMcpOAuthCallbackRouter GET /aiAgents/mcp/oauth/callback': {
        kind: 'handler-check',
        reason: 'MCP server OAuth callback under /api/v1; checks state, session nonce and the session user.',
    },
    'apiV1Router GET /auth/slack': sso('Slack', 'start'),
    'apiV1Router GET /auth/slack/callback': sso('Slack', 'callback'),
    'apiV1Router GET /flash': {
        kind: 'anonymous',
        reason: "The caller's own session flash messages.",
    },
    'apiV1Router GET /health': {
        kind: 'optional-login',
        reason: 'Instance health and settings for the app and the CLI.',
    },
    'apiV1Router GET /login/bigquery': sso('BigQuery OAuth', 'start'),
    'apiV1Router GET /login/gdrive': sso('Google Drive OAuth', 'start'),
    'apiV1Router GET /logout': {
        kind: 'anonymous',
        reason: "Ends the caller's session.",
    },
    'apiV1Router GET lightdashConfig.auth.azuread.callbackPath': sso(
        'Azure AD',
        'callback',
    ),
    'apiV1Router GET lightdashConfig.auth.azuread.loginPath': sso(
        'Azure AD',
        'start',
    ),
    'apiV1Router GET lightdashConfig.auth.google.callbackPath': sso(
        'Google',
        'callback',
    ),
    'apiV1Router GET lightdashConfig.auth.google.loginPath': sso(
        'Google',
        'start',
    ),
    'apiV1Router GET lightdashConfig.auth.oidc.callbackPath': sso(
        'OIDC',
        'callback',
    ),
    'apiV1Router GET lightdashConfig.auth.oidc.loginPath': sso('OIDC', 'start'),
    'apiV1Router GET lightdashConfig.auth.okta.callbackPath': sso(
        'Okta',
        'callback',
    ),
    'apiV1Router GET lightdashConfig.auth.okta.loginPath': sso('Okta', 'start'),
    'apiV1Router GET lightdashConfig.auth.oneLogin.callbackPath': sso(
        'OneLogin',
        'callback',
    ),
    'apiV1Router GET lightdashConfig.auth.oneLogin.loginPath': sso(
        'OneLogin',
        'start',
    ),
    'apiV1Router GET lightdashConfig.auth.snowflake.callbackPath': sso(
        'Snowflake',
        'callback',
    ),
    'apiV1Router GET lightdashConfig.auth.snowflake.loginPath': sso(
        'Snowflake',
        'start',
    ),
    'apiV1Router POST /login': {
        kind: 'sign-in',
        reason: 'Password sign-in.',
    },
    'app GET metricsPath': {
        kind: 'anonymous',
        reason: 'Prometheus metrics on their own port, when enabled.',
    },
    'expressApp GET *': {
        kind: 'anonymous',
        reason: 'Single-page app fallback.',
    },
    'expressApp GET /': {
        kind: 'anonymous',
        reason: 'Single-page app index.',
    },
    'expressApp GET /.well-known/apple-app-site-association': {
        kind: 'anonymous',
        reason: 'Mobile app association file.',
    },
    'expressApp GET /.well-known/assetlinks.json': {
        kind: 'anonymous',
        reason: 'Mobile app association file.',
    },
    'expressApp GET /.well-known/oauth-authorization-server': oauthDiscovery,
    'expressApp GET /.well-known/oauth-authorization-server/api/v1/mcp':
        oauthDiscovery,
    'expressApp GET /.well-known/oauth-protected-resource': oauthDiscovery,
    'expressApp GET /.well-known/oauth-protected-resource/api/v1/mcp':
        oauthDiscovery,
    'expressApp GET /.well-known/openai-apps-challenge': {
        kind: 'anonymous',
        reason: 'Domain verification token, registered only when configured.',
    },
    'expressApp GET /api/docs': {
        kind: 'anonymous',
        reason: 'API docs, registered in PR mode or outside production.',
    },
    'expressApp GET /api/docs/openapi.json': {
        kind: 'anonymous',
        reason: 'OpenAPI spec, registered in PR mode or outside production.',
    },
    'expressApp GET /apple-app-site-association': {
        kind: 'anonymous',
        reason: 'Mobile app association file.',
    },
    'expressApp GET /assets/*': {
        kind: 'anonymous',
        reason: 'Frontend build assets.',
    },
    'expressApp GET /m/app/:scanId': {
        kind: 'anonymous',
        reason: 'Mobile app download redirect; records a scan.',
    },
    'expressApp OPTIONS /api/apps/:appUuid/versions/:version/t/:token/assets/:filename':
        {
            kind: 'anonymous',
            reason: 'CORS preflight for data app preview assets.',
        },
    'expressApp POST AGENT_CONNECTION_REQUEST_PATH': {
        kind: 'pass-through',
        reason: 'Body parser; AgentConnectionController answers and authenticates.',
    },
    'expressApp POST `${AGENT_CONNECTION_REQUEST_PATH}/:requestUuid/decision`':
        {
            kind: 'pass-through',
            reason: 'Body parser; AgentConnectionController answers and authenticates.',
        },
    'headlessBrowserRouter GET /callback/:flag': headlessTestRoute,
    'headlessBrowserRouter GET /image/': headlessTestRoute,
    'headlessBrowserRouter GET /test/:flag': headlessTestRoute,
    'headlessBrowserRouter POST /login': {
        kind: 'secret',
        reason: 'Headless browser sign-in with a single-use grant.',
    },
    'oauthRouter GET /.well-known/oauth-authorization-server': oauthDiscovery,
    'oauthRouter GET /.well-known/oauth-authorization-server/api/v1/mcp':
        oauthDiscovery,
    'oauthRouter GET /.well-known/oauth-protected-resource': oauthDiscovery,
    'oauthRouter GET /.well-known/oauth-protected-resource/api/v1/mcp':
        oauthDiscovery,
    'oauthRouter GET /authorize': {
        kind: 'sign-in',
        reason: 'OAuth authorize page; sends anonymous callers to login.',
    },
    'oauthRouter POST /authorize': {
        kind: 'handler-check',
        reason: 'OAuth authorize decision; the handler refuses callers without a login.',
    },
    'oauthRouter POST /introspect': {
        kind: 'handler-check',
        reason: 'Token introspection; the handler refuses callers without a login.',
    },
    'oauthRouter POST /mobile-sign-in/cancel': {
        kind: 'sign-in',
        reason: 'Cancels a mobile sign-in.',
    },
    'oauthRouter POST /mobile-sign-in/claim': {
        kind: 'sign-in',
        reason: 'Claims a mobile sign-in with a code and PKCE verifier.',
    },
    'oauthRouter POST /register': {
        kind: 'sign-in',
        reason: 'OAuth dynamic client registration (RFC 7591).',
    },
    'oauthRouter POST /revoke': {
        kind: 'secret',
        reason: 'Revokes the token the caller sends.',
    },
    'oauthRouter POST /token': {
        kind: 'sign-in',
        reason: 'OAuth token endpoint; client credentials, code and PKCE.',
    },
    'passwordResetLinksRouter GET /:code': {
        kind: 'secret',
        reason: 'Checks a password reset code.',
    },
    'passwordResetLinksRouter POST /': {
        kind: 'secret',
        reason: 'Sets a new password with a reset code.',
    },
    'router GET /:appUuid/versions/:version/t/:token': appPreview,
    'router GET /:appUuid/versions/:version/t/:token/': appPreview,
    'router GET /:appUuid/versions/:version/t/:token/assets/:filename':
        appPreview,
    'router GET /livez': {
        kind: 'anonymous',
        reason: 'Liveness probe.',
    },
    'router GET /readyz': {
        kind: 'anonymous',
        reason: 'Readiness probe.',
    },
    'userRouter POST /password/reset': {
        kind: 'sign-in',
        reason: 'Sends a password reset email.',
    },
};
