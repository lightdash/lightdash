import { DbtProjectType, ParameterError } from '@lightdash/common';
import { type BoundProjectDbtSource } from '../models/ProjectDbtSourcesModel';
import { isCliDeployedSource } from './cliDeployedSource';

export type PerSourceCompileState =
    | 'firstSourceOnAnotherConnection'
    | 'firstSourceRemoved'
    | 'cliDeployedSource'
    | 'sourceInAnotherPlace';

const perSourceCompileSourcePlaces: Partial<Record<DbtProjectType, string>> = {
    [DbtProjectType.GITLAB]: 'GitLab',
    [DbtProjectType.AZURE_DEVOPS]: 'Azure DevOps',
    [DbtProjectType.DBT_CLOUD_IDE]: 'dbt Cloud',
    [DbtProjectType.DBT]: 'a local dbt folder',
};

export const isPerSourceCompileSourceType = (type: DbtProjectType): boolean =>
    perSourceCompileSourcePlaces[type] !== undefined;

const findSourceInAnotherPlace = (
    sources: PerSourceCompileStateSource[],
): string | undefined =>
    sources
        .filter((source) => !source.isPrimary)
        .map((source) =>
            source.dbtConnection === null
                ? undefined
                : perSourceCompileSourcePlaces[source.dbtConnection.type],
        )
        .find((place) => place !== undefined);

export type PerSourceCompileStateSource = Pick<
    BoundProjectDbtSource,
    'isPrimary' | 'dbtConnection' | 'warehouseConnectionUuid'
>;

const getStoredSourcesState = (
    sources: PerSourceCompileStateSource[],
): PerSourceCompileState | null => {
    if (
        sources.some(
            (source) =>
                source.isPrimary && source.warehouseConnectionUuid !== null,
        )
    )
        return 'firstSourceOnAnotherConnection';
    if (sources.some(isCliDeployedSource)) return 'cliDeployedSource';
    if (findSourceInAnotherPlace(sources) !== undefined)
        return 'sourceInAnotherPlace';
    return null;
};

export const getPerSourceCompileState = ({
    sources,
    firstSourceRemoved = false,
}: {
    sources: PerSourceCompileStateSource[];
    firstSourceRemoved?: boolean;
}): PerSourceCompileState | null =>
    getStoredSourcesState(sources) ??
    (firstSourceRemoved ? 'firstSourceRemoved' : null);

const stateReasons: Record<
    PerSourceCompileState,
    (sources: PerSourceCompileStateSource[]) => string
> = {
    firstSourceOnAnotherConnection: () =>
        'The first source in this project runs on another warehouse connection',
    firstSourceRemoved: () => 'The first source was removed from this project',
    cliDeployedSource: () => 'This project has a source that the CLI deploys',
    sourceInAnotherPlace: (sources) =>
        `This project has a source in ${findSourceInAnotherPlace(sources)}`,
};

const assertNoPerSourceCompileState = (
    state: PerSourceCompileState | null,
    sources: PerSourceCompileStateSource[],
    action: string,
): void => {
    if (state === null) return;
    throw new ParameterError(
        `${stateReasons[state](sources)}. This workspace cannot ${action}. Contact Lightdash support.`,
    );
};

export const assertFlagOffCompileSupported = (
    project: Parameters<typeof getPerSourceCompileState>[0],
): void =>
    assertNoPerSourceCompileState(
        getPerSourceCompileState(project),
        project.sources,
        'refresh this project',
    );

export const assertFlagOffPreviewCopySupported = (
    sources: PerSourceCompileStateSource[],
): void => {
    if (
        sources.every(
            (source) => source.isPrimary || isCliDeployedSource(source),
        )
    )
        return;
    assertNoPerSourceCompileState(
        getStoredSourcesState(sources),
        sources,
        'copy those sources to a preview',
    );
};
