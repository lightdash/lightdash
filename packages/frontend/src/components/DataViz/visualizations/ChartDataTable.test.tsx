import {
    CustomFormatType,
    DimensionType,
    type RawResultRow,
} from '@lightdash/common';
import { ColumnGrouping } from '@tanstack/react-table';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseResultsRunner } from '../../../features/queryRunner/BaseResultsRunner';
import { SqlChartResultsRunner } from '../../../features/sqlRunner/runners/SqlRunnerResultsRunnerFrontend';
import { renderWithProviders } from '../../../testing/testUtils';
import { ChartDataTable } from './ChartDataTable';
import { Table } from './Table';

describe('wide SQL results', () => {
    afterEach(() => vi.restoreAllMocks());
    beforeEach(() => {
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
            400,
        );
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(
            200,
        );
    });

    it.each(['chart data', 'compact results'])(
        'scrolls headers and values together in %s',
        async (view) => {
            const created = vi.spyOn(ColumnGrouping, 'createCell');
            const columnNames = Array.from(
                { length: 100 },
                (_, i) => `field_${i}`,
            );
            const rows = [
                Object.fromEntries(
                    columnNames.map((name) => [name, `value_${name}`]),
                ),
            ];
            const compact = view === 'compact results';
            if (compact) {
                const runner = new BaseResultsRunner({
                    fields: [],
                    columnTypes: {},
                    columnNames,
                    rows,
                    runPivotQuery: vi.fn(),
                });
                renderWithProviders(
                    <Table
                        resultsRunner={runner}
                        columnsConfig={{}}
                        density="compact"
                    />,
                    undefined,
                    { columnWindowing: true },
                );
                expect(
                    screen.getByRole('columnheader', { name: '#' }),
                ).toHaveAttribute('aria-colindex', '1');
                expect(screen.getByRole('cell', { name: '1' })).toHaveAttribute(
                    'aria-colindex',
                    '1',
                );
            } else {
                renderWithProviders(
                    <ChartDataTable columnNames={columnNames} rows={rows} />,
                    undefined,
                    { columnWindowing: true },
                );
            }
            const table = screen.getByRole('table');
            const grid = within(table);
            const columnCount = compact ? '101' : '100';
            expect(table).toHaveAttribute('aria-colcount', columnCount);
            expect(grid.getByText('field_0')).toBeInTheDocument();
            expect(grid.getByText('value_field_0')).toBeInTheDocument();
            expect(grid.queryByText('field_99')).not.toBeInTheDocument();
            expect(grid.queryByText('value_field_99')).not.toBeInTheDocument();
            const createdColumnIds = () =>
                created.mock.calls.map(([cell]) => cell.column.id);
            expect(createdColumnIds()).toContain('field_0');
            expect(createdColumnIds()).not.toContain('field_99');

            const getWidth = () =>
                parseFloat(
                    table.style.getPropertyValue('--virtual-table-width'),
                );
            const width = getWidth();
            fireEvent.scroll(table.parentElement!, {
                target: { scrollLeft: width - 400 },
            });
            expect(
                await grid.findByRole('columnheader', { name: 'field_99' }),
            ).toHaveAttribute('aria-colindex', columnCount);
            expect(
                grid.getByRole('cell', { name: 'value_field_99' }),
            ).toHaveAttribute('aria-colindex', columnCount);
            expect(grid.queryByText('field_0')).not.toBeInTheDocument();
            expect(grid.queryByText('value_field_0')).not.toBeInTheDocument();
            expect(getWidth()).toBe(width);
            expect(createdColumnIds()).toContain('field_99');
            expect(createdColumnIds()).not.toContain('field_50');
        },
    );

    it('renders every column when column windowing is off', () => {
        const columnNames = Array.from({ length: 100 }, (_, i) => `field_${i}`);
        const rows = [
            Object.fromEntries(
                columnNames.map((name) => [name, `value_${name}`]),
            ),
        ];
        renderWithProviders(
            <ChartDataTable columnNames={columnNames} rows={rows} />,
        );
        const table = screen.getByRole('table');
        expect(table).not.toHaveAttribute('aria-colcount');
        expect(within(table).getByText('value_field_0')).toBeInTheDocument();
        expect(within(table).getByText('value_field_99')).toBeInTheDocument();
    });

    it('shows date columns without a time and keeps timestamps', () => {
        const midnight = '2024-05-25T00:00:00.000Z';
        const runner = new SqlChartResultsRunner({
            pivotChartData: {
                queryUuid: undefined,
                fileUrl: undefined,
                results: [{ day: midnight, created_at: midnight }],
                indexColumn: undefined,
                valuesColumns: [],
                columns: [],
                columnCount: undefined,
            },
            originalColumns: {
                day: { reference: 'day', type: DimensionType.DATE },
                created_at: {
                    reference: 'created_at',
                    type: DimensionType.TIMESTAMP,
                },
            },
        });
        renderWithProviders(
            <Table resultsRunner={runner} columnsConfig={{}} />,
        );
        expect(
            screen.getAllByRole('cell').map((cell) => cell.textContent),
        ).toEqual(['2024-05-25', midnight]);
    });

    it('applies saved number formats only to current number columns', () => {
        const runner = new BaseResultsRunner({
            fields: [],
            columnTypes: {
                revenue: DimensionType.NUMBER,
                rate: DimensionType.NUMBER,
                orders: DimensionType.NUMBER,
                code: DimensionType.STRING,
            },
            columnNames: ['revenue', 'rate', 'orders', 'code'],
            rows: [
                { revenue: 1234.5, rate: 0.856, orders: null, code: '0012' },
            ],
            runPivotQuery: vi.fn(),
        });
        const column = (reference: string) => ({
            reference,
            label: reference,
            visible: true,
            frozen: false,
        });
        renderWithProviders(
            <Table
                resultsRunner={runner}
                columnsConfig={{
                    revenue: {
                        ...column('revenue'),
                        formatOptions: {
                            type: CustomFormatType.CURRENCY,
                            currency: 'USD',
                            round: 2,
                        },
                    },
                    rate: {
                        ...column('rate'),
                        formatOptions: {
                            type: CustomFormatType.PERCENT,
                            round: 1,
                        },
                    },
                    orders: {
                        ...column('orders'),
                        formatOptions: { type: CustomFormatType.PERCENT },
                    },
                    code: {
                        ...column('code'),
                        formatOptions: { type: CustomFormatType.PERCENT },
                    },
                }}
            />,
        );
        expect(
            screen.getAllByRole('cell').map((cell) => cell.textContent),
        ).toEqual(['$1,234.50', '85.6%', '∅', '0012']);
    });
});

