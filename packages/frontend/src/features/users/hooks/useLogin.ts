import {
    InvalidUser,
    type ApiError,
    type ApiLoginEmailOtpRequest,
    type LightdashUser,
    type LoginOptions,
    type MobileLoginIntent,
} from '@lightdash/common';
import {
    useMutation,
    useQuery,
    type UseQueryOptions,
} from '@tanstack/react-query';
import { type LightdashApi } from '../../../api';
import useToaster from '../../../hooks/toaster/useToaster';
import useQueryError from '../../../hooks/useQueryError';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import { getRecaptchaToken } from '../../../utils/recaptcha';

export type LoginParams = { email: string; password: string };

// Without a token the server answers from the email's domain only, so a
// CAPTCHA that fails to load must not stop the sign-in page
const getLoginOptionsRecaptchaToken = async (
    recaptchaSiteKey: string,
): Promise<string | undefined> => {
    try {
        return await getRecaptchaToken(recaptchaSiteKey, 'login_options');
    } catch {
        return undefined;
    }
};

const fetchLoginOptions = async (
    lightdashApi: LightdashApi,
    email?: string,
    mobileLoginIntent?: MobileLoginIntent,
    recaptchaSiteKey?: string,
) => {
    const queryParams = new URLSearchParams();
    if (email) {
        queryParams.set('email', email);
    }
    if (mobileLoginIntent) {
        queryParams.set('mobile_login_intent', mobileLoginIntent);
    }
    const query = queryParams.toString();
    const recaptchaToken =
        email && recaptchaSiteKey
            ? await getLoginOptionsRecaptchaToken(recaptchaSiteKey)
            : undefined;

    return lightdashApi<LoginOptions>({
        url: `/user/login-options${query ? `?${query}` : ''}`,
        method: 'GET',
        body: undefined,
        headers: recaptchaToken
            ? { 'X-Recaptcha-Token': recaptchaToken }
            : undefined,
    });
};

export const useFetchLoginOptions = ({
    email,
    mobileLoginIntent,
    recaptchaSiteKey,
    useQueryOptions,
}: {
    email?: string;
    mobileLoginIntent?: MobileLoginIntent;
    recaptchaSiteKey?: string;
    useQueryOptions?: UseQueryOptions<LoginOptions, ApiError>;
}) => {
    const lightdashApi = useLightdashApi();
    const setErrorResponse = useQueryError();
    const { showToastError } = useToaster();

    return useQuery<LoginOptions, ApiError>({
        queryKey: ['loginOptions', email, mobileLoginIntent],
        queryFn: () =>
            fetchLoginOptions(
                lightdashApi,
                email,
                mobileLoginIntent,
                recaptchaSiteKey,
            ),
        retry: false,
        onError: (result) => {
            setErrorResponse(result);
            if (
                result.error.name === InvalidUser.name &&
                window.location.pathname === '/login'
            ) {
                showToastError({
                    title: 'Your login has expired',
                    subtitle: 'Please log in again to continue.',
                });
            }
        },
        ...useQueryOptions,
    });
};

const loginQuery = async (
    lightdashApi: LightdashApi,
    data: LoginParams & { recaptchaToken?: string },
) =>
    lightdashApi<LightdashUser>({
        url: `/login`,
        method: 'POST',
        body: JSON.stringify(data),
        sensitive: true,
    });

export const useLoginWithEmailMutation = ({
    onSuccess,
    onError,
    recaptchaSiteKey,
}: {
    onSuccess: (user: LightdashUser) => void;
    onError: (error: ApiError) => void;
    recaptchaSiteKey?: string;
}) => {
    const lightdashApi = useLightdashApi();
    return useMutation<LightdashUser, ApiError, LoginParams>(
        async (data) =>
            loginQuery(lightdashApi, {
                ...data,
                recaptchaToken: recaptchaSiteKey
                    ? await getRecaptchaToken(
                          recaptchaSiteKey,
                          'password_login',
                      )
                    : undefined,
            }),
        {
            mutationKey: ['login'],
            onSuccess: onSuccess,
            onError: onError,
        },
    );
};

const emailOtpRequestQuery = async (
    lightdashApi: LightdashApi,
    data: ApiLoginEmailOtpRequest,
) =>
    lightdashApi<null>({
        url: `/user/login-email-otp`,
        method: 'POST',
        body: JSON.stringify(data),
    });

export const useEmailOtpRequestMutation = (recaptchaSiteKey?: string) => {
    const lightdashApi = useLightdashApi();
    return useMutation<null, ApiError, string>(
        async (email) =>
            emailOtpRequestQuery(lightdashApi, {
                email,
                recaptchaToken: recaptchaSiteKey
                    ? await getRecaptchaToken(
                          recaptchaSiteKey,
                          'login_email_otp_request',
                      )
                    : undefined,
            }),
        {
            mutationKey: ['login-email-otp-request'],
        },
    );
};

export type EmailOtpVerifyParams = { email: string; passcode: string };

const emailOtpVerifyQuery = async (
    lightdashApi: LightdashApi,
    data: EmailOtpVerifyParams,
) =>
    lightdashApi<LightdashUser>({
        url: `/user/login-email-otp/verify`,
        method: 'POST',
        body: JSON.stringify(data),
    });

export const useEmailOtpVerifyMutation = ({
    onSuccess,
    onError,
}: {
    onSuccess: (user: LightdashUser) => void;
    onError: (error: ApiError) => void;
}) => {
    const lightdashApi = useLightdashApi();
    return useMutation<LightdashUser, ApiError, EmailOtpVerifyParams>(
        (data: EmailOtpVerifyParams) => emailOtpVerifyQuery(lightdashApi, data),
        {
            mutationKey: ['login-email-otp-verify'],
            onSuccess,
            onError,
        },
    );
};
