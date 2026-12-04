import {
    JobStatusType,
    JobType,
    type CompileJobSkippedSource,
    type Job,
} from '@lightdash/common';
import { getSkippedSourcesReport } from './refresh';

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
                'Refresh failed because 1 source did not compile. To exit with code 0 when a source fails, add the --ignore-source-errors flag',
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
