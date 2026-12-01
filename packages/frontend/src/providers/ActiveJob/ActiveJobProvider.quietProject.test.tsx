import { JobStatusType, JobType, type Job } from '@lightdash/common';
import { screen } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import ActiveJobProvider from './ActiveJobProvider';
import useActiveJob from './useActiveJob';

const runningJob = (projectUuid: string | undefined): Job => ({
    jobUuid: 'job-uuid',
    projectUuid,
    userUuid: 'user-uuid',
    createdAt: new Date(),
    updatedAt: new Date(),
    jobStatus: JobStatusType.RUNNING,
    jobType: JobType.COMPILE_PROJECT,
    steps: [],
});

const served = vi.hoisted(() => ({ job: undefined as Job | undefined }));

vi.mock('../../hooks/useRefreshServer', async (importOriginal) => ({
    ...(await importOriginal()),
    useJob: (jobId: string | undefined) => ({
        data: jobId ? served.job : undefined,
    }),
}));

vi.mock('../../hooks/toaster/useToaster', () => ({
    default: () => ({
        showToastWarning: vi.fn(),
        showToastSuccess: vi.fn(),
        showToastInfo: vi.fn(),
        showToastApiError: vi.fn(),
    }),
}));

const StartQuietJob = ({ projectUuid }: { projectUuid?: string }) => {
    const { setQuietActiveJobId, activeJob } = useActiveJob();
    useEffect(() => {
        setQuietActiveJobId('job-uuid', projectUuid);
    }, [setQuietActiveJobId, projectUuid]);
    return <span>project: {activeJob?.projectUuid ?? 'none'}</span>;
};

const renderQuietJob = (projectUuid?: string) =>
    renderWithProviders(
        <MemoryRouter>
            <ActiveJobProvider>
                <StartQuietJob projectUuid={projectUuid} />
            </ActiveJobProvider>
        </MemoryRouter>,
    );

it('fills in the project a quiet job was started for when the job has none', async () => {
    served.job = runningJob(undefined);
    renderQuietJob('project-uuid');

    expect(
        await screen.findByText('project: project-uuid'),
    ).toBeInTheDocument();
});

it('keeps the project the job reports', async () => {
    served.job = runningJob('job-project-uuid');
    renderQuietJob('project-uuid');

    expect(
        await screen.findByText('project: job-project-uuid'),
    ).toBeInTheDocument();
});
