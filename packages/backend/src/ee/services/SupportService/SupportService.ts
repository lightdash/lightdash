import {
    AnyType,
    LightdashPage,
    MissingConfigError,
    PersistentDownloadFileAccessMode,
    SessionUser,
    type UUID,
} from '@lightdash/common';
import { KnownBlock } from '@slack/web-api';
import { IncomingHttpHeaders } from 'http';
import { nanoid } from 'nanoid';
import { validate as isUuid } from 'uuid';
import { LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
import { fromSession } from '../../../auth/account';
import { type FileStorageClient } from '../../../clients/FileStorage/FileStorageClient';
import { LightdashConfig } from '../../../config/parseConfig';
import { DashboardModel } from '../../../models/DashboardModel/DashboardModel';
import { OrganizationModel } from '../../../models/OrganizationModel';
import { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../../models/SavedChartModel';
import { SpaceModel } from '../../../models/SpaceModel';
import { BaseService } from '../../../services/BaseService';
import { type PersistentDownloadFileService } from '../../../services/PersistentDownloadFileService/PersistentDownloadFileService';
import { ProjectService } from '../../../services/ProjectService/ProjectService';
import { UnfurlService } from '../../../services/UnfurlService/UnfurlService';

const SUPPORT_FILE_EXPIRATION_SECONDS = 7 * 24 * 60 * 60;

type SupportServiceArguments = {
    dashboardModel: DashboardModel;
    savedChartModel: SavedChartModel;
    spaceModel: SpaceModel;
    projectModel: ProjectModel;
    fileStorageClient: FileStorageClient;
    persistentDownloadFileService: PersistentDownloadFileService;
    organizationModel: OrganizationModel;
    unfurlService: UnfurlService;
    projectService: ProjectService;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
};

export class SupportService extends BaseService {
    dashboardModel: DashboardModel;

    analytics: LightdashAnalytics;

    spaceModel: SpaceModel;

    projectModel: ProjectModel;

    fileStorageClient: FileStorageClient;

    persistentDownloadFileService: PersistentDownloadFileService;

    organizationModel: OrganizationModel;

    savedChartModel: SavedChartModel;

    unfurlService: UnfurlService;

    projectService: ProjectService;

    lightdashConfig: LightdashConfig;

    constructor({
        dashboardModel,
        savedChartModel,
        spaceModel,
        fileStorageClient,
        persistentDownloadFileService,
        organizationModel,
        unfurlService,
        projectService,
        projectModel,
        analytics,
        lightdashConfig,
    }: SupportServiceArguments) {
        super();
        this.dashboardModel = dashboardModel;
        this.savedChartModel = savedChartModel;
        this.spaceModel = spaceModel;
        this.fileStorageClient = fileStorageClient;
        this.persistentDownloadFileService = persistentDownloadFileService;
        this.organizationModel = organizationModel;
        this.unfurlService = unfurlService;
        this.projectService = projectService;
        this.analytics = analytics;
        this.projectModel = projectModel;
        this.lightdashConfig = lightdashConfig;
    }

    private async createFileLink(
        user: SessionUser,
        projectUuid: UUID | null,
        s3Key: string,
        fileType: 'image' | 'txt',
    ): Promise<string> {
        return this.persistentDownloadFileService.createPersistentUrl({
            s3Key,
            fileType,
            organizationUuid: user.organizationUuid!,
            projectUuid,
            createdByUserUuid: user.userUuid,
            accessMode: PersistentDownloadFileAccessMode.SIGNED,
            expirationSeconds: SUPPORT_FILE_EXPIRATION_SECONDS,
        });
    }

    private async uploadText(
        user: SessionUser,
        projectUuid: UUID | null,
        text: string,
        name: string,
    ): Promise<string> {
        const id = `support-${name}-${nanoid()}`;
        await this.fileStorageClient.uploadTxt(Buffer.from(text, 'utf-8'), id);
        return this.createFileLink(user, projectUuid, `${id}.txt`, 'txt');
    }

    private async uploadLogs(
        user: SessionUser,
        projectUuid: UUID | null,
        lines: AnyType[],
        name: string,
    ): Promise<string | undefined> {
        if (lines.length === 0) return undefined;
        try {
            return await this.uploadText(
                user,
                projectUuid,
                lines.join('\n'),
                name,
            );
        } catch (error) {
            this.logger.error('Error uploading support logs', {
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
                error,
            });
            return undefined;
        }
    }

    private async parseChart(
        user: SessionUser,
        projectUuid: string,
        chartUuid: string,
    ): Promise<KnownBlock[]> {
        const savedChart = await this.savedChartModel.get(chartUuid);
        const chartConfigUrl = await this.uploadText(
            user,
            projectUuid,
            JSON.stringify(savedChart.chartConfig, null, 2),
            'chartconfig',
        );

        const query = await this.projectService.compileQuery({
            account: fromSession(user),
            body: savedChart.metricQuery,
            projectUuid,
            exploreName: savedChart.tableName,
        });
        const sqlUrl = await this.uploadText(
            user,
            projectUuid,
            query.query,
            'sql',
        );
        return SupportService.convertPropertiesToBlocks([
            { key: 'Chart uuid', value: chartUuid },
            { key: 'Chart name', value: savedChart.name },
            {
                key: 'Chart config',
                value: `<${chartConfigUrl}|View chart config>`,
            },
            { key: 'SQL', value: `<${sqlUrl}|View SQL>` },
        ]);
    }

    private static convertPropertiesToBlocks(
        properties: { key: string; value: string | undefined }[],
    ): KnownBlock[] {
        return properties.reduce<KnownBlock[]>((acc, entry) => {
            const { key, value } = entry;
            if (value) {
                acc.push({
                    type: 'section',
                    text: {
                        type: 'mrkdwn',
                        text: `*${key}:* ${value}`.substring(0, 3000),
                    },
                });
            }
            return acc;
        }, []);
    }

    async shareWithSupport(
        user: SessionUser,
        body: {
            image?: string | null;
            description?: string;
            canImpersonate: boolean;
            logs: AnyType[];
            network: AnyType[];
        },
        headers: IncomingHttpHeaders,
    ) {
        if (!this.lightdashConfig.slack?.supportUrl) {
            throw new MissingConfigError(
                'No support Slack URL found in config',
            );
        }

        const organization = await this.organizationModel.get(
            user.organizationUuid!,
        );
        const projectIdentifier = headers.referer
            ?.split('/projects/')[1]
            ?.split('/')[0];
        let projectUuid: string | undefined;
        if (projectIdentifier) {
            projectUuid = isUuid(projectIdentifier)
                ? projectIdentifier
                : await this.projectModel.getUuidBySlug(
                      user.organizationUuid!,
                      decodeURIComponent(projectIdentifier),
                  );
        }
        const project = projectUuid
            ? await this.projectModel.get(projectUuid)
            : undefined;
        const fileProjectUuid = project?.projectUuid ?? null;

        let imageUrl: string | undefined;
        if (body.image) {
            const base64Data = body.image.replace(
                /^data:image\/\w+;base64,/,
                '',
            );
            const imageId = `support-screenshot-${nanoid()}`;
            await this.fileStorageClient.uploadImage(
                Buffer.from(base64Data, 'base64'),
                imageId,
            );
            imageUrl = await this.createFileLink(
                user,
                fileProjectUuid,
                `${imageId}.png`,
                'image',
            );
        }

        const logsUrl = await this.uploadLogs(
            user,
            fileProjectUuid,
            body.logs,
            'logs',
        );
        const networkUrl = await this.uploadLogs(
            user,
            fileProjectUuid,
            body.network,
            'network',
        );

        const url = headers.referer;
        const parsedUrl = url
            ? await this.unfurlService.parseUrl(url, user.organizationUuid)
            : undefined;

        const namespace = this.lightdashConfig.k8s.podNamespace || 'unknown';
        const now = new Date().toISOString();
        const googleLogsUrl = `https://console.cloud.google.com/logs/query;query=resource.labels.namespace_name%3D%22${namespace}%22%0Aresource.labels.container_name%3D%22lightdash%22%0A-jsonPayload.message%3D~%22%2Fapi%2Fv1%2Fhealth%22%0A-jsonPayload.message%3D~%22%2Fapi%2Fv1%2Flivez%22;endTime=${now}?project=lightdash-cloud-beta&authuser=0`;
        const analyticsUrl = `https://analytics.lightdash.cloud/projects/21eef0b9-5bae-40f3-851e-9554588e71a6/dashboards/c9364d94-1661-4623-be8b-2afcc8692f38?tempFilters=%7B%22dimensions%22%3A%5B%7B%22id%22%3A%22ac7cfa77-b208-4334-b3df-7e921f77cc53%22%2C%22operator%22%3A%22equals%22%2C%22target%22%3A%7B%22fieldId%22%3A%22projects_project_id%22%2C%22tableName%22%3A%22projects%22%2C%22fieldName%22%3A%22project_id%22%7D%2C%22tileTargets%22%3A%5B%5D%2C%22disabled%22%3Afalse%2C%22values%22%3A%5B%22${projectUuid}%22%5D%7D%5D%2C%22metrics%22%3A%5B%5D%2C%22tableCalculations%22%3A%5B%5D%7D`;
        const blocks = {
            channel: '#support-alerts',
            text: `New error report from: ${user?.firstName} ${user?.lastName} - ${organization.name}`,
            blocks: [
                {
                    type: 'header',
                    text: {
                        type: 'plain_text',
                        text: `:loudspeaker: New error report from: ${user?.firstName} ${user?.lastName} - ${organization.name}`,
                        emoji: true,
                    },
                },
                {
                    type: 'divider',
                },
            ] as KnownBlock[],
        };

        const properties: { key: string; value: string | undefined }[] = [
            { key: 'Description', value: body.description },
            { key: 'User ID', value: user.userUuid },
            { key: 'Organization role', value: user.role },
            { key: 'Organization ID', value: organization.organizationUuid },
            {
                key: 'Lightdash version',
                value: `${headers['lightdash-version']}`,
            },
            {
                key: 'Sentry trace ID',
                value: `<https://lightdash.sentry.io/traces/trace/${headers['sentry-trace']}|View trace>`,
            },
            { key: 'User agent', value: headers['user-agent'] },
            {
                key: 'Project ID',
                value:
                    project?.projectUuid &&
                    `<${analyticsUrl}|${project?.projectUuid}>`,
            },
            { key: 'Project name', value: project?.name },
            { key: 'Host name', value: process.env.HOSTNAME }, // K8s pod name
            { key: 'Google logs', value: `<${googleLogsUrl}|View logs>` },
            { key: 'JS logs', value: logsUrl && `<${logsUrl}|View logs>` },
            {
                key: 'Network logs',
                value: networkUrl && `<${networkUrl}|View logs>`,
            },
            { key: 'URL', value: `<${headers.referer}|${headers.origin}>` },
            {
                key: 'Can impersonate',
                value: body.canImpersonate
                    ? `:white_check_mark:`
                    : `:no_entry_sign:`,
            },
        ]; // Slack supports up to 50 blocks

        blocks.blocks.push(
            ...SupportService.convertPropertiesToBlocks(properties),
        );

        if (imageUrl) {
            blocks.blocks.push({
                type: 'image',
                title: {
                    type: 'plain_text',
                    text: 'Screenshot',
                },
                image_url: imageUrl,
                alt_text: 'screenshot',
            } as AnyType);
        }
        if (parsedUrl) {
            switch (parsedUrl.lightdashPage) {
                case LightdashPage.DASHBOARD:
                    blocks.blocks.push({
                        type: 'section',
                        text: {
                            type: 'mrkdwn',
                            text: `*Dashboard uuid:* ${parsedUrl.dashboardUuid}`,
                        },
                    });
                    break;
                case LightdashPage.CHART:
                    if (parsedUrl.chartUuid && projectUuid) {
                        blocks.blocks.push(
                            ...(await this.parseChart(
                                user,
                                projectUuid,
                                parsedUrl.chartUuid,
                            )),
                        );
                    }

                    break;
                default:
                    console.error(
                        'Unknown lightdash page',
                        parsedUrl?.lightdashPage,
                    );
            }
        }

        this.analytics.track({
            event: 'support.share',
            userId: user.userUuid,
            properties: {
                organizationId: organization.organizationUuid,
                projectId: project?.projectUuid,
                page: parsedUrl?.lightdashPage,
                withScreenshot: !!body.image,
                canImpersonate: body.canImpersonate,
            },
        });

        const slackResponse = await fetch(
            this.lightdashConfig.slack?.supportUrl,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(blocks),
            },
        );
        if (slackResponse.status !== 200) {
            console.error(
                'Error sending slack support message',
                await slackResponse.text(),
            );
        } else {
            console.info('Success sending slack support message');
        }
    }
}
