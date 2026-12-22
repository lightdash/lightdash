import 'express-session';
import { type OpenIdLinkIntent } from '../controllers/authentication/openIdLinkIntent';
import { type DatabricksOAuthSession } from '../controllers/authentication/strategies/databricksOAuthFlow';
import { type McpOAuthPendingState } from '../ee/services/ai/mcpOAuthSession';
import {
    type GoogleOAuthSession,
    type LinkedInAdsOAuthSession,
    type LiveSourceReturnTo,
    type PendingGoogleLiveSource,
    type PostHogOAuthSession,
    type SalesforceOAuthSession,
} from '../ee/services/LiveSourceService/LiveSourceService';
import { type AgentConnectAttempt } from '../services/AiAccessService/AiAccessService';

declare module 'express-session' {
    interface SessionData {
        passport?: { user?: unknown };
        'oauth2:snowflake-ai'?: { state?: string };
        agentConnectBindings?: Record<
            string,
            { organizationUuid: string; clientVersion: string | null }
        >;
        agentConnectAttempts?: Record<string, AgentConnectAttempt>;
        /** Kept apart from `oauth`, which other sign-ins reset. */
        pendingGoogleLiveSource?: PendingGoogleLiveSource;
        mcpOAuthPending?: Record<string, McpOAuthPendingState>;
        openIdLinkIntent?: OpenIdLinkIntent;
        oauth: {
            inviteCode?: string | undefined;
            returnTo?: string | undefined;
            intent?: 'link' | undefined;
            githubFlow?: 'installation' | 'user_link' | undefined;
            githubInstallation?: {
                installationId: string;
                organizationUuid: string;
            };
            codeVerifier?: string | undefined;
            state?: string | undefined;
            linear?: {
                clientId: string;
                encryptedClientSecret: string;
                codeVerifier: string;
                redirectUri: string;
            };
            jira?: {
                redirectUri: string;
                clientId: string;
                encryptedClientSecret: string;
            };
            postHog?: PostHogOAuthSession;
            linkedInAds?: LinkedInAdsOAuthSession;
            salesforce?: SalesforceOAuthSession;
            googleLiveSource?: GoogleOAuthSession;
            liveSourceReturnTo?: LiveSourceReturnTo;
            isPopup?: boolean | undefined;
            databricks?: DatabricksOAuthSession;
            redshiftAwsSso?: {
                clientId: string;
                clientSecret: string;
                deviceCode: string;
                region: string;
                startUrl: string;
                expiresAt: number;
            };
            azureAdStrategyName?: string | undefined;
            oktaOrganizationUuid?: string | undefined;
            oidcStrategyName?: string | undefined;
            oneLoginStrategyName?: string | undefined;
        };
        slack: {
            teamId?: string | undefined;
            channelId?: string | undefined;
            messageTs?: string | undefined;
            threadTs?: string | undefined;
            trigger?: 'vote' | 'app_mention' | undefined;
        };
        // Set on headless browser logins; the session must not outlive it
        captureExpiresAt?: number;
        headlessServiceAccount?: {
            userUuid: string;
            serviceAccountUuid: string;
        };
        impersonation?: {
            adminUserUuid: string;
            adminName: string;
            adminEmail: string;
            adminFirstName?: string;
            adminLastName?: string;
            adminRole: string;
            targetUserUuid: string;
            startedAt: string;
        };
    }
}
