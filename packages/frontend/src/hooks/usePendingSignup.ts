import {
    type ApiError,
    type CreateEmailOnlyUserArgs,
    type LightdashUser,
    type PendingSignup,
} from '@lightdash/common';
import { useMutation } from '@tanstack/react-query';
import { type LightdashApi } from '../api';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import { getRecaptchaToken } from '../utils/recaptcha';

const createPendingSignupQuery = async (
    lightdashApi: LightdashApi,
    data: CreateEmailOnlyUserArgs,
) =>
    lightdashApi<PendingSignup>({
        url: `/user/signup`,
        method: 'POST',
        body: JSON.stringify(data),
    });

// Emails a one-time passcode; the user is only created once it is verified.
export const useCreatePendingSignup = (recaptchaSiteKey?: string) => {
    const lightdashApi = useLightdashApi();
    return useMutation<PendingSignup, ApiError, string>(
        async (email) =>
            createPendingSignupQuery(lightdashApi, {
                email,
                recaptchaToken: recaptchaSiteKey
                    ? await getRecaptchaToken(
                          recaptchaSiteKey,
                          'signup_email_otp_request',
                      )
                    : undefined,
            }),
        { mutationKey: ['create_pending_signup'] },
    );
};

type VerifyPendingSignupParams = {
    pendingSignupUuid: string;
    passcode: string;
};

const verifyPendingSignupQuery = async (
    lightdashApi: LightdashApi,
    { pendingSignupUuid, passcode }: VerifyPendingSignupParams,
) =>
    lightdashApi<LightdashUser>({
        url: `/user/signup/${pendingSignupUuid}/verify`,
        method: 'POST',
        body: JSON.stringify({ passcode }),
    });

export const useVerifyPendingSignup = () => {
    const lightdashApi = useLightdashApi();
    return useMutation<LightdashUser, ApiError, VerifyPendingSignupParams>(
        (params) => verifyPendingSignupQuery(lightdashApi, params),
        { mutationKey: ['verify_pending_signup'] },
    );
};
