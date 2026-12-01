import { type ProjectDbtSourceSummary } from '@lightdash/common';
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
    it('shows every source when two or fewer use the connection', () => {
        renderLinks(2);

        expect(screen.getAllByRole('link')).toHaveLength(2);
        expect(
            screen.queryByRole('button', { name: /^Show all/ }),
        ).not.toBeInTheDocument();
    });

    it('shows two sources and the rest behind +N more, with no filter for short lists', async () => {
        const user = renderLinks(5);

        expect(screen.getAllByRole('link')).toHaveLength(2);
        await user.click(
            screen.getByRole('button', { name: 'Show all 5 sources' }),
        );
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getAllByRole('link')).toHaveLength(5);
        expect(
            within(dialog).queryByRole('textbox', { name: 'Filter sources' }),
        ).not.toBeInTheDocument();
    });

    it('filters a long list of sources by name', async () => {
        const user = renderLinks(12);

        expect(screen.getByText('+10 more')).toBeInTheDocument();
        await user.click(
            screen.getByRole('button', { name: 'Show all 12 sources' }),
        );
        const dialog = await screen.findByRole('dialog');
        await user.type(
            within(dialog).getByRole('textbox', { name: 'Filter sources' }),
            'source_11',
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
});
