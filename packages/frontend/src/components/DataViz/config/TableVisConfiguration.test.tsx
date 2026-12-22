import {
    ChartKind,
    CustomFormatType,
    DimensionType,
    type VizTableConfig,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';
import { store } from '../../../features/sqlRunner/store';
import { renderWithProviders } from '../../../testing/testUtils';
import { setChartConfig } from '../store/actions/commonChartActions';
import TableVisConfiguration from './TableVisConfiguration';

const config: VizTableConfig = {
    type: ChartKind.TABLE,
    metadata: { version: 1 },
    display: {},
    columns: {
        name: {
            reference: 'name',
            label: 'Name',
            visible: true,
            frozen: false,
        },
        revenue: {
            reference: 'revenue',
            label: 'Revenue',
            visible: true,
            frozen: false,
        },
    },
};

describe('TableVisConfiguration', () => {
    it('sets a number format on number columns only', async () => {
        store.dispatch(setChartConfig(config));
        renderWithProviders(
            <Provider store={store}>
                <TableVisConfiguration
                    columns={[
                        { reference: 'name', type: DimensionType.STRING },
                        { reference: 'revenue', type: DimensionType.NUMBER },
                    ]}
                />
            </Provider>,
        );

        expect(
            screen.queryByRole('button', { name: 'Format Name' }),
        ).not.toBeInTheDocument();

        await userEvent.click(
            screen.getByRole('button', { name: 'Format Revenue' }),
        );
        await userEvent.click(
            await screen.findByRole('combobox', {
                name: 'Format type',
                hidden: true,
            }),
        );
        await userEvent.click(
            await screen.findByRole('option', {
                name: 'Percent',
                hidden: true,
            }),
        );

        expect(
            store.getState().tableVisConfig.columns?.revenue.formatOptions,
        ).toEqual({ type: CustomFormatType.PERCENT });
        expect(
            store.getState().tableVisConfig.columns?.name,
        ).not.toHaveProperty('formatOptions');
    });
});
