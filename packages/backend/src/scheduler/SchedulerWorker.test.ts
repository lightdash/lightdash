import {
    ForbiddenError,
    MissingConfigError,
    SCHEDULER_TASKS,
    SchedulerFormat,
    type GsheetsNotificationPayload,
} from '@lightdash/common';
import { getDailyDatesFromCron } from './SchedulerClient';
import {
    SchedulerDeliveryError,
    SheetsFailureAction,
    WAREHOUSE_OVERLOAD_PAUSE_REASON,
} from './SchedulerDeliveryError';
import { SchedulerWorker } from './SchedulerWorker';

describe('Cron converter', () => {
    test('Should convert cron into daily dates', () => {
        const when = new Date(2023, 0, 1); // Beggining of the day
        const executionDates = getDailyDatesFromCron(
            {
                cron: '0 * * * *', // Every hour
                timezone: 'UTC',
            },
            when,
        );

        expect(executionDates.length).toStrictEqual(24);
    });

    test('Should convert cron into daily dates with timezone', () => {
        const when = new Date(2023, 0, 1);
        const timezone = 'Europe/Paris';
        const executionDates = getDailyDatesFromCron(
            {
                cron: '0 18 * * *',
                timezone,
            },
            when,
        );

        expect(
            executionDates.map((d) =>
                d.toLocaleString('en-GB', { timeZone: 'Europe/Paris' }),
            ),
        ).toStrictEqual(['01/01/2023, 18:00:00']); // 6PM in Europe.paris time
    });

    test('Make sure we can schedule at midnight', () => {
        const when = new Date(2023, 0, 1, 0, 0, 30); // Beggining of the day (30 seconds after midnight)
        const executionDates = getDailyDatesFromCron(
            { cron: '0 * * * *', timezone: 'UTC' }, // Every hour
            when,
        );

        expect(executionDates[0]).toStrictEqual(new Date(2023, 0, 1, 0, 0, 0)); // First execution should be at midnight
    });

    test('Make sure we can schedule at midnight by passing the start of the day', () => {
        const when = new Date(2023, 0, 1, 0, 0, 0);
        const executionDates = getDailyDatesFromCron(
            { cron: '0 * * * *', timezone: 'UTC' }, // Every hour
            when,
        );

        expect(executionDates[0]).toStrictEqual(new Date(2023, 0, 1, 0, 0, 0)); // First execution should be at midnight
    });

    test('When no start time is provided, it should generate jobs after now', () => {
        // A minute and a half after midnight
        const when = new Date(2023, 0, 1, 0, 1, 30);
        const executionDates = getDailyDatesFromCron(
            { cron: '0 0 * * *', timezone: 'UTC' }, // At midnight
            when,
        );

        // We should not generate jobs for today
        expect(executionDates.length).toStrictEqual(0);
    });

    test('Beginning and end of workday', () => {
        const when = new Date(2023, 0, 1, 0, 0, 30); // Beggining of the day (30 seconds after midnight)
        const executionDates = getDailyDatesFromCron(
            { cron: '30 9,18 * * *', timezone: 'UTC' }, // at 9:30 and 18:30
            when,
        );

        expect(executionDates).toStrictEqual([
            new Date(2023, 0, 1, 9, 30, 0),
            new Date(2023, 0, 1, 18, 30, 0),
        ]);
    });

    test('Get empty dates if scheduled on a different day', () => {
        const when = new Date(2023, 0, 1); // Beggining of the day
        const executionDates = getDailyDatesFromCron(
            { cron: '0 * 30 * *', timezone: 'UTC' }, // every 30th day of the month
            when,
        );

        expect(executionDates).toStrictEqual([]);
    });

    test('Get a date at the end of the day', () => {
        const executionDates = getDailyDatesFromCron({
            cron: '59 23 * * *',
            timezone: 'UTC',
        }); // at 23:59

        expect(executionDates.length).toStrictEqual(1);
        expect(executionDates[0].toISOString().split('T')[1]).toStrictEqual(
            '23:59:00.000Z',
        );
    });
});

