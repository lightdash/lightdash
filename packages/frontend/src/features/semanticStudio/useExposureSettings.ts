import { useMemo } from 'react';
import { useAiAgentPermission } from '../../ee/features/aiCopilot/hooks/useAiAgentPermission';
import { useAiOrganizationSettings } from '../../ee/features/aiCopilot/hooks/useAiOrganizationSettings';
import { useProjectAiAgents } from '../../ee/features/aiCopilot/hooks/useProjectAiAgents';
import { useProjectTablesConfiguration } from '../../hooks/useProjectTablesConfiguration';
import { type StudioAgent } from './model';

const NO_AGENTS: StudioAgent[] = [];

/** What decides where models reach: the project's table selection and, for people who manage agents, its agents' tags. */
export const useExposureSettings = (projectUuid: string) => {
    const tablesConfiguration = useProjectTablesConfiguration(projectUuid);
    const canManageAgents = !!useAiAgentPermission({
        action: 'manage',
        projectUuid,
    });
    const aiSettings = useAiOrganizationSettings({ enabled: canManageAgents });
    const hasAgents =
        canManageAgents &&
        !!aiSettings.data?.aiAgentsVisible &&
        (aiSettings.data.isCopilotEnabled || aiSettings.data.isTrial);
    const agentsQuery = useProjectAiAgents({
        projectUuid,
        options: { enabled: hasAgents },
        redirectOnUnauthorized: false,
    });
    const agents = useMemo(
        () =>
            hasAgents && agentsQuery.data
                ? agentsQuery.data
                      // Studio's own agent builds the layer; it is not an audience for it
                      .filter(({ kind }) => kind === 'user')
                      .map(({ uuid, name, tags, imageUrl }) => ({
                          uuid,
                          name,
                          tags,
                          imageUrl,
                      }))
                : NO_AGENTS,
        [hasAgents, agentsQuery.data],
    );
    return {
        tablesConfiguration: tablesConfiguration.data,
        agents,
        isLoading:
            tablesConfiguration.isInitialLoading ||
            (canManageAgents && aiSettings.isInitialLoading) ||
            (hasAgents && agentsQuery.isInitialLoading),
        error: tablesConfiguration.error,
    };
};
