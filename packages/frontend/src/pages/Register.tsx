import {
    OpenIdIdentityIssuerType,
    SignupMode,
    type ApiError,
    type CreateEmailOnlyUserArgs,
    type CreateUserArgs,
    type HealthState,
    type LightdashUser,
    type PendingSignup,
} from '@lightdash/common';
import { Anchor, Divider, Stack, Text } from '@mantine/core';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState, type FC } from 'react';
import { Navigate, useLocation } from 'react-router';
import { type LightdashApi } from '../api';
import AuthLayout from '../components/common/AuthLayout';
import { ThirdPartySignInButton } from '../components/common/ThirdPartySignInButton';
import { useTrackOnboardingScreen } from '../components/common/useTrackOnboardingScreen';
import PageSpinner from '../components/PageSpinner';
import CreateEmailOnlyUserForm from '../components/RegisterForms/CreateEmailOnlyUserForm';
import CreateUserForm from '../components/RegisterForms/CreateUserForm';
import VerifySignupForm from '../components/RegisterForms/VerifySignupForm';
import useToaster from '../hooks/toaster/useToaster';
import { useEmailStatus } from '../hooks/useEmailVerification';
import { useFlashMessages } from '../hooks/useFlashMessages';
import { useCreatePendingSignup } from '../hooks/usePendingSignup';
import useApp from '../providers/App/useApp';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import useTracking from '../providers/Tracking/useTracking';
import { EventName } from '../types/Events';
import { getRecaptchaToken } from '../utils/recaptcha';
import { sanitizeRedirectUrl } from '../utils/redirectUrl';

const registerQuery = async (
    lightdashApi: LightdashApi,
    data: CreateUserArgs,
) =>
    lightdashApi<LightdashUser>({
        url: `/user`,
        method: 'POST',
        body: JSON.stringify(data),
        sensitive: true,
    });

const isAnySsoEnabled = (auth: HealthState['auth'] | undefined) =>
    !!auth &&
    (auth.google.enabled ||
        auth.okta.enabled ||
        auth.oneLogin.enabled ||
        auth.azuread.enabled ||
        auth.oidc.enabled);

const RegisterTermsFooter: FC = () => (
    <Text c="dimmed" ta="center" fz="xs">
        By continuing, you agree to our{' '}
        <Anchor
            href="https://www.lightdash.com/terms-of-service"
            target="_blank"
            inherit
        >
            Terms of Service
        </Anchor>{' '}
        and{' '}
        <Anchor
            href="https://www.lightdash.com/privacy-policy"
            target="_blank"
            inherit
        >
            Privacy Policy
        </Anchor>
        .
    </Text>
);

