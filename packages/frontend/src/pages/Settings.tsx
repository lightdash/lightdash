import { subject } from '@casl/ability';
import {
    AGENT_IDENTITY_SETTINGS_PATH,
    LightdashMode,
    ProjectType,
} from '@lightdash/common';
import {
    Anchor,
    ActionIcon,
    Box,
    Divider,
    Group,
    ScrollArea,
    Stack,
    Text,
    Title,
    Tooltip,
} from '@mantine/core';
import { useDebouncedValue, useLocalStorage } from '@mantine/hooks';
import {
    IconLayoutSidebarLeftCollapse,
    IconLayoutSidebarLeftExpand,
} from '@tabler/icons-react';
import { useMemo, useState, type FC } from 'react';
import {
    matchPath,
    Navigate,
    useLocation,
    useParams,
    useRoutes,
    type RouteObject,
} from 'react-router';
import { useIsLeftNavigationShown } from '../components/AppSidebar/useIsLeftNavigationShown';
import ErrorState from '../components/common/ErrorState';
import MantineIcon from '../components/common/MantineIcon';
import Page from '../components/common/Page/Page';
import PageBreadcrumbs from '../components/common/PageBreadcrumbs';
import {
    SettingRow,
    SettingsSection,
} from '../components/common/Settings/SettingLayout';
import {
    SettingsCard,
    SettingsGridCard,
} from '../components/common/Settings/SettingsCard';
import {
    SettingsPage,
    SettingsPageDocumentationLink,
} from '../components/common/Settings/SettingsPage';
import PageSpinner from '../components/PageSpinner';
import ProjectSettings from '../components/Settings/ProjectSettings';
import SettingsNavigation from '../components/Settings/SettingsNavigation';
import { isSettingsSearchFocusRequested } from '../components/Settings/settingsSearchFocus';
import SettingsSearchInput from '../components/Settings/SettingsSearchInput';
import AccessTokensPanel from '../components/UserSettings/AccessTokensPanel';
import AllowedDomainsPanel from '../components/UserSettings/AllowedDomainsPanel';
import AppearanceSettingsPanel from '../components/UserSettings/AppearanceSettingsPanel';
import DefaultProjectPanel from '../components/UserSettings/DefaultProjectPanel';
import { DeleteOrganizationPanel } from '../components/UserSettings/DeleteOrganizationPanel';
import DeprecatedApiUsagePanel from '../components/UserSettings/DeprecatedApiUsagePanel';
import EmailWhitelabelPanel from '../components/UserSettings/EmailWhitelabel/EmailWhitelabelPanel';
import ExportingPanel from '../components/UserSettings/ExportingPanel';
import GithubSettingsPanel from '../components/UserSettings/GithubSettingsPanel';
import GithubUserSettingsPanel from '../components/UserSettings/GithubUserSettingsPanel';
import GitlabSettingsPanel from '../components/UserSettings/GitlabSettingsPanel';
import ImpersonationPanel from '../components/UserSettings/ImpersonationPanel';
import InviteLinkExpirationPanel from '../components/UserSettings/InviteLinkExpirationPanel';
import { LeaveOrganizationPanel } from '../components/UserSettings/LeaveOrganizationPanel';
import LightdashAnalyticsPanel from '../components/UserSettings/LightdashAnalyticsPanel';
import LimitsPanel from '../components/UserSettings/LimitsPanel';
import { MyAgentConnectionsPanel } from '../components/UserSettings/MyAgentConnectionsPanel';
import MyAppsPanel from '../components/UserSettings/MyAppsPanel';
import { MyWarehouseConnectionsPanel } from '../components/UserSettings/MyWarehouseConnectionsPanel';
import { MyNotificationPreferences } from '../components/UserSettings/NotificationPreferences/MyNotificationPreferences';
import { OrganizationNotificationPreferences } from '../components/UserSettings/NotificationPreferences/OrganizationNotificationPreferences';
import OAuthClientsPanel from '../components/UserSettings/OAuthClientsPanel';
import OrganizationPanel from '../components/UserSettings/OrganizationPanel';
import AccountLinkingPanel from '../components/UserSettings/OrganizationSso/AccountLinkingPanel';
import AzureAdSsoPanel from '../components/UserSettings/OrganizationSso/AzureAdSsoPanel';
import GenericOidcSsoPanel from '../components/UserSettings/OrganizationSso/GenericOidcSsoPanel';
import GoogleSsoPanel from '../components/UserSettings/OrganizationSso/GoogleSsoPanel';
import OktaSsoPanel from '../components/UserSettings/OrganizationSso/OktaSsoPanel';
import OneLoginSsoPanel from '../components/UserSettings/OrganizationSso/OneLoginSsoPanel';
import PasswordPanel from '../components/UserSettings/PasswordPanel';
import ProfilePanel from '../components/UserSettings/ProfilePanel';
import ProjectManagementPanel from '../components/UserSettings/ProjectManagementPanel';
import UserScheduledDeliveriesPanel from '../components/UserSettings/ScheduledDeliveriesPanel';
import SessionMaxLifetimePanel from '../components/UserSettings/SessionMaxLifetimePanel';
import { SignOutEverywherePanel } from '../components/UserSettings/SignOutEverywherePanel';
import SlackSettingsPanel from '../components/UserSettings/SlackSettingsPanel';
import SocialLoginsPanel from '../components/UserSettings/SocialLoginsPanel';
import SupportImpersonationPanel from '../components/UserSettings/SupportImpersonationPanel';
import UserAttributesPanel from '../components/UserSettings/UserAttributesPanel';
import UsersAndGroupsPanel from '../components/UserSettings/UsersAndGroupsPanel';
import VerifiedDomainsPanel from '../components/UserSettings/VerifiedDomains/VerifiedDomainsPanel';
import { ReviewRemediationWorkspace } from '../ee/features/aiCopilot/components/Admin/ReviewRemediationWorkspace';
import { AiAgentsSettingsPage } from '../ee/features/aiCopilot/components/Admin/settings/AiAgentsSettingsPage';
import { AiDeepResearchSettingsPage } from '../ee/features/aiCopilot/components/Admin/settings/AiDeepResearchSettingsPage';
import { AiEvalsSettingsPage } from '../ee/features/aiCopilot/components/Admin/settings/AiEvalsSettingsPage';
import { AiGeneralSettingsPage } from '../ee/features/aiCopilot/components/Admin/settings/AiGeneralSettingsPage';
import { AiReviewsSettingsPage } from '../ee/features/aiCopilot/components/Admin/settings/AiReviewsSettingsPage';
import { AiSettingsProviders } from '../ee/features/aiCopilot/components/Admin/settings/AiSettingsProviders';
import { AiThreadsSettingsPage } from '../ee/features/aiCopilot/components/Admin/settings/AiThreadsSettingsPage';
import { McpActivitySettingsPage } from '../ee/features/aiCopilot/components/Admin/settings/McpActivitySettingsPage';
import { McpConnectSettingsPage } from '../ee/features/aiCopilot/components/Admin/settings/McpConnectSettingsPage';
import { McpGeneralSettingsPage } from '../ee/features/aiCopilot/components/Admin/settings/McpGeneralSettingsPage';
import { AiCreditsSettingsPage } from '../ee/features/aiCredits/AiCreditsSettingsPage';
import ScimAccessTokensPanel from '../ee/features/scim/components/ScimAccessTokensPanel';
import { ServiceAccountsPage } from '../ee/features/serviceAccounts';
import Billing from '../ee/pages/Billing';
import { CustomRoleCreate } from '../ee/pages/customRoles/CustomRoleCreate';
import { CustomRoleDuplicate } from '../ee/pages/customRoles/CustomRoleDuplicate';
import { CustomRoleEdit } from '../ee/pages/customRoles/CustomRoleEdit';
import { CustomRoles } from '../ee/pages/customRoles/CustomRoles';
import Releases from '../ee/pages/Releases';
import Roadmap from '../ee/pages/Roadmap';
import Security from '../ee/pages/Security';
import { AgentIdentitySettingsPage } from '../features/aiAccess/AgentIdentitySettingsPage';
import { getAgentSettingsAccess } from '../features/aiAccess/agentSettingsAccess';
import { DataAppAiAnalysisSettingsPage } from '../features/apps/analysis/settings/DataAppAiAnalysisSettingsPage';
import { AI_ANALYSIS_SETTINGS_PATH } from '../features/apps/analysis/useDataAppAnalysisAvailability';
import { DataAppGeneralSettingsPage } from '../features/apps/settings/DataAppGeneralSettingsPage';
import { getDataAppsSettingsLanding } from '../features/apps/settings/dataAppsSettingsLanding';
import { DataAppActivitySettingsPage } from '../features/dataAppActivity/components/DataAppActivitySettingsPage';
import { isSettingsRouteHiddenInDemo } from '../features/demoMode/demoSettings';
import { DemoSettingsNotice } from '../features/demoMode/DemoSettingsNotice';
import { MobileSettingsPage } from '../features/mobile/MobileSettingsPage';
import DesignListPage from '../features/organizationDesigns/components/DesignListPage';
import { canAccessDeepResearchSettings } from '../hooks/settings/deepResearchSettingsAccess';
import { filterSettingsNavigation } from '../hooks/settings/filterSettingsNavigation';
import { useSettingsContext } from '../hooks/settings/useSettingsContext';
import { useSettingsNavigation } from '../hooks/settings/useSettingsNavigation';
import { TrackPage } from '../providers/Tracking/TrackingProvider';
import { PageName } from '../types/Events';
import classes from './Settings.module.css';

