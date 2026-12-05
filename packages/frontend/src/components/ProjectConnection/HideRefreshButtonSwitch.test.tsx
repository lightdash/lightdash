import { DbtProjectType, WarehouseTypes } from '@lightdash/common';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { sharedLightdashApi } from '../../api';
import { renderWithProviders } from '../../testing/testUtils';
import { HideRefreshButtonSwitch } from './HideRefreshButtonSwitch';

const toaster = vi.hoisted(() => ({
    showToastSuccess: vi.fn(),
    showToastError: vi.fn(),
    showToastApiError: vi.fn(),
    showToastInfo: vi.fn(),
    showToastWarning: vi.fn(),
}));

vi.mock('../../api');
vi.mock('../../hooks/toaster/useToaster', () => ({
    default: () => toaster,
}));
vi.mock('../../providers/ActiveJob/useActiveJob', () => ({
    default: () => ({
        setActiveJobId: vi.fn(),
        setQuietActiveJobId: vi.fn(),
    }),
}));

const mockApi = sharedLightdashApi as unknown as Mock;
const projectUrl = '/projects/project-uuid';

const savedProject = {
    projectUuid: 'project-uuid',
    name: 'Web analytics',
    dbtConnection: { type: DbtProjectType.NONE, hideRefreshButton: false },
    warehouseConnection: {
        type: WarehouseTypes.POSTGRES,
        host: 'warehouse.internal',
        port: 5432,
        dbname: 'analytics',
        schema: 'public',
    },
    dbtVersion: 'v1.10',
};

const routeApi = (patch: () => Promise<unknown>) =>
    mockApi.mockImplementation(
        ({ url, method }: { url: string; method: string }) => {
            if (url === projectUrl && method === 'GET')
                return Promise.resolve(savedProject);
            if (url === projectUrl && method === 'PATCH') return patch();
            return Promise.resolve({});
        },
    );

const renderSwitch = () =>
    renderWithProviders(
        <HideRefreshButtonSwitch projectUuid="project-uuid" disabled={false} />,
    );

describe('HideRefreshButtonSwitch', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('shows a saved message when the change saves', async () => {
        routeApi(() => Promise.resolve({ jobUuid: 'job-uuid' }));
        const user = userEvent.setup();
        renderSwitch();

        await user.click(
            await screen.findByRole('switch', {
                name: /^Hide refresh button in the app/,
            }),
        );

        await waitFor(() =>
            expect(toaster.showToastSuccess).toHaveBeenCalledWith({
                title: 'Setting saved',
            }),
        );
        expect(toaster.showToastApiError).not.toHaveBeenCalled();
    });

    it('shows an error message and no saved message when the change fails', async () => {
        routeApi(() =>
            Promise.reject({
                status: 'error',
                error: {
                    name: 'ParameterError',
                    message: 'Warehouse credentials are missing',
                    statusCode: 400,
                    data: {},
                },
            }),
        );
        const user = userEvent.setup();
        renderSwitch();

        await user.click(
            await screen.findByRole('switch', {
                name: /^Hide refresh button in the app/,
            }),
        );

        await waitFor(() =>
            expect(toaster.showToastApiError).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: 'Failed to update project',
                }),
            ),
        );
        expect(toaster.showToastSuccess).not.toHaveBeenCalled();
    });
});
