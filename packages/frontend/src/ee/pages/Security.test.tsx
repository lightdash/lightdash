import type { SecurityAlerting } from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Security from './Security';

const { mutate, saved } = vi.hoisted(() => ({
    mutate: vi.fn(),
    saved: {
        current: {
            emails: [] as string[],
            alerting: null as SecurityAlerting | null,
            lastConfirmedOn: null as string | null,
        },
    },
}));

vi.mock('../features/securityContacts/useSecurityContacts', () => ({
    useSecurityContacts: () => ({
        contacts: saved.current,
        isLoading: false,
        isNotConfigured: false,
    }),
    useUpdateSecurityContacts: () => ({ mutate, isLoading: false }),
}));

const renderPage = () =>
    render(
        <MantineProvider env="test">
            <Security />
        </MantineProvider>,
    );

const field = () =>
    screen
        .getAllByLabelText('Security contact email addresses')
        .find(
            (element): element is HTMLInputElement =>
                element instanceof HTMLInputElement &&
                element.type !== 'hidden',
        )!;

describe('Security contacts field', () => {
    beforeEach(() => {
        mutate.mockClear();
        saved.current = { emails: [], alerting: null, lastConfirmedOn: null };
    });

    it('keeps a half-typed address when the field commits early', async () => {
        const user = userEvent.setup();
        renderPage();

        await user.type(field(), 'security@lightdash');
        // Leaving the field commits whatever is in it.
        await user.tab();

        expect(field()).toHaveValue('security@lightdash');
        expect(
            screen.getByText(
                "'security@lightdash' doesn't appear to be an email address",
            ),
        ).toBeInTheDocument();

        await user.click(field());
        await user.type(field(), '.com{Enter}');

        expect(field()).toHaveValue('');
        expect(screen.getByText('security@lightdash.com')).toBeInTheDocument();
        expect(
            screen.queryByText(/doesn't appear to be an email address/),
        ).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Save' }));
        expect(mutate).toHaveBeenCalledWith({
            emails: ['security@lightdash.com'],
            alerting: null,
        });
    });

    it('keeps the invalid part and adds the valid ones on a separator', async () => {
        const user = userEvent.setup();
        renderPage();

        await user.type(field(), 'Ops@Example.com,');
        expect(screen.getByText('ops@example.com')).toBeInTheDocument();
        expect(field()).toHaveValue('');

        await user.type(field(), 'not-an-email,');
        expect(field()).toHaveValue('not-an-email');
        expect(screen.getByText('ops@example.com')).toBeInTheDocument();
    });
});

const pickMethod = async (
    user: ReturnType<typeof userEvent.setup>,
    label: string,
) => user.click(screen.getByLabelText(label));

describe('Security alert method', () => {
    beforeEach(() => {
        mutate.mockClear();
        saved.current = {
            emails: ['security@example.com'],
            alerting: null,
            lastConfirmedOn: null,
        };
    });

    it('requires a valid Slack channel ID before saving', async () => {
        const user = userEvent.setup();
        renderPage();

        await pickMethod(user, 'Slack channel');
        await user.click(screen.getByRole('button', { name: 'Save' }));
        expect(screen.getByText('Enter the Slack channel ID')).toBeVisible();

        const channel = screen.getByLabelText('Slack channel ID');
        await user.type(channel, '#security');
        expect(
            screen.getByText(/Enter a channel ID such as C0A9MKMC5U3/),
        ).toBeVisible();
        await user.click(screen.getByRole('button', { name: 'Save' }));
        expect(mutate).not.toHaveBeenCalled();

        await user.clear(channel);
        await user.type(channel, 'c0a9mkmc5u3');
        await user.click(
            screen.getByLabelText('Notify the channel with @here'),
        );
        await user.click(screen.getByRole('button', { name: 'Save' }));
        expect(mutate).toHaveBeenCalledWith({
            emails: ['security@example.com'],
            alerting: {
                method: 'slack_channel',
                slackChannelId: 'C0A9MKMC5U3',
                useAtHere: true,
            },
        });
    });

    it('takes Slack user IDs or addresses for a group DM', async () => {
        const user = userEvent.setup();
        renderPage();

        await pickMethod(user, 'Slack group DM');
        const users = screen
            .getAllByLabelText('Slack users for the security group DM')
            .find(
                (element): element is HTMLInputElement =>
                    element instanceof HTMLInputElement &&
                    element.type !== 'hidden',
            )!;
        await user.type(users, 'u092pmu0x0e,Ada@Example.com,@ada,');
        // The invalid entry stays in the field instead of becoming a tag.
        expect(users).toHaveValue('@ada');
        await user.clear(users);

        await user.click(screen.getByRole('button', { name: 'Save' }));
        expect(mutate).toHaveBeenCalledWith({
            emails: ['security@example.com'],
            alerting: {
                method: 'slack_group_dm',
                slackUsers: ['U092PMU0X0E', 'ada@example.com'],
            },
        });
    });

    it('starts email alerts from the advisory contacts', async () => {
        const user = userEvent.setup();
        renderPage();

        await pickMethod(user, 'Email');
        await user.click(screen.getByRole('button', { name: 'Save' }));
        expect(mutate).toHaveBeenCalledWith({
            emails: ['security@example.com'],
            alerting: { method: 'email', emails: ['security@example.com'] },
        });
    });

    it('re-confirms unchanged contacts', async () => {
        saved.current = {
            emails: ['security@example.com'],
            alerting: { method: 'email', emails: ['oncall@example.com'] },
            lastConfirmedOn: '2026-09-01',
        };
        const user = userEvent.setup();
        renderPage();

        expect(screen.getByText('Last confirmed 1 Sep 2026')).toBeVisible();
        await user.click(
            screen.getByRole('button', { name: 'Confirm contacts' }),
        );
        expect(mutate).toHaveBeenCalledWith({
            emails: ['security@example.com'],
            alerting: { method: 'email', emails: ['oncall@example.com'] },
        });
    });
});
