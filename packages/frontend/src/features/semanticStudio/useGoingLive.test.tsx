import { JobStatusType, JobType, type Job } from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type PropsWithChildren } from 'react';
import { expect, it, vi } from 'vitest';
import { rememberGoingLive, useGoingLive } from './useGoingLive';

const api = vi.hoisted(() => vi.fn());

vi.mock('../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => api,
}));

it.each([
    { failsRefresh: true, stage: 'failed' },
    { failsRefresh: false, stage: 'done' },
])(
    'shows a completed update with skipped sources as $stage',
    async ({ failsRefresh, stage }) => {
        const client = new QueryClient({
            defaultOptions: { queries: { cacheTime: 0, retry: false } },
        });
        const projectUuid = 'project';
        const prUrl = 'https://example.com/pull/1';
        const jobUuid = 'compile-job';
        const job: Job = {
            jobUuid,
            projectUuid,
            userUuid: 'user',
            createdAt: new Date(),
            updatedAt: new Date(),
            jobType: JobType.COMPILE_PROJECT,
            jobStatus: JobStatusType.DONE,
            jobResults: {
                indexCatalogJobUuid: 'index-job',
                skippedSources: [
                    {
                        kind: 'source',
                        name: 'orders',
                        message: 'The branch could not be read.\nMore details.',
                    },
                ],
                skippedSourcesFailRefresh: failsRefresh,
            },
            steps: [],
        };
        api.mockResolvedValue(job);
        rememberGoingLive(client, projectUuid, prUrl, jobUuid);
        const { result } = renderHook(() => useGoingLive(projectUuid, prUrl), {
            wrapper: ({ children }: PropsWithChildren) => (
                <QueryClientProvider client={client}>
                    {children}
                </QueryClientProvider>
            ),
        });

        await waitFor(() =>
            expect(result.current).toEqual({
                status: stage,
                skippedSources: failsRefresh
                    ? job.jobResults?.skippedSources
                    : [],
            }),
        );
    },
);
