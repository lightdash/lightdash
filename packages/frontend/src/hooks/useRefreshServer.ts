import {
    JobStatusType,
    JobStepStatusType,
    JobType,
    type ApiError,
    type ApiRefreshResults,
    type Job,
    type JobStep,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../api';
import useActiveJob from '../providers/ActiveJob/useActiveJob';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import useToaster from './toaster/useToaster';
import { useProjectUuid } from './useProjectUuid';

export const jobStepStatusLabel = (status: JobStepStatusType) => {
    switch (status) {
        case JobStepStatusType.DONE:
            return 'Completed';
        case JobStepStatusType.PENDING:
            return 'Pending';
        case JobStepStatusType.SKIPPED:
            return 'Skipped';
        case JobStepStatusType.ERROR:
            return 'Error';
        case JobStepStatusType.RUNNING:
            return 'Running';
        default:
            throw new Error('Unknown job step status');
    }
};
export const jobStatusLabel = (status: JobStatusType, jobType?: JobType) => {
    if (jobType === JobType.CREATE_PROJECT) {
        switch (status) {
            case JobStatusType.DONE:
                return 'Project created!';
            case JobStatusType.STARTED:
                return 'Pending project creation';
            case JobStatusType.ERROR:
                return 'Error while creating project';
            case JobStatusType.RUNNING:
                return 'Creating your project';
            default:
                throw new Error('Unknown job status');
        }
    }
    switch (status) {
        case JobStatusType.DONE:
            return 'Successfully synced project!';
        case JobStatusType.STARTED:
            return 'Pending sync';
        case JobStatusType.ERROR:
            return 'Error while syncing project';
        case JobStatusType.RUNNING:
            return 'Syncing project';
        default:
            throw new Error('Unknown job status');
    }
};

const SKIPPED_JOINS_IN_TOAST = 3;

const skippedJoinLines = (
    skippedJoins: { exploreName: string; message: string }[],
): string[] => [
    ...skippedJoins
        .slice(0, SKIPPED_JOINS_IN_TOAST)
        .map(({ exploreName, message }) => `- ${exploreName}: ${message}`),
    ...(skippedJoins.length > SKIPPED_JOINS_IN_TOAST
        ? [
              `- and ${skippedJoins.length - SKIPPED_JOINS_IN_TOAST} more skipped joins`,
          ]
        : []),
];

export const getJobCompletionToast = (
    job: Job,
): {
    variant: 'success' | 'warning';
    title: string;
    message?: string;
    showCompileLog?: true;
} => {
    const tableErrors =
        job.jobType === JobType.COMPILE_PROJECT &&
        job.jobResults?.errorCount !== undefined &&
        job.jobResults.errorCount > 0 &&
        job.jobResults.total !== undefined
            ? `${job.jobResults.errorCount} of ${job.jobResults.total} tables have errors`
            : null;
    const compileResults =
        job.jobType === JobType.COMPILE_PROJECT ? job.jobResults : undefined;
    const connectionWarnings = compileResults?.connectionWarnings ?? [];
    const warningLines = connectionWarnings.map((warning) => `- ${warning}`);
    const skipped = compileResults?.skippedSourcesFailRefresh
        ? (compileResults.skippedSources ?? [])
        : [];
    const hasSkippedSource = skipped.some(({ kind }) => kind === 'source');
    const hasSkippedConnection = skipped.some(
        ({ kind }) => kind === 'connection',
    );
    const skippedSourceTitle = hasSkippedSource
        ? hasSkippedConnection
            ? 'Some model sources and warehouse connections did not compile'
            : 'Some model sources did not compile'
        : null;
    const skippedJoins = compileResults?.skippedJoins ?? [];
    if (skippedJoins.length > 0) {
        const joinLines = skippedJoinLines(skippedJoins);
        if (skippedSourceTitle) {
            return {
                variant: 'warning',
                title: tableErrors
                    ? `${skippedSourceTitle}; ${tableErrors}`
                    : skippedSourceTitle,
                message: [...warningLines, ...joinLines].join('\n'),
                showCompileLog: true,
            };
        }
        return {
            variant: 'warning',
            title: tableErrors
                ? `Some joins were skipped. ${tableErrors}`
                : 'Some joins were skipped',
            message: [...joinLines, ...warningLines].join('\n'),
            showCompileLog: true,
        };
    }
    if (connectionWarnings.length) {
        const warning = skippedSourceTitle ?? 'Connections failed to compile';

        return {
            variant: 'warning',
            title: tableErrors ? `${warning}; ${tableErrors}` : warning,
            message: warningLines.join('\n'),
        };
    }
    if (tableErrors) {
        return {
            variant: 'warning',
            title: `Synced: ${tableErrors}`,
        };
    }

    return {
        variant: 'success',
        title: jobStatusLabel(job.jobStatus, job.jobType),
    };
};

export const runningStepsInfo = (steps: JobStep[]) => {
    const runningStep = steps.find((step) => {
        return step.stepStatus === 'RUNNING';
    });
    const numberOfCompletedSteps = steps.filter((step) => {
        return step.stepStatus === 'DONE';
    }).length;
    const completedStepsMessage = `${numberOfCompletedSteps}/${steps.length}`;
    const runningStepMessage = `Step ${Math.min(
        numberOfCompletedSteps + 1,
        steps.length,
    )}/${steps.length}: ${runningStep?.stepLabel || ''}`;

    return {
        runningStep,
        numberOfCompletedSteps,
        completedStepsMessage,
        runningStepMessage,
        totalSteps: steps.length,
    };
};

export const TOAST_KEY_FOR_REFRESH_JOB = 'refresh-job';

export type RefreshServerVariables = { syncContent: boolean };

const refresh = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    { syncContent }: RefreshServerVariables,
) =>
    lightdashApi<ApiRefreshResults>({
        method: 'POST',
        url: `/projects/${projectUuid}/refresh`,
        body: JSON.stringify({ syncContent }),
    });

