import {
    DbtProjectType,
    DbtProjectTypeLabels,
    hasSemanticLayerExplore,
    ProjectType,
    type HealthState,
    type HomepageRecommendedActionKey,
    type Organization,
    type OrganizationProject,
    type Project,
} from '@lightdash/common';
import { type ReactNode } from 'react';
import { useGithubConfig } from '../../../../components/common/GithubIntegration/hooks/useGithubIntegration';
import { useGitlabRepositories } from '../../../../components/common/GitlabIntegration/hooks/useGitlabIntegration';
import {
    getWarehouseIcon,
    getWarehouseLabel,
} from '../../../../components/ProjectConnection/ProjectConnectFlow/utils';
import { useOrganization } from '../../../../hooks/organization/useOrganization';
import { useGetSlack } from '../../../../hooks/slack/useSlack';
import { useExplores } from '../../../../hooks/useExplores';
import { useModelSourceCompileState } from '../../../../hooks/useModelSourceCompileState';
import { useProject } from '../../../../hooks/useProject';
import { useProjects } from '../../../../hooks/useProjects';
import useApp from '../../../../providers/App/useApp';
import { isPlaygroundProvisioningSource } from '../../../../utils/playgroundProject';
import { useCanManageProject } from '../hooks/useHomepageAbilities';
import { useHomepageRecommendedActionSkips } from '../hooks/useHomepageRecommendedActionSkips';
import { RECOMMENDED_ACTION_KEYS } from './recommendedActionDefaults';

const DEFAULT_CTA_LABEL = 'Set up';

// A query whose `enabled` comes from another query's answer sits idle — not
// loading, not resolved — until that answer lands, and an idle query reports
// exactly the same `isInitialLoading` as a finished one. Reading idle as
// settled is what makes readiness go ready → not ready → ready as each gate
// opens. A term is instead pending until its gate is known, and then until the
// query it gates has come back; a closed gate rules the term out for good, so
// the predicate can only ever travel pending → settled.
const isTermPending = (
    isGateOpen: boolean | undefined,
    query: { isFetched: boolean },
) => isGateOpen === undefined || (isGateOpen && !query.isFetched);

type GatedQuery = readonly [
    isGateOpen: boolean | undefined,
    query: { isFetched: boolean },
];

const isAnyTermPending = (terms: GatedQuery[]): boolean =>
    terms.some(([isGateOpen, query]) => isTermPending(isGateOpen, query));

// A gate is unknown until the query that decides it has settled.
const gate = (isSettled: boolean, isOpen: boolean): boolean | undefined =>
    isSettled ? isOpen : undefined;

const integrationFlags = (health: HealthState | undefined) => ({
    hasGithub: !!health?.hasGithub,
    hasGitlab: !!health?.hasGitlab,
    hasSlack: !!health?.hasSlack,
});

type DbtConnection = Project['dbtConnection'] | undefined;

export type ActionStatus = {
    isVisible: boolean;
    isComplete: boolean;
    annotation: string | null;
    /** Replaces the default icon once the action is complete */
    doneIcon: ReactNode | null;
    url: string;
    ctaLabel: string;
};

// A playground is a project, so `needsProject` alone would report the
// warehouse step as done on sample data
const resolveWarehouse = (
    organization: Organization | undefined,
    projects: OrganizationProject[] | undefined,
    project: Project | undefined,
) => {
    const hasRealProject =
        organization?.needsProject === false &&
        (projects ?? []).some(
            ({ type, provisioningSource }) =>
                type === ProjectType.DEFAULT &&
                !isPlaygroundProvisioningSource(provisioningSource),
        );
    const warehouseType =
        hasRealProject &&
        !isPlaygroundProvisioningSource(project?.provisioningSource)
            ? project?.warehouseConnection?.type
            : undefined;
    const needsWarehouse =
        !!project &&
        !isPlaygroundProvisioningSource(project.provisioningSource) &&
        !project.warehouseConnection;
    return { hasRealProject, warehouseType, needsWarehouse };
};

const warehouseStatus = (
    {
        hasRealProject,
        warehouseType,
        needsWarehouse,
    }: ReturnType<typeof resolveWarehouse>,
    projectUuid: string | null,
): ActionStatus => ({
    isVisible: true,
    isComplete: hasRealProject && !needsWarehouse,
    annotation: warehouseType ? getWarehouseLabel(warehouseType) : null,
    doneIcon: warehouseType ? getWarehouseIcon(warehouseType, 14) : null,
    // Once a project exists, the onboarding page would only start a second one
    url:
        hasRealProject && projectUuid
            ? `/generalSettings/projectManagement/${projectUuid}/dataConnections/warehouse`
            : '/onboarding/data-source',
    ctaLabel: needsWarehouse ? 'Connect' : DEFAULT_CTA_LABEL,
});

const semanticLayerStatus = ({
    projectUuid,
    dbtConnection,
    hasSemanticLayer,
}: {
    projectUuid: string | null;
    dbtConnection: DbtConnection;
    hasSemanticLayer: boolean;
}): ActionStatus => ({
    isVisible: !!projectUuid,
    isComplete: hasSemanticLayer,
    annotation: dbtConnection ? DbtProjectTypeLabels[dbtConnection.type] : null,
    doneIcon: null,
    url: `/generalSettings/projectManagement/${projectUuid}/dataConnections/semanticLayer`,
    ctaLabel: DEFAULT_CTA_LABEL,
});

const sourceControlAnnotation = (
    isGithubConnected: boolean,
    isGitlabConnected: boolean,
    dbtConnection: DbtConnection,
): string | null => {
    if (isGithubConnected) return 'GitHub';
    if (isGitlabConnected) return 'GitLab';
    if (dbtConnection && dbtConnection.type !== DbtProjectType.NONE) {
        return DbtProjectTypeLabels[dbtConnection.type];
    }
    return null;
};

