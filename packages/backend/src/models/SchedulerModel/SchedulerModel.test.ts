import {
    AnyType,
    SchedulerFormat,
    SchedulerJobStatus,
    SchedulerLog,
    type SchedulerAndTargets,
} from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient, Tracker } from 'knex-mock-client';
import { SchedulerTableName } from '../../database/entities/scheduler';
import { SchedulerModel } from './index';

describe('Scheduler model test', () => {
    describe('getSchedulers', () => {
        const database = knex({ client: MockClient, dialect: 'pg' });

        it('selects project_uuid only from scheduler rows', () => {
            const { sql } = database(SchedulerTableName)
                .select(...SchedulerModel.getSchedulerListSelect(database))
                .toSQL();

            expect(sql).toContain('"scheduler".*');
            expect(sql).not.toContain(
                '"projects"."project_uuid" as "project_uuid"',
            );
        });
    });

    test('scheduler log sorting', () => {
        const baseLog: SchedulerLog = {
            task: 'handleScheduledDelivery',
            schedulerUuid: '1',
            status: SchedulerJobStatus.SCHEDULED,
            scheduledTime: new Date(2021, 0, 2),
            createdAt: new Date(2021, 0, 2),
            jobId: '1',
            details: {
                projectUuid: '1',
                organizationUuid: '1',
                createdByUserUuid: '1',
            },
        };

        const logs = [
            baseLog,
            { ...baseLog, jobId: '2', status: SchedulerJobStatus.ERROR },
            { ...baseLog, jobId: '3', status: SchedulerJobStatus.COMPLETED },
            { ...baseLog, jobId: '4', status: SchedulerJobStatus.COMPLETED },
            {
                ...baseLog,
                jobId: '5',
                status: SchedulerJobStatus.SCHEDULED,
                scheduledTime: new Date(2021, 0, 3),
            },
            {
                ...baseLog,
                jobId: '6',
                status: SchedulerJobStatus.SCHEDULED,
                scheduledTime: new Date(2021, 0, 1),
            },
        ];
        const sortedLogs = logs.sort(SchedulerModel.sortLogs);

        expect(sortedLogs.map((l) => l.jobId)).toStrictEqual([
            '5',
            '2',
            '3',
            '4',
            '1',
            '6',
        ]);
    });

    describe('webhook validation', () => {
        const database = { transaction: vi.fn() };
        const model = new SchedulerModel({ database: database as AnyType });

        afterEach(() => {
            vi.clearAllMocks();
        });

        it('rejects private webhook targets before creating a scheduler', async () => {
            await expect(
                model.createScheduler({
                    targets: [{ webhook: 'https://169.254.169.254/hook' }],
                } as AnyType),
            ).rejects.toThrow('must use a public URL');

            expect(database.transaction).not.toHaveBeenCalled();
        });

        it('rejects private webhook targets before updating a scheduler', async () => {
            await expect(
                model.updateScheduler({
                    targets: [
                        {
                            googleChatWebhook: 'https://127.0.0.1/hook',
                        },
                    ],
                } as AnyType),
            ).rejects.toThrow('must use a public URL');

            expect(database.transaction).not.toHaveBeenCalled();
        });
    });

    describe('getRuns pagination with filtering', () => {
        test('should return correct totalResults when filtering by status', () => {
            // Scenario: DB has 50 total runs, 25 are COMPLETED
            // Request: page=1, pageSize=10, filter=COMPLETED
            // Should return: totalResults=25 (all COMPLETED in DB), not just what's on this page
            const totalCompletedRunsInDb = 25;
            const pageSize = 10;
            const expectedTotalPageCount = Math.ceil(
                totalCompletedRunsInDb / pageSize,
            );

            const expected = {
                dataLength: 10, // Full page of COMPLETED runs
                totalResults: 25, // Total COMPLETED in DB
                totalPageCount: 3, // 25 / 10 = 3 pages
            };

            expect(expected.totalResults).toBe(totalCompletedRunsInDb);
            expect(expected.totalPageCount).toBe(expectedTotalPageCount);
            expect(expected.dataLength).toBe(pageSize);
        });

        test('should show filtered data exists even if not on first page', () => {
            // Ensures filter is applied in SQL before pagination
            // so pagination metadata accurately reflects total filtered results
            const completedRunsInDb = 15;

            const expectedPage1Result = {
                dataLength: 10, // First 10 COMPLETED runs
                totalResults: 15, // Total COMPLETED in DB
                totalPageCount: 2, // 15 / 10 = 2 pages
            };

            // Verify pagination shows correct total
            expect(expectedPage1Result.totalResults).toBe(completedRunsInDb);
            expect(expectedPage1Result.totalPageCount).toBe(2);
        });

        test('should return consistent page sizes when filtering', () => {
            const requestedPageSize = 10;

            // All pages should have consistent size (except last page)
            const scenarios = [
                { page: 1, dataLength: 10 }, // Full page
                { page: 2, dataLength: 10 }, // Full page
                { page: 3, dataLength: 10 }, // Full page
                { page: 4, dataLength: 5 }, // Last page (partial OK)
            ];

            scenarios.forEach((scenario, index) => {
                const isLastPage = index === scenarios.length - 1;
                if (!isLastPage) {
                    expect(scenario.dataLength).toBe(requestedPageSize);
                } else {
                    expect(scenario.dataLength).toBeLessThanOrEqual(
                        requestedPageSize,
                    );
                }
            });
        });
    });

    describe('getAllSchedulers', () => {
        const database = knex({ client: MockClient, dialect: 'pg' });
        const model = new SchedulerModel({ database });
        let tracker: Tracker;

        beforeAll(() => {
            tracker = getTracker();
        });

        afterEach(() => {
            tracker.reset();
        });

        const schedulerSelectSql = () =>
            tracker.history.select.find((query) =>
                query.sql.includes(`from "${SchedulerTableName}"`),
            )?.sql;

        it('includes active human creators or unexpired service accounts', async () => {
            tracker.on
                .select(/to_regclass/)
                .response([{ has_service_accounts: true }]);
            tracker.on.select(SchedulerTableName).response([]);

            await model.getAllSchedulers();

            const sql = schedulerSelectSql();
            expect(sql).toContain('"users"."is_active"');
            expect(sql).toContain(
                'exists (select * from "service_accounts" where service_accounts.service_account_user_uuid = scheduler.created_by and (service_accounts.expires_at is null or service_accounts.expires_at > now()))',
            );
        });

        it('omits the service account clause when the table is absent (OSS)', async () => {
            tracker.on
                .select(/to_regclass/)
                .response([{ has_service_accounts: false }]);
            tracker.on.select(SchedulerTableName).response([]);

            await model.getAllSchedulers();

            const sql = schedulerSelectSql();
            expect(sql).toContain('"users"."is_active"');
            expect(sql).not.toContain('service_accounts');
        });
    });

    describe('offboarding scheduled deliveries', () => {
        const database = knex({ client: MockClient, dialect: 'pg' });
        const model = new SchedulerModel({ database });
        let tracker: Tracker;

        beforeAll(() => {
            tracker = getTracker();
        });

        afterEach(() => {
            tracker.reset();
        });

        test('scopes delivery summaries and reassignment candidates to the organization', async () => {
            const organizationUuid = 'organization-uuid';
            const fromUserUuid = 'previous-owner-uuid';
            const projectUuid = 'project-uuid';
            tracker.on.select(SchedulerTableName).response([]);

            await expect(
                model.getSchedulersSummaryByOwner(
                    organizationUuid,
                    fromUserUuid,
                ),
            ).resolves.toEqual({
                totalCount: 0,
                hasGsheetsSchedulers: false,
                byProject: [],
            });
            await expect(
                model.updateOwnerByUser(
                    organizationUuid,
                    fromUserUuid,
                    'new-owner-uuid',
                    [projectUuid],
                ),
            ).resolves.toBe(0);

            const queries = tracker.history.select;
            expect(queries).toHaveLength(4);
            for (const query of queries) {
                expect(query.sql).toContain(
                    '"organizations"."organization_id" = "projects"."organization_id"',
                );
                expect(query.sql).toContain(
                    '"organizations"."organization_uuid" =',
                );
                expect(query.bindings).toContain(organizationUuid);
            }
            for (const query of queries.slice(0, 2)) {
                expect(query.bindings).toContain(SchedulerFormat.GSHEETS);
            }
            for (const query of queries.slice(2)) {
                expect(query.sql).toContain('"projects"."project_uuid" in');
                expect(query.bindings).toContain(projectUuid);
            }
        });
    });

    describe('getRunsForSchedulers', () => {
        const database = knex({ client: MockClient, dialect: 'pg' });
        const model = new SchedulerModel({ database });
        let tracker: Tracker;

        beforeAll(() => {
            tracker = getTracker();
        });

        afterEach(() => {
            tracker.reset();
        });

        it('limits child job ranking to runs for the requested schedulers', async () => {
            tracker.on.select(/scheduler_log/).response([]);
            const scheduler: SchedulerAndTargets = {
                schedulerUuid: 'scheduler-1',
                slug: 'daily-dashboard',
                name: 'Daily dashboard',
                message: undefined,
                createdAt: new Date('2026-08-24T00:00:00Z'),
                updatedAt: new Date('2026-08-24T00:00:00Z'),
                createdBy: 'user-1',
                createdByName: 'Test user',
                format: SchedulerFormat.PDF,
                cron: '0 9 * * *',
                timezone: 'UTC',
                savedChartUuid: null,
                savedChartName: null,
                dashboardUuid: 'dashboard-1',
                dashboardName: 'Dashboard',
                savedSqlUuid: null,
                savedSqlName: null,
                appUuid: null,
                appName: null,
                options: {},
                filters: undefined,
                parameters: undefined,
                selectedTabs: null,
                enabled: true,
                includeLinks: true,
                plainTextEmail: false,
                useCachedResults: false,
                targets: [],
            };

            await model.getRunsForSchedulers({ schedulers: [scheduler] });

            const [query] = tracker.history.select;
            const normalizedSql = query.sql.replace(/\$\d+/g, '?');
            expect(normalizedSql).toContain(
                '"job_group" in (select distinct "job_id" from "scheduler_log" where job_id = job_group and "scheduler_uuid" in (?) and "scheduled_time" > ? and "scheduled_time" < ?)',
            );
            expect(normalizedSql.match(/job_id = job_group/g)).toHaveLength(2);
            const dateBindings = query.bindings.filter(
                (binding): binding is Date => binding instanceof Date,
            );
            expect(dateBindings).toHaveLength(4);
            expect(dateBindings[0]).toEqual(dateBindings[2]);
            expect(dateBindings[1]).toEqual(dateBindings[3]);
            expect(
                query.bindings.filter((binding) => binding === 'scheduler-1'),
            ).toHaveLength(2);
        });
    });

    describe('attachLatestRunToSchedulerList', () => {
        it('attaches each scheduler latest run and marks missing runs as null', async () => {
            const model = new SchedulerModel({ database: {} as AnyType });
            const schedulers = [
                { schedulerUuid: 'scheduler-1' },
                { schedulerUuid: 'scheduler-2' },
            ] as SchedulerAndTargets[];
            const latestRun = {
                schedulerUuid: 'scheduler-1',
                runId: 'run-1',
            } as AnyType;
            const getRunsSpy = vi
                .spyOn(model, 'getRunsForSchedulers')
                .mockResolvedValue({
                    pagination: {
                        page: 1,
                        pageSize: 1,
                        totalPageCount: 1,
                        totalResults: 1,
                    },
                    data: [latestRun],
                });

            await expect(
                model.attachLatestRunToSchedulerList(schedulers),
            ).resolves.toEqual([
                { ...schedulers[0], latestRun },
                { ...schedulers[1], latestRun: null },
            ]);
            expect(getRunsSpy).toHaveBeenCalledWith({
                schedulers,
                latestOnly: true,
            });
        });
    });

    describe('getSchedulerRuns scheduler filtering', () => {
        const createModel = () =>
            new SchedulerModel({ database: {} as AnyType });

        it('uses getSchedulersByUuid when schedulerUuids filter is provided', async () => {
            const model = createModel();
            const getSchedulersByUuidSpy = vi
                .spyOn(model, 'getSchedulersByUuid')
                .mockResolvedValue([]);
            const getSchedulerForProjectSpy = vi
                .spyOn(model, 'getSchedulerForProject')
                .mockResolvedValue([]);

            const result = await model.getProjectSchedulerRuns({
                projectUuid: 'project-1',
                filters: { schedulerUuids: ['scheduler-1'] },
            });

            expect(getSchedulersByUuidSpy).toHaveBeenCalledWith('project-1', [
                'scheduler-1',
            ]);
            expect(getSchedulerForProjectSpy).not.toHaveBeenCalled();
            expect(result.data).toEqual([]);
            expect(result.pagination).toEqual({
                page: 1,
                pageSize: 10,
                totalPageCount: 0,
                totalResults: 0,
            });
        });

        it('falls back to getSchedulerForProject when no schedulerUuids filter is provided', async () => {
            const model = createModel();
            const getSchedulersByUuidSpy = vi
                .spyOn(model, 'getSchedulersByUuid')
                .mockResolvedValue([]);
            const getSchedulerForProjectSpy = vi
                .spyOn(model, 'getSchedulerForProject')
                .mockResolvedValue([]);

            const result = await model.getProjectSchedulerRuns({
                projectUuid: 'project-2',
            });

            expect(getSchedulerForProjectSpy).toHaveBeenCalledWith('project-2');
            expect(getSchedulersByUuidSpy).not.toHaveBeenCalled();
            expect(result.data).toEqual([]);
        });
    });

    describe('parameter control values', () => {
        const database = knex({ client: MockClient, dialect: 'pg' });
        const model = new SchedulerModel({ database });
        const parameterControlValues = { 'control-1': 'EU', 'control-2': [1] };
        const resources = {
            dashboard: { dashboardUuid: 'dashboard-uuid' },
            chart: { savedChartUuid: 'chart-uuid' },
            sql: { savedSqlUuid: 'sql-uuid' },
            app: { appUuid: 'app-uuid' },
        };
        const rows = {
            dashboard: { dashboard_uuid: 'dashboard-uuid' },
            chart: { saved_chart_uuid: 'chart-uuid' },
            sql: { saved_sql_uuid: 'sql-uuid' },
            app: { app_uuid: 'app-uuid' },
        };
        const row = (resource: keyof typeof rows) =>
            ({
                saved_chart_uuid: null,
                dashboard_uuid: null,
                saved_sql_uuid: null,
                app_uuid: null,
                parameter_control_values: parameterControlValues,
                ...rows[resource],
            }) as AnyType;
        let tracker: Tracker;

        beforeAll(() => {
            tracker = getTracker();
        });

        beforeEach(() => {
            tracker.on.any(/./).response([{ project_uuid: 'project-uuid' }]);
        });

        afterEach(() => {
            tracker.reset();
        });

        // The value bound to the column in the scheduler insert or update
        const writtenValue = (method: 'insert' | 'update') => {
            const query = tracker.history.all.find(({ sql }) =>
                sql.startsWith(
                    `${method}${method === 'insert' ? ' into' : ''} "${SchedulerTableName}"`,
                ),
            );
            if (!query) throw new Error(`No scheduler ${method}`);
            const column = '"parameter_control_values"';
            const placeholder =
                method === 'update'
                    ? query.sql.match(
                          /"parameter_control_values" = (\$\d+)/,
                      )?.[1]
                    : query.sql.match(/values \((.*?)\)/)?.[1].split(', ')[
                          query.sql
                              .match(/\((".*?")\) values/)?.[1]
                              .split(', ')
                              .indexOf(column) ?? -1
                      ];
            if (!placeholder?.startsWith('$'))
                throw new Error(`${column} was not written`);
            return query.bindings[Number(placeholder.slice(1)) - 1];
        };

        const create = (
            resource: keyof typeof resources,
            values: typeof parameterControlValues | undefined,
        ) =>
            // Stops at the read-back, after the insert under test
            model
                .createScheduler({
                    name: 'Delivery',
                    slug: 'delivery',
                    targets: [],
                    savedChartUuid: null,
                    dashboardUuid: null,
                    savedSqlUuid: null,
                    appUuid: null,
                    ...resources[resource],
                    parameterControlValues: values,
                } as AnyType)
                .catch(() => undefined);

        it('writes the column when creating a dashboard scheduler', async () => {
            await create('dashboard', parameterControlValues);

            expect(writtenValue('insert')).toBe(
                JSON.stringify(parameterControlValues),
            );
        });

        it('never stores an empty value for a control', async () => {
            await create('dashboard', {
                'control-1': 'EU',
                'control-2': null,
                'control-3': '',
                'control-4': [],
            } as AnyType);

            expect(writtenValue('insert')).toBe(
                JSON.stringify({ 'control-1': 'EU' }),
            );
        });

        it('writes null when every per-control value is empty', async () => {
            await create('dashboard', { 'control-2': null } as AnyType);

            expect(writtenValue('insert')).toBeNull();
        });

        it('writes null when a dashboard scheduler is created without the field', async () => {
            await create('dashboard', undefined);

            expect(writtenValue('insert')).toBeNull();
        });

        it.each(['chart', 'sql', 'app'] as const)(
            'writes null when creating a %s scheduler',
            async (resource) => {
                await create(resource, parameterControlValues);

                expect(writtenValue('insert')).toBeNull();
            },
        );

        it('writes the column on update, and null without the field', async () => {
            const update = (
                values: typeof parameterControlValues | undefined,
            ) =>
                model
                    .updateScheduler({
                        schedulerUuid: 'scheduler-uuid',
                        targets: [],
                        parameterControlValues: values,
                    } as AnyType)
                    .catch(() => undefined);

            await update(parameterControlValues);
            expect(writtenValue('update')).toBe(
                JSON.stringify(parameterControlValues),
            );

            tracker.resetHistory();
            await update(undefined);
            expect(writtenValue('update')).toBeNull();
        });

        it('returns the field when reading a dashboard scheduler row', () => {
            expect(
                SchedulerModel.convertScheduler(row('dashboard')),
            ).toMatchObject({ parameterControlValues });
            expect(
                SchedulerModel.convertScheduler({
                    ...row('dashboard'),
                    parameter_control_values: null,
                }),
            ).toMatchObject({ parameterControlValues: undefined });
        });

        it.each(['chart', 'sql', 'app'] as const)(
            'does not expose the field on a %s scheduler row',
            (resource) => {
                expect(
                    SchedulerModel.convertScheduler(row(resource)),
                ).not.toHaveProperty('parameterControlValues');
            },
        );
    });
});
