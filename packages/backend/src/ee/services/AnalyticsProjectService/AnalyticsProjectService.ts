import { subject } from '@casl/ability';
import {
    AnalyticsHistoryBackfillStatus,
    AnalyticsProjectStatus,
    AnalyticsProjectView,
    assertIsAccountWithOrg,
    assertUnreachable,
    compareSemverVersions,
    ConflictError,
    ContentType,
    EnsureAnalyticsProjectResult,
    ForbiddenError,
    getContentAsCodePathFromLtreePath,
    getErrorMessage,
    getLtreePathFromContentAsCodePath,
    isAppVersionInProgress,
    isUserWithOrg,
    NotFoundError,
    RegisteredAccount,
    SessionUser,
    type ChartAsCode,
    type DataAppCode,
} from '@lightdash/common';
import { createHash } from 'crypto';
import { isEqual, memoize } from 'es-toolkit/compat';
import { z } from 'zod';
import { UsageHistoryBackfill } from '../../../analytics/eventStream/UsageHistoryBackfill';
import { type LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
import { analyticsColorPalette } from '../../../analytics/systemExplores/analyticsColorPalette';
import {
    withLibraryCharts,
    type UsableLibraryChartType,
} from '../../../analytics/systemExplores/libraryCharts';
import {
    analyticsContentAsCode,
    analyticsDefaultSpace,
    analyticsLibraryChartBindings,
} from '../../../analytics/systemExplores/sampleContent';
import { trackSafely } from '../../../analytics/trackSafely';
import { toSessionUser } from '../../../auth/account';
import type { LightdashConfig } from '../../../config/parseConfig';
import { type AppModel } from '../../../models/AppModel';
import {
    ANALYTICS_BUNDLE_SNAPSHOT_TYPE,
    ANALYTICS_DATA_APP_SNAPSHOT_TYPE,
    type ContentAsCodeSnapshotModel,
} from '../../../models/ContentAsCodeSnapshotModel';
import { type ContentVerificationModel } from '../../../models/ContentVerificationModel';
import { type DashboardModel } from '../../../models/DashboardModel/DashboardModel';
import type { OrganizationMemberProfileModel } from '../../../models/OrganizationMemberProfileModel';
import type { OrganizationModel } from '../../../models/OrganizationModel';
import { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { type SavedChartModel } from '../../../models/SavedChartModel';
import { type SpaceModel } from '../../../models/SpaceModel';
import type { UsageDimensionsModel } from '../../../models/UsageDimensionsModel';
import type { UsageProcessingModel } from '../../../models/UsageProcessingModel';
import { UserModel } from '../../../models/UserModel';
import type { SchedulerClient } from '../../../scheduler/SchedulerClient';
import { BaseService } from '../../../services/BaseService';
import { type CoderService } from '../../../services/CoderService/CoderService';
import type { DashboardService } from '../../../services/DashboardService/DashboardService';
import {
    analyticsExploreNames,
    createAnalyticsExplores,
} from '../../../services/ProjectService/analyticsProject/createAnalyticsExplores';
import { ProjectService } from '../../../services/ProjectService/ProjectService';
import type { SavedChartService } from '../../../services/SavedChartsService/SavedChartService';
import type { AiAgentModel } from '../../models/AiAgentModel';
import type { ProjectHomepageModel } from '../../models/ProjectHomepageModel';
import type { AiAgentService } from '../AiAgentService/AiAgentService';
import { type AppGenerateService } from '../AppGenerateService/AppGenerateService';
import { analyticsAgent } from './analyticsAgent';
import {
    getAnalyticsContentHash,
    getAnalyticsItemHash,
    parseInstalledAnalyticsContent,
    type InstalledAnalyticsContent,
} from './analyticsContentHash';
import { analyticsHomepage } from './analyticsHomepage';
import {
    getManagedAdoptionAppCode,
    managedAdoptionAppSlug,
} from './managedAdoptionApp';
import { removeRetiredAnalyticsContent } from './retiredAnalyticsContent';

type Dependencies = {
    analytics: Pick<LightdashAnalytics, 'track'>;
    lightdashConfig: Pick<LightdashConfig, 'usageEvents' | 'softDelete'>;
    appModel: Pick<
        AppModel,
        | 'getAppIncludingDeleted'
        | 'getLatestVersion'
        | 'getVersion'
        | 'hasAppSlug'
    >;
    getAppGenerateService: () => Pick<
        AppGenerateService,
        | 'dataAppsEnabledFor'
        | 'ensureRegistryChartTypes'
        | 'importAppCode'
        | 'restoreApp'
    >;
    aiAgentModel: Pick<AiAgentModel, 'findAllAgents'>;
    getAiAgentService: () => Pick<
        AiAgentService,
        'getIsCopilotEnabled' | 'createAgent'
    >;
    schedulerClient: Pick<
        SchedulerClient,
        | 'getUsageHistoryBackfillJob'
        | 'scheduleUsageHistoryBackfill'
        | 'scheduleAnalyticsContentSync'
    >;
    contentAsCodeSnapshotModel: Pick<
        ContentAsCodeSnapshotModel,
        'get' | 'upsert'
    >;
    organizationMemberProfileModel: Pick<
        OrganizationMemberProfileModel,
        'getOrganizationAdmins'
    >;
    organizationModel: Pick<
        OrganizationModel,
        'getColorPalettes' | 'createColorPalette' | 'updateColorPalette'
    >;
    usageDimensionsModel: Pick<UsageDimensionsModel, 'getOrganizations'>;
    coderService: Pick<
        CoderService,
        'getOrCreateSpace' | 'upsertChart' | 'upsertDashboard'
    >;
    contentVerificationModel: Pick<
        ContentVerificationModel,
        'getByContentUuids'
    >;
    dashboardModel: Pick<DashboardModel, 'find' | 'getByIdOrSlug'>;
    // Lazy: only the removal of retired content needs them
    getDashboardService: () => Pick<DashboardService, 'softDelete'>;
    getSavedChartService: () => Pick<SavedChartService, 'softDelete'>;
    projectHomepageModel: Pick<
        ProjectHomepageModel,
        'createPublishedDefaultIfAbsent'
    >;
    savedChartModel: Pick<
        SavedChartModel,
        'get' | 'find' | 'resolveColorPalette'
    >;
    spaceModel: Pick<SpaceModel, 'get' | 'find'>;
    projectModel: Pick<
        ProjectModel,
        | 'getAllByOrganizationUuid'
        | 'getSummary'
        | 'getAnalyticsModelCounts'
        | 'runInAnalyticsProvisioningLock'
        | 'saveExploresToCache'
        | 'updateColorPalette'
    >;
    projectService: Pick<
        ProjectService,
        | 'isAnalyticsProjectEnabled'
        | 'assertAnalyticsProjectAdministration'
        | 'assertAnalyticsProjectAccess'
        | 'ensureAnalyticsProject'
        | 'delete'
    >;
    userModel: Pick<
        UserModel,
        'invalidateSessionUserCache' | 'findSessionUserAndOrgByUuid'
    >;
    usageProcessingModel: Pick<UsageProcessingModel, 'find'>;
};

// Definitions are static for the running release; compile once, not per status request.
const expectedModelCounts = memoize(() =>
    createAnalyticsExplores().map((explore) => ({
        name: explore.name,
        fields: Object.values(explore.tables).reduce(
            (total, table) =>
                total +
                Object.keys(table.dimensions).length +
                Object.keys(table.metrics).length,
            0,
        ),
        hiddenJoins: explore.joinedTables.filter((join) => join.hidden).length,
    })),
);

const bundleSnapshotSlug = 'managed-content';
const incompleteSnapshotHash = 'incomplete';
export const nightlySyncSpreadMs = 2 * 60 * 60 * 1000;
// Stable per organization, so each instance syncs at the same predictable time every night.
export const getNightlySyncOffsetMs = (organizationUuid: string): number =>
    createHash('sha256').update(organizationUuid).digest().readUIntBE(0, 6) %
    nightlySyncSpreadMs;
const contentHash = memoize(() =>
    getAnalyticsContentHash(
        createAnalyticsExplores(),
        analyticsContentAsCode,
        analyticsLibraryChartBindings,
    ),
);

const adoptionAppSnapshotSchema = z.object({
    appUuid: z.string().uuid(),
    version: z.number().int().positive(),
});
const getAdoptionAppHash = memoize((code: DataAppCode) =>
    createHash('sha256').update(JSON.stringify(code)).digest('hex'),
);

export class AnalyticsProjectService extends BaseService {
    constructor(private readonly dependencies: Dependencies) {
        super();
    }

    private async authorize(user: SessionUser): Promise<string> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        await this.dependencies.projectService.assertAnalyticsProjectAdministration(
            user,
        );
        return user.organizationUuid;
    }

    async trackView(
        account: RegisteredAccount,
        view: AnalyticsProjectView,
    ): Promise<void> {
        assertIsAccountWithOrg(account);
        const { organizationUuid } = account.organization;
        if (view.source === 'settings') {
            await this.authorize(toSessionUser(account));
        }
        if (view.projectUuid !== null) {
            const project = await this.dependencies.projectModel.getSummary(
                view.projectUuid,
            );
            if (
                project.organizationUuid !== organizationUuid ||
                project.provisioningSource !== 'analytics'
            ) {
                throw new ForbiddenError();
            }
            if (view.source !== 'settings') {
                await this.dependencies.projectService.assertAnalyticsProjectAccess(
                    account,
                    project,
                );
                if (
                    this.createAuditedAbility(account).cannot(
                        'view',
                        subject('Project', project),
                    )
                ) {
                    throw new ForbiddenError();
                }
            }
        }
        trackSafely(() =>
            this.dependencies.analytics.track({
                event: 'analytics_project.viewed',
                userId: account.user.id,
                properties: {
                    organizationId: organizationUuid,
                    projectId: view.projectUuid,
                    source: view.source,
                },
            }),
        );
    }

    private async needsAnalyticsAgent(
        user: SessionUser,
        organizationUuid: string,
        projectUuid: string,
    ): Promise<boolean> {
        if (
            !(await this.dependencies
                .getAiAgentService()
                .getIsCopilotEnabled(user))
        ) {
            return false;
        }
        const agents = await this.dependencies.aiAgentModel.findAllAgents({
            organizationUuid,
            filter: { projectFilter: { projectUuid } },
        });
        return agents.length === 0;
    }

    private async findAnalyticsProject(organizationUuid: string) {
        const projects =
            await this.dependencies.projectModel.getAllByOrganizationUuid(
                organizationUuid,
            );
        return projects.find(
            (candidate) => candidate.provisioningSource === 'analytics',
        );
    }

    private async getAdoptionAppSnapshot(projectUuid: string) {
        const snapshot = await this.dependencies.contentAsCodeSnapshotModel.get(
            projectUuid,
            ANALYTICS_DATA_APP_SNAPSHOT_TYPE,
            managedAdoptionAppSlug,
        );
        if (!snapshot) return null;
        const identity = adoptionAppSnapshotSchema.parse(snapshot.snapshot);
        return { ...identity, snapshotHash: snapshot.snapshotHash };
    }

    private async syncAdoptionApp(
        user: SessionUser,
        projectUuid: string,
    ): Promise<void> {
        const appService = this.dependencies.getAppGenerateService();
        if (!(await appService.dataAppsEnabledFor(user))) return;

        const { appModel, contentAsCodeSnapshotModel, coderService } =
            this.dependencies;
        const snapshot = await this.getAdoptionAppSnapshot(projectUuid);
        const app = snapshot
            ? await appModel
                  .getAppIncludingDeleted(snapshot.appUuid, projectUuid)
                  .catch((error: unknown) => {
                      if (error instanceof NotFoundError) return null;
                      throw error;
                  })
            : null;
        if (app && app.slug !== managedAdoptionAppSlug) return;
        if (
            !app &&
            (await appModel.hasAppSlug(projectUuid, managedAdoptionAppSlug))
        )
            return;

        if (app?.deleted_at) {
            await appService.restoreApp(user, projectUuid, app.app_id);
        }
        const latest = app ? await appModel.getLatestVersion(app.app_id) : null;
        if (latest && isAppVersionInProgress(latest.status)) return;

        const code = await getManagedAdoptionAppCode();
        const snapshotHash = getAdoptionAppHash(code);
        if (app && snapshot?.snapshotHash === snapshotHash) {
            const version =
                latest?.version === snapshot.version
                    ? latest
                    : await appModel.getVersion(app.app_id, snapshot.version);
            if (version?.status === 'ready') return;
        }

        const spaceUuid = app
            ? undefined
            : (
                  await coderService.getOrCreateSpace(
                      projectUuid,
                      analyticsDefaultSpace.slug,
                      user,
                      false,
                      true,
                      {
                          [analyticsDefaultSpace.slug]:
                              analyticsDefaultSpace.name,
                      },
                      true,
                  )
              ).space.uuid;
        const snapshotEntry = (appUuid: string, version: number) =>
            ({
                projectUuid,
                contentType: ANALYTICS_DATA_APP_SNAPSHOT_TYPE,
                slug: managedAdoptionAppSlug,
                snapshot: { appUuid, version },
                snapshotHash,
                appliedByUserUuid: user.userUuid,
                filePath: null,
            }) satisfies Parameters<ContentAsCodeSnapshotModel['upsert']>[0];
        const result = await appService.importAppCode(
            user,
            projectUuid,
            { code, spaceUuid },
            {
                expectedAppUuid: app?.app_id ?? null,
                onNewAppVersionCreated: (trx, _versionUuid, appUuid) =>
                    contentAsCodeSnapshotModel.upsert(
                        snapshotEntry(appUuid, 1),
                        trx,
                    ),
            },
        );
        if (app) {
            await contentAsCodeSnapshotModel.upsert(
                snapshotEntry(result.appUuid, result.version),
            );
        }
    }

    private async assertBackfill(user: SessionUser): Promise<string> {
        const org = await this.authorize(user);
        const projects =
            await this.dependencies.projectModel.getAllByOrganizationUuid(org);
        if (
            !projects.some(
                (project) => project.provisioningSource === 'analytics',
            )
        )
            throw new NotFoundError('Analytics project not found');
        if (
            !this.dependencies.lightdashConfig.usageEvents.enabled ||
            !this.dependencies.lightdashConfig.usageEvents.s3
        )
            throw new ConflictError('Usage history storage is not configured');
        return org;
    }

    async getBackfillStatus(
        user: SessionUser,
    ): Promise<AnalyticsHistoryBackfillStatus> {
        const org = await this.assertBackfill(user);
        const job =
            await this.dependencies.schedulerClient.getUsageHistoryBackfillJob(
                org,
            );
        // Settings never exports DB history, lists objects or opens DuckDB.
        const completed =
            !job.running &&
            !job.failed &&
            (await new UsageHistoryBackfill(
                this.dependencies.lightdashConfig.usageEvents.s3!,
            ).isComplete(org));
        return {
            running: job.running,
            completed,
            ...(job.failed
                ? {
                      error: 'The previous backfill failed. You can retry safely.',
                  }
                : {}),
        };
    }

    async backfill(user: SessionUser): Promise<void> {
        const org = await this.assertBackfill(user);
        // Add newly available history models without replacing customer content.
        await this.dependencies.projectModel.runInAnalyticsProvisioningLock(
            org,
            async () => {
                const projects =
                    await this.dependencies.projectModel.getAllByOrganizationUuid(
                        org,
                    );
                const project = projects.find(
                    (candidate) => candidate.provisioningSource === 'analytics',
                );
                if (!project)
                    throw new NotFoundError('Analytics project not found');
                await this.dependencies.projectModel.saveExploresToCache(
                    project.projectUuid,
                    createAnalyticsExplores(),
                    true,
                );
            },
        );
        // Eligibility is rechecked in the worker. A direct rerun is always safe.
        await this.dependencies.schedulerClient.scheduleUsageHistoryBackfill({
            organizationUuid: org,
            userUuid: user.userUuid,
            projectUuid: '',
            schedulerUuid: undefined,
        });
    }

    async getStatus(user: SessionUser): Promise<AnalyticsProjectStatus> {
        const organizationUuid = await this.authorize(user);
        const project = await this.findAnalyticsProject(organizationUuid);
        if (!project) return { project: null };

        const dashboardSlugs = analyticsContentAsCode.map(
            ({ dashboard }) => dashboard.slug,
        );
        const chartSlugs = analyticsContentAsCode.flatMap(({ charts }) =>
            charts.map(({ slug }) => slug),
        );
        const [models, dashboards, charts, snapshot, processing, needsAgent] =
            await Promise.all([
                this.dependencies.projectModel.getAnalyticsModelCounts(
                    project.projectUuid,
                    analyticsExploreNames,
                ),
                this.dependencies.dashboardModel.find({
                    projectUuid: project.projectUuid,
                    slugs: dashboardSlugs,
                }),
                this.dependencies.savedChartModel.find({
                    projectUuid: project.projectUuid,
                    slugs: chartSlugs,
                }),
                this.dependencies.contentAsCodeSnapshotModel.get(
                    project.projectUuid,
                    ANALYTICS_BUNDLE_SNAPSHOT_TYPE,
                    bundleSnapshotSlug,
                ),
                this.dependencies.usageProcessingModel.find(organizationUuid),
                this.needsAnalyticsAgent(
                    user,
                    organizationUuid,
                    project.projectUuid,
                ),
            ]);
        const verifications =
            await this.dependencies.contentVerificationModel.getByContentUuids(
                ContentType.DASHBOARD,
                dashboards.map(({ uuid }) => uuid),
            );
        // Ignore custom models, dashboards and charts when checking managed content.
        const modelsAreCurrent = expectedModelCounts().every((expected) =>
            models.some(
                (model) =>
                    model.name === expected.name &&
                    model.fields === expected.fields &&
                    model.hiddenJoins === expected.hiddenJoins,
            ),
        );
        return {
            project: {
                projectUuid: project.projectUuid,
                name: project.name,
                slug: project.slug ?? null,
                url: `/projects/${project.slug ?? project.projectUuid}/tables`,
                createdAt: new Date(project.createdAt).toISOString(),
                hasContentUpdates:
                    snapshot?.snapshotHash !== contentHash() ||
                    needsAgent ||
                    !modelsAreCurrent ||
                    dashboards.length !== dashboardSlugs.length ||
                    charts.length !== chartSlugs.length ||
                    dashboards.some(({ uuid }) => !verifications.has(uuid)),
                processing,
            },
        };
    }

    async ensure(user: SessionUser): Promise<EnsureAnalyticsProjectResult> {
        const result =
            await this.dependencies.projectService.ensureAnalyticsProject(user);
        await this.installSampleContent(user);
        if (
            result.created &&
            isUserWithOrg(user) &&
            this.dependencies.lightdashConfig.usageEvents.enabled &&
            this.dependencies.lightdashConfig.usageEvents.s3
        ) {
            try {
                // Independent of the initial processing job queued by provisioning.
                await this.dependencies.schedulerClient.scheduleUsageHistoryBackfill(
                    {
                        organizationUuid: user.organizationUuid,
                        projectUuid: result.projectUuid,
                        userUuid: user.userUuid,
                    },
                );
            } catch {
                // Creation succeeded. Settings still offers a retry without a completion marker.
                this.logger.error(
                    'Failed to enqueue initial analytics history backfill',
                    {
                        organizationUuid: user.organizationUuid,
                        projectUuid: result.projectUuid,
                    },
                );
            }
        }
        return result;
    }

    // Chart type installs are best effort: failures fall back to today's charts.
    private async ensureLibraryChartTypes(
        user: SessionUser,
        projectUuid: string,
    ): Promise<Map<string, UsableLibraryChartType>> {
        const minVersions = new Map<string, string>();
        analyticsLibraryChartBindings.forEach(({ slug, minVersion }) => {
            const current = minVersions.get(slug);
            if (
                current === undefined ||
                compareSemverVersions(minVersion, current) > 0
            ) {
                minVersions.set(slug, minVersion);
            }
        });
        try {
            return await this.dependencies
                .getAppGenerateService()
                .ensureRegistryChartTypes(
                    user,
                    projectUuid,
                    [...minVersions].map(([slug, minVersion]) => ({
                        slug,
                        minVersion,
                    })),
                );
        } catch (error) {
            this.logger.warn(
                'Unable to install analytics library chart types',
                {
                    projectUuid,
                    error: getErrorMessage(error),
                },
            );
            return new Map();
        }
    }

    // The palette is best effort: failures leave the charts on inherited colours.
    private async ensureColorPalette(
        organizationUuid: string,
        projectUuid: string,
    ): Promise<void> {
        try {
            const { name, colors, darkColors } = analyticsColorPalette;
            const palettes =
                await this.dependencies.organizationModel.getColorPalettes(
                    organizationUuid,
                );
            const existing = palettes.find((palette) => palette.name === name);
            // Creating a palette never makes it the organization's active one.
            const { colorPaletteUuid } =
                existing ??
                (await this.dependencies.organizationModel.createColorPalette(
                    organizationUuid,
                    analyticsColorPalette,
                ));
            if (
                existing &&
                !(
                    isEqual(existing.colors, colors) &&
                    isEqual(existing.darkColors, darkColors)
                )
            ) {
                await this.dependencies.organizationModel.updateColorPalette(
                    organizationUuid,
                    colorPaletteUuid,
                    { uuid: colorPaletteUuid, colors, darkColors },
                );
            }
            // With no chart, dashboard or space, this reports the project's own
            // palette, or the one it inherits when it has none.
            const { source } =
                await this.dependencies.savedChartModel.resolveColorPalette({
                    projectUuid,
                });
            // Keep a palette an admin chose for the project. An instance-wide
            // override hides the project's choice, so leave that alone too.
            if (source.type === 'project' || source.type === 'config') return;
            await this.dependencies.projectModel.updateColorPalette(
                projectUuid,
                colorPaletteUuid,
            );
        } catch (error) {
            this.logger.warn('Unable to set the analytics color palette', {
                projectUuid,
                error: getErrorMessage(error),
            });
        }
    }

    async installSampleContent(user: SessionUser): Promise<void> {
        const organizationUuid = await this.authorize(user);
        await this.dependencies.projectModel.runInAnalyticsProvisioningLock(
            organizationUuid,
            async () => {
                const project =
                    await this.findAnalyticsProject(organizationUuid);
                if (!project)
                    throw new NotFoundError('Analytics project not found');
                const previous = parseInstalledAnalyticsContent(
                    (
                        await this.dependencies.contentAsCodeSnapshotModel.get(
                            project.projectUuid,
                            ANALYTICS_BUNDLE_SNAPSHOT_TYPE,
                            bundleSnapshotSlug,
                        )
                    )?.snapshot,
                );
                const installed: InstalledAnalyticsContent = {
                    charts: {},
                    dashboards: {},
                };
                const liveChartSlugs = new Set<string>();
                // The org lock serializes syncs; interrupted uploads are retryable.
                /* eslint-disable no-await-in-loop */
                for (const { dashboard, charts } of analyticsContentAsCode) {
                    for (const chart of charts) {
                        const existing = await this.dependencies.savedChartModel
                            .get(chart.slug, undefined, {
                                projectUuid: project.projectUuid,
                                deleted: 'any',
                            })
                            .catch((error: unknown) => {
                                if (error instanceof NotFoundError) return null;
                                throw error;
                            });
                        if (
                            existing &&
                            (existing.slug !== chart.slug ||
                                existing.dashboardSlug !== dashboard.slug)
                        ) {
                            throw new ConflictError(
                                `Chart slug ${chart.slug} belongs to content outside its managed dashboard`,
                            );
                        }
                        if (existing && !existing.deletedAt) {
                            liveChartSlugs.add(chart.slug);
                        }
                    }
                }
                // Refresh backend-owned models before uploading charts that may
                // reference newly shipped explores, dimensions or metrics.
                await this.dependencies.projectModel.saveExploresToCache(
                    project.projectUuid,
                    createAnalyticsExplores(),
                    true,
                );
                const usableTypes = await this.ensureLibraryChartTypes(
                    user,
                    project.projectUuid,
                );
                await this.ensureColorPalette(
                    organizationUuid,
                    project.projectUuid,
                );
                for (const { dashboard, charts } of analyticsContentAsCode) {
                    const [existingDashboard] =
                        await this.dependencies.dashboardModel.find({
                            projectUuid: project.projectUuid,
                            slug: dashboard.slug,
                        });
                    const storedDashboard =
                        existingDashboard ??
                        (await this.dependencies.dashboardModel
                            .getByIdOrSlug(dashboard.slug, {
                                projectUuid: project.projectUuid,
                                deleted: true,
                            })
                            .catch((error: unknown) => {
                                if (error instanceof NotFoundError) return null;
                                throw error;
                            }));
                    // Keep inherited access when syncing or restoring a dashboard.
                    const existingSpace = storedDashboard
                        ? await this.dependencies.spaceModel.get(
                              storedDashboard.spaceUuid,
                          )
                        : undefined;
                    const spaceSlug = existingSpace
                        ? getContentAsCodePathFromLtreePath(existingSpace.path)
                        : dashboard.spaceSlug;
                    const matchingSpaces =
                        await this.dependencies.spaceModel.find({
                            projectUuid: project.projectUuid,
                            path: getLtreePathFromContentAsCodePath(spaceSlug),
                        });
                    if (
                        matchingSpaces.length > 1 ||
                        (existingSpace &&
                            matchingSpaces[0]?.uuid !== existingSpace.uuid)
                    ) {
                        throw new ConflictError(
                            `Cannot safely resolve the space for dashboard ${dashboard.slug}`,
                        );
                    }
                    const options = {
                        spaceNames: {
                            [spaceSlug]:
                                existingSpace?.name ??
                                analyticsDefaultSpace.name,
                        },
                        publicSpaceCreate: true,
                        force: true,
                        syncEnabled: false,
                    };
                    const dashboardContent = { ...dashboard, spaceSlug };
                    // Restore the dashboard before uploading any owned charts.
                    if (!existingDashboard) {
                        await this.dependencies.coderService.upsertDashboard(
                            user,
                            project.projectUuid,
                            dashboard.slug,
                            {
                                ...dashboardContent,
                                verified: false,
                                tiles: [],
                                filters: {
                                    dimensions: [],
                                    metrics: [],
                                    tableCalculations: [],
                                },
                            },
                            options,
                        );
                    }
                    const libraryCharts = withLibraryCharts(
                        charts,
                        analyticsLibraryChartBindings,
                        usableTypes,
                    );
                    libraryCharts.rejected.forEach((rejected) => {
                        const details = {
                            projectUuid: project.projectUuid,
                            ...rejected,
                        };
                        switch (rejected.reason) {
                            case 'version':
                                // Expected while a newer chart type version is unpublished.
                                this.logger.info(
                                    'Analytics chart needs a newer library chart type version',
                                    details,
                                );
                                break;
                            case 'schema':
                                this.logger.warn(
                                    'Analytics chart does not fit its library chart type',
                                    details,
                                );
                                break;
                            default:
                                assertUnreachable(
                                    rejected.reason,
                                    `Unknown rejection reason ${rejected.reason}`,
                                );
                        }
                    });
                    let uploadedCharts = 0;
                    for (const [
                        index,
                        chart,
                    ] of libraryCharts.charts.entries()) {
                        const upload = async (content: ChartAsCode) => {
                            const chartContent = { ...content, spaceSlug };
                            await this.dependencies.coderService.upsertChart(
                                user,
                                project.projectUuid,
                                content.slug,
                                chartContent,
                                options,
                            );
                            installed.charts[content.slug] =
                                getAnalyticsItemHash(chartContent);
                        };
                        const fallback = charts[index];
                        const chartHash = getAnalyticsItemHash({
                            ...chart,
                            spaceSlug,
                        });
                        if (
                            liveChartSlugs.has(chart.slug) &&
                            previous.charts[chart.slug] === chartHash
                        ) {
                            installed.charts[chart.slug] = chartHash;
                        } else if (chart === fallback) {
                            uploadedCharts += 1;
                            await upload(chart);
                        } else {
                            uploadedCharts += 1;
                            try {
                                await upload(chart);
                            } catch (error) {
                                // The chart type can be deleted after it was ensured.
                                if (!(error instanceof NotFoundError)) {
                                    throw error;
                                }
                                this.logger.warn(
                                    'Analytics chart type unavailable at upload, using the plain chart',
                                    {
                                        projectUuid: project.projectUuid,
                                        chartSlug: chart.slug,
                                        error: getErrorMessage(error),
                                    },
                                );
                                await upload(fallback);
                            }
                        }
                    }
                    const dashboardHash =
                        getAnalyticsItemHash(dashboardContent);
                    const dashboardIsCurrent =
                        !!existingDashboard &&
                        uploadedCharts === 0 &&
                        previous.dashboards[dashboard.slug] === dashboardHash &&
                        (
                            await this.dependencies.contentVerificationModel.getByContentUuids(
                                ContentType.DASHBOARD,
                                [existingDashboard.uuid],
                            )
                        ).has(existingDashboard.uuid);
                    if (!dashboardIsCurrent) {
                        await this.dependencies.coderService.upsertDashboard(
                            user,
                            project.projectUuid,
                            dashboard.slug,
                            dashboardContent,
                            options,
                        );
                    }
                    installed.dashboards[dashboard.slug] = dashboardHash;
                }
                /* eslint-enable no-await-in-loop */
                if (
                    await this.needsAnalyticsAgent(
                        user,
                        organizationUuid,
                        project.projectUuid,
                    )
                ) {
                    await this.dependencies.getAiAgentService().createAgent(
                        user,
                        {
                            ...analyticsAgent,
                            projectUuid: project.projectUuid,
                        },
                        { autoProvisioned: true },
                    );
                }
                await this.dependencies.projectHomepageModel.createPublishedDefaultIfAbsent(
                    {
                        projectUuid: project.projectUuid,
                        ...analyticsHomepage,
                        userUuid: user.userUuid,
                    },
                );
                // Never fatal: content that is no longer defined in code
                const retired = await removeRetiredAnalyticsContent(
                    {
                        lightdashConfig: this.dependencies.lightdashConfig,
                        spaceModel: this.dependencies.spaceModel,
                        dashboardModel: this.dependencies.dashboardModel,
                        savedChartModel: this.dependencies.savedChartModel,
                        contentVerificationModel:
                            this.dependencies.contentVerificationModel,
                        dashboardService:
                            this.dependencies.getDashboardService(),
                        savedChartService:
                            this.dependencies.getSavedChartService(),
                        logger: this.logger,
                    },
                    user,
                    project.projectUuid,
                ).catch((error: unknown) => {
                    this.logger.warn(
                        'Unable to remove retired analytics content',
                        {
                            projectUuid: project.projectUuid,
                            error: getErrorMessage(error),
                        },
                    );
                    return null;
                });
                // The content is marked current only when nothing retired is left behind. Otherwise the
                // next sync sees it as out of date and tries the removal again, skipping uploaded items.
                await this.dependencies.contentAsCodeSnapshotModel.upsert({
                    projectUuid: project.projectUuid,
                    contentType: ANALYTICS_BUNDLE_SNAPSHOT_TYPE,
                    slug: bundleSnapshotSlug,
                    snapshot: installed,
                    snapshotHash:
                        retired && retired.failed.length === 0
                            ? contentHash()
                            : incompleteSnapshotHash,
                    appliedByUserUuid: user.userUuid,
                    filePath: null,
                });
                await this.syncAdoptionApp(user, project.projectUuid).catch(
                    (error: unknown) => {
                        this.logger.warn(
                            'Unable to sync the analytics Adoption app',
                            {
                                projectUuid: project.projectUuid,
                                error: getErrorMessage(error),
                            },
                        );
                    },
                );
            },
        );
    }

    // Background work has no request user, so it acts as an organization admin.
    private async findActiveAdmin(
        organizationUuid: string,
    ): Promise<SessionUser | undefined> {
        const admins =
            await this.dependencies.organizationMemberProfileModel.getOrganizationAdmins(
                organizationUuid,
            );
        const admin = admins.find(
            ({ isActive, isPending }) => isActive && !isPending,
        );
        if (!admin) return undefined;
        const user =
            await this.dependencies.userModel.findSessionUserAndOrgByUuid(
                admin.userUuid,
                organizationUuid,
            );
        if (!user.isActive || user.isPending)
            throw new ForbiddenError('Administrator is no longer active');
        return user;
    }

    /** Instance setup (LD_SETUP_ANALYTICS_PROJECT): same result as the Settings button. */
    async ensureForOrganization(
        organizationUuid: string,
    ): Promise<EnsureAnalyticsProjectResult> {
        const user = await this.findActiveAdmin(organizationUuid);
        if (!user)
            throw new NotFoundError(
                'No active organization administrator is available to manage analytics',
            );
        return this.ensure(user);
    }

    async reconcileContent({
        organizationUuid,
    }: {
        organizationUuid: string | null;
    }): Promise<void> {
        if (!this.dependencies.projectService.isAnalyticsProjectEnabled())
            return;
        for await (const organization of this.dependencies.usageDimensionsModel.getOrganizations(
            organizationUuid ?? undefined,
        )) {
            // Nightly runs start at the same time on every instance, which may share a database.
            const delayMs =
                organizationUuid === null
                    ? getNightlySyncOffsetMs(organization.organization_uuid)
                    : 0;
            await this.dependencies.schedulerClient.scheduleAnalyticsContentSync(
                { organizationUuid: organization.organization_uuid },
                new Date(Date.now() + delayMs),
            );
        }
    }

    async syncContent({
        organizationUuid,
    }: {
        organizationUuid: string;
    }): Promise<void> {
        if (
            !this.dependencies.lightdashConfig.usageEvents.enabled ||
            !this.dependencies.lightdashConfig.usageEvents.s3 ||
            !this.dependencies.projectService.isAnalyticsProjectEnabled()
        )
            return;
        const user = await this.findActiveAdmin(organizationUuid);
        if (!user) {
            // Expected on an instance set up from config before anyone has
            // signed in. The next daily run tries again.
            this.logger.info(
                'Analytics content sync skipped: no active organization administrator',
                { organizationUuid },
            );
            return;
        }
        const { project } = await this.getStatus(user);
        if (!project) return;
        if (project.hasContentUpdates) {
            await this.installSampleContent(user);
            return;
        }
        if (
            !(await this.dependencies
                .getAppGenerateService()
                .dataAppsEnabledFor(user))
        )
            return;
        await this.dependencies.projectModel.runInAnalyticsProvisioningLock(
            organizationUuid,
            async () => {
                const currentProject =
                    await this.findAnalyticsProject(organizationUuid);
                if (currentProject?.projectUuid === project.projectUuid) {
                    await this.syncAdoptionApp(user, project.projectUuid);
                }
            },
        );
    }

    async delete(user: SessionUser, projectUuid: string): Promise<void> {
        const organizationUuid = await this.authorize(user);
        await this.dependencies.projectModel.runInAnalyticsProvisioningLock(
            organizationUuid,
            async () => {
                const projects =
                    await this.dependencies.projectModel.getAllByOrganizationUuid(
                        organizationUuid,
                    );
                const project = projects.find(
                    (candidate) =>
                        candidate.projectUuid === projectUuid &&
                        candidate.provisioningSource === 'analytics',
                );
                if (!project) {
                    throw new NotFoundError('Analytics project not found');
                }
                await this.dependencies.projectService.delete(
                    project.projectUuid,
                    user,
                );
                this.dependencies.userModel.invalidateSessionUserCache(
                    user.userUuid,
                );
            },
        );
    }
}
