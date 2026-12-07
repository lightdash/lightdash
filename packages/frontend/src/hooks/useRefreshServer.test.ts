import { JobStatusType, JobType, type Job } from '@lightdash/common';
import { getJobCompletionToast } from './useRefreshServer';

const compileJob = (errorCount: number, total: number): Job => ({
    jobUuid: 'job-uuid',
    projectUuid: 'project-uuid',
    userUuid: 'user-uuid',
    createdAt: new Date(),
    updatedAt: new Date(),
    jobStatus: JobStatusType.DONE,
    jobType: JobType.COMPILE_PROJECT,
    steps: [],
    jobResults: {
        indexCatalogJobUuid: 'catalog-job-uuid',
        errorCount,
        total,
    },
});

describe('getJobCompletionToast', () => {
    test('warns when a successful sync contains explore errors', () => {
        expect(getJobCompletionToast(compileJob(2, 10))).toEqual({
            variant: 'warning',
            title: 'Synced: 2 of 10 tables have errors',
        });
    });

    test('keeps the successful sync message when every explore is valid', () => {
        expect(getJobCompletionToast(compileJob(0, 10))).toEqual({
            variant: 'success',
            title: 'Successfully synced project!',
        });
    });

    test('warns with every failed connection and its reason', () => {
        const job = compileJob(0, 10);
        job.jobResults = {
            ...job.jobResults!,
            connectionWarnings: [
                'Connection "Finance" failed: invalid password',
                'Connection "Reporting" failed: timed out',
            ],
        };
        expect(getJobCompletionToast(job)).toEqual({
            variant: 'warning',
            title: 'Connections failed to compile',
            message:
                '- Connection "Finance" failed: invalid password\n- Connection "Reporting" failed: timed out',
        });
    });

    test('warns, lists the skipped join and points to the compile log', () => {
        const job = compileJob(0, 10);
        job.jobResults = {
            ...job.jobResults!,
            skippedJoins: [
                { exploreName: 'orders', message: 'Join "items" was skipped.' },
            ],
        };
        expect(getJobCompletionToast(job)).toEqual({
            variant: 'warning',
            title: 'Some joins were skipped',
            message: '- orders: Join "items" was skipped.',
            showCompileLog: true,
        });
    });

    test('lists the first skipped joins, counts the rest, and keeps the connection warnings under them', () => {
        const job = compileJob(0, 10);
        job.jobResults = {
            ...job.jobResults!,
            connectionWarnings: ['Explore "crm__customers" was renamed.'],
            skippedJoins: [
                { exploreName: 'invoices', message: 'Join "orders" skipped.' },
                {
                    exploreName: 'customer_revenue',
                    message: 'Join "customers" skipped.',
                },
                { exploreName: 'accounts', message: 'Join "owners" skipped.' },
                { exploreName: 'payments', message: 'Join "refunds" skipped.' },
                { exploreName: 'orders', message: 'Join "items" skipped.' },
            ],
        };
        expect(getJobCompletionToast(job)).toEqual({
            variant: 'warning',
            title: 'Some joins were skipped',
            message: [
                '- invoices: Join "orders" skipped.',
                '- customer_revenue: Join "customers" skipped.',
                '- accounts: Join "owners" skipped.',
                '- and 2 more skipped joins',
                '- Explore "crm__customers" was renamed.',
            ].join('\n'),
            showCompileLog: true,
        });
    });

    test.each([
        {
            kinds: ['source'] as const,
            title: 'Some model sources did not compile',
        },
        {
            kinds: ['source', 'connection'] as const,
            title: 'Some model sources and warehouse connections did not compile',
        },
    ])(
        'gives the title "$title" when a source was skipped and joins were skipped too',
        ({ kinds, title }) => {
            const job = compileJob(0, 10);
            const messages = kinds.map((kind) => `The ${kind} failed.`);
            job.jobResults = {
                ...job.jobResults!,
                connectionWarnings: messages,
                skippedSources: kinds.map((kind, index) => ({
                    kind,
                    name: kind,
                    message: messages[index],
                })),
                skippedSourcesFailRefresh: true,
                skippedJoins: [
                    {
                        exploreName: 'invoices',
                        message: 'Join "orders" skipped.',
                    },
                ],
            };
            expect(getJobCompletionToast(job)).toEqual({
                variant: 'warning',
                title,
                message: [
                    ...messages.map((message) => `- ${message}`),
                    '- invoices: Join "orders" skipped.',
                ].join('\n'),
                showCompileLog: true,
            });
        },
    );

    test.each([
        { failsRefresh: true, title: 'Some model sources did not compile' },
        { failsRefresh: false, title: 'Connections failed to compile' },
    ])(
        'reports a skipped source with the title "$title"',
        ({ failsRefresh, title }) => {
            const job = compileJob(0, 10);
            const message = 'Source "shop" could not be read.';
            job.jobResults = {
                indexCatalogJobUuid: 'catalog-job-uuid',
                connectionWarnings: [message],
                skippedSources: [{ kind: 'source', name: 'shop', message }],
                skippedSourcesFailRefresh: failsRefresh,
            };
            expect(getJobCompletionToast(job)).toEqual({
                variant: 'warning',
                title,
                message: `- ${message}`,
            });
        },
    );

    test('keeps the explore error count alongside connection warnings', () => {
        const job = compileJob(3, 10);
        job.jobResults = {
            ...job.jobResults!,
            connectionWarnings: [
                'Connection "Finance" failed: invalid password',
            ],
        };
        expect(getJobCompletionToast(job)).toEqual({
            variant: 'warning',
            title: 'Connections failed to compile; 3 of 10 tables have errors',
            message: '- Connection "Finance" failed: invalid password',
        });
    });
});