const SETTINGS_SIDEBAR_COLLAPSED_STORAGE_KEY = 'settings:sidebar-collapsed';

const McpActivityRedirect = () => {
    const location = useLocation();

    return (
        <Navigate
            to={`/generalSettings/mcp/analytics${location.search}${location.hash}`}
            replace
        />
    );
};

const AiReviewsToIssuesRedirect = ({
    itemRoute = false,
}: {
    itemRoute?: boolean;
}) => {
    const { fingerprint } = useParams<{ fingerprint: string }>();
    const location = useLocation();

    const pathname =
        itemRoute && fingerprint
            ? `/generalSettings/ai/issues/${encodeURIComponent(fingerprint)}`
            : '/generalSettings/ai/issues';

    return (
        <Navigate
            to={`${pathname}${location.search}${location.hash}`}
            replace
        />
    );
};

const Settings: FC = () => {
    const context = useSettingsContext();
    const sections = useSettingsNavigation(context);

    const [isSidebarCollapsed, setIsSidebarCollapsed] =
        useLocalStorage<boolean>({
            key: SETTINGS_SIDEBAR_COLLAPSED_STORAGE_KEY,
            defaultValue: false,
            getInitialValueInEffect: false,
        });
    // Beside the navigation rail the settings list stays put, like every
    // other page's sidebar.
    const isSidebarCollapsible = !useIsLeftNavigationShown();
    const [search, setSearch] = useState('');
    const [debouncedSearch] = useDebouncedValue(search, 200);

    const filteredSections = useMemo(
        () => filterSettingsNavigation(sections, debouncedSearch),
        [sections, debouncedSearch],
    );

    const location = useLocation();
    // Reset the search on navigation so each visit starts unfiltered; done
    // during render rather than an effect, which would lag the route change.
    const [prevPathname, setPrevPathname] = useState(location.pathname);
    if (prevPathname !== location.pathname) {
        setPrevPathname(location.pathname);
        setSearch('');
    }
    const searchFocusRequest = isSettingsSearchFocusRequested(location.state)
        ? location.key
        : null;

    const {
        user,
        health,
        organization,
        project,
        isScimTokenManagementEnabled,
        isScimFlagLoading,
        dataAppsFlag,
        isDataAppsFlagLoading,
        isChartStudioAvailable,
        isAiCopilotEnabledOrTrial,
        shouldShowAiAgentReviews,
        canManageOrgAiAgent,
        hasAnyAiAgentAccess,
        isAiOrganizationSettingsLoading,
        showImpersonationPanel,
        isCustomRolesEnabled,
        isCustomRolesFlagLoading,
        canAccessAnalyticsSettings,
        isAnalyticsProjectLoading,
        isOrganizationRoadmapEnabled,
        isBillingPortalEnabled,
        isBillingPortalFlagLoading,
        isReleasesFlagLoading,
        isSecurityContactsEnabled,
        isReleasesEnabled,
        canAccessAiCredits,
        isAiCreditsLoading,
        isSsoOrganizationSettingsEnabled,
        isSsoOrganizationSettingsFlagLoading,
        isEmailWhitelabelEnabled,
        isEmailWhitelabelFlagLoading,
        isServiceAccountsEnabled,
        isAgentIdentityEnabled,
        isAgentIdentityFlagLoading,
        allowPasswordAuthentication,
        showMyAgentConnections,
        hasSocialLogin,
        isMyAgentConnectionsLoading,
        isHealthLoading,
        healthError,
        isUserLoading,
        userError,
        isOrganizationLoading,
        organizationError,
        isActiveProjectUuidLoading,
        isProjectLoading,
        projectError,
        projectSettingsAccess,
        isProjectSettingsAccessLoading,
        projectSettingsAccessError,
    } = context;

    const routes = useMemo<RouteObject[]>(() => {
        const allowedRoutes: RouteObject[] = [
            {
                path: '/appearance',
                element: <AppearanceSettingsPanel />,
            },
            {
                path: '/profile',
                element: (
                    <SettingsPage
                        title="Profile"
                        description="Manage your personal details and account preferences."
                    >
                        <SettingsGridCard>
                            <Title order={5}>Profile details</Title>
                            <ProfilePanel />
                        </SettingsGridCard>
                        {health?.hasGithub && <GithubUserSettingsPanel />}
                        <SettingsGridCard>
                            <Box>
                                <Title order={5}>Sessions</Title>
                                <Text c="dimmed" fz="xs">
                                    Sign out of all browser sessions, including
                                    this one. Use this if you think someone else
                                    has access to your account.
                                </Text>
                            </Box>
                            <SignOutEverywherePanel />
                        </SettingsGridCard>
                        <SettingsGridCard>
                            <Box>
                                <Title order={5}>Danger zone</Title>
                                <Text c="dimmed" fz="xs">
                                    Leave the organization to remove yourself
                                    from it (you cannot leave if you are the
                                    only admin). This action is not reversible.
                                </Text>
                            </Box>
                            <LeaveOrganizationPanel />
                        </SettingsGridCard>
                    </SettingsPage>
                ),
            },
            {
                path: '/notifications',
                element: (
                    <SettingsPage
                        title="My notifications"
                        description="Notifications always show up in the app. Choose which ones you also get by email."
                    >
                        <MyNotificationPreferences />
                    </SettingsPage>
                ),
            },
            {
                path: '*',
                element: <Navigate to="/generalSettings/profile" />,
            },
        ];

        if (allowPasswordAuthentication) {
            allowedRoutes.push({
                path: '/password',
                element: (
                    <SettingsPage
                        title="Password"
                        description="Update your password and manage the ways you sign in."
                    >
                        <SettingsGridCard>
                            <Title order={5}>Change password</Title>
                            <PasswordPanel />
                        </SettingsGridCard>

                        {hasSocialLogin && (
                            <SettingsGridCard>
                                <Title order={5}>Social logins</Title>
                                <SocialLoginsPanel />
                            </SettingsGridCard>
                        )}
                    </SettingsPage>
                ),
            });
        }
        allowedRoutes.push({
            path: '/myWarehouseConnections',
            element: (
                <Stack gap="xl">
                    <MyWarehouseConnectionsPanel />
                </Stack>
            ),
        });
        if (showMyAgentConnections) {
            allowedRoutes.push({
                path: '/myAgentConnections',
                element: <MyAgentConnectionsPanel />,
            });
        }
        if (user?.ability.can('create', 'ScheduledDeliveries')) {
            // A user might not be able to create scheduled permissions on the org level but on a specific project
            // level. The check here makes sure that the user has the ability to create a scheduled delivery at least somewhere.
            // Since the service returns specifically the user's scheduled deliveries, this is completely intended behavior.
            allowedRoutes.push({
                path: '/userScheduledDeliveries',
                element: <UserScheduledDeliveriesPanel />,
            });
        }
        if (dataAppsFlag?.enabled && user?.ability.can('create', 'DataApp')) {
            allowedRoutes.push({
                path: '/myApps',
                element: (
                    <MyAppsPanel
                        key={String(project?.type === ProjectType.PREVIEW)}
                        includePreviewAppsByDefault={
                            project?.type === ProjectType.PREVIEW
                        }
                    />
                ),
            });
        }
        if (
            organization &&
            user?.ability.can(
                'manage',
                subject('Organization', {
                    organizationUuid: organization.organizationUuid,
                }),
            )
        ) {
            allowedRoutes.push({
                path: '/organizationNotifications',
                element: (
                    <SettingsPage
                        title="Notifications"
                        description={`Notifications always show up in the app. Choose which ones people in ${organization.name} also get by email. People can turn these emails off for themselves.`}
                    >
                        <OrganizationNotificationPreferences
                            organizationName={organization.name}
                        />
                    </SettingsPage>
                ),
            });
        }
        if (user?.ability.can('manage', 'PersonalAccessToken')) {
            allowedRoutes.push({
                path: '/organization',
                element: (
                    <SettingsPage
                        title="General"
                        description="Manage organization-wide defaults, access, and account controls."
                    >
                        <SettingsSection label="Workspace" description={null}>
                            <SettingsCard>
                                <Stack gap="md">
                                    <OrganizationPanel />
                                    <Divider />
                                    <DefaultProjectPanel />
                                </Stack>
                            </SettingsCard>
                        </SettingsSection>

                        <SettingsSection label="Joining" description={null}>
                            <SettingsCard>
                                <Stack gap="md">
                                    <AllowedDomainsPanel />
                                    {user.ability.can(
                                        'manage',
                                        'Organization',
                                    ) && (
                                        <>
                                            <Divider />
                                            <InviteLinkExpirationPanel />
                                        </>
                                    )}
                                </Stack>
                            </SettingsCard>
                        </SettingsSection>

                        {user.ability.can('manage', 'Organization') &&
                            health?.license?.valid && (
                                <SettingsSection
                                    label="Sessions"
                                    description={null}
                                >
                                    <SettingsCard>
                                        <SessionMaxLifetimePanel />
                                    </SettingsCard>
                                </SettingsSection>
                            )}

                        <SettingsSection
                            label="Impersonation"
                            description={null}
                        >
                            <SettingsCard>
                                <Stack gap="md">
                                    {showImpersonationPanel && (
                                        <>
                                            <ImpersonationPanel />
                                            <Divider />
                                        </>
                                    )}
                                    <SupportImpersonationPanel />
                                </Stack>
                            </SettingsCard>
                        </SettingsSection>

                        <SettingsSection label="Danger zone" description={null}>
                            <SettingsCard>
                                <Stack gap="md">
                                    <SettingRow
                                        title="Leave organization"
                                        description="Remove yourself from the organization. You can't leave if you're the only admin."
                                        control={
                                            <LeaveOrganizationPanel
                                                showDeleteAction={false}
                                            />
                                        }
                                    />
                                    {user.ability?.can(
                                        'delete',
                                        'Organization',
                                    ) && (
                                        <>
                                            <Divider />
                                            <SettingRow
                                                title="Delete organization"
                                                description="Permanently delete the workspace and all its content, including users. This can't be undone."
                                                control={
                                                    <DeleteOrganizationPanel />
                                                }
                                            />
                                        </>
                                    )}
                                </Stack>
                            </SettingsCard>
                        </SettingsSection>
                    </SettingsPage>
                ),
            });
        }
        if (user?.ability.can('manage', 'Organization')) {
            allowedRoutes.push({
                path: '/exporting',
                element: (
                    <SettingsPage
                        title="Exporting"
                        description="Control how files exported from your organization are shared."
                        actions={
                            <SettingsPageDocumentationLink href="https://docs.lightdash.com/guides/how-to-create-scheduled-deliveries" />
                        }
                    >
                        <SettingsSection
                            label="Scheduled deliveries"
                            description={null}
                        >
                            <ExportingPanel />
                        </SettingsSection>
                    </SettingsPage>
                ),
            });
        }
        if (canAccessAnalyticsSettings) {
            allowedRoutes.push({
                path: '/lightdashAnalytics',
                element: (
                    <LightdashAnalyticsPanel
                        activeProjectUuid={project?.projectUuid}
                    />
                ),
            });
        }
        if (canAccessAiCredits) {
            allowedRoutes.push({
                path: '/aiCredits',
                element: <AiCreditsSettingsPage />,
            });
        }
        if (user?.ability.can('manage', 'Organization')) {
            allowedRoutes.push({
                path: '/limits',
                element: (
                    <SettingsPage
                        title="Limits"
                        description="Set organization-wide query and export limits."
                    >
                        <LimitsPanel />
                    </SettingsPage>
                ),
            });
        }
        if (user?.ability.can('manage', 'Organization')) {
            allowedRoutes.push({
                path: '/deprecatedApiUsage',
                element: (
                    <SettingsPage
                        title="Deprecated API usage"
                        description="Credentials that still call deprecated API endpoints, and how to move each one off them."
                    >
                        <DeprecatedApiUsagePanel />
                    </SettingsPage>
                ),
            });
        }
        if (
            user?.ability.can(
                'manage',
                subject('OrganizationMemberProfile', {
                    organizationUuid: organization?.organizationUuid,
                }),
            )
        ) {
            allowedRoutes.push({
                path: '/userManagement',
                element: <UsersAndGroupsPanel />,
            });
        }

        if (
            user?.ability.can(
                'manage',
                subject('Organization', {
                    organizationUuid: organization?.organizationUuid,
                }),
            )
        ) {
            allowedRoutes.push({
                path: '/userAttributes',
                element: <UserAttributesPanel />,
            });
        }
        if (
            organization &&
            !organization.needsProject &&
            user?.ability.can('view', 'Project')
        ) {
            allowedRoutes.push({
                path: '/projectManagement',
                element: <ProjectManagementPanel />,
            });
        }

        if (
            project &&
            organization &&
            !organization.needsProject &&
            projectSettingsAccess.type !== 'none'
        ) {
            allowedRoutes.push({
                path: '/projectManagement/:projectUuid/*',
                element: (
                    <TrackPage name={PageName.PROJECT_SETTINGS}>
                        <ProjectSettings
                            projectSettingsAccess={projectSettingsAccess}
                        />
                    </TrackPage>
                ),
            });
        }
        if (user?.ability.can('manage', 'PersonalAccessToken')) {
            allowedRoutes.push({
                path: '/personalAccessTokens',
                element: <AccessTokensPanel />,
            });
        }

        if (health?.mode !== LightdashMode.DEMO) {
            allowedRoutes.push({
                path: '/mobile',
                element: <MobileSettingsPage />,
            });
        }

        if (
            (dataAppsFlag?.enabled || isChartStudioAvailable) &&
            user?.ability.can('manage', 'OrganizationDesign')
        ) {
            allowedRoutes.push({
                path: '/dataApps/themes',
                element: <DesignListPage />,
            });
        }

        // The AI-analysis page hosts the consent toggle that data-app and
        // dashboard analysis share, so it opens wherever AI is available.
        if (
            isAiCopilotEnabledOrTrial &&
            user?.ability.can('manage', 'Organization')
        ) {
            allowedRoutes.push(
                {
                    path: '/ai/analysis',
                    element: <DataAppAiAnalysisSettingsPage />,
                },
                // Old location, still linked from docs.
                {
                    path: '/dataApps/aiAnalysis',
                    element: (
                        <Navigate to={AI_ANALYSIS_SETTINGS_PATH} replace />
                    ),
                },
            );
        }

        if (dataAppsFlag?.enabled) {
            const canManageThemes =
                user?.ability.can('manage', 'OrganizationDesign') ?? false;
            const canManageOrganization =
                user?.ability.can('manage', 'Organization') ?? false;

            if (canManageOrganization) {
                allowedRoutes.push({
                    path: '/dataApps/general',
                    element: <DataAppGeneralSettingsPage />,
                });
            }
            if (canManageOrganization) {
                allowedRoutes.push({
                    path: '/dataApps/activity',
                    element: <DataAppActivitySettingsPage />,
                });
            }
            // Land on whichever sub-page the user can actually reach.
            const dataAppsLanding = getDataAppsSettingsLanding({
                canManageOrganization,
                canManageThemes,
            });
            if (dataAppsLanding) {
                allowedRoutes.push({
                    path: '/dataApps',
                    element: <Navigate to={dataAppsLanding} replace />,
                });
            }
        }

        if (user?.ability.can('manage', 'Organization')) {
            allowedRoutes.push({
                path: '/integrations',
                element: (
                    <SettingsPage
                        title="Integrations"
                        description="Connect Lightdash to the tools your organization uses."
                    >
                        {!health?.hasSlack &&
                            !health?.hasGithub &&
                            !health?.hasGitlab &&
                            'No integrations available'}
                        {health?.hasSlack && <SlackSettingsPanel />}
                        {health?.hasGithub && <GithubSettingsPanel />}
                        {health?.hasGitlab && <GitlabSettingsPanel />}
                    </SettingsPage>
                ),
            });
        }

        if (user?.ability.can('manage', 'Organization')) {
            allowedRoutes.push({
                path: '/oauthClients',
                element: <OAuthClientsPanel />,
            });
        }

        if (
            user?.ability.can('manage', 'Organization') &&
            isSsoOrganizationSettingsEnabled
        ) {
            allowedRoutes.push({
                path: '/verifiedDomains',
                element: <VerifiedDomainsPanel />,
            });
        }

        if (
            user?.ability.can('manage', 'Organization') &&
            isEmailWhitelabelEnabled
        ) {
            allowedRoutes.push({
                path: '/emailWhitelabel',
                element: <EmailWhitelabelPanel />,
            });
        }

        if (
            user?.ability.can('manage', 'Organization') &&
            isSsoOrganizationSettingsEnabled
        ) {
            allowedRoutes.push({
                path: '/sso',
                element: (
                    <SettingsPage
                        title="Single Sign-On"
                        description="Configure SSO providers and account linking. Users are routed to the matching provider based on their email domain."
                    >
                        <AzureAdSsoPanel />
                        <OktaSsoPanel />
                        <GenericOidcSsoPanel />
                        <OneLoginSsoPanel />
                        {/* Google has no per-org credentials; only show the
                            toggle when Google is enabled instance-wide. */}
                        {health?.auth.google.enabled && <GoogleSsoPanel />}
                        <AccountLinkingPanel />
                    </SettingsPage>
                ),
            });
        }

        // Commercial route
        if (
            user?.ability.can('manage', 'Organization') &&
            isScimTokenManagementEnabled?.enabled
        ) {
            allowedRoutes.push({
                path: '/scimAccessTokens',
                element: <ScimAccessTokensPanel />,
            });
        }

        if (
            user?.ability.can('manage', 'Organization') &&
            isServiceAccountsEnabled
        ) {
            allowedRoutes.push({
                path: '/serviceAccounts',
                element: <ServiceAccountsPage />,
            });
        }

        if (
            isOrganizationRoadmapEnabled &&
            user?.ability.can(
                'view',
                subject('Roadmap', {
                    organizationUuid: organization?.organizationUuid,
                }),
            )
        ) {
            allowedRoutes.push({
                path: '/roadmap',
                element: (
                    <TrackPage name={PageName.ROADMAP}>
                        <Roadmap />
                    </TrackPage>
                ),
            });
        }

        if (
            isBillingPortalEnabled &&
            user?.ability.can(
                'manage',
                subject('Billing', {
                    organizationUuid: organization?.organizationUuid,
                }),
            )
        ) {
            allowedRoutes.push({
                path: '/billing',
                element: (
                    <TrackPage name={PageName.BILLING}>
                        <Billing />
                    </TrackPage>
                ),
            });
        }

        if (
            isReleasesEnabled &&
            user?.ability.can(
                'manage',
                subject('Organization', {
                    organizationUuid: organization?.organizationUuid,
                }),
            )
        ) {
            allowedRoutes.push({
                path: '/releases',
                element: (
                    <TrackPage name={PageName.RELEASES}>
                        <Releases />
                    </TrackPage>
                ),
            });
        }

        if (
            isSecurityContactsEnabled &&
            user?.ability.can(
                'manage',
                subject('Organization', {
                    organizationUuid: organization?.organizationUuid,
                }),
            )
        ) {
            allowedRoutes.push({
                path: '/security',
                element: (
                    <TrackPage name={PageName.SECURITY_CONTACTS}>
                        <Security />
                    </TrackPage>
                ),
            });
        }

        if (
            isAgentIdentityEnabled &&
            user?.ability.can('manage', 'Organization')
        ) {
            allowedRoutes.push({
                path: AGENT_IDENTITY_SETTINGS_PATH.replace(
                    '/generalSettings',
                    '',
                ),
                element: (
                    <AgentIdentitySettingsPage
                        access={getAgentSettingsAccess({
                            agentIdentityEnabled: isAgentIdentityEnabled,
                            canManageOrganization:
                                user?.ability.can('manage', 'Organization') ??
                                false,
                            canManageOrgAiAgent,
                            isAiAvailable: isAiCopilotEnabledOrTrial,
                        })}
                    />
                ),
            });
        }

        allowedRoutes.push(
            {
                path: '/mcp',
                element: <Navigate to="/generalSettings/mcp/connect" replace />,
            },
            {
                path: '/mcp/connect',
                element: <McpConnectSettingsPage />,
            },
        );

        if (isAiCopilotEnabledOrTrial && hasAnyAiAgentAccess) {
            allowedRoutes.push({
                path: '/ai',
                element: (
                    <Navigate
                        to={
                            canManageOrgAiAgent
                                ? '/generalSettings/ai/general'
                                : '/generalSettings/ai/threads'
                        }
                        replace
                    />
                ),
            });
            // General is org-wide config (router, org settings) — org admins only.
            if (canManageOrgAiAgent) {
                allowedRoutes.push({
                    path: '/ai/general',
                    element: <AiGeneralSettingsPage />,
                });
                if (
                    canAccessDeepResearchSettings({
                        isAiCopilotEnabledOrTrial,
                        canManageOrgAiAgent,
                        hasAnyAiAgentAccess,
                    })
                ) {
                    allowedRoutes.push({
                        path: '/ai/deep-research',
                        element: <AiDeepResearchSettingsPage />,
                    });
                }
            }
            allowedRoutes.push({
                path: '/ai/threads',
                element: (
                    <AiSettingsProviders>
                        <AiThreadsSettingsPage />
                    </AiSettingsProviders>
                ),
            });
            allowedRoutes.push({
                path: '/ai/agents',
                element: (
                    <AiSettingsProviders>
                        <AiAgentsSettingsPage />
                    </AiSettingsProviders>
                ),
            });
            allowedRoutes.push({
                path: '/ai/evals',
                element: (
                    <AiSettingsProviders>
                        <AiEvalsSettingsPage />
                    </AiSettingsProviders>
                ),
            });
            allowedRoutes.push({
                path: '/ai/mcp',
                element: <McpActivityRedirect />,
            });
            if (canManageOrgAiAgent) {
                allowedRoutes.push({
                    path: '/mcp/general',
                    element: (
                        <McpGeneralSettingsPage
                            showAgentsPageLink={
                                getAgentSettingsAccess({
                                    agentIdentityEnabled:
                                        isAgentIdentityEnabled,
                                    canManageOrganization:
                                        user?.ability.can(
                                            'manage',
                                            'Organization',
                                        ) ?? false,
                                    canManageOrgAiAgent,
                                    isAiAvailable: isAiCopilotEnabledOrTrial,
                                }).mcpPage === 'link'
                            }
                        />
                    ),
                });
            }
            allowedRoutes.push({
                path: '/mcp/analytics',
                element: (
                    <AiSettingsProviders>
                        <McpActivitySettingsPage />
                    </AiSettingsProviders>
                ),
            });
            if (shouldShowAiAgentReviews) {
                allowedRoutes.push({
                    path: '/ai/issues',
                    element: (
                        <AiSettingsProviders>
                            <AiReviewsSettingsPage />
                        </AiSettingsProviders>
                    ),
                });
                allowedRoutes.push({
                    path: '/ai/issues/:fingerprint',
                    element: (
                        <AiSettingsProviders>
                            <ReviewRemediationWorkspace />
                        </AiSettingsProviders>
                    ),
                });
                allowedRoutes.push({
                    path: '/ai/reviews',
                    element: <AiReviewsToIssuesRedirect />,
                });
                allowedRoutes.push({
                    path: '/ai/reviews/:fingerprint',
                    element: <AiReviewsToIssuesRedirect itemRoute />,
                });
            }
        }

        if (
            user?.ability.can('manage', 'Organization') &&
            isCustomRolesEnabled
        ) {
            allowedRoutes.push({
                path: '/customRoles',
                element: <CustomRoles />,
            });
            allowedRoutes.push({
                path: '/customRoles/create',
                element: <CustomRoleCreate />,
            });
            allowedRoutes.push({
                path: '/customRoles/duplicate',
                element: <CustomRoleDuplicate />,
            });
            allowedRoutes.push({
                path: '/customRoles/:roleId',
                element: <CustomRoleEdit />,
            });
        }

        if (health?.mode !== LightdashMode.DEMO) return allowedRoutes;

        // The public demo is one shared login: pages personal to a real user
        // are not routed, and settings open on All projects instead of
        // Profile. `/organization` is registered above for anyone who can
        // hold a personal access token, so it is kept for administrators only.
        const canManageOrganization =
            user?.ability.can('manage', 'Organization') ?? false;
        const demoRoutes = allowedRoutes.filter(
            ({ path }) =>
                path !== '*' &&
                !(path && isSettingsRouteHiddenInDemo(path)) &&
                (path !== '/organization' || canManageOrganization),
        );
        const demoLanding = demoRoutes.some(
            ({ path }) => path === '/projectManagement',
        )
            ? '/generalSettings/projectManagement'
            : '/generalSettings/mcp/connect';
        return [
            ...demoRoutes,
            { path: '*', element: <Navigate to={demoLanding} replace /> },
        ];
    }, [
        allowPasswordAuthentication,
        showMyAgentConnections,
        user?.ability,
        organization,
        project,
        isScimTokenManagementEnabled?.enabled,
        isServiceAccountsEnabled,
        isAgentIdentityEnabled,
        isCustomRolesEnabled,
        hasSocialLogin,
        showImpersonationPanel,
        health?.license?.valid,
        health?.mode,
        health?.hasSlack,
        health?.hasGithub,
        health?.hasGitlab,
        health?.auth.google.enabled,
        dataAppsFlag?.enabled,
        isChartStudioAvailable,
        canAccessAnalyticsSettings,
        isOrganizationRoadmapEnabled,
        isBillingPortalEnabled,
        isSecurityContactsEnabled,
        isReleasesEnabled,
        canAccessAiCredits,
        isSsoOrganizationSettingsEnabled,
        isEmailWhitelabelEnabled,
        isAiCopilotEnabledOrTrial,
        shouldShowAiAgentReviews,
        canManageOrgAiAgent,
        hasAnyAiAgentAccess,
        projectSettingsAccess,
    ]);
    const routeElements = useRoutes(routes);

    const isFixedContent = useMemo(() => {
        return (
            !matchPath(
                { path: '/generalSettings/lightdashAnalytics' },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/projectManagement',
                    end: true,
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/projectManagement/:projectUuid/scheduledDeliveries',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/projectManagement/:projectUuid/compilationHistory',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/projectManagement/:projectUuid/recentlyDeleted',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/projectManagement/:projectUuid/dataAppConnections',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/customRoles',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/customRoles/:roleId',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/serviceAccounts',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/projectManagement/:projectUuid/preAggregates/*',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/projectManagement/:projectUuid/validator',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/projectManagement/:projectUuid/pullRequests',
                },
                location.pathname,
            ) &&
            !matchPath(
                {
                    path: '/generalSettings/projectManagement/:projectUuid/contentReview',
                },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/ai/threads' },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/ai/agents' },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/ai/evals' },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/mcp/analytics' },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/ai/reviews' },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/ai/reviews/:fingerprint' },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/ai/issues' },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/ai/issues/:fingerprint' },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/roadmap' },
                location.pathname,
            ) &&
            !matchPath(
                { path: '/generalSettings/dataApps/activity' },
                location.pathname,
            )
        );
    }, [location.pathname]);

    // Wait for AI and MCP routes to register before the catch-all redirect on
    // a hard refresh, without blocking unrelated settings pages.
    const isAwaitingAiSettingsRoute =
        isAiOrganizationSettingsLoading &&
        Boolean(
            matchPath('/generalSettings/ai/*', location.pathname) ||
            matchPath('/generalSettings/mcp/general', location.pathname) ||
            matchPath('/generalSettings/mcp/analytics', location.pathname),
        );
    const isAwaitingAgentIdentityRoute =
        isAgentIdentityFlagLoading &&
        Boolean(matchPath(AGENT_IDENTITY_SETTINGS_PATH, location.pathname));
    const isAwaitingDataAppsRoute =
        isDataAppsFlagLoading &&
        Boolean(matchPath('/generalSettings/dataApps/*', location.pathname));
    const isAwaitingAnalyticsRoute =
        isAnalyticsProjectLoading &&
        Boolean(
            matchPath('/generalSettings/lightdashAnalytics', location.pathname),
        );

    const isAwaitingReleasesRoute =
        isReleasesFlagLoading &&
        Boolean(matchPath('/generalSettings/releases', location.pathname));

    const isAwaitingBillingRoute =
        isBillingPortalFlagLoading &&
        Boolean(matchPath('/generalSettings/billing', location.pathname));

    const isAwaitingScimRoute =
        isScimFlagLoading &&
        Boolean(
            matchPath('/generalSettings/scimAccessTokens', location.pathname),
        );

    const isAwaitingSsoRoute =
        isSsoOrganizationSettingsFlagLoading &&
        Boolean(
            matchPath('/generalSettings/sso', location.pathname) ||
            matchPath('/generalSettings/verifiedDomains', location.pathname),
        );

    const isAwaitingEmailWhitelabelRoute =
        isEmailWhitelabelFlagLoading &&
        Boolean(
            matchPath('/generalSettings/emailWhitelabel', location.pathname),
        );

    const isAwaitingCustomRolesRoute =
        isCustomRolesFlagLoading &&
        Boolean(matchPath('/generalSettings/customRoles/*', location.pathname));

    const isAwaitingAiCreditsRoute =
        isAiCreditsLoading &&
        Boolean(matchPath('/generalSettings/aiCredits', location.pathname));

    // The project settings access check (a training copy's upstream, the
    // spaces a member can create in) gates only the project's own settings
    // routes; the sidebar entry simply appears once it resolves elsewhere.
    const isProjectSettingsRoute = Boolean(
        matchPath(
            '/generalSettings/projectManagement/:projectUuid/*',
            location.pathname,
        ),
    );
    const isAwaitingProjectSettingsRoute =
        isProjectSettingsAccessLoading && isProjectSettingsRoute;
    const projectSettingsRouteError = isProjectSettingsRoute
        ? projectSettingsAccessError
        : null;

    if (
        (isMyAgentConnectionsLoading &&
            matchPath(
                '/generalSettings/myAgentConnections',
                location.pathname,
            )) ||
        isHealthLoading ||
        isUserLoading ||
        isOrganizationLoading ||
        isActiveProjectUuidLoading ||
        isProjectLoading ||
        isAwaitingProjectSettingsRoute ||
        isAwaitingAiSettingsRoute ||
        isAwaitingAgentIdentityRoute ||
        isAwaitingDataAppsRoute ||
        isAwaitingAnalyticsRoute ||
        isAwaitingBillingRoute ||
        isAwaitingReleasesRoute ||
        isAwaitingScimRoute ||
        isAwaitingSsoRoute ||
        isAwaitingEmailWhitelabelRoute ||
        isAwaitingCustomRolesRoute ||
        isAwaitingAiCreditsRoute
    ) {
        return <PageSpinner />;
    }

    if (
        userError ||
        healthError ||
        organizationError ||
        projectError ||
        projectSettingsRouteError
    ) {
        return (
            <ErrorState
                error={
                    userError?.error ||
                    healthError?.error ||
                    organizationError?.error ||
                    projectError?.error ||
                    projectSettingsRouteError?.error
                }
            />
        );
    }

    if (!health || !user || !organization) return null;

    return (
        <Page
            withFullHeight
            withSidebarFooter
            withFixedContent={isFixedContent}
            withPaddedContent
            title="Settings"
            sidebarTitle="Settings"
            sidebarWidthProps={{ defaultWidth: 300, minWidth: 260 }}
            isSidebarCollapsed={isSidebarCollapsible && isSidebarCollapsed}
            isSidebarCollapsible={isSidebarCollapsible}
            foldsNavigation
            collapsedSidebarContent={
                <Tooltip label="Pin sidebar" position="right">
                    <ActionIcon
                        size="lg"
                        onClick={() => setIsSidebarCollapsed(false)}
                        aria-label="Pin sidebar"
                    >
                        <MantineIcon icon={IconLayoutSidebarLeftExpand} />
                    </ActionIcon>
                </Tooltip>
            }
            sidebar={
                <Stack className={classes.sidebarStack}>
                    <Group
                        justify="space-between"
                        align="center"
                        className={classes.sidebarHeader}
                        visibleFrom="sm"
                    >
                        <PageBreadcrumbs
                            items={[{ title: 'Settings', active: true }]}
                        />
                        {isSidebarCollapsible && (
                            <Tooltip
                                label={
                                    isSidebarCollapsed
                                        ? 'Pin sidebar'
                                        : 'Unpin sidebar'
                                }
                            >
                                <ActionIcon
                                    size="lg"
                                    onClick={() =>
                                        setIsSidebarCollapsed(
                                            !isSidebarCollapsed,
                                        )
                                    }
                                    aria-label={
                                        isSidebarCollapsed
                                            ? 'Pin sidebar'
                                            : 'Unpin sidebar'
                                    }
                                >
                                    <MantineIcon
                                        icon={
                                            isSidebarCollapsed
                                                ? IconLayoutSidebarLeftExpand
                                                : IconLayoutSidebarLeftCollapse
                                        }
                                    />
                                </ActionIcon>
                            </Tooltip>
                        )}
                    </Group>
                    <SettingsSearchInput
                        value={search}
                        onChange={setSearch}
                        focusRequest={searchFocusRequest}
                    />
                    <ScrollArea
                        type="scroll"
                        scrollbarSize={8}
                        scrollHideDelay={800}
                        classNames={{
                            root: classes.sidebarScroll,
                            viewport: classes.sidebarScrollViewport,
                        }}
                    >
                        {filteredSections.length > 0 ? (
                            <SettingsNavigation
                                sections={filteredSections}
                                searchQuery={debouncedSearch}
                            />
                        ) : (
                            <Stack gap="xs" align="center" py="xl" px="md">
                                <Text fz="sm" c="dimmed" ta="center">
                                    No settings match “{debouncedSearch.trim()}”
                                </Text>
                                <Anchor
                                    component="button"
                                    type="button"
                                    fz="xs"
                                    onClick={() => setSearch('')}
                                >
                                    Clear search
                                </Anchor>
                            </Stack>
                        )}
                    </ScrollArea>
                </Stack>
            }
        >
            <DemoSettingsNotice />
            {routeElements}
        </Page>
    );
};

export default Settings;
