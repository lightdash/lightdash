import { Badge } from '@mantine/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import nock from 'nock';
import { expect, it, vi } from 'vitest';
import { BASE_API_URL } from '../../../api';
import { renderWithProviders } from '../../../testing/testUtils';
import { ProjectsHoverCard } from './ProjectsHoverCard';
import { ServiceAccountsTable } from './ServiceAccountsTable';

vi.mock('../customRoles/useCustomRoles', () => ({
    useCustomRoles: () => ({ listRoles: { data: [] } }),
}));

const renderAccounts = () => {
    nock(BASE_API_URL)
        .get('/api/v1/org/groups')
        .query({ includeMembers: '1', sortBy: 'name', sortDirection: 'asc' })
        .reply(200, {
            status: 'ok',
            results: {
                data: ['Finance', 'Reports'].map((name) => ({
                    uuid: name,
                    name,
                    members: [],
                    memberUuids: ['person', 'job'],
                })),
            },
        });
    renderWithProviders(
        <ServiceAccountsTable
            accounts={['job', 'other'].map((userUuid) => ({
                uuid: `account-${userUuid}`,
                userUuid,
                description: userUuid,
                slug: `slug-${userUuid}`,
                organizationUuid: 'org',
                createdByUserUuid: null,
                createdBy: null,
                createdAt: new Date(),
                expiresAt: null,
                lastUsedAt: null,
                rotatedAt: null,
                scopes: [],
                roleUuid: null,
                projectAccessCount: 0,
            }))}
            isLoading={false}
            isDeleting={false}
            onDelete={vi.fn()}
        />,
    );
};

it('copies the slug from the selected account menu', async () => {
    const user = userEvent.setup();
    renderAccounts();
    await screen.findByText('2 groups');
    const row = screen.getByRole('row', { name: /other/ });
    await user.click(within(row).getByRole('button', { name: '' }));
    const copySlug = await screen.findByRole('menuitem', { name: 'Copy slug' });
    expect(
        screen.getByRole('menuitem', { name: 'Copy user UUID' })
            .nextElementSibling,
    ).toBe(copySlug);
    await user.click(copySlug);
    expect(await navigator.clipboard.readText()).toBe('slug-other');
    expect(
        screen.queryByRole('columnheader', { name: 'Slug' }),
    ).not.toBeInTheDocument();
});

it('lists groups for the backing user and hides empty memberships', async () => {
    const user = userEvent.setup();
    renderAccounts();
    const badge = await screen.findByText('2 groups');
    expect(screen.queryByText('0 groups')).not.toBeInTheDocument();
    await user.hover(badge);
    expect(
        await screen.findByText('User attributes from groups'),
    ).toBeVisible();
    expect(screen.getByText('Finance')).toBeVisible();
    expect(screen.getByText('Reports')).toBeVisible();
    expect(
        screen.getByText(
            "Access comes from the account's own role and project access.",
        ),
    ).toBeVisible();
});

it('loads the project list only when the project badge is hovered', async () => {
    const user = userEvent.setup();
    const grants = nock(BASE_API_URL)
        .get('/api/v1/service-accounts/job/projects')
        .reply(200, {
            status: 'ok',
            results: [{ projectUuid: 'reports', projectName: 'Reports' }],
        });
    renderWithProviders(
        <ProjectsHoverCard serviceAccountUuid="job">
            <Badge>1 project</Badge>
        </ProjectsHoverCard>,
    );
    expect(grants.isDone()).toBe(false);
    await user.hover(screen.getByText('1 project'));
    expect(await screen.findByText('Project access')).toBeVisible();
    expect(await screen.findByText('Reports')).toBeVisible();
});
