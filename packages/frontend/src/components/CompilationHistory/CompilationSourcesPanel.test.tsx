import {
    InlineErrorType,
    type CompilationHistoryReport,
} from '@lightdash/common';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '../../testing/testUtils';
import { crmSkippedMessage, sourcesReport } from './compilationReports.mock';
import { CompilationSourcesPanel } from './CompilationSourcesPanel';

const renderPanel = (
    report: CompilationHistoryReport,
    showTimedKeptWarnings = false,
) =>
    renderWithProviders(
        <CompilationSourcesPanel
            id="sources-panel"
            report={report}
            showTimedKeptWarnings={showTimedKeptWarnings}
        />,
    );

const sourceRow = (sourceName: string) => {
    const row = screen
        .getAllByRole('row')
        .find(
            (candidate) =>
                within(candidate).queryAllByRole('cell')[0]?.textContent ===
                sourceName,
        );
    if (!row) throw new Error(`No row for ${sourceName}`);
    return row;
};

const cellTexts = (sourceName: string) =>
    within(sourceRow(sourceName))
        .getAllByRole('cell')
        .map((cell) => cell.textContent);

describe('CompilationSourcesPanel', () => {
    test('shows one line for each source with its result, explores and reason', () => {
        renderPanel(sourcesReport);

        expect(
            screen.getAllByRole('columnheader').map((cell) => cell.textContent),
        ).toEqual(['Source', 'Result', 'Explores', 'Why']);
        expect(cellTexts('shop')).toEqual([
            'shop',
            'Updated',
            '2 updated · 1 kept',
            'orders is kept: it joins crm',
        ]);
        expect(cellTexts('crm')).toEqual([
            'crm',
            'Skipped',
            '1 kept',
            crmSkippedMessage,
        ]);
        expect(cellTexts('events')).toEqual([
            'events',
            'Not read',
            '3',
            'A refresh does not read this source. The CLI deploys its explores.',
        ]);
    });

    test('shows a long skipped reason whole, every line included', () => {
        const longMessage = [
            'Source "crm" failed: could not parse, list models, or validate the manifest; kept its 1 explores from the last successful refresh.',
            ...Array.from(
                { length: 40 },
                (_, index) =>
                    `Model 'model_${index}' depends on a node that was not found`,
            ),
        ].join('\n');
        renderPanel({
            ...sourcesReport,
            skippedSources: [
                { kind: 'source', name: 'crm', message: longMessage },
            ],
        });

        const reason = within(sourceRow('crm')).getByTestId(
            'compilation-source-reason',
        );
        expect(reason.textContent).toBe(longMessage);
        expect(
            within(sourceRow('crm')).getByText(/model_39/),
        ).toBeInTheDocument();
    });

    test('says how many more explores are kept when the list was cut at 50', () => {
        const keptExplores = Array.from({ length: 50 }, (_, index) => ({
            name: `explore_${index}`,
            joins: [{ alias: 'accounts', sourceName: 'crm' }],
        }));
        renderPanel({
            ...sourcesReport,
            sources: sourcesReport.sources?.map((source) =>
                source.sourceName === 'shop'
                    ? { ...source, exploreCount: 10, keptExploreCount: 62 }
                    : source,
            ),
            keptExplores,
            keptJoiningExploresCount: 62,
        });

        const shop = within(sourceRow('shop'));
        expect(shop.getByText('explore_0 is kept: it joins crm')).toBeVisible();
        expect(
            shop.getByText('explore_49 is kept: it joins crm'),
        ).toBeVisible();
        expect(shop.getByText('and 12 more')).toBeInTheDocument();
    });

    test('shows the same timed warning as the refresh result', () => {
        const warning =
            'Explore "orders" is kept from the last successful refresh before 2026-12-04 10:00 UTC. Join "customers" needs source "crm", which failed in the last refresh.';
        renderPanel(
            {
                ...sourcesReport,
                keptExplores: [
                    {
                        name: 'orders',
                        warning,
                        joins: [{ alias: 'customers', sourceName: 'crm' }],
                    },
                ],
            },
            true,
        );

        expect(screen.getByText(warning)).toBeInTheDocument();
    });

    test('names every skipped source that a kept explore joins', () => {
        renderPanel({
            ...sourcesReport,
            keptExplores: [
                {
                    name: 'orders',
                    joins: [
                        { alias: 'crm_accounts', sourceName: 'crm' },
                        { alias: 'crm_contacts', sourceName: 'crm' },
                        { alias: 'billing', sourceName: 'finance' },
                    ],
                },
            ],
        });

        expect(
            within(sourceRow('shop')).getByText(
                'orders is kept: it joins crm and finance',
            ),
        ).toBeInTheDocument();
    });

    test.each([true, false])(
        'lists the kept explores under the table when several sources keep explores for a join (owner stored: %s)',
        (withOwner) => {
            const keptExplores = [
                {
                    name: 'orders',
                    ...(withOwner ? { sourceName: 'shop' } : {}),
                    joins: [{ alias: 'a', sourceName: 'crm' }],
                },
                {
                    name: 'invoices',
                    ...(withOwner ? { sourceName: 'billing' } : {}),
                    joins: [{ alias: 'b', sourceName: 'crm' }],
                },
            ];
            renderPanel({
                ...sourcesReport,
                sources: [
                    ...(sourcesReport.sources ?? []),
                    {
                        sourceUuid: 'billing-uuid',
                        sourceName: 'billing',
                        status: 'compiled',
                        exploreCount: 1,
                        keptExploreCount: 1,
                    },
                ],
                keptExplores,
                keptJoiningExploresCount: 2,
            });

            expect(cellTexts('shop')[3]).toBe(
                '1 kept: it joins a skipped source',
            );
            expect(cellTexts('billing')[3]).toBe(
                '1 kept: it joins a skipped source',
            );
            const keptList = screen.getByTestId('compilation-kept-explores');
            expect(keptList).toHaveTextContent(
                withOwner
                    ? 'orders (shop) is kept: it joins crm'
                    : 'orders is kept: it joins crm',
            );
            expect(keptList).toHaveTextContent(
                withOwner
                    ? 'invoices (billing) is kept: it joins crm'
                    : 'invoices is kept: it joins crm',
            );
        },
    );

    test('shows the explores with warnings, the first few with their messages', () => {
        const warning = (name: string) => ({
            name,
            warnings: [
                {
                    type: InlineErrorType.SKIPPED_JOIN,
                    message: `Join "accounts" on ${name} was skipped because source "crm" is unavailable.`,
                },
            ],
        });
        renderPanel({
            ...sourcesReport,
            warningCount: 4,
            warningExploreCount: 4,
            exploresWithWarnings: [
                'customers',
                'orders',
                'payments',
                'refunds',
            ].map(warning),
        });

        const warnings = screen.getByTestId('compilation-explore-warnings');
        expect(warnings).toHaveTextContent('4 explores have warnings');
        expect(warnings).toHaveTextContent(
            'customers: Join "accounts" on customers was skipped because source "crm" is unavailable.',
        );
        expect(warnings).toHaveTextContent('payments:');
        expect(warnings).not.toHaveTextContent('refunds');
        expect(warnings).toHaveTextContent('and 1 more');
    });

    test('shows no warning line for a report without warnings', () => {
        renderPanel(sourcesReport);

        expect(
            screen.queryByTestId('compilation-explore-warnings'),
        ).not.toBeInTheDocument();
    });

    test('keeps the scrollbar of a long reason off the text', () => {
        renderPanel(sourcesReport);

        const reason = within(sourceRow('crm')).getByTestId(
            'compilation-source-reason',
        );
        expect(reason.closest('[data-offset-scrollbars="y"]')).not.toBeNull();
    });

    test('says Kept for a source that compiled and only kept explores for a join', () => {
        renderPanel({
            ...sourcesReport,
            sources: [
                ...(sourcesReport.sources ?? []),
                {
                    sourceUuid: 'finance-uuid',
                    sourceName: 'finance',
                    status: 'compiled',
                    exploreCount: 0,
                    keptExploreCount: 2,
                },
            ],
        });

        expect(cellTexts('finance').slice(0, 3)).toEqual([
            'finance',
            'Kept',
            '2 kept',
        ]);
        expect(cellTexts('shop').slice(1, 3)).toEqual([
            'Updated',
            '2 updated · 1 kept',
        ]);
    });

    test('says Updated with 0 updated for a source that compiled no explores and kept none', () => {
        renderPanel({
            ...sourcesReport,
            sources: [
                {
                    sourceUuid: 'empty-uuid',
                    sourceName: 'empty',
                    status: 'compiled',
                    exploreCount: 0,
                    keptExploreCount: 0,
                },
            ],
        });

        expect(cellTexts('empty').slice(0, 3)).toEqual([
            'empty',
            'Updated',
            '0 updated',
        ]);
    });
});
