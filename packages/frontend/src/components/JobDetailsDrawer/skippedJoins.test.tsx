import { JobStatusType, JobType, type Job } from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ActiveJobContext from '../../providers/ActiveJob/context';
import JobDetailsDrawer from './index';

vi.mock('./ProjectCompileLog', () => ({
    default: () => <div data-testid="compile-log">Compilation log</div>,
}));

const doneJob = (
    jobResults: Extract<
        Job,
        { jobType: JobType.COMPILE_PROJECT }
    >['jobResults'],
): Job => ({
    jobUuid: 'job-uuid',
    projectUuid: 'project-uuid',
    userUuid: 'user-uuid',
    createdAt: new Date('2026-10-07T00:00:00Z'),
    updatedAt: new Date('2026-10-07T00:01:00Z'),
    jobType: JobType.COMPILE_PROJECT,
    jobStatus: JobStatusType.DONE,
    steps: [],
    jobResults,
});

const renderDrawer = (job: Job) =>
    render(
        <MantineProvider>
            <ActiveJobContext.Provider
                value={{
                    activeJob: job,
                    activeJobId: job.jobUuid,
                    activeJobIsRunning: false,
                    isJobsDrawerOpen: true,
                    setActiveJobId: vi.fn(),
                    setQuietActiveJobId: vi.fn(),
                    setIsJobsDrawerOpen: vi.fn(),
                }}
            >
                <JobDetailsDrawer />
            </ActiveJobContext.Provider>
        </MantineProvider>,
    );

describe('job details after a refresh that skipped joins', () => {
    it('lists each skipped join above the compile log and does not say that all went well', async () => {
        renderDrawer(
            doneJob({
                indexCatalogJobUuid: 'catalog-job-uuid',
                skippedJoins: [
                    {
                        exploreName: 'customer_revenue',
                        message:
                            'Join "customers" was skipped: it runs on another connection.',
                    },
                    {
                        exploreName: 'invoices',
                        message:
                            'Join "orders" was skipped: it runs on another connection.',
                    },
                ],
            }),
        );

        expect(
            await screen.findByRole('heading', {
                level: 4,
                name: 'Some joins were skipped',
            }),
        ).toBeInTheDocument();
        expect(
            screen.queryByText('Successfully synced project!'),
        ).not.toBeInTheDocument();

        const list = screen.getByRole('list', { name: 'Skipped joins' });
        const items = within(list).getAllByRole('listitem');
        expect(items).toHaveLength(2);
        expect(items[0]).toHaveTextContent('customer_revenue');
        expect(items[0]).toHaveTextContent(
            'Join "customers" was skipped: it runs on another connection.',
        );
        expect(items[1]).toHaveTextContent('invoices');
        expect(
            list.compareDocumentPosition(screen.getByTestId('compile-log')) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });

    it('keeps the title and shows no list when no join was skipped', async () => {
        renderDrawer(doneJob({ indexCatalogJobUuid: 'catalog-job-uuid' }));

        expect(
            await screen.findByRole('heading', {
                level: 4,
                name: 'Successfully synced project!',
            }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('list', { name: 'Skipped joins' }),
        ).not.toBeInTheDocument();
    });
});
