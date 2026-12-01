import { type LightdashProjectParameter } from '@lightdash/common';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { ParameterInput } from './ParameterInput';

const fieldValuesSearches = vi.hoisted((): string[] => []);
vi.mock('../../../hooks/useFieldValues', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useFieldValuesSafely: (search: string) => {
        fieldValuesSearches.push(search);
        return {
            results: [{ value: 'Cancelled' }, { value: 'Expired' }],
            refreshedAt: undefined,
            refetch: undefined,
        };
    },
}));

const status: LightdashProjectParameter = {
    label: 'Status',
    type: 'string',
    options_from_dimension: { model: 'subscriptions', dimension: 'status' },
};

describe('ParameterInput options from a dimension', () => {
    it('lists every option on a control showing a value, not only the matching ones', async () => {
        const { getByRole } = renderWithProviders(
            <ParameterInput
                paramKey="status"
                parameter={status}
                value="Expired"
                projectUuid="project-uuid"
                onParameterChange={vi.fn()}
                dashboardControl={{
                    label: 'Status',
                    unavailableOptions: 'Unavailable in current options',
                    refreshOptions: 'Refresh options',
                    clearLabel: 'Clear parameter',
                }}
            />,
        );
        await userEvent.click(getByRole('combobox'));
        expect(fieldValuesSearches.at(-1)).toBe('');
        expect(
            Array.from(document.querySelectorAll('[role="option"]')).map(
                (option) => option.textContent,
            ),
        ).toEqual(expect.arrayContaining(['Cancelled', 'Expired']));
    });
});
