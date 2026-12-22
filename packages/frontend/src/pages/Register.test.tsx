import { SignupMode } from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../testing/testUtils';
import Register from './Register';

const emailStatus = vi.hoisted(() => ({ isVerified: true }));

vi.mock('../hooks/useEmailVerification', () => ({
    useEmailStatus: () => ({
        data: { isVerified: emailStatus.isVerified },
        isInitialLoading: false,
    }),
}));

const pendingSignup = {
    pendingSignupUuid: '5c9ad3f5-4b2f-4f0a-9d0e-0a8a7f6d2c11',
    email: 'maya@acme.com',
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
};
const createPendingSignup = vi.hoisted(() => vi.fn());
const verifyPendingSignup = vi.hoisted(() => vi.fn());

vi.mock('../hooks/usePendingSignup', () => ({
    useCreatePendingSignup: () => ({
        mutate: createPendingSignup,
        isLoading: false,
    }),
    useVerifyPendingSignup: () => ({
        mutate: verifyPendingSignup,
        isLoading: false,
        isSuccess: false,
    }),
}));

const renderRegister = (
    hasEmailClient: boolean,
    health: {
        signupMode?: SignupMode;
        requiresOrgRegistration?: boolean;
    } = {},
) =>
    renderWithProviders(
        <MemoryRouter initialEntries={['/register']}>
            <Routes>
                <Route path="/register" element={<Register />} />
                <Route path="/verify-email" element={<p>Verify page</p>} />
            </Routes>
        </MemoryRouter>,
        { health: { hasEmailClient, ...health } },
    );

describe('Register', () => {
    beforeEach(() => {
        emailStatus.isVerified = true;
        createPendingSignup.mockReset();
        verifyPendingSignup.mockReset();
    });

    it('renders the classic signup form without an email client', async () => {
        renderRegister(false);

        expect(await screen.findByLabelText(/First name/)).toBeInTheDocument();
        expect(screen.getByLabelText(/Last name/)).toBeInTheDocument();
        expect(screen.getByLabelText(/Password/)).toBeInTheDocument();
    });

    it('renders the email-only signup form with an email client', async () => {
        renderRegister(true);

        expect(await screen.findByLabelText(/Work email/)).toBeInTheDocument();
        expect(screen.queryByLabelText(/First name/)).not.toBeInTheDocument();
        expect(screen.queryByLabelText(/Last name/)).not.toBeInTheDocument();
        expect(screen.queryByLabelText(/Password/)).not.toBeInTheDocument();
    });

    it('asks for the emailed code before any account exists', async () => {
        createPendingSignup.mockImplementation((_email, { onSuccess }) =>
            onSuccess(pendingSignup),
        );
        const user = userEvent.setup();
        renderRegister(true);

        await user.type(
            await screen.findByLabelText(/Work email/),
            pendingSignup.email,
        );
        await user.click(screen.getByRole('button', { name: 'Continue' }));

        expect(createPendingSignup).toHaveBeenCalledWith(
            pendingSignup.email,
            expect.anything(),
        );
        expect(
            await screen.findByText(/We sent a 6-digit code to maya@acme.com/),
        ).toBeInTheDocument();

        await user.click(screen.getAllByRole('textbox')[0]);
        await user.paste('123456');

        expect(verifyPendingSignup).toHaveBeenCalledWith(
            {
                pendingSignupUuid: pendingSignup.pendingSignupUuid,
                passcode: '123456',
            },
            expect.anything(),
        );
    });

    it('returns to the email form to correct a wrong email', async () => {
        createPendingSignup.mockImplementation((_email, { onSuccess }) =>
            onSuccess(pendingSignup),
        );
        const user = userEvent.setup();
        renderRegister(true);

        await user.type(
            await screen.findByLabelText(/Work email/),
            pendingSignup.email,
        );
        await user.click(screen.getByRole('button', { name: 'Continue' }));
        await user.click(
            await screen.findByRole('button', { name: 'Wrong email?' }),
        );

        expect(await screen.findByLabelText(/Work email/)).toBeInTheDocument();
    });

    it('notes that new workspaces are by request when signup is closed', async () => {
        renderRegister(true, { signupMode: SignupMode.CLOSED });

        expect(
            await screen.findByText(/New workspaces are by request/),
        ).toBeInTheDocument();
        expect(screen.getByLabelText(/Work email/)).toBeInTheDocument();
    });

    it('omits the note when signup is open or the first organization is being registered', async () => {
        const { unmount } = renderRegister(true);
        expect(await screen.findByLabelText(/Work email/)).toBeInTheDocument();
        expect(screen.queryByText(/New workspaces are by request/)).toBeNull();
        unmount();

        renderRegister(true, {
            signupMode: SignupMode.CLOSED,
            requiresOrgRegistration: true,
        });
        expect(await screen.findByLabelText(/Work email/)).toBeInTheDocument();
        expect(screen.queryByText(/New workspaces are by request/)).toBeNull();
    });

    it('sends an unverified session to the verify email page', async () => {
        emailStatus.isVerified = false;
        renderRegister(true);

        expect(await screen.findByText('Verify page')).toBeInTheDocument();
        expect(screen.queryByLabelText(/Work email/)).not.toBeInTheDocument();
    });
});
