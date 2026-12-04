import {
    CustomDimensionType,
    DimensionType,
    DashboardTileTypes,
    FieldType,
    FilterOperator,
    type CustomSqlDimension,
    type DashboardFilterableField,
    type FilterableDimension,
    type DashboardFilterRule,
    type DashboardFilters,
    type DashboardTile,
} from '@lightdash/common';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDashboardTestStore } from '../../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../../testing/DashboardStoreTestProvider';
import { renderWithProviders as renderWithAppProviders } from '../../../testing/testUtils';
import FilterConfiguration from './index';

vi.mock('../../../providers/Dashboard/useDashboardTileStatusContext', () => ({
    default: vi.fn((selector) => selector({ sqlChartTilesMetadata: {} })),
}));

const mockDashboardContext = vi.hoisted(() => ({
    current: {
        allFilterableFieldsMap: {},
        allFilterableMetricsMap: {},
    },
}));

let dashboardFilters: DashboardFilters = {
    dimensions: [],
    metrics: [],
    tableCalculations: [],
};

const renderWithProviders = (ui: ReactElement) =>
    renderWithAppProviders(
        <DashboardStoreTestProvider
            store={createDashboardTestStore({ dashboardFilters })}
        >
            {ui}
        </DashboardStoreTestProvider>,
    );

vi.mock('../../../providers/Dashboard/useDashboardContext', () => ({
    default: vi.fn((selector) => selector(mockDashboardContext.current)),
}));

vi.mock('../../../components/common/Filters/useFiltersContext', () => ({
    default: vi.fn(() => ({
        projectUuid: 'test-project-uuid',
        getAutocompleteFilterGroup: vi.fn(() => undefined),
        getField: vi.fn(() => undefined),
        parameterValues: {},
    })),
}));

vi.mock('../../../hooks/useFieldValues', () => ({
    MAX_AUTOCOMPLETE_RESULTS: 100,
    useFieldValues: vi.fn(() => ({
        isInitialLoading: false,
        results: [],
        refreshedAt: new Date(),
        refetch: vi.fn(),
        reset: vi.fn(),
        error: null,
        isError: false,
    })),
}));

const mockField = {
    name: 'first_name',
    type: DimensionType.STRING,
    table: 'customers',
    tableLabel: 'Customers',
    label: 'First name',
    fieldType: FieldType.DIMENSION,
    sql: 'first_name',
    hidden: false,
} as unknown as FilterableDimension;

const mockTimestampField = {
    ...mockField,
    name: 'created_at',
    type: DimensionType.TIMESTAMP,
    table: 'orders',
    tableLabel: 'Orders',
    label: 'Created at',
    sql: 'created_at',
} as unknown as DashboardFilterableField;

const anyValueRule: DashboardFilterRule = {
    id: 'filter-1',
    target: {
        fieldId: 'customers_first_name',
        tableName: 'customers',
    },
    operator: FilterOperator.EQUALS,
    values: [],
    disabled: true,
    label: undefined,
};

// In edit mode a disabled rule hides its value input
const enabledAnyValueRule: DashboardFilterRule = {
    ...anyValueRule,
    disabled: false,
};

