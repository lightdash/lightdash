import { useForm } from '@mantine/form';
import { fireEvent, screen } from '@testing-library/react';
import { type FC } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { type LoginParams } from '../hooks/useLogin';
import { LoginForm } from './LoginLanding';

vi.mock('./LoginWithEmailOtp', () => ({
    default: () => <div>code form</div>,
}));

const LoginStageHarness: FC<{
    availability: { email: boolean; emailOtp: boolean };
    needsVerification?: boolean;
    onRetryVerification?: () => void;
}> = ({ availability, needsVerification, onRetryVerification }) => {
    const form = useForm<LoginParams>({
        initialValues: { email: 'user@example.com', password: '' },
    });

    return (
        <MemoryRouter>
            <LoginForm
                alternativeLoginIntent={undefined}
                lastUsedSsoProvider={undefined}
                loginHint={undefined}
                preCheckEmail="user@example.com"
                availability={availability}
                form={form}
                formStatus="idle"
                formStage="login"
                mobileLoginIntent={undefined}
                needsVerification={needsVerification}
                onClearEmail={() => {}}
                onEmailOtpSuccess={() => {}}
                onRetryVerification={onRetryVerification}
                onSubmit={() => {}}
                redirectUrl="/"
                signupPath={null}
                signupUrl="/register"
                ssoOptions={[]}
            />
        </MemoryRouter>
    );
};

const LoginFormHarness: FC = () => {
    const form = useForm<LoginParams>({
        initialValues: { email: '', password: '' },
    });

    return (
        <LoginForm
            alternativeLoginIntent={undefined}
            lastUsedSsoProvider={undefined}
            loginHint={undefined}
            preCheckEmail={undefined}
            availability={{ email: true, emailOtp: false }}
            form={form}
            formStatus="idle"
            formStage="precheck"
            mobileLoginIntent="local"
            onClearEmail={() => {}}
            onEmailOtpSuccess={() => {}}
            onSubmit={() => {}}
            redirectUrl="/"
            signupPath={null}
            signupUrl="/register"
            ssoOptions={[]}
        />
    );
};

describe('LoginForm work email input', () => {
    it('does not let iOS auto-capitalise, autocorrect, or spellcheck the address', () => {
        renderWithProviders(<LoginFormHarness />);

        const emailInput = screen.getByRole('textbox', {
            name: /work email/i,
        });

        expect(emailInput).toHaveAttribute('type', 'email');
        expect(emailInput).toHaveAttribute('inputmode', 'email');
        expect(emailInput).toHaveAttribute('autocapitalize', 'none');
        expect(emailInput).toHaveAttribute('autocorrect', 'off');
        expect(emailInput).toHaveAttribute('spellcheck', 'false');
    });
});

describe('LoginForm with a password and a code on offer', () => {
    it('shows the password first and asks for a code only on request', () => {
        renderWithProviders(
            <LoginStageHarness
                availability={{ email: true, emailOtp: true }}
            />,
        );

        expect(
            screen.getByPlaceholderText('Your password'),
        ).toBeInTheDocument();
        expect(screen.queryByText('code form')).not.toBeInTheDocument();

        fireEvent.click(
            screen.getByRole('button', { name: 'Email me a sign-in code' }),
        );

        expect(screen.getByText('code form')).toBeInTheDocument();
        expect(
            screen.queryByPlaceholderText('Your password'),
        ).not.toBeInTheDocument();
    });

    it('goes straight to the code when there is no password option', () => {
        renderWithProviders(
            <LoginStageHarness
                availability={{ email: false, emailOtp: true }}
            />,
        );

        expect(screen.getByText('code form')).toBeInTheDocument();
    });

    it('offers no code when only the password is available', () => {
        renderWithProviders(
            <LoginStageHarness
                availability={{ email: true, emailOtp: false }}
            />,
        );

        expect(
            screen.queryByRole('button', { name: 'Email me a sign-in code' }),
        ).not.toBeInTheDocument();
    });
});

describe('LoginForm when the browser check did not pass', () => {
    it('lets the person check again', () => {
        const onRetryVerification = vi.fn();
        renderWithProviders(
            <LoginStageHarness
                availability={{ email: true, emailOtp: true }}
                needsVerification
                onRetryVerification={onRetryVerification}
            />,
        );

        expect(
            screen.getByText('Some sign-in options may be missing'),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }));

        expect(onRetryVerification).toHaveBeenCalledOnce();
    });

    it('shows no notice when the check passed', () => {
        renderWithProviders(
            <LoginStageHarness
                availability={{ email: true, emailOtp: false }}
            />,
        );

        expect(
            screen.queryByText('Some sign-in options may be missing'),
        ).not.toBeInTheDocument();
    });
});
