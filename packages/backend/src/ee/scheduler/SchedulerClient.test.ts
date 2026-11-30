import {
    AnyType,
    EE_SCHEDULER_TASKS,
    JobPriority,
    type AiAgentReviewClassifierJobPayload,
} from '@lightdash/common';
import {
    aiAgentMemoryDistillEventRunAt,
    aiAgentReviewRunAt,
    CommercialSchedulerClient,
} from './SchedulerClient';

describe('aiAgentReviewRunAt', () => {
    const now = new Date('2026-06-04T11:33:48.000Z');

    it('defers feedback_changed reviews so a rate-then-comment pair coalesces', () => {
        const runAt = aiAgentReviewRunAt('feedback_changed', now);
        // Delayed by the debounce window so the shared jobKey can replace the
        // still-pending job when the comment arrives shortly after the rating.
        expect(runAt.getTime() - now.getTime()).toBe(60_000);
    });

    it('runs response_saved reviews immediately', () => {
        const runAt = aiAgentReviewRunAt('response_saved', now);
        expect(runAt.getTime()).toBe(now.getTime());
    });
});

describe('AI agent review classifier jobs', () => {
    it('queues reviews at low priority so they cannot delay validation', async () => {
        const addJob = vi.fn().mockResolvedValue({ id: 'job' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const payload: AiAgentReviewClassifierJobPayload = {
            eventType: 'response_saved',
            organizationUuid: 'org',
            projectUuid: 'project',
            userUuid: 'user',
            agentUuid: 'agent',
            threadUuid: 'thread',
            promptUuid: 'prompt',
        };

        await client.aiAgentReviewClassifier(payload);

        expect(addJob).toHaveBeenCalledExactlyOnceWith(
            EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_CLASSIFIER,
            payload,
            expect.objectContaining({ priority: JobPriority.LOW }),
        );
    });
});

describe('Slack artifact image jobs', () => {
    it.each([false, true])(
        'preserves the image marker and serializes retries: %s',
        async (enabled) => {
            const addJob = vi.fn().mockResolvedValue({ id: 'job' });
            const client = Object.create(
                CommercialSchedulerClient.prototype,
            ) as CommercialSchedulerClient;
            client.graphileUtils = Promise.resolve({ addJob } as AnyType);
            const payload = {
                ...(enabled
                    ? {
                          agentWork: {
                              userUuid: 'user',
                              organizationUuid: 'org',
                              projectUuid: 'project',
                          },
                      }
                    : {}),
                slackPromptUuid: 'prompt',
                organizationUuid: 'org',
                projectUuid: 'project',
                userUuid: 'user',
            };
            await client.slackAiArtifactImages(payload);
            expect(addJob).toHaveBeenCalledExactlyOnceWith(
                EE_SCHEDULER_TASKS.SLACK_AI_ARTIFACT_IMAGES,
                payload,
                expect.objectContaining({
                    jobKey: 'slack-ai-artifact-images:prompt',
                    queueName: 'slack-ai-artifact-images:prompt',
                    jobKeyMode: 'preserve_run_at',
                    maxAttempts: 6,
                }),
            );
        },
    );
});

describe('Slack AI prompt jobs', () => {
    it('deduplicates retries by prompt without delaying the existing job', async () => {
        const addJob = vi.fn().mockResolvedValue({ id: 'job' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const payload = {
            slackPromptUuid: 'prompt',
            organizationUuid: 'org',
            projectUuid: 'project',
            userUuid: 'user',
        };

        await client.slackAiPrompt(payload);

        expect(addJob).toHaveBeenCalledExactlyOnceWith(
            EE_SCHEDULER_TASKS.SLACK_AI_PROMPT,
            payload,
            expect.objectContaining({
                jobKey: 'slack-ai-prompt:prompt',
                jobKeyMode: 'preserve_run_at',
            }),
        );
    });
});

describe('aiAgentMemoryDistillEventRunAt', () => {
    it('defers event-driven distills so a burst of thread activity coalesces', () => {
        const now = new Date('2026-06-04T11:33:48.000Z');
        const runAt = aiAgentMemoryDistillEventRunAt(now);
        // Delayed so the per-thread jobKey replaces the still-pending job when
        // the next turn or the feedback comment lands shortly after.
        expect(runAt.getTime() - now.getTime()).toBe(180_000);
    });
});

describe('CommercialSchedulerClient.aiDeepResearch', () => {
    it('enqueues one uniquely keyed attempt per durable run', async () => {
        const addJob = vi.fn().mockResolvedValue({ id: 'job-1' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const payload = {
            aiDeepResearchRunUuid: 'run-1',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            userUuid: 'user-1',
        };

        await client.aiDeepResearch(payload);

        expect(addJob).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.AI_DEEP_RESEARCH,
            payload,
            expect.objectContaining({
                maxAttempts: 1,
                jobKey: 'ai-deep-research:run-1',
            }),
        );
    });
});

describe('CommercialSchedulerClient.aiAgentReviewWriteback', () => {
    it('keeps the initial key stable and gives a continuation a run-specific key', async () => {
        const addJob = vi
            .fn()
            .mockResolvedValueOnce({ id: 'job-1' })
            .mockResolvedValueOnce({ id: 'job-2' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const payload = {
            fingerprint: 'fingerprint-1',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            userUuid: 'user-1',
            remediationUuid: 'remediation-1',
        };
        const initialRunAt = new Date('2026-08-27T12:00:00.000Z');
        const continuationRunAt = new Date('2026-08-27T12:00:05.000Z');

        await client.aiAgentReviewWriteback(payload, initialRunAt);
        await client.aiAgentReviewWriteback(payload, continuationRunAt, true);

        expect(addJob).toHaveBeenNthCalledWith(
            1,
            EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_WRITEBACK,
            payload,
            expect.objectContaining({
                runAt: initialRunAt,
                jobKey: 'ai-agent-review-writeback:fingerprint-1',
            }),
        );
        expect(addJob).toHaveBeenNthCalledWith(
            2,
            EE_SCHEDULER_TASKS.AI_AGENT_REVIEW_WRITEBACK,
            payload,
            expect.objectContaining({
                runAt: continuationRunAt,
                jobKey: 'ai-agent-review-writeback:fingerprint-1:continuation:1787832005000',
            }),
        );
    });
});

describe('CommercialSchedulerClient.ingestExternalSourceAttachment', () => {
    it('uses an attachment-only task that old workers cannot claim', async () => {
        const addJob = vi.fn().mockResolvedValue({ id: 'job-1' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const payload = {
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            userUuid: 'user-1',
            sourceUuid: 'source-1',
            attemptUuid: 'attempt-1',
        };
        const runAt = new Date('2026-08-21T12:00:00.000Z');

        await client.ingestExternalSourceAttachment(payload, { runAt });

        expect(addJob).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.INGEST_EXTERNAL_SOURCE_ATTACHMENT,
            payload,
            expect.objectContaining({
                maxAttempts: 5,
                jobKey: 'external-source-attachment-ingest:attempt-1',
                runAt,
            }),
        );
    });
});

describe('CommercialSchedulerClient.aiAgentMemoryDistill', () => {
    it('enqueues one keyed attempt per thread', async () => {
        const addJob = vi.fn().mockResolvedValue({ id: 'job-1' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const payload = {
            threadUuid: 'thread-1',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            userUuid: 'system',
            sweptUpdatedAt: '2026-07-22T05:00:00.000Z',
        };

        await client.aiAgentMemoryDistill(payload);

        expect(addJob).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.AI_AGENT_MEMORY_DISTILL,
            payload,
            expect.objectContaining({
                maxAttempts: 1,
                jobKey: 'ai-agent-memory-distill:thread-1',
                queueName: 'ai-agent-memory-distill:project-1',
                priority: JobPriority.LOW,
            }),
        );
    });

    it('schedules an event-driven distill at the debounced runAt', async () => {
        const addJob = vi.fn().mockResolvedValue({ id: 'job-1' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const runAt = new Date('2026-06-04T11:34:48.000Z');

        await client.aiAgentMemoryDistill(
            {
                threadUuid: 'thread-1',
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
                userUuid: 'user-1',
            },
            runAt,
        );

        expect(addJob).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.AI_AGENT_MEMORY_DISTILL,
            expect.not.objectContaining({ sweptUpdatedAt: expect.anything() }),
            expect.objectContaining({
                runAt,
                jobKey: 'ai-agent-memory-distill:thread-1',
            }),
        );
    });
});

describe('CommercialSchedulerClient.aiAgentMemoryConsolidatePartition', () => {
    it('enqueues one keyed attempt per partition on the project queue', async () => {
        const addJob = vi.fn().mockResolvedValue({ id: 'job-1' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const payload = {
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            userUuid: 'system',
            ownerUserUuid: 'owner-1',
        };

        await client.aiAgentMemoryConsolidatePartition(payload);

        expect(addJob).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.CONSOLIDATE_AI_AGENT_MEMORY_PARTITION,
            payload,
            expect.objectContaining({
                maxAttempts: 1,
                jobKey: 'ai-agent-memory-consolidate:project-1:owner-1',
                queueName: 'ai-agent-memory-consolidate:project-1',
                priority: JobPriority.LOW,
            }),
        );
    });
});

describe('CommercialSchedulerClient.mobilePushLiveActivity', () => {
    it('keeps one replaceable reconciliation job per activity', async () => {
        const addJob = vi.fn().mockResolvedValue({ id: 'job-1' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const payload = {
            liveActivityUuid: 'activity-1',
            organizationUuid: 'organization-1',
            projectUuid: 'project-1',
            userUuid: 'user-1',
        };
        const runAt = new Date('2026-08-30T12:04:00.000Z');

        await client.mobilePushLiveActivity(payload, runAt);

        expect(addJob).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY,
            payload,
            {
                runAt,
                maxAttempts: 5,
                jobKey: 'mobile-push-live-activity:activity-1',
                priority: JobPriority.MEDIUM,
            },
        );
    });
});

describe('CommercialSchedulerClient.mobilePushLiveActivityStart', () => {
    it('uses a stable attempt key and a bounded retry policy', async () => {
        const addJob = vi.fn().mockResolvedValue({ id: 'job-1' });
        const client = Object.create(
            CommercialSchedulerClient.prototype,
        ) as CommercialSchedulerClient;
        client.graphileUtils = Promise.resolve({ addJob } as AnyType);
        const payload = {
            liveActivityStartAttemptUuid: 'attempt-1',
            organizationUuid: 'organization-1',
            projectUuid: 'project-1',
            userUuid: 'user-1',
        };
        const runAt = new Date('2026-08-31T12:00:00.000Z');

        await client.mobilePushLiveActivityStart(payload, runAt);

        expect(addJob).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.MOBILE_PUSH_LIVE_ACTIVITY_START,
            payload,
            {
                runAt,
                maxAttempts: 5,
                jobKey: 'mobile-push-live-activity-start:attempt-1',
                priority: JobPriority.MEDIUM,
            },
        );
    });
});
