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
 * and, per field, the agents that can use the model but not that field.
 */
export const useModelExposure = (
    project: Project,
    explore: Explore,
): { exposure: ModelExposure; hiddenFrom: Map<string, string[]> } => {
    const { data: compiled } = useExploreByProjectUuid(
        explore.name,
        project.id,
    );
    return useMemo(() => {
        const hiddenFrom = new Map<string, string[]>();
        if (!compiled) return { exposure: explore.exposure, hiddenFrom };
        const exposure = getModelExposure(
            compiled,
            project.tablesConfiguration,
            project.agents,
        );
        const fieldIds = (tables: typeof compiled.tables) =>
            Object.values(tables).flatMap((table) =>
                [
                    ...Object.values(table.dimensions),
                    ...Object.values(table.metrics),
                ].map(getItemId),
            );
        exposure.agents.forEach(({ agent, access }) => {
            if (access !== 'partial') return;
            const visible = new Set(
                fieldIds(
                    filterExploreByTags({
                        explore: compiled,
                        availableTags: agent.tags,
                    })?.tables ?? {},
                ),
            );
            fieldIds(compiled.tables)
                .filter((id) => !visible.has(id))
                .forEach((id) =>
                    hiddenFrom.set(id, [
                        ...(hiddenFrom.get(id) ?? []),
                        agent.name,
                    ]),
                );
        });
        return { exposure, hiddenFrom };
    }, [compiled, project.tablesConfiguration, project.agents, explore]);
};
