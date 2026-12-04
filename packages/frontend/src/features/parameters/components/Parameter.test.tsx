import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import Parameter from './Parameter';

describe('Parameter', () => {
    it('shows "is" between the label and value', () => {
        const { getByRole } = renderWithProviders(
            <Parameter
                paramKey="metric_type"
                parameter={{ label: 'Metric Type', default: 'count' }}
                value={null}
                parameterValues={{}}
                openPopoverId={undefined}
                onPopoverOpen={vi.fn()}
                onPopoverClose={vi.fn()}
                onParameterChange={vi.fn()}
            />,
        );

        expect(
            getByRole('button', { name: 'Metric Type is count' }),
        ).toBeInTheDocument();
    });
});
