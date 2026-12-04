import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { SpreadsheetDestination } from './SpreadsheetDestination';
import {
    DEFAULT_VALUES,
    SyncModalFormProvider,
    useSyncModalForm,
} from './syncModalFormContext';

const api = vi.hoisted(() => vi.fn());
const picker = vi.hoisted(() => vi.fn());
vi.mock('../../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => api,
}));
vi.mock('../../../hooks/gdrive/useGdrive', () => ({
    useGdriveAccessToken: () => ({ mutate: picker }),
    useGoogleLoginPopup: () => ({ mutate: vi.fn() }),
}));
vi.mock('../../../hooks/health/useHealth', () => ({ default: () => ({}) }));
vi.mock('react-google-drive-picker', () => ({ default: () => [vi.fn()] }));

const Editor = ({ save = vi.fn(), canCreate = true }) => {
    const form = useSyncModalForm({
        initialValues: {
            ...DEFAULT_VALUES,
            name: 'Weekly results',
            options: { ...DEFAULT_VALUES.options, tabName: 'Orders' },
        },
    });
    return (
        <SyncModalFormProvider form={form}>
            <SpreadsheetDestination
                projectUuid="project"
                canCreate={canCreate}
            />
            <button type="button" onClick={() => save(form.values.options)}>
                Save draft
            </button>
        </SyncModalFormProvider>
    );
};

describe('spreadsheet destination', () => {
    beforeEach(() => {
        api.mockReset();
        picker.mockClear();
    });

    it('creates only on explicit click, then keeps the ID and tab settings across save attempts', async () => {
        const response = Promise.withResolvers<{
            gdriveId: string;
            gdriveName: string;
            url: string;
        }>();
        api.mockReturnValue(response.promise);
        const save = vi.fn();
        renderWithProviders(<Editor save={save} />);
        fireEvent.click(screen.getByLabelText('Create new'));
        expect(api).not.toHaveBeenCalled();
        const button = screen.getByRole('button', {
            name: 'Create spreadsheet',
        });
        fireEvent.click(button);
        fireEvent.click(button);
        await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
        expect(api).toHaveBeenCalledWith({
            method: 'POST',
            url: '/gdrive/spreadsheets',
            body: JSON.stringify({
                projectUuid: 'project',
                title: 'Weekly results',
            }),
        });
        const file = {
            gdriveId: 'new-id',
            gdriveName: 'Weekly results',
            url: 'https://docs.google.com/spreadsheets/d/new-id/edit',
        };
        await act(async () => {
            response.resolve(file);
            await response.promise;
        });
        expect(await screen.findByText('Weekly results')).toBeInTheDocument();
        expect(
            screen.getByRole('link', { name: 'Open in Google Sheets' }),
        ).toHaveAttribute('href', file.url);
        const saveButton = screen.getByRole('button', { name: 'Save draft' });
        fireEvent.click(saveButton);
        fireEvent.click(saveButton);
        expect(save.mock.calls).toEqual([
            [{ ...DEFAULT_VALUES.options, ...file, tabName: 'Orders' }],
            [{ ...DEFAULT_VALUES.options, ...file, tabName: 'Orders' }],
        ]);
        expect(api).toHaveBeenCalledTimes(1);
    });

    it('keeps the existing picker available after a creation failure', async () => {
        api.mockRejectedValue({
            error: {
                name: 'GoogleNotConnectedError',
                message: 'Google account not connected',
            },
        });
        renderWithProviders(<Editor />);
        fireEvent.click(screen.getByLabelText('Create new'));
        fireEvent.click(
            screen.getByRole('button', { name: 'Create spreadsheet' }),
        );
        expect(
            await screen.findByText('Google account not connected'),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Connect Google account' }),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByLabelText('Select existing'));
        fireEvent.click(
            screen.getByRole('button', {
                name: 'Select spreadsheet from Drive',
            }),
        );
        expect(picker).toHaveBeenCalledOnce();
        expect(api).toHaveBeenCalledOnce();
    });
});
