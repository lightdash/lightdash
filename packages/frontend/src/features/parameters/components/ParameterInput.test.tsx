import { type LightdashProjectParameter } from '@lightdash/common';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { withExecutedDataDefaults } from '../utils/executedDataDefaults';
import { ParameterInput } from './ParameterInput';

const renderParameter = (parameter: LightdashProjectParameter) =>
    renderWithProviders(
        <ParameterInput
            paramKey="channel"
            parameter={parameter}
            value={null}
            onParameterChange={vi.fn()}
        />,
    );

const getOptionLabels = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('[role="option"]')).map(
        (option) => option.textContent,
    );

describe('ParameterInput', () => {
    describe('data default (default_from_dimension)', () => {
        const fromData = {
            label: 'Channel',
            allow_custom_values: true,
            default_from_dimension: {
                model: 'orders',
                dimension: 'channel',
                aggregate: 'max' as const,
            },
        };

        const executed = (usedValues: Record<string, string>) =>
            withExecutedDataDefaults({ channel: fromData }, [
                { references: ['channel'], usedValues },
            ]).channel;

        it('shows the value the query ran with as the default', () => {
            const { getByPlaceholderText, queryByText } = renderParameter(
                executed({ channel: 'web' }),
            );
            expect(getByPlaceholderText('web (default)')).toBeInTheDocument();
            expect(
                queryByText("Couldn't load the default value"),
            ).not.toBeInTheDocument();
        });

        it('shows the error once a referencing query ran without a value', () => {
            const { getByText } = renderParameter(executed({}));
            expect(
                getByText("Couldn't load the default value"),
            ).toBeInTheDocument();
        });

        it('shows no error before any query ran', () => {
            const { queryByText } = renderParameter(fromData);
            expect(
                queryByText("Couldn't load the default value"),
            ).not.toBeInTheDocument();
        });
    });

    it.each([
        { type: 'string' as const, default: 'all', value: 'Cancelled' },
        { type: 'number' as const, default: 0, value: 10 },
    ])(
        'selects a missing $type default as an explicit value',
        async (parameter) => {
            const onParameterChange = vi.fn();
            const { getByRole } = renderWithProviders(
                <ParameterInput
                    paramKey="status"
                    parameter={{
                        ...parameter,
                        label: 'Status',
                        options: [String(parameter.value)],
                    }}
                    value={parameter.value}
                    onParameterChange={onParameterChange}
                />,
            );
            await userEvent.click(getByRole('combobox'));
            await userEvent.click(
                getByRole('option', { name: `${parameter.default} (default)` }),
            );
            expect(onParameterChange).toHaveBeenCalledWith(
                'status',
                parameter.default,
            );
        },
    );

    it.each([
        { multiple: false, default: 'last_30d', shown: 'Last 30 days' },
        {
            multiple: true,
            default: ['last_30d', 'last_12m'],
            shown: 'Last 30 days, Last 12 months',
        },
    ])(
        'shows the default option label in the placeholder (multiple: $multiple)',
        ({ multiple, default: defaultValue, shown }) => {
            const { getByPlaceholderText } = renderParameter({
                label: 'Period',
                multiple,
                default: defaultValue,
                options: [
                    { label: 'Last 30 days', value: 'last_30d' },
                    { label: 'Last 12 months', value: 'last_12m' },
                ],
            });
            expect(
                getByPlaceholderText(`${shown} (default)`),
            ).toBeInTheDocument();
        },
    );

    it('does not duplicate an existing labelled default option', async () => {
        const { container, getByRole } = renderParameter({
            label: 'Status',
            default: 'all',
            options: [
                { label: 'All statuses', value: 'all' },
                { label: 'Cancelled', value: 'Cancelled' },
            ],
        });
        await userEvent.click(getByRole('combobox'));
        expect(getOptionLabels(container)).toEqual([
            'All statuses',
            'Cancelled',
        ]);
    });

    it('includes missing multi-value defaults once', async () => {
        const { container, getByRole } = renderParameter({
            label: 'Status',
            multiple: true,
            default: ['all', 'all', 'Cancelled'],
            options: ['Cancelled'],
        });
        await userEvent.click(getByRole('combobox'));
        expect(getOptionLabels(container)).toEqual([
            'Cancelled',
            'all (default)',
        ]);
    });

    it.each([false, true])(
        'shows the scrollbar without hovering or scrolling (multiple=%s)',
        async (multiple) => {
            const { container, getByRole } = renderParameter({
                label: 'Channel',
                multiple,
                options: Array.from(
                    { length: 30 },
                    (_, index) => `Option ${index}`,
                ),
            });

            await userEvent.click(getByRole('combobox'));

            const scrollbar = container.querySelector(
                '.mantine-ScrollArea-scrollbar[data-orientation="vertical"]',
            );
            expect(scrollbar).toBeInTheDocument();
            expect(scrollbar).not.toHaveAttribute('data-state', 'hidden');
        },
    );

    it('renders plain options in the order they were authored', async () => {
        const { container, getByRole } = renderParameter({
            label: 'Channel',
            options: ['Global', 'sub_channel', 'Alpha'],
        });

        await userEvent.click(getByRole('combobox'));

        expect(getOptionLabels(container)).toEqual([
            'Global',
            'sub_channel',
            'Alpha',
        ]);
    });

    it('renders labelled options in the order they were authored', async () => {
        const { container, getByRole } = renderParameter({
            label: 'Channel',
            options: [
                { label: 'Zebra', value: 'z' },
                { label: 'Apple', value: 'a' },
            ],
        });

        await userEvent.click(getByRole('combobox'));

        expect(getOptionLabels(container)).toEqual(['Zebra', 'Apple']);
    });
});
