import { Badge } from '@mantine/core';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import nock from 'nock';
import { expect, it, vi } from 'vitest';
import { BASE_API_URL } from '../../../api';
import * as groupHooks from '../../../hooks/useOrganizationGroups';
import { renderWithProviders } from '../../../testing/testUtils';
import { ProjectsHoverCard } from './ProjectsHoverCard';
import { ServiceAccountsTable } from './ServiceAccountsTable';

vi.mock('../customRoles/useCustomRoles', () => ({
    useCustomRoles: () => ({ listRoles: { data: [] } }),
}));

const attributes = [
    {
        name: 'region',
        users: [{ userUuid: 'job', values: ['US'] }],
        groups: [{ groupUuid: 'Finance', values: ['UK'] }],
        attributeDefaults: null,
    },
    { name: 'tier', users: [], groups: [], attributeDefaults: ['standard'] },
    { name: 'area', users: [], groups: [], attributeDefaults: null },
];

const renderAccounts = (
    results: typeof attributes | null = attributes,
    pendingAttributes?: Promise<void>,
) => {
    const request = nock(BASE_API_URL).get('/api/v1/org/attributes');
    if (results === null) {
        request.reply(500, {
            status: 'error',
            error: { statusCode: 500, message: 'Failed to load attributes' },
        });
    } else {
        request.reply(200, async () => {
            await pendingAttributes;
            return { status: 'ok', results };
        });
    }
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
    await screen.findByText('2 attributes');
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

it('counts attributes with values once and shows each source and membership', async () => {
    const user = userEvent.setup();
    renderAccounts();
    await user.hover(await screen.findByText('2 attributes'));
    expect(await screen.findByText('Attribute')).toBeVisible();
    expect(screen.getAllByText('User attributes')).toHaveLength(2);
    expect(screen.getAllByText('region')).toHaveLength(1);
    expect(screen.getByText('US')).toBeVisible();
    expect(screen.getByText('Direct')).toBeVisible();
    expect(screen.getByText('UK')).toBeVisible();
    expect(screen.getByText('Group: Finance')).toBeVisible();
    expect(screen.getByText('Default')).toBeVisible();
    expect(screen.getByText('standard')).toBeVisible();
    expect(screen.getByText('No value')).toBeVisible();
    expect(screen.getByText('Groups')).toBeVisible();
    expect(screen.getByText('Finance')).toBeVisible();
    expect(screen.getByText('Reports')).toBeVisible();
});

it('keeps the column headers and group memberships outside the scrolling attributes', async () => {
    const user = userEvent.setup();
    renderAccounts();
    await user.hover(await screen.findByText('2 attributes'));
    const header = await screen.findByText('Attribute');
    const list = screen.getByRole('region', { name: 'User attributes' });
    expect(list).toContainElement(screen.getByText('region'));
    expect(list).not.toContainElement(header);
    expect(list).not.toContainElement(screen.getByText('Groups'));
    const groups = screen.getByRole('region', { name: 'Groups' });
    expect(list).not.toContainElement(groups);
    expect(groups).not.toContainElement(screen.getByText('Groups'));
    expect(groups).toContainElement(screen.getByText('Finance'));
});

it('shows defaults and missing values without a groups section for nonmembers', async () => {
    const user = userEvent.setup();
    renderAccounts();
    await user.hover(await screen.findByText('1 attribute'));
    expect(await screen.findByText('standard')).toBeVisible();
    expect(screen.getAllByText('No value')).toHaveLength(2);
    expect(screen.queryByText('Groups')).not.toBeInTheDocument();
});

it('shows zero when an account has neither memberships nor assigned values', async () => {
    const user = userEvent.setup();
    renderAccounts(attributes.filter(({ name }) => name === 'region'));
    await user.hover(await screen.findByText('0 attributes'));
    expect(await screen.findByText('No value')).toBeVisible();
    expect(screen.queryByText('Groups')).not.toBeInTheDocument();
});

it.each([
    { state: 'empty', results: [] },
    { state: 'unavailable', results: null },
])('shows memberships when attributes are $state', async ({ results }) => {
    const user = userEvent.setup();
    renderAccounts(results);
    await user.hover(await screen.findByText('0 attributes'));
    expect(await screen.findByText('Finance')).toBeVisible();
    expect(screen.getByText('Reports')).toBeVisible();
    expect(screen.queryByText('Source')).not.toBeInTheDocument();
    expect(
        within(screen.getByRole('row', { name: /other/ })).queryByText(
            '0 attributes',
        ),
    ).not.toBeInTheDocument();
});

it('does not show zero attributes while memberships are loaded but attributes are pending', async () => {
    const groups = vi.spyOn(groupHooks, 'useOrganizationGroups');
    const pending = Promise.withResolvers<void>();
    try {
        renderAccounts(attributes, pending.promise);
        await waitFor(() =>
            expect(groups).toHaveReturnedWith(
                expect.objectContaining({ isSuccess: true }),
            ),
        );
        expect(screen.queryByText('0 attributes')).not.toBeInTheDocument();
    } finally {
        pending.resolve();
        groups.mockRestore();
    }
    expect(await screen.findByText('2 attributes')).toBeVisible();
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
