import { subject } from '@casl/ability';
import {
    Account,
    CreateSyncSpreadsheet,
    CustomSqlQueryForbiddenError,
    ForbiddenError,
    GoogleNotConnectedError,
    isCustomSqlDimension,
    NotFoundError,
    OpenIdIdentityIssuerType,
    ParameterError,
    RegisteredAccount,
    UnexpectedServerError,
    UPLOAD_GSHEET_FROM_ROWS_MAX_ROWS,
    UploadGsheetFromRows,
    UploadGsheetFromRowsPayload,
    UploadMetricGsheet,
    UploadMetricGsheetPayload,
} from '@lightdash/common';
import { GoogleDriveClient } from '../../clients/Google/GoogleDriveClient';
import { LightdashConfig } from '../../config/parseConfig';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import { UserModel } from '../../models/UserModel';
import { UserOAuthGrantsModel } from '../../models/UserOAuthGrantsModel';
import { SchedulerClient } from '../../scheduler/SchedulerClient';
import { BaseService } from '../BaseService';
import { ProjectService } from '../ProjectService/ProjectService';

type GdriveServiceArguments = {
    googleDriveClient: GoogleDriveClient;
    lightdashConfig: LightdashConfig;
    projectService: ProjectService;
    savedChartModel: SavedChartModel;
    dashboardModel: DashboardModel;
    userModel: UserModel;
    userOAuthGrantsModel: UserOAuthGrantsModel;
    schedulerClient: SchedulerClient;
    projectModel: ProjectModel;
};

export class GdriveService extends BaseService {
    private readonly googleDriveClient: GoogleDriveClient;

    lightdashConfig: LightdashConfig;

    projectService: ProjectService;

    savedChartModel: SavedChartModel;

    dashboardModel: DashboardModel;

    userModel: UserModel;

    userOAuthGrantsModel: UserOAuthGrantsModel;

    schedulerClient: SchedulerClient;

    projectModel: ProjectModel;

    constructor({
        googleDriveClient,
        lightdashConfig,
        userModel,
        userOAuthGrantsModel,
        projectService,
        savedChartModel,
        dashboardModel,
        schedulerClient,
        projectModel,
    }: GdriveServiceArguments) {
        super();
        this.googleDriveClient = googleDriveClient;
        this.lightdashConfig = lightdashConfig;
        this.userModel = userModel;
        this.userOAuthGrantsModel = userOAuthGrantsModel;
        this.projectService = projectService;
        this.savedChartModel = savedChartModel;
        this.dashboardModel = dashboardModel;
        this.schedulerClient = schedulerClient;
        this.projectModel = projectModel;
    }

    private async getGoogleRefreshToken(userUuid: string) {
        try {
            return await this.userOAuthGrantsModel.getRefreshToken(
                userUuid,
                OpenIdIdentityIssuerType.GOOGLE,
            );
        } catch (e) {
            if (e instanceof NotFoundError) {
                throw new GoogleNotConnectedError(
                    'Google account not connected',
                );
            }
            throw e;
        }
    }

    async createSyncSpreadsheet(
        account: RegisteredAccount,
        { projectUuid, title }: CreateSyncSpreadsheet,
    ) {
        const name = title.trim();
        if (!name) throw new ParameterError('Enter a spreadsheet name');
        const project = await this.projectModel.getSummary(projectUuid);
        const ability = this.createAuditedAbility(account);
        const context = {
            organizationUuid: project.organizationUuid,
            projectUuid: project.projectUuid,
            metadata: { projectName: project.name, projectUuid },
        };
        if (
            ability.cannot('manage', subject('GoogleSheets', { ...context })) ||
            ability.cannot(
                'create',
                subject('ScheduledDeliveries', { ...context }),
            )
        ) {
            throw new ForbiddenError();
        }

        const token = await this.getGoogleRefreshToken(account.user.id);
        const sheet = await this.googleDriveClient.createNewSheet(token, name);
        if (!sheet.spreadsheetId) {
            throw new UnexpectedServerError(
                'Google did not return a spreadsheet ID',
            );
        }
        return {
            gdriveId: sheet.spreadsheetId,
            gdriveName: sheet.properties?.title ?? name,
            url:
                sheet.spreadsheetUrl ??
                `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheet.spreadsheetId)}/edit`,
        };
    }

    async scheduleUploadGsheet(
        account: Account,
        gsheetOptions: UploadMetricGsheet,
    ) {
        const projectSummary = await this.projectModel.getSummary(
            gsheetOptions.projectUuid,
        );
        const auditedAbility = this.createAuditedAbility(account);
        const projectMetadata = {
            projectUuid: projectSummary.projectUuid,
            projectName: projectSummary.name,
        };
        if (
            auditedAbility.cannot(
                'manage',
                subject('ExportCsv', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid: projectSummary.projectUuid,
                    metadata: projectMetadata,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (
            auditedAbility.cannot(
                'manage',
                subject('GoogleSheets', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid: projectSummary.projectUuid,
                    metadata: projectMetadata,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const { organizationUuid } = await this.projectService.getProject(
            gsheetOptions.projectUuid,
            account,
        );

        const payload: UploadMetricGsheetPayload = {
            ...gsheetOptions,
            userUuid: account.user.id,
            organizationUuid,
            source: 'metricQuery',
        };

        const { jobId } =
            await this.schedulerClient.uploadGsheetFromQueryJob(payload);

        return { jobId };
    }

    async scheduleUploadGsheetFromRows(
        account: Account,
        options: UploadGsheetFromRows,
    ) {
        const projectSummary = await this.projectModel.getSummary(
            options.projectUuid,
        );
        const auditedAbility = this.createAuditedAbility(account);
        const projectMetadata = {
            projectUuid: projectSummary.projectUuid,
            projectName: projectSummary.name,
        };

        if (
            auditedAbility.cannot(
                'manage',
                subject('ExportCsv', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid: projectSummary.projectUuid,
                    metadata: projectMetadata,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (
            auditedAbility.cannot(
                'manage',
                subject('GoogleSheets', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid: projectSummary.projectUuid,
                    metadata: projectMetadata,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (options.rows.length > UPLOAD_GSHEET_FROM_ROWS_MAX_ROWS) {
            throw new ParameterError(
                `Export too large (max ${UPLOAD_GSHEET_FROM_ROWS_MAX_ROWS} rows)`,
            );
        }

        await this.getGoogleRefreshToken(account.user.id);

        const payload: UploadGsheetFromRowsPayload = {
            ...options,
            userUuid: account.user.id,
            organizationUuid: projectSummary.organizationUuid,
            source: 'rows',
        };

        const { jobId } =
            await this.schedulerClient.uploadGsheetFromRowsJob(payload);

        return { jobId };
    }
}
