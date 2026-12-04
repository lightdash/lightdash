import { type LiveSourceModelFileChange } from '@lightdash/common';
import { screen, within } from '@testing-library/react';
import { type PropsWithChildren } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { LiveSourceRefreshResultsModal } from './LiveSourceRefreshResultsModal';

vi.mock('@pierre/diffs/react', () => ({
    Virtualizer: ({ children }: PropsWithChildren) => children,
    MultiFileDiff: ({
        oldFile,
        newFile,
    }: {
        oldFile: { contents: string };
        newFile: { contents: string };
    }) => (
        <pre data-testid="diff">
            {`${oldFile.contents}\n---\n${newFile.contents}`}
        </pre>
    ),
}));

const NO_USAGE = {
    charts: [],
    hiddenChartCount: 0,
    dashboards: [],
    hiddenDashboardCount: 0,
};

const DEALS_BEFORE =
    'name: crm_deals\ndimensions:\n  - name: stage\n  - name: source\n';
const DEALS_AFTER = 'name: crm_deals\ndimensions:\n  - name: stage\n';

const changes: LiveSourceModelFileChange[] = [
    {
        model: 'deals',
        exploreName: 'crm_deals',
        contentBefore: DEALS_BEFORE,
        contentAfter: DEALS_AFTER,
        fields: [
            {
                fieldId: 'crm_deals_source',
                name: 'source',
                label: 'Source',
                kind: 'removed',
                usage: {
                    charts: [{ uuid: 'chart-1', name: 'Deals by source' }],
                    hiddenChartCount: 2,
                    dashboards: [{ uuid: 'dash-1', name: 'Pipeline' }],
                    hiddenDashboardCount: 0,
                },
            },
        ],
    },
    {
        model: 'companies',
        exploreName: 'crm_companies',
        contentBefore: null,
        contentAfter: 'name: crm_companies\n',
        fields: [],
    },
    {
        model: 'tickets',
        exploreName: 'crm_tickets',
        contentBefore: 'name: crm_tickets\n',
        contentAfter: 'name: crm_tickets\n',
        fields: [
            {
                fieldId: 'crm_tickets_priority',
                name: 'priority',
                label: 'Priority',
                kind: 'missing_upstream',
                usage: NO_USAGE,
            },
        ],
    },
];

const renderModal = () =>
    renderWithProviders(
        <MemoryRouter>
            <LiveSourceRefreshResultsModal
                projectUuid="project-1"
                changes={changes}
                onClose={vi.fn()}
            />
        </MemoryRouter>,
    );

const fileOf = (name: string) =>
    screen.getByText(name).closest<HTMLElement>('.mantine-Paper-root')!;

describe('LiveSourceRefreshResultsModal', () => {
    it('shows each changed file with its diff, and the charts a removed field breaks', () => {
        renderModal();

        const deals = within(fileOf('deals.yml'));
        expect(deals.getByText('Changed')).toBeInTheDocument();
        expect(deals.getByText(/removed/)).toBeInTheDocument();
        expect(
            deals.getByRole('link', { name: 'Deals by source' }),
        ).toHaveAttribute('href', '/projects/project-1/saved/chart-1');
        expect(
            deals.getByText('2 in spaces you can’t open'),
        ).toBeInTheDocument();
        expect(deals.getByRole('link', { name: 'Pipeline' })).toHaveAttribute(
            'href',
            '/projects/project-1/dashboards/dash-1',
        );
        expect(deals.getByTestId('diff')).toHaveTextContent('name: source');

        expect(within(fileOf('companies.yml')).getByText('New')).toBeVisible();
    });

    it('keeps saved YAML as it is and names its fields missing upstream', () => {
        renderModal();

        const tickets = within(fileOf('tickets.yml'));
        expect(tickets.getByText('Saved YAML kept')).toBeInTheDocument();
        expect(
            tickets.getByText(/missing upstream, used by no saved chart/),
        ).toBeInTheDocument();
        expect(tickets.queryByTestId('diff')).not.toBeInTheDocument();
    });
});