describe('FilterConfiguration', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        dashboardFilters = {
            dimensions: [],
            metrics: [],
            tableCalculations: [],
        };
    });

    it.each(['hover', 'focus', 'touch'])(
        'shows the selected field description on %s',
        async (interaction) => {
            const user = userEvent.setup();
            const description = 'The first name supplied by the customer.';
            renderWithProviders(
                <FilterConfiguration
                    tiles={[]}
                    tabs={[]}
                    availableTileFilters={{}}
                    field={{ ...mockField, description }}
                    defaultFilterRule={anyValueRule}
                    onSave={vi.fn()}
                />,
            );

            expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
            const info = screen.getByRole('button', { name: description });
            if (interaction === 'hover') {
                await user.hover(info);
            } else if (interaction === 'focus') {
                info.focus();
            } else {
                await user.pointer({ keys: '[TouchA]', target: info });
            }
            expect(await screen.findByRole('tooltip')).toHaveTextContent(
                description,
            );
        },
    );

    it.each([undefined, '', '   '])(
        'hides the info icon when the field description is %j',
        (description) => {
            const { container } = renderWithProviders(
                <FilterConfiguration
                    tiles={[]}
                    tabs={[]}
                    availableTileFilters={{}}
                    field={{ ...mockField, description }}
                    defaultFilterRule={anyValueRule}
                    onSave={vi.fn()}
                />,
            );

            expect(
                container.querySelector('.tabler-icon-info-circle'),
            ).not.toBeInTheDocument();
        },
    );

    it('saves a filter on a chart custom SQL dimension with its tile target', async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        const onSave = vi.fn();
        const customDimension: CustomSqlDimension = {
            id: 'region_group',
            name: 'Region group',
            table: 'customers',
            type: CustomDimensionType.SQL,
            sql: '${customers.region}',
            dimensionType: DimensionType.STRING,
        };
        const rule: DashboardFilterRule = {
            id: 'filter-1',
            target: { fieldId: 'region_group', tableName: 'customers' },
            tileTargets: {
                'tile-1': { fieldId: 'region_group', tableName: 'customers' },
            },
            operator: FilterOperator.EQUALS,
            values: ['north'],
            disabled: false,
            label: undefined,
        };

        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                field={customDimension}
                availableTileFilters={{ 'tile-1': [customDimension] }}
                defaultFilterRule={rule}
                onSave={onSave}
            />,
        );

        expect(screen.getByText('Region group')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Apply' }));

        await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
        expect(onSave).toHaveBeenCalledWith(
            expect.objectContaining({
                target: expect.objectContaining({ fieldId: 'region_group' }),
                tileTargets: {
                    'tile-1': {
                        fieldId: 'region_group',
                        tableName: 'customers',
                    },
                },
            }),
        );
    });

    it.each(['pointer', 'keyboard'])(
        'saves a value still being typed once when Apply is activated with %s',
        async (activation) => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const onSave = vi.fn();
            const ruleWithValue: DashboardFilterRule = {
                ...anyValueRule,
                disabled: false,
                values: ['eve'],
            };

            renderWithProviders(
                <FilterConfiguration
                    tiles={[]}
                    tabs={[]}
                    availableTileFilters={{}}
                    field={mockField}
                    defaultFilterRule={ruleWithValue}
                    originalFilterRule={ruleWithValue}
                    onSave={onSave}
                />,
            );

            const input = document.querySelector(
                'input[data-autofocus]',
            ) as HTMLInputElement;
            expect(input).toBeTruthy();

            fireEvent.focus(input);
            await user.type(input, 'adam');

            const applyButton = screen.getByRole('button', { name: 'Apply' });
            if (activation === 'keyboard') {
                applyButton.focus();
                await user.keyboard('{Enter}');
            } else {
                await user.click(applyButton);
            }

            await waitFor(() => {
                expect(onSave).toHaveBeenCalledTimes(1);
            });

            expect(onSave).toHaveBeenCalledWith(
                expect.objectContaining({ values: ['eve', 'adam'] }),
            );
            expect(onSave).toHaveBeenCalledTimes(1);
        },
    );

    it('applies a null-only selection, then waits for a value once it is removed', async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        const onSave = vi.fn();

        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockField}
                defaultFilterRule={enabledAnyValueRule}
                originalFilterRule={enabledAnyValueRule}
                onSave={onSave}
            />,
        );

        const input = document.querySelector(
            'input[data-autofocus]',
        ) as HTMLInputElement;
        await user.click(input);
        await user.click(
            screen.getByRole('option', { name: '(null)', hidden: true }),
        );
        await user.click(screen.getByRole('button', { name: 'Apply' }));

        expect(onSave).toHaveBeenLastCalledWith(
            expect.objectContaining({
                operator: FilterOperator.EQUALS,
                values: [],
                includeNull: true,
                disabled: false,
            }),
        );

        await user.click(screen.getByRole('button', { name: 'Remove (null)' }));

        // An enabled rule with no value and no null cannot apply in edit mode
        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
        expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('allows changing between multiple and single values', async () => {
        const user = userEvent.setup();

        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockField}
                defaultFilterRule={anyValueRule}
                originalFilterRule={anyValueRule}
                onSave={vi.fn()}
            />,
        );

        const toggle = screen.getByRole('button', {
            name: 'Multiple values',
        });
        const rightSection = toggle.closest<HTMLElement>(
            '[data-position="right"]',
        );
        expect(
            rightSection?.parentElement?.style.getPropertyValue(
                '--input-right-section-pointer-events',
            ),
        ).toBe('all');

        await user.click(toggle);

        expect(
            screen.getByRole('button', { name: 'Single value' }),
        ).toBeVisible();
    });

    it('preserves a timestamp value when changing to is between', async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        const onSave = vi.fn();
        const timestampValue = '2024-11-01T10:00:00-05:00';
        const timestampRule: DashboardFilterRule = {
            ...anyValueRule,
            target: {
                fieldId: 'orders_created_at',
                tableName: 'orders',
            },
            values: [timestampValue],
            disabled: false,
        };

        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockTimestampField}
                defaultFilterRule={timestampRule}
                originalFilterRule={timestampRule}
                onSave={onSave}
            />,
        );

        await user.click(screen.getByDisplayValue('is'));
        await user.click(
            await screen.findByRole('option', { name: 'is between' }),
        );
        // The end calendar opens on the current month
        const endDay = dayjs().date(20);
        await user.click(
            screen.getByRole('button', { name: /End date/, hidden: true }),
        );
        await user.click(
            await screen.findByRole('button', {
                name: endDay.format('D MMMM YYYY'),
                hidden: true,
            }),
        );
        fireEvent.mouseDown(screen.getByRole('button', { name: 'Apply' }));

        await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
        const { operator, values } = onSave.mock.calls[0][0];
        expect(operator).toBe(FilterOperator.IN_BETWEEN);
        expect(values).toHaveLength(2);
        expect(dayjs(values[0]).valueOf()).toBe(
            dayjs(timestampValue).valueOf(),
        );
        expect(String(values[1])).toMatch(
            new RegExp(`^${endDay.format('YYYY-MM-DD')}`),
        );
    });

    it('keeps the required toggle on and lists rule siblings for a rule member', () => {
        const memberRule: DashboardFilterRule = {
            ...anyValueRule,
            requiredGroupId: 'group-1',
        };
        const otherMemberRule: DashboardFilterRule = {
            id: 'filter-2',
            target: {
                fieldId: 'customers_last_name',
                tableName: 'customers',
            },
            operator: FilterOperator.EQUALS,
            values: [],
            disabled: true,
            label: 'Last name',
            requiredGroupId: 'group-1',
        };
        dashboardFilters.dimensions = [memberRule, otherMemberRule];

        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockField}
                defaultFilterRule={memberRule}
                originalFilterRule={memberRule}
                onSave={vi.fn()}
            />,
        );

        const requiredSwitch = screen.getByLabelText('Required');
        expect(requiredSwitch).toBeEnabled();
        expect(requiredSwitch).toBeChecked();
        expect(screen.getByText(/Shares a rule/)).toBeInTheDocument();
        expect(screen.getByText('Last name')).toBeInTheDocument();
    });

    it('restores rule membership when the required toggle is turned off and back on', async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        const onSave = vi.fn();
        const memberRule: DashboardFilterRule = {
            ...anyValueRule,
            requiredGroupId: 'group-1',
        };
        const otherMemberRule: DashboardFilterRule = {
            id: 'filter-2',
            target: {
                fieldId: 'customers_last_name',
                tableName: 'customers',
            },
            operator: FilterOperator.EQUALS,
            values: [],
            disabled: true,
            label: 'Last name',
            requiredGroupId: 'group-1',
        };
        dashboardFilters.dimensions = [memberRule, otherMemberRule];

        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockField}
                defaultFilterRule={memberRule}
                originalFilterRule={memberRule}
                onSave={onSave}
            />,
        );

        const requiredSwitch = screen.getByLabelText('Required');
        await user.click(requiredSwitch);
        expect(requiredSwitch).not.toBeChecked();

        await user.click(requiredSwitch);
        expect(requiredSwitch).toBeChecked();
        expect(screen.getByText(/Shares a rule/)).toBeInTheDocument();

        fireEvent.mouseDown(screen.getByRole('button', { name: 'Apply' }));

        await waitFor(() => {
            expect(onSave).toHaveBeenCalledTimes(1);
        });
        expect(onSave).toHaveBeenCalledWith(
            expect.objectContaining({
                required: false,
                requiredGroupId: 'group-1',
            }),
        );
    });

    it('drops the default value when required is toggled on and off', async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        const defaultValueRule: DashboardFilterRule = {
            ...anyValueRule,
            disabled: false,
            values: ['Ada'],
        };

        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockField}
                defaultFilterRule={defaultValueRule}
                originalFilterRule={defaultValueRule}
                onSave={vi.fn()}
            />,
        );

        expect(screen.getAllByText('Ada').length).toBeGreaterThan(0);
        const requiredSwitch = screen.getByLabelText('Required');
        await user.click(requiredSwitch);
        await user.click(requiredSwitch);
        expect(requiredSwitch).not.toBeChecked();
        expect(screen.queryByText('Ada')).not.toBeInTheDocument();
    });

    it('allows applying when required is toggled on a filter with default value enabled but no value set', async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        const onSave = vi.fn();
        const emptyDefaultValueRule: DashboardFilterRule = {
            ...anyValueRule,
            disabled: false,
        };

        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockField}
                defaultFilterRule={emptyDefaultValueRule}
                originalFilterRule={emptyDefaultValueRule}
                onSave={onSave}
            />,
        );

        await user.click(screen.getByLabelText('Required'));

        const applyButton = screen.getByRole('button', { name: 'Apply' });
        expect(applyButton).toBeEnabled();
        fireEvent.mouseDown(applyButton);

        await waitFor(() => {
            expect(onSave).toHaveBeenCalledTimes(1);
        });
        expect(onSave).toHaveBeenCalledWith(
            expect.objectContaining({ required: true, disabled: true }),
        );
    });

    it('keeps Apply available when a required filter temporary value is cleared', async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        const onSave = vi.fn();
        const requiredWithTemporaryValue: DashboardFilterRule = {
            ...anyValueRule,
            disabled: false,
            required: true,
            values: ['adam'],
        };

        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockField}
                defaultFilterRule={requiredWithTemporaryValue}
                originalFilterRule={requiredWithTemporaryValue}
                onSave={onSave}
            />,
        );

        const input = document.querySelector(
            'input[data-autofocus="true"]',
        ) as HTMLInputElement;
        expect(input).toBeTruthy();
        fireEvent.focus(input);
        await user.type(input, '{Backspace}');

        const applyButton = screen.getByRole('button', { name: 'Apply' });
        expect(applyButton).toBeEnabled();
        fireEvent.mouseDown(applyButton);

        await waitFor(() => {
            expect(onSave).toHaveBeenCalledTimes(1);
        });
        expect(onSave).toHaveBeenCalledWith(
            expect.objectContaining({ disabled: true, values: [] }),
        );
    });

    it('shows an enabled unchecked required toggle when the filter is not part of a rule', () => {
        renderWithProviders(
            <FilterConfiguration
                tiles={[]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockField}
                defaultFilterRule={anyValueRule}
                originalFilterRule={anyValueRule}
                onSave={vi.fn()}
            />,
        );

        const requiredSwitch = screen.getByLabelText('Required');
        expect(requiredSwitch).toBeEnabled();
        expect(requiredSwitch).not.toBeChecked();
        expect(screen.getByText('Required')).toBeInTheDocument();
    });

    it('allows excluding and restoring a Data App tile filter target', async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        const onSave = vi.fn();
        const activeRule: DashboardFilterRule = {
            ...anyValueRule,
            values: ['Adam'],
            disabled: false,
        };
        const dataAppTile = {
            uuid: 'data-app-tile-1',
            type: DashboardTileTypes.DATA_APP,
            x: 0,
            y: 0,
            h: 1,
            w: 1,
            tabUuid: null,
            properties: {
                appUuid: 'data-app-1',
                title: 'Customer data app',
            },
        } satisfies DashboardTile;

        renderWithProviders(
            <FilterConfiguration
                tiles={[dataAppTile]}
                tabs={[]}
                availableTileFilters={{}}
                field={mockField}
                defaultFilterRule={activeRule}
                originalFilterRule={activeRule}
                onSave={onSave}
            />,
        );

        await user.click(screen.getByRole('tab', { name: 'Tiles' }));

        const dataAppCheckbox = screen.getByRole('checkbox', {
            name: 'Customer data app',
        });
        expect(dataAppCheckbox).toBeEnabled();
        expect(dataAppCheckbox).toBeChecked();

        await user.click(dataAppCheckbox);
        fireEvent.mouseDown(screen.getByRole('button', { name: 'Apply' }));

        await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
        expect(onSave).toHaveBeenLastCalledWith(
            expect.objectContaining({
                tileTargets: { 'data-app-tile-1': false },
            }),
        );

        await user.click(screen.getByRole('tab', { name: 'Tiles' }));
        await user.click(
            screen.getByRole('checkbox', { name: 'Customer data app' }),
        );
        fireEvent.mouseDown(screen.getByRole('button', { name: 'Apply' }));

        await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
        expect(onSave).toHaveBeenLastCalledWith(
            expect.objectContaining({ tileTargets: {} }),
        );
    });

    it("keeps a merged tile's per-source fields when Select all goes off and on", async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        const onSave = vi.fn();
        const mergedTile = {
            uuid: 'merged-tile',
            type: DashboardTileTypes.SAVED_CHART,
            x: 0,
            y: 0,
            h: 1,
            w: 1,
            tabUuid: null,
            properties: {
                savedChartUuid: 'chart-1',
                title: 'Merged chart',
            },
        } satisfies DashboardTile;
        const target = {
            fieldId: 'customers_first_name',
            tableName: 'customers',
        };
        const sources = {
            customers: target,
            payments: { fieldId: 'payments_name', tableName: 'payments' },
        };
        const savedRule: DashboardFilterRule = {
            ...anyValueRule,
            values: ['adam'],
            disabled: false,
            tileTargets: { 'merged-tile': { ...target, sources } },
        };

        renderWithProviders(
            <FilterConfiguration
                tiles={[mergedTile]}
                tabs={[]}
                availableTileFilters={{ 'merged-tile': [mockField] }}
                field={mockField}
                defaultFilterRule={savedRule}
                originalFilterRule={savedRule}
                onSave={onSave}
            />,
        );

        await user.click(screen.getByRole('tab', { name: 'Tiles' }));
        const selectAll = () =>
            screen.getByRole('checkbox', { name: /Select all/ });
        await user.click(selectAll());
        await user.click(selectAll());
        fireEvent.mouseDown(screen.getByRole('button', { name: 'Apply' }));

        await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
        expect(onSave).toHaveBeenLastCalledWith(
            expect.objectContaining({
                tileTargets: { 'merged-tile': { ...target, sources } },
            }),
        );
    });
});
