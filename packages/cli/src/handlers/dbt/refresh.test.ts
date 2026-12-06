import {
    DbtProjectType,
    JobStatusType,
    JobType,
    ParameterError,
    type CompileJobSkippedSource,
    type Job,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';
import { LightdashAnalytics } from '../../analytics/analytics';
import { getSkippedSourcesReport, refreshHandler } from './refresh';

const api = vi.hoisted(() => ({
    responses: new Map<string, unknown>(),
    requests: [] as string[],
}));

vi.mock('./apiClient', () => ({
    checkLightdashVersion: vi.fn(async () => undefined),
    lightdashApi: vi.fn(async ({ method, url }) => {
        const request = `${method} ${url}`;
        api.requests.push(request);
        if (!api.responses.has(request))
            throw new Error(`Unexpected request ${request}`);
        return api.responses.get(request);
    }),
}));
vi.mock('../../config', () => ({
    getConfig: vi.fn(async () => ({
        context: { project: 'project-uuid', serverUrl: 'http://lightdash' },
    })),
}));
vi.mock('../../analytics/analytics', () => ({
    LightdashAnalytics: { track: vi.fn(async () => undefined) },
}));

const stripStyles = (text: string) =>
    text.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '');

const compileJob = (jobResults: Record<string, unknown> | undefined): Job =>
    ({
        jobUuid: 'job-uuid',
        projectUuid: 'project-uuid',
        userUuid: 'user-uuid',
        createdAt: new Date(),
        updatedAt: new Date(),
        jobStatus: JobStatusType.DONE,
        steps: [],
        jobType: JobType.COMPILE_PROJECT,
        jobResults,
    }) as Job;

const failedSource: CompileJobSkippedSource = {
    kind: 'source',
    name: 'finance_models',
    message:
        'Source "finance_models" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.\nCompilation Error in model orders',
};

const failedConnection: CompileJobSkippedSource = {
    kind: 'connection',
    name: 'Trino',
    message:
        'Connection "Trino" failed to compile, so its previous explores are kept: credentials unavailable',
};

const report = (job: Job, ignoreSourceErrors = false) => {
    const { lines, failure } = getSkippedSourcesReport(job, {
        ignoreSourceErrors,
    });
    return { lines: lines.map(stripStyles), failure };
};

describe('getSkippedSourcesReport', () => {
    it('prints nothing and passes when the server sends no skipped sources', () => {
        expect(
            report(
                compileJob({ indexCatalogJobUuid: 'catalog', errorCount: 0 }),
            ),
        ).toEqual({ lines: [], failure: undefined });
        expect(report(compileJob(undefined))).toEqual({
            lines: [],
            failure: undefined,
        });
    });

    it('prints each skipped source with its reason and passes when the server does not fail the refresh', () => {
        expect(
            report(
                compileJob({
                    indexCatalogJobUuid: 'catalog',
                    skippedSources: [failedSource, failedConnection],
                    skippedSourcesFailRefresh: false,
                }),
            ),
        ).toEqual({
            lines: [
                '2 sources failed to compile and were skipped:',
                '  Source "finance_models" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.',
                '  Compilation Error in model orders',
                '  Connection "Trino" failed to compile, so its previous explores are kept: credentials unavailable',
                '',
            ],
            failure: undefined,
        });
    });

    it('fails the refresh when the server says so, and says the other explores are saved', () => {
        expect(
            report(
                compileJob({
                    indexCatalogJobUuid: 'catalog',
                    skippedSources: [failedSource],
                    skippedSourcesFailRefresh: true,
                }),
            ),
        ).toEqual({
            lines: [
                '1 source failed to compile and was skipped:',
                '  Source "finance_models" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.',
                '  Compilation Error in model orders',
                '',
                'The explores of the sources that compiled are saved.',
            ],
            failure:
                'Refresh failed because 1 source did not compile. To exit with code 0, add the --ignore-source-errors flag',
        });
    });

    it('passes with --ignore-source-errors and still prints the skipped sources', () => {
        expect(
            report(
                compileJob({
                    indexCatalogJobUuid: 'catalog',
                    skippedSources: [failedSource],
                    skippedSourcesFailRefresh: true,
                }),
                true,
            ),
        ).toEqual({
            lines: [
                '1 source failed to compile and was skipped:',
                '  Source "finance_models" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.',
                '  Compilation Error in model orders',
                '',
                'The explores of the sources that compiled are saved.',
            ],
            failure: undefined,
        });
    });

    it.each([
        { skipped: [failedConnection], label: '1 connection', verb: 'was' },
        {
            skipped: [failedSource, failedConnection],
            label: '1 source and 1 connection',
            verb: 'were',
        },
    ])(
        'reports $label when the server fails the refresh',
        ({ skipped, label, verb }) => {
            const { lines, failure } = report(
                compileJob({
                    indexCatalogJobUuid: 'catalog',
                    skippedSources: skipped,
                    skippedSourcesFailRefresh: true,
                }),
            );

            expect(lines[0]).toBe(
                `${label} failed to compile and ${verb} skipped:`,
            );
            expect(failure).toContain(
                `Refresh failed because ${label} did not compile.`,
            );
        },
    );

    it('ignores the result of a create project job', () => {
        expect(
            report({
                ...compileJob(undefined),
                jobType: JobType.CREATE_PROJECT,
                jobResults: { projectUuid: 'project-uuid' },
            } as Job),
        ).toEqual({ lines: [], failure: undefined });
    });
});

