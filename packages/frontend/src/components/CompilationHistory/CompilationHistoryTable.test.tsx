import { type ProjectCompileLog } from '@lightdash/common';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProviders } from '../../testing/testUtils';
import CompilationHistoryTable from './CompilationHistoryTable';
import {
    cliDeployReport,
    makeCompileLog,
    singleSourceReport,
    sourcesReport,
} from './compilationReports.mock';

const mocks = vi.hoisted(() => ({
    logs: [] as ProjectCompileLog[],
}));

vi.mock('../../hooks/useIndividualDbtSourceCompileEnabled', () => ({
    useIndividualDbtSourceCompileEnabled: () => false,
}));

vi.mock('../../hooks/useProject', () => ({
    useProject: () => ({ data: { projectUuid: 'project-uuid' } }),
}));

vi.mock('../../hooks/useProjectCompileLogs', () => ({
    useProjectCompileLogs: () => ({
        data: {
            pages: [
                {
                    data: mocks.logs,
                    pagination: { totalResults: mocks.logs.length },
                },
            ],
        },
        fetchNextPage: vi.fn(),
        isError: false,
        isFetching: false,
        isLoading: false,
    }),
}));

vi.mock('../../hooks/useInfiniteScroll', () => ({
    useInfiniteScroll: () => ({ containerRef: { current: null } }),
}));

vi.mock('./CompilationLogDrawer', () => ({
    CompilationLogDrawer: ({ opened }: { opened: boolean }) =>
        opened ? <div>Compilation log drawer</div> : null,
}));

vi.mock('./CompilationHistoryTopToolbar', () => ({
    CompilationHistoryTopToolbar: () => null,
}));

const sourcesLog = makeCompileLog({
    projectCompileLogId: 'sources-log',
    report: sourcesReport,
});
const oldLog = makeCompileLog({
    projectCompileLogId: 'old-log',
    createdAt: new Date('2026-12-03T09:44:00Z'),
    report: singleSourceReport,
});
const deployLog = makeCompileLog({
    projectCompileLogId: 'deploy-log',
    compilationSource: 'cli_deploy',
    report: cliDeployReport,
});

const renderTable = (logs: ProjectCompileLog[]) => {
    mocks.logs = logs;
    return renderWithProviders(
        <CompilationHistoryTable projectUuid="project-uuid" />,
    );
};

const dataRow = (text: string) => {
    const row = screen
        .getAllByRole('row')
        .find((candidate) => candidate.textContent?.includes(text));
    if (!row) throw new Error(`No row with ${text}`);
    return row;
};

describe('CompilationHistoryTable', () => {
    beforeEach(() => {
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
            1200,
        );
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(
            600,
        );
    });
    afterEach(() => vi.restoreAllMocks());

    test('a row with sources has a closed control that opens one line for each source', () => {
        renderTable([sourcesLog, oldLog]);

        const toggle = screen.getByRole('button', { name: 'Sources' });
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByText('Not read')).not.toBeInTheDocument();

        fireEvent.click(toggle);

        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        const panel = document.getElementById(
            toggle.getAttribute('aria-controls') ?? '',
        );
        expect(panel).not.toBeNull();
        expect(within(panel!).getByText('Not read')).toBeVisible();
        expect(within(panel!).getByText('Skipped')).toBeVisible();
        expect(
            screen.queryByText('Compilation log drawer'),
        ).not.toBeInTheDocument();

        fireEvent.click(toggle);

        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByText('Not read')).not.toBeInTheDocument();
    });

    test('the open part follows its row in reading order', () => {
        renderTable([sourcesLog, oldLog]);

        fireEvent.click(screen.getByRole('button', { name: 'Sources' }));

        const rows = screen.getAllByRole('row');
        const sourcesRowIndex = rows.indexOf(dataRow('2 updated · 2 kept'));
        expect(rows[sourcesRowIndex + 1]).toHaveTextContent('Not read');
    });

    test('a row without sources has no control and shows the explore count as before', () => {
        renderTable([oldLog]);

        expect(
            screen.queryByRole('button', { name: 'Sources' }),
        ).not.toBeInTheDocument();
        expect(dataRow('Ada Lovelace')).not.toHaveTextContent('updated');
    });

    test('a row click still opens the compilation log', () => {
        renderTable([sourcesLog]);

        fireEvent.click(dataRow('2 updated · 2 kept'));

        expect(screen.getByText('Compilation log drawer')).toBeInTheDocument();
    });

    test('a CLI deploy row names the source it filled', () => {
        renderTable([deployLog]);

        expect(dataRow('CLI Deploy')).toHaveTextContent('to events');
    });

    test('the columns fit the page at 1280 px wide with the settings sidebar open', () => {
        const visibleTableWidth = 855;
        renderTable([sourcesLog]);

        expect(
            screen.getAllByRole('columnheader').map((cell) => cell.textContent),
        ).toEqual([
            'Timestamp',
            'Source',
            'Triggered by user',
            'Explores',
            'Metrics',
            'Status',
        ]);
        const minWidth = document
            .querySelector('table')
            ?.style.minWidth.match(/([\d.]+)rem/)?.[1];
        expect(Number(minWidth) * 16).toBeLessThanOrEqual(
            visibleTableWidth - 15,
        );
    });
});
