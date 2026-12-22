import { type LightdashUser } from '@lightdash/common';
import { Anchor, Button, PinInput, Stack, Text } from '@mantine/core';
import { isNotEmpty, useForm } from '@mantine/form';
import { useCallback, useEffect, useRef, type FC } from 'react';
import useToaster from '../../../hooks/toaster/useToaster';
import useApp from '../../../providers/App/useApp';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import {
    useEmailOtpRequestMutation,
    useEmailOtpVerifyMutation,
} from '../hooks/useLogin';

const LoginWithEmailOtp: FC<{
    email: string;
    disabled?: boolean;
    onSuccess: (user: LightdashUser) => void;
}> = ({ email, disabled, onSuccess }) => {
    const { showToastApiError, showToastInfo } = useToaster();
    const { track } = useTracking();
    const { health } = useApp();

    const form = useForm<{ passcode: string }>({
        initialValues: { passcode: '' },
        validate: { passcode: isNotEmpty('This field is required.') },
    });

    const { mutate: requestCode, isLoading: isRequesting } =
        useEmailOtpRequestMutation(health.data?.auth.recaptchaSiteKey);

    const requestCodeForEmail = useCallback(
        (onRequestSuccess?: () => void) => {
            requestCode(email, {
                onSuccess: onRequestSuccess,
                onError: ({ error }) =>
                    showToastApiError({
                        title: `Failed to send a code to ${email}`,
                        apiError: error,
                    }),
            });
        },
        [requestCode, email, showToastApiError],
    );

    const requestedRef = useRef(false);
    useEffect(() => {
        if (requestedRef.current) return;
        requestedRef.current = true;
        requestCodeForEmail();
    }, [requestCodeForEmail]);

    const {
        mutate: verifyCode,
        isLoading: isVerifying,
        error: verifyError,
    } = useEmailOtpVerifyMutation({
        onSuccess,
        onError: () => {
            form.reset();
        },
    });

    const submitInFlightRef = useRef(false);
    const submitCode = useCallback(
        (passcode: string) => {
            if (
                passcode.length !== 6 ||
                submitInFlightRef.current ||
                isVerifying
            ) {
                return;
            }
            submitInFlightRef.current = true;
            verifyCode(
                { email, passcode },
                {
                    onSettled: () => {
                        submitInFlightRef.current = false;
                    },
                },
            );
        },
        [email, isVerifying, verifyCode],
    );

    const errorMessage = verifyError?.error?.message;

    return (
        <Stack gap="md">
            {/* Not "we've sent": a request over the limit sends nothing */}
            <Text fz="sm">
                Enter the 6-digit code from the email to{' '}
                <Text span fw={500} fz="sm">
                    {email}
                </Text>
                . You can request one code a minute, up to 5 an hour.
            </Text>
            <Stack gap="xs" align="center">
                <PinInput
                    aria-label="One-time password"
                    name="passcode"
                    length={6}
                    oneTimeCode
                    autoFocus
                    disabled={isVerifying || disabled}
                    {...form.getInputProps('passcode')}
                    onComplete={submitCode}
                    data-testid="pin-input"
                />
                {errorMessage && (
                    <Text ta="center" c="red.7" fz="sm">
                        {errorMessage.toString()}
                    </Text>
                )}
            </Stack>
            <Button
                fullWidth
                loading={isVerifying}
                disabled={disabled}
                onClick={() => submitCode(form.values.passcode)}
                data-cy="signin-button"
            >
                Sign in
            </Button>
            <Anchor
                fz="sm"
                mx="auto"
                component="button"
                type="button"
                disabled={isRequesting}
                onClick={() => {
                    track({
                        name: EventName.OTP_RESEND_CLICKED,
                        properties: { purpose: 'login' },
                    });
                    form.reset();
                    requestCodeForEmail(() => {
                        showToastInfo({
                            title: 'New code requested',
                            subtitle: `If no email reaches ${email} wait a minute before trying again. You can request up to 5 codes an hour`,
                        });
                    });
                }}
            >
                Resend code
            </Anchor>
        </Stack>
    );
};

export default LoginWithEmailOtp;