const sourceControlStatus = ({
    projectUuid,
    hasGithub,
    hasGitlab,
    isGithubConnected,
    isGitlabConnected,
    dbtConnection,
    compilesModelSources,
}: {
    projectUuid: string | null;
    hasGithub: boolean;
    hasGitlab: boolean;
    isGithubConnected: boolean;
    isGitlabConnected: boolean;
    dbtConnection: DbtConnection;
    compilesModelSources: boolean;
}): ActionStatus => ({
    isVisible: hasGithub || hasGitlab,
    isComplete: isGithubConnected || isGitlabConnected || compilesModelSources,
    annotation: sourceControlAnnotation(
        isGithubConnected,
        isGitlabConnected,
        dbtConnection,
    ),
    doneIcon: null,
    url: projectUuid
        ? `/generalSettings/projectManagement/${projectUuid}/dataConnections/semanticLayer`
        : '/onboarding/dbt',
    ctaLabel: DEFAULT_CTA_LABEL,
});

const slackStatus = (
    hasSlack: boolean,
    slackQuery: ReturnType<typeof useGetSlack>,
): ActionStatus => {
    const { data: slack, isSuccess } = slackQuery;
    return {
        isVisible: hasSlack,
        isComplete: isSuccess && !!slack && slack.hasRequiredScopes !== false,
        annotation: slack?.slackTeamName ?? 'Connected',
        doneIcon: null,
        url: '/generalSettings/integrations',
        ctaLabel: DEFAULT_CTA_LABEL,
    };
};

const useActionStatuses = (
    projectUuid: string | null,
): {
    statuses: Record<HomepageRecommendedActionKey, ActionStatus>;
    isLoading: boolean;
} => {
    const { health } = useApp();
    const organizationQuery = useOrganization();
    const projectQuery = useProject(projectUuid ?? undefined);
    const projectsQuery = useProjects();
    const githubConfigQuery = useGithubConfig();
    const slackQuery = useGetSlack();
    // Same args as the setup guide and explore sidebar, so they share one request
    const exploresQuery = useExplores(projectUuid ?? undefined, true, false, {
        enabled: !!projectUuid,
    });
    const isHealthSettled = health.isFetched;
    const { hasGithub, hasGitlab, hasSlack } = integrationFlags(health.data);
    const gitlabQuery = useGitlabRepositories({
        enabled: hasGitlab,
    });
    const isGithubConnected = githubConfigQuery.data?.enabled === true;

    // Every step defaults to incomplete, so rendering before these have
    // settled flashes steps that are already done. Health decides which
    // integrations are even in play, so that answer gates the terms below
    // rather than each query's own idle state.
    const isLoading = isAnyTermPending([
        [true, health],
        [true, organizationQuery],
        [!!projectUuid, projectQuery],
        [!!projectUuid, exploresQuery],
        [true, projectsQuery],
        [gate(isHealthSettled, hasGithub), githubConfigQuery],
        [gate(isHealthSettled, hasGitlab), gitlabQuery],
        [gate(isHealthSettled, hasSlack), slackQuery],
    ]);

    const dbtConnection = projectQuery.data?.dbtConnection;
    const compileState = useModelSourceCompileState(projectUuid ?? undefined);

    return {
        isLoading,
        statuses: {
            'connect-warehouse': warehouseStatus(
                resolveWarehouse(
                    organizationQuery.data,
                    projectsQuery.data,
                    projectQuery.data,
                ),
                projectUuid,
            ),
            'add-semantic-layer': semanticLayerStatus({
                projectUuid,
                dbtConnection,
                hasSemanticLayer: hasSemanticLayerExplore(
                    exploresQuery.data ?? [],
                ),
            }),
            'connect-source-control': sourceControlStatus({
                projectUuid,
                hasGithub,
                hasGitlab,
                isGithubConnected,
                isGitlabConnected: gitlabQuery.isSuccess,
                dbtConnection,
                compilesModelSources:
                    compileState !== undefined && compileState !== 'cli_only',
            }),
            'connect-slack': slackStatus(hasSlack, slackQuery),
        },
    };
};

export const useRecommendedActions = (projectUuid: string | null) => {
    const { statuses, isLoading: areStatusesLoading } =
        useActionStatuses(projectUuid);
    const { data: project } = useProject(projectUuid ?? undefined);
    const isPlaygroundProject = isPlaygroundProvisioningSource(
        project?.provisioningSource,
    );
    const canManageProject = useCanManageProject(projectUuid);

    const {
        skippedActions = [],
        isLoading: skippedActionsLoading,
        skipAction,
        restoreAction,
    } = useHomepageRecommendedActionSkips(projectUuid, {
        enabled: canManageProject,
    });

    // Skips are the last thing the checklist needs, so they belong in the same
    // readiness answer — a caller that revealed on statuses alone would still
    // have the checklist arrive in a wave of its own.
    const isLoading = areStatusesLoading || skippedActionsLoading;

    // The playground is a throwaway sample-data project — the setup checklist
    // has no place there, so nothing is offered and the block hides itself.
    const visibleActions = isPlaygroundProject
        ? []
        : RECOMMENDED_ACTION_KEYS.filter((key) => statuses[key].isVisible);
    const skippedActionKeys = new Set<string>(skippedActions);
    const hasPendingActions =
        !isLoading &&
        canManageProject &&
        visibleActions.some(
            (key) => !statuses[key].isComplete && !skippedActionKeys.has(key),
        );

    return {
        statuses,
        isLoading,
        skippedActions,
        skipAction,
        restoreAction,
        visibleActions,
        hasPendingActions,
    };
};

export type RecommendedActionsState = ReturnType<typeof useRecommendedActions>;
