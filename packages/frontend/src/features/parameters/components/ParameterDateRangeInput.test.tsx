import {
    FilterOperator,
    UnitOfTime,
    type DateRangeParameterValue,
} from '@lightdash/common';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { ParameterInput } from './ParameterInput';

const past14: DateRangeParameterValue = {
    operator: FilterOperator.IN_THE_PAST,
    values: [14],
    settings: { unitOfTime: UnitOfTime.days, completed: false },
};

const renderRange = (
    value: DateRangeParameterValue | null,
    onParameterChange = vi.fn(),
    defaultValue = 'inThePast 30 days',
) =>
    renderWithProviders(
        <ParameterInput
            paramKey="period"
            parameter={{
                label: 'Period',
                type: 'date_range',
                default: defaultValue,
            }}
            value={value}
            onParameterChange={onParameterChange}
        />,
    );

describe('date_range ParameterInput', () => {
    it('shows the value as the date filter does, the count in its input', () => {
        const { getByDisplayValue } = renderRange(past14);
        expect(getByDisplayValue('in the last')).toBeInTheDocument();
        expect(getByDisplayValue('14')).toBeInTheDocument();
    });

    it('shows the default when there is no value', () => {
        const { getByDisplayValue } = renderRange(null);
        expect(getByDisplayValue('in the last')).toBeInTheDocument();
        expect(getByDisplayValue('30')).toBeInTheDocument();
    });

    it('saves the range as a rule when the operator changes', async () => {
        const onParameterChange = vi.fn();
        const { getByDisplayValue, getByRole } = renderRange(
            past14,
            onParameterChange,
        );
        await userEvent.click(getByDisplayValue('in the last'));
        await userEvent.click(getByRole('option', { name: 'in the current' }));
        expect(onParameterChange).toHaveBeenCalledWith('period', {
            operator: FilterOperator.IN_THE_CURRENT,
            values: [1],
            settings: { unitOfTime: UnitOfTime.weeks },
        });
    });

    it('clears a value back to the default', async () => {
        const onParameterChange = vi.fn();
        const { getByRole } = renderRange(past14, onParameterChange);
        await userEvent.click(getByRole('button', { name: 'Clear parameter' }));
        expect(onParameterChange).toHaveBeenCalledWith('period', null);
    });

    it('drops an incomplete edit when the value is reset from outside', async () => {
        const { getByDisplayValue, rerender, queryByDisplayValue } =
            renderRange(past14);
        await userEvent.clear(getByDisplayValue('14'));
        expect(queryByDisplayValue('14')).not.toBeInTheDocument();
        rerender(
            <ParameterInput
                paramKey="period"
                parameter={{
                    label: 'Period',
                    type: 'date_range',
                    default: 'inThePast 30 days',
                }}
                value={null}
                onParameterChange={vi.fn()}
            />,
        );
        expect(getByDisplayValue('30')).toBeInTheDocument();
        rerender(
            <ParameterInput
                paramKey="period"
                parameter={{
                    label: 'Period',
                    type: 'date_range',
                    default: 'inThePast 30 days',
                }}
                value={past14}
                onParameterChange={vi.fn()}
            />,
        );
        expect(getByDisplayValue('14')).toBeInTheDocument();
    });

    it('offers no clear button without a value', () => {
        const { queryByRole } = renderRange(null);
        expect(
            queryByRole('button', { name: 'Clear parameter' }),
        ).not.toBeInTheDocument();
    });
});
