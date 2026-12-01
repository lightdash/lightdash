import {
    CartesianSeriesType,
    ChartType,
    DimensionType,
    FieldType,
    type CartesianChart,
    type CompiledDimension,
    type ItemsMap,
} from '@lightdash/common';
import { Text } from '@mantine/core';
import { fireEvent, screen } from '@testing-library/react';
import { type FC } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
    selectCartesianEchartsConfig,
    useVisualizationSelector,
} from '../../../../features/visualization/store';
import { renderWithProviders } from '../../../../testing/testUtils';
import { withVisualizationStore } from '../../../../testing/visualizationStore';
import { AxesLabelSections } from './AxesLabelSections';

vi.mock('../../common/LabelEditor', () => ({ LabelEditor: () => null }));
vi.mock('../../../../features/explorer/store', () => ({
    explorerActions: { toggleFormatModal: vi.fn() },
    useExplorerDispatch: () => vi.fn(),
}));

const dimension = (name: string, type: DimensionType): CompiledDimension => ({
    compiledSql: '',
    tablesReferences: [],
    fieldType: FieldType.DIMENSION,
    hidden: false,
    label: name,
    name,
    sql: '',
    table: 'orders',
    tableLabel: 'Orders',
    type,
});

const itemsMap: ItemsMap = {
    orders_status: dimension('status', DimensionType.STRING),
    orders_amount: dimension('amount', DimensionType.NUMBER),
    orders_rank: dimension('rank', DimensionType.NUMBER),
};

const series = (field: string, yAxisIndex: number) => ({
    type: CartesianSeriesType.LINE,
    yAxisIndex,
    encode: { xRef: { field: 'orders_status' }, yRef: { field } },
});

const chart = (
    yFields: Array<[field: string, yAxisIndex: number]>,
    flipAxes = false,
): CartesianChart => ({
    layout: {
        xField: 'orders_status',
        yField: yFields.map(([field]) => field),
        flipAxes,
    },
    eChartsConfig: {
        series: yFields.map(([field, yAxisIndex]) => series(field, yAxisIndex)),
    },
});

const YAxesProbe: FC = () => {
    const yAxes = useVisualizationSelector(
        (state) => selectCartesianEchartsConfig(state)?.yAxis,
    );
    return <Text data-testid="y-axes">{JSON.stringify(yAxes ?? null)}</Text>;
};

const renderAxes = (config: CartesianChart) => {
    const Store = withVisualizationStore(
        { type: ChartType.CARTESIAN, config },
        { itemsMap },
    );
    return renderWithProviders(
        <Store>
            <AxesLabelSections itemsMap={itemsMap} />
            <YAxesProbe />
        </Store>,
    );
};

const savedYAxes = () => screen.getByTestId('y-axes').textContent;

describe('AxesLabelSections invert y-axis', () => {
    it('inverts the left and right y-axes independently', () => {
        renderAxes(
            chart([
                ['orders_amount', 0],
                ['orders_rank', 1],
            ]),
        );

        const [left, right] = screen.getAllByRole('switch', {
            name: 'Invert y-axis',
        });
        expect(left).not.toBeChecked();
        expect(right).not.toBeChecked();

        fireEvent.click(right);

        expect(savedYAxes()).toBe(JSON.stringify([{}, { inverse: true }]));
        expect(left).not.toBeChecked();
        expect(right).toBeChecked();

        fireEvent.click(left);
        fireEvent.click(right);

        expect(savedYAxes()).toBe(
            JSON.stringify([{ inverse: true }, { inverse: false }]),
        );
    });

    it('only offers the toggle on an axis that has a numeric series', () => {
        renderAxes(chart([['orders_amount', 0]]));

        expect(
            screen.getAllByRole('switch', { name: 'Invert y-axis' }),
        ).toHaveLength(1);
    });

    it('names the x-axis when the axes are flipped', () => {
        renderAxes(chart([['orders_amount', 0]], true));

        expect(
            screen.getByRole('switch', { name: 'Invert x-axis' }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('switch', { name: 'Invert y-axis' }),
        ).not.toBeInTheDocument();
    });
});
