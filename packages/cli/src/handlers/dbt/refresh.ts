import {
    ApiRefreshResults,
    AuthorizationError,
    DbtProjectType,
    Job,
    JobStatusType,
    JobStep,
    JobStepStatusType,
    ParameterError,
    Project,
} from '@lightdash/common';
import { v4 as uuidv4 } from 'uuid';
import { assertAgentCommandAllowed } from '../../agentConnections/commandPolicy';
import { LightdashAnalytics } from '../../analytics/analytics';
import { getConfig } from '../../config';
import GlobalState from '../../globalState';
import * as styles from '../../styles';
import { getProjectSources, serverRefreshesSources } from '../sourceSelection';
import { checkLightdashVersion, lightdashApi } from './apiClient';

export const getProject = async (projectUuid: string) =>
    lightdashApi<Project>({
        method: 'GET',
        url: `/api/v1/projects/${projectUuid}`,
        body: undefined,
    });

const refreshProject = async (projectUuid: string) =>
    lightdashApi<ApiRefreshResults>({
        method: 'POST',
        url: `/api/v1/projects/${projectUuid}/refresh`,
        body: undefined,
    });

const getJobState = async (jobUuid: string) =>
    lightdashApi<Job>({
        method: 'GET',
        url: `/api/v1/jobs/${jobUuid}`,
        body: undefined,
    });

function delay(ms: number) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

const getRunningStepsMessage = (steps: JobStep[]): string => {
    const runningStep = steps.find(
        (step) => step.stepStatus === JobStepStatusType.RUNNING,
    );
    const numberOfCompletedSteps = steps.filter(
        (step) => step.stepStatus === JobStepStatusType.DONE,
    ).length;
    return `step ${Math.min(numberOfCompletedSteps + 1, steps.length)}/${
        steps.length
    }: ${runningStep?.stepLabel || ''}`;
};

const getErrorStepsMessage = (steps: JobStep[]): string => {
    const errorStep = steps.find(
        (step) => step.stepStatus === JobStepStatusType.ERROR,
    );
    const numberOfCompletedSteps = steps.filter(
        (step) => step.stepStatus === JobStepStatusType.DONE,
    ).length;
    return `step ${Math.min(numberOfCompletedSteps + 1, steps.length)}/${
        steps.length
    }: ${errorStep?.stepLabel || ''} error ${errorStep?.stepError}`;
};

const REFETCH_JOB_INTERVAL = 3000;

export const getFinalJobState = async (
    jobUuid: string,
    spinnerPrefix: string = 'Refreshing dbt project',
): Promise<Job> => {
    const job = await getJobState(jobUuid);

    if (job.jobStatus === JobStatusType.DONE) {
        return job;
    }
    if (job.jobStatus === JobStatusType.ERROR) {
        throw new Error(getErrorStepsMessage(job.steps));
    }
    const spinner = GlobalState.getActiveSpinner();
    spinner?.start(`  ${spinnerPrefix}, ${getRunningStepsMessage(job.steps)}`);
    return delay(REFETCH_JOB_INTERVAL).then(() =>
        getFinalJobState(jobUuid, spinnerPrefix),
    );
};

const pluralSources = (count: number) =>
    count === 1 ? '1 source' : `${count} sources`;

