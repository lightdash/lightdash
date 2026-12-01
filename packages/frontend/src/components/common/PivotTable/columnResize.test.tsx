import {
    convertSqlPivotedRowsToPivotData,
    VizAggregationOptions,
    VizIndexType,
    type ColumnProperties,
} from '@lightdash/common';
import { fireEvent, screen, within } from '@testing-library/react';
import { type PropsWithChildren } from 'react';
import { expect, it, vi } from 'vitest';
import PivotTable from '.';
import { renderWithProviders } from '../../../testing/testUtils';

vi.mock('./ValueCellMenu', () => ({
    default: ({ children }: PropsWithChildren) => children,
}));

const labels: Record<string, string> = {
    city: 'City',
    year: 'Order year',
    sales: 'Total sales',
    profit: 'Total profit',
};

function renderMetricsAsRowsPivot(
    columnProperties: Record<string, ColumnProperties>,
    metricLabelColumnWidth: number | undefined,
) {
    const valuesColumns = ['sales', 'profit'].flatMap((metric) =>
        ['2025', '2026'].map((year) => ({
            referenceField: metric,
            aggregation: VizAggregationOptions.ANY,
            pivotColumnName: `${metric}_${year}`,
            pivotValues: [{ referenceField: 'year', value: year }],
        })),
    );
    const getFieldLabel = (id: string) => labels[id] ?? id;
    const data = convertSqlPivotedRowsToPivotData({
        rows: [
            {
                city: { value: { raw: 'Oakland', formatted: 'Oakland' } },
                state: { value: { raw: 'CA', formatted: 'CA' } },
                ...Object.fromEntries(
                    valuesColumns.map(({ pivotColumnName }, index) => [
                        pivotColumnName,
                        { value: { raw: index, formatted: String(index) } },
                    ]),
                ),
            },
        ],
        pivotDetails: {
            indexColumn: [{ type: VizIndexType.CATEGORY, reference: 'city' }],
            groupByColumns: [{ reference: 'year' }],
            // hidden, kept only for row templates
            passthroughDimensions: [{ reference: 'state' }],
            valuesColumns,
            sortBy: [],
            originalColumns: {},
            totalColumnCount: valuesColumns.length,
        },
        pivotConfig: { metricsAsRows: true },
        groupedSubtotals: undefined,
        getField: () => undefined,
        getFieldLabel,
    });
    const saveWidth = vi.fn();
    renderWithProviders(
        <PivotTable
            data={data}
            conditionalFormattings={[]}
            minMaxMap={{}}
            getField={() => undefined}
            getFieldLabel={getFieldLabel}
            hideRowNumbers
            isMinimal={false}
            enableContextMenu={false}
            onColumnWidthChange={saveWidth}
            columnProperties={columnProperties}
            metricLabelColumnWidth={metricLabelColumnWidth}
        />,
    );
    const table = screen.getByRole('table');
    const head = within(table.querySelector('thead')!);
    const cols = Array.from(table.querySelectorAll('colgroup col')).map(
        (col) => (col as HTMLElement).style.width,
    );
    return { head, cols, saveWidth };
}

const rem = (px: number) => `calc(${px / 16}rem * var(--mantine-scale))`;

const drag = (header: HTMLElement) => {
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(
        DOMRect.fromRect({ width: 100 }),
    );
    fireEvent.mouseDown(within(header).getByRole('separator'), {
        clientX: 100,
    });
    fireEvent.mouseMove(document, { clientX: 180 });
    fireEvent.mouseUp(document, { clientX: 180 });
};

it('sizes the metric names column apart from the value columns when metrics are rows', () => {
    const { head, cols, saveWidth } = renderMetricsAsRowsPivot(
        { year: { width: 300 } },
        120,
    );
    // metric names, 2025, 2026
    expect(cols.slice(1)).toEqual([rem(120), rem(300), rem(300)]);

    drag(head.getByText('Order year').closest('th')!);
    expect(saveWidth).toHaveBeenLastCalledWith({ kind: 'metricLabel' }, 180);

    drag(head.getByText('2025').closest('th')!);
    expect(saveWidth).toHaveBeenLastCalledWith(
        { kind: 'field', fieldId: 'year' },
        180,
    );
});

it('keeps unsized columns at their content width when only the metric names width is saved', () => {
    const { cols } = renderMetricsAsRowsPivot({}, 120);
    expect(cols[1]).toBe(rem(120));
    // fixed layout would otherwise squeeze every unsized column
    cols.forEach((width) => expect(width).not.toBe(''));
});

it('gives hidden passthrough dimensions no column width', () => {
    const { cols } = renderMetricsAsRowsPivot({ year: { width: 300 } }, 120);
    expect(cols).toHaveLength(4);
});

it('releases the inline sizes a drag sets once the width is saved', () => {
    const { head } = renderMetricsAsRowsPivot({ year: { width: 300 } }, 120);
    const cellStyles = () =>
        Array.from(
            document.querySelectorAll<HTMLElement>('th, td, col'),
            (el) => el.style.cssText,
        );
    const beforeDrag = cellStyles();
    drag(head.getByText('Order year').closest('th')!);
    expect(cellStyles()).toEqual(beforeDrag);
});
