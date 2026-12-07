import { screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import { StudioUpdateFailure } from './StudioUpdateFailure';

it('shows the first line of each reason and links to the project compilation history', () => {
    renderWithProviders(
        <MemoryRouter>
            <StudioUpdateFailure
                projectUuid="project"
                skippedSources={[
                    {
                        kind: 'source',
                        name: 'shop',
                        message:
                            'Source "shop" failed: could not load the repository.\nBranch "release" was not found.\nFurther details.',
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
    expect(reasons[0]).toHaveTextContent(
        'shop: Branch "release" was not found.',
    );
    expect(reasons[1]).toHaveTextContent('crm: The model could not compile.');
    expect(screen.queryByText(/Further details/)).not.toBeInTheDocument();
    expect(
        screen.getByRole('link', { name: 'View compilation history' }),
    ).toHaveAttribute(
        'href',
        '/generalSettings/projectManagement/project/dataConnections/compilationHistory',
    );
});
