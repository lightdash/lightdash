import { Ability } from '@casl/ability';
import {
    ChartType,
    ConflictError,
    ContentType,
    ForbiddenError,
    NotFoundError,
    PossibleAbilities,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { UsageHistoryBackfill } from '../../../analytics/eventStream/UsageHistoryBackfill';
import { analyticsColorPalette } from '../../../analytics/systemExplores/analyticsColorPalette';
import { type LibraryChartBinding } from '../../../analytics/systemExplores/libraryCharts';
import {
    analyticsContentAsCode,
    analyticsDefaultSpace,
    analyticsLibraryChartBindings,
} from '../../../analytics/systemExplores/sampleContent';
import { fromSession } from '../../../auth/account';
import { ANALYTICS_DATA_APP_SNAPSHOT_TYPE } from '../../../models/ContentAsCodeSnapshotModel';
import * as analyticsExplores from '../../../services/ProjectService/analyticsProject/createAnalyticsExplores';
import {
    user as baseUser,
    defaultProject,
} from '../../../services/ProjectService/ProjectService.mock';
import { type AppGenerateService } from '../AppGenerateService/AppGenerateService';
import { getAnalyticsContentHash } from './analyticsContentHash';
import { analyticsHomepage } from './analyticsHomepage';
import {
    AnalyticsProjectService,
    getSyncOffsetMs,
    syncSpreadMs,
} from './AnalyticsProjectService';
import { managedAdoptionAppSlug } from './managedAdoptionApp';

const { mockedBindings, removeRetired, actualRemoveRetired } = vi.hoisted(
    () => ({
        mockedBindings: new Map<string, LibraryChartBinding>(),
        removeRetired: vi.fn(),
        actualRemoveRetired: { current: vi.fn() },
    }),
);
// The real removal by default (set again before each test); one test makes it report a failed delete
vi.mock('./retiredAnalyticsContent', async (orig) => {
    const actual = await orig<typeof import('./retiredAnalyticsContent')>();
    actualRemoveRetired.current =
        actual.removeRetiredAnalyticsContent as typeof actualRemoveRetired.current;
    return { ...actual, removeRetiredAnalyticsContent: removeRetired };
});
vi.mock('../../../analytics/systemExplores/sampleContent', async (orig) => ({
    ...(await orig<
        typeof import('../../../analytics/systemExplores/sampleContent')
    >()),
    analyticsLibraryChartBindings: mockedBindings,
}));

describe('AnalyticsProjectService', () => {
    const user = {
        ...baseUser,
        organizationUuid: 'org',
        organizationName: 'Example',
        organizationCreatedAt: new Date('2026-01-01'),
    };
    const analyticsProject = {
        ...defaultProject,
        projectUuid: 'analytics-project',
        slug: 'lightdash-analytics-1',
        provisioningSource: 'analytics',
        createdAt: new Date('2026-09-10T00:00:00Z'),
        organizationUuid: user.organizationUuid,
    };
    const track = vi.fn();
    const getProjectSummary = vi.fn();
    const getAllByOrganizationUuid = vi.fn();
    const saveExploresToCache = vi.fn();
    const getAnalyticsModelCounts = vi.fn();
    const modelCounts = analyticsExplores
        .createAnalyticsExplores()
        .map((explore) => ({
            name: explore.name,
            fields: Object.values(explore.tables).reduce(
                (total, table) =>
                    total +
                    Object.keys(table.dimensions).length +
                    Object.keys(table.metrics).length,
                0,
            ),
            hiddenJoins: explore.joinedTables.filter((join) => join.hidden)
                .length,
        }));
    const assertAnalyticsProjectAdministration = vi.fn();
    const assertAnalyticsProjectAccess = vi.fn();
    const ensureAnalyticsProject = vi.fn();
    const deleteProject = vi.fn();
    const invalidateSessionUserCache = vi.fn();
    const lock = vi.fn();
    const upsertChart = vi.fn();
    const upsertDashboard = vi.fn();
    const getOrCreateSpace = vi.fn();
    const dataAppsEnabledFor = vi.fn();
    const ensureRegistryChartTypes = vi.fn();
    const importAppCode = vi.fn<AppGenerateService['importAppCode']>();
    const restoreApp = vi.fn();
    const getAppIncludingDeleted = vi.fn();
    const getLatestVersion = vi.fn();
    const getVersion = vi.fn();
    const hasAppSlug = vi.fn();
    const findAllAgents = vi.fn();
    const getIsCopilotEnabled = vi.fn();
    const createAgent = vi.fn();
    const createPublishedDefaultIfAbsent = vi.fn();
    const findDashboard = vi.fn();
    const getDashboard = vi.fn();
    const findCharts = vi.fn();
    const getChart = vi.fn();
    const getSpace = vi.fn();
    const findSpaces = vi.fn();
    const getVerifications = vi.fn();
    const getUsageHistoryBackfillJob = vi.fn();
    const scheduleUsageHistoryBackfill = vi.fn();
    const scheduleAnalyticsContentSync = vi.fn();
    const getSnapshot = vi.fn();
    const saveSnapshot = vi.fn();
    const getOrganizationAdmins = vi.fn();
    const findSessionUserAndOrgByUuid = vi.fn();
    const isAnalyticsProjectEnabled = vi.fn();
    const getOrganizations = vi.fn();
    const getColorPalettes = vi.fn();
    const createColorPalette = vi.fn();
    const updateColorPalette = vi.fn();
    const resolveColorPalette = vi.fn();
    const updateProjectColorPalette = vi.fn();
    const hash = getAnalyticsContentHash(
        analyticsExplores.createAnalyticsExplores(),
        analyticsContentAsCode,
        analyticsLibraryChartBindings,
    );
    const findProcessingStatus = vi.fn();
    const managedPalette = {
        ...analyticsColorPalette,
        colorPaletteUuid: 'managed-palette',
        organizationUuid: user.organizationUuid,
        createdAt: new Date('2026-09-10T00:00:00Z'),
        isActive: false,
    };
    const service = new AnalyticsProjectService({
        analytics: { track },
        appModel: {
            getAppIncludingDeleted,
            getLatestVersion,
            getVersion,
            hasAppSlug,
        },
        getAppGenerateService: () => ({
            dataAppsEnabledFor,
            ensureRegistryChartTypes,
            importAppCode,
            restoreApp,
        }),
        aiAgentModel: { findAllAgents },
        getAiAgentService: () => ({ getIsCopilotEnabled, createAgent }),
        lightdashConfig: {
            usageEvents: {
                enabled: false,
                s3: null,
                flushIntervalMs: 1000,
                flushBatchSize: 1000,
                bufferMaxSize: 1000,
            },
            // Off, as by default: nothing retired is removed in these tests
            softDelete: { enabled: false, retentionDays: 30 },
        },
        schedulerClient: {
            getUsageHistoryBackfillJob,
            scheduleUsageHistoryBackfill,
            scheduleAnalyticsContentSync,
        },
        contentAsCodeSnapshotModel: { get: getSnapshot, upsert: saveSnapshot },
        organizationMemberProfileModel: { getOrganizationAdmins },
        organizationModel: {
            getColorPalettes,
            createColorPalette,
            updateColorPalette,
        },
        usageDimensionsModel: { getOrganizations },
        coderService: { getOrCreateSpace, upsertChart, upsertDashboard },
        contentVerificationModel: { getByContentUuids: getVerifications },
        dashboardModel: { find: findDashboard, getByIdOrSlug: getDashboard },
        getDashboardService: () => ({ softDelete: vi.fn() }),
        getSavedChartService: () => ({ softDelete: vi.fn() }),
        projectHomepageModel: { createPublishedDefaultIfAbsent },
        savedChartModel: {
            get: getChart,
            find: findCharts,
            resolveColorPalette,
        },
        spaceModel: { get: getSpace, find: findSpaces },
        projectModel: {
            getSummary: getProjectSummary,
            getAllByOrganizationUuid,
            saveExploresToCache,
            getAnalyticsModelCounts,
            updateColorPalette: updateProjectColorPalette,
            runInAnalyticsProvisioningLock: async <T>(
                org: string,
                callback: () => Promise<T>,
            ): Promise<T> => {
                lock(org);
                return callback();
            },
        },
        projectService: {
            isAnalyticsProjectEnabled,
            assertAnalyticsProjectAdministration,
            assertAnalyticsProjectAccess,
            ensureAnalyticsProject,
            delete: deleteProject,
        },
        userModel: { invalidateSessionUserCache, findSessionUserAndOrgByUuid },
        usageProcessingModel: { find: findProcessingStatus },
    });

    beforeEach(() => {
        vi.restoreAllMocks();
        vi.resetAllMocks();
        getProjectSummary.mockResolvedValue(analyticsProject);
        getIsCopilotEnabled.mockResolvedValue(false);
        dataAppsEnabledFor.mockResolvedValue(false);
        ensureRegistryChartTypes.mockResolvedValue(new Map());
        mockedBindings.clear();
        removeRetired.mockImplementation(actualRemoveRetired.current);
        findAllAgents.mockResolvedValue([]);
        getSnapshot.mockResolvedValue({ snapshotHash: hash });
        isAnalyticsProjectEnabled.mockReturnValue(true);
        getOrganizationAdmins.mockResolvedValue([
            { userUuid: user.userUuid, isActive: true, isPending: false },
        ]);
        findSessionUserAndOrgByUuid.mockResolvedValue({
            ...user,
            isActive: true,
            isPending: false,
        });
        findProcessingStatus.mockResolvedValue(null);
        findDashboard.mockResolvedValue([
            { uuid: 'existing-dashboard', spaceUuid: 'existing-space' },
        ]);
        getSpace.mockResolvedValue({
            uuid: 'existing-space',
            path: 'lightdash_analytics_default_dashboards',
            name: analyticsDefaultSpace.name,
        });
        findSpaces.mockResolvedValue([{ uuid: 'existing-space' }]);
        getDashboard.mockRejectedValue(new NotFoundError('missing'));
        getVerifications.mockImplementation(
            async (_type, uuids) =>
                new Map(uuids.map((uuid: string) => [uuid, {}])),
        );
        findCharts.mockResolvedValue(
            analyticsContentAsCode.flatMap(({ charts }) =>
                charts.map(({ slug }) => ({ slug })),
            ),
        );
        getAnalyticsModelCounts.mockResolvedValue(modelCounts);
        getChart.mockRejectedValue(new NotFoundError('missing'));
        getAllByOrganizationUuid.mockResolvedValue([
            defaultProject,
            analyticsProject,
        ]);
        getColorPalettes.mockResolvedValue([managedPalette]);
        resolveColorPalette.mockResolvedValue({
            ...managedPalette,
            paletteUuid: managedPalette.colorPaletteUuid,
            paletteName: managedPalette.name,
            source: {
                type: 'project',
                uuid: analyticsProject.projectUuid,
                name: analyticsProject.name,
            },
        });
    });

    describe('visit tracking', () => {
        it('tracks settings visits with server-derived identity', async () => {
            await service.trackView(fromSession(user), {
                source: 'settings',
                projectUuid: analyticsProject.projectUuid,
            });
            expect(assertAnalyticsProjectAdministration).toHaveBeenCalled();
            expect(track).toHaveBeenCalledWith({
                event: 'analytics_project.viewed',
                userId: user.userUuid,
                properties: {
                    organizationId: user.organizationUuid,
                    projectId: analyticsProject.projectUuid,
                    source: 'settings',
                },
            });
        });

        it('tracks settings before the analytics project exists', async () => {
            await service.trackView(fromSession(user), {
                source: 'settings',
                projectUuid: null,
            });
            expect(getProjectSummary).not.toHaveBeenCalled();
            expect(track).toHaveBeenCalledWith(
                expect.objectContaining({
                    properties: {
                        organizationId: user.organizationUuid,
                        projectId: null,
                        source: 'settings',
                    },
                }),
            );
        });

        it.each(['homepage', 'project'] as const)(
            'tracks %s visits with project view access',
            async (source) => {
                const account = fromSession(user);
                await service.trackView(account, {
                    source,
                    projectUuid: analyticsProject.projectUuid,
                });
                expect(assertAnalyticsProjectAccess).toHaveBeenCalledWith(
                    account,
                    analyticsProject,
                );
                expect(
                    assertAnalyticsProjectAdministration,
                ).not.toHaveBeenCalled();
                expect(track).toHaveBeenCalledWith({
                    event: 'analytics_project.viewed',
                    userId: user.userUuid,
                    properties: {
                        organizationId: user.organizationUuid,
                        projectId: analyticsProject.projectUuid,
                        source,
                    },
                });
            },
        );

        it('rejects settings visits without administration access', async () => {
            assertAnalyticsProjectAdministration.mockRejectedValue(
                new ForbiddenError(),
            );
            await expect(
                service.trackView(fromSession(user), {
                    source: 'settings',
                    projectUuid: null,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(track).not.toHaveBeenCalled();
        });

        it.each([
            { ...analyticsProject, organizationUuid: 'another-org' },
            { ...analyticsProject, provisioningSource: null },
        ])('rejects a project outside managed analytics', async (project) => {
            getProjectSummary.mockResolvedValue(project);
            await expect(
                service.trackView(fromSession(user), {
                    source: 'homepage',
                    projectUuid: project.projectUuid,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(track).not.toHaveBeenCalled();
        });

        it('rejects visits without project view access', async () => {
            await expect(
                service.trackView(
                    fromSession({
                        ...user,
                        ability: new Ability<PossibleAbilities>([]),
                    }),
                    {
                        source: 'project',
                        projectUuid: analyticsProject.projectUuid,
                    },
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(track).not.toHaveBeenCalled();
        });

        it('rejects visits without managed analytics access', async () => {
            assertAnalyticsProjectAccess.mockRejectedValue(
                new ForbiddenError(),
            );
            await expect(
                service.trackView(fromSession(user), {
                    source: 'homepage',
                    projectUuid: analyticsProject.projectUuid,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(track).not.toHaveBeenCalled();
        });

        it('rejects visits without an organization', async () => {
            await expect(
                service.trackView(fromSession(baseUser), {
                    source: 'settings',
                    projectUuid: null,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(track).not.toHaveBeenCalled();
        });

        it('does not fail a visit when tracking throws', async () => {
            track.mockImplementation(() => {
                throw new Error('Tracking unavailable');
            });
            await expect(
                service.trackView(fromSession(user), {
                    source: 'settings',
                    projectUuid: null,
                }),
            ).resolves.toBeUndefined();
        });

        it('does not track status polling as a visit', async () => {
            await service.getStatus(user);
            expect(track).not.toHaveBeenCalled();
        });
    });

    describe('automatic synchronization', () => {
        const configured = () =>
            new AnalyticsProjectService({
                ...service['dependencies'],
                lightdashConfig: {
                    ...service['dependencies'].lightdashConfig,
                    usageEvents: {
                        ...service['dependencies'].lightdashConfig.usageEvents,
                        enabled: true,
                        s3: {
                            bucket: 'test',
                            region: 'test',
                            accessKey: 'test',
                            secretKey: 'test',
                            endpoint: 'http://localhost:9000',
                        },
                    },
                },
            });

        it('queues independent jobs from the existing organization iterator', async () => {
            getOrganizations.mockImplementation(
                async function* organizations() {
                    yield { organization_uuid: 'one' };
                    yield { organization_uuid: 'two' };
                },
            );
            const before = Date.now();
            await service.reconcileContent({ organizationUuid: null });
            const after = Date.now();
            expect(scheduleAnalyticsContentSync.mock.calls).toEqual([
                [{ organizationUuid: 'one' }, expect.any(Date)],
                [{ organizationUuid: 'two' }, expect.any(Date)],
            ]);
            scheduleAnalyticsContentSync.mock.calls.forEach(([, runAt]) => {
                expect(runAt.getTime()).toBeGreaterThanOrEqual(before);
                expect(runAt.getTime()).toBeLessThan(after + syncSpreadMs);
            });
            expect(upsertDashboard).not.toHaveBeenCalled();
        });

        it('spreads nightly syncs across the window by organization', async () => {
            getOrganizations.mockImplementation(
                async function* organizations() {
                    for (let i = 0; i < 50; i += 1) {
                        yield { organization_uuid: `org-${i}` };
                    }
                },
            );
            await service.reconcileContent({ organizationUuid: null });
            const runAts = new Set(
                scheduleAnalyticsContentSync.mock.calls.map(([, runAt]) =>
                    runAt.getTime(),
                ),
            );
            expect(runAts.size).toBeGreaterThan(40);
        });

        it('gives each organization a stable offset', () => {
            const offset = getSyncOffsetMs(
                '3675b69e-8324-4110-bdca-059031aa8da3',
            );
            expect(offset).toBe(
                getSyncOffsetMs('3675b69e-8324-4110-bdca-059031aa8da3'),
            );
            expect(offset).toBeGreaterThanOrEqual(0);
            expect(offset).toBeLessThan(syncSpreadMs);
            expect(offset).not.toBe(
                getSyncOffsetMs('172a2270-000f-42be-9c68-c4752c23ae51'),
            );
        });

        it('delays an organization-scoped sync by the same offset', async () => {
            getOrganizations.mockImplementation(
                async function* organizations() {
                    yield { organization_uuid: 'one' };
                },
            );
            const before = Date.now();
            await service.reconcileContent({ organizationUuid: 'one' });
            const after = Date.now();
            const [[, runAt]] = scheduleAnalyticsContentSync.mock.calls;
            expect(runAt.getTime()).toBeGreaterThanOrEqual(
                before + getSyncOffsetMs('one'),
            );
            expect(runAt.getTime()).toBeLessThanOrEqual(
                after + getSyncOffsetMs('one'),
            );
        });

        it('skips queued reconciliation and sync when managed analytics is unavailable', async () => {
            isAnalyticsProjectEnabled.mockReturnValue(false);
            await configured().reconcileContent({ organizationUuid: null });
            await configured().syncContent({ organizationUuid: 'org' });
            expect(getOrganizations).not.toHaveBeenCalled();
            expect(scheduleAnalyticsContentSync).not.toHaveBeenCalled();
            expect(getOrganizationAdmins).not.toHaveBeenCalled();
            expect(upsertDashboard).not.toHaveBeenCalled();
        });

        it('provisions for instance setup as an active organization admin', async () => {
            const background = configured();
            const ensure = vi.spyOn(background, 'ensure').mockResolvedValue({
                projectUuid: analyticsProject.projectUuid,
                url: '/',
                created: true,
            });
            await expect(
                background.ensureForOrganization('org'),
            ).resolves.toMatchObject({ created: true });
            expect(findSessionUserAndOrgByUuid).toHaveBeenCalledWith(
                user.userUuid,
                'org',
            );
            expect(ensure).toHaveBeenCalledWith(
                expect.objectContaining({ userUuid: user.userUuid }),
            );
        });

        it('calls the existing sync method with a freshly authorized admin', async () => {
            const background = configured();
            const install = vi
                .spyOn(background, 'installSampleContent')
                .mockResolvedValue();
            await background.syncContent({ organizationUuid: 'org' });
            expect(findSessionUserAndOrgByUuid).toHaveBeenCalledWith(
                user.userUuid,
                'org',
            );
            expect(install).toHaveBeenCalledWith(
                expect.objectContaining({ userUuid: user.userUuid }),
            );
            expect(assertAnalyticsProjectAdministration).toHaveBeenCalled();
            expect(track).not.toHaveBeenCalled();
        });

        it('skips unchanged content and still detects definition-only changes', async () => {
            findDashboard.mockResolvedValue(
                analyticsContentAsCode.map(({ dashboard }) => ({
                    uuid: dashboard.slug,
                })),
            );
            await configured().syncContent({ organizationUuid: 'org' });
            expect(upsertDashboard).not.toHaveBeenCalled();
            getSnapshot.mockResolvedValue({ snapshotHash: 'old-definition' });
            await configured().syncContent({ organizationUuid: 'org' });
            expect(upsertDashboard).toHaveBeenCalledTimes(
                analyticsContentAsCode.length,
            );
            expect(saveSnapshot).toHaveBeenCalledWith(
                expect.objectContaining({
                    snapshotHash: hash,
                    appliedByUserUuid: user.userUuid,
                }),
            );
        });

        it('leaves failed sync retryable without marking the bundle complete', async () => {
            upsertChart.mockRejectedValueOnce(new Error('upload failed'));
            await expect(
                configured().syncContent({ organizationUuid: 'org' }),
            ).rejects.toThrow('upload failed');
            expect(saveSnapshot).not.toHaveBeenCalled();
            await configured().syncContent({ organizationUuid: 'org' });
            expect(saveSnapshot).toHaveBeenCalledOnce();
        });

        it('leaves the bundle out of date when retired content could not be removed, so the next sync retries', async () => {
            removeRetired.mockResolvedValueOnce({
                dashboards: [],
                charts: [],
                failed: ['lightdash-analytics-people'],
            });
            await configured().syncContent({ organizationUuid: 'org' });
            expect(upsertDashboard).toHaveBeenCalled();
            expect(saveSnapshot).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ snapshotHash: 'incomplete' }),
            );
            await configured().syncContent({ organizationUuid: 'org' });
            expect(saveSnapshot).toHaveBeenLastCalledWith(
                expect.objectContaining({ snapshotHash: hash }),
            );
        });

        describe('unchanged managed content', () => {
            const dashboardOfChart = new Map(
                analyticsContentAsCode.flatMap(({ dashboard, charts }) =>
                    charts.map(({ slug }) => [slug, dashboard.slug] as const),
                ),
            );
            const chartCount = dashboardOfChart.size;
            const installOnce = async () => {
                await configured().installSampleContent(user);
                const [[saved]] = saveSnapshot.mock.calls;
                saveSnapshot.mockClear();
                upsertChart.mockClear();
                upsertDashboard.mockClear();
                getSnapshot.mockResolvedValue({
                    snapshot: saved.snapshot,
                    snapshotHash: 'older-release',
                });
                return saved.snapshot;
            };

            beforeEach(() => {
                getChart.mockImplementation(async (slug: string) => ({
                    slug,
                    dashboardSlug: dashboardOfChart.get(slug),
                }));
                findDashboard.mockImplementation(
                    async ({ slug }: { slug: string }) => [
                        {
                            uuid: `${slug}-uuid`,
                            spaceUuid: 'existing-space',
                        },
                    ],
                );
            });

            it('records what each upload installed', async () => {
                const snapshot = await installOnce();
                expect(Object.keys(snapshot.charts)).toHaveLength(chartCount);
                expect(Object.keys(snapshot.dashboards)).toHaveLength(
                    analyticsContentAsCode.length,
                );
            });

            it('skips charts and dashboards that are unchanged since the last install', async () => {
                await installOnce();
                await configured().installSampleContent(user);
                expect(upsertChart).not.toHaveBeenCalled();
                expect(upsertDashboard).not.toHaveBeenCalled();
                expect(saveSnapshot).toHaveBeenCalledWith(
                    expect.objectContaining({ snapshotHash: hash }),
                );
            });

            it('uploads only a changed chart and its dashboard', async () => {
                const snapshot = await installOnce();
                const [{ dashboard, charts }] = analyticsContentAsCode;
                getSnapshot.mockResolvedValue({
                    snapshot: {
                        ...snapshot,
                        charts: {
                            ...snapshot.charts,
                            [charts[0].slug]: 'shipped-before',
                        },
                    },
                    snapshotHash: 'older-release',
                });
                await configured().installSampleContent(user);
                expect(
                    upsertChart.mock.calls.map(([, , slug]) => slug),
                ).toEqual([charts[0].slug]);
                expect(
                    upsertDashboard.mock.calls.map(([, , slug]) => slug),
                ).toEqual([dashboard.slug]);
            });

            it('restores deleted charts and re-verifies dashboards', async () => {
                await installOnce();
                const [{ charts }, { dashboard: unverified }] =
                    analyticsContentAsCode;
                getChart.mockImplementation(async (slug: string) => ({
                    slug,
                    dashboardSlug: dashboardOfChart.get(slug),
                    ...(slug === charts[0].slug && {
                        deletedAt: new Date(),
                    }),
                }));
                getVerifications.mockImplementation(
                    async (_type, uuids: string[]) =>
                        new Map(
                            uuids
                                .filter(
                                    (uuid) =>
                                        uuid !== `${unverified.slug}-uuid`,
                                )
                                .map((uuid) => [uuid, {}]),
                        ),
                );
                await configured().installSampleContent(user);
                expect(
                    upsertChart.mock.calls.map(([, , slug]) => slug),
                ).toEqual([charts[0].slug]);
                expect(
                    upsertDashboard.mock.calls.map(([, , slug]) => slug),
                ).toEqual([
                    analyticsContentAsCode[0].dashboard.slug,
                    unverified.slug,
                ]);
            });

            it('uploads everything when no install was recorded', async () => {
                getSnapshot.mockResolvedValue({
                    snapshot: {},
                    snapshotHash: 'older-release',
                });
                await configured().installSampleContent(user);
                expect(upsertChart).toHaveBeenCalledTimes(chartCount);
                expect(upsertDashboard).toHaveBeenCalledTimes(
                    analyticsContentAsCode.length,
                );
            });
        });

        it('provisions an Analytics agent when AI becomes available after the content was synced', async () => {
            findDashboard.mockResolvedValue(
                analyticsContentAsCode.map(({ dashboard }) => ({
                    uuid: dashboard.slug,
                })),
            );
            getIsCopilotEnabled.mockResolvedValue(true);
            createAgent.mockImplementation(async () => {
                findAllAgents.mockResolvedValue([{ name: 'Analytics agent' }]);
            });

            await configured().syncContent({ organizationUuid: 'org' });
            await configured().syncContent({ organizationUuid: 'org' });

            expect(createAgent).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ userUuid: user.userUuid }),
                expect.objectContaining({
                    name: 'Analytics agent',
                    projectUuid: analyticsProject.projectUuid,
                    enableDataAccess: true,
                    enableContentTools: false,
                    enableSqlMode: false,
                    enableComposerQueries: false,
                }),
                { autoProvisioned: true },
            );
        });

        describe('managed Adoption app', () => {
            const { projectUuid } = analyticsProject;
            const appUuid = '3306fcce-45d0-4812-96c6-c13bff22658d';
            const app = { app_id: appUuid, slug: managedAdoptionAppSlug };
            const trx = {} as Knex.Transaction;
            let appSnapshot:
                | { snapshot: object; snapshotHash: string }
                | undefined;

            beforeEach(() => {
                appSnapshot = undefined;
                dataAppsEnabledFor.mockResolvedValue(true);
                getOrCreateSpace.mockResolvedValue({
                    space: { uuid: 'default-space' },
                });
                findDashboard.mockResolvedValue(
                    analyticsContentAsCode.map(({ dashboard }) => ({
                        uuid: dashboard.slug,
                    })),
                );
                getSnapshot.mockImplementation(async (_project, type) =>
                    type === ANALYTICS_DATA_APP_SNAPSHOT_TYPE
                        ? appSnapshot
                        : { snapshotHash: hash },
                );
                saveSnapshot.mockImplementation(async (row) => {
                    if (row.contentType === ANALYTICS_DATA_APP_SNAPSHOT_TYPE)
                        appSnapshot = row;
                });
                importAppCode.mockImplementation(
                    async (_user, _project, _body, managedImport) => {
                        await managedImport?.onNewAppVersionCreated?.(
                            trx,
                            'version-uuid',
                            appUuid,
                        );
                        return {
                            appUuid,
                            version: 1,
                            action: 'create',
                            slug: managedAdoptionAppSlug,
                            warnings: [],
                        };
                    },
                );
            });

            it('installs through nightly sync and skips an existing managed build', async () => {
                const background = configured();
                await background.syncContent({ organizationUuid: 'org' });
                expect(upsertDashboard).not.toHaveBeenCalled();
                expect(importAppCode).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({ userUuid: user.userUuid }),
                    projectUuid,
                    expect.objectContaining({
                        code: expect.objectContaining({
                            manifest: expect.objectContaining({
                                slug: managedAdoptionAppSlug,
                            }),
                        }),
                        spaceUuid: 'default-space',
                    }),
                    expect.objectContaining({ expectedAppUuid: null }),
                );
                expect(saveSnapshot).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({
                        projectUuid,
                        contentType: ANALYTICS_DATA_APP_SNAPSHOT_TYPE,
                        slug: managedAdoptionAppSlug,
                        snapshot: { appUuid, version: 1 },
                    }),
                    trx,
                );
                expect(lock).toHaveBeenCalledWith('org');

                getAppIncludingDeleted.mockResolvedValue(app);
                getLatestVersion.mockResolvedValue({
                    status: 'pending',
                    version: 1,
                });
                await background.syncContent({ organizationUuid: 'org' });
                expect(importAppCode).toHaveBeenCalledOnce();

                getLatestVersion.mockResolvedValue({
                    status: 'ready',
                    version: 1,
                });
                await background.syncContent({ organizationUuid: 'org' });
                expect(importAppCode).toHaveBeenCalledOnce();
            });

            it('retries a failed managed build without moving the existing app', async () => {
                const background = configured();
                await background.syncContent({ organizationUuid: 'org' });
                getAppIncludingDeleted.mockResolvedValue(app);
                getLatestVersion.mockResolvedValue({
                    status: 'error',
                    version: 1,
                });
                importAppCode.mockResolvedValueOnce({
                    appUuid,
                    version: 2,
                    action: 'append',
                    slug: managedAdoptionAppSlug,
                    warnings: [],
                });

                await background.syncContent({ organizationUuid: 'org' });

                expect(upsertDashboard).not.toHaveBeenCalled();
                expect(getOrCreateSpace).toHaveBeenCalledOnce();
                expect(importAppCode).toHaveBeenLastCalledWith(
                    expect.objectContaining({ userUuid: user.userUuid }),
                    projectUuid,
                    expect.objectContaining({ spaceUuid: undefined }),
                    expect.objectContaining({ expectedAppUuid: appUuid }),
                );
                expect(appSnapshot?.snapshot).toEqual({ appUuid, version: 2 });
            });

            it('leaves a slug held by a custom app alone', async () => {
                hasAppSlug.mockResolvedValue(true);
                await configured().syncContent({ organizationUuid: 'org' });
                expect(hasAppSlug).toHaveBeenCalledWith(
                    projectUuid,
                    managedAdoptionAppSlug,
                );
                expect(importAppCode).not.toHaveBeenCalled();
                expect(getOrCreateSpace).not.toHaveBeenCalled();
                expect(saveSnapshot).not.toHaveBeenCalled();
            });
        });

        it.each([
            { isActive: false, isPending: false },
            { isActive: true, isPending: true },
        ])('rechecks admin eligibility: %j', async (status) => {
            findSessionUserAndOrgByUuid.mockResolvedValue({
                ...user,
                ...status,
            });
            await expect(
                configured().syncContent({ organizationUuid: 'org' }),
            ).rejects.toThrow('no longer active');
            expect(upsertDashboard).not.toHaveBeenCalled();
        });

        it('does no writes for disabled, unprovisioned or unauthorized organizations', async () => {
            isAnalyticsProjectEnabled.mockReturnValueOnce(false);
            await configured().syncContent({ organizationUuid: 'org' });
            assertAnalyticsProjectAdministration.mockRejectedValueOnce(
                new ForbiddenError('Not allowed'),
            );
            await expect(
                configured().syncContent({ organizationUuid: 'org' }),
            ).rejects.toThrow('Not allowed');
            getAllByOrganizationUuid.mockResolvedValue([]);
            await configured().syncContent({ organizationUuid: 'org' });
            expect(upsertDashboard).not.toHaveBeenCalled();
        });

        it.each([
            { admins: [] },
            { admins: [{ userUuid: 'u', isActive: true, isPending: true }] },
        ])(
            'skips quietly until an administrator has signed in: %j',
            async ({ admins }) => {
                getOrganizationAdmins.mockResolvedValue(admins);
                await expect(
                    configured().syncContent({ organizationUuid: 'org' }),
                ).resolves.toBeUndefined();
                expect(findSessionUserAndOrgByUuid).not.toHaveBeenCalled();
                expect(upsertDashboard).not.toHaveBeenCalled();
            },
        );

        it('does not provision for instance setup without an active administrator', async () => {
            getOrganizationAdmins.mockResolvedValue([]);
            await expect(
                configured().ensureForOrganization('org'),
            ).rejects.toThrow('No active organization administrator');
            expect(ensureAnalyticsProject).not.toHaveBeenCalled();
        });
    });

    describe('history backfill administration', () => {
        const storage = {
            endpoint: 'http://localhost:9000',
            bucket: 'backfill-test',
            region: 'us-east-1',
            accessKey: 'test',
            secretKey: 'test',
        };
        const configuredService = () =>
            new AnalyticsProjectService({
                ...service['dependencies'],
                lightdashConfig: {
                    ...service['dependencies'].lightdashConfig,
                    usageEvents: {
                        ...service['dependencies'].lightdashConfig.usageEvents,
                        enabled: true,
                        s3: storage,
                    },
                },
            });
        const created = {
            projectUuid: analyticsProject.projectUuid,
            url: `/projects/${analyticsProject.projectUuid}/tables`,
            created: true,
        };

        it('queues retained history for a newly provisioned project after authorized content installation', async () => {
            ensureAnalyticsProject.mockResolvedValue(created);
            await expect(configuredService().ensure(user)).resolves.toEqual(
                created,
            );
            expect(ensureAnalyticsProject).toHaveBeenCalledExactlyOnceWith(
                user,
            );
            expect(
                assertAnalyticsProjectAdministration,
            ).toHaveBeenCalledExactlyOnceWith(user);
            expect(lock).toHaveBeenCalledWith(user.organizationUuid);
            expect(
                scheduleUsageHistoryBackfill,
            ).toHaveBeenCalledExactlyOnceWith({
                organizationUuid: user.organizationUuid,
                projectUuid: created.projectUuid,
                userUuid: user.userUuid,
            });
            const scheduledAt =
                scheduleUsageHistoryBackfill.mock.invocationCallOrder[0];
            expect(
                ensureAnalyticsProject.mock.invocationCallOrder[0],
            ).toBeLessThan(scheduledAt);
            expect(
                assertAnalyticsProjectAdministration.mock
                    .invocationCallOrder[0],
            ).toBeLessThan(scheduledAt);
            expect(upsertDashboard).toHaveBeenCalledTimes(
                analyticsContentAsCode.length,
            );
            expect(
                upsertDashboard.mock.invocationCallOrder.at(-1),
            ).toBeLessThan(scheduledAt);
        });

        it('does not automatically backfill an existing project during content synchronization', async () => {
            const existing = { ...created, created: false };
            ensureAnalyticsProject.mockResolvedValue(existing);
            await expect(configuredService().ensure(user)).resolves.toEqual(
                existing,
            );
            expect(upsertDashboard).toHaveBeenCalled();
            expect(scheduleUsageHistoryBackfill).not.toHaveBeenCalled();
        });

        it('preserves successful project creation when automatic history scheduling fails', async () => {
            ensureAnalyticsProject.mockResolvedValue(created);
            scheduleUsageHistoryBackfill.mockRejectedValue(
                new Error('queue unavailable'),
            );
            await expect(configuredService().ensure(user)).resolves.toEqual(
                created,
            );
            expect(scheduleUsageHistoryBackfill).toHaveBeenCalledOnce();
            expect(upsertDashboard).toHaveBeenCalledTimes(
                analyticsContentAsCode.length,
            );
            expect(deleteProject).not.toHaveBeenCalled();
        });

        it.each([
            { enabled: false, s3: storage },
            { enabled: true, s3: null },
        ])(
            'does not schedule automatically when usage storage is unavailable: %j',
            async (configuration) => {
                ensureAnalyticsProject.mockResolvedValue(created);
                const configured = new AnalyticsProjectService({
                    ...service['dependencies'],
                    lightdashConfig: {
                        ...service['dependencies'].lightdashConfig,
                        usageEvents: {
                            ...service['dependencies'].lightdashConfig
                                .usageEvents,
                            ...configuration,
                        },
                    },
                });
                await expect(configured.ensure(user)).resolves.toEqual(created);
                expect(scheduleUsageHistoryBackfill).not.toHaveBeenCalled();
            },
        );

        it('uses current org administration authorization for reads and writes', async () => {
            assertAnalyticsProjectAdministration.mockRejectedValue(
                new ForbiddenError('denied'),
            );
            await expect(
                configuredService().getBackfillStatus(user),
            ).rejects.toThrow('denied');
            await expect(configuredService().backfill(user)).rejects.toThrow(
                'denied',
            );
            expect(getUsageHistoryBackfillJob).not.toHaveBeenCalled();
            expect(scheduleUsageHistoryBackfill).not.toHaveBeenCalled();
        });

        it('requires an org-owned Analytics project and configured event storage', async () => {
            await expect(service.backfill(user)).rejects.toThrow(ConflictError);
            getAllByOrganizationUuid.mockResolvedValue([defaultProject]);
            await expect(configuredService().backfill(user)).rejects.toThrow(
                NotFoundError,
            );
            expect(scheduleUsageHistoryBackfill).not.toHaveBeenCalled();
        });

        it('shows a running job without performing another coverage scan', async () => {
            getUsageHistoryBackfillJob.mockResolvedValue({
                running: true,
                failed: false,
            });
            await expect(
                configuredService().getBackfillStatus(user),
            ).resolves.toMatchObject({ running: true, completed: false });
            expect(getUsageHistoryBackfillJob).toHaveBeenCalledWith(
                user.organizationUuid,
            );
        });

        it('checks only the completion signal on every page visit', async () => {
            getUsageHistoryBackfillJob.mockResolvedValue({
                running: false,
                failed: false,
            });
            const complete = vi
                .spyOn(UsageHistoryBackfill.prototype, 'isComplete')
                .mockResolvedValueOnce(false)
                .mockResolvedValue(true);
            const configured = configuredService();
            await expect(
                configured.getBackfillStatus(user),
            ).resolves.toMatchObject({ completed: false });
            await expect(
                configured.getBackfillStatus(user),
            ).resolves.toMatchObject({ completed: true });
            expect(complete).toHaveBeenCalledTimes(2);
            expect(complete).toHaveBeenCalledWith(user.organizationUuid);
        });

        it('keeps failed runs retryable without a coverage scan or trusting an older marker', async () => {
            getUsageHistoryBackfillJob.mockResolvedValue({
                running: false,
                failed: true,
            });
            const complete = vi.spyOn(
                UsageHistoryBackfill.prototype,
                'isComplete',
            );
            await expect(
                configuredService().getBackfillStatus(user),
            ).resolves.toMatchObject({
                completed: false,
                error: 'The previous backfill failed. You can retry safely.',
            });
            expect(complete).not.toHaveBeenCalled();
        });

        it('enqueues only the authenticated org and allows safe direct reruns', async () => {
            await configuredService().backfill(user);
            await configuredService().backfill(user);
            expect(scheduleUsageHistoryBackfill).toHaveBeenCalledTimes(2);
            expect(scheduleUsageHistoryBackfill).toHaveBeenLastCalledWith({
                organizationUuid: user.organizationUuid,
                userUuid: user.userUuid,
                projectUuid: '',
                schedulerUuid: undefined,
            });
            expect(saveExploresToCache).toHaveBeenCalledWith(
                analyticsProject.projectUuid,
                analyticsExplores.createAnalyticsExplores(),
                true,
            );
            expect(
                saveExploresToCache.mock.invocationCallOrder[0],
            ).toBeLessThan(
                scheduleUsageHistoryBackfill.mock.invocationCallOrder[0],
            );
            expect(upsertChart).not.toHaveBeenCalled();
            expect(upsertDashboard).not.toHaveBeenCalled();
        });

        it('does not queue a backfill when refreshing the models fails', async () => {
            saveExploresToCache.mockRejectedValueOnce(
                new Error('cache failed'),
            );
            await expect(configuredService().backfill(user)).rejects.toThrow(
                'cache failed',
            );
            expect(scheduleUsageHistoryBackfill).not.toHaveBeenCalled();
        });

        it('does not mistake unavailable storage for completed or missing history', async () => {
            getUsageHistoryBackfillJob.mockResolvedValue({
                running: false,
                failed: false,
            });
            vi.spyOn(
                UsageHistoryBackfill.prototype,
                'isComplete',
            ).mockRejectedValue(
                new Error('Unable to check analytics backfill status'),
            );
            await expect(
                configuredService().getBackfillStatus(user),
            ).rejects.toThrow('Unable to check analytics backfill status');
        });
    });

    it('returns only safe metadata for the org-owned analytics project, including its actual slug', async () => {
        findDashboard.mockResolvedValue(
            analyticsContentAsCode.map(({ dashboard }) => ({
                slug: dashboard.slug,
            })),
        );
        const result = await service.getStatus(user);
        expect(assertAnalyticsProjectAdministration).toHaveBeenCalledWith(user);
        expect(getAllByOrganizationUuid).toHaveBeenCalledWith(
            user.organizationUuid,
        );
        expect(result).toEqual({
            project: {
                projectUuid: analyticsProject.projectUuid,
                name: analyticsProject.name,
                slug: 'lightdash-analytics-1',
                url: '/projects/lightdash-analytics-1/tables',
                createdAt: '2026-09-10T00:00:00.000Z',
                hasContentUpdates: false,
                processing: null,
            },
        });
        expect(ensureAnalyticsProject).not.toHaveBeenCalled();
        expect(findProcessingStatus).toHaveBeenCalledWith(
            user.organizationUuid,
        );
        expect(getAnalyticsModelCounts).toHaveBeenCalledExactlyOnceWith(
            analyticsProject.projectUuid,
            analyticsExplores.analyticsExploreNames,
        );
        expect(findDashboard).toHaveBeenCalledExactlyOnceWith({
            projectUuid: analyticsProject.projectUuid,
            slugs: analyticsContentAsCode.map(
                ({ dashboard }) => dashboard.slug,
            ),
        });
        expect(saveExploresToCache).not.toHaveBeenCalled();
        expect(upsertDashboard).not.toHaveBeenCalled();
        expect(findCharts).toHaveBeenCalledExactlyOnceWith({
            projectUuid: analyticsProject.projectUuid,
            slugs: analyticsContentAsCode.flatMap(({ charts }) =>
                charts.map(({ slug }) => slug),
            ),
        });
    });

    it('flags missing models even when all managed dashboards exist', async () => {
        getAnalyticsModelCounts.mockResolvedValue(modelCounts.slice(1));
        findDashboard.mockResolvedValue(
            analyticsContentAsCode.map(({ dashboard }) => ({
                slug: dashboard.slug,
            })),
        );
        expect((await service.getStatus(user)).project?.hasContentUpdates).toBe(
            true,
        );
    });

    it('flags missing dashboards even when all models exist', async () => {
        findDashboard.mockResolvedValue([]);
        expect((await service.getStatus(user)).project?.hasContentUpdates).toBe(
            true,
        );
    });

    it('offers sync when a built-in dashboard has not yet been verified', async () => {
        findDashboard.mockResolvedValue(
            analyticsContentAsCode.map(({ dashboard }) => ({
                uuid: dashboard.slug,
                slug: dashboard.slug,
            })),
        );
        getVerifications.mockResolvedValue(new Map());
        expect((await service.getStatus(user)).project?.hasContentUpdates).toBe(
            true,
        );
        expect(getVerifications).toHaveBeenCalledWith(
            ContentType.DASHBOARD,
            analyticsContentAsCode.map(({ dashboard }) => dashboard.slug),
        );
    });

    it('flags new charts in an existing dashboard when models and dashboards are current', async () => {
        findDashboard.mockResolvedValue(
            analyticsContentAsCode.map(({ dashboard }) => ({
                slug: dashboard.slug,
            })),
        );
        findCharts.mockResolvedValue(
            analyticsContentAsCode.flatMap(({ charts }) =>
                charts
                    .filter(({ tableName }) => tableName !== 'semantic_usage')
                    .map(({ slug }) => ({ slug })),
            ),
        );
        expect((await service.getStatus(user)).project?.hasContentUpdates).toBe(
            true,
        );
        expect(upsertChart).not.toHaveBeenCalled();
        expect(upsertDashboard).not.toHaveBeenCalled();
    });

    it('ignores custom models when managed counts match', async () => {
        getAnalyticsModelCounts.mockResolvedValue([
            ...modelCounts,
            { name: 'custom_model', fields: 1, hiddenJoins: 0 },
        ]);
        findDashboard.mockResolvedValue(
            analyticsContentAsCode.map(({ dashboard }) => ({
                slug: dashboard.slug,
            })),
        );
        expect((await service.getStatus(user)).project?.hasContentUpdates).toBe(
            false,
        );
    });

    it.each(['fields', 'hiddenJoins'] as const)(
        'flags changed %s counts without new models or dashboards',
        async (key) => {
            findDashboard.mockResolvedValue(
                analyticsContentAsCode.map(({ dashboard }) => ({
                    slug: dashboard.slug,
                })),
            );
            getAnalyticsModelCounts.mockResolvedValue(
                modelCounts.map((model, index) =>
                    index === 0 ? { ...model, [key]: model[key] + 1 } : model,
                ),
            );
            expect(
                (await service.getStatus(user)).project?.hasContentUpdates,
            ).toBe(true);
            expect(saveExploresToCache).not.toHaveBeenCalled();
        },
    );

    it('checks authorization before reading content counts', async () => {
        assertAnalyticsProjectAdministration.mockRejectedValue(
            new ForbiddenError('Not allowed'),
        );
        await expect(service.getStatus(user)).rejects.toThrow('Not allowed');
        expect(getAnalyticsModelCounts).not.toHaveBeenCalled();
        expect(findDashboard).not.toHaveBeenCalled();
        expect(findCharts).not.toHaveBeenCalled();
        expect(findProcessingStatus).not.toHaveBeenCalled();
    });

    it('returns processing status only for the authorized organization', async () => {
        const processing = {
            status: 'partial',
            startedAt: '2026-10-30T00:30:00.000Z',
            finishedAt: '2026-10-30T00:42:00.000Z',
            lastSuccessfulAt: '2026-10-29T00:42:00.000Z',
            stats: {
                partitionsDiscovered: 2,
                partitionsCompacted: 2,
                partitionsFailed: 0,
                rawObjectsDeleted: 3,
                dimensionsFailed: 1,
                userPartitionsFailed: 0,
                userPartitionsDeferred: 0,
                limitReached: false,
            },
        };
        findProcessingStatus.mockResolvedValue(processing);
        expect((await service.getStatus(user)).project?.processing).toEqual(
            processing,
        );
        expect(findProcessingStatus).toHaveBeenCalledExactlyOnceWith(
            user.organizationUuid,
        );
    });

    it('returns null without provisioning when no analytics project exists', async () => {
        getAllByOrganizationUuid.mockResolvedValue([defaultProject]);
        await expect(service.getStatus(user)).resolves.toEqual({
            project: null,
        });
        expect(getAnalyticsModelCounts).not.toHaveBeenCalled();
        expect(findDashboard).not.toHaveBeenCalled();
        expect(findCharts).not.toHaveBeenCalled();
        expect(ensureAnalyticsProject).not.toHaveBeenCalled();
    });

    it('preserves create-or-get behavior by delegating to the guarded provisioner', async () => {
        const result = {
            projectUuid: 'analytics-project',
            url: '/projects/lightdash-analytics-1/tables',
            created: false,
        };
        ensureAnalyticsProject.mockResolvedValue(result);
        await expect(service.ensure(user)).resolves.toEqual(result);
        expect(ensureAnalyticsProject).toHaveBeenCalledWith(user);
        expect(upsertDashboard).toHaveBeenCalledTimes(
            analyticsContentAsCode.length,
        );
    });

    it('installs sample content only in the current organization analytics project', async () => {
        await service.installSampleContent(user);
        expect(lock).toHaveBeenCalledWith(user.organizationUuid);
        expect(createAgent).not.toHaveBeenCalled();
        expect(createPublishedDefaultIfAbsent).toHaveBeenCalledExactlyOnceWith({
            projectUuid: analyticsProject.projectUuid,
            ...analyticsHomepage,
            userUuid: user.userUuid,
        });
        expect(
            createPublishedDefaultIfAbsent.mock.invocationCallOrder[0],
        ).toBeLessThan(saveSnapshot.mock.invocationCallOrder[0]);
        for (const { dashboard, charts } of analyticsContentAsCode) {
            const options = {
                spaceNames: {
                    [dashboard.spaceSlug]: analyticsDefaultSpace.name,
                },
                publicSpaceCreate: true,
                force: true,
                syncEnabled: false,
            };
            for (const chart of charts) {
                expect(upsertChart).toHaveBeenCalledWith(
                    user,
                    'analytics-project',
                    chart.slug,
                    chart,
                    options,
                );
            }
            expect(upsertDashboard).toHaveBeenCalledWith(
                user,
                'analytics-project',
                dashboard.slug,
                dashboard,
                options,
            );
        }
    });

    describe('library chart types', () => {
        const { slug } = analyticsContentAsCode[0].charts[0];
        const original = analyticsContentAsCode[0].charts[0];
        const upsertedFor = () =>
            upsertChart.mock.calls.find(
                ([, , chartSlug]) => chartSlug === slug,
            );

        beforeEach(() => {
            mockedBindings.set(slug, {
                slug: 'heatmap',
                minVersion: '1.0.0',
                fieldMapping: {},
                optionValues: {},
                query: null,
            });
        });

        const heatmapType = {
            appSlug: 'heatmap',
            vizSchema: { fields: [], configOptions: [], colorPalette: null },
            registryVersion: '1.0.0',
        };

        it('uploads a bound chart as a library chart when its type is usable', async () => {
            ensureRegistryChartTypes.mockResolvedValue(
                new Map([['heatmap', heatmapType]]),
            );
            await service.installSampleContent(user);
            expect(ensureRegistryChartTypes).toHaveBeenCalledExactlyOnceWith(
                user,
                'analytics-project',
                [{ slug: 'heatmap', minVersion: '1.0.0' }],
            );
            expect(upsertedFor()?.[3].chartConfig.type).toBe(
                ChartType.DATA_APP_VIZ,
            );
        });

        it('requires the highest minVersion when bindings share a chart type', async () => {
            const { slug: otherSlug } = analyticsContentAsCode[0].charts[1];
            mockedBindings.set(otherSlug, {
                slug: 'heatmap',
                minVersion: '1.2.0',
                fieldMapping: {},
                optionValues: {},
                query: null,
            });
            await service.installSampleContent(user);
            expect(ensureRegistryChartTypes).toHaveBeenCalledExactlyOnceWith(
                user,
                'analytics-project',
                [{ slug: 'heatmap', minVersion: '1.2.0' }],
            );
        });

        it('uploads each chart as a library chart only when the installed version meets its binding', async () => {
            const newer = analyticsContentAsCode[0].charts[1];
            mockedBindings.set(slug, {
                slug: 'heatmap',
                minVersion: '0.6.0',
                fieldMapping: {},
                optionValues: {},
                query: null,
            });
            mockedBindings.set(newer.slug, {
                slug: 'heatmap',
                minVersion: '0.7.0',
                fieldMapping: {},
                optionValues: {},
                query: null,
            });
            ensureRegistryChartTypes.mockResolvedValue(
                new Map([
                    ['heatmap', { ...heatmapType, registryVersion: '0.6.0' }],
                ]),
            );
            const info = vi.spyOn(
                (service as unknown as { logger: { info: () => void } }).logger,
                'info',
            );
            await expect(
                service.installSampleContent(user),
            ).resolves.toBeUndefined();
            expect(upsertedFor()?.[3].chartConfig.type).toBe(
                ChartType.DATA_APP_VIZ,
            );
            expect(
                upsertChart.mock.calls.find(
                    ([, , chartSlug]) => chartSlug === newer.slug,
                )?.[3],
            ).toEqual({ ...newer, spaceSlug: expect.any(String) });
            expect(info).toHaveBeenCalledWith(
                'Analytics chart needs a newer library chart type version',
                expect.objectContaining({
                    chartSlug: newer.slug,
                    typeSlug: 'heatmap',
                    errors: ['needs 0.7.0, installed 0.6.0'],
                }),
            );
            expect(saveSnapshot).toHaveBeenCalled();
        });

        it('uploads the fallback chart when the type is not usable', async () => {
            await service.installSampleContent(user);
            expect(upsertedFor()?.[3]).toEqual({
                ...original,
                spaceSlug: expect.any(String),
            });
        });

        it('uploads fallback charts and completes when ensuring types throws', async () => {
            ensureRegistryChartTypes.mockRejectedValue(new Error('boom'));
            await expect(
                service.installSampleContent(user),
            ).resolves.toBeUndefined();
            expect(upsertedFor()?.[3]).toEqual({
                ...original,
                spaceSlug: expect.any(String),
            });
            expect(upsertChart).toHaveBeenCalledTimes(
                analyticsContentAsCode.flatMap(({ charts }) => charts).length,
            );
            expect(saveSnapshot).toHaveBeenCalled();
        });

        it('uploads the fallback chart and completes when the binding does not fit the installed type', async () => {
            mockedBindings.set(slug, {
                slug: 'heatmap',
                minVersion: '1.0.0',
                fieldMapping: { size: 'unknown_field' },
                optionValues: {},
                query: null,
            });
            ensureRegistryChartTypes.mockResolvedValue(
                new Map([['heatmap', heatmapType]]),
            );
            const warn = vi.spyOn(
                (service as unknown as { logger: { warn: () => void } }).logger,
                'warn',
            );
            await expect(
                service.installSampleContent(user),
            ).resolves.toBeUndefined();
            expect(upsertedFor()?.[3]).toEqual({
                ...original,
                spaceSlug: expect.any(String),
            });
            expect(warn).toHaveBeenCalledWith(
                'Analytics chart does not fit its library chart type',
                expect.objectContaining({
                    chartSlug: slug,
                    typeSlug: 'heatmap',
                    errors: expect.arrayContaining([
                        expect.stringMatching(/Unknown field slots/),
                    ]),
                }),
            );
            expect(saveSnapshot).toHaveBeenCalled();
        });

        it('uploads the fallback chart when the chart type disappears before upload', async () => {
            ensureRegistryChartTypes.mockResolvedValue(
                new Map([['heatmap', heatmapType]]),
            );
            upsertChart.mockImplementation(
                async (_user, _project, chartSlug, chartAsCode) => {
                    if (
                        chartSlug === slug &&
                        chartAsCode.chartConfig.type === ChartType.DATA_APP_VIZ
                    ) {
                        throw new NotFoundError(
                            'Custom chart type "heatmap" was not found in this project.',
                        );
                    }
                    return undefined;
                },
            );
            const warn = vi.spyOn(
                (service as unknown as { logger: { warn: () => void } }).logger,
                'warn',
            );
            await expect(
                service.installSampleContent(user),
            ).resolves.toBeUndefined();
            const uploads = upsertChart.mock.calls.filter(
                ([, , chartSlug]) => chartSlug === slug,
            );
            expect(uploads).toHaveLength(2);
            expect(uploads[1][3]).toEqual({
                ...original,
                spaceSlug: expect.any(String),
            });
            expect(warn).toHaveBeenCalledWith(
                'Analytics chart type unavailable at upload, using the plain chart',
                expect.objectContaining({ chartSlug: slug }),
            );
            expect(saveSnapshot).toHaveBeenCalled();
        });

        it('still fails sync when uploading a plain chart throws', async () => {
            upsertChart.mockRejectedValue(new NotFoundError('missing space'));
            await expect(service.installSampleContent(user)).rejects.toThrow(
                'missing space',
            );
            expect(saveSnapshot).not.toHaveBeenCalled();
        });

        it('ensures types before uploading any chart', async () => {
            await service.installSampleContent(user);
            expect(
                ensureRegistryChartTypes.mock.invocationCallOrder[0],
            ).toBeLessThan(upsertChart.mock.invocationCallOrder[0]);
        });
    });

    describe('color palette', () => {
        const inherited = {
            colors: ['#000000'],
            darkColors: null,
            paletteUuid: 'org-palette',
            paletteName: 'Brand',
            source: {
                type: 'organization',
                uuid: user.organizationUuid,
                name: user.organizationName,
            },
        };

        it('creates the palette when missing and gives it to the analytics project', async () => {
            getColorPalettes.mockResolvedValue([]);
            createColorPalette.mockResolvedValue(managedPalette);
            resolveColorPalette.mockResolvedValue(inherited);
            await service.installSampleContent(user);
            expect(createColorPalette).toHaveBeenCalledExactlyOnceWith(
                user.organizationUuid,
                analyticsColorPalette,
            );
            expect(updateColorPalette).not.toHaveBeenCalled();
            expect(resolveColorPalette).toHaveBeenCalledExactlyOnceWith({
                projectUuid: analyticsProject.projectUuid,
            });
            expect(updateProjectColorPalette).toHaveBeenCalledExactlyOnceWith(
                analyticsProject.projectUuid,
                managedPalette.colorPaletteUuid,
            );
            expect(
                updateProjectColorPalette.mock.invocationCallOrder[0],
            ).toBeLessThan(upsertChart.mock.invocationCallOrder[0]);
        });

        it('ships a light and dark colour for each of the 20 palette slots', () => {
            const hex = /^#[0-9A-F]{6}$/;
            for (const colors of [
                analyticsColorPalette.colors,
                analyticsColorPalette.darkColors,
            ]) {
                expect(colors).toHaveLength(20);
                expect(new Set(colors).size).toBe(20);
                expect(colors.every((color) => hex.test(color))).toBe(true);
            }
        });

        it.each([
            { colors: ['#000000'] },
            { darkColors: null },
            { darkColors: ['#000000'] },
        ])('restores the bundled colours after drift: %j', async (drift) => {
            getColorPalettes.mockResolvedValue([
                { ...managedPalette, ...drift },
            ]);
            await service.installSampleContent(user);
            expect(createColorPalette).not.toHaveBeenCalled();
            expect(updateColorPalette).toHaveBeenCalledExactlyOnceWith(
                user.organizationUuid,
                managedPalette.colorPaletteUuid,
                {
                    uuid: managedPalette.colorPaletteUuid,
                    colors: analyticsColorPalette.colors,
                    darkColors: analyticsColorPalette.darkColors,
                },
            );
            expect(updateProjectColorPalette).not.toHaveBeenCalled();
        });

        it('changes nothing when the palette is current and already assigned', async () => {
            await service.installSampleContent(user);
            await service.installSampleContent(user);
            expect(createColorPalette).not.toHaveBeenCalled();
            expect(updateColorPalette).not.toHaveBeenCalled();
            expect(updateProjectColorPalette).not.toHaveBeenCalled();
        });

        it('keeps another palette an admin chose for the analytics project', async () => {
            resolveColorPalette.mockResolvedValue({
                ...inherited,
                paletteUuid: 'admin-choice',
                source: {
                    type: 'project',
                    uuid: analyticsProject.projectUuid,
                    name: analyticsProject.name,
                },
            });
            await service.installSampleContent(user);
            expect(updateProjectColorPalette).not.toHaveBeenCalled();
        });

        it('leaves the project alone under an instance-wide palette override', async () => {
            resolveColorPalette.mockResolvedValue({
                ...inherited,
                paletteUuid: null,
                paletteName: null,
                source: { type: 'config' },
            });
            await service.installSampleContent(user);
            expect(updateProjectColorPalette).not.toHaveBeenCalled();
        });

        it.each([
            ['reading palettes', getColorPalettes],
            ['creating the palette', createColorPalette],
            ['assigning the palette', updateProjectColorPalette],
        ])('still syncs content when %s fails', async (_step, failing) => {
            getColorPalettes.mockResolvedValue([]);
            createColorPalette.mockResolvedValue(managedPalette);
            resolveColorPalette.mockResolvedValue(inherited);
            failing.mockRejectedValue(new Error('palette unavailable'));
            await expect(
                service.installSampleContent(user),
            ).resolves.toBeUndefined();
            expect(upsertChart).toHaveBeenCalled();
            expect(saveSnapshot).toHaveBeenCalled();
        });
    });

    it('keeps existing dashboards and their charts in their current space on sync', async () => {
        getSpace.mockResolvedValue({
            uuid: 'existing-space',
            path: 'restricted.existing_dashboards',
            name: 'Existing dashboards',
            inheritParentPermissions: false,
        });
        await service.installSampleContent(user);
        expect(getSpace).toHaveBeenCalledWith('existing-space');
        for (const [, , , content] of [
            ...upsertChart.mock.calls,
            ...upsertDashboard.mock.calls,
        ]) {
            expect(content.spaceSlug).toBe('restricted/existing-dashboards');
        }
        for (const [, , , content] of upsertDashboard.mock.calls) {
            expect(content.verified).toBe(true);
        }
    });

    it('fails rather than moving existing content when its space path is ambiguous', async () => {
        findSpaces.mockResolvedValue([
            { uuid: 'other-space' },
            { uuid: 'existing-space' },
        ]);
        await expect(service.installSampleContent(user)).rejects.toThrow(
            ConflictError,
        );
        expect(upsertDashboard).not.toHaveBeenCalled();
        expect(upsertChart).not.toHaveBeenCalled();
    });

    it('restores a deleted dashboard in its existing restricted space', async () => {
        findDashboard.mockResolvedValue([]);
        getDashboard.mockResolvedValue({ spaceUuid: 'existing-space' });
        getSpace.mockResolvedValue({
            uuid: 'existing-space',
            path: 'restricted.existing_dashboards',
            name: 'Existing dashboards',
            inheritParentPermissions: false,
        });
        await service.installSampleContent(user);
        expect(getDashboard).toHaveBeenCalledWith(
            analyticsContentAsCode[0].dashboard.slug,
            { projectUuid: 'analytics-project', deleted: true },
        );
        expect(upsertDashboard.mock.calls[0][3]).toMatchObject({
            spaceSlug: 'restricted/existing-dashboards',
            verified: false,
        });
        expect(upsertDashboard.mock.calls[1][3]).toMatchObject({
            spaceSlug: 'restricted/existing-dashboards',
            verified: true,
        });
    });

    it('refreshes all system explores under the org lock before uploading any content', async () => {
        await service.installSampleContent(user);
        expect(saveExploresToCache).toHaveBeenCalledExactlyOnceWith(
            analyticsProject.projectUuid,
            analyticsExplores.createAnalyticsExplores(),
            true,
        );
        const explores = saveExploresToCache.mock.calls[0][1];
        expect(explores.map(({ name }: { name: string }) => name)).toEqual(
            expect.arrayContaining([
                'ai_usage',
                'query_events',
                'data_app_events',
                'export_events',
            ]),
        );
        expect(lock.mock.invocationCallOrder[0]).toBeLessThan(
            saveExploresToCache.mock.invocationCallOrder[0],
        );
        expect(saveExploresToCache.mock.invocationCallOrder[0]).toBeLessThan(
            upsertChart.mock.invocationCallOrder[0],
        );
        expect(saveExploresToCache.mock.invocationCallOrder[0]).toBeLessThan(
            upsertDashboard.mock.invocationCallOrder[0],
        );
        expect(deleteProject).not.toHaveBeenCalled();
        expect(ensureAnalyticsProject).not.toHaveBeenCalled();
    });

    it('does not upload content if model compilation fails', async () => {
        vi.spyOn(
            analyticsExplores,
            'createAnalyticsExplores',
        ).mockImplementationOnce(() => {
            throw new Error('compile failed');
        });
        await expect(service.installSampleContent(user)).rejects.toThrow(
            'compile failed',
        );
        expect(saveExploresToCache).not.toHaveBeenCalled();
        expect(upsertChart).not.toHaveBeenCalled();
        expect(upsertDashboard).not.toHaveBeenCalled();
    });

    it('does not upload content if saving models fails, and allows retrying', async () => {
        saveExploresToCache.mockRejectedValueOnce(new Error('save failed'));
        await expect(service.installSampleContent(user)).rejects.toThrow(
            'save failed',
        );
        expect(upsertChart).not.toHaveBeenCalled();
        expect(upsertDashboard).not.toHaveBeenCalled();
        await service.installSampleContent(user);
        expect(saveExploresToCache).toHaveBeenCalledTimes(2);
        expect(upsertDashboard).toHaveBeenCalledTimes(
            analyticsContentAsCode.length,
        );
    });

    it('does not install into an ordinary project when analytics has not been provisioned', async () => {
        getAllByOrganizationUuid.mockResolvedValue([defaultProject]);
        await expect(service.installSampleContent(user)).rejects.toThrow(
            NotFoundError,
        );
        expect(upsertChart).not.toHaveBeenCalled();
        expect(upsertDashboard).not.toHaveBeenCalled();
        expect(saveExploresToCache).not.toHaveBeenCalled();
    });

    it.each(['getStatus', 'delete', 'installSampleContent'] as const)(
        'rejects %s before reads or writes when the existing feature/admin guard denies access',
        async (operation) => {
            assertAnalyticsProjectAdministration.mockRejectedValue(
                new ForbiddenError('disabled'),
            );
            const operations = {
                getStatus: () => service.getStatus(user),
                installSampleContent: () => service.installSampleContent(user),
                delete: () =>
                    service.delete(user, analyticsProject.projectUuid),
            };
            await expect(operations[operation]()).rejects.toThrow(
                ForbiddenError,
            );
            expect(getAllByOrganizationUuid).not.toHaveBeenCalled();
            expect(lock).not.toHaveBeenCalled();
            expect(saveExploresToCache).not.toHaveBeenCalled();
            expect(deleteProject).not.toHaveBeenCalled();
            expect(upsertChart).not.toHaveBeenCalled();
            expect(upsertDashboard).not.toHaveBeenCalled();
        },
    );

    it('uploads every chart before resolving its dashboard layout', async () => {
        const operations: string[] = [];
        upsertChart.mockImplementation(async (_user, _project, slug) => {
            operations.push(slug);
        });
        upsertDashboard.mockImplementation(async (_user, _project, slug) => {
            operations.push(slug);
        });
        await service.installSampleContent(user);
        expect(operations).toEqual(
            analyticsContentAsCode.flatMap(({ dashboard, charts }) => [
                ...charts.map(({ slug }) => slug),
                dashboard.slug,
            ]),
        );
    });

    it('creates or restores a missing dashboard before uploading its charts', async () => {
        findDashboard.mockResolvedValue([]);
        await service.installSampleContent(user);
        const { dashboard } = analyticsContentAsCode[0];
        expect(findDashboard).toHaveBeenCalledWith({
            projectUuid: 'analytics-project',
            slug: dashboard.slug,
        });
        expect(upsertDashboard.mock.calls[0][3]).toEqual({
            ...dashboard,
            verified: false,
            tiles: [],
            filters: { dimensions: [], metrics: [], tableCalculations: [] },
        });
        for (const [, , , content] of upsertDashboard.mock.calls) {
            if (content.tiles.length === 0)
                expect(content.filters?.dimensions).toEqual([]);
        }
        expect(upsertDashboard.mock.invocationCallOrder[0]).toBeLessThan(
            upsertChart.mock.invocationCallOrder[0],
        );
        expect(upsertDashboard.mock.calls[1][3]).toEqual(dashboard);
        expect(getSpace).not.toHaveBeenCalled();
    });

    it('does not verify an empty new dashboard when its chart upload fails', async () => {
        findDashboard.mockResolvedValue([]);
        upsertChart.mockRejectedValueOnce(new Error('upload failed'));
        await expect(service.installSampleContent(user)).rejects.toThrow(
            'upload failed',
        );
        expect(upsertDashboard).toHaveBeenCalledTimes(1);
        expect(upsertDashboard.mock.calls[0][3].verified).toBe(false);
    });

    it('retries the same slug targets after a partial upload failure', async () => {
        upsertChart.mockRejectedValueOnce(new Error('upload failed'));
        await expect(service.installSampleContent(user)).rejects.toThrow(
            'upload failed',
        );
        expect(upsertDashboard).not.toHaveBeenCalled();
        await service.installSampleContent(user);
        expect(upsertChart.mock.calls[0]).toEqual(upsertChart.mock.calls[1]);
        expect(upsertDashboard).toHaveBeenCalledTimes(
            analyticsContentAsCode.length,
        );
    });

    it.each([
        {
            slug: 'different-canonical-slug',
            dashboardSlug: 'lightdash-analytics-overview',
        },
        {
            slug: 'lightdash-analytics-overview-agent-requests-trend',
            dashboardSlug: 'custom-dashboard',
        },
        {
            slug: 'lightdash-analytics-overview-agent-requests-trend',
            dashboardSlug: null,
        },
    ])(
        'rejects a renamed or moved chart before writing any content: %j',
        async (existing) => {
            getChart.mockResolvedValueOnce(existing);
            await expect(service.installSampleContent(user)).rejects.toThrow(
                ConflictError,
            );
            expect(upsertChart).not.toHaveBeenCalled();
            expect(upsertDashboard).not.toHaveBeenCalled();
            expect(getChart).toHaveBeenCalledWith(
                'lightdash-analytics-overview-agent-requests-trend',
                undefined,
                {
                    projectUuid: 'analytics-project',
                    deleted: 'any',
                },
            );
        },
    );

    it('propagates lookup errors instead of treating them as missing content', async () => {
        getChart.mockRejectedValueOnce(new Error('database unavailable'));
        await expect(service.installSampleContent(user)).rejects.toThrow(
            'database unavailable',
        );
        expect(upsertDashboard).not.toHaveBeenCalled();
        expect(upsertChart).not.toHaveBeenCalled();
    });

    it('uses identical project-scoped slugs on repeated syncs', async () => {
        await service.installSampleContent(user);
        const firstCharts = [...upsertChart.mock.calls];
        const firstDashboards = [...upsertDashboard.mock.calls];
        await service.installSampleContent(user);
        expect(upsertChart.mock.calls.slice(firstCharts.length)).toEqual(
            firstCharts,
        );
        expect(
            upsertDashboard.mock.calls.slice(firstDashboards.length),
        ).toEqual(firstDashboards);
    });

    it('deletes the exact analytics project under the org provisioning lock and invalidates user abilities', async () => {
        await service.delete(user, analyticsProject.projectUuid);
        expect(lock).toHaveBeenCalledWith(user.organizationUuid);
        expect(deleteProject).toHaveBeenCalledWith(
            analyticsProject.projectUuid,
            user,
        );
        expect(invalidateSessionUserCache).toHaveBeenCalledWith(user.userUuid);
    });

    it.each(['other-org-project', 'stale-project', defaultProject.projectUuid])(
        'rejects deletion of %s rather than deleting a different or ordinary project',
        async (projectUuid) => {
            await expect(service.delete(user, projectUuid)).rejects.toThrow(
                NotFoundError,
            );
            expect(deleteProject).not.toHaveBeenCalled();
            expect(invalidateSessionUserCache).not.toHaveBeenCalled();
        },
    );
});
