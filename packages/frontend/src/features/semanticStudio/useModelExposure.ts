import {
    filterExploreByTags,
    getItemId,
    getModelExposure,
    type ModelExposure,
} from '@lightdash/common';
import { useMemo } from 'react';
import { useExploreByProjectUuid } from '../../hooks/useExplore';
import { type Explore, type Project } from './model';

/**
 * A model's exact reach, from the compiled explore once it loads (the summary's until then),
 * and, for each agent that sees only some fields, the ids of those it sees.
 */
export const useModelExposure = (
    project: Project,
    explore: Explore,
): { exposure: ModelExposure; visibleTo: Map<string, Set<string>> } => {
    const { data: compiled } = useExploreByProjectUuid(
        explore.name,
        project.id,
    );
    return useMemo(() => {
        const visibleTo = new Map<string, Set<string>>();
        if (!compiled) return { exposure: explore.exposure, visibleTo };
        const exposure = getModelExposure(
            compiled,
            project.tablesConfiguration,
            project.agents,
        );
        exposure.agents.forEach(({ agent, access }) => {
            if (access !== 'partial') return;
            const visible = filterExploreByTags({
                explore: compiled,
                availableTags: agent.tags,
            });
            visibleTo.set(
                agent.uuid,
                new Set(
                    Object.values(visible?.tables ?? {}).flatMap((table) =>
                        [
                            ...Object.values(table.dimensions),
                            ...Object.values(table.metrics),
                        ].map(getItemId),
                    ),
                ),
            );
        });
        return { exposure, visibleTo };
    }, [compiled, project.tablesConfiguration, project.agents, explore]);
};
