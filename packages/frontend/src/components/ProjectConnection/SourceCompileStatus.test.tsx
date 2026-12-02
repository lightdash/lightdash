import { act, screen } from '@testing-library/react';
import { type ComponentProps } from 'react';
import { MemoryRouter } from 'react-router';
import { renderWithProviders } from '../../testing/testUtils';
import { type CompileStatus } from './compileStatus';
import { CompileSummary } from './SourceCompileStatus';

vi.mock('../../providers/ActiveJob/useActiveJob', () => ({
    default: () => ({ setIsJobsDrawerOpen: vi.fn() }),
}));

const startedAt = new Date('2026-12-02T10:00:00Z');

const running: CompileStatus = {
    kind: 'running',
    step: 'Compiling',
    steps: [
        { label: 'Syncing content from the repo', state: 'done' },
        { label: 'Compiling', state: 'running' },
    ],
    startedAt,
};

const compiled: CompileStatus = {
    kind: 'compiled',
    at: null,
    tableCount: 42,
    errorTableCount: 0,
};

const props: Omit<ComponentProps<typeof CompileSummary>, 'status'> = {
    projectUuid: 'project',
    sourceCount: 2,
    onCompile: () => {},
    isStarting: false,
    disabled: false,
};

describe('CompileSummary', () => {
    beforeEach(() => {
        vi.useFakeTimers({ shouldAdvanceTime: false });
        vi.setSystemTime(startedAt);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('counts up while it compiles, holds the result, then settles', () => {
        const { rerender } = renderWithProviders(
            <MemoryRouter>
                <CompileSummary {...props} status={running} />
            </MemoryRouter>,
        );

        expect(screen.getByText(/Compiling 2 sources/)).toBeInTheDocument();
        expect(
            screen.getByText('Syncing content from the repo'),
        ).toBeInTheDocument();

        act(() => {
            vi.advanceTimersByTime(18_000);
        });
        expect(screen.getByText(/0:18/)).toBeInTheDocument();

        rerender(
            <MemoryRouter>
                <CompileSummary {...props} status={compiled} />
            </MemoryRouter>,
        );
        expect(
            screen.getByText('Compiled 42 tables in 0:18'),
        ).toBeInTheDocument();
        expect(screen.getByText('No errors')).toBeInTheDocument();

        act(() => {
            vi.advanceTimersByTime(4_000);
        });
        expect(screen.getByText('Compiled just now')).toBeInTheDocument();
        expect(screen.getByText('42 tables')).toBeInTheDocument();
    });

    it('offers to try again when the compile fails', () => {
        renderWithProviders(
            <MemoryRouter>
                <CompileSummary
                    {...props}
                    status={{
                        kind: 'failed',
                        error: 'column "amount" does not exist',
                    }}
                />
            </MemoryRouter>,
        );

        expect(screen.getByRole('alert')).toHaveTextContent("Couldn't compile");
        expect(
            screen.queryByText('column "amount" does not exist'),
        ).not.toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'View log' }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Try again' }),
        ).toBeInTheDocument();
    });
});
