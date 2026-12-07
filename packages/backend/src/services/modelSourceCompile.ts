import {
    DbtProjectType,
    FeatureFlags,
    ParameterError,
} from '@lightdash/common';
import { type FeatureFlagModel } from '../models/FeatureFlagModel/FeatureFlagModel';
import { type ProjectDbtSourcesModel } from '../models/ProjectDbtSourcesModel';
import {
    NO_DBT_CONNECTION_COMPILE_MESSAGE,
    NO_DBT_CONNECTION_MANIFEST_MESSAGE,
} from '../projectAdapters/dbtNoneCredentialsProjectAdapter';

export type ModelSourceCompileState =
    | 'project_connection'
    | 'model_sources'
    | 'cli_only';

export const NO_MODEL_SOURCES_MESSAGE =
    'This project has no model sources. Add a source in project settings, or deploy with the Lightdash CLI.';

export const isNoDbtConnectionError = (error: unknown): boolean =>
    error instanceof ParameterError &&
    (error.message === NO_DBT_CONNECTION_COMPILE_MESSAGE ||
        error.message === NO_DBT_CONNECTION_MANIFEST_MESSAGE);

export const getModelSourceCompileState = ({
    dbtConnectionType,
    hasModelSources,
    individualDbtSourceCompileEnabled,
}: {
    dbtConnectionType: DbtProjectType;
    hasModelSources: boolean;
    individualDbtSourceCompileEnabled: boolean;
}): ModelSourceCompileState => {
    if (dbtConnectionType !== DbtProjectType.NONE) return 'project_connection';
    return individualDbtSourceCompileEnabled && hasModelSources
        ? 'model_sources'
        : 'cli_only';
};

export const serverCompilesModelSources = (
    args: Parameters<typeof getModelSourceCompileState>[0],
): boolean => getModelSourceCompileState(args) !== 'cli_only';

export const loadModelSourceCompileState = async (
    models: {
        featureFlagModel: Pick<FeatureFlagModel, 'get'>;
        projectDbtSourcesModel: Pick<
            ProjectDbtSourcesModel,
            'hasSources' | 'hasServerCompiledSources'
        >;
    },
    {
        projectUuid,
        dbtConnectionType,
        userUuid,
        organizationUuid,
        includeCliDeployedSources = false,
        compileSourcesIndividually,
    }: {
        projectUuid: string;
        dbtConnectionType: DbtProjectType;
        userUuid: string;
        organizationUuid: string;
        includeCliDeployedSources?: boolean;
        compileSourcesIndividually?: boolean;
    },
): Promise<ModelSourceCompileState> => {
    if (dbtConnectionType !== DbtProjectType.NONE) return 'project_connection';
    const enabled =
        compileSourcesIndividually ??
        (
            await models.featureFlagModel.get({
                featureFlagId: FeatureFlags.IndividualDbtSourceCompile,
                user: { userUuid, organizationUuid },
            })
        ).enabled;
    return getModelSourceCompileState({
        dbtConnectionType,
        individualDbtSourceCompileEnabled: enabled,
        hasModelSources:
            enabled &&
            (includeCliDeployedSources
                ? await models.projectDbtSourcesModel.hasSources(projectUuid)
                : await models.projectDbtSourcesModel.hasServerCompiledSources(
                      projectUuid,
                  )),
    });
};
