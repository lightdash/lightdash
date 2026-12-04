import {
    NotificationCategory,
    NotificationChannelId,
    type ApiNotificationPreferencesResponse,
} from '@lightdash/common';
import { beforeAll, describe, expect, it } from 'vitest';
import { type ApiClient } from '../helpers/api-client';
import { login } from '../helpers/auth';

describe.each([
    '/api/v1/org/notification-preferences',
    '/api/v1/user/me/notification-preferences',
])('%s', (url) => {
    let admin: ApiClient;

    beforeAll(async () => {
        admin = await login();
    });

    it.each([
        [400, { enabled: null }],
        [422, { category: 'unknown' }],
        [422, { category: null }],
        [422, { channel: 'unknown' }],
        [422, { channel: null }],
    ])('answers %i to %o and changes nothing', async (status, invalid) => {
        const before = await admin.get<ApiNotificationPreferencesResponse>(url);

        const response = await admin.patch(
            url,
            {
                category: NotificationCategory.COMMENTS,
                channel: NotificationChannelId.EMAIL,
                enabled: true,
                ...invalid,
            },
            { failOnStatusCode: false },
        );

        expect(response.status).toBe(status);
        const after = await admin.get<ApiNotificationPreferencesResponse>(url);
        expect(after.body.results).toEqual(before.body.results);
    });
});
