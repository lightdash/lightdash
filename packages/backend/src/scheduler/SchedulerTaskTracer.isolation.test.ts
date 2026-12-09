import * as Sentry from '@sentry/node';
import { traceTasks } from './SchedulerTaskTracer';
import type { TypedTaskList } from './types';

const makeHelpers = (id: string, taskIdentifier: string) =>
    ({
        job: {
            id,
            queue_name: 'q',
            task_identifier: taskIdentifier,
            priority: 0,
            attempts: 1,
            max_attempts: 3,
            locked_at: null,
            locked_by: 'worker-1',
            created_at: new Date(),
            key: null,
            run_at: new Date(),
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any;

const getErrorScopeTags = () => ({
    ...Sentry.getGlobalScope().getScopeData().tags,
    ...Sentry.getIsolationScope().getScopeData().tags,
    ...Sentry.getCurrentScope().getScopeData().tags,
});

describe('traceTasks Sentry scope isolation', () => {
    beforeAll(() => {
        Sentry.init({ dsn: undefined, tracesSampleRate: 0 });
    });

    it('keeps tags of concurrent jobs apart', async () => {
        let release: () => void = () => {};
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const seen: Record<string, Record<string, unknown>> = {};
        const tasks: Partial<TypedTaskList> = {
            compileProject: async () => {
                await gate;
                seen.compile = getErrorScopeTags();
            },
            checkForStuckJobs: async () => {
                await gate;
                seen.stuck = getErrorScopeTags();
            },
        };
        const traced = traceTasks(tasks);

        const compile = traced.compileProject!(
            {
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
                userUuid: 'user-1',
            },
            makeHelpers('job-compile', 'compileProject'),
        );
        const stuck = traced.checkForStuckJobs!(
            {},
            makeHelpers('job-stuck', 'checkForStuckJobs'),
        );
        await new Promise((resolve) => {
            setTimeout(resolve, 10);
        });
        release();
        await Promise.all([compile, stuck]);

        expect(seen.compile).toMatchObject({
            'scheduler.task': 'compileProject',
            'job.id': 'job-compile',
            'organization.uuid': 'org-1',
        });
        expect(seen.stuck).toMatchObject({
            'scheduler.task': 'checkForStuckJobs',
            'job.id': 'job-stuck',
        });
        expect(seen.stuck).not.toHaveProperty('organization.uuid');
        expect(getErrorScopeTags()).not.toHaveProperty('scheduler.task');
    });
});