describe('ChartDataTable — pivoted column sort affordance (#12560)', () => {
    const columnNames = ['indexCol', 'pivotedCol'];
    const rows: RawResultRow[] = [];

    it('fires onTHClick for a column present in thSortConfig', async () => {
        const onTHClick = vi.fn();
        renderWithProviders(
            <ChartDataTable
                columnNames={columnNames}
                rows={rows}
                thSortConfig={{ indexCol: { direction: undefined } }}
                onTHClick={onTHClick}
            />,
        );

        await userEvent.click(screen.getByText('indexCol'));
        expect(onTHClick).toHaveBeenCalledWith('indexCol');
    });

    it('does not fire onTHClick for a column missing from thSortConfig (pivoted/group column)', async () => {
        // The bug: users could sort by pivoted columns even though it makes no sense.
        // Fix in PR #12569 made ContentPanel exclude pivoted columns from thSortConfig
        // and ChartDataTable only attaches onClick when sortConfig exists. Locking the
        // header layer pins the contract that downstream consumers (SQL runner, viz)
        // rely on.
        const onTHClick = vi.fn();
        renderWithProviders(
            <ChartDataTable
                columnNames={columnNames}
                rows={rows}
                thSortConfig={{ indexCol: { direction: undefined } }}
                onTHClick={onTHClick}
            />,
        );

        await userEvent.click(screen.getByText('pivotedCol'));
        expect(onTHClick).not.toHaveBeenCalled();
    });

    it('renders the "cannot sort" tooltip label for pivoted columns when hovered', async () => {
        renderWithProviders(
            <ChartDataTable
                columnNames={columnNames}
                rows={rows}
                thSortConfig={{ indexCol: { direction: undefined } }}
                onTHClick={vi.fn()}
            />,
        );

        await userEvent.hover(screen.getByText('pivotedCol'));

        expect(
            await screen.findByText('You cannot sort by a group column'),
        ).toBeInTheDocument();
    });

    it('omits the cursor:pointer affordance on pivoted column headers', () => {
        renderWithProviders(
            <ChartDataTable
                columnNames={columnNames}
                rows={rows}
                thSortConfig={{ indexCol: { direction: undefined } }}
                onTHClick={vi.fn()}
            />,
        );

        const sortableHeaderTh = screen.getByText('indexCol').closest('th');
        const pivotedHeaderTh = screen.getByText('pivotedCol').closest('th');

        expect(sortableHeaderTh).toHaveAttribute('data-sortable');
        expect(pivotedHeaderTh).not.toHaveAttribute('data-sortable');
    });
});
