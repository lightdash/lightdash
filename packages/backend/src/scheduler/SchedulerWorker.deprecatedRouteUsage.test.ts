import { ALL_TASK_NAMES, SCHEDULER_TASKS } from '@lightdash/common';
import { type LightdashConfig } from '../config/parseConfig';
import {
    SchedulerWorker,
    type SchedulerWorkerArguments,
} from './SchedulerWorker';

class TestableSchedulerWorker extends SchedulerWorker {
    public exposeFullTaskList() {
        return this.getFullTaskList();
    }

    public exposeEnabledCronItems() {
        return this.getEnabledCronItems();
    }
}

const emptyPayload = {
    organizationUuid: 'org-uuid',
    projectUuid: 'project-uuid',
    userUuid: 'user-uuid',
};

const makeWorker = (
    deleteOlderThan: import('vitest').Mock,
    tasks: string[] = [...ALL_TASK_NAMES],
) =>
    new TestableSchedulerWorker({
        lightdashConfig: {
            scheduler: {
                tasks,
                concurrency: 1,
                pollInterval: 1000,
                jobTimeout: 60_000,
                quiesce: {
                    pollInterval: 2_000,
                    gracePeriod: 180_000,
                    resumeJitter: 60_000,
                    resumeRampPeriod: 180_000,
                },
                queryHistory: {
                    cleanup: {
                        enabled: false,
                        schedule: '0 0 * * *',
                        retentionDays: 30,
                        batchSize: 100,
                        delayMs: 0,
                        maxBatches: 1,
                    },
                },
            },
            usageEvents: { enabled: false },
            database: { connectionUri: 'postgres://noop' },
        } as unknown as LightdashConfig,
        deprecatedRouteUsageModel: { deleteOlderThan },
    } as unknown as SchedulerWorkerArguments);

describe('SchedulerWorker — deprecated route usage cleanup', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('deletes usage older than 35 days', async () => {
        vi.useFakeTimers();
        vi.setSystemTime('2026-12-11T02:25:00.000Z');
        const deleteOlderThan = vi.fn(async () => 12);
        const worker = makeWorker(deleteOlderThan);

        await worker
            .exposeFullTaskList()
            [SCHEDULER_TASKS.CLEAN_DEPRECATED_ROUTE_USAGE](
                emptyPayload,
                {} as never,
            );

        expect(deleteOlderThan).toHaveBeenCalledExactlyOnceWith(
            35,
            new Date('2026-12-11T02:25:00.000Z'),
        );
    });

    it('rethrows a failed delete so the job is retried', async () => {
        const worker = makeWorker(
            vi.fn(async () => {
                throw new Error('db down');
            }),
        );

        await expect(
            worker
                .exposeFullTaskList()
                [SCHEDULER_TASKS.CLEAN_DEPRECATED_ROUTE_USAGE](
                    emptyPayload,
                    {} as never,
                ),
        ).rejects.toThrow('db down');
    });

    it('runs every day, and not at all when the task is excluded', () => {
        const scheduled = (worker: TestableSchedulerWorker) =>
            worker
                .exposeEnabledCronItems()
                .filter(
                    (item) =>
                        item.task ===
                        SCHEDULER_TASKS.CLEAN_DEPRECATED_ROUTE_USAGE,
                )
                .map((item) => item.pattern);

        expect(scheduled(makeWorker(vi.fn()))).toEqual(['25 2 * * *']);
        expect(
            scheduled(
                makeWorker(
                    vi.fn(),
                    ALL_TASK_NAMES.filter(
                        (task) =>
                            task !==
                            SCHEDULER_TASKS.CLEAN_DEPRECATED_ROUTE_USAGE,
                    ),
                ),
            ),
        ).toEqual([]);
    });
});
