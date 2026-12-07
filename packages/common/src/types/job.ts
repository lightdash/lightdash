export enum JobType {
    COMPILE_PROJECT = 'COMPILE_PROJECT',
    CREATE_PROJECT = 'CREATE_PROJECT',
}

export enum JobStatusType {
    STARTED = 'STARTED',
    DONE = 'DONE',
    RUNNING = 'RUNNING',
    ERROR = 'ERROR',
}

export enum JobStepStatusType {
    DONE = 'DONE',
    RUNNING = 'RUNNING',
    ERROR = 'ERROR',
    PENDING = 'PENDING',
    SKIPPED = 'SKIPPED',
}
export enum JobStepType {
    /* CLONING = 'CLONING',
    INSTALLING_DEPENDENCIES = 'INSTALLING_DEPENDENCIES',
    COMPILING_DBT = 'COMPILING_DBT',
    GETTING_SCHEMA = 'GETTING_SCHEMA',
    COMPILING_METRICS = 'COMPILING_METRICS', */
    TESTING_ADAPTOR = 'TESTING_ADAPTOR',
    COMPILING = 'COMPILING',
    CREATING_PROJECT = 'CREATING_PROJECT',
    COPYING_PREVIEW_CONTENT = 'COPYING_PREVIEW_CONTENT',
    CACHING = 'CACHING',
    SYNCING_CONTENT = 'SYNCING_CONTENT',
}

export const JobLabels = {
    /* CLONING: 'Cloning dbt project from Github',
    INSTALLING_DEPENDENCIES: 'Installing dbt project dependencies',
    COMPILING_DBT: 'Compiling dbt project',
    GETTING_SCHEMA: 'Getting latest data warehouse schema',
    COMPILING_METRICS: 'Compiling metrics & dimensions', */
    TESTING_ADAPTOR: 'Testing adaptor',
    COMPILING: 'Compiling',
    CREATING_PROJECT: 'Creating project',
    COPYING_PREVIEW_CONTENT: 'Copying preview content',
    CACHING: 'Saving cache',
    SYNCING_CONTENT: 'Syncing content from the repo',
};

export type BaseJob = {
    jobUuid: string;
    projectUuid: string | undefined;
    userUuid: string | undefined;
    createdAt: Date;
    updatedAt: Date;
    jobStatus: JobStatusType;
    steps: JobStep[];
};

export type CompileJobSkippedSource = {
    kind: 'source' | 'connection';
    name: string;
    message: string;
};

type CompileJob = BaseJob & {
    jobType: JobType.COMPILE_PROJECT;
    jobResults?: {
        indexCatalogJobUuid: string;
        errorCount?: number;
        total?: number;
        connectionWarnings?: string[];
        skippedJoins?: { exploreName: string; message: string }[];
        skippedSources?: CompileJobSkippedSource[];
        skippedSourcesFailRefresh?: boolean;
    };
};

type CreateProjectJob = BaseJob & {
    jobType: JobType.CREATE_PROJECT;
    jobResults?: {
        projectUuid: string;
    };
};

export type Job = CompileJob | CreateProjectJob;

export function getSkippedSourcesFailure(
    results: Job['jobResults'],
): string | null {
    if (
        !results ||
        !('skippedSourcesFailRefresh' in results) ||
        results.skippedSourcesFailRefresh !== true
    ) {
        return null;
    }
    return (
        results.skippedSources?.map(({ message }) => message).join('\n') ||
        'One or more sources or connections were skipped.'
    );
}

export function isCompileJob(value: unknown): value is CompileJob {
    return (
        typeof value === 'object' &&
        value != null &&
        'jobType' in value &&
        value.jobType === JobType.COMPILE_PROJECT
    );
}

export function isCreateProjectJob(value: unknown): value is CreateProjectJob {
    return (
        typeof value === 'object' &&
        value != null &&
        'jobType' in value &&
        value.jobType === JobType.CREATE_PROJECT
    );
}

export type CreateJob = Pick<
    Job,
    'jobUuid' | 'projectUuid' | 'jobType' | 'jobStatus' | 'userUuid'
> & {
    steps: CreateJobStep[];
};

export type JobStep = {
    jobUuid: string;
    createdAt: Date;
    updatedAt: Date;
    stepStatus: JobStepStatusType;
    stepType: JobStepType;
    stepError: string | undefined;
    stepDbtLogs: DbtLog[] | undefined;
    stepLabel: string;
    startedAt: Date | undefined;
};

type CreateJobStep = Pick<JobStep, 'stepType'>;

// https://docs.getdbt.com/reference/events-logging#structured-logging
export type DbtLog = {
    code: string;
    info: {
        category: string;
        code: string;
        extra: Record<string, unknown>;
        invocation_id: string;
        level: 'debug' | 'info' | 'warn' | 'error';
        log_version: 2;
        msg: string;
        name: string;
        pid: number;
        thread_name: string;
        ts: string;
        type: 'log_line';
    };
};

export function isDbtLog(value: unknown): value is DbtLog {
    return (
        typeof value === 'object' &&
        value != null &&
        'info' in value &&
        typeof (value as DbtLog).info === 'object' &&
        typeof (value as DbtLog).info != null &&
        'level' in (value as DbtLog).info &&
        typeof (value as DbtLog).info.level === 'string' &&
        'msg' in (value as DbtLog).info &&
        typeof (value as DbtLog).info.msg === 'string'
    );
}
