import {
    type ApiError,
    type ApiTestExternalConnectionRequest,
    type ExternalConnectionTestResponse,
} from '@lightdash/common';
import { useMutation } from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

type TestLiveSourceParams = {
    projectUuid: string;
    connectionUuid: string;
} & ApiTestExternalConnectionRequest;

const testLiveSource = async (
    lightdashApi: LightdashApi,
    { projectUuid, connectionUuid, ...body }: TestLiveSourceParams,
): Promise<ExternalConnectionTestResponse> =>
    lightdashApi<ExternalConnectionTestResponse>({
        method: 'POST',
        url: `/ee/projects/${projectUuid}/live-sources/${connectionUuid}/test`,
        body: JSON.stringify(body),
        sensitive: true,
    });

/** `showErrorToast: false` when the caller shows the error itself. */
export const useTestLiveSource = ({ showErrorToast = true } = {}) => {
    const lightdashApi = useLightdashApi();
    const { showToastApiError } = useToaster();
    return useMutation<
        ExternalConnectionTestResponse,
        ApiError,
        TestLiveSourceParams
    >({
        mutationFn: (args: TestLiveSourceParams) =>
            testLiveSource(lightdashApi, args),
        onError: ({ error }) => {
            if (!showErrorToast) return;
            showToastApiError({
                title: 'Test request failed',
                apiError: error,
            });
        },
    });
};
