import { Text } from '@mantine/core';
import { screen, within } from '@testing-library/react';
import { type FC } from 'react';
import { describe, expect, test } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { ContentTable } from './ContentTable';
import { type ContentTableColumnDef } from './types';
import { useContentTable } from './useContentTable';

type Item = { id: string; name: string; details?: string };

const items: Item[] = [
    { id: 'first', name: 'First', details: 'First details' },
    { id: 'second', name: 'Second' },
];

const columns: ContentTableColumnDef<Item>[] = [
    { accessorKey: 'name', header: 'Name' },
    { accessorKey: 'id', header: 'Id' },
];

const Harness: FC<{ withDetailPanel: boolean }> = ({ withDetailPanel }) => {
    const table = useContentTable<Item>({
        columns,
        data: items,
        enablePagination: false,
        getRowId: (item) => item.id,
        renderDetailPanel: withDetailPanel
            ? ({ row }) =>
                  row.original.details ? (
                      <Text>{row.original.details}</Text>
                  ) : null
            : undefined,
    });
    return <ContentTable table={table} />;
};

const bodyRows = () =>
    within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row', {
        hidden: true,
    });

describe('ContentTable detail panel', () => {
    test('renders the detail panel in a full-width row after its row', () => {
        renderWithProviders(<Harness withDetailPanel />);

        const rows = bodyRows();
        expect(rows).toHaveLength(4);
        expect(rows[0]).toHaveTextContent('First');
        const detailCell = within(rows[1]).getByText('First details');
        expect(detailCell.closest('td')).toHaveAttribute('colspan', '2');
        expect(rows[1]).toBeVisible();
        expect(rows[2]).toHaveTextContent('Second');
    });

    test('hides the detail row of a row without a panel', () => {
        renderWithProviders(<Harness withDetailPanel />);

        const rows = bodyRows();
        expect(rows[3]).not.toBeVisible();
        expect(rows[3]).toBeEmptyDOMElement();
    });

    test('renders no detail rows without a detail panel', () => {
        renderWithProviders(<Harness withDetailPanel={false} />);

        expect(bodyRows()).toHaveLength(2);
        expect(screen.queryByText('First details')).not.toBeInTheDocument();
    });
});
