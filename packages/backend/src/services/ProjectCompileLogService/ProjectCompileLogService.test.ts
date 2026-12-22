import { Ability } from '@casl/ability';
import {
    calculateCompilationReport,
    defineUserAbility,
    ForbiddenError,
    NotFoundError,
    ProjectType,
    type PossibleAbilities,
    type ProjectSummary,
} from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import { fromSession } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import {
    ProjectCompileLogTableName,
    type DbProjectCompileLog,
} from '../../database/entities/projectCompileLog';
import { ProjectCompileLogModel } from '../../models/ProjectCompileLogModel';
import { ProjectCompileLogService } from './ProjectCompileLogService';

const organizationUuid = '11111111-1111-4111-8111-111111111111';
const otherOrganizationUuid = '22222222-2222-4222-8222-222222222222';
const projectUuid = '33333333-3333-4333-8333-333333333333';
const jobUuid = '44444444-4444-4444-8444-444444444444';

const project: ProjectSummary = {
    organizationUuid,
    projectUuid,
    name: 'Test project',
    slug: 'test-project',
    type: ProjectType.DEFAULT,
    createdByUserUuid: null,
};

const report = calculateCompilationReport({ explores: [] });
const logRow: DbProjectCompileLog = {
    project_compile_log_id: '55555555-5555-4555-8555-555555555555',
    project_uuid: projectUuid,
    organization_uuid: organizationUuid,
    job_uuid: jobUuid,
    user_uuid: null,
    user_name: null,
    created_at: new Date('2026-01-01T00:00:00Z'),
    compilation_source: 'refresh_dbt',
    dbt_connection_type: null,
    request_method: null,
    warehouse_type: null,
    report: JSON.stringify(report),
};

const expectedLog = {
    projectCompileLogId: logRow.project_compile_log_id,
    organizationUuid,
    projectUuid,
    jobUuid,
    report,
};

const buildDeveloperAccount = (accountOrganizationUuid: string) => {
    const user = {
        ...defaultSessionUser,
        organizationUuid: accountOrganizationUuid,
    };
    return fromSession(
        { ...user, ability: defineUserAbility(user, []) },
        'session-cookie',
    );
};

describe('ProjectCompileLogService', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const getSummary = vi.fn(async () => project);
    const service = new ProjectCompileLogService({
        projectCompileLogModel: new ProjectCompileLogModel({ database }),
        projectModel: { getSummary },
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
        getSummary.mockClear();
    });

    it.each(['list', 'by job'] as const)(
        'denies a developer from another organization before reading logs (%s)',
        async (read) => {
            const account = buildDeveloperAccount(otherOrganizationUuid);
            const result =
                read === 'list'
                    ? service.getProjectCompileLogs(account, projectUuid)
                    : service.getProjectCompileLogByJob(
                          account,
                          projectUuid,
                          jobUuid,
                      );

            await expect(result).rejects.toBeInstanceOf(ForbiddenError);
            expect(getSummary).toHaveBeenCalledWith(projectUuid);
            expect(tracker.history.select).toHaveLength(0);
        },
    );

    it('denies access to a missing project before reading logs', async () => {
        getSummary.mockRejectedValueOnce(new NotFoundError('Project missing'));

        await expect(
            service.getProjectCompileLogs(
                buildDeveloperAccount(organizationUuid),
                projectUuid,
            ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(tracker.history.select).toHaveLength(0);
    });

    it('lists logs for a developer in the project organization', async () => {
        tracker.on.select(ProjectCompileLogTableName).responseOnce([logRow]);

        await expect(
            service.getProjectCompileLogs(
                buildDeveloperAccount(organizationUuid),
                projectUuid,
            ),
        ).resolves.toMatchObject({ data: [expectedLog] });
        expect(tracker.history.select[0].bindings).toEqual([
            organizationUuid,
            projectUuid,
        ]);
    });

    it('reads a job log using the authorized organization and project', async () => {
        tracker.on.select(ProjectCompileLogTableName).responseOnce(logRow);

        await expect(
            service.getProjectCompileLogByJob(
                buildDeveloperAccount(organizationUuid),
                projectUuid,
                jobUuid,
            ),
        ).resolves.toMatchObject(expectedLog);

        const [{ sql, bindings }] = tracker.history.select;
        expect(sql).toContain('"project_compile_log"."organization_uuid" =');
        expect(sql).toContain('"project_compile_log"."project_uuid" =');
        expect(sql).toContain('"project_compile_log"."job_uuid" =');
        expect(bindings).toEqual([organizationUuid, projectUuid, jobUuid, 1]);
    });

    it('requires job status permission as well as project update permission', async () => {
        const account = fromSession(
            {
                ...defaultSessionUser,
                organizationUuid,
                ability: new Ability<PossibleAbilities>([
                    {
                        action: 'update',
                        subject: 'Project',
                        conditions: { organizationUuid },
                    },
                ]),
            },
            'session-cookie',
        );

        await expect(
            service.getProjectCompileLogByJob(account, projectUuid, jobUuid),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(tracker.history.select).toHaveLength(0);
    });
});
