import { subject } from '@casl/ability';
import { FeatureFlags } from '@lightdash/common';
import { Box, Stack, Text, Title } from '@mantine/core';
import * as Sentry from '@sentry/react';
import {
    useMemo,
    type FC,
    type PropsWithChildren,
    type ReactNode,
} from 'react';
import {
    matchPath,
    Navigate,
    useLocation,
    useRoutes,
    type RouteObject,
} from 'react-router';
import { ProjectAiRegionPanel } from '../../ee/features/aiCopilot/components/Admin/settings/ProjectAiRegionPanel';
import { useAiOrganizationSettings } from '../../ee/features/aiCopilot/hooks/useAiOrganizationSettings';
import { ContentReviewSettingsPanel } from '../../ee/features/contentReview';
import { useContentReviewAvailability } from '../../ee/features/contentReview/hooks/useContentReviewAvailability';
import SettingsEmbed from '../../ee/features/embed/SettingsEmbed';
import { ProjectAgentIdentityPage } from '../../features/aiAccess/ProjectAgentIdentityPage';
import ContentReviewPage from '../../features/contentAsCode/components/ContentReviewPage';
import PullRequestsPage from '../../features/pullRequests/components/PullRequestsPage';
import RecentlyDeletedPage from '../../features/recentlyDeleted/components/RecentlyDeletedPage';
import ScopeTourHost from '../../features/scopeTours/ScopeTourHost';
import { useIsTrainingCopy } from '../../features/scopeTours/useIsTrainingCopy';
import { ExternalSourcesRedirect } from '../../features/semanticStudio/ExternalSourcesRedirect';
import { LiveDataSourcesRedirect } from '../../features/semanticStudio/LiveDataSourcesRedirect';
import { useOrganization } from '../../hooks/organization/useOrganization';
import {
    type LimitedProjectSettingsPage,
    type ProjectSettingsAccess,
} from '../../hooks/settings/projectSettingsAccess';
import { useProject } from '../../hooks/useProject';
import { useProjectUuid } from '../../hooks/useProjectUuid';
import { useServerFeatureFlag } from '../../hooks/useServerOrClientFeatureFlag';
import useApp from '../../providers/App/useApp';
import { isPlaygroundProvisioningSource } from '../../utils/playgroundProject';
import { DocumentTitle } from '../common/DocumentTitle';
import ErrorState from '../common/ErrorState';
import PageBreadcrumbs from '../common/PageBreadcrumbs';
import { SettingsGridCard } from '../common/Settings/SettingsCard';
import {
    SettingsPage,
    SettingsPageContainer,
    SettingsPageDocumentationLink,
} from '../common/Settings/SettingsPage';
import SuboptimalState from '../common/SuboptimalState/SuboptimalState';
import CompilationHistory from '../CompilationHistory';
import { DataOps } from '../DataOps';
import { DefaultUserSpaces } from '../DefaultUserSpaces';
import { useIsGitProject } from '../Explorer/WriteBackModal/hooks';
import PreAggregateAudit from '../PreAggregateAudit';
import PreAggregateMaterializations from '../PreAggregateMaterializations';
import ProjectUserAccess from '../ProjectAccess';
import ProjectAppearance from '../ProjectAppearance/ProjectAppearance';
import { UpdateProjectConnection } from '../ProjectConnection';
import { SampleProjectConnectionNotice } from '../ProjectConnection/SampleProjectConnectionNotice';
import ProjectParameters from '../ProjectParameters';
import ProjectPreviewExpiration from '../ProjectPreviewExpiration';
import ProjectResultsCache from '../ProjectResultsCache';
import ProjectTablesConfiguration from '../ProjectTablesConfiguration/ProjectTablesConfiguration';
import SettingsAgentDataScope from '../SettingsAgentDataScope';
import SettingsQueryTimezone from '../SettingsQueryTimezone';
import SettingsScheduler from '../SettingsScheduler';
import SettingsUsageAnalytics from '../SettingsUsageAnalytics';
import { SettingsValidator } from '../SettingsValidator';
import CorsSettingsPanel from '../UserSettings/CorsSettingsPanel';
import VerifiedContentPanel from '../VerifiedContent/VerifiedContentPanel';
import DataAppConnectionsPanel from './DataAppConnectionsPanel';
import ProjectGeneralSettings from './ProjectGeneralSettings';
import SemanticLayerConnectionPanel from './SemanticLayerConnectionPanel';
import { getWarehouseSettingsPath } from './warehouseSettingsPath';

