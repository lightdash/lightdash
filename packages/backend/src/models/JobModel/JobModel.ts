import {
    BaseJob,
    CreateJob,
    DbtError,
    DbtLog,
    getErrorMessage,
    Job,
    JobLabels,
    JobStatusType,
    JobStep,
    JobStepStatusType,
    JobStepType,
    JobType,
    NotFoundError,
} from '@lightdash/common';
import { Knex } from 'knex';
import {
    DbJobs,
    DbJobSteps,
    JobsTableName,
    JobStepsTableName,
} from '../../database/entities/jobs';
import { OrganizationMembershipsTableName } from '../../database/entities/organizationMemberships';
import { OrganizationTableName } from '../../database/entities/organizations';
import { UserTableName } from '../../database/entities/users';
import { DbtSourceError } from '../../dbt/DbtSourceError';
import {
    CompileInterruptedError,
    getCompileShutdownSignal,
    throwIfCompileAborted,
} from '../../scheduler/compileShutdown';

type JobModelArguments = {
    database: Knex;
};

type ActiveCreateProjectJobArgs = {
    organizationUuid: string;
    userUuid: string;
};

type ActiveCreateProjectJobLookupArgs = Omit<
    ActiveCreateProjectJobArgs,
    'userUuid'
> & { userUuid?: string };

type CreateProjectJobResult =
    | { isCreated: true; job: Job }
    | { isCreated: false; activeJob: Job };

export class JobModel {
    private database: Knex;

    constructor(args: JobModelArguments) {
        this.database = args.database;
    }

    async get(jobUuid: string): Promise<Job> {
        return this.getWithDatabase(jobUuid, this.database);
    }

    private async getWithDatabase(
        jobUuid: string,
        database: Knex,
    ): Promise<Job> {
        const [row] = await database(JobsTableName).where('job_uuid', jobUuid);
        if (row === undefined)
            throw new NotFoundError(
                `job with jobUuid ${jobUuid} does not exist`,
            );

        return this.convertRowToJob(row, database);
    }

    /** How a project's most recent compile stands; null when it has never had one. */
    async findLatestCompileStatus(
        projectUuid: string,
    ): Promise<JobStatusType | null> {
        const row = await this.database(JobsTableName)
            .where('project_uuid', projectUuid)
            .where('job_type', JobType.COMPILE_PROJECT)
            .orderBy('created_at', 'desc')
            .first('job_status');
        return row?.job_status ?? null;
    }

    async findActiveCreateProjectJob(
        args: ActiveCreateProjectJobArgs,
    ): Promise<Job | null> {
        return this.findActiveCreateProjectJobWithDatabase(args, this.database);
    }

    /** Null when the job's creator has no organization or more than one. */
    async getJobCreatorOrganizationUuid(
        jobUuid: string,
    ): Promise<string | null> {
        const rows = await this.database(JobsTableName)
            .innerJoin(
                UserTableName,
                `${JobsTableName}.user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .innerJoin(
                OrganizationMembershipsTableName,
                `${UserTableName}.user_id`,
                `${OrganizationMembershipsTableName}.user_id`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationMembershipsTableName}.organization_id`,
                `${OrganizationTableName}.organization_id`,
            )
            .where(`${JobsTableName}.job_uuid`, jobUuid)
            .distinct(`${OrganizationTableName}.organization_uuid`)
            .limit(2);

        return rows.length === 1 ? (rows[0].organization_uuid ?? null) : null;
    }

    private async findActiveCreateProjectJobWithDatabase(
        { organizationUuid, userUuid }: ActiveCreateProjectJobLookupArgs,
        database: Knex,
    ): Promise<Job | null> {
        const jobQuery = database(JobsTableName)
            .innerJoin(
                UserTableName,
                `${JobsTableName}.user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .innerJoin(
                OrganizationMembershipsTableName,
                `${UserTableName}.user_id`,
                `${OrganizationMembershipsTableName}.user_id`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationMembershipsTableName}.organization_id`,
                `${OrganizationTableName}.organization_id`,
            )
            .where(
                `${OrganizationTableName}.organization_uuid`,
                organizationUuid,
            )
            .where(`${JobsTableName}.job_type`, JobType.CREATE_PROJECT)
            .where(`${JobsTableName}.is_preview`, false)
            .whereIn(`${JobsTableName}.job_status`, [
                JobStatusType.STARTED,
                JobStatusType.RUNNING,
            ]);

        if (userUuid) {
            jobQuery.where(`${JobsTableName}.user_uuid`, userUuid);
        }

        const row = await jobQuery
            .select(`${JobsTableName}.*`)
            .orderBy(`${JobsTableName}.created_at`, 'desc')
            .first();

        return row ? this.convertRowToJob(row, database) : null;
    }

