import {
    BinType,
    CustomDimensionType,
    type CustomBinDimension,
    type ResultRow,
} from '@lightdash/common';
import { getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type FC } from 'react';
import { Provider } from 'react-redux';
import { describe, expect, it, vi } from 'vitest';
import {
    createExplorerStore,
    explorerActions,
} from '../../../features/explorer/store';
import { PRIMARY_SOURCE_ID } from '../../../features/mergeQuery/constants';
import { renderWithProviders } from '../../../testing/testUtils';
import ColumnHeaderContextMenu from './ColumnHeaderContextMenu';

const { merge } = vi.hoisted(() => ({
    merge: {
        isMerging: true,
        additionalSources: [],
        mergeResults: null,
        removeSourceCustomDimension: vi.fn(),
    },
}));

vi.mock('../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project',
}));
vi.mock('../../../hooks/useExplore', () => ({
    useExplore: () => ({ data: undefined }),
}));
vi.mock('../../../features/mergeQuery/context/useMerge', () => ({
    useMergeSafe: () => merge,
}));

const bin: CustomBinDimension = {
    id: 'amount_range',
    name: 'Amount range',
    table: 'orders',
    type: CustomDimensionType.BIN,
    dimensionId: 'orders_amount',
    binType: BinType.FIXED_WIDTH,
    binWidth: 10,
};

const Header: FC = () => {
    const table = useReactTable<ResultRow>({
        data: [],
        columns: [{ id: bin.id, meta: { item: bin } }],
        getCoreRowModel: getCoreRowModel(),
    });
    return <ColumnHeaderContextMenu header={table.getFlatHeaders()[0]} />;
};

describe('ColumnHeaderContextMenu while merging', () => {
    it('clears the join key when a first-source custom dimension is deleted', async () => {
        const store = createExplorerStore();
        store.dispatch(explorerActions.addCustomDimension(bin));
        renderWithProviders(
            <Provider store={store}>
                <Header />
            </Provider>,
        );

        await userEvent.click(
            screen.getByRole('button', { name: 'Context menu' }),
        );
        await userEvent.click(
            await screen.findByRole('menuitem', {
                name: 'Delete custom dimension',
            }),
        );

        expect(
            merge.removeSourceCustomDimension,
        ).toHaveBeenCalledExactlyOnceWith(PRIMARY_SOURCE_ID, bin.id);
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery
                .customDimensions,
        ).toEqual([]);
    });
});
