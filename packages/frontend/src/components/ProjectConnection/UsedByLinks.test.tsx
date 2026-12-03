import {
    DbtProjectType,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import { UsedByLinks } from './UsedByLinks';

const sources = (count: number): ProjectDbtSourceSummary[] =>
    Array.from({ length: count }, (_, index) => ({
        projectDbtSourceUuid: `source-${index}`,
        name: `source_${index}`,
        isPrimary: index === 0,
        precedence: index,
        type: null,
        repository: null,
        branch: null,
        projectSubPath: null,
        warehouseLocation: { database: null, schema: null },
        hasCredentialError: false,
    }));

const renderLinks = (count: number) => {
    renderWithProviders(
        <MemoryRouter>
            <UsedByLinks
                projectUuid="project-uuid"
                sources={sources(count)}
                emptyLabel="—"
            />
        </MemoryRouter>,
    );
    return userEvent.setup();
};

describe('UsedByLinks', () => {
    it('shows every source when twelve or fewer use the connection', () => {
        renderLinks(12);

        expect(screen.getAllByRole('link')).toHaveLength(12);
        expect(
            screen.queryByRole('button', { name: /^Show all/ }),
        ).not.toBeInTheDocument();
    });

    it('puts sources past twelve behind +N more, with a filter', async () => {
        const user = renderLinks(20);

        expect(screen.getAllByRole('link')).toHaveLength(12);
        expect(screen.getByText('+8 more')).toBeInTheDocument();
        await user.click(
            screen.getByRole('button', { name: 'Show all 20 sources' }),
        );
        const dialog = await screen.findByRole('dialog');
        await user.type(
            within(dialog).getByRole('textbox', { name: 'Filter sources' }),
            'source_19',
        );
        expect(within(dialog).getAllByRole('link')).toHaveLength(1);
        await user.clear(
            within(dialog).getByRole('textbox', { name: 'Filter sources' }),
        );
        await user.type(
            within(dialog).getByRole('textbox', { name: 'Filter sources' }),
            'nothing',
        );
        expect(within(dialog).getByText('No sources match.')).toBeVisible();
    });

    it('shows a terminal icon, not a dbt logo, for a source that the Lightdash CLI deploys', () => {
        const [primary, cli] = sources(2);
        renderWithProviders(
            <MemoryRouter>
                <UsedByLinks
                    projectUuid="project-uuid"
                    sources={[primary, { ...cli, type: DbtProjectType.NONE }]}
                    emptyLabel="—"
                />
            </MemoryRouter>,
        );

        const cliLink = screen.getByRole('link', {
            name: 'Open source_1 on Model sources',
        });
        expect(cliLink.querySelector('img')).toBeNull();
        expect(cliLink.querySelector('.tabler-icon-terminal-2')).not.toBeNull();
        expect(
            screen
                .getByRole('link', { name: 'Open source_0 on Model sources' })
                .querySelector('img'),
        ).not.toBeNull();
    });
});
