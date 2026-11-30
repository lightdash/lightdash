import { Button } from '@mantine/core';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { MultiSelectCombobox } from './MultiSelectCombobox';

const defaultProps = {
    options: [{ value: 'chart-1', label: 'Chart one' }],
    value: [] as string[],
    searchValue: '',
    onSearchChange: vi.fn(),
    onValueRemove: vi.fn(),
    onOptionSubmit: vi.fn(),
};

describe('MultiSelectCombobox', () => {
    it('keeps its list open after a pick', async () => {
        renderWithProviders(<MultiSelectCombobox {...defaultProps} />);
        fireEvent.focus(screen.getByRole('textbox'));
        await userEvent.click(
            screen.getByRole('option', { name: 'Chart one' }),
        );
        expect(screen.getByRole('option', { name: 'Chart one' })).toBeVisible();
    });

    it('keeps the search after a pick only when asked to', async () => {
        const onSearchChange = vi.fn();
        const { unmount } = renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                onSearchChange={onSearchChange}
            />,
        );
        fireEvent.focus(screen.getByRole('textbox'));
        await userEvent.click(
            screen.getByRole('option', { name: 'Chart one' }),
        );
        expect(onSearchChange).toHaveBeenCalledWith('');
        unmount();
        onSearchChange.mockClear();

        renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                onSearchChange={onSearchChange}
                clearSearchOnOptionSubmit={false}
            />,
        );
        fireEvent.focus(screen.getByRole('textbox'));
        await userEvent.click(
            screen.getByRole('option', { name: 'Chart one' }),
        );
        expect(onSearchChange).not.toHaveBeenCalled();
    });

    it('opens its list on focus by default', () => {
        renderWithProviders(<MultiSelectCombobox {...defaultProps} />);
        fireEvent.focus(screen.getByRole('textbox'));
        expect(screen.getByRole('listbox')).toBeInTheDocument();
    });

    it.each([
        [
            'ArrowDown',
            (input: HTMLElement) =>
                fireEvent.keyDown(input, {
                    key: 'ArrowDown',
                    code: 'ArrowDown',
                }),
        ],
        ['a click', (input: HTMLElement) => fireEvent.click(input)],
        [
            'typing',
            (input: HTMLElement) =>
                fireEvent.change(input, { target: { value: 'c' } }),
        ],
    ])(
        'with openOnFocus off, stays shut on focus and opens on %s',
        (_, act) => {
            renderWithProviders(
                <MultiSelectCombobox {...defaultProps} openOnFocus={false} />,
            );
            const input = screen.getByRole('textbox');
            fireEvent.focus(input);
            expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
            act(input);
            expect(screen.getByRole('listbox')).toBeInTheDocument();
        },
    );

    it('does not force a persistent scrollbar for unrelated consumers', () => {
        const { container } = renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                options={Array.from({ length: 30 }, (_, index) => ({
                    value: String(index),
                    label: `Option ${index}`,
                }))}
            />,
        );

        fireEvent.focus(screen.getByRole('textbox'));

        const scrollbar = container.querySelector(
            '.mantine-ScrollArea-scrollbar[data-orientation="vertical"]',
        );
        expect(scrollbar).toBeInTheDocument();
        expect(scrollbar).toHaveAttribute('data-state', 'hidden');
    });

    it('filters options by label case-insensitively', () => {
        const options = [
            { value: 'gb', label: 'United Kingdom' },
            { value: 'us', label: 'United States' },
        ];
        const { rerender } = renderWithProviders(
            <MultiSelectCombobox {...defaultProps} options={options} />,
        );
        fireEvent.focus(screen.getByRole('textbox'));
        rerender(
            <MultiSelectCombobox
                {...defaultProps}
                options={options}
                searchValue="KING"
            />,
        );

        expect(
            screen.getByRole('option', { name: 'United Kingdom' }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('option', { name: 'United States' }),
        ).not.toBeInTheDocument();
    });

    it('limits filtered options', () => {
        renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                options={[
                    { value: 'one', label: 'One' },
                    { value: 'two', label: 'Two' },
                    { value: 'three', label: 'Three' },
                ]}
                limit={2}
            />,
        );

        fireEvent.focus(screen.getByRole('textbox'));

        expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(2);
    });

    it('hides the dropdown when there is nothing to show', () => {
        renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                options={[]}
                onCreate={vi.fn()}
            />,
        );

        fireEvent.focus(screen.getByRole('textbox'));

        expect(
            screen.getByRole('listbox').closest('[role="presentation"]'),
        ).toHaveAttribute('data-hidden', 'true');
    });

    it('does not render a clear button while disabled', () => {
        const onClear = vi.fn();
        const { container } = renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                value={['chart-1']}
                disabled
                onClear={onClear}
            />,
        );

        expect(container.querySelector('button')).not.toBeInTheDocument();
        expect(onClear).not.toHaveBeenCalled();
    });

    it('uses the clear fallback when rightSection is false', async () => {
        const user = userEvent.setup();
        const onClear = vi.fn();
        const { container } = renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                value={['chart-1']}
                rightSection={false}
                onClear={onClear}
            />,
        );

        const clearButton = container.querySelector(
            'button[aria-hidden="true"]',
        );
        expect(clearButton).toBeInTheDocument();
        await user.click(clearButton!);
        expect(onClear).toHaveBeenCalledOnce();
    });

    it('blocks the input and dropdown at the value limit', () => {
        renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                value={['chart-1']}
                maxValues={1}
            />,
        );

        const textbox = screen.getByRole('textbox');
        fireEvent.focus(textbox);

        expect(textbox).toHaveAttribute('readonly');
        expect(
            screen.queryByRole('option', { name: 'Chart one' }),
        ).not.toBeInTheDocument();
    });

    it('keeps an action footer usable without closing the dropdown', async () => {
        const user = userEvent.setup();
        const onLoadMore = vi.fn();

        renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                label="Charts"
                footer={<Button onClick={onLoadMore}>Load more</Button>}
            />,
        );

        const textbox = screen.getByRole('textbox', { name: 'Charts' });
        await user.click(textbox);
        const loadMore = screen.getByRole('button', {
            name: 'Load more',
            hidden: true,
        });
        fireEvent.mouseDown(loadMore);
        fireEvent.click(loadMore);

        expect(onLoadMore).toHaveBeenCalledOnce();
        expect(textbox).toHaveAttribute('data-expanded', 'true');
    });

    it('serializes the complete selected value list', () => {
        const { container } = renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                value={['chart-1']}
                selectedValues={['chart-1', 'chart-2']}
                name="savedChartsUuids"
            />,
        );

        const hiddenInput = container.querySelector<HTMLInputElement>(
            'input[name="savedChartsUuids"]',
        );
        expect(hiddenInput?.value).toBe('chart-1,chart-2');
    });

    it('ignores duplicate option values instead of crashing', async () => {
        const user = userEvent.setup();
        const consoleError = vi
            .spyOn(console, 'error')
            .mockImplementation(() => undefined);

        renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                options={[
                    { value: 'duplicate', label: 'First' },
                    { value: 'duplicate', label: 'Second' },
                ]}
            />,
        );

        await user.click(screen.getByRole('textbox'));

        expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(1);
        consoleError.mockRestore();
    });

    it('leaves selected option colors overridable by consumer CSS', () => {
        renderWithProviders(
            <MultiSelectCombobox
                {...defaultProps}
                value={['chart-1']}
                selectedValues={['chart-1']}
            />,
        );

        fireEvent.focus(screen.getByRole('textbox'));

        const option = screen.getByRole('option', {
            name: 'Chart one',
            hidden: true,
        });
        expect(option).toHaveAttribute('data-combobox-active', 'true');
        expect(option.style.backgroundColor).toBe('');
    });
});
