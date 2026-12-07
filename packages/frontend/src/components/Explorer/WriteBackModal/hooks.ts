import {
    DbtProjectType,
    type AdditionalMetric,
    type ApiCustomDimensionWriteBackPreview,
    type ApiError,
    type CustomDimension,
    type Explore,
    type ProjectDbtSourceSummary,
    type PullRequestCreated,
} from '@lightdash/common';
import { IconArrowRight } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import { useExploreByProjectUuid } from '../../../hooks/useExplore';
import { useIndividualDbtSourceCompileEnabled } from '../../../hooks/useIndividualDbtSourceCompileEnabled';
import { useProject } from '../../../hooks/useProject';
import { useProjectDbtSources } from '../../../hooks/useProjectDbtSources';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import { isLightdashYamlSource } from '../../ProjectConnection/isLightdashYamlSource';

const writeBackCustomDimensions = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    payload: CustomDimension[],
    exploreName?: string,
): Promise<PullRequestCreated> => {
    return lightdashApi<PullRequestCreated>({
        url: `/projects/${projectUuid}/git-integration/pull-requests/custom-dimensions`,
        method: 'POST',
        body: JSON.stringify({
            customDimensions: payload,
            exploreName,
        }),
    });
};

const getCustomDimensionsWriteBackPreview = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    customDimensions: CustomDimension[],
    exploreName?: string,
): Promise<ApiCustomDimensionWriteBackPreview['results']> =>
    lightdashApi<ApiCustomDimensionWriteBackPreview['results']>({
        url: `/projects/${projectUuid}/git-integration/pull-requests/custom-dimensions/preview`,
        method: 'POST',
        body: JSON.stringify({ customDimensions, exploreName }),
    });

export const useCustomDimensionsWriteBackPreview = (
    projectUuid: string,
    customDimensions: CustomDimension[],
    exploreName?: string,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<ApiCustomDimensionWriteBackPreview['results'], ApiError>({
        queryKey: [
            'custom_dimension_write_back_preview',
            projectUuid,
            customDimensions,
            ...(exploreName === undefined ? [] : [exploreName]),
        ],
        queryFn: () =>
            getCustomDimensionsWriteBackPreview(
                lightdashApi,
                projectUuid,
                customDimensions,
                exploreName,
            ),
        enabled: customDimensions.length > 0,
        retry: false,
    });
};

export const useWriteBackCustomDimensions = (
    projectUuid: string,
    exploreName?: string,
) => {
    const lightdashApi = useLightdashApi();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<PullRequestCreated, ApiError, CustomDimension[]>(
        (data) =>
            writeBackCustomDimensions(
                lightdashApi,
                projectUuid,
                data,
                exploreName,
            ),
        {
            mutationKey: ['custom_dimension_write_back', projectUuid],
            onSuccess: (pullRequest) => {
                window.open(pullRequest.prUrl, '_blank', 'noopener,noreferrer'); // always open in new tab by default

                showToastSuccess({
                    title: `Success! Custom dimension was written back.`,
                    action: {
                        children: 'Open Pull Request',
                        icon: IconArrowRight,
                        onClick: () => {
                            window.open(
                                pullRequest.prUrl,
                                '_blank',
                                'noopener,noreferrer',
                            );
                        },
                    },
                });
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: `Failed to write back custom dimension`,
                    apiError: error,
                });
            },
        },
    );
};

const writeBackCustomMetrics = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    payload: AdditionalMetric[],
): Promise<PullRequestCreated> => {
    return lightdashApi<PullRequestCreated>({
        url: `/projects/${projectUuid}/git-integration/pull-requests/custom-metrics`,
        method: 'POST',
        body: JSON.stringify({
            customMetrics: payload,
        }),
    });
};

export const useWriteBackCustomMetrics = (projectUuid: string) => {
    const lightdashApi = useLightdashApi();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<PullRequestCreated, ApiError, AdditionalMetric[]>(
        (data) => writeBackCustomMetrics(lightdashApi, projectUuid, data),
        {
            mutationKey: ['custom_metric_write_back', projectUuid],
            onSuccess: (pullRequest) => {
                window.open(pullRequest.prUrl, '_blank', 'noopener,noreferrer'); // always open in new tab by default

                showToastSuccess({
                    title: `Success! Custom metric was written back.`,
                    action: {
                        children: 'Open Pull Request',
                        icon: IconArrowRight,
                        onClick: () => {
                            window.open(
                                pullRequest.prUrl,
                                '_blank',
                                'noopener,noreferrer',
                            );
                        },
                    },
                });
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: `Failed to write back custom metric`,
                    apiError: error,
                });
            },
        },
    );
};

