import {
    DbtProjectType,
    FeatureFlags,
    ParameterError,
    type DbtProjectConfig,
} from '@lightdash/common';
import { type BoundProjectDbtSource } from '../models/ProjectDbtSourcesModel';

export type PerSourceCompileState =
    | 'firstSourceRemoved'
    | 'firstSourceOnAnotherConnection'
    | 'lightdashYamlSource';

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

export const getPerSourceCompileState = ({
    dbtConnectionType,
    sources,
}: {
    dbtConnectionType: DbtProjectType;
    sources: PerSourceCompileStateSource[];
}): PerSourceCompileState | null => {
    if (
        isFirstSourceRemoved({
            dbtConnectionType,
            hasSources: sources.length > 0,
        })
    )
        return 'firstSourceRemoved';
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
    return null;
};

const stateReasons: Record<PerSourceCompileState, string> = {
    firstSourceRemoved: 'its first source was removed',
    firstSourceOnAnotherConnection:
        'its first source runs on another warehouse connection',
    lightdashYamlSource: 'it has a Lightdash YAML source',
};

export const assertFlagOffCompileSupported = (
    project: Parameters<typeof getPerSourceCompileState>[0],
): void => {
    const state = getPerSourceCompileState(project);
    if (state === null) return;
    throw new ParameterError(
        `This project uses per-source compile because ${stateReasons[state]}. Turn on the feature flag "${FeatureFlags.IndividualDbtSourceCompile}" to refresh it.`,
    );
};
