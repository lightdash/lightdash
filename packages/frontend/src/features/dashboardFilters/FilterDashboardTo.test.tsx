import { FilterOperator, type FilterDashboardToRule } from '@lightdash/common';
import { MantineProvider, Menu } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { FilterDashboardTo } from './FilterDashboardTo';

const dashboardContext = {
    addDimensionDashboardFilter: vi.fn(),
    isInlinePreview: false,
};
vi.mock('../../providers/Dashboard/useDashboardContext', () => ({
    default: (selector: (c: typeof dashboardContext) => unknown) =>
        selector(dashboardContext),
}));

const filters = [
    {
        id: 'f1',
        operator: FilterOperator.EQUALS,
        target: { fieldId: 'orders_status', fieldName: 'status' },
        values: ['completed'],
    },
] as FilterDashboardToRule[];

const renderMenu = (isInlinePreview: boolean) => {
    dashboardContext.isInlinePreview = isInlinePreview;
    return render(
        <MantineProvider env="test">
            <Menu opened>
                <Menu.Target>
                    <button type="button">open</button>
                </Menu.Target>
                <Menu.Dropdown>
                    <FilterDashboardTo filters={filters} />
                </Menu.Dropdown>
            </Menu>
        </MantineProvider>,
    );
};

describe('FilterDashboardTo', () => {
    it('offers to filter the dashboard to the clicked value', () => {
        renderMenu(false);
        expect(screen.getAllByText(/completed/).length).toBeGreaterThan(0);
    });

    it('offers nothing in an inline preview', () => {
        renderMenu(true);
        expect(screen.queryByText(/completed/)).not.toBeInTheDocument();
    });
});
