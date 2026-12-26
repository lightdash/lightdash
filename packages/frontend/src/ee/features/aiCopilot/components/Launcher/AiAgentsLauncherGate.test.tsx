import { screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { sharedLightdashApi } from '../../../../../api';
import { renderWithProviders } from '../../../../../testing/testUtils';
import { AiAgentsCoreProvider } from './AiAgentsCoreProvider';
import { AiAgentsLauncherGate } from './AiAgentsGlobalProvider';

vi.mock('../../../../../api');

const mockApi = sharedLightdashApi as unknown as Mock;

const renderAt = (path: string, handle?: { hideAILauncher: boolean }) => {
    const router = createMemoryRouter(
        [
            {
                path: '*',
                handle,
                element: (
                    <AiAgentsCoreProvider>
                        <div>page</div>
                        <AiAgentsLauncherGate />
                    </AiAgentsCoreProvider>
                ),
            },
        ],
        { initialEntries: [path] },
    );
    return renderWithProviders(<RouterProvider router={router} />);
};

const aiSettingsRequests = () =>
    mockApi.mock.calls.filter(([{ url }]) => url === '/aiAgents/settings');

describe('AiAgentsLauncherGate', () => {
    beforeEach(() => {
        mockApi.mockReset();
        mockApi.mockResolvedValue(undefined);
    });

    it('requests no AI settings on a route that hides the launcher', async () => {
        renderAt('/embed/project-uuid', { hideAILauncher: true });

        await screen.findByText('page');
        await waitFor(() => expect(mockApi).toHaveBeenCalled());
        expect(aiSettingsRequests()).toHaveLength(0);
    });

    it('requests the AI settings on a route that shows the launcher', async () => {
        renderAt('/projects/project-uuid/home');

        await waitFor(() => expect(aiSettingsRequests()).not.toHaveLength(0));
    });
});
