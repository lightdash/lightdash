import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import nock from 'nock';
import { describe, expect, it } from 'vitest';
import { BASE_API_URL } from '../../api';
import { renderWithProviders } from '../../testing/testUtils';
import SessionMaxLifetimePanel from './SessionMaxLifetimePanel';

describe('SessionMaxLifetimePanel', () => {
    it('persists the organization maximum session length', async () => {
        const user = userEvent.setup();
        const settingsRead = nock(BASE_API_URL)
            .get('/api/v1/org/settings')
            .reply(200, {
                status: 'ok',
                results: { sessionMaxLifetimeHours: null },
            });
        const settingsUpdate = nock(BASE_API_URL)
            .patch('/api/v1/org/settings', {
                sessionMaxLifetimeHours: 24,
            })
            .reply(200, {
                status: 'ok',
                results: { sessionMaxLifetimeHours: 24 },
            });
        const settingsRefetch = nock(BASE_API_URL)
            .get('/api/v1/org/settings')
            .reply(200, {
                status: 'ok',
                results: { sessionMaxLifetimeHours: 24 },
            });

        renderWithProviders(<SessionMaxLifetimePanel />);

        const expirationSelect = await screen.findByRole('combobox', {
            name: 'Maximum session length',
        });
        await user.click(expirationSelect);
        await user.click(await screen.findByText('1 day'));

        await waitFor(() => expect(settingsUpdate.isDone()).toBe(true));
        expect(settingsRead.isDone()).toBe(true);
        expect(settingsRefetch.isDone()).toBe(true);
    });
});
