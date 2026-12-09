import {
    AnonymousAccount,
    assertUnreachable,
    ForbiddenError,
    OssEmbed,
    type UUID,
} from '@lightdash/common';
import { AppModel } from '../../models/AppModel';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { BaseService } from '../BaseService';

type PermissionsServiceArguments = {
    dashboardModel: DashboardModel;
    appModel: AppModel;
};

export class PermissionsService extends BaseService {
    private readonly dashboardModel: DashboardModel;

    private readonly appModel: AppModel;

    constructor(args: PermissionsServiceArguments) {
        super();
        this.dashboardModel = args.dashboardModel;
        this.appModel = args.appModel;
    }

    // A data app token only reaches the charts its latest version links.
    private async checkEmbeddedDataAppChartPermission(
        appUuid: string | undefined,
        savedChartUuid: UUID,
    ) {
        const latest = appUuid
            ? await this.appModel.getLatestReadyVersion(appUuid)
            : null;
        const isLinked = latest?.consumer_data_references?.references.some(
            (reference) =>
                reference.kind === 'savedChart' &&
                reference.chartUuid === savedChartUuid,
        );
        if (!isLinked) {
            throw new ForbiddenError(
                `Chart ${savedChartUuid} is not linked by this data app`,
            );
        }
    }

    private async checkEmbeddedDashboardPermission(
        dashboardUuid: UUID,
        savedChartUuid: UUID,
        embed: OssEmbed,
    ) {
        if (
            !embed.allowAllDashboards &&
            !embed.dashboardUuids.includes(dashboardUuid)
        ) {
            throw new ForbiddenError(
                `Dashboard ${dashboardUuid} is not embedded`,
            );
        }
        const chartExists =
            await this.dashboardModel.savedChartExistsInDashboard(
                embed.projectUuid,
                dashboardUuid,
                savedChartUuid,
            );

        if (!chartExists) {
            throw new ForbiddenError(
                `This chart does not belong to dashboard ${dashboardUuid}`,
            );
        }
    }

    private static checkEmbeddedChartPermissions(
        savedChartUuid: UUID,
        embed: OssEmbed,
    ) {
        if (
            !embed.allowAllCharts &&
            !embed.chartUuids.includes(savedChartUuid)
        ) {
            throw new ForbiddenError(`Chart ${savedChartUuid} is not embedded`);
        }
    }

    /**
     * Determines if the given account has permission to access the provided chart.
     */
    async checkEmbedPermissions(
        account: AnonymousAccount,
        savedChartUuid: UUID,
    ) {
        const { embed } = account;
        const { content } = account.access;

        if (!embed.projectUuid) {
            throw new ForbiddenError(
                'Project UUID is required to check embed permissions',
            );
        }

        switch (content.type) {
            case 'dashboard':
                if (!content.dashboardUuid) {
                    throw new ForbiddenError(
                        'Invalid access for embed permissions',
                    );
                }
                return this.checkEmbeddedDashboardPermission(
                    content.dashboardUuid,
                    savedChartUuid,
                    embed,
                );
            case 'chart':
                if (!content.chartUuids.includes(savedChartUuid)) {
                    throw new ForbiddenError(
                        `Chart ${savedChartUuid} is not authorized by this token`,
                    );
                }
                return PermissionsService.checkEmbeddedChartPermissions(
                    savedChartUuid,
                    embed,
                );
            case 'dataApp':
                return this.checkEmbeddedDataAppChartPermission(
                    content.appUuid,
                    savedChartUuid,
                );
            case 'aiAgent':
                throw new ForbiddenError(
                    'AI agent embeds cannot access charts',
                );
            case 'metricsCatalog':
                throw new ForbiddenError(
                    'Metrics catalog embeds cannot access charts',
                );
            case 'apiAccess':
                throw new ForbiddenError(
                    'API access embeds cannot access charts',
                );
            default:
                return assertUnreachable(
                    content.type,
                    'Invalid access for embed permissions',
                );
        }
    }

    /**
     * Determines if the given embed account has permission to access the
     * provided SQL chart via its parent dashboard. SQL charts are only
     * embeddable through a dashboard tile, so chart-scoped JWTs are rejected.
     */
    async checkEmbedSqlChartPermissions(
        account: AnonymousAccount,
        savedSqlUuid: string,
    ) {
        const { embed } = account;
        const { content } = account.access;

        if (!embed.projectUuid) {
            throw new ForbiddenError(
                'Project UUID is required to check embed permissions',
            );
        }

        if (content.type !== 'dashboard' || !content.dashboardUuid) {
            throw new ForbiddenError(
                'SQL charts can only be embedded via a dashboard',
            );
        }

        if (
            !embed.allowAllDashboards &&
            !embed.dashboardUuids.includes(content.dashboardUuid)
        ) {
            throw new ForbiddenError(
                `Dashboard ${content.dashboardUuid} is not embedded`,
            );
        }

        const sqlChartExists =
            await this.dashboardModel.savedSqlChartExistsInDashboard(
                embed.projectUuid,
                content.dashboardUuid,
                savedSqlUuid,
            );

        if (!sqlChartExists) {
            throw new ForbiddenError(
                `This SQL chart does not belong to dashboard ${content.dashboardUuid}`,
            );
        }
    }
}
