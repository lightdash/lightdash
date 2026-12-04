import {
    NotificationCategory,
    NotificationChannelId,
    type UserNotificationPreference,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import nock from 'nock';
import { describe, expect, it } from 'vitest';
import { BASE_API_URL } from '../../../api';
import { renderWithProviders } from '../../../testing/testUtils';
import { MyNotificationPreferences } from './MyNotificationPreferences';

const PATH = '/api/v1/user/me/notification-preferences';

const commentEmails = (
    status: UserNotificationPreference['status'],
): { status: 'ok'; results: UserNotificationPreference[] } => ({
    status: 'ok',
    results: [
        {
            category: NotificationCategory.COMMENTS,
            channel: NotificationChannelId.EMAIL,
            status,
        },
    ],
});

const renderPreferences = (status: UserNotificationPreference['status']) => {
    nock(BASE_API_URL).get(PATH).reply(200, commentEmails(status));
    renderWithProviders(<MyNotificationPreferences />);
};

describe('MyNotificationPreferences', () => {
    it('turns comment emails off for the user', async () => {
        nock(BASE_API_URL)
            .patch(PATH, {
                category: 'comments',
                channel: 'email',
                enabled: false,
            })
            .reply(200, commentEmails('off'));
        renderPreferences('on');

        const emailSwitch = await screen.findByRole('switch');
        expect(emailSwitch).toBeChecked();
        await userEvent.click(emailSwitch);

        expect(
            await screen.findByText('Saved for you only'),
        ).toBeInTheDocument();
        expect(emailSwitch).not.toBeChecked();
    });

    it.each([
        ['off_for_organization', 'Off for everyone'],
        ['channel_unavailable', "Email isn't set up on this instance."],
    ] as const)(
        'shows why there is no switch when it is %s',
        async (status, text) => {
            renderPreferences(status);

            expect(await screen.findByText(text)).toBeInTheDocument();
            expect(screen.queryByRole('switch')).not.toBeInTheDocument();
        },
    );
});
