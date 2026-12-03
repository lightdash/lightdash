import {
    DbtProjectType,
    FeatureFlags,
    ParameterError,
    type DbtProjectConfig,
} from '@lightdash/common';
import { type BoundProjectDbtSource } from '../models/ProjectDbtSourcesModel';
import { isCliDeployedSource } from './cliDeployedSource';

export type PerSourceCompileState =
    | 'firstSourceRemoved'
    | 'firstSourceOnAnotherConnection'
    | 'lightdashYamlSource'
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

const isLightdashYamlConnection = (connection: DbtProjectConfig | null) =>
    connection !== null &&
    'semanticLayer' in connection &&
    connection.semanticLayer === 'lightdash';

export const isFirstSourceRemoved = ({
    dbtConnectionType,
    hasSources,
}: {
    dbtConnectionType: DbtProjectType;
    hasSources: boolean;
}): boolean => dbtConnectionType === DbtProjectType.NONE && hasSources;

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
    if (
        sources.some(
            (source) =>
                !source.isPrimary &&
                isLightdashYamlConnection(source.dbtConnection),
        )
    )
        return 'lightdashYamlSource';
    if (sources.some(isCliDeployedSource)) return 'cliDeployedSource';
    if (findSourceInAnotherPlace(sources) !== undefined)
        return 'sourceInAnotherPlace';
    return null;
};

export const getPerSourceCompileState = ({
    dbtConnectionType,
    sources,
}: {
    dbtConnectionType: DbtProjectType;
    sources: PerSourceCompileStateSource[];
}): PerSourceCompileState | null =>
    isFirstSourceRemoved({
        dbtConnectionType,
        hasSources: sources.length > 0,
    })
        ? 'firstSourceRemoved'
        : getStoredSourcesState(sources);

const stateReasons: Record<
    PerSourceCompileState,
    (sources: PerSourceCompileStateSource[]) => string
> = {
    firstSourceRemoved: () => 'its first source was removed',
    firstSourceOnAnotherConnection: () =>
        'its first source runs on another warehouse connection',
    lightdashYamlSource: () => 'it has a Lightdash YAML source',
    cliDeployedSource: () => 'it has a source that the Lightdash CLI deploys',
    sourceInAnotherPlace: (sources) =>
        `it has a source in ${findSourceInAnotherPlace(sources)}`,
};

const assertNoPerSourceCompileState = (
    state: PerSourceCompileState | null,
    sources: PerSourceCompileStateSource[],
): void => {
    if (state === null) return;
    throw new ParameterError(
        `This project uses per-source compile because ${stateReasons[state](sources)}. Turn on the feature flag "${FeatureFlags.IndividualDbtSourceCompile}" to refresh it.`,
    );
};

export const assertFlagOffCompileSupported = (
    project: Parameters<typeof getPerSourceCompileState>[0],
): void =>
    assertNoPerSourceCompileState(
        getPerSourceCompileState(project),
        project.sources,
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
    assertNoPerSourceCompileState(getStoredSourcesState(sources), sources);
};