    async convertRowToJob(
        row: DbJobs,
        database: Knex = this.database,
    ): Promise<Job> {
        const steps = await this.getSteps(row.job_uuid, database);
        const baseJob: BaseJob = {
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            projectUuid: row.project_uuid,
            userUuid: row.user_uuid,
            jobUuid: row.job_uuid,
            jobStatus: row.job_status,
            steps,
        };
        const job: Job = {
            ...baseJob,
            jobType: row.job_type,
            jobResults: row.results,
        } as Job; // be lazy instead of enumerating all job type-results pairs (see common/types/job.ts)
        return job;
    }

    async getSteps(
        jobUuid: string,
        database: Knex = this.database,
    ): Promise<JobStep[]> {
        const steps = await database(JobStepsTableName)
            .where('job_uuid', jobUuid)
            .orderBy('step_id', 'asc');

        return steps.map((step) => {
            const stepType: JobStepType = step.step_type;
            const stepLabel: string = JobLabels[stepType];
            return {
                jobUuid: step.job_uuid,
                createdAt: step.created_at,
                updatedAt: step.updated_at,
                stepStatus: step.step_status,
                stepType,
                stepError: step.step_error,
                stepLabel,
                startedAt: step.started_at,
                stepDbtLogs: step.step_dbt_logs,
            };
        });
    }

    async update(
        jobUuid: string,
        job: Partial<Pick<Job, 'jobStatus' | 'jobType' | 'jobResults'>>,
    ): Promise<void> {
        await this.database(JobsTableName)
            .update({
                ...(job.jobStatus !== undefined
                    ? { job_status: job.jobStatus }
                    : {}),
                ...(job.jobType !== undefined ? { job_type: job.jobType } : {}),
                ...(job.jobResults !== undefined
                    ? { results: job.jobResults }
                    : {}),
            })
            .where('job_uuid', jobUuid)
            .modify((query) => {
                if (getCompileShutdownSignal())
                    query.whereIn('job_status', [
                        JobStatusType.RUNNING,
                        JobStatusType.STARTED,
                    ]);
            });
    }

    async create(job: CreateJob, isPreview: boolean): Promise<Job> {
        await this.database.transaction(async (trx) => {
            await this.insert(job, isPreview, trx);
        });
        return this.get(job.jobUuid);
    }

    async createProjectJobIfNoActive({
        job,
        organizationUuid,
    }: {
        job: CreateJob;
        organizationUuid: string;
    }): Promise<CreateProjectJobResult> {
        return this.database.transaction(async (trx) => {
            await trx.raw(
                'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
                [`create_project:${organizationUuid}`],
            );

            const activeJob = await this.findActiveCreateProjectJobWithDatabase(
                { organizationUuid },
                trx,
            );
            if (activeJob) {
                return { isCreated: false, activeJob };
            }

            await this.insert(job, false, trx);
            return {
                isCreated: true,
                job: await this.getWithDatabase(job.jobUuid, trx),
            };
        });
    }

    async findStaleCreateProjectJobUuids({
        organizationUuid,
        updatedBefore,
    }: {
        organizationUuid: string;
        updatedBefore: Date;
    }): Promise<string[]> {
        const rows = await this.database(JobsTableName)
            .innerJoin(
                UserTableName,
                `${JobsTableName}.user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .innerJoin(
                OrganizationMembershipsTableName,
                `${UserTableName}.user_id`,
                `${OrganizationMembershipsTableName}.user_id`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationMembershipsTableName}.organization_id`,
                `${OrganizationTableName}.organization_id`,
            )
            .where(
                `${OrganizationTableName}.organization_uuid`,
                organizationUuid,
            )
            .where(`${JobsTableName}.job_type`, JobType.CREATE_PROJECT)
            .whereIn(`${JobsTableName}.job_status`, [
                JobStatusType.STARTED,
                JobStatusType.RUNNING,
            ])
            .where(`${JobsTableName}.is_preview`, false)
            .where(`${JobsTableName}.updated_at`, '<', updatedBefore)
            .select(`${JobsTableName}.job_uuid`);

        return rows.map(({ job_uuid }) => job_uuid);
    }

    async markCreateProjectJobsAsError(jobUuids: string[]): Promise<void> {
        if (jobUuids.length === 0) return;

        await this.database(JobsTableName)
            .whereIn('job_uuid', jobUuids)
            .whereIn('job_status', [
                JobStatusType.STARTED,
                JobStatusType.RUNNING,
            ])
            .update({
                job_status: JobStatusType.ERROR,
                updated_at: new Date(),
            });
    }

    private async insert(
        job: CreateJob,
        isPreview: boolean,
        database: Knex,
    ): Promise<void> {
        await database(JobsTableName).insert({
            project_uuid: job.projectUuid,
            user_uuid: job.userUuid,
            job_uuid: job.jobUuid,
            job_type: job.jobType,
            job_status: job.jobStatus,
            is_preview: isPreview,
        });
        await job.steps.reduce(async (previousPromise, step) => {
            await previousPromise;
            return database(JobStepsTableName).insert({
                job_uuid: job.jobUuid,
                step_status: JobStepStatusType.PENDING,
                step_type: step.stepType,
            });
        }, Promise.resolve());
    }

