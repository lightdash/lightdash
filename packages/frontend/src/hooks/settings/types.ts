import {
    type ApiError,
    type FeatureFlag,
    type HealthState,
    type Organization,
    type Project,
} from '@lightdash/common';
import { type Icon as TablerIcon } from '@tabler/icons-react';
import { type UserWithAbility } from '../user/useUser';
import { type ProjectSettingsAccess } from './projectSettingsAccess';

/**
 * An in-page sub-section heading (e.g. "User impersonation" inside the org
 * "General" page). Indexed by the settings search so page content — not just
 * the sidebar label — surfaces the parent nav entry. This is search metadata
 * only; the page component owns the actual rendering.
 */
export type SettingsPageSection = {
    /** The heading shown on the page. */
    title: string;
    /** Search aliases for this sub-section, e.g. "impersonate". */
    keywords: string[];
};

export type SettingsNavigationItem = {
    label: string;
    to: string;
    icon: TablerIcon;
    /** Render the gradient AI orb instead of `icon` in the sidebar. */
    aiAgentIcon?: boolean;
    isBeta?: boolean;
    /** Hidden search aliases so e.g. "sso" finds "Single Sign-On". */
    keywords: string[];
    /**
     * In-page sub-sections indexed by the settings search so a match on page
     * content surfaces this entry (e.g. "impersonation" finds the "General"
     * page). Omit when the page has no notable sub-sections.
     */
    pageSections?: SettingsPageSection[];
    children: SettingsNavigationItem[];
    exact?: boolean;
    /**
     * The page moved out of settings to the page named here; `to` leads
     * there, and the entry is marked so it isn't mistaken for a settings page.
     */
    movedTo?: string;
    onClick?: () => void;
    /** `data-tour-nav` for scope walkthroughs; hints are declared in SettingsNavigation. */
    tourNav?: string;
};

export type SettingsNavigationSection = {
    id: string;
    title: string;
    /** Secondary line under the title, e.g. the current project name. */
    subtitle: string | null;
    items: SettingsNavigationItem[];
};

/**
 * The settings page's runtime gating inputs (user + abilities,
 * health/organization/project, resolved feature flags) plus the loading/error
 * state of the underlying queries. Returned by `useSettingsContext`; the
 * router, sidebar nav, and a future settings search all derive from it.
 */
export type SettingsContext = {
    showMyAgentConnections: boolean;
    isMyAgentConnectionsLoading: boolean;
    user: UserWithAbility | undefined;
    health: HealthState | undefined;
    organization: Organization | undefined;
    project: Project | undefined;
    showImpersonationPanel: boolean | undefined;
    isCustomRolesEnabled: boolean | undefined;
    isCustomRolesFlagLoading: boolean;
    canAccessAnalyticsSettings: boolean;
    isAnalyticsProjectLoading: boolean;
    isOrganizationRoadmapEnabled: boolean;
    isBillingPortalEnabled: boolean;
    isBillingPortalFlagLoading: boolean;
    // Self-hosted instance with a valid enterprise license.
    isSecurityContactsEnabled: boolean;
    isReleasesEnabled: boolean;
    isReleasesFlagLoading: boolean;
    // Org admin and a contract in force.
    canAccessAiCredits: boolean;
    isAiCreditsLoading: boolean;
    isSsoOrganizationSettingsEnabled: boolean;
    isSsoOrganizationSettingsFlagLoading: boolean;
    isEmailWhitelabelEnabled: boolean;
    isEmailWhitelabelFlagLoading: boolean;
    isScimTokenManagementEnabled: FeatureFlag | undefined;
    isScimFlagLoading: boolean;
    isServiceAccountsEnabled: boolean;
    isAiCopilotEnabledOrTrial: boolean;
    shouldShowAiAgentReviews: boolean;
    // Org-level AI settings access (router config, org settings, review queue).
    canManageOrgAiAgent: boolean;
    // True when the user can manage org AI settings OR has AI agent access in at
    // least one project they can reach. Gates visibility of the "Ask AI" area.
    hasAnyAiAgentAccess: boolean;
    isAiOrganizationSettingsLoading: boolean;
    dataAppsFlag: FeatureFlag | undefined;
    isDataAppsFlagLoading: boolean;
    isLiveSourcesAvailable: boolean;
    // Chart Studio uses org themes, so it opens Themes without data apps.
    isChartStudioAvailable: boolean;
    isResultsCacheAvailable: boolean;
    embeddingEnabled: FeatureFlag | undefined;
    allowPasswordAuthentication: boolean;
    hasSocialLogin: boolean | undefined;
    isAgentIdentityEnabled: boolean;
    isAgentIdentityFlagLoading: boolean;
    isGitProject: boolean;
    /** Which project settings the user can open; see `getProjectSettingsAccess`. */
    projectSettingsAccess: ProjectSettingsAccess;
    isProjectSettingsAccessLoading: boolean;
    projectSettingsAccessError: ApiError | null;
    isContentReviewAvailable: boolean;
    isHealthLoading: boolean;
    healthError: ApiError | null;
    isUserLoading: boolean;
    userError: ApiError | null;
    isOrganizationLoading: boolean;
    organizationError: ApiError | null;
    isActiveProjectUuidLoading: boolean;
    isProjectLoading: boolean;
    projectError: ApiError | null;
};