describe('connection jobs at the Graphile dispatch boundary', () => {
    test.each([
        'compileProject',
        'validateProject',
        'replaceCustomFields',
        'materializePreAggregate',
    ] as const)(
        '%s stops a refused serialized job without a session fallback',
        async (taskName) => {
            const effect = vi.fn();
            const session = vi.fn();
            const validate = vi
                .fn()
                .mockRejectedValue(new ForbiddenError('connection revoked'));
            const worker = new SchedulerWorker({
                lightdashConfig: { scheduler: { tasks: [] } },
                getAgentConnectionGrantService: () => ({
                    assertActiveExecution: validate,
                }),
                schedulerService: { logSchedulerJob: vi.fn() },
                projectService: {
                    compileProject: effect,
                    replaceCustomFields: effect,
                    _markJobAsFailed: vi.fn(),
                },
                userService: {
                    getSessionByUserUuid: session,
                    getAccountByUserUuid: session,
                },
                catalogService: { indexCatalog: effect },
                validationService: { generateValidation: effect },
                preAggregateMaterializationService: {
                    materializePreAggregate: effect,
                },
            } as unknown as ConstructorParameters<typeof SchedulerWorker>[0]);
            const tasks = (
                worker as unknown as {
                    getFullTaskList(): Record<
                        string,
                        (payload: unknown, helpers: unknown) => Promise<void>
                    >;
                }
            ).getFullTaskList();
            const payload = {
                userUuid: 'user',
                createdByUserUuid: 'user',
                organizationUuid: 'org',
                projectUuid: '11111111-1111-4111-8111-111111111111',
                jobUuid: 'compile-job',
                agentConnectionEffect: taskName,
                agentConnectionExecution: {
                    grantUuid: 'grant',
                    revision: 1,
                    subjectUserUuid: 'user',
                    organizationUuid: 'org',
                    clientId: 'lightdash-cli',
                    resource: 'https://example.com',
                    refreshFamilyUuid: 'family',
                    scopes: ['read', 'write'],
                    operation: {
                        kind: 'rest',
                        key: 'ProjectController.refresh',
                    },
                },
            };
            await expect(
                tasks[taskName](structuredClone(payload), {
                    job: { id: 'job', run_at: new Date() },
                }),
            ).resolves.toBeUndefined();
            expect(validate).toHaveBeenCalledOnce();
            expect(effect).not.toHaveBeenCalled();
            expect(session).not.toHaveBeenCalled();
        },
    );
});

