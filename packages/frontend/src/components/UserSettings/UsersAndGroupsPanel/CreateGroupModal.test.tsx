import { type GroupWithMembers } from '@lightdash/common';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import nock from 'nock';
import { expect, it, vi } from 'vitest';
import { BASE_API_URL } from '../../../api';
import { renderWithProviders } from '../../../testing/testUtils';
import CreateGroupModal from './CreateGroupModal';

const serviceAccountNotice =
    "Service accounts get this group's user attributes. Their access doesn't change.";

const findMemberPill = (label: string) =>
    screen.findByText((_, element) => element?.textContent === label, {
        selector: '.mantine-Pill-label',
    });

const renderModal = (licensed: boolean, group?: GroupWithMembers) => {
    nock(BASE_API_URL)
        .get('/api/v1/health?skipMigrationCheck=true')
        .reply(200, {
            status: 'ok',
            results: {
                isAuthenticated: true,
                license: { valid: licensed },
                rudder: {},
            },
        });
    nock(BASE_API_URL)
        .get('/api/v1/org/users')
        .reply(200, {
            status: 'ok',
            results: {
                data: [{ userUuid: 'person', email: 'person@example.com' }],
            },
        });
    renderWithProviders(
        <CreateGroupModal
            opened
            onClose={vi.fn()}
            isEditing={!!group}
            groupToEdit={group}
        />,
        {
            user: { abilityRules: [{ action: 'manage', subject: 'Group' }] },
        },
    );
};

it('adds service accounts by description using their backing user IDs', async () => {
    const user = userEvent.setup();
    nock(BASE_API_URL)
        .get('/api/v1/service-accounts')
        .reply(200, {
            status: 'ok',
            results: [
                { userUuid: 'job', description: ' Nightly job ', scopes: [] },
                { userUuid: 'blank', description: ' ', scopes: [] },
            ],
        });
    const create = nock(BASE_API_URL)
        .post('/api/v1/org/groups', {
            name: 'Reports',
            members: [{ userUuid: 'job' }, { userUuid: 'person' }],
        })
        .reply(200, { status: 'ok', results: {} });
    renderModal(true);
    await user.type(await screen.findByLabelText(/Group name/), 'Reports');
    await user.click(screen.getByRole('combobox', { name: 'Group members' }));
    expect(await screen.findByText('No description')).toBeInTheDocument();
    expect(screen.getByText('Service accounts')).toBeInTheDocument();
    expect(screen.queryByText(serviceAccountNotice)).not.toBeInTheDocument();
    await user.click(screen.getByText('Nightly job'));
    expect(screen.getByText(serviceAccountNotice)).toBeVisible();
    await user.click(screen.getByText('person@example.com'));
    const account = within(await findMemberPill('Nightly job'));
    const person = within(await findMemberPill('person@example.com'));
    expect(account.getByRole('img', { name: 'Service account' })).toBeVisible();
    expect(
        person.queryByRole('img', { name: 'Service account' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create group' }));
    await waitFor(() => expect(create.isDone()).toBe(true));
});

it('can remove an existing account without fetching the unlicensed list', async () => {
    const user = userEvent.setup();
    const list = vi.fn(() => ({ status: 'ok', results: [] }));
    nock(BASE_API_URL)
        .get('/api/v1/service-accounts')
        .optionally()
        .reply(200, list);
    const update = nock(BASE_API_URL)
        .patch('/api/v1/groups/group', { members: [] })
        .reply(200, { status: 'ok', results: { name: 'Reports' } });
    renderModal(false, {
        name: 'Reports',
        uuid: 'group',
        organizationUuid: 'org',
        createdAt: new Date(),
        updatedAt: new Date(),
        createdByUserUuid: null,
        updatedByUserUuid: null,
        memberUuids: ['job'],
        members: [
            {
                userUuid: 'job',
                email: '',
                firstName: 'Nightly job',
                lastName: '',
                isInternal: true,
            },
        ],
    });
    expect(await findMemberPill('Nightly job')).toBeVisible();
    await user.click(screen.getByRole('combobox', { name: 'Group members' }));
    expect(screen.getByText(serviceAccountNotice)).toBeVisible();
    await user.keyboard('{Backspace}{Escape}');
    expect(screen.queryByText(serviceAccountNotice)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(update.isDone()).toBe(true));
    expect(list).not.toHaveBeenCalled();
});
