import {
    PromotionAction,
    type ApiError,
    type ApiLiveSourceModelAsCodeUpsertResponse,
    type LiveSourceContentUsage,
    type LiveSourceExploreChange,
    type LiveSourceFieldChange,
    type LiveSourceFields,
    type LiveSourceModelFile,
    type LiveSourceRefreshSummary,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

type LiveSourceParams = {
    projectUuid: string;
    connectionUuid: string;
};

const getFieldsUrl = ({ projectUuid, connectionUuid }: LiveSourceParams) =>
    `/ee/projects/${projectUuid}/external-connections/${connectionUuid}/fields`;

const getFieldsQueryKey = ({ projectUuid, connectionUuid }: LiveSourceParams) =>
    ['live-source-fields', projectUuid, connectionUuid] as const;

/** Every field of a live source, in use or available. */
export const useLiveSourceFields = ({
    enabled = true,
    ...params
}: LiveSourceParams & { enabled?: boolean }) => {
    const lightdashApi = useLightdashApi();
    return useQuery<LiveSourceFields, ApiError>({
        queryKey: getFieldsQueryKey(params),
        enabled,
        queryFn: () =>
            lightdashApi<LiveSourceFields>({
                url: getFieldsUrl(params),
                method: 'GET',
                body: undefined,
            }),
    });
};

const getModelsQueryKey = ({ projectUuid, connectionUuid }: LiveSourceParams) =>
    ['live-source-models', projectUuid, connectionUuid] as const;

/** The live source's explores in use as model YAML, one file each. */
export const useLiveSourceModelFiles = ({
    enabled = true,
    ...params
}: LiveSourceParams & { enabled?: boolean }) => {
    const lightdashApi = useLightdashApi();
    return useQuery<LiveSourceModelFile[], ApiError>({
        queryKey: getModelsQueryKey(params),
        enabled,
        queryFn: () =>
            lightdashApi<LiveSourceModelFile[]>({
                url: `/ee/projects/${params.projectUuid}/external-connections/${params.connectionUuid}/models`,
                method: 'GET',
                body: undefined,
            }),
    });
};

/**
 * Uploads a model's YAML through the same route as `lightdash upload`: it is
 * checked against the catalog, stored and kept in history as an upload.
 */
export const useUploadLiveSourceModel = ({
    slug,
    ...params
}: LiveSourceParams & { slug: string }) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastWarning, showToastApiError } =
        useToaster();
    return useMutation<
        ApiLiveSourceModelAsCodeUpsertResponse['results'],
        ApiError,
        { model: string; yaml: string }
    >({
        mutationFn: ({ model, yaml }) =>
            lightdashApi<ApiLiveSourceModelAsCodeUpsertResponse['results']>({
                url: `/projects/${params.projectUuid}/code/liveSources/${encodeURIComponent(slug)}/models/${encodeURIComponent(model)}`,
                method: 'POST',
                body: JSON.stringify({ yaml }),
            }),
        onSuccess: async ({ action, warnings }, { model }) => {
            if (action === PromotionAction.NO_CHANGES) {
                showToastSuccess({
                    title: `${model}.yml is the same as the saved YAML`,
                });
                return;
            }
            const title = `Uploaded ${model}.yml`;
            if (warnings.length > 0) {
                showToastWarning({
                    title,
                    // The subtitle renders as Markdown
                    subtitle: warnings.map((w) => `- ${w}`).join('\n'),
                });
            } else {
                showToastSuccess({ title });
            }
            await Promise.all([
                queryClient.invalidateQueries({
                    queryKey: getModelsQueryKey(params),
                }),
                queryClient.invalidateQueries({
                    queryKey: getFieldsQueryKey(params),
                }),
                queryClient.invalidateQueries({ queryKey: ['tables'] }),
            ]);
        },
        onError: ({ error }) => {
            showToastApiError({
                title: 'Failed to upload YAML',
                apiError: error,
            });
        },
    });
};

const useApplyFields = (params: LiveSourceParams) => {
    const queryClient = useQueryClient();
    return async (fields: LiveSourceFields) => {
        queryClient.setQueryData(getFieldsQueryKey(params), fields);
        // The YAML renders the same edits
        void queryClient.invalidateQueries({
            queryKey: getModelsQueryKey(params),
        });
        // Explores were rebuilt, so the explorer and agents see the new fields
        await queryClient.invalidateQueries({ queryKey: ['tables'] });
    };
};

export const useUpdateLiveSourceFields = (params: LiveSourceParams) => {
    const lightdashApi = useLightdashApi();
    const applyFields = useApplyFields(params);
    const { showToastApiError } = useToaster();
    return useMutation<LiveSourceFields, ApiError, LiveSourceFieldChange[]>({
        mutationFn: (changes) =>
            lightdashApi<LiveSourceFields>({
                url: getFieldsUrl(params),
                method: 'PATCH',
                body: JSON.stringify({ changes }),
            }),
        onSuccess: applyFields,
        onError: ({ error }) => {
            showToastApiError({
                title: 'Failed to update fields',
                apiError: error,
            });
        },
    });
};