    async startJobStep(jobUuid: string, stepType: JobStepType): Promise<void> {
        const signal = getCompileShutdownSignal();
        signal?.throwIfAborted();
        await this.database(JobStepsTableName)
            .update({
                step_status: JobStepStatusType.RUNNING,
                started_at: new Date(),
            })
            .where('job_uuid', jobUuid)
            .andWhere('step_type', stepType)
            .modify((query) => {
                if (signal)
                    query.where('step_status', JobStepStatusType.PENDING);
            });
    }

    async updateJobStep(
        jobUuid: string,
        stepStatus: JobStepStatusType,
        stepType: JobStepType,
        stepError?: string,
        stepDbtLogs?: DbtLog[],
    ): Promise<void> {
        await this.database(JobStepsTableName)
            .update({
                step_status: stepStatus,
                updated_at: new Date(),
                step_error: stepError,
                step_dbt_logs: JSON.stringify(stepDbtLogs),
            })
            .where('job_uuid', jobUuid)
            .andWhere('step_type', stepType)
            .modify((query) => {
                if (getCompileShutdownSignal())
                    query.where('step_status', JobStepStatusType.RUNNING);
            });

        await this.database(JobsTableName)
            .update({
                updated_at: new Date(),
                job_status:
                    stepStatus === JobStepStatusType.ERROR
                        ? JobStatusType.ERROR
                        : JobStatusType.RUNNING,
            })
            .where('job_uuid', jobUuid)
            .modify((query) => {
                if (getCompileShutdownSignal())
                    query.whereIn('job_status', [
                        JobStatusType.RUNNING,
                        JobStatusType.STARTED,
                    ]);
            });
    }

    async appendJobStepWarning(
        jobUuid: string,
        stepType: JobStepType,
        warning: string,
    ): Promise<void> {
        throwIfCompileAborted();
        await this.database<DbJobSteps>(JobStepsTableName)
            .where({ job_uuid: jobUuid, step_type: stepType })
            .update({
                step_error: this.database.raw(
                    "concat_ws(E'\\n', NULLIF(step_error, ''), ?::text)",
                    [warning],
                ),
                updated_at: new Date(),
            });
    }

    async setPendingJobsToSkipped(jobUuid: string): Promise<void> {
        await this.database(JobStepsTableName)
            .update({
                step_status: JobStepStatusType.SKIPPED,
                updated_at: new Date(),
            })
            .where('job_uuid', jobUuid)
            .andWhere('step_status', JobStepStatusType.PENDING);
    }

    /**
     * Mark every still-running step of a job as failed with `error`.
     *
     * The stuck-job reaper sets `job_status` only, which leaves the drawer rendering a red
     * error title above a step that is still spinning with no message, because the drawer
     * renders `stepError` and nothing writes it.
     */
    async failRunningSteps(jobUuid: string, error: string): Promise<void> {
        await this.database(JobStepsTableName)
            .update({
                step_status: JobStepStatusType.ERROR,
                step_error: error,
                updated_at: new Date(),
            })
            .where('job_uuid', jobUuid)
            .andWhere('step_status', JobStepStatusType.RUNNING);
    }

    async failRunningJob(jobUuid: string, error: string): Promise<void> {
        await this.database.transaction(async (transaction) => {
            const updated = await transaction(JobsTableName)
                .where('job_uuid', jobUuid)
                .whereIn('job_status', [
                    JobStatusType.RUNNING,
                    JobStatusType.STARTED,
                ])
                .update({
                    job_status: JobStatusType.ERROR,
                    updated_at: new Date(),
                });
            if (updated === 0) return;
            await transaction(JobStepsTableName)
                .where('job_uuid', jobUuid)
                .where('step_status', JobStepStatusType.RUNNING)
                .update({
                    step_status: JobStepStatusType.ERROR,
                    step_error: error,
                    updated_at: new Date(),
                });
            await transaction(JobStepsTableName)
                .where('job_uuid', jobUuid)
                .where('step_status', JobStepStatusType.PENDING)
                .update({
                    step_status: JobStepStatusType.SKIPPED,
                    updated_at: new Date(),
                });
        });
    }

    async tryJobStep<T>(
        jobUuid: string,
        jobStepType: JobStepType,
        callback: () => Promise<T>,
    ): Promise<T> {
        try {
            throwIfCompileAborted();
            await this.startJobStep(jobUuid, jobStepType);
            throwIfCompileAborted();

            const result = await callback();

            await this.updateJobStep(
                jobUuid,
                JobStepStatusType.DONE,
                jobStepType,
            );
            return result;
        } catch (e) {
            if (e instanceof CompileInterruptedError) {
                await this.failRunningJob(jobUuid, e.message);
                throw e;
            }
            await this.updateJobStep(
                jobUuid,
                JobStepStatusType.ERROR,
                jobStepType,
                getErrorMessage(e),
                e instanceof DbtError || e instanceof DbtSourceError
                    ? e.logs
                    : [],
            );
            await this.update(jobUuid, { jobStatus: JobStatusType.ERROR });
            throw e; // throw the error again
        }
    }
}
