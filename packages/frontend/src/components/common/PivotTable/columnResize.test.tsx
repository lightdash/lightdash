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
    region: 'Region',
    sales: 'Total sales',
    profit: 'Total profit',
};

function renderMetricsAsRowsPivot(
    columnProperties: Record<string, ColumnProperties>,
    metricLabelColumnWidth: number | undefined,
    withRegion = false,
) {
    const regions = withRegion ? ['East'] : [];
    const valuesColumns = ['sales', 'profit'].flatMap((metric) =>
        ['2025', '2026'].map((year) => ({
            referenceField: metric,
            aggregation: VizAggregationOptions.ANY,
            pivotColumnName: `${metric}_${year}`,
            pivotValues: [
                { referenceField: 'year', value: year },
                ...regions.map((value) => ({
                    referenceField: 'region',
                    value,
                })),
            ],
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
            groupByColumns: [
                { reference: 'year' },
                ...(withRegion ? [{ reference: 'region' }] : []),
            ],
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
    expect(cols.slice(1, 4)).toEqual([rem(120), rem(300), rem(300)]);

    drag(head.getByText('Order year').closest('th')!);
    expect(saveWidth).toHaveBeenLastCalledWith({ kind: 'metricLabel' }, 180);

    drag(head.getByText('2025').closest('th')!);
    expect(saveWidth).toHaveBeenLastCalledWith(
        { kind: 'field', fieldId: 'year' },
        180,
    );
});

it('leaves the value columns to the browser when only the metric names width is saved', () => {
    const { head, cols } = renderMetricsAsRowsPivot({}, 120);
    expect(cols).toEqual([]);
    const labelHeader = head.getByText('Order year').closest('th')!;
    expect(labelHeader.style.width).toBe(rem(120));
    // auto layout lets a narrowed label spill into the next column otherwise
    expect(labelHeader.className).toMatch(/sizedLabelCell/);
    expect(head.getByText('2025').closest('th')!.style.width).toBe('');
});

it('sizes every header row of the metric names column so it can narrow with two pivot dimensions', () => {
    const { head } = renderMetricsAsRowsPivot({}, 120, true);
    for (const title of ['Order year', 'Region']) {
        expect(head.getByText(title).closest('th')!.style.maxWidth).toBe(
            rem(120),
        );
    }
});

it('keeps the shared width on the metric names column of charts saved before it had its own', () => {
    const { head } = renderMetricsAsRowsPivot(
        { year: { width: 300 } },
        undefined,
    );
    expect(head.getByText('Order year').closest('th')!.style.width).toBe(
        rem(300),
    );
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