export const getSkippedSourcesReport = (
    job: Job,
    options: { ignoreSourceErrors: boolean },
): { lines: string[]; failure: string | undefined } => {
    const results = job.jobResults;
    if (!results || !('skippedSources' in results))
        return { lines: [], failure: undefined };
    const skippedSources = results.skippedSources ?? [];
    if (skippedSources.length === 0) return { lines: [], failure: undefined };
    const failsRefresh = results.skippedSourcesFailRefresh === true;
    const connectionCount = failsRefresh
        ? skippedSources.filter((skipped) => skipped.kind === 'connection')
              .length
        : 0;
    const sourceCount = skippedSources.length - connectionCount;
    const skippedLabel = [
        sourceCount > 0 ? pluralSources(sourceCount) : '',
        connectionCount > 0
            ? `${connectionCount} ${connectionCount === 1 ? 'connection' : 'connections'}`
            : '',
    ]
        .filter(Boolean)
        .join(' and ');
    const lines = [
        styles.warning(
            `${skippedLabel} failed to compile and ${
                skippedSources.length === 1 ? 'was' : 'were'
            } skipped:`,
        ),
        ...skippedSources.flatMap((skipped) =>
            skipped.message.split('\n').map((line) => `  ${line}`),
        ),
        '',
        ...(failsRefresh
            ? ['The explores of the sources that compiled are saved.']
            : []),
    ];
    return {
        lines,
        failure:
            failsRefresh && !options.ignoreSourceErrors
                ? `Refresh failed because ${skippedLabel} did not compile. To exit with code 0, add the --ignore-source-errors flag`
                : undefined,
    };
};

type RefreshHandlerOptions = {
    verbose: boolean;
    ignoreSourceErrors?: boolean;
};

export const refreshHandler = async (options: RefreshHandlerOptions) => {
    assertAgentCommandAllowed('refresh');
    GlobalState.setVerbose(options.verbose);
    await checkLightdashVersion();
    const executionId = uuidv4();
    const config = await getConfig();
    if (!(config.context?.project && config.context.serverUrl)) {
        throw new AuthorizationError(
            `No active Lightdash project. Run 'lightdash login --help'`,
        );
    }
    const projectUuid = config.context.project;

    // Log current project info
    GlobalState.logProjectInfo(config);

    const project = await getProject(projectUuid);

    if (
        project.dbtConnection.type === DbtProjectType.NONE &&
        !serverRefreshesSources(await getProjectSources(projectUuid))
    ) {
        throw new ParameterError(
            'Lightdash project must be connected to a remote repository. eg: GitHub, Gitlab, etc',
        );
    }
    const spinner = GlobalState.startSpinner(`  Refreshing dbt project`);
    let finalJob: Job;
    const refreshStartTime = Date.now();
    try {
        await LightdashAnalytics.track({
            event: 'refresh.started',
            properties: {
                executionId,
                projectId: projectUuid,
            },
        });

        const refreshResults = await refreshProject(projectUuid);
        finalJob = await getFinalJobState(refreshResults.jobUuid);
        spinner.stop();
    } catch (e) {
        await LightdashAnalytics.track({
            event: 'refresh.error',
            properties: {
                executionId,
                projectId: projectUuid,
                error: `Error refreshing project: ${e}`,
            },
        });
        spinner.fail();
        throw e;
    }

    const skippedSourcesReport = getSkippedSourcesReport(finalJob, {
        ignoreSourceErrors: options.ignoreSourceErrors ?? false,
    });
    const skippedSourceCount =
        finalJob.jobResults && 'skippedSources' in finalJob.jobResults
            ? (finalJob.jobResults.skippedSources?.length ?? 0)
            : 0;
    let outcome: 'success' | 'skipped_sources' | 'failed' = 'success';
    if (skippedSourcesReport.failure !== undefined) outcome = 'failed';
    else if (skippedSourceCount > 0) outcome = 'skipped_sources';
    await LightdashAnalytics.track({
        event: 'refresh.completed',
        properties: {
            executionId,
            projectId: projectUuid,
            durationMs: Date.now() - refreshStartTime,
            outcome,
            skippedSourceCount,
        },
    });
    skippedSourcesReport.lines.forEach((line) => console.error(line));
    if (skippedSourcesReport.failure !== undefined) {
        console.error(styles.error(skippedSourcesReport.failure));
        process.exit(1);
    }

    const displayUrl = `${config.context?.serverUrl}/projects/${projectUuid}/home`;

    console.error(`${styles.bold('Successfully refreshed project:')}`);
    console.error('');
    console.error(`      ${styles.bold(`⚡️ ${displayUrl}`)}`);
    console.error('');
};
