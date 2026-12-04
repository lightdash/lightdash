import { LightdashMode } from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ExportSelector from '../../components/ExportSelector';
import { EventName } from '../../types/Events';
import { DEMO_BOOK_CALL_URL } from './constants';

const mocks = vi.hoisted(() => ({
    mode: 'default' as string,
    hasGoogleKeys: false,
    canManageGoogleSheets: true,
    startGdriveAuth: vi.fn(),
    track: vi.fn(),
}));

vi.mock('../../providers/Tracking/trackOutsideProvider', () => ({
    trackOutsideProvider: mocks.track,
}));

const { mockHealth } = vi.hoisted(() => ({
    mockHealth: () => ({
        data: {
            mode: mocks.mode,
            auth: {
                google: mocks.hasGoogleKeys
                    ? { oauth2ClientId: 'client', googleDriveApiKey: 'key' }
                    : {},
            },
        },
    }),
}));

vi.mock('../../hooks/health/useHealth', () => ({ default: mockHealth }));
vi.mock('../../providers/App/useApp', () => ({
    default: () => ({
        health: mockHealth(),
        user: {
            data: {
                organizationUuid: 'organization-uuid',
                ability: { cannot: () => !mocks.canManageGoogleSheets },
            },
        },
    }),
}));
vi.mock('../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project-uuid',
}));
vi.mock('../../hooks/gdrive/useGdrive', () => ({
    useGdriveAccessToken: () => ({
        mutate: mocks.startGdriveAuth,
        token: undefined,
    }),
}));
vi.mock('../export/hooks/useExportToGoogleSheet', () => ({
    useExportToGoogleSheet: () => ({
        startExporting: vi.fn(),
        isExporting: false,
    }),
}));

const renderExportSelector = () =>
    render(
        <MantineProvider>
            <ModalsProvider>
                <ExportSelector
                    onDownloadData={vi.fn()}
                    getGsheetLink={vi.fn()}
                />
            </ModalsProvider>
        </MantineProvider>,
    );

describe('Google Sheets export in demo mode', () => {
    beforeEach(() => {
        mocks.mode = LightdashMode.DEFAULT;
        mocks.hasGoogleKeys = false;
        mocks.canManageGoogleSheets = true;
        mocks.startGdriveAuth.mockClear();
        mocks.track.mockClear();
    });

    it('stays hidden outside demo mode when Google keys are missing', () => {
        renderExportSelector();
        expect(screen.queryByText('Google Sheets')).not.toBeInTheDocument();
    });

    it('starts the Google export outside demo mode', () => {
        mocks.hasGoogleKeys = true;
        renderExportSelector();
        fireEvent.click(screen.getByText('Google Sheets'));
        expect(mocks.startGdriveAuth).toHaveBeenCalled();
        expect(screen.queryByText('Book a call')).not.toBeInTheDocument();
    });

    it('shows in demo mode without Google keys or permission, and opens the book-a-call prompt', async () => {
        mocks.mode = LightdashMode.DEMO;
        mocks.canManageGoogleSheets = false;
        renderExportSelector();

        fireEvent.click(screen.getByText('Google Sheets'));

        expect(mocks.startGdriveAuth).not.toHaveBeenCalled();
        expect(
            await screen.findByText(
                /Exporting to Google Sheets isn't available in this public demo/,
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('link', { name: 'Book a call' }),
        ).toHaveAttribute('href', DEMO_BOOK_CALL_URL);
    });

    it('tracks the refused action and the book-a-call click for the visitor', async () => {
        mocks.mode = LightdashMode.DEMO;
        renderExportSelector();

        fireEvent.click(screen.getByText('Google Sheets'));
        const bookCall = await screen.findByRole('link', {
            name: 'Book a call',
        });
        expect(mocks.track).toHaveBeenCalledWith({
            name: EventName.DEMO_ACTION_REFUSED,
            properties: { action: 'exportGoogleSheets', path: '/' },
        });

        fireEvent.click(bookCall);
        expect(mocks.track).toHaveBeenLastCalledWith({
            name: EventName.DEMO_BOOK_CALL_CLICKED,
            properties: { action: 'exportGoogleSheets', path: '/' },
        });
        expect(mocks.track).toHaveBeenCalledTimes(2);
    });

    it('tracks nothing outside demo mode', () => {
        mocks.hasGoogleKeys = true;
        renderExportSelector();
        fireEvent.click(screen.getByText('Google Sheets'));
        expect(mocks.track).not.toHaveBeenCalled();
    });
});
