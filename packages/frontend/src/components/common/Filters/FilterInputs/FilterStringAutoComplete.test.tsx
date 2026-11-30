import {
    DimensionType,
    FieldType,
    type FilterableItem,
} from '@lightdash/common';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFieldValues } from '../../../../hooks/useFieldValues';
import { renderWithProviders } from '../../../../testing/testUtils';
import FilterStringAutoComplete from './FilterStringAutoComplete';

// Mock the hooks
vi.mock('../useFiltersContext', () => ({
    default: vi.fn(() => ({
        projectUuid: 'test-project-uuid',
        getAutocompleteFilterGroup: vi.fn(() => undefined),
        parameterValues: {},
    })),
}));

vi.mock('../../../../hooks/useFieldValues', () => ({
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

const mockField: FilterableItem = {
    name: 'test_field',
    type: DimensionType.STRING,
    table: 'test_table',
    tableLabel: 'Test Table',
    label: 'Test Field',
    fieldType: FieldType.DIMENSION,
    sql: 'test_field',
    hidden: false,
};

const createValues = (count: number) =>
    Array.from({ length: count }, (_, i) => `value-${i}`);

const createFieldValuesMock = (isInitialLoading = false) =>
    ({
        isInitialLoading,
        results: [],
        refreshedAt: new Date(),
        refetch: vi.fn(),
        reset: vi.fn(),
        error: null,
        isError: false,
    }) as unknown as ReturnType<typeof useFieldValues>;

describe('FilterStringAutoComplete', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useFieldValues).mockReturnValue(createFieldValuesMock());
    });

    it('shows the value-list scrollbar without hovering or scrolling', async () => {
        const { container } = renderWithProviders(
            <FilterStringAutoComplete
                filterId="test-filter"
                field={{
                    ...mockField,
                    filterAutocomplete: {
                        fetchFromWarehouse: false,
                        values: createValues(30).map((value) => ({ value })),
                    },
                }}
                values={[]}
                suggestions={[]}
                onChange={vi.fn()}
            />,
        );

        await userEvent.click(screen.getByRole('textbox'));

        const scrollbar = container.querySelector(
            '.mantine-ScrollArea-scrollbar[data-orientation="vertical"]',
        );
        expect(scrollbar).toBeInTheDocument();
        expect(scrollbar).not.toHaveAttribute('data-state', 'hidden');
    });

    describe('manual entry when there is nothing to autocomplete', () => {
        // No warehouse fetch and no curated values → nothing to suggest
        const fieldWithDisabledAutocomplete: FilterableItem = {
            ...mockField,
            filterAutocomplete: {
                fetchFromWarehouse: false,
            },
        };

        it('shows no dropdown when autocomplete is disabled', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={fieldWithDisabledAutocomplete}
                    values={[]}
                    suggestions={[]}
                    onChange={vi.fn()}
                    showNullOption
                />,
            );

            const input = screen.getByRole('textbox');
            await user.click(input);
            await user.type(input, 'some value');

            expect(screen.queryByRole('option')).not.toBeInTheDocument();
            expect(screen.queryByText('(null)')).not.toBeInTheDocument();
        });

        it('adds the typed value on Enter when autocomplete is disabled', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const onChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={fieldWithDisabledAutocomplete}
                    values={[]}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            const input = screen.getByRole('textbox');
            await user.click(input);
            await user.type(input, 'credit_card{Enter}');

            expect(onChange).toHaveBeenCalledWith(['credit_card']);
        });
    });

    describe('truncation behavior', () => {
        it('shows "+N more" pill when values exceed inline limit', async () => {
            const values = createValues(100);
            const onChange = vi.fn();

            const { container } = renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={values}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            // Should show the "+50 more" pill
            expect(
                within(container).getByRole('button', {
                    name: 'Manage 50 more filter values',
                }),
            ).toBeInTheDocument();
        });

        it('shows all values when below inline limit', async () => {
            const values = createValues(10);
            const onChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={values}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            // Should not show "+N more" pill
            expect(
                screen.queryByRole('button', {
                    name: /Manage .* more filter values/,
                }),
            ).not.toBeInTheDocument();

            // All values should be visible
            values.forEach((value) => {
                expect(
                    screen.getByRole('button', { name: `Remove ${value}` }),
                ).toBeInTheDocument();
            });
        });
    });

    describe('data preservation in truncated mode', () => {
        it('preserves hidden values when removing a displayed value', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const values = createValues(100);
            const onChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={values}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            await user.click(
                screen.getByRole('button', { name: 'Remove value-0' }),
            );

            // onChange should be called with 99 values (all except value-0)
            await waitFor(() => {
                expect(onChange).toHaveBeenCalled();
            });

            const calledWith = onChange.mock.calls[0][0];
            expect(calledWith).toHaveLength(99);
            expect(calledWith).not.toContain('value-0');
            // Hidden values should be preserved
            expect(calledWith).toContain('value-50');
            expect(calledWith).toContain('value-99');
        });

        it('preserves hidden values when adding a new value via keyboard', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const values = createValues(60);
            const onChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={values}
                    suggestions={['new-suggestion']}
                    onChange={onChange}
                />,
            );

            // Focus on the input using fireEvent (bypasses pointer-events check)
            const input = screen.getByRole('textbox');
            fireEvent.focus(input);

            // Type a new value and press Enter
            await user.type(input, 'brand-new-value{Enter}');

            await waitFor(() => {
                expect(onChange).toHaveBeenCalled();
            });

            const calledWith = onChange.mock.calls[0][0];
            // Should have original 60 + 1 new = 61 values
            expect(calledWith).toHaveLength(61);
            expect(calledWith).toContain('brand-new-value');
            // Hidden values should be preserved
            expect(calledWith).toContain('value-50');
            expect(calledWith).toContain('value-59');
        });

        it('removes a selected hidden value from the dropdown without dropping other values', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const values = createValues(100);
            const onChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={values}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            await user.click(screen.getByRole('textbox'));
            await user.click(
                screen.getByRole('option', {
                    name: 'value-75',
                    hidden: true,
                }),
            );

            expect(onChange).toHaveBeenCalledWith(
                values.filter((value) => value !== 'value-75'),
            );
        });
    });

    describe('selection behavior', () => {
        it('replaces a single value once without recommitting it on blur', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const onChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={['old-value']}
                    suggestions={[]}
                    onChange={onChange}
                    singleValue
                />,
            );

            const input = screen.getByRole('textbox');
            fireEvent.focus(input);
            await user.type(input, 'new-value{Enter}');

            expect(onChange).toHaveBeenCalledTimes(1);
            expect(onChange).toHaveBeenCalledWith(['new-value']);
        });

        it('toggles the null option without changing real values', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const onChange = vi.fn();
            const onIncludeNullChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={['value-1']}
                    suggestions={[]}
                    onChange={onChange}
                    showNullOption
                    includeNull={false}
                    onIncludeNullChange={onIncludeNullChange}
                />,
            );

            await user.click(screen.getByRole('textbox'));
            await user.click(
                screen.getByRole('option', {
                    name: '(null)',
                    hidden: true,
                }),
            );

            expect(onIncludeNullChange).toHaveBeenCalledWith(true);
            expect(onChange).not.toHaveBeenCalled();
        });

        it('hides the unselected null option while field values are initially loading', async () => {
            vi.mocked(useFieldValues).mockReturnValue(
                createFieldValuesMock(true),
            );

            const user = userEvent.setup({ pointerEventsCheck: 0 });

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={[]}
                    suggestions={[]}
                    onChange={vi.fn()}
                    showNullOption
                    includeNull={false}
                    onIncludeNullChange={vi.fn()}
                />,
            );

            await user.click(screen.getByRole('textbox'));

            expect(screen.getByText('Loading...')).toBeInTheDocument();
            expect(
                screen.queryByRole('option', {
                    name: '(null)',
                    hidden: true,
                }),
            ).not.toBeInTheDocument();
        });

        it('preserves a selected null value while field values are initially loading', () => {
            vi.mocked(useFieldValues).mockReturnValue(
                createFieldValuesMock(true),
            );

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={[]}
                    suggestions={[]}
                    onChange={vi.fn()}
                    showNullOption
                    includeNull
                    onIncludeNullChange={vi.fn()}
                />,
            );

            expect(
                screen.getByRole('button', { name: 'Remove (null)' }),
            ).toBeInTheDocument();
        });

        it('shows the null option after the initial field value request settles with an error', async () => {
            vi.mocked(useFieldValues).mockReturnValue({
                ...createFieldValuesMock(),
                isError: true,
                error: {
                    error: { message: 'Unable to load field values' },
                },
            } as ReturnType<typeof useFieldValues>);

            const user = userEvent.setup({ pointerEventsCheck: 0 });

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={[]}
                    suggestions={[]}
                    onChange={vi.fn()}
                    showNullOption
                    includeNull={false}
                    onIncludeNullChange={vi.fn()}
                />,
            );

            await user.click(screen.getByRole('textbox'));

            expect(
                screen.getByRole('option', {
                    name: '(null)',
                    hidden: true,
                }),
            ).toBeInTheDocument();
        });

        const renderPlumSearch = async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const onChange = vi.fn();
            vi.mocked(useFieldValues).mockReturnValue({
                ...createFieldValuesMock(),
                results: ['red plum', 'black plum'].map((value) => ({
                    value,
                    label: value,
                })),
            } as unknown as ReturnType<typeof useFieldValues>);

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={[]}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            const input = screen.getByRole('textbox');
            await user.click(input);
            await user.type(input, 'plum');
            return { user, onChange, input };
        };

        const pickRedPlum = (user: ReturnType<typeof userEvent.setup>) =>
            user.click(
                screen.getByRole('option', { name: 'red plum', hidden: true }),
            );

        it('keeps the list open and the search typed after a pick', async () => {
            const { user, onChange, input } = await renderPlumSearch();
            await pickRedPlum(user);

            expect(onChange).toHaveBeenLastCalledWith(['red plum']);
            expect(input).toHaveValue('plum');
            expect(
                screen.getByRole('option', { name: 'black plum' }),
            ).toBeVisible();
        });

        it('does not add a search already used for a pick on blur', async () => {
            const { user, onChange, input } = await renderPlumSearch();
            await pickRedPlum(user);
            fireEvent.blur(input);

            expect(onChange).toHaveBeenCalledTimes(1);
            expect(onChange).toHaveBeenCalledWith(['red plum']);
        });

        it('adds text typed after a pick on blur', async () => {
            const { user, onChange, input } = await renderPlumSearch();
            await pickRedPlum(user);
            await user.clear(input);
            await user.type(input, 'kiwi');
            fireEvent.blur(input);

            expect(onChange).toHaveBeenLastCalledWith(['kiwi']);
        });

        it('ignores Enter after a keyboard pick', async () => {
            const { user, onChange } = await renderPlumSearch();
            await user.keyboard('{ArrowDown}{Enter}');
            expect(onChange).toHaveBeenCalledWith(['red plum']);
            await user.keyboard('{Enter}');

            expect(onChange).toHaveBeenCalledTimes(1);
        });

        it('ignores Enter after a mouse pick', async () => {
            const { user, onChange } = await renderPlumSearch();
            await pickRedPlum(user);
            await user.keyboard('{Enter}');

            expect(onChange).toHaveBeenCalledTimes(1);
            expect(onChange).toHaveBeenCalledWith(['red plum']);
        });

        it('preserves dropdown lifecycle callbacks', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const onDropdownOpen = vi.fn();
            const onDropdownClose = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={[]}
                    suggestions={[]}
                    onChange={vi.fn()}
                    onDropdownOpen={onDropdownOpen}
                    onDropdownClose={onDropdownClose}
                />,
            );

            const input = screen.getByRole('textbox');
            await user.click(input);
            fireEvent.blur(input);

            expect(onDropdownOpen).toHaveBeenCalled();
            expect(onDropdownClose).toHaveBeenCalled();
        });
    });

    describe('cached results footer', () => {
        it.each([
            [true, true],
            [false, false],
        ])(
            'with cached results %s, shows the refresh footer: %s',
            async (hasCachedResults, isShown) => {
                const user = userEvent.setup({ pointerEventsCheck: 0 });
                vi.mocked(useFieldValues).mockReturnValue({
                    ...createFieldValuesMock(),
                    hasCachedResults,
                });

                renderWithProviders(
                    <FilterStringAutoComplete
                        filterId="test-filter"
                        field={mockField}
                        values={[]}
                        suggestions={[]}
                        onChange={vi.fn()}
                    />,
                );

                await user.click(screen.getByRole('textbox'));

                expect(screen.queryAllByText(/Results loaded at/)).toHaveLength(
                    isShown ? 1 : 0,
                );
            },
        );
    });

    describe('suggestion errors', () => {
        const apiError = (name: string, message: string) => ({
            status: 'error' as const,
            error: { name, statusCode: 400, message, data: {} },
        });

        const renderWithError = (error: unknown, refetch = vi.fn()) => {
            vi.mocked(useFieldValues).mockReturnValue({
                ...createFieldValuesMock(),
                isError: true,
                error,
                refetch: refetch.mockResolvedValue(undefined),
            } as unknown as ReturnType<typeof useFieldValues>);

            return renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={[]}
                    suggestions={[]}
                    onChange={vi.fn()}
                />,
            );
        };

        it('explains a configuration failure without offering a retry', async () => {
            const refetch = vi.fn();
            renderWithError(
                apiError('NotFoundError', 'Explore orders does not exist'),
                refetch,
            );
            const user = userEvent.setup({ pointerEventsCheck: 0 });

            const indicator = screen.getByRole('button', {
                name: "Suggestions unavailable: this field's autocomplete isn't set up correctly.",
            });
            await user.click(indicator);
            expect(refetch).not.toHaveBeenCalled();

            fireEvent.mouseEnter(indicator);

            expect(
                await screen.findByText(
                    "Suggestions unavailable: this field's autocomplete isn't set up correctly.",
                ),
            ).toBeInTheDocument();
            expect(
                screen.getByText('Explore orders does not exist'),
            ).toBeInTheDocument();
            expect(
                screen.getByText(
                    'Your filter still applies. Type a value and press Enter.',
                ),
            ).toBeInTheDocument();
            expect(
                screen.queryByRole('button', {
                    name: 'Try again',
                    hidden: true,
                }),
            ).not.toBeInTheDocument();
        });

        it('offers a retry for warehouse failures and refetches on click', async () => {
            const refetch = vi.fn();
            renderWithError(
                apiError('WarehouseQueryError', 'permission denied'),
                refetch,
            );
            const user = userEvent.setup({ pointerEventsCheck: 0 });

            const retryButton = screen.getByRole('button', {
                name: 'Retry loading suggestions',
            });
            fireEvent.mouseEnter(retryButton);

            expect(
                await screen.findByText(
                    'Suggestions unavailable: the warehouse query failed.',
                ),
            ).toBeInTheDocument();
            await user.click(
                await screen.findByRole('button', {
                    name: 'Try again',
                    hidden: true,
                }),
            );

            expect(refetch).toHaveBeenCalledTimes(1);
        });
    });

    describe('commit on blur', () => {
        it('adds the typed value when the input loses focus without pressing Enter', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            const values = createValues(2);
            const onChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={values}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            const input = screen.getByRole('textbox');
            fireEvent.focus(input);
            await user.type(input, 'typed-but-not-entered');
            fireEvent.blur(input);

            await waitFor(() => {
                expect(onChange).toHaveBeenCalled();
            });

            const calledWith = onChange.mock.calls[0][0];
            expect(calledWith).toContain('typed-but-not-entered');
            expect(calledWith).toContain('value-0');
            expect(calledWith).toContain('value-1');
        });
    });

    describe('summary mode', () => {
        it('shows summary text input when values exceed summary threshold', async () => {
            const values = createValues(600);
            const onChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={values}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            // Should show summary text
            expect(
                screen.getByDisplayValue('600 values selected'),
            ).toBeInTheDocument();

            // Should not render individual value pills
            expect(screen.queryByText('value_0')).not.toBeInTheDocument();
        });
    });

    describe('manage values modal', () => {
        it('opens modal when clicking "+N more" pill', async () => {
            const values = createValues(100);
            const onChange = vi.fn();

            const { container } = renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={values}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            // Click the "+50 more" pill - use fireEvent to bypass pointer-events check
            const morePill = within(container).getByRole('button', {
                name: 'Manage 50 more filter values',
            });
            fireEvent.mouseDown(morePill);

            // Modal should open
            await waitFor(() => {
                expect(
                    screen.getByText('Manage filter values'),
                ).toBeInTheDocument();
            });
        });

        it('opens modal from summary mode by clicking the input', async () => {
            const user = userEvent.setup({ pointerEventsCheck: 0 });
            // Use > 500 values to trigger summary mode
            const values = createValues(600);
            const onChange = vi.fn();

            renderWithProviders(
                <FilterStringAutoComplete
                    filterId="test-filter"
                    field={mockField}
                    values={values}
                    suggestions={[]}
                    onChange={onChange}
                />,
            );

            // In summary mode, clicking the input opens the modal
            const summaryInput = screen.getByDisplayValue(
                '600 values selected',
            );
            await user.click(summaryInput);

            // Modal should open
            await waitFor(() => {
                expect(
                    screen.getByText('Manage filter values'),
                ).toBeInTheDocument();
            });
        });
    });
});
