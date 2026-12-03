import { FilterOperator, type FilterDashboardToRule } from '@lightdash/common';
import { MantineProvider, Menu } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { ReadOnlyDashboardContext } from '../dashboard/ReadOnlyDashboardContext';
import { FilterDashboardTo } from './FilterDashboardTo';

vi.mock('../../providers/Dashboard/useDashboardContext', () => ({
    default: () => vi.fn(),
}));

const filters = [
    {
        id: 'f1',
        operator: FilterOperator.EQUALS,
        target: { fieldId: 'orders_status', fieldName: 'status' },
        values: ['completed'],
    },
] as FilterDashboardToRule[];

const renderMenu = (isReadOnly: boolean) =>
    render(
        <MantineProvider env="test">
            <ReadOnlyDashboardContext.Provider value={isReadOnly}>
                <Menu opened>
                    <Menu.Target>
                        <button type="button">open</button>
                    </Menu.Target>
                    <Menu.Dropdown>
                        <FilterDashboardTo filters={filters} />
                    </Menu.Dropdown>
                </Menu>
            </ReadOnlyDashboardContext.Provider>
        </MantineProvider>,
    );

describe('FilterDashboardTo', () => {
    it('offers to filter the dashboard to the clicked value', () => {
        renderMenu(false);
        expect(screen.getAllByText(/completed/).length).toBeGreaterThan(0);
    });

    it('offers nothing on a read-only dashboard', () => {
        renderMenu(true);
        expect(screen.queryByText(/completed/)).not.toBeInTheDocument();
    });
});
