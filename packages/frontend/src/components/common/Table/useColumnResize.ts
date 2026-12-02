import { useEffect, useRef } from 'react';
import resizeHandleStyles from './ResizeHandle.module.css';

const MIN_COLUMN_WIDTH = 50;

type DragStyle = Pick<CSSStyleDeclaration, 'width' | 'minWidth' | 'maxWidth'>;

const rememberStyle = (
    el: HTMLElement,
    originals: Map<HTMLElement, DragStyle>,
) => {
    if (originals.has(el)) return;
    const { width, minWidth, maxWidth } = el.style;
    originals.set(el, { width, minWidth, maxWidth });
};

const setDragWidth = (
    el: HTMLElement,
    widthPx: string,
    originals: Map<HTMLElement, DragStyle>,
) => {
    rememberStyle(el, originals);
    el.style.width = widthPx;
    el.style.minWidth = widthPx;
    el.style.maxWidth = widthPx;
};

type UseColumnResizeProps<TColumn> = {
    onColumnWidthChange?: (column: TColumn, width: number) => void;
    // Undo the drag's inline sizes on release; only for tables whose saved widths size every cell
    restoreStylesOnRelease: boolean;
};

type UseColumnResizeReturn<TColumn> = {
    handleResizeStart: (e: React.MouseEvent, column: TColumn) => void;
    resizeHandleClassName: string;
};

export const useColumnResize = <TColumn = string>({
    onColumnWidthChange,
    restoreStylesOnRelease,
}: UseColumnResizeProps<TColumn>): UseColumnResizeReturn<TColumn> => {
    const resizeRef = useRef<{
        column: TColumn;
        startX: number;
        startWidth: number;
        thElement: HTMLElement;
        handleElement: HTMLElement;
        originalStyles: Map<HTMLElement, DragStyle>;
        windowedTable?: {
            element: HTMLTableElement;
            startWidth: number;
            width: string;
            minWidth: string;
        };
    } | null>(null);

    const onColumnWidthChangeRef = useRef(onColumnWidthChange);
    onColumnWidthChangeRef.current = onColumnWidthChange;
    const restoreStylesOnReleaseRef = useRef(restoreStylesOnRelease);
    restoreStylesOnReleaseRef.current = restoreStylesOnRelease;

    const handlersRef = useRef<{
        handleMouseMove: (e: MouseEvent) => void;
        handleMouseUp: (e: MouseEvent) => void;
    }>({ handleMouseMove: () => {}, handleMouseUp: () => {} });

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            const state = resizeRef.current;
            if (!state) return;
            const deltaX = e.clientX - state.startX;
            const newWidth = Math.max(
                state.startWidth + deltaX,
                MIN_COLUMN_WIDTH,
            );
            const widthPx = `${newWidth}px`;
            setDragWidth(state.thElement, widthPx, state.originalStyles);
            if (state.windowedTable) {
                const { element, startWidth } = state.windowedTable;
                const tableWidth = `${startWidth + newWidth - state.startWidth}px`;
                element.style.width = tableWidth;
                element.style.minWidth = tableWidth;
            }

            const tableEl = state.thElement.closest('table');
            if (tableEl) {
                const colIndex =
                    (state.thElement as HTMLTableCellElement).cellIndex + 1;
                const logicalIndex =
                    state.thElement.getAttribute('aria-colindex');

                // Update <col> element if table uses <colgroup> (table-layout: fixed)
                const colEl = tableEl.querySelector<HTMLElement>(
                    logicalIndex
                        ? `colgroup col[data-column-index="${logicalIndex}"]`
                        : `colgroup col:nth-child(${colIndex})`,
                );
                if (colEl) {
                    rememberStyle(colEl, state.originalStyles);
                    colEl.style.width = widthPx;
                }

                const cells = tableEl.querySelectorAll<HTMLElement>(
                    logicalIndex
                        ? `td[aria-colindex="${logicalIndex}"], th[aria-colindex="${logicalIndex}"]`
                        : `thead th:nth-child(${colIndex}), tbody td:nth-child(${colIndex}), tbody th:nth-child(${colIndex}), tfoot td:nth-child(${colIndex}), tfoot th:nth-child(${colIndex})`,
                );
                for (const cell of cells) {
                    if (cell === state.thElement) continue;
                    if ((cell as HTMLTableCellElement).colSpan > 1) continue;
                    setDragWidth(cell, widthPx, state.originalStyles);
                }
            }
        };

        const handleMouseUp = (e: MouseEvent) => {
            const state = resizeRef.current;
            if (!state) return;

            const deltaX = e.clientX - state.startX;
            const newWidth = Math.max(
                state.startWidth + deltaX,
                MIN_COLUMN_WIDTH,
            );

            if (state.windowedTable) {
                const { element, width, minWidth } = state.windowedTable;
                element.style.width = width;
                element.style.minWidth = minWidth;
            }
            if (restoreStylesOnReleaseRef.current) {
                for (const [el, style] of state.originalStyles) {
                    Object.assign(el.style, style);
                }
            }
            onColumnWidthChangeRef.current?.(state.column, newWidth);

            state.handleElement.classList.remove(
                resizeHandleStyles.resizeHandleActive,
            );
            resizeRef.current = null;

            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        };

        handlersRef.current = { handleMouseMove, handleMouseUp };

        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        };
    }, []);

    const handleResizeStart = (e: React.MouseEvent, column: TColumn) => {
        e.preventDefault();
        e.stopPropagation();

        const handleElement = e.currentTarget as HTMLElement;
        const thElement = handleElement.closest('th') as HTMLElement;
        if (!thElement) return;

        const startWidth = thElement.getBoundingClientRect().width;
        const windowedTable = thElement.closest<HTMLTableElement>(
            'table[aria-colcount]',
        );
        resizeRef.current = {
            column,
            startX: e.clientX,
            startWidth,
            thElement,
            handleElement,
            originalStyles: new Map(),
            windowedTable: windowedTable
                ? {
                      element: windowedTable,
                      startWidth: windowedTable.getBoundingClientRect().width,
                      width: windowedTable.style.width,
                      minWidth: windowedTable.style.minWidth,
                  }
                : undefined,
        };

        handleElement.classList.add(resizeHandleStyles.resizeHandleActive);

        document.addEventListener(
            'mousemove',
            handlersRef.current.handleMouseMove,
        );
        document.addEventListener('mouseup', handlersRef.current.handleMouseUp);
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
    };

    return {
        handleResizeStart,
        resizeHandleClassName: resizeHandleStyles.resizeHandle,
    };
};