const Register: FC = () => {
    const lightdashApi = useLightdashApi();
    const location = useLocation();
    const { health } = useApp();
    const recaptchaSiteKey = health.data?.auth.recaptchaSiteKey;
    const emailStatus = useEmailStatus(
        !!health.data?.isAuthenticated && !!health.data?.hasEmailClient,
    );
    const { showToastError, showToastApiError } = useToaster();
    const flashMessages = useFlashMessages();

    useEffect(() => {
        if (flashMessages.data?.error) {
            showToastError({
                title: 'Failed to authenticate',
                subtitle: flashMessages.data.error.join('\n'),
            });
        }
    }, [flashMessages.data, showToastError]);
    const allowPasswordAuthentication =
        !health.data?.auth.disablePasswordAuthentication;
    const { identify, track } = useTracking();
    const redirectUrl = sanitizeRedirectUrl(
        location.state?.from
            ? `${location.state.from.pathname}${location.state.from.search}`
            : undefined,
    );
    const onUserCreated = (data: LightdashUser) => {
        identify({ id: data.userUuid });
        window.location.href = redirectUrl;
    };
    const { isLoading, mutate, isSuccess } = useMutation<
        LightdashUser,
        ApiError,
        CreateUserArgs
    >(
        async (data) =>
            registerQuery(lightdashApi, {
                ...data,
                recaptchaToken: recaptchaSiteKey
                    ? await getRecaptchaToken(
                          recaptchaSiteKey,
                          'signup_password',
                      )
                    : undefined,
            }),
        {
            mutationKey: ['login'],
            onSuccess: onUserCreated,
            onError: ({ error }) => {
                showToastApiError({
                    title: `Failed to create user`,
                    apiError: error,
                });
            },
        },
    );
    // With an email server the account is only created once the email is
    // verified, so the sign-up lives here until then.
    const [pendingSignup, setPendingSignup] = useState<PendingSignup | null>(
        null,
    );
    const { mutate: createPendingSignup, isLoading: isSendingCode } =
        useCreatePendingSignup(recaptchaSiteKey);
    const sendCode = (email: string) =>
        createPendingSignup(email, {
            onSuccess: setPendingSignup,
            onError: ({ error }) => {
                showToastApiError({
                    title: `Failed to send a code to ${email}`,
                    apiError: error,
                });
            },
        });
    useTrackOnboardingScreen(pendingSignup ? 'verify_email' : null);

    if (health.isInitialLoading || emailStatus.isInitialLoading) {
        return <PageSpinner />;
    }

    if (
        health.data?.isAuthenticated &&
        health.data.hasEmailClient &&
        emailStatus.data &&
        !emailStatus.data.isVerified
    ) {
        return <Navigate to="/verify-email" replace />;
    }

    if (pendingSignup) {
        return (
            <AuthLayout
                pageTitle="Verify your email"
                title="Check your inbox"
                subtitle={
                    <>
                        We sent a 6-digit code to {pendingSignup.email}.{' '}
                        <Anchor
                            component="button"
                            type="button"
                            inherit
                            onClick={() => setPendingSignup(null)}
                        >
                            Wrong email?
                        </Anchor>
                    </>
                }
                withCustomerLogos
            >
                <VerifySignupForm
                    key={pendingSignup.pendingSignupUuid}
                    pendingSignup={pendingSignup}
                    isResending={isSendingCode}
                    onResend={() => {
                        track({
                            name: EventName.OTP_RESEND_CLICKED,
                            properties: { purpose: 'signup_verification' },
                        });
                        sendCode(pendingSignup.email);
                    }}
                    onVerified={onUserCreated}
                />
            </AuthLayout>
        );
    }

    const isEmailOnlySignup = !!health.data?.hasEmailClient;

    const ssoLogins = isAnySsoEnabled(health.data?.auth) && (
        <Stack>
            {Object.values(OpenIdIdentityIssuerType).map((providerName) => (
                <ThirdPartySignInButton
                    key={providerName}
                    providerName={providerName}
                    intent="continue"
                    redirect={redirectUrl}
                />
            ))}
        </Stack>
    );
    const passwordLogin =
        allowPasswordAuthentication &&
        (isEmailOnlySignup ? (
            <CreateEmailOnlyUserForm
                isLoading={isSendingCode}
                onSubmit={(data: CreateEmailOnlyUserArgs) => {
                    track({
                        name: EventName.SIGNUP_FORM_SUBMITTED,
                        properties: {
                            variant: 'email_only',
                            onboardingFlow: 'new',
                        },
                    });
                    sendCode(data.email);
                }}
            />
        ) : (
            <CreateUserForm
                isLoading={isLoading || isSuccess}
                onSubmit={(data: CreateUserArgs) => {
                    track({
                        name: EventName.SIGNUP_FORM_SUBMITTED,
                        properties: {
                            variant: 'password',
                            onboardingFlow: 'new',
                        },
                    });
                    mutate(data);
                }}
            />
        ));
    const logins = (
        <>
            {ssoLogins}
            {ssoLogins && passwordLogin && (
                <Divider
                    labelPosition="center"
                    label={
                        <Text c="dimmed" size="sm" fw={500}>
                            or
                        </Text>
                    }
                />
            )}
            {passwordLogin}
        </>
    );
    const showClosedSignupNote =
        health.data?.signupMode === SignupMode.CLOSED &&
        !health.data.requiresOrgRegistration;
    return (
        <AuthLayout
            pageTitle="Register"
            title="Create an account"
            subtitle="Start building analytics in minutes."
            withCustomerLogos
            footer={<RegisterTermsFooter />}
        >
            {showClosedSignupNote && (
                <Text c="dimmed" fz="sm">
                    New workspaces are by request. If your company already has
                    one, sign up with your work email to join it.
                </Text>
            )}
            {logins}
        </AuthLayout>
    );
};

export default Register;
