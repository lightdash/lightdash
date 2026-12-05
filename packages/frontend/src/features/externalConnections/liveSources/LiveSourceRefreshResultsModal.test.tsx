import {
    type LiveSourceCatalogChangeImpact,
    type LiveSourceTouchedField,
} from '@lightdash/common';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

const touched = (
    field: Partial<LiveSourceTouchedField>,
): LiveSourceTouchedField => ({
    fieldId: `crm_deals_${field.name}`,
    name: 'source',
    label: 'Source',
    column: 'source',
    kind: 'removed',
    usage: NO_USAGE,
    ...field,
});

const changes: LiveSourceCatalogChangeImpact[] = [
    {
        table: 'deals',
        label: 'Deals',
        kind: 'changed',
        details: [],
        contentBefore:
            'table: deals\ncolumns:\n  - key: amount\n    type: string\n',
        contentAfter:
            'table: deals\ncolumns:\n  - key: amount\n    type: number\n',
        columns: [
            { key: 'priority', label: 'Priority', kind: 'added', details: [] },
            { key: 'source', label: 'Source', kind: 'removed', details: [] },
            {
                key: 'amount',
                label: 'Amount',
                kind: 'changed',
                details: ['type: string → number'],
            },
        ],
        models: [
            {
                model: 'deals',
                exploreName: 'crm_deals',
                saved: false,
                contentBefore: DEALS_BEFORE,
                contentAfter: DEALS_AFTER,
                fields: [
                    touched({
                        name: 'source',
                        usage: {
                            charts: [
                                { uuid: 'chart-1', name: 'Deals by source' },
                            ],
                            hiddenChartCount: 2,
                            dashboards: [{ uuid: 'dash-1', name: 'Pipeline' }],
                            hiddenDashboardCount: 0,
                        },
                    }),
                ],
            },
        ],
    },
    {
        table: 'tickets',
        label: 'Tickets',
        kind: 'changed',
        details: [],
        contentBefore: 'table: tickets\n',
        contentAfter: 'table: tickets\n',
        columns: [
            {
                key: 'priority',
                label: 'Priority',
                kind: 'removed',
                details: [],
            },
        ],
        models: [
            {
                model: 'tickets',
                exploreName: 'crm_tickets',
                saved: true,
                contentBefore: null,
                contentAfter: null,
                fields: [
                    touched({
                        fieldId: 'crm_tickets_priority',
                        name: 'priority',
                        label: 'Priority',
                        column: 'priority',
                        kind: 'missing_upstream',
                    }),
                ],
            },
        ],
    },
    {
        table: 'companies',
        label: 'Companies',
        kind: 'added',
        details: [],
        contentBefore: null,
        contentAfter: 'table: companies\n',
        columns: [{ key: 'name', label: 'Name', kind: 'added', details: [] }],
        models: [],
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

const pane = () =>
    within(
        screen
            .getByText(/^(catalog|models)\/.+\.yml$/)
            .closest<HTMLElement>('div[class*="fileView"]')!,
    );

const sidebar = () =>
    within(
        screen
            .getByText('companies.yml')
            .closest<HTMLElement>('div[class*="fileList"]')!,
    );

describe('LiveSourceRefreshResultsModal', () => {
    it('lists the catalog tables and the models they affect as files', () => {
        renderModal();

        // Catalog: deals, tickets, companies; models: generated deals and saved tickets
        const files = sidebar();
        expect(files.getByText('Catalog')).toBeInTheDocument();
        expect(files.getByText('Models')).toBeInTheDocument();
        expect(files.getAllByText('deals.yml')).toHaveLength(2);
        expect(files.getAllByText('tickets.yml')).toHaveLength(2);
        expect(files.getByText('saved')).toBeInTheDocument();
    });

    it('opens on the first table’s catalog diff, then the charts a removed column breaks', () => {
        renderModal();

        const deals = pane();
        expect(deals.getByText('catalog/deals.yml')).toBeInTheDocument();
        expect(deals.getByText('Changed')).toBeInTheDocument();
        expect(deals.getByTestId('diff')).toHaveTextContent('type: number');
        // Only the column that affects a field is listed again
        const keys = deals
            .getAllByText(/^(priority|source|amount)$/)
            .map((element) => element.textContent);
        expect(keys).toEqual(['source']);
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
    });

    it('shows a generated model’s YAML diff when its file is picked', async () => {
        renderModal();

        await userEvent.click(sidebar().getAllByText('deals.yml')[1]);

        expect(pane().getByText('models/deals.yml')).toBeInTheDocument();
        expect(pane().getByTestId('diff')).toHaveTextContent('name: source');
    });

    it('keeps saved YAML as it is and names its fields missing upstream', async () => {
        renderModal();

        await userEvent.click(sidebar().getAllByText('tickets.yml')[1]);

        const tickets = pane();
        expect(
            tickets.getByText(/missing upstream in saved YAML/),
        ).toBeInTheDocument();
        expect(
            tickets.getByText(/Refresh never edits saved YAML/),
        ).toBeInTheDocument();
        expect(tickets.queryByTestId('diff')).not.toBeInTheDocument();
    });
});