type ProjectSettingsPageProps = PropsWithChildren<{
    title: string;
    description: string;
    actions?: ReactNode;
}>;

const ProjectSettingsPage: FC<ProjectSettingsPageProps> = ({
    title,
    description,
    actions,
    children,
}) => (
    <SettingsPage title={title} description={description} actions={actions}>
        {children}
    </SettingsPage>
);

const ProjectSettings: FC<{
    projectSettingsAccess: Exclude<ProjectSettingsAccess, { type: 'none' }>;
}> = ({ projectSettingsAccess }) => {
    const projectUuid = useProjectUuid();
    const location = useLocation();

    const { health, user } = useApp();
    const { isInitialLoading, data: project, error } = useProject(projectUuid);
    // A learner copy has no project list to go back to.
    const { isTrainingCopy } = useIsTrainingCopy(project);

    const { data: organization } = useOrganization();

    const isSoftDeleteEnabled = health.data?.softDelete?.enabled ?? false;
    const aiOrganizationSettingsQuery = useAiOrganizationSettings();
    // Must match the backend: the credential list and the project selection
    // both require manage:OrganizationAiAgent, not update:Project.
    const canManageOrgAiAgent =
        user.data?.ability?.can(
            'manage',
            subject('OrganizationAiAgent', {
                organizationUuid: user.data?.organizationUuid,
            }),
        ) ?? false;
    const isAiCopilotEnabledOrTrial =
        aiOrganizationSettingsQuery.isSuccess &&
        (aiOrganizationSettingsQuery.data.isCopilotEnabled ||
            aiOrganizationSettingsQuery.data.isTrial);
    const isPgWireEnabled = organization?.pgWire?.enabled ?? false;
    // Only relevant when the project's code lives in a Git provider, since the
    // section lists PRs opened against that repo.
    const isGitProject = useIsGitProject(projectUuid ?? '');

    const { data: dataAppsFlag, isLoading: isDataAppsFlagLoading } =
        useServerFeatureFlag(FeatureFlags.EnableDataApps);
    const { data: agentIdentityFlag, isLoading: isAgentIdentityFlagLoading } =
        useServerFeatureFlag(FeatureFlags.AgentIdentity);
    const canManageAgentIdentity =
        agentIdentityFlag?.enabled === true &&
        !!project &&
        (user.data?.ability.can(
            'manage',
            subject('Project', {
                organizationUuid: project.organizationUuid,
                projectUuid: project.projectUuid,
            }),
        ) ??
            false);
    const isResultsCacheAvailable = health.data?.license?.valid === true;
    const isDataAppsEnabled = dataAppsFlag?.enabled ?? false;
    const canManageProjectConnections =
        !!project &&
        (user.data?.ability.can(
            'manage',
            subject('ExternalConnection', {
                organizationUuid: project.organizationUuid,
                projectUuid: project.projectUuid,
            }),
        ) ??
            false);
    const canManageExternalConnections =
        isDataAppsEnabled && canManageProjectConnections;

    const contentReviewAvailability = useContentReviewAvailability();
    const canViewContentReviewSettings =
        contentReviewAvailability.isAvailable &&
        !!project &&
        (user.data?.ability.can(
            'manage',
            subject('Project', {
                organizationUuid: project.organizationUuid,
                projectUuid: project.projectUuid,
            }),
        ) ??
            false);

    const routes = useMemo<RouteObject[]>(() => {
        if (!projectUuid) {
            return [];
        }
        const limitedRoutes: Record<LimitedProjectSettingsPage, RouteObject> = {
            validator: {
                path: '/validator',
                element: <SettingsValidator projectUuid={projectUuid} />,
            },
            recentlyDeleted: {
                path: '/recentlyDeleted',
                element: (
                    <ProjectSettingsPage
                        title="Recently deleted"
                        description="Review and restore recently deleted project content."
                    >
                        <RecentlyDeletedPage projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
        };
        if (projectSettingsAccess.type === 'limited') {
            return [
                ...projectSettingsAccess.pages.map(
                    (page) => limitedRoutes[page],
                ),
                {
                    path: '*',
                    element: (
                        <Navigate
                            to={`/generalSettings/projectManagement/${projectUuid}/${projectSettingsAccess.defaultPage}`}
                            replace
                        />
                    ),
                },
            ];
        }
        const isSampleProject = isPlaygroundProvisioningSource(
            project?.provisioningSource,
        );
        const projectRoutes: RouteObject[] = [
            {
                path: `/settings`,
                element: (
                    <ProjectSettingsPage
                        title="General"
                        description="Rename this project."
                    >
                        <ProjectGeneralSettings projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            {
                path: `/dataConnections`,
                children: [
                    {
                        index: true,
                        element: (
                            <Navigate
                                to={getWarehouseSettingsPath(projectUuid)}
                                replace
                            />
                        ),
                    },
                    {
                        path: `warehouse`,
                        element: (
                            <ProjectSettingsPage
                                title="Warehouse connections"
                                description="Where this project's queries run."
                            >
                                {isSampleProject ? (
                                    <SampleProjectConnectionNotice />
                                ) : (
                                    <UpdateProjectConnection
                                        projectUuid={projectUuid}
                                        section="warehouse"
                                    />
                                )}
                            </ProjectSettingsPage>
                        ),
                    },
                    {
                        path: `semanticLayer`,
                        element: (
                            <ProjectSettingsPage
                                title="Model sources"
                                description="Where this project's models and metrics are defined. Lightdash compiles them into the semantic layer."
                            >
                                {isSampleProject ? (
                                    <SampleProjectConnectionNotice />
                                ) : (
                                    <UpdateProjectConnection
                                        projectUuid={projectUuid}
                                        section="semanticLayer"
                                    />
                                )}
                            </ProjectSettingsPage>
                        ),
                    },
                    {
                        path: `compilationHistory`,
                        element: (
                            <CompilationHistory projectUuid={projectUuid} />
                        ),
                    },
                ],
            },
            {
                path: `/tablesConfiguration`,
                element: (
                    <ProjectSettingsPage
                        title="Tables configuration"
                        description="Choose which dbt models are available in this project."
                    >
                        <ProjectTablesConfiguration projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            ...(canManageAgentIdentity && project
                ? [
                      {
                          path: '/agentIdentity',
                          element: (
                              <ProjectSettingsPage
                                  title="Agent identity"
                                  description="Set up the shared agent account for this project. The organization Agents page sets who agents run as and what they can do."
                              >
                                  <ProjectAgentIdentityPage
                                      key={project.projectUuid}
                                      project={project}
                                  />
                              </ProjectSettingsPage>
                          ),
                      },
                  ]
                : []),
            {
                path: `/projectAccess`,
                element: (
                    <ProjectSettingsPage
                        title="Project access"
                        description={
                            project?.provisioningSource === 'analytics'
                                ? 'Grant access with a custom role containing View managed analytics. Standard project roles alone do not grant access to organization analytics.'
                                : 'Manage who can access this project and what they can do.'
                        }
                        actions={
                            <SettingsPageDocumentationLink
                                href="https://docs.lightdash.com/references/roles"
                                label="Roles documentation"
                            />
                        }
                    >
                        <ProjectUserAccess projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            {
                path: `/appearance`,
                element: (
                    <ProjectSettingsPage
                        title="Appearance"
                        description="Customize colors and chart styling for this project."
                    >
                        <ProjectAppearance projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            {
                path: `/usageAnalytics`,
                element: (
                    <ProjectSettingsPage
                        title="Usage analytics"
                        description="Review how people use this project's content."
                    >
                        <SettingsUsageAnalytics projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            {
                path: `/scheduledDeliveries`,
                element: (
                    <ProjectSettingsPage
                        title="Syncs & scheduled deliveries"
                        description="Configure delivery defaults and manage this project's schedules."
                    >
                        <SettingsScheduler projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            limitedRoutes.validator,
            {
                path: `/verifiedContent`,
                element: (
                    <ProjectSettingsPage
                        title="Verified content"
                        description="Review verified charts, dashboards, data apps, and Documents in this project."
                    >
                        <VerifiedContentPanel projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            ...(canViewContentReviewSettings
                ? [
                      {
                          path: `/reviewRequests`,
                          element: (
                              <ProjectSettingsPage
                                  title="Review requests"
                                  description="Who reviews content submitted from personal spaces, and what happens on approval."
                              >
                                  <ContentReviewSettingsPanel
                                      projectUuid={projectUuid}
                                  />
                              </ProjectSettingsPage>
                          ),
                      },
                  ]
                : []),
            {
                path: `/dataOps`,
                element: (
                    <ProjectSettingsPage
                        title="Data ops"
                        description="Configure workflows for promoting content between projects."
                    >
                        <DataOps projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            {
                path: `/defaultUserSpaces`,
                element: (
                    <ProjectSettingsPage
                        title="Default user spaces"
                        description="Choose whether project members receive a personal space automatically."
                    >
                        <DefaultUserSpaces projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            ...(isSoftDeleteEnabled ? [limitedRoutes.recentlyDeleted] : []),
            {
                path: `/parameters`,
                element: (
                    <ProjectSettingsPage
                        title="Parameters"
                        description="Review reusable values defined for project queries and content."
                        actions={
                            <SettingsPageDocumentationLink href="https://docs.lightdash.com/guides/using-parameters#how-to-use-parameters" />
                        }
                    >
                        <ProjectParameters projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            // Only registered when the instance has AI agents at all — same
            // gate as the AI agents navigation section.
            ...(isAiCopilotEnabledOrTrial
                ? [
                      {
                          path: `/agentDataScope`,
                          element: (
                              <ProjectSettingsPage
                                  title="Agent data scope"
                                  description="Limit which schemas an AI agent can read when it writes raw SQL."
                              >
                                  <SettingsAgentDataScope
                                      projectUuid={projectUuid}
                                  />
                              </ProjectSettingsPage>
                          ),
                      },
                  ]
                : []),
            ...(isAiCopilotEnabledOrTrial && canManageOrgAiAgent
                ? [
                      {
                          path: `/aiRegion`,
                          element: (
                              <ProjectSettingsPage
                                  title="AI region"
                                  description="Choose which AI provider credential, and therefore which region, serves this project."
                              >
                                  <ProjectAiRegionPanel
                                      projectUuid={projectUuid}
                                  />
                              </ProjectSettingsPage>
                          ),
                      },
                  ]
                : []),
            {
                path: `/queryTimezone`,
                element: (
                    <ProjectSettingsPage
                        title="Project time zone"
                        description="Set the default time zone used by this project."
                        actions={
                            <SettingsPageDocumentationLink href="https://docs.lightdash.com/guides/developer/timezones" />
                        }
                    >
                        <SettingsQueryTimezone projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            {
                path: `/previewsConfig`,
                element: (
                    <ProjectSettingsPage
                        title="Preview settings"
                        description="Configure preview project expiration and cleanup."
                    >
                        <ProjectPreviewExpiration projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            {
                path: `/compilationHistory`,
                element: (
                    <Navigate
                        to={`/generalSettings/projectManagement/${projectUuid}/dataConnections/compilationHistory`}
                        replace
                    />
                ),
            },
            ...(isPgWireEnabled
                ? [
                      {
                          path: `/semanticLayer`,
                          element: (
                              <ProjectSettingsPage
                                  title="Metric SQL API"
                                  description="Query this project's semantic layer over SQL."
                              >
                                  <SemanticLayerConnectionPanel
                                      projectUuid={projectUuid}
                                  />
                              </ProjectSettingsPage>
                          ),
                      },
                  ]
                : []),
            ...(isGitProject
                ? [
                      {
                          path: `/pullRequests`,
                          element: (
                              <ProjectSettingsPage
                                  title="Pull requests"
                                  description="Review pull requests opened for this project's code."
                              >
                                  <PullRequestsPage projectUuid={projectUuid} />
                              </ProjectSettingsPage>
                          ),
                      },
                  ]
                : []),
            ...(isGitProject
                ? [
                      {
                          path: `/contentReview`,
                          element: (
                              <ProjectSettingsPage
                                  title="Content review"
                                  description="Unpublished changes made in this project, awaiting a reviewer to write them back to the repo."
                              >
                                  <ContentReviewPage
                                      projectUuid={projectUuid}
                                  />
                              </ProjectSettingsPage>
                          ),
                      },
                  ]
                : []),
            ...(isResultsCacheAvailable
                ? [
                      {
                          path: `/caching`,
                          element: (
                              <ProjectSettingsPage
                                  title="Results caching"
                                  description="Load charts and dashboards from recent query results."
                              >
                                  <ProjectResultsCache
                                      projectUuid={projectUuid}
                                  />
                              </ProjectSettingsPage>
                          ),
                      },
                  ]
                : []),
            {
                path: `/preAggregates`,
                children: [
                    {
                        index: true,
                        element: (
                            <Navigate
                                to={`/generalSettings/projectManagement/${projectUuid}/preAggregates/audit`}
                                replace
                            />
                        ),
                    },
                    {
                        path: `materializations`,
                        element: (
                            <PreAggregateMaterializations
                                projectUuid={projectUuid}
                            />
                        ),
                    },
                    {
                        path: `audit`,
                        element: (
                            <PreAggregateAudit projectUuid={projectUuid} />
                        ),
                    },
                ],
            },
            {
                path: '*',
                element: <Navigate to={`/generalSettings`} />,
            },
            {
                path: '/embed', // commercial route
                element: (
                    <ProjectSettingsPage
                        title="Embed configuration"
                        description="Configure embedded access for this project."
                    >
                        <SettingsEmbed projectUuid={projectUuid} />
                    </ProjectSettingsPage>
                ),
            },
            ...(user.data?.ability.can('manage', 'Organization')
                ? [
                      {
                          path: '/embed/cors',
                          element: (
                              <ProjectSettingsPage
                                  title="CORS"
                                  description="Control which external browser origins can call the Lightdash API."
                                  actions={
                                      <SettingsPageDocumentationLink
                                          href="https://docs.lightdash.com/guides/embedding/how-to-embed-content#cors"
                                          label="Embedding documentation"
                                      />
                                  }
                              >
                                  <SettingsGridCard>
                                      <Stack gap="xs">
                                          <Title order={5}>
                                              Allowed origins
                                          </Title>
                                          <Text c="dimmed" fz="xs">
                                              CORS controls which external
                                              browser origins can call the
                                              Lightdash API. Add exact origins
                                              like https://app.example.com or
                                              wildcard subdomains like
                                              *.example.com. Use regex only for
                                              advanced patterns.
                                          </Text>
                                      </Stack>
                                      <CorsSettingsPanel />
                                  </SettingsGridCard>
                              </ProjectSettingsPage>
                          ),
                      },
                  ]
                : []),
            ...(canManageExternalConnections
                ? [
                      {
                          path: `/dataAppConnections`,
                          element: (
                              <DataAppConnectionsPanel
                                  projectUuid={projectUuid}
                              />
                          ),
                      },
                  ]
                : []),
            // Live data sources moved to the Semantic Layer page; old links
            // and sign-in callbacks land there.
            {
                path: `/liveDataSources/*`,
                element: <LiveDataSourcesRedirect projectUuid={projectUuid} />,
            },
            {
                path: `/externalSources/*`,
                element: <ExternalSourcesRedirect projectUuid={projectUuid} />,
            },
        ];
        if (project?.provisioningSource === 'analytics') {
            return [
                ...projectRoutes.filter(
                    ({ path }) =>
                        path === '/recentlyDeleted' ||
                        (path === '/projectAccess' &&
                            user.data?.ability.can(
                                'manage',
                                subject('Project', {
                                    organizationUuid: project.organizationUuid,
                                    projectUuid,
                                }),
                            )),
                ),
                {
                    path: '*',
                    element: (
                        <Navigate
                            to="/generalSettings/lightdashAnalytics"
                            replace
                        />
                    ),
                },
            ];
        }
        return projectRoutes;
    }, [
        projectUuid,
        projectSettingsAccess,
        isSoftDeleteEnabled,
        isPgWireEnabled,
        isGitProject,
        isResultsCacheAvailable,
        user.data?.ability,
        canManageExternalConnections,
        canManageAgentIdentity,
        project,
        canViewContentReviewSettings,
        isAiCopilotEnabledOrTrial,
        canManageOrgAiAgent,
    ]);
    const routesElements = useRoutes(routes);

    if (error) {
        return <ErrorState error={error.error} />;
    }

    // The dataAppConnections route only registers once the flag resolves. On a
    // hard load (e.g. the builder's "New connection" deep link opening in a new
    // tab) the flag is still pending, so without this wait the nested catch-all
    // below bounces to the settings index before the route exists.
    const isAwaitingDataAppConnectionsRoute =
        isDataAppsFlagLoading &&
        !!matchPath(
            '/generalSettings/projectManagement/:projectUuid/dataAppConnections',
            location.pathname,
        );
    const isAwaitingAgentIdentityRoute =
        isAgentIdentityFlagLoading &&
        !!matchPath(
            '/generalSettings/projectManagement/:projectUuid/agentIdentity',
            location.pathname,
        );
    const isAwaitingReviewRequestsRoute =
        contentReviewAvailability.isLoading &&
        !!matchPath(
            '/generalSettings/projectManagement/:projectUuid/reviewRequests',
            location.pathname,
        );

    if (
        isInitialLoading ||
        !project ||
        !projectUuid ||
        isAwaitingDataAppConnectionsRoute ||
        isAwaitingAgentIdentityRoute ||
        isAwaitingReviewRequestsRoute
    ) {
        return (
            <Box mt="lg">
                <SuboptimalState title="Loading project" loading />
            </Box>
        );
    }

    return (
        <>
            <DocumentTitle title="Project Settings" />

            {/* A walkthrough that clicked into project settings continues here. */}
            <Sentry.ErrorBoundary fallback={<></>}>
                <ScopeTourHost />
            </Sentry.ErrorBoundary>

            <Stack gap="xl">
                <SettingsPageContainer>
                    <PageBreadcrumbs
                        items={[
                            ...(isTrainingCopy
                                ? []
                                : [
                                      {
                                          title: 'All projects',
                                          to: '/generalSettings/projectManagement',
                                      },
                                  ]),
                            {
                                title: project.name,
                                active: true,
                            },
                        ]}
                    />
                </SettingsPageContainer>
                {routesElements}
            </Stack>
        </>
    );
};

export default ProjectSettings;
