import { subject } from '@casl/ability';
import {
    CompilationSource,
    ForbiddenError,
    KnexPaginateArgs,
    KnexPaginatedData,
    NotFoundError,
    type Account,
    type ProjectCompileLog,
    type ProjectSummary,
    type UUID,
} from '@lightdash/common';
import {
    type DbProjectCompileLogSortColumns,
    type ProjectCompileLogModel,
} from '../../models/ProjectCompileLogModel';
import { type ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { BaseService } from '../BaseService';

type ProjectCompileLogServiceArguments = {
    projectCompileLogModel: ProjectCompileLogModel;
    projectModel: Pick<ProjectModel, 'getSummary'>;
};

export class ProjectCompileLogService extends BaseService {
    private readonly projectCompileLogModel: ProjectCompileLogModel;

    private readonly projectModel: ProjectCompileLogServiceArguments['projectModel'];

    constructor({
        projectCompileLogModel,
        projectModel,
    }: ProjectCompileLogServiceArguments) {
        super();
        this.projectCompileLogModel = projectCompileLogModel;
        this.projectModel = projectModel;
    }

    private async authorizeProjectLogRead(
        account: Account,
        projectUuid: UUID,
    ): Promise<ProjectSummary> {
        const accountOrganizationUuid = account.organization.organizationUuid;
        if (!accountOrganizationUuid) {
            throw new ForbiddenError(
                'User does not have access to an organization',
            );
        }

        const project = await this.projectModel
            .getSummary(projectUuid)
            .catch((error: unknown) => {
                if (error instanceof NotFoundError) return undefined;
                throw error;
            });
        if (
            !project ||
            this.createAuditedAbility(account).cannot(
                'update',
                subject('Project', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                    metadata: { projectUuid },
                }),
            ) ||
            project.organizationUuid !== accountOrganizationUuid
        ) {
            throw new ForbiddenError();
        }

        return project;
    }

    async getProjectCompileLogs(
        account: Account,
        requestedProjectUuid: UUID,
        paginateArgs?: KnexPaginateArgs,
        sort?: {
            column: DbProjectCompileLogSortColumns;
            direction: 'asc' | 'desc';
        },
        filters?: {
            triggeredByUserUuids?: string[];
            source?: CompilationSource;
        },
    ): Promise<KnexPaginatedData<ProjectCompileLog[]>> {
        const { organizationUuid, projectUuid } =
            await this.authorizeProjectLogRead(account, requestedProjectUuid);

        return this.projectCompileLogModel.getLogs({
            organizationUuid,
            projectUuid,
            paginateArgs,
            sort,
            filters,
        });
    }

    async getProjectCompileLogByJob(
        account: Account,
        requestedProjectUuid: UUID,
        jobUuid: UUID,
    ): Promise<ProjectCompileLog | undefined> {
        const { organizationUuid, projectUuid } =
            await this.authorizeProjectLogRead(account, requestedProjectUuid);

        if (
            this.createAuditedAbility(account).cannot(
                'view',
                subject('JobStatus', {
                    organizationUuid,
                    jobUuid,
                    projectUuid,
                    metadata: { projectUuid, jobUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        return this.projectCompileLogModel.getByJob({
            organizationUuid,
            projectUuid,
            jobUuid,
        });
    }
}
