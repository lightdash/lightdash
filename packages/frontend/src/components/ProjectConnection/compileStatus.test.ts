import {
    JobStatusType,
    JobStepStatusType,
    JobStepType,
    JobType,
    type Job,
    type JobStep,
    type ProjectCompileLog,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { compileStatusFor, failedSourcesOf } from './compileStatus';

const step = (
    stepStatus: JobStepStatusType,
    stepLabel: string,
    stepError?: string,
): JobStep => ({
    jobUuid: 'job',
    createdAt: new Date(),
    updatedAt: new Date(),
    stepStatus,
    stepType: JobStepType.COMPILING,
    stepError,
    stepDbtLogs: undefined,
    stepLabel,
    startedAt: undefined,
});

const compileJob = (
    jobStatus: JobStatusType,
    steps: JobStep[] = [],
    projectUuid = 'project',
): Job => ({
    jobUuid: 'job',
    projectUuid,
    userUuid: undefined,
    createdAt: new Date(),
    updatedAt: new Date(),
    jobStatus,
    steps,
    jobType: JobType.COMPILE_PROJECT,
    jobResults: {
        indexCatalogJobUuid: 'index',
        total: 14,
        errorCount: 2,
    },
});

const latestLog = {
    createdAt: new Date('2026-12-01T10:00:00Z'),
    report: { totalExploresCount: 12, errorExploresCount: 0 },
} as ProjectCompileLog;

describe('compileStatusFor', () => {
    it('shows the running step of a compile for this project', () => {
        expect(
            compileStatusFor({
                projectUuid: 'project',
                activeJob: compileJob(JobStatusType.RUNNING, [
                    step(JobStepStatusType.DONE, 'Testing adaptor'),
                    step(JobStepStatusType.RUNNING, 'Compiling'),
                ]),
                latestLog,
            }),
        ).toEqual({
            kind: 'running',
            step: 'Compiling',
            startedAt: expect.any(Date),
        });
    });

    it('shows the error of the failed step', () => {
        expect(
            compileStatusFor({
                projectUuid: 'project',
                activeJob: compileJob(JobStatusType.ERROR, [
                    step(
                        JobStepStatusType.ERROR,
                        'Compiling',
                        'Schema jaffle was not found',
                    ),
                ]),
                latestLog,
            }),
        ).toEqual({ kind: 'failed', error: 'Schema jaffle was not found' });
    });

    it('uses the finished job results over the last log', () => {
        expect(
            compileStatusFor({
                projectUuid: 'project',
                activeJob: compileJob(JobStatusType.DONE),
                latestLog,
            }),
        ).toEqual({
            kind: 'compiled',
            at: null,
            tableCount: 14,
            errorTableCount: 2,
            warnings: [],
        });
    });

    it('ignores a job for another project', () => {
        expect(
            compileStatusFor({
                projectUuid: 'project',
                activeJob: compileJob(JobStatusType.RUNNING, [], 'other'),
                latestLog,
            }),
        ).toEqual({
            kind: 'compiled',
            at: new Date('2026-12-01T10:00:00Z'),
            tableCount: 12,
            errorTableCount: 0,
            warnings: [],
        });
    });

    it('is loading until the last compile log arrives', () => {
        expect(
            compileStatusFor({
                projectUuid: 'project',
                activeJob: undefined,
                latestLog: undefined,
                isLoadingLogs: true,
            }),
        ).toEqual({ kind: 'loading' });
    });

    it('shows a running compile while the logs still load', () => {
        expect(
            compileStatusFor({
                projectUuid: 'project',
                activeJob: compileJob(JobStatusType.RUNNING, [
                    step(JobStepStatusType.RUNNING, 'Testing adaptor'),
                ]),
                latestLog: undefined,
                isLoadingLogs: true,
            }),
        ).toEqual({
            kind: 'running',
            step: 'Testing adaptor',
            startedAt: expect.any(Date),
        });
    });

    it('has nothing to show before the first compile', () => {
        expect(
            compileStatusFor({
                projectUuid: 'project',
                activeJob: undefined,
                latestLog: undefined,
            }),
        ).toEqual({ kind: 'none' });
    });

    it('keeps the failed sources a compile reports', () => {
        const warnings = [
            'Source "bad_repo" failed: could not parse the manifest.',
            'Something else went wrong.',
        ];
        expect(
            compileStatusFor({
                projectUuid: 'project',
                activeJob: {
                    ...compileJob(JobStatusType.DONE),
                    jobType: JobType.COMPILE_PROJECT,
                    jobResults: {
                        indexCatalogJobUuid: 'index',
                        total: 14,
                        errorCount: 0,
                        connectionWarnings: warnings,
                    },
                } as Job,
                latestLog,
            }),
        ).toMatchObject({ kind: 'compiled', warnings });
        expect(failedSourcesOf(warnings)).toEqual([
            { name: 'bad_repo', reason: 'Could not parse the manifest.' },
        ]);
    });
});
