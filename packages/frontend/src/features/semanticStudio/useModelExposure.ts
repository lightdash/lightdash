import {
    filterExploreByTags,
    getItemId,
    getModelExposure,
    type AgentExposure,
    type ModelExposure,
} from '@lightdash/common';
import { useContext, useMemo } from 'react';
import { useExploreByProjectUuid } from '../../hooks/useExplore';
import { AgentLensContext } from './exposure';
import { type Explore, type Project } from './model';

/**
 * A model's exact reach, from the compiled explore once it loads (the summary's until then),
 * and, when Studio is viewed as an agent, the fields that agent sees: null while it sees them all.
 */
export const useModelExposure = (
    project: Project,
    explore: Explore,
): {
    exposure: ModelExposure;
    lens: AgentExposure | null;
    visibleFieldIds: Set<string> | null;
} => {
    const { agentUuid } = useContext(AgentLensContext);
    const { data: compiled } = useExploreByProjectUuid(
        explore.name,
        project.id,
    );
    return useMemo(() => {
        const exposure = compiled
            ? getModelExposure(
                  compiled,
                  project.tablesConfiguration,
                  project.agents,
              )
            : explore.exposure;
        const lens =
            exposure.agents.find(({ agent }) => agent.uuid === agentUuid) ??
            null;
        if (!lens || !compiled || lens.access === 'full')
            return { exposure, lens, visibleFieldIds: null };
        if (lens.access === 'none')
            return { exposure, lens, visibleFieldIds: new Set<string>() };
        const visible = filterExploreByTags({
            explore: compiled,
            availableTags: lens.agent.tags,
        });
        return {
            exposure,
            lens,
            visibleFieldIds: new Set(
                Object.values(visible?.tables ?? {}).flatMap((table) =>
                    [
                        ...Object.values(table.dimensions),
                        ...Object.values(table.metrics),
                    ].map(getItemId),
                ),
            ),
        };
    }, [
        compiled,
        project.tablesConfiguration,
        project.agents,
        explore,
        agentUuid,
    ]);
};
