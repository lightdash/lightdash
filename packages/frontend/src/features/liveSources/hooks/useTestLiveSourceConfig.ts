import {
    type ApiError,
    type CreateLiveSource,
    type ExternalConnectionMethod,
    type ExternalConnectionTestResponse,
} from '@lightdash/common';
import { useMutation } from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

type TestConfigParams = {
    projectUuid: string;
    config: CreateLiveSource;
    method?: ExternalConnectionMethod;
    path: string;
    query?: Record<string, string>;
    body?: unknown;
};

/** Tests an unsaved live source, including its plaintext secret, before it is added. */
const testLiveSourceConfig = async (
    lightdashApi: LightdashApi,
    { projectUuid, ...body }: TestConfigParams,
): Promise<ExternalConnectionTestResponse> =>
    lightdashApi<ExternalConnectionTestResponse>({
        method: 'POST',
        url: `/ee/projects/${projectUuid}/live-sources/test-config`,
        body: JSON.stringify(body),
        sensitive: true,
    });

/** `showErrorToast: false` when the caller shows the error itself. */
export const useTestLiveSourceConfig = ({ showErrorToast = true } = {}) => {
    const lightdashApi = useLightdashApi();
    const { showToastApiError } = useToaster();
    return useMutation<
        ExternalConnectionTestResponse,
        ApiError,
        TestConfigParams
    >({
        mutationFn: (args: TestConfigParams) =>
            testLiveSourceConfig(lightdashApi, args),
        onError: ({ error }) => {
            if (!showErrorToast) return;
            showToastApiError({
                title: 'Test request failed',
                apiError: error,
            });
        },
    });
};