/** Switches explores on or off, or changes their label, description or AI hint. */
export const useUpdateLiveSourceExplores = (params: LiveSourceParams) => {
    const lightdashApi = useLightdashApi();
    const applyFields = useApplyFields(params);
    const { showToastApiError } = useToaster();
    return useMutation<LiveSourceFields, ApiError, LiveSourceExploreChange[]>({
        mutationFn: (exploreChanges) =>
            lightdashApi<LiveSourceFields>({
                url: getFieldsUrl(params),
                method: 'PATCH',
                body: JSON.stringify({ changes: [], exploreChanges }),
            }),
        onSuccess: applyFields,
        onError: ({ error }) => {
            showToastApiError({
                title: 'Failed to update explore',
                apiError: error,
            });
        },
    });
};

/** The saved charts on an explore, or on one of its fields, and their dashboards. */
export const useLiveSourceContentUsage = ({
    exploreName,
    fieldName,
    enabled = true,
    ...params
}: LiveSourceParams & {
    exploreName: string;
    fieldName: string | null;
    enabled?: boolean;
}) => {
    const lightdashApi = useLightdashApi();
    const query = new URLSearchParams({
        exploreName,
        ...(fieldName === null ? {} : { fieldName }),
    });
    return useQuery<LiveSourceContentUsage, ApiError>({
        queryKey: [
            'live-source-content-usage',
            params.projectUuid,
            params.connectionUuid,
            exploreName,
            fieldName,
        ],
        enabled,
        queryFn: () =>
            lightdashApi<LiveSourceContentUsage>({
                url: `/ee/projects/${params.projectUuid}/external-connections/${params.connectionUuid}/content-usage?${query.toString()}`,
                method: 'GET',
                body: undefined,
            }),
    });
};

const refreshFields = async (
    lightdashApi: LightdashApi,
    params: LiveSourceParams,
) => {
    const summary = await lightdashApi<LiveSourceRefreshSummary>({
        url: `/ee/projects/${params.projectUuid}/external-connections/${params.connectionUuid}/refresh-explores`,
        method: 'POST',
        body: undefined,
    });
    const fields = await lightdashApi<LiveSourceFields>({
        url: getFieldsUrl(params),
        method: 'GET',
        body: undefined,
    });
    return { summary, fields };
};

const countOf = (count: number, noun: string) =>
    `${count} ${noun}${count === 1 ? '' : 's'}`;

/** What a Refresh found, in a sentence; null when nothing changed. */
const describeLiveSourceRefresh = (
    summary: LiveSourceRefreshSummary,
): string | null => {
    const fieldCount = (byExplore: Record<string, string[]>) =>
        Object.values(byExplore).reduce((sum, names) => sum + names.length, 0);
    const parts = [
        [summary.addedExplores.length, 'new explore'],
        [summary.removedExplores.length, 'removed explore'],
        [fieldCount(summary.addedFields), 'new field'],
        [fieldCount(summary.removedFields), 'removed field'],
    ] as const;
    const changes = parts
        .filter(([count]) => count > 0)
        .map(([count, noun]) => countOf(count, noun));
    return changes.length > 0 ? changes.join(', ') : null;
};

/** Reads what the integration offers now: new explores and fields, and ones gone. */
export const useRefreshLiveSourceFields = (
    params: LiveSourceParams,
    /** Opens what the Refresh changed, from its toast; without it the toast only counts. */
    onShowChanges?: (summary: LiveSourceRefreshSummary) => void,
) => {
    const lightdashApi = useLightdashApi();
    const applyFields = useApplyFields(params);
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<
        { summary: LiveSourceRefreshSummary; fields: LiveSourceFields },
        ApiError
    >({
        mutationFn: () => refreshFields(lightdashApi, params),
        onSuccess: async ({ summary, fields }) => {
            await applyFields(fields);
            const changes = describeLiveSourceRefresh(summary);
            showToastSuccess({
                title: 'Catalog refreshed',
                subtitle: changes
                    ? `Found ${changes}.`
                    : summary.changes.length > 0
                      ? 'Some columns changed in the catalog.'
                      : 'Nothing changed since the last refresh.',
                action:
                    onShowChanges && summary.changes.length > 0
                        ? {
                              children: 'View changes',
                              onClick: () => onShowChanges(summary),
                          }
                        : undefined,
            });
        },
        onError: ({ error }) => {
            showToastApiError({
                title: 'Failed to refresh the catalog',
                apiError: error,
            });
        },
    });
};
