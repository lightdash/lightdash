import { type LightdashProjectParameter } from '@lightdash/common';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { ParameterInput } from './ParameterInput';

// The registry key stands for its text: the built common package may predate a new key
vi.mock('../../../ee/providers/Embed/useUiStrings', () => ({
    useUiStrings: () => (key: string) => key,
}));

// The first page of options, which a looked-up value may be past
vi.mock('../../../hooks/useFieldValues', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useFieldValuesSafely: () => ({
        results: [{ value: 'app' }],
        refreshedAt: new Date(),
        refetch: vi.fn(),
    }),
}));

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
        const fromData: LightdashProjectParameter = {
            label: 'Channel',
            type: 'string',
            options: ['web'],
            default_from_dimension: {
                model: 'orders',
                dimension: 'channel',
                aggregate: 'max',
            },
        };
        const renderDataDefault = (
            parameter: LightdashProjectParameter,
            value: string | null,
            isDataDefaultUnavailable: boolean,
        ) =>
            renderWithProviders(
                <ParameterInput
                    paramKey="channel"
                    parameter={parameter}
                    value={value}
                    isDataDefaultUnavailable={isDataDefaultUnavailable}
                    onParameterChange={vi.fn()}
                />,
            );

        it('shows the fetched value as its value', async () => {
            const { getByRole, queryByText } = renderDataDefault(
                fromData,
                'web',
                false,
            );
            await waitFor(() =>
                expect(getByRole('combobox')).toHaveValue('web'),
            );
            expect(
                queryByText('parameters.dataDefaultUnavailable'),
            ).not.toBeInTheDocument();
        });

        it('shows a fetched value that is not among the listed options', async () => {
            const { getByRole } = renderWithProviders(
                <ParameterInput
                    paramKey="channel"
                    parameter={{
                        ...fromData,
                        options: undefined,
                        options_from_dimension: {
                            model: 'orders',
                            dimension: 'channel',
                        },
                    }}
                    projectUuid="project-uuid"
                    value="web"
                    onParameterChange={vi.fn()}
                />,
            );
            await waitFor(() =>
                expect(getByRole('combobox')).toHaveValue('web'),
            );
        });

        it.each([
            ['a select', fromData],
            ['a date', { ...fromData, type: 'date' as const }],
        ])(
            'shows an error under %s when the lookup returned nothing',
            (_, p) => {
                const { getByText } = renderDataDefault(p, null, true);
                expect(
                    getByText('parameters.dataDefaultUnavailable'),
                ).toBeInTheDocument();
            },
        );

        it('shows no error once the parameter has a value', () => {
            const { queryByText } = renderDataDefault(fromData, 'web', true);
            expect(
                queryByText('parameters.dataDefaultUnavailable'),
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
