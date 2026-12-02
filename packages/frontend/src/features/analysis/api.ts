import {
    type AnalysisTargetLocator,
    type ApiError,
    type ApiDataAppAnalysisLookupResponse,
    type ApiDataAppAnalysisResponse,
    type ApiDataAppDetectResponse,
    type ApiDataAppInstructionInvestigateResponse,
    type ApiDataAppInvestigateResponse,
    type DataAppAnalysisRecord,
    type DataAppAnalysisSource,
    type DataAppInstructionInvestigation,
    type DataAppInvestigation,
    SchedulerJobStatus,
} from '@lightdash/common';
import { type LightdashApi } from '../../api';
import {
    getSchedulerJobStatus,
    pollJobStatus,
} from '../scheduler/hooks/useScheduler';

const analysisBase = (projectUuid: string, target: AnalysisTargetLocator) =>
    target.kind === 'app'
        ? `/projects/${projectUuid}/apps/${target.appUuid}/analysis`
        : `/projects/${projectUuid}/dashboards/${target.dashboardUuid}/analysis`;

export const detectAnalysisAnomalies = (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        target,
        sources,
        instructions,
        force,
    }: {
        projectUuid: string;
        target: AnalysisTargetLocator;
        sources: DataAppAnalysisSource[];
        /** Author guidance for the model; part of the analysis identity. */
        instructions: string | null;
        /** Run the model even when an analysis of identical rows is stored. */
        force: boolean;
    },
) =>
    lightdashApi<ApiDataAppDetectResponse['results']>({
        version: 'v2',
        url: `${analysisBase(projectUuid, target)}/detect`,
        method: 'POST',
        body: JSON.stringify({
            sources,
            force,
            ...(instructions !== null ? { instructions } : {}),
        }),
    });

/** A stored analysis of exactly these rows, or null. Never runs the model. */
export const lookupAnalysis = (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        target,
        sources,
        instructions,
    }: {
        projectUuid: string;
        target: AnalysisTargetLocator;
        sources: DataAppAnalysisSource[];
        instructions: string | null;
    },
) =>
    lightdashApi<ApiDataAppAnalysisLookupResponse['results']>({
        version: 'v2',
        url: `${analysisBase(projectUuid, target)}/lookup`,
        method: 'POST',
        body: JSON.stringify({
            sources,
            ...(instructions !== null ? { instructions } : {}),
        }),
    });

const getAnalysis = (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        target,
        analysisId,
    }: {
        projectUuid: string;
        target: AnalysisTargetLocator;
        analysisId: string;
    },
) =>
    lightdashApi<ApiDataAppAnalysisResponse['results']>({
        version: 'v2',
        url: `${analysisBase(projectUuid, target)}/${analysisId}`,
        method: 'GET',
        body: undefined,
    });

/** The job itself failed or produced nothing: waiting again cannot help. */
export class InvestigationFailedError extends Error {}

/**
 * True when the investigation is known to be over. A dropped request says
 * nothing about the job, which may still be running on the worker.
 */
export const isTerminalInvestigationError = (e: unknown): boolean => {
    if (e instanceof InvestigationFailedError) return true;
    const statusCode = (e as ApiError | undefined)?.error?.statusCode;
    return (
        typeof statusCode === 'number' &&
        statusCode >= 400 &&
        statusCode < 500 &&
        statusCode !== 408 &&
        statusCode !== 429
    );
};

const JOB_POLL_MS = 2000;

const waitForInvestigationJob = async (
    lightdashApi: LightdashApi,
    jobId: string,
): Promise<Record<string, unknown> | null> => {
    for (;;) {
        const job = await getSchedulerJobStatus(lightdashApi, jobId);
        if (job.status === SchedulerJobStatus.COMPLETED) return job.details;
        if (job.status === SchedulerJobStatus.ERROR) {
            throw new InvestigationFailedError(
                job.details?.error || 'The investigation failed',
            );
        }
        await new Promise((resolve) => {
            setTimeout(resolve, JOB_POLL_MS);
        });
    }
};

/** Queues the investigation of one anomaly; the job id is enough to wait on it. */
export const queueAnalysisInvestigation = async (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        target,
        analysisId,
        anomalyId,
        agentUuid,
    }: {
        projectUuid: string;
        target: AnalysisTargetLocator;
        analysisId: string;
        anomalyId: string;
        agentUuid: string;
    },
): Promise<string> => {
    const { jobId } = await lightdashApi<
        ApiDataAppInvestigateResponse['results']
    >({
        version: 'v2',
        url: `${analysisBase(projectUuid, target)}/${analysisId}/investigate`,
        method: 'POST',
        body: JSON.stringify({ anomalyId, agentUuid }),
    });
    return jobId;
};

/**
 * Waits for a queued investigation, then reads its persisted result. The
 * job's completion details carry the investigation id.
 */
export const resumeAnalysisInvestigation = async (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        target,
        jobId,
    }: {
        projectUuid: string;
        target: AnalysisTargetLocator;
        jobId: string;
    },
): Promise<DataAppInvestigation> => {
    const details = await waitForInvestigationJob(lightdashApi, jobId);
    const investigationId = details?.investigationId;
    if (typeof investigationId !== 'string') {
        throw new InvestigationFailedError(
            'The investigation finished without a result',
        );
    }
    const record: DataAppAnalysisRecord = await getAnalysis(lightdashApi, {
        projectUuid,
        target,
        analysisId: investigationId,
    });
    if (record.operation !== 'investigate') {
        throw new InvestigationFailedError('Unexpected analysis type');
    }
    return record;
};

/**
 * Queues an investigation of an app-authored instruction, waits for the job,
 * then reads the persisted result. Apps only; dashboards have no authors.
 */
export const investigateAnalysisInstruction = async (
    lightdashApi: LightdashApi,
    {
        projectUuid,
        target,
        instruction,
        sources,
        agentUuid,
    }: {
        projectUuid: string;
        target: AnalysisTargetLocator;
        instruction: string;
        sources: DataAppAnalysisSource[];
        agentUuid: string;
    },
): Promise<DataAppInstructionInvestigation> => {
    const { jobId } = await lightdashApi<
        ApiDataAppInstructionInvestigateResponse['results']
    >({
        version: 'v2',
        url: `${analysisBase(projectUuid, target)}/investigate-instruction`,
        method: 'POST',
        body: JSON.stringify({ instruction, sources, agentUuid }),
    });
    const details = await pollJobStatus(lightdashApi, jobId);
    const investigationId = details?.investigationId;
    if (typeof investigationId !== 'string') {
        throw new Error('The investigation finished without a result');
    }
    const record: DataAppAnalysisRecord = await getAnalysis(lightdashApi, {
        projectUuid,
        target,
        analysisId: investigationId,
    });
    if (record.operation !== 'investigate_instruction') {
        throw new Error('Unexpected analysis type');
    }
    return record;
};
