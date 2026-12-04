import {
    DimensionType,
    FieldType,
    MetricType,
    type Dimension,
    type Metric,
    type ResultRow,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import ScrollableTable from '.';
import { renderWithProviders } from '../../../../testing/testUtils';
import { TableProvider } from '../TableProvider';
import { type TableColumn } from '../types';

const field = { table: 'orders', tableLabel: 'Orders', sql: '', hidden: false };
const status: Dimension = {
    ...field,
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    name: 'status',
    label: 'Status',
};
const amount: Metric = {
    ...field,
    fieldType: FieldType.METRIC,
    type: MetricType.SUM,
    name: 'amount',
    label: 'Amount',
};

const column = (id: string, item: Dimension | Metric): TableColumn => ({
    id,
    accessorFn: (data) => data[id],
    header: id,
    cell: (info) => info.getValue().value.formatted,
    footer: () => (item === amount ? '$10' : null),
    meta: { item },
});
const row: ResultRow = {
    status: { value: { raw: 'a', formatted: 'a' } },
    amount: { value: { raw: 10, formatted: '$10' } },
};

const totalCellIndex = async (
    columns: TableColumn[],
    exploreResults: boolean,
) => {
    renderWithProviders(
        <TableProvider
            data={[row]}
            columns={columns}
            totalRowsCount={1}
            isFetchingRows={false}
            fetchMoreRows={() => {}}
            footer={{ show: true }}
            exploreResults={exploreResults}
        >
            <ScrollableTable />
        </TableProvider>,
    );
    const cell = (await screen.findByText('Total')).closest('th')!;
    return Array.from(cell.parentElement!.children).indexOf(cell);
};

it('puts the Total label over a leading dimension in Explore results', async () => {
    expect(
        await totalCellIndex(
            [column('status', status), column('amount', amount)],
            true,
        ),
    ).toBe(1);
});

it('keeps the Total label in the row-number column when a metric leads', async () => {
    expect(
        await totalCellIndex(
            [column('amount', amount), column('status', status)],
            true,
        ),
    ).toBe(0);
});

it('keeps the Total label in the row-number column outside Explore results', async () => {
    expect(
        await totalCellIndex(
            [column('status', status), column('amount', amount)],
            false,
        ),
    ).toBe(0);
});