const getJob = async (lightdashApi: LightdashApi, jobUuid: string) =>
    lightdashApi<Job>({
        method: 'GET',
        url: `/jobs/${jobUuid}`,
        body: undefined,
    });

export const useJob = (
    jobId: string | undefined,
    onSuccess: (job: Job) => void,
    onError: (error: ApiError) => void,
) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();

    return useQuery<Job, ApiError>({
        queryKey: ['job', jobId],
        queryFn: () => getJob(lightdashApi, jobId || ''),
        enabled: !!jobId,
        refetchInterval: (data) =>
            data === undefined ||
            [JobStatusType.DONE, JobStatusType.ERROR].includes(data.jobStatus)
                ? false
                : 500,
        staleTime: 0,
        onSuccess: async (job) => {
            if (job.jobStatus === JobStatusType.DONE) {
                await queryClient.invalidateQueries(['tables']);
            }
            onSuccess(job);
        },
        onError,
    });
};

export const useRefreshServer = (options?: {
    quietJob?: boolean;
    quietErrors?: boolean;
}) => {
    const lightdashApi = useLightdashApi();
    const projectUuid = useProjectUuid();
    const queryClient = useQueryClient();
    const { setActiveJobId, setQuietActiveJobId } = useActiveJob();
    const { showToastApiError } = useToaster();
    return useMutation<ApiRefreshResults, ApiError, RefreshServerVariables>({
        mutationKey: ['refresh', projectUuid],
        mutationFn: (variables) =>
            refresh(lightdashApi, projectUuid!, variables),
        onSettled: async () =>
            queryClient.setQueryData(['status', projectUuid], 'loading'),
        onSuccess: (data) =>
            options?.quietJob
                ? setQuietActiveJobId(data.jobUuid, projectUuid)
                : setActiveJobId(data.jobUuid),
        onError: ({ error }) => {
            if (options?.quietErrors) return;
            showToastApiError({
                title: 'Error syncing project',
                apiError: error,
            });
        },
    });
};
