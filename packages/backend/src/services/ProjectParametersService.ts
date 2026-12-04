import { subject } from '@casl/ability';
import {
    ForbiddenError,
    getReferencedParameterName,
    KnexPaginateArgs,
    type Account,
} from '@lightdash/common';
import { LightdashAnalytics } from '../analytics/LightdashAnalytics';
import { LightdashConfig } from '../config/parseConfig';
import type { ProjectModel } from '../models/ProjectModel/ProjectModel';
import type { ProjectParametersModel } from '../models/ProjectParametersModel';
import { BaseService } from './BaseService';

type ProjectParametersServiceArguments = {
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    projectParametersModel: ProjectParametersModel;
    projectModel: ProjectModel;
};

export class ProjectParametersService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly analytics: LightdashAnalytics;

    private readonly projectParametersModel: ProjectParametersModel;

    private readonly projectModel: ProjectModel;

    constructor(args: ProjectParametersServiceArguments) {
        super();
        this.lightdashConfig = args.lightdashConfig;
        this.analytics = args.analytics;
        this.projectParametersModel = args.projectParametersModel;
        this.projectModel = args.projectModel;
    }

    async findProjectParameters(
        account: Account,
        projectUuid: string,
        names?: string[],
    ) {
        const { organizationUuid, name: projectName } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (!names) return this.projectParametersModel.find(projectUuid);
        // `period.start` is read from the `period` date_range parameter
        const rows = await this.projectParametersModel.find(projectUuid, [
            ...new Set(
                names.flatMap((name) => [
                    name,
                    name.replace(/\.(start|end)$/, ''),
                ]),
            ),
        ]);
        const definitions = Object.fromEntries(
            rows.map(({ name, config }) => [name, config]),
        );
        const wanted = new Set(
            names.map((name) => getReferencedParameterName(name, definitions)),
        );
        return rows.filter(({ name }) => wanted.has(name));
    }

    async findProjectParametersPaginated(
        account: Account,
        projectUuid: string,
        paginateArgs?: KnexPaginateArgs,
        options?: {
            search?: string;
            sortBy?: 'name';
            sortOrder?: 'asc' | 'desc';
        },
    ) {
        const { organizationUuid, name: projectName } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        // Use the new paginated combined query method
        return this.projectParametersModel.findCombinedParametersPaginated(
            projectUuid,
            paginateArgs,
            options,
        );
    }
}
