import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../../testing/testUtils';
import { SchedulerFormParameterControlsTab } from './SchedulerFormParameterControlsTab';
import { ParameterItem } from './SchedulerFormParametersTab';

vi.mock('./SchedulerFormParametersTab', async (importOriginal) => {
    const actual = await importOriginal<{
        ParameterItem: typeof ParameterItem;
    }>();
    return { ...actual, ParameterItem: vi.fn(actual.ParameterItem) };
});
const parameterItem = vi.mocked(ParameterItem);

const controls = [
    {
        control: {
            id: 'c1',
            label: 'Region',
            value: 'EU',
            valueType: { type: 'string' as const, multiple: false },
            parameters: { region: 'all' as const },
        },
        name: 'Region',
        tileReferences: { t1: ['region'], t2: ['region'] },
    },
];

describe('SchedulerFormParameterControlsTab', () => {
    it('shows a numeric zero as a value', () => {
        renderWithProviders(
            <SchedulerFormParameterControlsTab
                controls={[
                    {
                        ...controls[0],
                        control: {
                            ...controls[0].control,
                            value: 0,
                            valueType: { type: 'number', multiple: false },
                        },
                    },
                ]}
                values={{
                    parameters: undefined,
                    parameterControlValues: undefined,
                }}
                currentParameterValues={{}}
                availableParameters={{ region: { label: 'Region param' } }}
                projectUuid="project"
                onChange={vi.fn()}
            />,
        );
        expect(screen.getByText('= 0')).toBeInTheDocument();
    });

    it('keeps a stored value visible when the options leave it out', async () => {
        renderWithProviders(
            <SchedulerFormParameterControlsTab
                controls={controls}
                values={{
                    parameters: { region: 'US' },
                    parameterControlValues: { c1: 'EU' },
                }}
                currentParameterValues={{}}
                availableParameters={{
                    region: { label: 'Region param', options: ['US', 'APAC'] },
                }}
                projectUuid="project"
                onChange={vi.fn()}
            />,
        );
        expect(
            await screen.findByRole('combobox', { name: 'Region' }),
        ).toHaveValue('EU');
    });

    it('lists each saved control with its tiles and value, and a removed control with a remove action', async () => {
        const onChange = vi.fn();
        renderWithProviders(
            <SchedulerFormParameterControlsTab
                controls={controls}
                values={{
                    parameters: undefined,
                    parameterControlValues: { gone: 'US' },
                }}
                currentParameterValues={{}}
                availableParameters={{ region: { label: 'Region param' } }}
                projectUuid="project"
                onChange={onChange}
            />,
        );
        expect(screen.getByText('Region')).toBeInTheDocument();
        expect(screen.getByText('- Sets 2 tiles')).toBeInTheDocument();
        expect(screen.getByText('= EU')).toBeInTheDocument();
        expect(screen.getByText('Removed control')).toBeInTheDocument();
        expect(screen.getByText('= US')).toBeInTheDocument();

        await userEvent.click(
            screen.getByRole('button', { name: 'Remove value' }),
        );
        expect(onChange).toHaveBeenCalledWith({
            parameters: undefined,
            parameterControlValues: undefined,
        });
    });

    it('lists a value by name that no saved control sets, with a remove action', async () => {
        const onChange = vi.fn();
        renderWithProviders(
            <SchedulerFormParameterControlsTab
                controls={controls}
                values={{
                    parameters: { other: 'X' },
                    parameterControlValues: undefined,
                }}
                currentParameterValues={{}}
                availableParameters={{ other: { label: 'Other param' } }}
                projectUuid="project"
                onChange={onChange}
            />,
        );
        expect(screen.getByText('Other param')).toBeInTheDocument();
        expect(screen.getByText('= X')).toBeInTheDocument();

        await userEvent.click(
            screen.getByRole('button', { name: 'Remove value' }),
        );
        expect(onChange).toHaveBeenCalledWith({
            parameters: undefined,
            parameterControlValues: undefined,
        });
    });

    it.each([[''], [null], [[]]])(
        "removes a control's entry when its input is cleared (%j)",
        (cleared) => {
            const onChange = vi.fn();
            parameterItem.mockClear();
            renderWithProviders(
                <SchedulerFormParameterControlsTab
                    controls={controls}
                    values={{
                        parameters: undefined,
                        parameterControlValues: { c1: 'US', gone: 'US' },
                    }}
                    currentParameterValues={{}}
                    availableParameters={{}}
                    projectUuid="project"
                    onChange={onChange}
                />,
            );
            parameterItem.mock.calls[0][0].onChange('region', cleared);
            expect(onChange).toHaveBeenCalledWith({
                parameters: undefined,
                parameterControlValues: { gone: 'US' },
            });
        },
    );

    it("searches a dependent control's options with the delivery's values for its tiles", () => {
        parameterItem.mockClear();
        const country = {
            id: 'country',
            label: 'Country',
            value: 'FR',
            valueType: { type: 'string' as const, multiple: false },
            parameters: { country: 'all' as const },
        };
        const city = {
            ...country,
            id: 'city',
            label: 'City',
            value: 'Paris',
            parameters: { city: 'all' as const },
        };
        renderWithProviders(
            <SchedulerFormParameterControlsTab
                controls={[country, city].map((control) => ({
                    control,
                    name: control.label,
                    tileReferences: { t1: ['country', 'city'] },
                }))}
                values={{
                    parameters: undefined,
                    parameterControlValues: { country: 'DE' },
                }}
                currentParameterValues={{ country: 'FR', city: 'Paris' }}
                availableParameters={{}}
                projectUuid="project"
                onChange={vi.fn()}
            />,
        );
        expect(parameterItem.mock.calls[1][0].parameterValues).toMatchObject({
            country: 'DE',
        });
    });
});
