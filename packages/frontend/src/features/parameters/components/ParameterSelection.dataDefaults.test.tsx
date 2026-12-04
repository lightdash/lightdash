import { type LightdashProjectParameter } from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { ParameterSelection } from './ParameterSelection';

const status: LightdashProjectParameter = {
    label: 'Status',
    type: 'string',
    allow_custom_values: true,
    default_from_dimension: {
        model: 'orders',
        dimension: 'status',
        aggregate: 'max',
    },
};

const renderSelection = (
    parameterValues: Record<string, string>,
    dataDefaults: Record<string, string | null>,
) =>
    renderWithProviders(
        <ParameterSelection
            parameters={{ status }}
            parameterValues={parameterValues}
            onParameterChange={vi.fn()}
            dataDefaults={dataDefaults}
        />,
    );

describe('ParameterSelection with a data default', () => {
    it('shows the value the query used as the default', () => {
        const { getByPlaceholderText } = renderSelection(
            {},
            { status: 'shipped' },
        );
        expect(getByPlaceholderText('shipped (default)')).toBeInTheDocument();
    });

    it('shows a picked value over the default', () => {
        const { getByRole } = renderSelection(
            { status: 'returned' },
            { status: 'shipped' },
        );
        expect(getByRole('combobox')).toHaveValue('returned');
    });

    it('says the default could not load after its lookup failed', () => {
        const { getByPlaceholderText } = renderSelection({}, { status: null });
        expect(
            getByPlaceholderText("Couldn't load the default value"),
        ).toBeInTheDocument();
    });
});
