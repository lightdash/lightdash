import { type LiveStorageBrowseItem } from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { StoragePickerModal } from './StoragePickerModal';

const FOLDERS: Record<string, LiveStorageBrowseItem[]> = {
    root: [
        { id: 'finance', name: 'finance', kind: 'folder', parentId: null },
        {
            id: 'budget',
            name: 'budget.xlsx',
            kind: 'file',
            parentId: null,
            size: 1_250_000,
        },
        {
            id: 'notes',
            name: 'notes.pdf',
            kind: 'file',
            parentId: null,
            unsupportedReason: 'Lightdash reads CSV, Excel and Parquet files',
        },
    ],
    finance: [
        {
            id: 'orders',
            name: 'orders.csv',
            kind: 'file',
            parentId: 'finance',
            size: 2048,
        },
    ],
};

vi.mock('../hooks/useLiveStorageBrowse', () => ({
    useLiveStorageBrowse: ({ parentId }: { parentId: string | null }) => ({
        data: {
            pages: [{ items: FOLDERS[parentId ?? 'root'], cursor: null }],
        },
        isLoading: false,
        isError: false,
        hasNextPage: false,
        isFetchingNextPage: false,
        fetchNextPage: vi.fn(),
    }),
}));

const renderPicker = (onSave = vi.fn()) => {
    renderWithProviders(
        <StoragePickerModal
            projectUuid="project"
            connectionUuid="source"
            selection={{ items: [] }}
            onClose={vi.fn()}
            onSave={onSave}
        />,
    );
    return onSave;
};

describe('StoragePickerModal', () => {
    it('adds up files and folders picked across folders', async () => {
        const onSave = renderPicker();

        await userEvent.click(screen.getByLabelText('Select budget.xlsx'));
        await userEvent.click(screen.getByLabelText('Select finance'));
        expect(
            screen.getByText('Covers files directly in this folder'),
        ).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'finance' }));
        await userEvent.click(screen.getByLabelText('Select orders.csv'));
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(onSave).toHaveBeenCalledWith({
            items: [
                { id: 'budget', kind: 'file', name: 'budget.xlsx' },
                { id: 'finance', kind: 'folder', name: 'finance' },
                { id: 'orders', kind: 'file', name: 'orders.csv' },
            ],
        });
    });

    it("can't pick an unsupported file", async () => {
        renderPicker();

        expect(screen.getByLabelText('Select notes.pdf')).toBeDisabled();
        expect(screen.getByText('Not supported')).toBeInTheDocument();
    });

    it('filters the current folder by name', async () => {
        renderPicker();

        await userEvent.type(
            screen.getByPlaceholderText('Search this folder'),
            'budg',
        );

        expect(screen.getByText('budget.xlsx')).toBeInTheDocument();
        expect(screen.queryByText('notes.pdf')).not.toBeInTheDocument();
    });
});