describe('Google Sheets failures', () => {
    class SheetsWorker extends SchedulerWorker {
        public override notifyGsheetsDeliveryFailure = vi
            .fn()
            .mockResolvedValue(undefined);

        rejectUpload(error: Error) {
            this.uploadGsheets = vi.fn().mockRejectedValue(error);
        }

        public get tasks() {
            return this.getFullTaskList();
        }
    }

    const uploadFailure = (cause: Error) =>
        new SchedulerDeliveryError({
            cause,
            createdByUserUuid: 'owner',
            notification: {
                organizationUuid: 'org',
                recipientEmail: undefined,
                schedulerName: 'Report',
                deliveryUrl: 'https://example.test',
            },
        });

    const setup = () => {
        const reason =
            'Configuration required by this Google Sheets sync is missing.';
        const owner = 'service-account-owner';
        const session = { userUuid: owner };
        const getSessionByUserUuid = vi.fn().mockResolvedValue(session);
        const setSchedulerEnabled = vi.fn().mockResolvedValue(undefined);
        const pauseScheduledSheetsForError = vi
            .fn()
            .mockResolvedValue(SheetsFailureAction.WARN_ONLY);
        const deliverSchedulerNotice = vi.fn().mockResolvedValue(undefined);
        const worker = new SheetsWorker({
            lightdashConfig: {
                siteUrl: 'https://example.test',
                scheduler: { tasks: [], jobTimeout: 1000 },
            },
            analytics: { track: vi.fn() },
            googleDriveClient: { isEnabled: false },
            userService: { getSessionByUserUuid },
            schedulerService: {
                schedulerModel: {
                    getSchedulerAndTargets: vi.fn().mockResolvedValue({
                        createdBy: owner,
                        name: 'Report',
                    }),
                    pauseScheduledSheetsForError,
                },
                logSchedulerJob: vi.fn().mockResolvedValue(undefined),
                setSchedulerEnabled,
                deliverSchedulerNotice,
            },
        } as unknown as ConstructorParameters<typeof SchedulerWorker>[0]);
        const payload: GsheetsNotificationPayload = {
            schedulerUuid: 'schedule',
            projectUuid: 'project',
            organizationUuid: 'org',
            userUuid: 'admin-who-generated-jobs',
            scheduledTime: new Date(),
            jobGroup: 'parent',
        };
        const run = (cronScheduledAt?: string, attempts = 1) =>
            worker.tasks[SCHEDULER_TASKS.UPLOAD_GSHEETS](
                { ...payload, cronScheduledAt },
                {
                    job: {
                        id: 'job',
                        run_at: new Date(),
                        attempts,
                        max_attempts: 6,
                    },
                } as never,
            );
        return {
            owner,
            worker,
            deliverSchedulerNotice,
            run,
            reason,
            session,
            getSessionByUserUuid,
            setSchedulerEnabled,
            pauseScheduledSheetsForError,
        };
    };

    it('reports a permanent one-time upload failure without pausing a schedule or notifying its owner', async () => {
        const { worker, setSchedulerEnabled, pauseScheduledSheetsForError } =
            setup();
        const error = new MissingConfigError(
            'Missing Google Sheets configuration',
        );
        worker.rejectUpload(uploadFailure(error));
        await expect(
            worker.tasks[SCHEDULER_TASKS.UPLOAD_GSHEETS](
                {
                    projectUuid: 'project',
                    organizationUuid: 'org',
                    userUuid: 'editor',
                    scheduledTime: new Date(),
                    scheduler: {
                        name: 'Draft',
                        format: SchedulerFormat.GSHEETS,
                        createdBy: 'editor',
                        enabled: true,
                        includeLinks: false,
                        savedChartUuid: 'chart',
                        dashboardUuid: null,
                        savedSqlUuid: null,
                        appUuid: null,
                        appName: null,
                        options: {
                            gdriveId: 'sheet',
                            gdriveName: 'Draft sheet',
                            gdriveOrganizationName: '',
                            url: '',
                        },
                        targets: [],
                    },
                },
                {
                    job: {
                        id: 'job',
                        run_at: new Date(),
                        attempts: 1,
                        max_attempts: 1,
                    },
                } as never,
            ),
        ).rejects.toBe(error);
        expect(setSchedulerEnabled).not.toHaveBeenCalled();
        expect(pauseScheduledSheetsForError).not.toHaveBeenCalled();
        expect(worker.notifyGsheetsDeliveryFailure).not.toHaveBeenCalled();
    });

    it('rethrows an unwrapped failure without notifying, even on the final attempt', async () => {
        const { worker, run, pauseScheduledSheetsForError } = setup();
        const error = new Error('Failure before upload');
        worker.rejectUpload(error);
        await expect(run(undefined, 6)).rejects.toBe(error);
        expect(worker.notifyGsheetsDeliveryFailure).not.toHaveBeenCalled();
        expect(pauseScheduledSheetsForError).not.toHaveBeenCalled();
    });

    it('notifies only on the final attempt of a retryable upload failure', async () => {
        const { worker, run, pauseScheduledSheetsForError } = setup();
        const cause = new Error('Temporary failure');
        const error = uploadFailure(cause);
        worker.rejectUpload(error);
        const occurrence = '2026-11-20T09:00:00.000Z';
        await expect(run(occurrence, 1)).rejects.toBe(cause);
        expect(worker.notifyGsheetsDeliveryFailure).not.toHaveBeenCalled();
        await expect(run(occurrence, 6)).rejects.toBe(cause);
        expect(
            worker.notifyGsheetsDeliveryFailure,
        ).toHaveBeenCalledExactlyOnceWith(error, 'job');
        expect(pauseScheduledSheetsForError).not.toHaveBeenCalled();
    });

    it('warns only when a scheduled run exhausts its upload attempts', async () => {
        const {
            worker,
            run,
            deliverSchedulerNotice,
            pauseScheduledSheetsForError,
        } = setup();
        const reason =
            'Not found: Table demo:analytics.orders was not found in location EU';
        const cause = new Error(
            `Bigquery warehouse error: notFound - ${reason}`,
        );
        const occurrence = '2026-11-20T09:00:00.000Z';
        const error = uploadFailure(cause);
        worker.rejectUpload(error);
        await expect(run(occurrence, 1)).rejects.toBe(cause);
        await expect(run(occurrence, 5)).rejects.toBe(cause);
        expect(worker.notifyGsheetsDeliveryFailure).not.toHaveBeenCalled();
        await expect(run(undefined, 6)).rejects.toBe(cause);
        expect(
            worker.notifyGsheetsDeliveryFailure,
        ).toHaveBeenCalledExactlyOnceWith(error, 'job');
        expect(deliverSchedulerNotice).not.toHaveBeenCalled();
        expect(pauseScheduledSheetsForError).not.toHaveBeenCalled();
        await expect(run(occurrence, 6)).rejects.toBe(cause);
        expect(deliverSchedulerNotice).toHaveBeenCalledExactlyOnceWith({
            schedulerUuid: 'schedule',
            channel: 'inApp',
            event: {
                type: 'warning',
                eventKey: `sheets-warning:schedule:${occurrence}`,
                reason,
            },
        });
        deliverSchedulerNotice.mockRejectedValue(
            new Error('Inbox unavailable'),
        );
        await expect(run(occurrence, 6)).rejects.toBe(cause);
        expect(pauseScheduledSheetsForError).toHaveBeenLastCalledWith({
            schedulerUuid: 'schedule',
            projectUuid: 'project',
            organizationUuid: 'org',
            ownerUuid: 'owner',
            scheduledTime: new Date(occurrence),
            consecutiveFailures: { error: cause.message, threshold: 5 },
            reason: 'The BigQuery source table was missing for 5 consecutive scheduled runs.',
        });
        expect(worker.notifyGsheetsDeliveryFailure).toHaveBeenCalledTimes(3);
        pauseScheduledSheetsForError.mockResolvedValueOnce(
            SheetsFailureAction.IGNORE,
        );
        await expect(run(occurrence, 6)).resolves.toBeUndefined();
        pauseScheduledSheetsForError.mockResolvedValueOnce(
            SheetsFailureAction.PAUSE_SYNC,
        );
        await expect(run(occurrence, 6)).resolves.toBeUndefined();
        expect(deliverSchedulerNotice).toHaveBeenCalledTimes(2);
        expect(worker.notifyGsheetsDeliveryFailure).toHaveBeenCalledTimes(3);
    });

    it('retries a warehouse overload, then pauses the sync on the final attempt', async () => {
        const {
            worker,
            run,
            deliverSchedulerNotice,
            pauseScheduledSheetsForError,
        } = setup();
        const cause = new Error(
            '(total) memory limit exceeded: would use 7.07 GiB, maximum: 7.07 GiB. OvercommitTracker decision: Query was selected to stop by OvercommitTracker.',
        );
        worker.rejectUpload(uploadFailure(cause));
        const occurrence = '2026-11-20T05:00:00.000Z';

        await expect(run(occurrence, 5)).rejects.toBe(cause);
        expect(pauseScheduledSheetsForError).not.toHaveBeenCalled();

        await expect(run(occurrence, 6)).resolves.toBeUndefined();
        expect(pauseScheduledSheetsForError).toHaveBeenCalledExactlyOnceWith({
            schedulerUuid: 'schedule',
            projectUuid: 'project',
            organizationUuid: 'org',
            ownerUuid: 'owner',
            scheduledTime: new Date(occurrence),
            reason: WAREHOUSE_OVERLOAD_PAUSE_REASON,
        });
        expect(worker.notifyGsheetsDeliveryFailure).not.toHaveBeenCalled();
        expect(deliverSchedulerNotice).not.toHaveBeenCalled();
    });

    it('pauses a recurring sync even when Google Drive is disabled and its owner cannot manage it interactively', async () => {
        const {
            run,
            owner,
            reason,
            getSessionByUserUuid,
            setSchedulerEnabled,
            pauseScheduledSheetsForError,
        } = setup();
        const occurrence = '2026-11-20T09:00:00.000Z';
        await run(occurrence);
        expect(pauseScheduledSheetsForError).toHaveBeenCalledExactlyOnceWith({
            schedulerUuid: 'schedule',
            projectUuid: 'project',
            organizationUuid: 'org',
            ownerUuid: owner,
            scheduledTime: new Date(occurrence),
            reason,
        });
        expect(getSessionByUserUuid).not.toHaveBeenCalled();
        expect(setSchedulerEnabled).not.toHaveBeenCalled();
    });

    it('retains the existing authorization check on Send now and older jobs', async () => {
        const {
            run,
            owner,
            reason,
            session,
            getSessionByUserUuid,
            setSchedulerEnabled,
            pauseScheduledSheetsForError,
        } = setup();
        await run();
        expect(getSessionByUserUuid).toHaveBeenCalledExactlyOnceWith(owner);
        expect(setSchedulerEnabled).toHaveBeenCalledExactlyOnceWith(
            session,
            'schedule',
            false,
            reason,
        );
        expect(pauseScheduledSheetsForError).not.toHaveBeenCalled();
        setSchedulerEnabled.mockRejectedValue(new ForbiddenError());
        await expect(run()).rejects.toBeInstanceOf(ForbiddenError);
        expect(pauseScheduledSheetsForError).not.toHaveBeenCalled();
    });
});
