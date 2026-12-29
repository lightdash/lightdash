import { waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockedLightdashApi } from '../../../../../testing/mockedLightdashApi';
import { renderHookWithProviders } from '../../../../../testing/testUtils';
import { useDefaultAiAgent } from './useDefaultAiAgent';

vi.mock('../../../../../api');
vi.mock('react-router', async () => ({
    ...(await vi.importActual('react-router')),
    useNavigate: () => vi.fn(),
}));

const requestedUrls = () =>
    mockedLightdashApi.mock.calls.map(([{ url }]) => url as string);

const mockSettings = (isCopilotEnabled: boolean) =>
    mockedLightdashApi.mockImplementation(async ({ url }) => {
        if (url === '/aiAgents/settings')
            return {
                isCopilotEnabled,
                isTrial: false,
                aiAgentsVisible: isCopilotEnabled,
            };
        if (url.endsWith('/aiAgents')) return [];
        return null;
    });

describe('useDefaultAiAgent', () => {
    beforeEach(() => {
        mockedLightdashApi.mockReset();
    });

    it('requests nothing but the settings when AI is not enabled', async () => {
        mockSettings(false);
        renderHookWithProviders(() => useDefaultAiAgent('project'));
        await waitFor(() =>
            expect(requestedUrls()).toContain('/aiAgents/settings'),
        );
        await new Promise((resolve) => {
            setTimeout(resolve, 50);
        });
        expect(requestedUrls()).toEqual(['/aiAgents/settings']);
    });

    it('requests preferences and the router when AI is enabled', async () => {
        mockSettings(true);
        renderHookWithProviders(() => useDefaultAiAgent('project'));
        await waitFor(() =>
            expect(requestedUrls()).toEqual(
                expect.arrayContaining([
                    '/projects/project/aiAgents/preferences',
                    '/org/aiRouter',
                ]),
            ),
        );
    });
});
