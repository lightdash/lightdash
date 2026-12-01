import { type LightdashProjectParameter } from '@lightdash/common';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { ParameterInput } from './ParameterInput';

const fieldValuesSearches = vi.hoisted((): string[] => []);
const fetched = vi.hoisted(() => ({ values: ['Cancelled', 'Expired'] }));
vi.mock('../../../hooks/useFieldValues', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useFieldValuesSafely: (search: string) => {
        fieldValuesSearches.push(search);
        return {
            results: fetched.values.map((value) => ({ value })),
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

const control = {
    label: 'Status',
    unavailableOptions: 'Unavailable in current options',
    refreshOptions: 'Refresh options',
    clearLabel: 'Clear parameter',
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
    it('keeps a value past the first results as an option, not unavailable', async () => {
        fetched.values = Array.from({ length: 50 }, (_, i) => `status ${i}`);
        const { getByRole, queryByText } = renderWithProviders(
            <ParameterInput
                paramKey="status"
                parameter={status}
                value="Expired"
                projectUuid="project-uuid"
                onParameterChange={vi.fn()}
                dashboardControl={control}
            />,
        );
        await userEvent.click(getByRole('combobox'));
        expect(getByRole('option', { name: 'Expired' })).toBeVisible();
        expect(queryByText('Unavailable in current options')).toBeNull();
        fetched.values = ['Cancelled', 'Expired'];
    });
    it('still searches with text a multiple selection already holds', async () => {
        const { getByRole } = renderWithProviders(
            <ParameterInput
                paramKey="status"
                parameter={{ ...status, multiple: true }}
                value={['Office']}
                projectUuid="project-uuid"
                onParameterChange={vi.fn()}
                dashboardControl={control}
            />,
        );
        await userEvent.type(getByRole('combobox'), 'Office');
        expect(fieldValuesSearches.at(-1)).toBe('Office');
    });
    it('searches with text the viewer types, even the current value', async () => {
        const { getByRole } = renderWithProviders(
            <ParameterInput
                paramKey="status"
                parameter={status}
                value="Expired"
                projectUuid="project-uuid"
                onParameterChange={vi.fn()}
                dashboardControl={control}
            />,
        );
        const input = getByRole('combobox');
        await userEvent.clear(input);
        await userEvent.type(input, 'Expired');
        expect(fieldValuesSearches.at(-1)).toBe('Expired');
    });
});
