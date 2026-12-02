import {
    JobStatusType,
    JobStepStatusType,
    JobType,
    type Job,
    type ProjectCompileLog,
} from '@lightdash/common';

export type CompileStep = {
    label: string;
    state: 'done' | 'running' | 'pending';
};

const stepStateFor = (
    status: JobStepStatusType,
): CompileStep['state'] | null => {
    switch (status) {
        case JobStepStatusType.DONE:
            return 'done';
        case JobStepStatusType.RUNNING:
            return 'running';
        case JobStepStatusType.PENDING:
            return 'pending';
        default:
            return null;
    }
};

const startedAtOf = (job: Job): Date | null => {
    const startedAt = new Date(job.createdAt);
    return Number.isNaN(startedAt.getTime()) ? null : startedAt;
};

export type CompileStatus =
    | { kind: 'loading' }
    | { kind: 'none' }
    | {
          kind: 'running';
          step: string | null;
          steps: CompileStep[];
          startedAt: Date | null;
      }
    | { kind: 'failed'; error: string | null }
    | {
          kind: 'compiled';
          at: Date | null;
          tableCount: number;
          errorTableCount: number;
      };

const isRunning = (status: JobStatusType) =>
    status === JobStatusType.STARTED || status === JobStatusType.RUNNING;

export const compileStatusFor = ({
    projectUuid,
    activeJob,
    latestLog,
    isLoadingLogs = false,
}: {
    projectUuid: string;
    activeJob: Job | undefined;
    latestLog: ProjectCompileLog | undefined;
    isLoadingLogs?: boolean;
}): CompileStatus => {
    const job =
        activeJob &&
        activeJob.projectUuid === projectUuid &&
        activeJob.jobType === JobType.COMPILE_PROJECT
            ? activeJob
            : undefined;

    if (job && isRunning(job.jobStatus)) {
        const runningStep = job.steps.find(
            (step) => step.stepStatus === JobStepStatusType.RUNNING,
        );
        const steps = job.steps.flatMap((step) => {
            const state = stepStateFor(step.stepStatus);
            return state ? [{ label: step.stepLabel, state }] : [];
        });
        return {
            kind: 'running',
            step: runningStep?.stepLabel ?? null,
            steps,
            startedAt: startedAtOf(job),
        };
    }
    if (job && job.jobStatus === JobStatusType.ERROR) {
        const failedStep = job.steps.find(
            (step) => step.stepStatus === JobStepStatusType.ERROR,
        );
        return { kind: 'failed', error: failedStep?.stepError ?? null };
    }
    if (job && job.jobStatus === JobStatusType.DONE) {
        return {
            kind: 'compiled',
            at: null,
            tableCount: job.jobResults?.total ?? 0,
            errorTableCount: job.jobResults?.errorCount ?? 0,
        };
    }
    if (isLoadingLogs) return { kind: 'loading' };
    if (latestLog) {
        return {
            kind: 'compiled',
            at: new Date(latestLog.createdAt),
            tableCount: latestLog.report.totalExploresCount,
            errorTableCount: latestLog.report.errorExploresCount,
        };
    }
    return { kind: 'none' };
};
