import {
    NotificationCategory,
    NotificationChannelId,
    type OrganizationNotificationPreference,
} from '@lightdash/common';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import nock from 'nock';
import { describe, expect, it } from 'vitest';
import { BASE_API_URL } from '../../../api';
import { renderWithProviders } from '../../../testing/testUtils';
import { OrganizationNotificationPreferences } from './OrganizationNotificationPreferences';

const PATH = '/api/v1/org/notification-preferences';

const commentEmails = (
    overrides: Partial<OrganizationNotificationPreference>,
): { status: 'ok'; results: OrganizationNotificationPreference[] } => ({
    status: 'ok',
    results: [
        {
            category: NotificationCategory.COMMENTS,
            channel: NotificationChannelId.EMAIL,
            enabled: false,
            available: true,
            ...overrides,
        },
    ],
});

const renderDefaults = (
    overrides: Partial<OrganizationNotificationPreference>,
) => {
    nock(BASE_API_URL).get(PATH).reply(200, commentEmails(overrides));
    renderWithProviders(
        <OrganizationNotificationPreferences organizationName="Jaffle Shop" />,
    );
};

describe('OrganizationNotificationPreferences', () => {
    it('turns comment emails on for the whole organization', async () => {
        nock(BASE_API_URL)
            .patch(PATH, {
                category: 'comments',
                channel: 'email',
                enabled: true,
            })
            .reply(200, commentEmails({ enabled: true }));
        renderDefaults({ enabled: false });

        const emailSwitch = await screen.findByRole('switch');
        expect(emailSwitch).not.toBeChecked();
        await userEvent.click(emailSwitch);

        expect(
            await screen.findByText('Saved for everyone in Jaffle Shop'),
        ).toBeInTheDocument();
        expect(emailSwitch).toBeChecked();
    });

    it('puts the switch back when saving fails', async () => {
        nock(BASE_API_URL)
            .patch(PATH)
            .delay(100)
            .reply(500, {
                status: 'error',
                error: {
                    name: 'UnexpectedServerError',
                    message: 'Something went wrong',
                    statusCode: 500,
                    data: {},
                },
            });
        renderDefaults({ enabled: true });

        const emailSwitch = await screen.findByRole('switch');
        await userEvent.click(emailSwitch);
        await waitFor(() => expect(emailSwitch).not.toBeChecked());

        expect(
            await screen.findByText("Couldn't save your change"),
        ).toBeInTheDocument();
        await waitFor(() => expect(emailSwitch).toBeChecked());
    });

    it('explains the missing switch when the instance cannot send email', async () => {
        renderDefaults({ available: false });

        expect(
            await screen.findByText(/Email isn't set up on this instance/),
        ).toBeInTheDocument();
        expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    });
});
