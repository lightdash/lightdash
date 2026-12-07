import { screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import { StudioUpdateFailure } from './StudioUpdateFailure';

it('shows the step that failed, then the detail on its own line, and links to the project compilation history', () => {
    renderWithProviders(
        <MemoryRouter>
            <StudioUpdateFailure
                projectUuid="project"
                skippedSources={[
                    {
                        kind: 'source',
                        name: 'shop',
                        message:
                            'Source "shop" failed: could not load the repository or install dbt packages; no explores from a previous successful refresh are available; nothing was carried.\nFailed to run "dbt1.12 deps" with dbt version "v1.12"\nmissing package hub/utils',
                    },
                    {
                        kind: 'source',
                        name: 'crm',
                        message:
                            'The model could not compile.\nFurther details.',
                    },
                ]}
            />
        </MemoryRouter>,
    );

    const reasons = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(reasons).toHaveLength(2);

    const shopStep = within(reasons[0]).getByText(
        'Source "shop" failed: could not load the repository or install dbt packages; no explores from a previous successful refresh are available; nothing was carried.',
    );
    const shopDetail = within(reasons[0]).getByText(
        /^Failed to run "dbt1\.12 deps" with dbt version "v1\.12"\s+missing package hub\/utils$/,
    );
    expect(shopStep).not.toBe(shopDetail);
    expect(shopStep).not.toContainElement(shopDetail);

    expect(
        within(reasons[1]).getByText('crm: The model could not compile.'),
    ).toBeInTheDocument();
    expect(
        within(reasons[1]).getByText('Further details.'),
    ).toBeInTheDocument();

    expect(
        screen.getByRole('link', { name: 'View compilation history' }),
    ).toHaveAttribute(
        'href',
        '/generalSettings/projectManagement/project/dataConnections/compilationHistory',
    );
});
