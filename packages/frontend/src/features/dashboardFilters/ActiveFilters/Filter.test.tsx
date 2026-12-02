import {
    DimensionType,
    FieldType,
    FilterOperator,
    type DashboardFilterRule,
    type DashboardFilterableField,
} from '@lightdash/common';
import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDashboardTestStore } from '../../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../../testing/DashboardStoreTestProvider';
import { renderWithProviders } from '../../../testing/testUtils';
import Filter from './Filter';

const mockDashboardContext = vi.hoisted(() => ({
    current: {} as Record<string, unknown>,
}));

vi.mock('../../../providers/Dashboard/useDashboardContext', () => ({
    default: vi.fn((selector: (context: Record<string, unknown>) => unknown) =>
        selector(mockDashboardContext.current),
    ),
}));

vi.mock('../../../providers/Dashboard/useDashboardTileStatusContext', () => ({
    default: vi.fn((selector: (context: Record<string, unknown>) => unknown) =>
        selector({ sqlChartTilesMetadata: {} }),
    ),
}));

const statusField = {
    name: 'status',
    table: 'orders',
    tableLabel: 'Orders',
    label: 'Status',
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    sql: '${TABLE}.status',
    hidden: false,
} as DashboardFilterableField;

const buildRule = (
    overrides: Partial<DashboardFilterRule> = {},
): DashboardFilterRule => ({
    id: 'status-filter',
    target: { fieldId: 'orders_status', tableName: 'orders' },
    operator: FilterOperator.EQUALS,
    values: [],
    label: 'Status',
    ...overrides,
});

const renderFilter = (filterRule: DashboardFilterRule, isOrphaned = false) =>
    renderWithProviders(
        <DashboardStoreTestProvider
            store={createDashboardTestStore({
                dashboardFilters: {
                    dimensions: [filterRule],
                    metrics: [],
                    tableCalculations: [],
                },
            })}
        >
            <Filter
                isOrphaned={isOrphaned}
                field={statusField}
                filterRule={filterRule}
                openPopoverId={undefined}
                onPopoverOpen={vi.fn()}
                onPopoverClose={vi.fn()}
                onUpdate={vi.fn()}
                onRemove={vi.fn()}
            />
        </DashboardStoreTestProvider>,
    );

const getPill = () => screen.getByRole('button', { name: /Status/ });

const context = {
    dashboard: { uuid: 'dashboard-1', filters: { dimensions: [] } },
    dashboardTiles: [],
    dashboardTabs: [],
    activeTab: undefined,
    allFilterableFields: [statusField],
    filterableFieldsByTileUuid: {},
    hiddenFilterableFieldIds: new Set<string>(),
};

describe('Filter pill in effect', () => {
    beforeEach(() => {
        mockDashboardContext.current = context;
    });

    it('marks the pill in effect when a value is set', () => {
        renderFilter(buildRule({ values: ['completed'] }));

        expect(getPill()).toHaveAttribute('data-in-effect');
        expect(getPill()).toHaveAttribute('data-temporary');
    });

    it('leaves the pill out of effect when no value is set', () => {
        renderFilter(buildRule({ values: [] }));

        expect(getPill()).not.toHaveAttribute('data-in-effect');
    });

    it('treats a disabled rule as out of effect even when it holds values', () => {
        renderFilter(buildRule({ values: ['completed'], disabled: true }));

        expect(getPill()).not.toHaveAttribute('data-in-effect');
    });

    it('leaves a pill that reaches no tile out of effect', () => {
        renderFilter(buildRule({ values: ['completed'] }), true);

        expect(getPill()).not.toHaveAttribute('data-in-effect');
    });
});

describe('Filter pill requirement mark', () => {
    beforeEach(() => {
        mockDashboardContext.current = context;
    });

    const getMark = () =>
        getPill().querySelector(
            '[data-position="left"] [data-requirement-icon]',
        );

    it.each([
        ['disabled', { disabled: true }],
        ['enabled', {}],
    ])(
        'marks an unmet %s required filter on the left and describes the pill by it',
        (_, overrides) => {
            renderFilter(
                buildRule({ required: true, values: [], ...overrides }),
            );

            expect(getMark()).toBeInTheDocument();
            expect(getPill()).toHaveAttribute('aria-describedby');
            expect(getPill()).not.toHaveAttribute('data-in-effect');
        },
    );

    it('drops the mark once a required filter has a value', () => {
        renderFilter(buildRule({ required: true, values: ['completed'] }));

        expect(getMark()).toBeNull();
        expect(getPill()).not.toHaveAttribute('aria-describedby');
        expect(getPill()).toHaveAttribute('data-in-effect');
    });
});

describe('Filter pill actions', () => {
    beforeEach(() => {
        mockDashboardContext.current = context;
    });

    const StatefulFilter = ({ onRemove }: { onRemove: () => void }) => {
        const [openPopoverId, setOpenPopoverId] = useState<string>();
        return (
            <Filter
                isOrphaned={false}
                field={statusField}
                filterRule={buildRule({ values: ['completed'] })}
                openPopoverId={openPopoverId}
                onPopoverOpen={setOpenPopoverId}
                onPopoverClose={() => setOpenPopoverId(undefined)}
                onUpdate={vi.fn()}
                onRemove={onRemove}
            />
        );
    };

    it('shows remove but no lock or drag handle, and marks itself open with its popover', () => {
        const onRemove = vi.fn();
        renderWithProviders(
            <DashboardStoreTestProvider store={createDashboardTestStore()}>
                <StatefulFilter onRemove={onRemove} />
            </DashboardStoreTestProvider>,
        );

        expect(getPill().querySelector('.tabler-icon-lock')).toBeNull();
        expect(getPill().querySelector('[data-drag-handle]')).toBeNull();
        expect(getPill()).not.toHaveAttribute('data-open');

        fireEvent.click(getPill());
        expect(getPill()).toHaveAttribute('data-open');

        const remove = getPill().querySelector(
            '[data-position="right"] .tabler-icon-x',
        );
        expect(remove).not.toBeNull();
        fireEvent.click(remove!);
        expect(onRemove).toHaveBeenCalledTimes(1);
    });
});
