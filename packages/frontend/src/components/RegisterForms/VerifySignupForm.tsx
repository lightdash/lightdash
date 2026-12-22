import { type LightdashUser, type PendingSignup } from '@lightdash/common';
import { isNotEmpty, useForm } from '@mantine/form';
import { useRef, type FC } from 'react';
import { useVerifyPendingSignup } from '../../hooks/usePendingSignup';
import { useAuthPanel } from '../common/AuthLayout/AuthPanelContext';
import VerifyEmailCodeForm from './VerifyEmailCodeForm';

type Props = {
    pendingSignup: PendingSignup;
    isResending: boolean;
    onResend: () => void;
    onVerified: (user: LightdashUser) => void;
};

// Verifies a sign-up that has no user or session yet.
const VerifySignupForm: FC<Props> = ({
    pendingSignup,
    isResending,
    onResend,
    onVerified,
}) => {
    const {
        mutate: verify,
        isLoading: isVerifying,
        isSuccess: isVerified,
    } = useVerifyPendingSignup();
    const form = useForm<{ code: string }>({
        initialValues: { code: '' },
        clearInputErrorOnChange: false,
        validate: { code: isNotEmpty('This field is required.') },
    });
    const { startChecking, flashError } = useAuthPanel();
    const submitInFlightRef = useRef(false);
    const submitCode = (code: string) => {
        if (submitInFlightRef.current || isVerifying) {
            return;
        }
        submitInFlightRef.current = true;
        startChecking();
        verify(
            {
                pendingSignupUuid: pendingSignup.pendingSignupUuid,
                passcode: code,
            },
            {
                onSuccess: onVerified,
                onError: ({ error }) => {
                    flashError();
                    form.setFieldValue('code', '');
                    form.setFieldError('code', error.message);
                },
                onSettled: () => {
                    submitInFlightRef.current = false;
                },
            },
        );
    };

    return (
        <VerifyEmailCodeForm
            form={form}
            onSubmitCode={submitCode}
            onResend={onResend}
            expirationTime={new Date(pendingSignup.expiresAt)}
            isDisabled={isVerifying || isVerified || isResending}
            isMaxAttempts={false}
            isVerified={isVerified}
            isVerifying={isVerifying || isVerified}
        />
    );
};

export default VerifySignupForm;
