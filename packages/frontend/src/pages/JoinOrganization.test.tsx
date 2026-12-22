import { SignupMode, type UserAllowedOrganization } from '@lightdash/common';
import { screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../testing/testUtils';
import JoinOrganization from './JoinOrganization';

const createOrg = vi.hoisted(() => vi.fn());
const deleteUser = vi.hoisted(() => vi.fn());
const allowedOrgs = vi.hoisted(() => ({
    current: [] as UserAllowedOrganization[],
}));

vi.mock('../hooks/organization/useOrganizationCreateMutation', () => ({
    useOrganizationCreateMutation: () => ({
        mutate: createOrg,
        isLoading: false,
        isSuccess: false,
        error: null,
    }),
}));

vi.mock('../hooks/user/useAllowedOrganizations', () => ({
    default: () => ({
        isInitialLoading: false,
        data: allowedOrgs.current,
    }),
}));

vi.mock('../hooks/user/useJoinOrganizationMutation', () => ({
    useJoinOrganizationMutation: () => ({
        mutate: vi.fn(),
        isLoading: false,
        isSuccess: false,
    }),
}));

vi.mock('../hooks/user/useUserDeleteMutation', () => ({
    useDeleteUserMutation: () => ({ mutate: deleteUser }),
}));

const acme: UserAllowedOrganization = {
    organizationUuid: '3f2b8c0e-7d41-4c55-9a53-1d2c4b6a8e90',
    name: 'Acme',
    membersCount: 4,
};

const renderPage = (
    signupMode: SignupMode,
    organizationUuid: string | undefined = undefined,
    requiresOrgRegistration: boolean = false,
) =>
    renderWithProviders(
        <MemoryRouter initialEntries={['/join-organization']}>
            <JoinOrganization />
        </MemoryRouter>,
        {
            health: { signupMode, requiresOrgRegistration },
            user: { organizationUuid },
        },
    );

describe('JoinOrganization', () => {
    beforeEach(() => {
        createOrg.mockReset();
        deleteUser.mockReset();
        allowedOrgs.current = [];
    });

    it('closed with no allowed organizations: does not create an organization and shows the empty state', async () => {
        renderPage(SignupMode.CLOSED);

        expect(
            await screen.findByText('No workspace to join'),
        ).toBeInTheDocument();
        expect(
            screen.getByText(
                "New workspaces are by request. Ask an admin of your company's workspace for an invite.",
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Cancel registration' }),
        ).toBeInTheDocument();
        expect(screen.queryByText('Create a new workspace')).toBeNull();
        expect(createOrg).not.toHaveBeenCalled();
    });

    it('closed with an allowed organization: lists it and hides "Create a new workspace"', async () => {
        allowedOrgs.current = [acme];
        renderPage(SignupMode.CLOSED);

        expect(await screen.findByText('Acme')).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Join' }),
        ).toBeInTheDocument();
        expect(screen.queryByText('Create a new workspace')).toBeNull();
        expect(createOrg).not.toHaveBeenCalled();
    });

    it('open with no allowed organizations: creates an organization', async () => {
        renderPage(SignupMode.OPEN);

        await waitFor(() =>
            expect(createOrg).toHaveBeenCalledWith({ name: '' }),
        );
        expect(screen.queryByText('No workspace to join')).toBeNull();
    });

    it('closed on an instance with no organization yet: creates the first organization', async () => {
        renderPage(SignupMode.CLOSED, undefined, true);

        await waitFor(() =>
            expect(createOrg).toHaveBeenCalledWith({ name: '' }),
        );
        expect(screen.queryByText('No workspace to join')).toBeNull();
    });

    it('closed, user already in an organization, nothing to join: no empty state, no create link, no organization created', async () => {
        renderPage(SignupMode.CLOSED, '172a2270-000f-42be-9c68-c4752c23ae51');

        expect(
            await screen.findByText('Join a workspace', { selector: 'h2' }),
        ).toBeInTheDocument();
        expect(screen.queryByText('No workspace to join')).toBeNull();
        expect(
            screen.queryByRole('button', { name: 'Cancel registration' }),
        ).toBeNull();
        expect(screen.queryByText('Create a new workspace')).toBeNull();
        expect(createOrg).not.toHaveBeenCalled();
    });
});
