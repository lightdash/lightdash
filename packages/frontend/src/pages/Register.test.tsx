import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
// oxlint-disable-next-line vitest-js/no-mocks-import -- Shared test fixture, not an auto-mocked module.
import mockHealthResponse from '../testing/__mocks__/api/healthResponse.mock';
import { renderWithProviders } from '../testing/testUtils';
import Register from './Register';

const emailStatus = vi.hoisted(() => ({ isVerified: true }));

vi.mock('../hooks/useEmailVerification', () => ({
    useEmailStatus: () => ({
        data: { isVerified: emailStatus.isVerified },
        isInitialLoading: false,
    }),
}));

const renderRegister = (
    hasEmailClient: boolean,
    requireWorkEmailSignup = false,
) =>
    renderWithProviders(
        <MemoryRouter initialEntries={['/register']}>
            <Routes>
                <Route path="/register" element={<Register />} />
                <Route path="/verify-email" element={<p>Verify page</p>} />
            </Routes>
        </MemoryRouter>,
        {
            health: {
                hasEmailClient,
                auth: {
                    ...mockHealthResponse().auth,
                    requireWorkEmailSignup,
                },
            },
        },
    );

describe('Register', () => {
    beforeEach(() => {
        emailStatus.isVerified = true;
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

    it('sends an unverified session to the verify email page', async () => {
        emailStatus.isVerified = false;
        renderRegister(true);

        expect(await screen.findByText('Verify page')).toBeInTheDocument();
        expect(screen.queryByLabelText(/Work email/)).not.toBeInTheDocument();
    });

    it('refuses a personal email where a work email is required', async () => {
        renderRegister(true, true);

        await userEvent.type(
            await screen.findByLabelText(/Work email/),
            'maya@gmail.com',
        );
        await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

        expect(
            await screen.findByText(/Please use your work email/),
        ).toBeVisible();
    });

    it('asks for a work email on the classic form where one is required', async () => {
        renderRegister(false, true);

        expect(await screen.findByLabelText(/Work email/)).toBeInTheDocument();
    });

    it('takes a personal email where a work email is not required', async () => {
        renderRegister(true);

        await userEvent.type(
            await screen.findByLabelText(/Work email/),
            'maya@gmail.com',
        );
        await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

        expect(
            screen.queryByText(/Please use your work email/),
        ).not.toBeInTheDocument();
    });
});
