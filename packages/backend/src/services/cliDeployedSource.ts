import {
    DbtProjectType,
    ParameterError,
    type DbtProjectConfig,
} from '@lightdash/common';

export type CliDeployedSourceCandidate = {
    isPrimary: boolean;
    dbtConnection: Pick<DbtProjectConfig, 'type'> | null;
};

export const CLI_DEPLOYS_EVERY_SOURCE_MESSAGE =
    'The Lightdash CLI deploys every source of this project, so there is nothing to refresh. Run "lightdash deploy --source <source name>" to update its explores.';

export const isCliDeployedSource = (
    source: CliDeployedSourceCandidate,
): boolean =>
    !source.isPrimary && source.dbtConnection?.type === DbtProjectType.NONE;

export const listUnlistedProjectSources = async (
    sources: readonly { isPrimary: boolean }[] | null | undefined,
    {
        dbtSourceUuid,
        dbtSourceName,
    }: {
        dbtSourceUuid: string;
        dbtSourceName: string;
    },
    countSavedExplores: (sourceUuid: string) => Promise<number>,
): Promise<
    {
        projectDbtSourceUuid: string;
        name: string;
        withoutSavedExplores?: true;
    }[]
> => {
    if (!sources || sources.some((source) => source.isPrimary)) return [];
    return [
        {
            projectDbtSourceUuid: dbtSourceUuid,
            name: dbtSourceName,
            ...((await countSavedExplores(dbtSourceUuid)) === 0
                ? { withoutSavedExplores: true }
                : {}),
        },
    ];
};

export const splitCliDeployedSources = <
    T extends CliDeployedSourceCandidate & { projectDbtSourceUuid: string },
>(
    sources: T[],
): { compiledSources: T[]; cliDeployedSources: T[] } => {
    const cliDeployedSources = sources.filter(isCliDeployedSource);
    if (sources.length > 0 && cliDeployedSources.length === sources.length)
        throw new ParameterError(CLI_DEPLOYS_EVERY_SOURCE_MESSAGE);
    return {
        compiledSources: sources.filter(
            (source) => !isCliDeployedSource(source),
        ),
        cliDeployedSources,
    };
};