describe('refreshHandler for a project with no dbt connection of its own', () => {
    const source = (
        overrides: Partial<ProjectDbtSourceSummary>,
    ): ProjectDbtSourceSummary =>
        ({
            projectDbtSourceUuid: 'source-uuid',
            name: 'marketing',
            isPrimary: false,
            precedence: 1,
            type: DbtProjectType.GITHUB,
            hasCredentialError: false,
            ...overrides,
        }) as ProjectDbtSourceSummary;
    const refused = new ParameterError(
        'Lightdash project must be connected to a remote repository. eg: GitHub, Gitlab, etc',
    );

    beforeEach(() => {
        api.requests.length = 0;
        api.responses.clear();
        api.responses.set('GET /api/v1/projects/project-uuid', {
            dbtConnection: { type: DbtProjectType.NONE },
        });
        api.responses.set('POST /api/v1/projects/project-uuid/refresh', {
            jobUuid: 'job-uuid',
        });
        api.responses.set('GET /api/v1/jobs/job-uuid', compileJob(undefined));
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('asks the server to refresh when the server compiles a remaining source', async () => {
        api.responses.set('GET /api/v1/projects/project-uuid/dbt-sources', [
            source({}),
        ]);

        await refreshHandler({ verbose: false });

        expect(api.requests).toContain(
            'POST /api/v1/projects/project-uuid/refresh',
        );
    });

    it.each([
        {
            name: 'the server lists the empty first source, as it does with the flag off',
            sources: [
                source({ isPrimary: true, type: DbtProjectType.NONE }),
                source({}),
            ],
        },
        {
            name: 'every source is deployed by the CLI',
            sources: [source({ type: DbtProjectType.NONE })],
        },
        { name: 'the project has no sources', sources: [] },
    ])('stops before the refresh when $name', async ({ sources }) => {
        api.responses.set(
            'GET /api/v1/projects/project-uuid/dbt-sources',
            sources,
        );

        await expect(refreshHandler({ verbose: false })).rejects.toThrow(
            refused,
        );
        expect(api.requests).not.toContain(
            'POST /api/v1/projects/project-uuid/refresh',
        );
    });
});

describe('the refresh.completed event', () => {
    const completedEvents = () =>
        vi
            .mocked(LightdashAnalytics.track)
            .mock.calls.map(([event]) => event)
            .filter(({ event }) => event === 'refresh.completed');

    beforeEach(() => {
        api.requests.length = 0;
        api.responses.clear();
        api.responses.set('GET /api/v1/projects/project-uuid', {
            dbtConnection: { type: DbtProjectType.GITHUB },
        });
        api.responses.set('POST /api/v1/projects/project-uuid/refresh', {
            jobUuid: 'job-uuid',
        });
        vi.mocked(LightdashAnalytics.track).mockClear();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('says the refresh succeeded when every source compiles', async () => {
        api.responses.set('GET /api/v1/jobs/job-uuid', compileJob(undefined));

        await refreshHandler({ verbose: false });

        expect(completedEvents()).toEqual([
            expect.objectContaining({
                properties: expect.objectContaining({
                    outcome: 'success',
                    skippedSourceCount: 0,
                }),
            }),
        ]);
    });

    it.each([
        { ignoreSourceErrors: false, failsRefresh: false },
        { ignoreSourceErrors: true, failsRefresh: true },
    ])(
        'says sources were skipped when the refresh exits with code 0 (ignore errors $ignoreSourceErrors, fails refresh $failsRefresh)',
        async ({ ignoreSourceErrors, failsRefresh }) => {
            api.responses.set(
                'GET /api/v1/jobs/job-uuid',
                compileJob({
                    skippedSources: [failedSource],
                    skippedSourcesFailRefresh: failsRefresh,
                }),
            );

            await refreshHandler({ verbose: false, ignoreSourceErrors });

            expect(completedEvents()).toEqual([
                expect.objectContaining({
                    properties: expect.objectContaining({
                        outcome: 'skipped_sources',
                        skippedSourceCount: 1,
                    }),
                }),
            ]);
        },
    );

    it('says the refresh failed before it exits with code 1', async () => {
        api.responses.set(
            'GET /api/v1/jobs/job-uuid',
            compileJob({
                skippedSources: [failedSource, failedConnection],
                skippedSourcesFailRefresh: true,
            }),
        );
        const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
            throw new Error('exit 1');
        });

        await expect(refreshHandler({ verbose: false })).rejects.toThrow(
            'exit 1',
        );

        expect(completedEvents()).toEqual([
            expect.objectContaining({
                properties: expect.objectContaining({
                    outcome: 'failed',
                    skippedSourceCount: 2,
                }),
            }),
        ]);
        expect(LightdashAnalytics.track).toHaveBeenCalledBefore(exit);
    });
});
