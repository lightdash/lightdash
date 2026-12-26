import { type ResultRow } from '@lightdash/common';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ScrollableTable from '.';
import { renderWithProviders } from '../../../../testing/testUtils';
import { TableProvider } from '../TableProvider';
import { type TableColumn } from '../types';

// jsdom has no layout: a column's width depends on its position, as in a full-width table
const SLOT_WIDTHS = [40, 424, 536];
const resizeCallbacks = new Set<() => void>();

beforeEach(() => {
    vi.stubGlobal(
        'ResizeObserver',
        class {
            private readonly notify: () => void;

            constructor(callback: ResizeObserverCallback) {
                this.notify = () => callback([], this);
            }

            // Like the browser, report once as soon as observing starts
            observe() {
                resizeCallbacks.add(this.notify);
                queueMicrotask(this.notify);
            }

            unobserve() {}

            disconnect() {
                resizeCallbacks.delete(this.notify);
            }
        },
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        function getRect(this: Element) {
            const th = this.closest('th');
            if (!th) {
                const { left, width } = (this as HTMLElement).style;
                return new DOMRect(
                    parseFloat(left) || 0,
                    0,
                    parseFloat(width) || 1000,
                    30,
                );
            }
            const x = SLOT_WIDTHS.slice(0, th.cellIndex).reduce(
                (sum, width) => sum + width,
                0,
            );
            return new DOMRect(x, 0, SLOT_WIDTHS[th.cellIndex], 30);
        },
    );
});

afterEach(() => {
    resizeCallbacks.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

// Short steps, because act() only renders once each step ends
const wait = async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 10) {
        // oxlint-disable-next-line no-await-in-loop
        await act(
            () => new Promise<void>((resolve) => setTimeout(resolve, 10)),
        );
    }
};

const setup = () => {
    const onColumnOrderChange = vi.fn();
    const row: ResultRow = {
        a: { value: { raw: 1, formatted: '1' } },
        b: { value: { raw: 2, formatted: '2' } },
    };
    const columns: TableColumn[] = ['a', 'b'].map((id) => ({
        id,
        header: id,
        accessorFn: (data) => data[id],
        cell: (info) => info.getValue().value.formatted,
        meta: { draggable: true },
    }));
    const columnOrder = ['a', 'b'];
    renderWithProviders(
        <TableProvider
            data={[row]}
            columns={columns}
            columnOrder={columnOrder}
            totalRowsCount={1}
            isFetchingRows={false}
            fetchMoreRows={vi.fn()}
            onColumnOrderChange={onColumnOrderChange}
        >
            <ScrollableTable minimal={false} />
        </TableProvider>,
    );
    const head = screen.getByTestId('table-header');
    const getOrder = () =>
        [...head.querySelectorAll('th')].map((th) => th.textContent).join();
    const orders = [getOrder()];
    const observer = new MutationObserver(() => {
        if (getOrder() === orders.at(-1)) return;
        orders.push(getOrder());
        resizeCallbacks.forEach((notify) => notify());
    });
    observer.observe(head, { childList: true, subtree: true });
    return { head, orders, onColumnOrderChange };
};

const dragSecondColumnPastSwapPoint = async (head: HTMLElement) => {
    const handle = within(head).getByRole('button', { name: 'b' });
    fireEvent.mouseDown(handle, { clientX: 500, button: 0 });
    fireEvent.mouseMove(document, { clientX: 490 });
    await wait(50);
    fireEvent.mouseMove(document, { clientX: 240 });
    // Held still for long enough to re-measure several times
    await wait(500);
};

it('swaps once and stays put while the cursor is held at the swap point', async () => {
    const { head, orders, onColumnOrderChange } = setup();
    await dragSecondColumnPastSwapPoint(head);
    expect(orders).toEqual(['#,a,b', '#,b,a']);
    fireEvent.mouseUp(document);
    expect(onColumnOrderChange).toHaveBeenCalledExactlyOnceWith(['b', 'a']);
});

it('restores the original order when the drag is cancelled with Escape', async () => {
    const { head, orders, onColumnOrderChange } = setup();
    await dragSecondColumnPastSwapPoint(head);
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    await wait(50);
    expect(orders.at(-1)).toBe('#,a,b');
    expect(onColumnOrderChange).not.toHaveBeenCalled();
});