export const useIsGitProject = (projectUuid: string) => {
    const { data: project } = useProject(projectUuid);
    return [DbtProjectType.GITHUB, DbtProjectType.GITLAB].includes(
        project?.dbtConnection.type as DbtProjectType,
    );
};

export const useSupportsCustomFieldWriteBack = (projectUuid: string) => {
    const { data: project } = useProject(projectUuid);
    const connection = project?.dbtConnection;
    if (!connection) {
        return false;
    }
    if (connection.type === DbtProjectType.BITBUCKET) {
        const host = connection.host_domain
            ?.trim()
            .toLowerCase()
            .replace(/\.$/, '');
        return !host || host === 'bitbucket.org';
    }
    return (
        connection.type === DbtProjectType.GITHUB ||
        connection.type === DbtProjectType.GITLAB
    );
};

const useIsNativeGitProject = (projectUuid: string) => {
    const { data: project } = useProject(projectUuid);
    return (
        project?.dbtConnection.type === DbtProjectType.GITHUB &&
        project.dbtConnection.semanticLayer === 'lightdash'
    );
};

const GIT_SOURCE_TYPES: (DbtProjectType | null)[] = [
    DbtProjectType.GITHUB,
    DbtProjectType.GITLAB,
    DbtProjectType.BITBUCKET,
];

export type CustomFieldWriteBackTarget = {
    source: ProjectDbtSourceSummary | undefined;
    supportsWriteBack: boolean;
    isNative: boolean;
    isLoading: boolean;
    mixesSources: boolean;
};

export const MIXED_SOURCES_MESSAGE =
    'Fields from more than one source cannot go in one pull request. Select the fields of one source.';

const tableSourceUuid = (
    explore: Explore,
    tableName: string,
): string | undefined => {
    const visited = new Set<string>();
    let rootName = tableName;
    let parentName = explore.tables[rootName]?.nestedFrom?.parentTable;
    while (parentName !== undefined && !visited.has(parentName)) {
        visited.add(rootName);
        rootName = parentName;
        parentName = explore.tables[rootName]?.nestedFrom?.parentTable;
    }
    const baseIdentity =
        rootName === explore.baseTable ? explore.dbtModelIdentity : undefined;
    return (
        explore.tables[rootName]?.dbtSourceUuid ??
        baseIdentity?.sourceUuid ??
        undefined
    );
};

export const useCustomFieldWriteBackTarget = (
    projectUuid: string,
    exploreName: string | undefined,
    fieldTables: string[],
): CustomFieldWriteBackTarget => {
    const projectSupportsWriteBack =
        useSupportsCustomFieldWriteBack(projectUuid);
    const projectIsNative = useIsNativeGitProject(projectUuid);
    const individualDbtSourceCompileEnabled =
        useIndividualDbtSourceCompileEnabled();
    const exploreQuery = useExploreByProjectUuid(
        individualDbtSourceCompileEnabled && exploreName
            ? exploreName
            : undefined,
        projectUuid,
    );
    const explore = exploreQuery.data;
    const ownerUuids = explore
        ? [...new Set(fieldTables)].map((table) =>
              tableSourceUuid(explore, table),
          )
        : [];
    const sourcesQuery = useProjectDbtSources(
        ownerUuids.some((uuid) => uuid !== undefined) ? projectUuid : undefined,
    );
    const isLoading =
        exploreQuery.isInitialLoading || sourcesQuery.isInitialLoading;
    const additionalSourceOf = (ownerUuid: string | undefined) => {
        const owner = sourcesQuery.data?.find(
            (candidate) => candidate.projectDbtSourceUuid === ownerUuid,
        );
        return owner && !owner.isPrimary ? owner : undefined;
    };
    const owners = ownerUuids.map(additionalSourceOf);
    const mixesSources =
        new Set(owners.map((owner) => owner?.projectDbtSourceUuid)).size > 1;
    const source = mixesSources ? undefined : owners[0];
    if (!source) {
        return {
            source: undefined,
            supportsWriteBack: projectSupportsWriteBack && !mixesSources,
            isNative: projectIsNative,
            isLoading,
            mixesSources,
        };
    }
    return {
        source,
        supportsWriteBack: GIT_SOURCE_TYPES.includes(source.type),
        isNative: isLightdashYamlSource(source, projectIsNative),
        isLoading,
        mixesSources,
    };
};

export const describeWriteBackSource = (
    source: ProjectDbtSourceSummary,
): string =>
    source.repository
        ? `source "${source.name}" (${source.repository})`
        : `source "${source.name}"`;
