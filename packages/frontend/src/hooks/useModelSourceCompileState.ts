import {
    DbtProjectType,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';
import { useIndividualDbtSourceCompileEnabled } from './useIndividualDbtSourceCompileEnabled';
import { useProject } from './useProject';
import { useProjectDbtSources } from './useProjectDbtSources';

export type ModelSourceCompileState =
    | 'project_connection'
    | 'model_sources'
    | 'cli_only';

const getModelSourceCompileState = ({
    dbtConnectionType,
    sources,
    individualDbtSourceCompileEnabled,
}: {
    dbtConnectionType: DbtProjectType;
    sources: Pick<ProjectDbtSourceSummary, 'isPrimary' | 'type'>[];
    individualDbtSourceCompileEnabled: boolean;
}): ModelSourceCompileState => {
    if (dbtConnectionType !== DbtProjectType.NONE) return 'project_connection';
    return individualDbtSourceCompileEnabled &&
        sources.some(
            (source) =>
                !source.isPrimary && source.type !== DbtProjectType.NONE,
        )
        ? 'model_sources'
        : 'cli_only';
};

export const useModelSourceCompileState = (
    projectUuid: string | undefined,
): ModelSourceCompileState | undefined => {
    const { data: project } = useProject(projectUuid);
    const individualDbtSourceCompileEnabled =
        useIndividualDbtSourceCompileEnabled();
    const dbtConnectionType = project?.dbtConnection?.type;
    const readsSources =
        dbtConnectionType === DbtProjectType.NONE &&
        individualDbtSourceCompileEnabled;
    const { data: sources, isError } = useProjectDbtSources(
        readsSources ? projectUuid : undefined,
    );
    if (dbtConnectionType === undefined) return undefined;
    if (readsSources && sources === undefined && !isError) return undefined;
    return getModelSourceCompileState({
        dbtConnectionType,
        sources: sources ?? [],
        individualDbtSourceCompileEnabled,
    });
};
