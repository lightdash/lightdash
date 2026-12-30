import {
    CartesianSeriesType,
    ChartType,
    ContentAsCodeType,
    DashboardAsCode,
    LightdashError,
    PromotionAction,
    SpaceAsCodeAction,
    SpaceMemberRole,
    type AnyType,
    type CartesianChartConfig,
    type ChartAsCode,
    type DataAppCode,
    type DataAppManifest,
    type Series,
    type SpaceAsCode,
} from '@lightdash/common';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { vi } from 'vitest';
import { slotFixture } from '../agentConnections/fixtures';
import { LightdashAnalytics } from '../analytics/analytics';
import { getConfig, setAnswer } from '../config';
import GlobalState from '../globalState';
import {
    getDataAppUploadFilter,
    uploadFilterMatches,
} from './apps/appsDownload';
import {
    getContentAsCodeUploadPermissions,
    lightdashApi,
} from './dbt/apiClient';
import {
    downloadContent,
    downloadHandler,
    getExternalConnectionSecretEnvVar,
    testHelpers,
    uploadHandler,
    withoutManifestAccess,
    type DownloadHandlerOptions,
} from './download';
import { logUploadChanges } from './spacesAsCode';

const selected = vi.hoisted(() => ({ credential: vi.fn() }));
vi.mock('../credentials', async (original) => ({
    ...(await original<typeof import('../credentials')>()),
    resolveCredential: selected.credential,
}));

vi.mock('../analytics/analytics', () => ({
    LightdashAnalytics: {
        track: vi.fn(),
    },
}));

vi.mock('../config', () => ({
    getConfig: vi.fn().mockResolvedValue({
        user: {
            userUuid: 'user-uuid',
            organizationUuid: 'organization-uuid',
        },
        context: {
            apiKey: 'api-key',
            serverUrl: 'http://lightdash.test',
            project: 'project-uuid',
            projectName: 'Test project',
        },
        answers: {
            metadataFileGitignoreNoticeShown: true,
        },
    }),
    setAnswer: vi.fn(),
}));

vi.mock('./dbt/apiClient', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./dbt/apiClient')>()),
    getContentAsCodeUploadPermissions: vi.fn(),
    lightdashApi: vi.fn(),
}));

const {
    assertUniqueSpacePaths,
    downloadLinkedVirtualViews,
    downloadSpaces,
    extractChartTableNames,
    extractChartTypeRefsFromCharts,
    getDashboardAppSlugs,
    getDashboardChartSlugs,
    getFlatSpaceFileNames,
    hasContentFilters,
    isAiAgentsUnavailableError,
    isExternalConnectionsUnavailableError,
    isVirtualViewsUnavailableError,
    countChangeDelta,
    downloadAiAgents,
    isFilteredWithNoDashboards,
    readAiAgentFiles,
    readSpaceFiles,
    readSpaceNames,
    reportOpenDraftsForUpload,
    sanitizeChartForDownload,
    shouldFallBackToEmbeddedSpaces,
    shouldDownloadAiAgents,
    summarizeUploadChanges,
    upsertAiAgents,
    upsertExternalConnections,
    downloadExternalConnections,
    upsertLiveSources,
    downloadLiveSources,
    upsertResources,
    upsertSpaces,
    upsertVirtualViews,
    validateSpaceIdentity,
    writeSpaceContent,
    writeSpaceFiles,
} = testHelpers;

describe('reportOpenDraftsForUpload', () => {
    beforeEach(() => {
        vi.mocked(lightdashApi).mockReset();
        vi.spyOn(GlobalState, 'log').mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('stays quiet when the project has no open drafts', async () => {
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            openDraftCount: 0,
        } as never);

        await reportOpenDraftsForUpload('project-uuid');

        expect(lightdashApi).toHaveBeenCalledWith({
            method: 'GET',
            url: '/api/v1/projects/project-uuid/code/upload-advisory',
            body: undefined,
        });
        expect(GlobalState.log).not.toHaveBeenCalled();
    });

    it('warns without blocking when the project has multiple open drafts', async () => {
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            openDraftCount: 3,
        } as never);

        await expect(
            reportOpenDraftsForUpload('project-uuid'),
        ).resolves.toBeUndefined();

        expect(GlobalState.log).toHaveBeenCalledWith(
            expect.stringContaining('3 open content drafts'),
        );
        expect(GlobalState.log).toHaveBeenCalledWith(
            expect.stringContaining('Upload will continue'),
        );
    });

    it('warns without blocking when the draft count cannot be loaded', async () => {
        vi.mocked(lightdashApi).mockRejectedValueOnce(
            new Error('draft table unavailable'),
        );

        await expect(
            reportOpenDraftsForUpload('project-uuid'),
        ).resolves.toBeUndefined();

        expect(GlobalState.log).toHaveBeenCalledWith(
            expect.stringContaining('Could not check for open content drafts'),
        );
        expect(GlobalState.log).toHaveBeenCalledWith(
            expect.stringContaining('Upload will continue'),
        );
    });
});

const makeDownloadHandlerOptions = (
    overrides: Partial<DownloadHandlerOptions> = {},
): DownloadHandlerOptions => ({
    verbose: false,
    charts: [],
    dashboards: [],
    alerts: [],
    agents: [],
    googleSheets: [],
    scheduledDeliveries: [],
    virtualViews: [],
    externalConnections: [],
    apps: [],
    includeAgents: false,
    includeApps: false,
    force: false,
    languageMap: false,
    skipSpaceCreate: false,
    public: false,
    includeCharts: false,
    nested: false,
    rootSpaces: false,
    skipSpaces: true,
    skipCharts: true,
    skipDashboards: true,
    skipAlerts: false,
    skipAgents: false,
    skipGoogleSheets: false,
    skipScheduledDeliveries: false,
    skipVirtualViews: false,
    skipExternalConnections: false,
    includeAlerts: false,
    includeGoogleSheets: false,
    includeScheduledDeliveries: false,
    includeVirtualViews: false,
    includeExternalConnections: false,
    includeAll: false,
    stripPivotSeries: false,
    concurrency: 1,
    organization: false,
    ...overrides,
});

const makeContentFilterOptions = (
    overrides: Partial<Parameters<typeof hasContentFilters>[0]> = {},
): Parameters<typeof hasContentFilters>[0] => ({
    spacesOnly: false,
    charts: [],
    dashboards: [],
    agents: [],
    alerts: [],
    googleSheets: [],
    scheduledDeliveries: [],
    virtualViews: [],
    externalConnections: [],
    apps: [],
    ...overrides,
});

describe('hasContentFilters', () => {
    it('treats explicit homepage names as a filtered download and upload', () => {
        expect(
            hasContentFilters(
                makeContentFilterOptions({ homepages: ['Team homepage'] }),
            ),
        ).toBe(true);
    });
    it('treats explicit apps as a filtered download and upload', () => {
        expect(
            hasContentFilters(
                makeContentFilterOptions({ apps: ['app-reference'] }),
            ),
        ).toBe(true);
    });

    it('treats explicit external connections as a filtered upload', () => {
        expect(
            hasContentFilters(
                makeContentFilterOptions({ externalConnections: ['stripe'] }),
            ),
        ).toBe(true);
    });

    it('treats explicit live sources as a filtered download and upload', () => {
        expect(
            hasContentFilters(
                makeContentFilterOptions({ liveSources: ['hubspot_eu'] }),
            ),
        ).toBe(true);
    });

    it('keeps an unfiltered content operation unfiltered', () => {
        expect(hasContentFilters(makeContentFilterOptions())).toBe(false);
    });

    it('does not treat content selections as filters in spaces-only mode', () => {
        expect(
            hasContentFilters(
                makeContentFilterOptions({
                    spacesOnly: true,
                    apps: ['app-reference'],
                }),
            ),
        ).toBe(false);
    });
});

describe('withoutManifestAccess', () => {
    const bundle = (manifestOverrides: Record<string, unknown>) =>
        ({
            manifest: {
                codeVersion: 1,
                appUuid: 'app-uuid-1',
                projectUuid: 'proj-uuid-1',
                version: 1,
                name: 'App',
                description: '',
                template: null,
                downloadedAt: '2026-06-25T00:00:00.000Z',
                ...manifestOverrides,
            },
            files: [{ path: 'src/index.tsx', contentBase64: '' }],
        }) as unknown as DataAppCode;

    it('drops the access block and leaves everything else in place', () => {
        const withAccess = bundle({
            slug: 'sales-app',
            access: {
                users: [{ email: 'a@example.com', role: 'editor' }],
                groups: [],
            },
        });
        const result = withoutManifestAccess(withAccess);
        expect(result.manifest).not.toHaveProperty('access');
        expect(result.manifest.slug).toBe('sales-app');
        expect(result.files).toBe(withAccess.files);
        // The input is not mutated.
        expect(withAccess.manifest.access).toBeDefined();
    });

    it('returns a bundle without an access block unchanged', () => {
        const plain = bundle({ slug: 'sales-app' });
        expect(withoutManifestAccess(plain)).toBe(plain);
    });
});

describe('data app upload loop filter wiring', () => {
    const makeManifest = (
        overrides: Partial<DataAppManifest> = {},
    ): DataAppManifest => ({
        codeVersion: 1 as const,
        appUuid: 'app-uuid-unmatched',
        projectUuid: 'proj-uuid-1',
        version: 1,
        name: 'App',
        description: '',
        template: null,
        downloadedAt: '2026-06-25T00:00:00.000Z',
        ...overrides,
    });

    it('skips a folder matching neither slug nor uuid, and uploads one matched by slug', () => {
        // Mirrors the --apps <appReferences...> wiring in the upload loop:
        // the filter is built once from the CLI-supplied references, then
        // matched per folder via uploadFilterMatches.
        const uploadFilter = getDataAppUploadFilter(['sales-app'], false);

        const unmatchedFolder = makeManifest({
            appUuid: 'other-uuid',
            slug: 'other-slug',
        });
        const matchedBySlugFolder = makeManifest({
            appUuid: 'matched-uuid',
            slug: 'sales-app',
        });

        expect(uploadFilterMatches(uploadFilter, unmatchedFolder)).toBe(false);
        expect(uploadFilterMatches(uploadFilter, matchedBySlugFolder)).toBe(
            true,
        );
    });
});

type LooseDashboard = DashboardAsCode & { needsUpdating: boolean };

const makeLooseDashboard = (
    slug: string,
    chartSlugs: (string | undefined)[],
): LooseDashboard =>
    ({
        slug,
        name: slug,
        spaceSlug: 'test-space',
        version: 1,
        tiles: chartSlugs.map((chartSlug) => ({
            properties: chartSlug ? { chartSlug } : {},
        })),
        needsUpdating: false,
    }) as unknown as LooseDashboard;

const writeFolderDashboard = async (
    baseDir: string,
    slug: string,
    chartSlugs: string[],
) => {
    const tilesYaml = chartSlugs
        .map(
            (s) =>
                `  - properties:\n      chartSlug: ${s}\n    type: saved_chart`,
        )
        .join('\n');
    const yaml = `contentType: dashboard\nname: ${slug}\nslug: ${slug}\nspaceSlug: test-space\ntiles:\n${tilesYaml}\nversion: 1\n`;
    await fs.writeFile(path.join(baseDir, 'dashboards', `${slug}.yml`), yaml);
};

const makeLooseAppDashboard = (
    slug: string,
    appSlugs: (string | null)[],
): LooseDashboard =>
    ({
        slug,
        name: slug,
        spaceSlug: 'test-space',
        version: 1,
        tiles: appSlugs.map((appSlug) => ({
            type: 'data_app',
            properties: { appSlug },
        })),
        needsUpdating: false,
    }) as unknown as LooseDashboard;

const writeFolderAppDashboard = async (
    baseDir: string,
    slug: string,
    appSlugs: string[],
) => {
    const tilesYaml = appSlugs
        .map((s) => `  - properties:\n      appSlug: ${s}\n    type: data_app`)
        .join('\n');
    const yaml = `contentType: dashboard\nname: ${slug}\nslug: ${slug}\nspaceSlug: test-space\ntiles:\n${tilesYaml}\nversion: 1\n`;
    await fs.writeFile(path.join(baseDir, 'dashboards', `${slug}.yml`), yaml);
};

describe('summarizeUploadChanges', () => {
    it('reports only phase deltas and warns when resources fail', () => {
        expect(
            summarizeUploadChanges(
                { 'charts created': 1, 'spaces skipped': 3 },
                {
                    'charts created': 3,
                    'spaces skipped': 3,
                    'charts skipped': 2,
                    'charts with errors': 1,
                },
            ),
        ).toEqual({
            detail: '2 created, 2 skipped, 1 with errors',
            variant: 'warning',
        });
    });

    it('reports an empty phase without inventing a resource count', () => {
        expect(summarizeUploadChanges({}, {})).toEqual({
            detail: 'no changes',
        });
    });
});

const pivotedSeries = (
    pivotValue: string,
    overrides: Partial<Series> = {},
): Series => ({
    type: CartesianSeriesType.BAR,
    encode: {
        xRef: { field: 'events_date_day' },
        yRef: {
            field: 'orders_count',
            pivotValues: [{ field: 'orders_status', value: pivotValue }],
        },
        x: 'events_date_day',
        y: `orders_count.orders_status.${pivotValue}`,
    },
    ...overrides,
});

const makeChart = (series: Series[]): ChartAsCode =>
    ({
        name: 'pivoted chart',
        slug: 'pivoted-chart',
        spaceSlug: 'test-space',
        tableName: 'orders',
        version: 1,
        metricQuery: {
            additionalMetrics: [],
            customDimensions: [],
            dimensionOverrides: {},
            dimensions: ['orders_status', 'events_date_day'],
            exploreName: 'orders',
            filters: {},
            limit: 500,
            metricOverrides: {},
            metrics: ['orders_count'],
            sorts: [],
            tableCalculations: [],
            timezone: 'project_timezone',
        },
        chartConfig: {
            type: ChartType.CARTESIAN,
            config: {
                layout: {
                    xField: 'events_date_day',
                    yField: ['orders_count'],
                },
                eChartsConfig: {
                    series,
                },
            },
        } satisfies CartesianChartConfig,
        pivotConfig: {
            columns: ['orders_status'],
        },
        dashboardSlug: undefined,
    }) as ChartAsCode;

const writeFolderChart = async (baseDir: string, slug: string) => {
    const yaml = `contentType: chart\nname: ${slug}\nslug: ${slug}\nspaceSlug: test-space\ntableName: orders\nversion: 1\n`;
    await fs.writeFile(path.join(baseDir, 'charts', `${slug}.yml`), yaml);
};

describe('upload summary counts', () => {
    let tmpDir: string;

    beforeEach(async () => {
        vi.mocked(lightdashApi).mockReset();
        vi.spyOn(GlobalState, 'log').mockImplementation(() => undefined);
        vi.spyOn(GlobalState, 'debug').mockImplementation(() => undefined);
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'download-test-'));
        await fs.mkdir(path.join(tmpDir, 'charts'));
        await fs.mkdir(path.join(tmpDir, 'dashboards'));
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('counts only the uploaded type, not the spaces and tiles echoed by the API', async () => {
        await writeFolderChart(tmpDir, 'chart-a');
        await writeFolderChart(tmpDir, 'chart-b');
        await writeFolderDashboard(tmpDir, 'dash', ['chart-a', 'chart-b']);
        const noChanges = { action: PromotionAction.NO_CHANGES };
        vi.mocked(lightdashApi).mockImplementation(async ({ url }) =>
            url.includes('/code/charts/')
                ? ({
                      charts: [{ action: PromotionAction.UPDATE }],
                      spaces: [noChanges],
                      dashboards: [],
                  } as never)
                : ({
                      dashboards: [{ action: PromotionAction.UPDATE }],
                      charts: [noChanges, noChanges],
                      spaces: [noChanges],
                  } as never),
        );
        const summarySpy = vi
            .spyOn(console, 'info')
            .mockImplementation(() => undefined);

        const changes: Record<string, number> = {};
        const chartsResult = await upsertResources<ChartAsCode>(
            'charts',
            'project-uuid',
            changes,
            false,
            [],
            true,
            tmpDir,
        );
        const afterCharts = { ...chartsResult.changes };
        expect(summarizeUploadChanges({}, afterCharts).detail).toBe(
            '2 updated',
        );

        const dashboardsResult = await upsertResources<DashboardAsCode>(
            'dashboards',
            'project-uuid',
            changes,
            false,
            [],
            true,
            tmpDir,
        );
        expect(
            summarizeUploadChanges(afterCharts, dashboardsResult.changes)
                .detail,
        ).toBe('1 updated');
        expect(lightdashApi).toHaveBeenCalledTimes(3);
        expect(dashboardsResult.changes).toEqual({
            'charts updated': 2,
            'dashboards updated': 1,
        });

        logUploadChanges(dashboardsResult.changes);
        expect(summarySpy.mock.calls.map(([message]) => message)).toEqual([
            'Total charts updated: 2 ',
            'Total dashboards updated: 1 ',
        ]);
    });
});

describe('getDashboardChartSlugs', () => {
    let tmpDir: string;

    beforeEach(async () => {
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'download-test-'));
        await fs.mkdir(path.join(tmpDir, 'dashboards'));
    });

    afterEach(async () => {
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('extracts chart slugs from folder dashboards', async () => {
        await writeFolderDashboard(tmpDir, 'folder-dash', [
            'chart-a',
            'chart-b',
        ]);
        const slugs = await getDashboardChartSlugs([], tmpDir);
        expect(slugs.sort()).toEqual(['chart-a', 'chart-b']);
    });

    it('extracts chart slugs from loose dashboards (PROD-7869 regression)', async () => {
        const loose = makeLooseDashboard('loose-dash', [
            'loose-chart-1',
            'loose-chart-2',
        ]);
        const slugs = await getDashboardChartSlugs([], tmpDir, [loose]);
        expect(slugs.sort()).toEqual(['loose-chart-1', 'loose-chart-2']);
    });

    it('extracts chart slugs from both folder and loose dashboards when unioned', async () => {
        await writeFolderDashboard(tmpDir, 'folder-dash', ['folder-chart']);
        const loose = makeLooseDashboard('loose-dash', ['loose-chart']);
        const slugs = await getDashboardChartSlugs([], tmpDir, [loose]);
        expect(slugs.sort()).toEqual(['folder-chart', 'loose-chart']);
    });

    it('filters by slug across both folder and loose sources', async () => {
        await writeFolderDashboard(tmpDir, 'folder-dash', ['folder-chart']);
        const loose = makeLooseDashboard('loose-dash', ['loose-chart']);

        const onlyFolder = await getDashboardChartSlugs(
            ['folder-dash'],
            tmpDir,
            [loose],
        );
        expect(onlyFolder).toEqual(['folder-chart']);

        const onlyLoose = await getDashboardChartSlugs(['loose-dash'], tmpDir, [
            loose,
        ]);
        expect(onlyLoose).toEqual(['loose-chart']);
    });

    it('returns empty array when slug filter matches no dashboards', async () => {
        await writeFolderDashboard(tmpDir, 'folder-dash', ['folder-chart']);
        const loose = makeLooseDashboard('loose-dash', ['loose-chart']);
        const slugs = await getDashboardChartSlugs(['nonexistent'], tmpDir, [
            loose,
        ]);
        expect(slugs).toEqual([]);
    });

    it('skips tiles without a chartSlug (e.g. markdown, loom)', async () => {
        const loose = makeLooseDashboard('loose-dash', [
            'real-chart',
            undefined,
            undefined,
        ]);
        const slugs = await getDashboardChartSlugs([], tmpDir, [loose]);
        expect(slugs).toEqual(['real-chart']);
    });
});

describe('extractAppSlugsFromDashboards', () => {
    const dashboard = (tiles: AnyType[]): AnyType => ({ slug: 'd', tiles });

    it('collects app slugs and ignores other tile types', () => {
        expect(
            testHelpers.extractAppSlugsFromDashboards([
                dashboard([
                    {
                        type: 'data_app',
                        properties: { appSlug: 'revenue-explorer' },
                    },
                    {
                        type: 'saved_chart',
                        properties: { chartSlug: 'a-chart' },
                    },
                    { type: 'markdown', properties: { content: 'hi' } },
                ]),
            ]),
        ).toEqual(['revenue-explorer']);
    });

    it('dedupes and drops null slugs', () => {
        expect(
            testHelpers.extractAppSlugsFromDashboards([
                dashboard([
                    { type: 'data_app', properties: { appSlug: 'one' } },
                    { type: 'data_app', properties: { appSlug: 'one' } },
                    { type: 'data_app', properties: { appSlug: null } },
                ]),
            ]),
        ).toEqual(['one']);
    });
});

describe('extractChartTableNames', () => {
    const chart = (tableName: string | undefined): AnyType => ({
        slug: 'a-chart',
        tableName,
    });

    it('dedupes table names across charts', () => {
        expect(
            extractChartTableNames([
                chart('orders'),
                chart('customers'),
                chart('orders'),
            ]),
        ).toEqual(['orders', 'customers']);
    });

    it('drops missing table names (e.g. SQL charts)', () => {
        expect(
            extractChartTableNames([chart(undefined), chart(''), chart('one')]),
        ).toEqual(['one']);
    });
});

describe('extractChartTypeRefsFromCharts', () => {
    const vizChart = (config: AnyType): AnyType => ({
        slug: 'a-chart',
        chartConfig: { type: 'data_app_viz', config },
    });

    it('collects slugs from viz charts, deduped, ignoring other chart types', () => {
        expect(
            extractChartTypeRefsFromCharts([
                vizChart({ dataAppVizSlug: 'heatmap', fieldMapping: {} }),
                vizChart({ dataAppVizSlug: 'heatmap', fieldMapping: {} }),
                {
                    slug: 'bar-chart',
                    chartConfig: { type: 'cartesian', config: {} },
                } as AnyType,
            ]),
        ).toEqual(['heatmap']);
    });

    it('falls back to the legacy uuid and skips configless charts', () => {
        expect(
            extractChartTypeRefsFromCharts([
                vizChart({ dataAppVizUuid: 'viz-uuid', fieldMapping: {} }),
                vizChart(undefined),
            ]),
        ).toEqual(['viz-uuid']);
    });
});

describe('selectVirtualViewCandidates', () => {
    const chart = (slug: string, tableName: string | undefined): AnyType => ({
        slug,
        tableName,
    });

    it('collects table names of explicitly selected charts', () => {
        expect(
            testHelpers.selectVirtualViewCandidates({
                chartItems: [
                    chart('wanted', 'my_virtual_view'),
                    chart('other', 'other_view'),
                ],
                chartSlugs: ['wanted'],
                dashboardItems: [],
                dashboardSlugs: [],
            }),
        ).toEqual(['my_virtual_view']);
    });

    it('collects table names of the selected dashboards charts only', () => {
        expect(
            testHelpers.selectVirtualViewCandidates({
                chartItems: [
                    chart('dash-chart', 'my_virtual_view'),
                    chart('other-dash-chart', 'other_view'),
                ],
                chartSlugs: [],
                dashboardItems: [
                    makeLooseDashboard('wanted-dash', ['dash-chart']),
                    makeLooseDashboard('other-dash', ['other-dash-chart']),
                ],
                dashboardSlugs: ['wanted-dash'],
            }),
        ).toEqual(['my_virtual_view']);
    });

    it('ignores dashboards entirely when none are selected', () => {
        expect(
            testHelpers.selectVirtualViewCandidates({
                chartItems: [chart('dash-chart', 'my_virtual_view')],
                chartSlugs: [],
                dashboardItems: [
                    makeLooseDashboard('some-dash', ['dash-chart']),
                ],
                dashboardSlugs: [],
            }),
        ).toEqual([]);
    });

    it('dedupes across sources and drops charts without a table name', () => {
        expect(
            testHelpers.selectVirtualViewCandidates({
                chartItems: [
                    chart('a-chart', 'shared_view'),
                    chart('b-chart', 'shared_view'),
                    chart('sql-chart', undefined),
                ],
                chartSlugs: ['a-chart', 'sql-chart'],
                dashboardItems: [makeLooseDashboard('dash', ['b-chart'])],
                dashboardSlugs: ['dash'],
            }),
        ).toEqual(['shared_view']);
    });
});

describe('getDashboardAppSlugs', () => {
    let tmpDir: string;

    beforeEach(async () => {
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'download-test-'));
        await fs.mkdir(path.join(tmpDir, 'dashboards'));
    });

    afterEach(async () => {
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('extracts app slugs from folder dashboards', async () => {
        await writeFolderAppDashboard(tmpDir, 'folder-dash', [
            'app-a',
            'app-b',
        ]);
        const slugs = await getDashboardAppSlugs([], tmpDir);
        expect(slugs.sort()).toEqual(['app-a', 'app-b']);
    });

    it('filters to the selected dashboards only', async () => {
        await writeFolderAppDashboard(tmpDir, 'wanted', ['wanted-app']);
        const loose = makeLooseAppDashboard('other', ['other-app']);
        const slugs = await getDashboardAppSlugs(['wanted'], tmpDir, [loose]);
        expect(slugs).toEqual(['wanted-app']);
    });

    it('dedupes across dashboards and drops null slugs', async () => {
        await writeFolderAppDashboard(tmpDir, 'folder-dash', ['shared-app']);
        const loose = makeLooseAppDashboard('loose-dash', ['shared-app', null]);
        const slugs = await getDashboardAppSlugs([], tmpDir, [loose]);
        expect(slugs).toEqual(['shared-app']);
    });

    it('returns an empty array when no dashboard has an app tile', async () => {
        await writeFolderDashboard(tmpDir, 'chart-only', ['chart-a']);
        const slugs = await getDashboardAppSlugs([], tmpDir);
        expect(slugs).toEqual([]);
    });
});

describe('isFilteredWithNoDashboards', () => {
    it('is true for a filtered upload that selects no dashboards (e.g. --charts only)', () => {
        expect(isFilteredWithNoDashboards(true, [])).toBe(true);
    });

    it('is false for an unfiltered upload even with no dashboard slugs', () => {
        expect(isFilteredWithNoDashboards(false, [])).toBe(false);
    });

    it('is false once dashboard slugs are provided', () => {
        expect(isFilteredWithNoDashboards(true, ['my-dashboard'])).toBe(false);
    });
});

describe('sanitizeChartForDownload', () => {
    it('preserves per-value pivot series customizations by default', () => {
        const chart = makeChart([
            pivotedSeries('completed', {
                name: 'Completed orders',
                color: '#1f77b4',
                isFilteredOut: false,
            }),
            pivotedSeries('returned', {
                name: 'Returned orders',
                color: '#d62728',
                isFilteredOut: true,
            }),
        ]);

        const result = sanitizeChartForDownload(chart, false);

        expect(result).toBe(chart);
        const series = (result.chartConfig as CartesianChartConfig).config
            ?.eChartsConfig.series;
        expect(series).toHaveLength(2);
        expect(series?.[1]).toEqual(
            expect.objectContaining({
                name: 'Returned orders',
                color: '#d62728',
                isFilteredOut: true,
            }),
        );
        expect(series?.[1].encode.yRef.pivotValues).toEqual([
            { field: 'orders_status', value: 'returned' },
        ]);
    });

    it('strips and dedupes per-value pivot series when requested', () => {
        const chart = makeChart([
            pivotedSeries('completed', {
                name: 'Completed orders',
                color: '#1f77b4',
            }),
            pivotedSeries('returned', {
                name: 'Returned orders',
                color: '#d62728',
            }),
        ]);

        const result = sanitizeChartForDownload(chart, true);

        expect(result).not.toBe(chart);
        const series = (result.chartConfig as CartesianChartConfig).config
            ?.eChartsConfig.series;
        expect(series).toHaveLength(1);
        expect(series?.[0].name).toBeUndefined();
        expect(series?.[0].color).toBeUndefined();
        expect(series?.[0].encode).toEqual({
            xRef: { field: 'events_date_day' },
            yRef: { field: 'orders_count' },
        });
    });
});

describe('downloadLinkedVirtualViews', () => {
    let tmpDir: string;
    const virtualViewDocument = (slug: string) => ({
        contentType: ContentAsCodeType.VIRTUAL_VIEW,
        version: 1,
        slug,
        name: slug,
        sql: 'SELECT 1 AS order_id',
        columns: [{ reference: 'order_id', type: 'number' }],
        parameters: null,
    });

    beforeEach(async () => {
        vi.mocked(lightdashApi).mockReset();
        tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'linked-virtual-views-test-'),
        );
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('writes matched virtual views and stays silent on regular dbt table names', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            virtualViews: [virtualViewDocument('my_virtual_view')],
            skipped: [],
            missingSlugs: ['orders', 'customers'],
        } as never);

        const count = await downloadLinkedVirtualViews(
            'project-uuid',
            ['my_virtual_view', 'orders', 'customers'],
            tmpDir,
        );

        expect(count).toBe(1);
        expect(lightdashApi).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                url: '/api/v1/projects/project-uuid/code/virtualViews?slugs=my_virtual_view&slugs=orders&slugs=customers',
            }),
        );
        await expect(
            fs.readFile(
                path.join(tmpDir, 'virtual-views', 'my_virtual_view.yml'),
                'utf-8',
            ),
        ).resolves.toContain('slug: my_virtual_view');
        expect(logSpy).not.toHaveBeenCalled();
    });

    it('warns about skipped virtual views', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            virtualViews: [],
            skipped: [{ slug: 'broken_view', reason: 'malformed' }],
            missingSlugs: [],
        } as never);

        await expect(
            downloadLinkedVirtualViews('project-uuid', ['broken_view'], tmpDir),
        ).resolves.toBe(0);
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining('Skipped virtual view "broken_view"'),
        );
    });

    it('returns null when the server has no virtual views endpoint', async () => {
        vi.mocked(lightdashApi).mockRejectedValueOnce(
            new LightdashError({
                message: 'Not found',
                name: 'NotFoundError',
                statusCode: 404,
                data: {},
            }),
        );

        await expect(
            downloadLinkedVirtualViews('project-uuid', ['orders'], tmpDir),
        ).resolves.toBeNull();
    });

    it('rethrows unexpected errors', async () => {
        const serverError = new LightdashError({
            message: 'Boom',
            name: 'UnexpectedServerError',
            statusCode: 500,
            data: {},
        });
        vi.mocked(lightdashApi).mockRejectedValueOnce(serverError);

        await expect(
            downloadLinkedVirtualViews('project-uuid', ['orders'], tmpDir),
        ).rejects.toBe(serverError);
    });

    it('classifies permission and missing-route errors as unavailable', () => {
        [403, 404].forEach((statusCode) => {
            expect(
                isVirtualViewsUnavailableError(
                    new LightdashError({
                        message: 'unavailable',
                        name: 'TestError',
                        statusCode,
                        data: {},
                    }),
                ),
            ).toBe(true);
        });
        expect(isVirtualViewsUnavailableError(new Error('nope'))).toBe(false);
    });
});

describe('upsertVirtualViews', () => {
    let tmpDir: string;
    const virtualView = (slug: string) => `columns:
  - name: order_id
contentType: virtual_view
name: ${slug}
parameters: null
slug: ${slug}
sql: SELECT 1 AS order_id
version: 1
`;

    beforeEach(async () => {
        vi.mocked(lightdashApi).mockReset();
        tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'virtual-views-test-'),
        );
        await fs.mkdir(path.join(tmpDir, 'virtual-views'));
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('continues uploading after one virtual view is denied', async () => {
        await fs.writeFile(
            path.join(tmpDir, 'virtual-views', 'a-denied.yml'),
            virtualView('a-denied'),
        );
        await fs.writeFile(
            path.join(tmpDir, 'virtual-views', 'b-allowed.yml'),
            virtualView('b-allowed'),
        );
        vi.mocked(lightdashApi)
            .mockRejectedValueOnce(new Error('Forbidden'))
            .mockResolvedValueOnce({ action: 'create' } as never);

        const changes = await upsertVirtualViews(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
        );

        expect(lightdashApi).toHaveBeenCalledTimes(2);
        expect(changes).toEqual({
            'virtual views with errors': 1,
            'virtual views created': 1,
        });
    });

    it('does not report missing permissions when there are no local virtual views', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);

        const changes = await upsertVirtualViews(
            'project-uuid',
            [],
            {},
            false,
            false,
            tmpDir,
        );

        expect(changes).toEqual({});
        expect(lightdashApi).not.toHaveBeenCalled();
        expect(logSpy).not.toHaveBeenCalled();
    });

    it('reports one category error without uploading when local virtual views are forbidden', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        await fs.writeFile(
            path.join(tmpDir, 'virtual-views', 'a-denied.yml'),
            virtualView('a-denied'),
        );
        await fs.writeFile(
            path.join(tmpDir, 'virtual-views', 'b-denied.yml'),
            virtualView('b-denied'),
        );

        const changes = await upsertVirtualViews(
            'project-uuid',
            [],
            {},
            false,
            false,
            tmpDir,
        );

        expect(changes).toEqual({});
        expect(lightdashApi).not.toHaveBeenCalled();
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining('Error uploading virtual views'),
        );
    });

    it('uploads candidate matches only, silent on unmatched candidates', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        await fs.writeFile(
            path.join(tmpDir, 'virtual-views', 'my_view.yml'),
            virtualView('my_view'),
        );
        await fs.writeFile(
            path.join(tmpDir, 'virtual-views', 'unrelated_view.yml'),
            virtualView('unrelated_view'),
        );
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            action: 'create',
        } as never);

        const changes = await upsertVirtualViews(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
            ['my_view', 'orders', 'customers'],
        );

        expect(changes).toEqual({ 'virtual views created': 1 });
        expect(lightdashApi).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                url: expect.stringContaining('/code/virtualViews/my_view'),
            }),
        );
        expect(logSpy).not.toHaveBeenCalled();
    });

    it('still warns about explicit slugs missing locally when candidates are present', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        await fs.writeFile(
            path.join(tmpDir, 'virtual-views', 'my_view.yml'),
            virtualView('my_view'),
        );
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            action: 'update',
        } as never);

        const changes = await upsertVirtualViews(
            'project-uuid',
            ['missing_view'],
            {},
            false,
            true,
            tmpDir,
            ['my_view'],
        );

        expect(changes).toEqual({ 'virtual views updated': 1 });
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining(
                'Virtual view "missing_view" was not found locally',
            ),
        );
    });
});

describe('upsertExternalConnections', () => {
    let tmpDir: string;
    const externalConnectionYaml = (slug: string, extraLines: string[] = []) =>
        [
            'allowedContentTypes:',
            '  - application/json',
            'allowedMethods:',
            '  - GET',
            'allowedPathPrefixes: []',
            'apiKeyLocation: header',
            'apiKeyName: Authorization',
            'authType: api_key',
            'contentType: external_connection',
            'customHeaders: null',
            'instructions: null',
            `name: ${slug}`,
            'oauthScopes: null',
            'origin: https://api.example.com',
            'rateLimitPerMinute: null',
            'requestMaxBytes: 262144',
            'responseMaxBytes: 1048576',
            `slug: ${slug}`,
            'timeoutMs: 10000',
            'version: 1',
            ...extraLines,
            '',
        ].join('\n');

    beforeEach(async () => {
        vi.mocked(lightdashApi).mockReset();
        tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'external-connections-test-'),
        );
        await fs.mkdir(path.join(tmpDir, 'external-connections'));
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('omits the secret from the request when the env var is unset', async () => {
        await fs.writeFile(
            path.join(tmpDir, 'external-connections', 'stripe-api.yml'),
            externalConnectionYaml('stripe-api'),
        );
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            action: 'no changes',
        } as never);

        const changes = await upsertExternalConnections(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
        );

        expect(changes).toEqual({ 'external connections skipped': 1 });
        const request = vi.mocked(lightdashApi).mock.calls[0][0];
        expect(request.url).toContain(
            '/code/externalConnections/stripe-api?force=false',
        );
        const body = JSON.parse(request.body as string);
        expect(body).not.toHaveProperty('secret');
        expect(body.connection.slug).toBe('stripe-api');
    });

    it('resolves the secret from LIGHTDASH_EXTERNAL_CONNECTION_SECRET_<SLUG>', async () => {
        await fs.writeFile(
            path.join(tmpDir, 'external-connections', 'stripe-api.yml'),
            externalConnectionYaml('stripe-api'),
        );
        vi.stubEnv('LIGHTDASH_EXTERNAL_CONNECTION_SECRET_STRIPE_API', 'sk-123');
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            action: 'create',
        } as never);

        const changes = await upsertExternalConnections(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
        );

        expect(changes).toEqual({ 'external connections created': 1 });
        const body = JSON.parse(
            vi.mocked(lightdashApi).mock.calls[0][0].body as string,
        );
        expect(body.secret).toBe('sk-123');
        // The secret rides next to the document, never inside it
        expect(body.connection).not.toHaveProperty('secret');
    });

    it('strips a secret authored into the YAML and warns', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        await fs.writeFile(
            path.join(tmpDir, 'external-connections', 'stripe-api.yml'),
            externalConnectionYaml('stripe-api', ['secret: leaked-secret']),
        );
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            action: 'update',
        } as never);

        await upsertExternalConnections(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
        );

        const rawBody = vi.mocked(lightdashApi).mock.calls[0][0].body as string;
        expect(rawBody).not.toContain('leaked-secret');
        expect(logSpy).toHaveBeenCalledWith(
            expect.stringContaining('secrets must never be stored in YAML'),
        );
    });

    it('reports one category error without uploading when the caller lacks permission', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        await fs.writeFile(
            path.join(tmpDir, 'external-connections', 'stripe-api.yml'),
            externalConnectionYaml('stripe-api'),
        );

        const changes = await upsertExternalConnections(
            'project-uuid',
            [],
            {},
            false,
            false,
            tmpDir,
        );

        expect(changes).toEqual({});
        expect(lightdashApi).not.toHaveBeenCalled();
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining('Error uploading external connections'),
        );
    });

    it('appends the env-var hint when a secret-requiring create fails without the env var', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        await fs.writeFile(
            path.join(tmpDir, 'external-connections', 'stripe-api.yml'),
            externalConnectionYaml('stripe-api'),
        );
        vi.mocked(lightdashApi).mockRejectedValueOnce(
            new Error('type "api_key" requires a secret'),
        );

        const changes = await upsertExternalConnections(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
        );

        expect(changes).toEqual({ 'external connections with errors': 1 });
        expect(logSpy).toHaveBeenCalledWith(
            expect.stringContaining(
                'Set LIGHTDASH_EXTERNAL_CONNECTION_SECRET_STRIPE_API',
            ),
        );
    });
});

describe('live sources as code', () => {
    let tmpDir: string;
    const liveSource = {
        contentType: 'live_source',
        version: 1,
        slug: 'hubspot_eu',
        name: 'HubSpot EU',
        integration: 'hubspot',
        origin: 'https://api.hubapi.com',
        authType: 'bearer_token',
        settings: {},
    };
    const liveSourceYaml = [
        'contentType: live_source',
        'version: 1',
        'slug: hubspot_eu',
        'name: HubSpot EU',
        'integration: hubspot',
        'origin: https://api.hubapi.com',
        'authType: bearer_token',
        'settings: {}',
        '',
    ].join('\n');

    beforeEach(async () => {
        vi.mocked(lightdashApi).mockReset();
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'live-sources-test-'));
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('downloads one file per live source, named by its explore prefix', async () => {
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            liveSources: [liveSource],
            missingSlugs: [],
            total: 1,
            offset: 1,
        } as never);

        const total = await downloadLiveSources(
            'project-uuid',
            [],
            false,
            tmpDir,
        );

        expect(total).toBe(1);
        expect(vi.mocked(lightdashApi).mock.calls[0][0].url).toBe(
            '/api/v1/projects/project-uuid/code/liveSources?offset=0',
        );
        await expect(
            fs.readFile(
                path.join(tmpDir, 'live-sources', 'hubspot_eu.yml'),
                'utf8',
            ),
        ).resolves.toBe(liveSourceYaml);
    });

    it("writes each live source's model files beside it, removing ones it no longer has", async () => {
        const modelsFolder = path.join(tmpDir, 'live-sources', 'hubspot_eu');
        await fs.mkdir(modelsFolder, { recursive: true });
        await fs.writeFile(path.join(modelsFolder, 'leads.yml'), 'old');
        vi.mocked(lightdashApi)
            .mockResolvedValueOnce({
                liveSources: [liveSource],
                missingSlugs: [],
                total: 1,
                offset: 1,
            } as never)
            .mockResolvedValueOnce({
                models: [
                    {
                        model: 'deals',
                        exploreName: 'hubspot_eu_deals',
                        yaml: 'type: model\nname: hubspot_eu_deals',
                        stored: true,
                        version: 3,
                    },
                ],
            } as never);

        await downloadLiveSources('project-uuid', [], false, tmpDir);

        expect(vi.mocked(lightdashApi).mock.calls[1][0].url).toBe(
            '/api/v1/projects/project-uuid/code/liveSources/hubspot_eu/models',
        );
        expect((await fs.readdir(modelsFolder)).sort()).toEqual([
            '.versions.json',
            'deals.yml',
        ]);
        await expect(
            fs.readFile(path.join(modelsFolder, 'deals.yml'), 'utf8'),
        ).resolves.toBe('type: model\nname: hubspot_eu_deals\n');
        expect(
            JSON.parse(
                await fs.readFile(
                    path.join(modelsFolder, '.versions.json'),
                    'utf8',
                ),
            ),
        ).toEqual({ deals: 3 });
    });

    it('still downloads a live source whose model files fail to load', async () => {
        vi.mocked(lightdashApi)
            .mockResolvedValueOnce({
                liveSources: [liveSource],
                missingSlugs: [],
                total: 1,
                offset: 1,
            } as never)
            .mockRejectedValueOnce(new Error('reads no catalog column'));

        await expect(
            downloadLiveSources('project-uuid', [], false, tmpDir),
        ).resolves.toBe(1);
        await expect(
            fs.readFile(
                path.join(tmpDir, 'live-sources', 'hubspot_eu.yml'),
                'utf8',
            ),
        ).resolves.toBe(liveSourceYaml);
    });

    it('skips live sources from a server without them under --include-all', async () => {
        vi.mocked(lightdashApi).mockRejectedValueOnce(
            new LightdashError({
                message: 'Not found',
                name: 'NotFoundError',
                statusCode: 404,
                data: {},
            }),
        );

        await expect(
            downloadLiveSources('project-uuid', [], true, tmpDir),
        ).resolves.toBe(0);
    });

    it('fails an explicit live source download from a server without them', async () => {
        vi.mocked(lightdashApi).mockRejectedValueOnce(
            new LightdashError({
                message: 'Not found',
                name: 'NotFoundError',
                statusCode: 404,
                data: {},
            }),
        );

        await expect(
            downloadLiveSources('project-uuid', [], false, tmpDir),
        ).rejects.toThrow('Not found');
    });

    it('downloads no data app connections with live sources', async () => {
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            externalConnections: [],
            missingSlugs: [],
            total: 0,
            offset: 0,
        } as never);

        await expect(
            downloadExternalConnections('project-uuid', [], false, tmpDir),
        ).resolves.toBe(0);
        expect(lightdashApi).toHaveBeenCalledTimes(1);
    });

    it('uploads each live source file to its explore prefix', async () => {
        await fs.mkdir(path.join(tmpDir, 'live-sources'));
        await fs.writeFile(
            path.join(tmpDir, 'live-sources', 'hubspot_eu.yml'),
            liveSourceYaml,
        );
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            action: 'create',
        } as never);

        const changes = await upsertLiveSources(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
        );

        expect(changes).toEqual({ 'live sources created': 1 });
        const request = vi.mocked(lightdashApi).mock.calls[0][0];
        expect(request.url).toBe(
            '/api/v1/projects/project-uuid/code/liveSources/hubspot_eu?force=false',
        );
        expect(JSON.parse(request.body as string)).toEqual({ liveSource });
    });

    it('uploads its model files after each live source, counting changes and showing warnings', async () => {
        const modelsFolder = path.join(tmpDir, 'live-sources', 'hubspot_eu');
        await fs.mkdir(modelsFolder, { recursive: true });
        await fs.writeFile(
            path.join(tmpDir, 'live-sources', 'hubspot_eu.yml'),
            liveSourceYaml,
        );
        await fs.writeFile(path.join(modelsFolder, 'deals.yml'), 'deals yaml');
        await fs.writeFile(
            path.join(modelsFolder, 'tickets.yml'),
            'tickets yaml',
        );
        await fs.writeFile(
            path.join(modelsFolder, '.versions.json'),
            JSON.stringify({ deals: 4 }),
        );
        vi.mocked(lightdashApi)
            .mockResolvedValueOnce({ action: 'no changes' } as never)
            .mockResolvedValueOnce({
                action: 'update',
                warnings: [
                    'deals.yml: "amount" is removed, and 2 saved charts use it',
                ],
                version: 5,
            } as never)
            .mockResolvedValueOnce({
                action: 'no changes',
                warnings: [],
                version: 1,
            } as never);

        const changes = await upsertLiveSources(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
        );

        expect(changes).toEqual({
            'live sources skipped': 1,
            'live source models updated': 1,
            'live source models skipped': 1,
        });
        const [, deals, tickets] = vi
            .mocked(lightdashApi)
            .mock.calls.map(([request]) => request);
        expect(deals.url).toBe(
            '/api/v1/projects/project-uuid/code/liveSources/hubspot_eu/models/deals',
        );
        // Sent with the version it was downloaded at
        expect(JSON.parse(deals.body as string)).toEqual({
            yaml: 'deals yaml',
            baseVersion: 4,
        });
        expect(tickets.url).toMatch(/\/models\/tickets$/);
        expect(JSON.parse(tickets.body as string)).toEqual({
            yaml: 'tickets yaml',
        });
        // The next upload checks against what this one wrote
        expect(
            JSON.parse(
                await fs.readFile(
                    path.join(modelsFolder, '.versions.json'),
                    'utf8',
                ),
            ),
        ).toEqual({ deals: 5, tickets: 1 });
    });

    it('uploads model files over newer changes with --force', async () => {
        const modelsFolder = path.join(tmpDir, 'live-sources', 'hubspot_eu');
        await fs.mkdir(modelsFolder, { recursive: true });
        await fs.writeFile(
            path.join(tmpDir, 'live-sources', 'hubspot_eu.yml'),
            liveSourceYaml,
        );
        await fs.writeFile(path.join(modelsFolder, 'deals.yml'), 'deals yaml');
        await fs.writeFile(
            path.join(modelsFolder, '.versions.json'),
            JSON.stringify({ deals: 4 }),
        );
        vi.mocked(lightdashApi)
            .mockResolvedValueOnce({ action: 'update' } as never)
            .mockResolvedValueOnce({
                action: 'update',
                warnings: [],
                version: 7,
            } as never);

        await upsertLiveSources('project-uuid', [], {}, true, true, tmpDir);

        const deals = vi.mocked(lightdashApi).mock.calls[1][0];
        expect(JSON.parse(deals.body as string)).toEqual({
            yaml: 'deals yaml',
        });
    });

    it('skips the model files of a live source the upload creates, which has no explores yet', async () => {
        const modelsFolder = path.join(tmpDir, 'live-sources', 'hubspot_eu');
        await fs.mkdir(modelsFolder, { recursive: true });
        await fs.writeFile(
            path.join(tmpDir, 'live-sources', 'hubspot_eu.yml'),
            liveSourceYaml,
        );
        await fs.writeFile(path.join(modelsFolder, 'deals.yml'), 'deals yaml');
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            action: 'create',
        } as never);

        const changes = await upsertLiveSources(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
        );

        expect(changes).toEqual({ 'live sources created': 1 });
        expect(lightdashApi).toHaveBeenCalledTimes(1);
    });

    it('leaves live source files to the live sources upload', async () => {
        await fs.mkdir(path.join(tmpDir, 'live-sources'));
        await fs.mkdir(path.join(tmpDir, 'external-connections'));
        await fs.writeFile(
            path.join(tmpDir, 'live-sources', 'hubspot_eu.yml'),
            liveSourceYaml,
        );

        const changes = await upsertExternalConnections(
            'project-uuid',
            [],
            {},
            false,
            true,
            tmpDir,
        );

        expect(changes).toEqual({});
        expect(lightdashApi).not.toHaveBeenCalled();
    });

    it('warns about a selected live source missing locally', async () => {
        const log = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        await fs.mkdir(path.join(tmpDir, 'live-sources'));

        const changes = await upsertLiveSources(
            'project-uuid',
            ['hubspot_eu'],
            {},
            false,
            true,
            tmpDir,
        );

        expect(changes).toEqual({});
        expect(lightdashApi).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledWith(
            expect.stringContaining(
                'Live source "hubspot_eu" was not found locally',
            ),
        );
    });

    it('warns about a selected live source the server does not have', async () => {
        const log = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            liveSources: [],
            missingSlugs: ['hubspot_eu'],
            total: 0,
            offset: 0,
        } as never);

        await expect(
            downloadLiveSources('project-uuid', ['hubspot_eu'], false, tmpDir),
        ).resolves.toBe(0);
        expect(vi.mocked(lightdashApi).mock.calls[0][0].url).toBe(
            '/api/v1/projects/project-uuid/code/liveSources?slugs=hubspot_eu&offset=0',
        );
        expect(log).toHaveBeenCalledWith(
            expect.stringContaining('Live source "hubspot_eu" was not found'),
        );
    });

    it('refuses to upload live sources without manage:LiveSource', async () => {
        await fs.mkdir(path.join(tmpDir, 'live-sources'));
        await fs.writeFile(
            path.join(tmpDir, 'live-sources', 'hubspot_eu.yml'),
            liveSourceYaml,
        );

        const changes = await upsertLiveSources(
            'project-uuid',
            [],
            {},
            false,
            false,
            tmpDir,
        );

        expect(changes).toEqual({});
        expect(lightdashApi).not.toHaveBeenCalled();
    });
});

describe('getExternalConnectionSecretEnvVar', () => {
    it('upper-snakes the slug', () => {
        expect(getExternalConnectionSecretEnvVar('stripe-api-v2')).toBe(
            'LIGHTDASH_EXTERNAL_CONNECTION_SECRET_STRIPE_API_V2',
        );
    });
});

describe('isExternalConnectionsUnavailableError', () => {
    const lightdashError = (statusCode: number) =>
        new LightdashError({
            message: 'nope',
            name: 'TestError',
            statusCode,
            data: {},
        });

    it('classifies permission, missing-route and non-EE errors as unavailable', () => {
        [403, 404, 422].forEach((statusCode) => {
            expect(
                isExternalConnectionsUnavailableError(
                    lightdashError(statusCode),
                ),
            ).toBe(true);
        });
    });

    it('keeps real failures fatal', () => {
        expect(isExternalConnectionsUnavailableError(lightdashError(500))).toBe(
            false,
        );
        expect(
            isExternalConnectionsUnavailableError(new Error('network down')),
        ).toBe(false);
    });
});

describe('AI agent downloads', () => {
    const unavailableError = new LightdashError({
        message:
            "Unable to initialize service 'aiAgentCoderService' - no factory or provider.",
        name: 'MissingConfigError',
        statusCode: 422,
        data: {},
    });

    beforeEach(() => {
        vi.mocked(lightdashApi).mockReset();
    });

    it('classifies permission, missing-route and non-EE errors as unavailable', () => {
        [403, 404, 422].forEach((statusCode) => {
            expect(
                isAiAgentsUnavailableError(
                    new LightdashError({
                        message: 'AI agents unavailable',
                        name: 'TestError',
                        statusCode,
                        data: {},
                    }),
                ),
            ).toBe(true);
        });
    });

    it('skips unavailable AI agents when selected implicitly', async () => {
        vi.mocked(lightdashApi).mockRejectedValueOnce(unavailableError);

        await expect(
            downloadAiAgents('project-uuid', [], true),
        ).resolves.toEqual({ downloaded: 0, agents: [] });
    });

    it('keeps explicit AI agent downloads strict', async () => {
        vi.mocked(lightdashApi).mockRejectedValueOnce(unavailableError);

        await expect(downloadAiAgents('project-uuid', [], false)).rejects.toBe(
            unavailableError,
        );
    });
});

describe('countChangeDelta', () => {
    it('sums positive deltas across change keys', () => {
        expect(
            countChangeDelta(
                { 'AI agents created': 1, 'charts skipped': 2 },
                {
                    'AI agents created': 3,
                    'AI agents updated': 1,
                    'charts skipped': 2,
                },
            ),
        ).toBe(3);
    });

    it('returns 0 when nothing changed', () => {
        expect(
            countChangeDelta({ 'charts created': 1 }, { 'charts created': 1 }),
        ).toBe(0);
    });
});

describe('downloadHandler analytics', () => {
    beforeEach(() => {
        vi.mocked(LightdashAnalytics.track).mockClear();
        vi.mocked(lightdashApi).mockReset();
    });

    it('records per-type counts on download.completed, including agents', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'agents-download-analytics-'),
        );
        vi.mocked(lightdashApi).mockImplementation(async ({ url }) => {
            if (url.startsWith('/api/v1/health')) {
                return { version: '0.0.0' } as never;
            }
            if (url === '/api/v1/projects/project-uuid') {
                return { name: 'Test project' } as never;
            }
            if (url.includes('/code/aiAgents')) {
                return {
                    agents: [
                        {
                            contentType: ContentAsCodeType.AI_AGENT,
                            version: 1,
                            agentVersion: 2,
                            slug: 'sales-agent',
                            name: 'Sales agent',
                            description: null,
                            imageUrl: null,
                            instruction: null,
                            tags: null,
                            enableDataAccess: true,
                            enableSelfImprovement: false,
                            enableContentTools: false,
                            enableUserContext: false,
                            modelConfig: null,
                        },
                    ],
                    missingIds: [],
                    offset: 1,
                    total: 1,
                } as never;
            }
            throw new Error(`Unexpected request: ${url}`);
        });

        try {
            await downloadHandler(
                makeDownloadHandlerOptions({
                    includeAgents: true,
                    skipAlerts: true,
                    skipGoogleSheets: true,
                    skipScheduledDeliveries: true,
                    skipVirtualViews: true,
                    skipExternalConnections: true,
                    path: tmpDir,
                }),
            );

            expect(LightdashAnalytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'download.completed',
                    properties: expect.objectContaining({
                        projectId: 'project-uuid',
                        agentsNum: 1,
                    }),
                }),
            );
            expect(LightdashAnalytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'download.completed',
                    properties: expect.not.objectContaining({
                        chartsNum: expect.anything(),
                        dashboardsNum: expect.anything(),
                    }),
                }),
            );
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });
});

describe('downloadHandler linked composer charts', () => {
    beforeEach(() => {
        vi.mocked(lightdashApi).mockReset();
    });

    it('fetches a dashboard composer tile as a composer chart, never as a classic chart of the same slug', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'linked-composer-'),
        );
        const page = { missingIds: [], spaces: [], offset: 1, total: 1 };
        vi.mocked(lightdashApi).mockImplementation(async ({ url }) => {
            if (url.startsWith('/api/v1/health'))
                return { version: '0.0.0' } as never;
            if (url === '/api/v1/projects/project-uuid')
                return { name: 'Test project' } as never;
            if (url.includes('/code/dashboards?'))
                return {
                    ...page,
                    dashboards: [
                        {
                            contentType: ContentAsCodeType.DASHBOARD,
                            version: 1,
                            slug: 'ops',
                            name: 'Ops',
                            spaceSlug: 'shared',
                            tabs: [],
                            tiles: [
                                {
                                    type: 'composer_chart',
                                    properties: {
                                        title: 'A',
                                        chartSlug: 'orders',
                                    },
                                },
                                {
                                    type: 'saved_chart',
                                    properties: { chartSlug: 'classic-a' },
                                },
                            ],
                        },
                    ],
                } as never;
            if (url.includes('/code/composerCharts?'))
                return { ...page, composerCharts: [] } as never;
            if (url.includes('/code/charts?'))
                return { ...page, charts: [] } as never;
            if (url.includes('/code/sqlCharts?'))
                return { ...page, sqlCharts: [] } as never;
            throw new Error(`Unexpected request: ${url}`);
        });

        try {
            await downloadHandler(
                makeDownloadHandlerOptions({
                    dashboards: ['ops'],
                    skipCharts: false,
                    skipDashboards: false,
                    path: tmpDir,
                }),
            );

            const urls = vi
                .mocked(lightdashApi)
                .mock.calls.map(([{ url }]) => url);
            const requested = (route: string) =>
                urls
                    .filter((url) => url.includes(`/code/${route}?`))
                    .map((url) =>
                        new URL(url, 'http://x').searchParams.getAll('ids'),
                    );
            expect(requested('composerCharts')).toEqual([['orders']]);
            expect(requested('charts')).toEqual([['classic-a']]);
            expect(requested('sqlCharts')).toEqual([['classic-a']]);
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });
});

describe('downloadHandler failures', () => {
    const unavailableError = new LightdashError({
        message:
            "Unable to initialize service 'aiAgentCoderService' - no factory or provider.",
        name: 'MissingConfigError',
        statusCode: 422,
        data: {},
    });

    beforeEach(() => {
        vi.mocked(lightdashApi).mockReset();
    });

    it('continues to scheduled content after implicitly skipping unavailable AI agents', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'include-all-download-test-'),
        );
        vi.mocked(lightdashApi).mockImplementation(async ({ url }) => {
            if (url.startsWith('/api/v1/health')) {
                return { version: '0.0.0' } as never;
            }
            if (url === '/api/v1/projects/project-uuid') {
                return { name: 'Test project' } as never;
            }
            if (url.includes('/code/virtualViews')) {
                return {
                    virtualViews: [],
                    skipped: [],
                    missingSlugs: [],
                } as never;
            }
            if (
                url.includes('/code/aiAgents') ||
                url.includes('/code/homepages')
            ) {
                throw unavailableError;
            }
            if (url.includes('/code/alerts')) {
                return { alerts: [], skipped: [] } as never;
            }
            if (url.includes('/code/scheduledDeliveries')) {
                return { scheduledDeliveries: [], skipped: [] } as never;
            }
            if (url.includes('/code/googleSheets')) {
                return { googleSheetsSyncs: [], skipped: [] } as never;
            }
            if (
                url.includes('/code/externalConnections') ||
                url.includes('/code/liveSources')
            ) {
                throw unavailableError;
            }
            if (url.includes('/code/documents')) {
                throw new LightdashError({
                    message: 'Documents are not enabled',
                    name: 'ForbiddenError',
                    statusCode: 403,
                    data: {},
                });
            }
            if (url.includes('/ee/projects/project-uuid/apps')) {
                throw unavailableError;
            }
            throw new Error(`Unexpected request: ${url}`);
        });

        try {
            await expect(
                downloadHandler(
                    makeDownloadHandlerOptions({
                        includeAll: true,
                        path: tmpDir,
                    }),
                ),
            ).resolves.toBeUndefined();

            expect(vi.mocked(lightdashApi)).toHaveBeenCalledWith(
                expect.objectContaining({
                    url: expect.stringContaining('/code/scheduledDeliveries'),
                }),
            );
            expect(LightdashAnalytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'download.completed',
                    properties: expect.objectContaining({
                        agentsNum: 0,
                        alertsNum: 0,
                        scheduledDeliveriesNum: 0,
                        googleSheetsNum: 0,
                        virtualViewsNum: 0,
                        externalConnectionsNum: 0,
                        liveSourcesNum: 0,
                        documentsNum: 0,
                        appsNum: 0,
                    }),
                }),
            );
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('rethrows fatal project download errors', async () => {
        vi.mocked(lightdashApi).mockImplementation(async ({ url }) => {
            if (url.startsWith('/api/v1/health')) {
                return { version: '0.0.0' } as never;
            }
            if (url === '/api/v1/projects/project-uuid') {
                return { name: 'Test project' } as never;
            }
            if (url.includes('/code/aiAgents')) {
                throw unavailableError;
            }
            throw new Error(`Unexpected request: ${url}`);
        });

        await expect(
            downloadHandler(
                makeDownloadHandlerOptions({
                    agents: ['sales-agent'],
                }),
            ),
        ).rejects.toBe(unavailableError);
    });
});

describe('uploadHandler failures', () => {
    beforeEach(() => {
        vi.mocked(lightdashApi).mockReset();
        vi.mocked(getContentAsCodeUploadPermissions).mockReset();
    });

    it('rethrows fatal project upload errors', async () => {
        const fatalError = new Error('Failed to load dbt credentials');
        vi.mocked(lightdashApi).mockResolvedValue({
            version: '0.0.0',
        } as never);
        vi.mocked(getContentAsCodeUploadPermissions).mockRejectedValueOnce(
            fatalError,
        );

        await expect(
            uploadHandler(makeDownloadHandlerOptions({})),
        ).rejects.toBe(fatalError);
    });
});

describe('readAiAgentFiles', () => {
    let tmpDir: string;

    beforeEach(async () => {
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-code-test-'));
        await fs.mkdir(path.join(tmpDir, 'ai-agents'));
    });

    afterEach(async () => {
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('rejects YAML files with an invalid AI agent content type', async () => {
        await fs.writeFile(
            path.join(tmpDir, 'ai-agents', 'invalid.yml'),
            'contentType: ai_agnet\nslug: invalid-agent\n',
        );

        await expect(readAiAgentFiles(tmpDir)).rejects.toThrow(
            'Invalid contentType in AI agent file',
        );
    });

    it('reads evaluation suites nested in an AI agent file', async () => {
        await fs.writeFile(
            path.join(tmpDir, 'ai-agents', 'revenue-agent.yml'),
            [
                'contentType: ai_agent',
                'version: 1',
                'slug: revenue-agent',
                'evaluations:',
                '  - title: Core regression suite',
                '    prompts:',
                '      - prompt: What was revenue last month?',
                '        expectedResponse: Uses the certified revenue metric.',
                '',
            ].join('\n'),
        );

        const agents = await readAiAgentFiles(tmpDir);

        expect(agents[0].evaluations).toEqual([
            {
                title: 'Core regression suite',
                prompts: [
                    {
                        prompt: 'What was revenue last month?',
                        expectedResponse: 'Uses the certified revenue metric.',
                    },
                ],
            },
        ]);
    });
});

describe('upsertAiAgents', () => {
    let tmpDir: string;
    const unavailableError = new LightdashError({
        message:
            "Unable to initialize service 'aiAgentCoderService' - no factory or provider.",
        name: 'MissingConfigError',
        statusCode: 422,
        data: {},
    });

    beforeEach(async () => {
        vi.mocked(lightdashApi).mockReset();
        vi.spyOn(GlobalState, 'log').mockImplementation(() => undefined);
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-upload-test-'));
        await fs.mkdir(path.join(tmpDir, 'ai-agents'));
        await fs.writeFile(
            path.join(tmpDir, 'ai-agents', 'revenue-agent.yml'),
            [
                'contentType: ai_agent',
                'version: 1',
                'slug: revenue-agent',
                '',
            ].join('\n'),
        );
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    it('skips unavailable AI agents when their upload is implicit', async () => {
        vi.mocked(lightdashApi).mockRejectedValueOnce(unavailableError);

        await expect(
            upsertAiAgents('project-uuid', [], {}, false, tmpDir, true),
        ).resolves.toStrictEqual({});

        expect(GlobalState.log).toHaveBeenCalledWith(
            expect.stringContaining('Skipping AI agents'),
        );
    });

    it('reports an invalid audience on an implicit agent upload', async () => {
        vi.mocked(lightdashApi).mockRejectedValueOnce(
            new LightdashError({
                statusCode: 422,
                name: 'ValidateError',
                message: 'Invalid access mode',
                data: {},
            }),
        );
        await expect(
            upsertAiAgents('project-uuid', [], {}, false, tmpDir, true),
        ).rejects.toThrow('Invalid access mode');
    });

    it('fails when unavailable AI agents were selected explicitly', async () => {
        vi.mocked(lightdashApi).mockRejectedValueOnce(unavailableError);

        await expect(
            upsertAiAgents(
                'project-uuid',
                ['revenue-agent'],
                {},
                false,
                tmpDir,
                false,
            ),
        ).rejects.toBe(unavailableError);
    });
});

describe('shouldDownloadAiAgents', () => {
    it('does not download AI agents by default', () => {
        expect(
            shouldDownloadAiAgents({
                agents: [],
                includeAgents: false,
                includeAll: false,
            }),
        ).toBe(false);
    });

    it.each([
        { agents: [], includeAgents: true, includeAll: false },
        { agents: ['sales-agent'], includeAgents: false, includeAll: false },
        { agents: [], includeAgents: false, includeAll: true },
    ])('downloads AI agents when explicitly selected', (options) => {
        expect(shouldDownloadAiAgents(options)).toBe(true);
    });

    it('does not download AI agents in apps-only mode', () => {
        expect(
            shouldDownloadAiAgents({
                agents: ['sales-agent'],
                includeAgents: true,
                includeAll: true,
                appsOnly: true,
            }),
        ).toBe(false);
    });
});

describe('space files', () => {
    const accessSpace = (slug: string): SpaceAsCode =>
        ({
            contentType: 'space',
            version: 1,
            spaceName: slug,
            slug,
            access: {
                inheritParentPermissions: false,
                projectMemberAccessRole: null,
                users: [],
                groups: [],
            },
        }) as SpaceAsCode;

    beforeEach(() => {
        vi.mocked(lightdashApi).mockReset();
    });

    const embeddedSpaceResponse = (spaceName: string) => ({
        charts: [makeChart([])],
        languageMap: undefined,
        missingIds: [],
        offset: 1,
        spaces: [
            {
                contentType: ContentAsCodeType.SPACE,
                spaceName,
                slug: 'test-space',
            },
        ],
        total: 1,
    });

    it('writes new flat space files under spaces by default', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-flat-folder-'),
        );
        try {
            await writeSpaceFiles(
                [accessSpace('finance')],
                'project',
                tmpDir,
                'flat',
            );

            await expect(
                fs.readFile(
                    path.join(tmpDir, 'spaces', 'finance.space.yml'),
                    'utf-8',
                ),
            ).resolves.toContain('slug: finance');
            await expect(
                fs.access(path.join(tmpDir, 'finance.space.yml')),
            ).rejects.toMatchObject({ code: 'ENOENT' });
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('supports the legacy root-spaces flat layout', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-root-layout-'),
        );
        try {
            await writeSpaceFiles(
                [accessSpace('finance')],
                'project',
                tmpDir,
                'flat',
                'root',
            );

            await expect(
                fs.readFile(path.join(tmpDir, 'finance.space.yml'), 'utf-8'),
            ).resolves.toContain('slug: finance');
            await expect(
                fs.access(path.join(tmpDir, 'spaces')),
            ).rejects.toMatchObject({ code: 'ENOENT' });
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('preserves existing access when filtered metadata updates a space file', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-filtered-policy-'),
        );
        vi.mocked(lightdashApi).mockResolvedValue(
            embeddedSpaceResponse('Updated finance') as never,
        );
        const existingFile = path.join(tmpDir, 'finance.space.yml');
        await fs.writeFile(
            existingFile,
            `access:
  groups: []
  inheritParentPermissions: false
  projectMemberAccessRole: null
  users:
    - email: owner@example.com
      role: admin
contentType: space
slug: test-space
spaceName: Finance
version: 1
`,
        );

        try {
            const onProgress = vi.fn();
            await downloadContent(
                ['pivoted-chart'],
                'charts',
                'project-uuid',
                'project',
                tmpDir,
                false,
                false,
                false,
                false,
                false,
                onProgress,
            );

            expect(onProgress).toHaveBeenCalledWith('1 of 1 charts downloaded');

            await expect(readSpaceFiles(tmpDir)).resolves.toEqual([
                expect.objectContaining({
                    filePath: existingFile,
                    space: {
                        contentType: 'space',
                        version: 1,
                        spaceName: 'Updated finance',
                        slug: 'test-space',
                        access: {
                            inheritParentPermissions: false,
                            projectMemberAccessRole: null,
                            users: [
                                {
                                    email: 'owner@example.com',
                                    role: SpaceMemberRole.ADMIN,
                                },
                            ],
                            groups: [],
                        },
                    },
                }),
            ]);
            await expect(
                fs.access(
                    path.join(tmpDir, 'spaces', 'updated-finance.space.yml'),
                ),
            ).rejects.toMatchObject({ code: 'ENOENT' });
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('writes nested definitions inside each full space path', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-nested-layout-'),
        );
        try {
            await writeSpaceFiles(
                [
                    { ...accessSpace('parent'), spaceName: 'Parent' },
                    {
                        ...accessSpace('parent/child'),
                        spaceName: 'Child',
                    },
                ],
                'project',
                tmpDir,
                'nested',
            );

            await expect(
                fs.readFile(
                    path.join(tmpDir, 'project', 'parent', 'parent.space.yml'),
                    'utf-8',
                ),
            ).resolves.toContain('slug: parent');
            await expect(
                fs.readFile(
                    path.join(
                        tmpDir,
                        'project',
                        'parent',
                        'child',
                        'child.space.yml',
                    ),
                    'utf-8',
                ),
            ).resolves.toContain('slug: parent/child');
            await expect(
                fs.access(path.join(tmpDir, 'spaces')),
            ).rejects.toMatchObject({ code: 'ENOENT' });
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('downloads metadata-only spaces when access cannot be exported', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-metadata-fallback-'),
        );
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        await fs.writeFile(
            path.join(tmpDir, 'finance.space.yml'),
            `access:
  groups: []
  inheritParentPermissions: false
  projectMemberAccessRole: null
  users: []
contentType: space
slug: finance
spaceName: Finance
version: 1
`,
        );
        vi.mocked(lightdashApi).mockResolvedValue({
            spaces: [
                {
                    contentType: ContentAsCodeType.SPACE,
                    spaceName: 'Finance',
                    slug: 'finance',
                },
            ],
            skipped: [
                {
                    slug: 'finance',
                    reason: 'Direct access contains a user without a portable organization identity',
                },
            ],
        });

        try {
            await expect(
                downloadSpaces('project-uuid', 'Project', tmpDir),
            ).resolves.toBe(1);
            await expect(readSpaceFiles(tmpDir)).resolves.toEqual([
                expect.objectContaining({
                    space: {
                        contentType: 'space',
                        spaceName: 'Finance',
                        slug: 'finance',
                    },
                }),
            ]);
            const downloadedFile = await fs.readFile(
                path.join(tmpDir, 'finance.space.yml'),
                'utf-8',
            );
            expect(downloadedFile).not.toContain('access:');
            expect(downloadedFile).not.toContain('version:');
            await expect(
                fs.access(path.join(tmpDir, 'spaces', 'finance.space.yml')),
            ).rejects.toMatchObject({ code: 'ENOENT' });
            expect(logSpy).toHaveBeenCalledWith(
                expect.stringContaining(
                    'Downloaded space "finance" without access',
                ),
            );
            expect(logSpy).not.toHaveBeenCalledWith(
                expect.stringContaining('Skipped space "finance"'),
            );
        } finally {
            logSpy.mockRestore();
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('accepts legacy metadata-only files without a version', () => {
        expect(
            validateSpaceIdentity(
                {
                    contentType: 'space',
                    spaceName: 'Finance',
                    slug: 'company/finance',
                },
                'finance.space.yml',
            ),
        ).toEqual({
            contentType: 'space',
            spaceName: 'Finance',
            slug: 'company/finance',
        });
    });

    it('reads legacy space names without validating access policy', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-name-test-'),
        );
        try {
            await fs.writeFile(
                path.join(tmpDir, 'finance.space.yml'),
                `access:
  unsupported: true
contentType: space
spaceName: Finance operations
slug: finance
version: 99
`,
            );
            await fs.writeFile(
                path.join(tmpDir, 'invalid.space.yml'),
                'contentType: [invalid\n',
            );

            await expect(readSpaceFiles(tmpDir)).rejects.toThrow(
                'Invalid version',
            );
            await expect(readSpaceNames(tmpDir)).resolves.toEqual({
                finance: 'Finance operations',
            });
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('requires version 1 when access is present', () => {
        expect(() =>
            validateSpaceIdentity(
                {
                    contentType: 'space',
                    spaceName: 'Finance',
                    slug: 'finance',
                    access: {
                        inheritParentPermissions: false,
                        projectMemberAccessRole: null,
                        users: [],
                        groups: [],
                    },
                },
                'finance.space.yml',
            ),
        ).toThrow('version 1 is required when access is present');
    });

    it('keeps explicit service account grants and clears in space files', () => {
        const parse = (serviceAccounts: unknown) =>
            validateSpaceIdentity(
                {
                    contentType: 'space',
                    version: 1,
                    spaceName: 'Finance',
                    slug: 'finance',
                    access: {
                        inheritParentPermissions: false,
                        projectMemberAccessRole: null,
                        users: [],
                        groups: [],
                        serviceAccounts,
                    },
                },
                'finance.space.yml',
            ).access?.serviceAccounts;
        const grant = { slug: 'ci', role: SpaceMemberRole.EDITOR };
        expect(parse([grant])).toEqual([grant]);
        expect(parse([])).toEqual([]);
    });

    it('normalizes emails and rejects duplicate principals', () => {
        const parsed = validateSpaceIdentity(
            {
                contentType: 'space',
                version: 1,
                spaceName: 'Finance',
                slug: 'finance',
                access: {
                    inheritParentPermissions: false,
                    projectMemberAccessRole: SpaceMemberRole.VIEWER,
                    users: [
                        {
                            email: ' Alice@Example.com ',
                            role: SpaceMemberRole.ADMIN,
                        },
                    ],
                    groups: [
                        {
                            name: 'Finance team',
                            role: SpaceMemberRole.EDITOR,
                        },
                    ],
                },
            },
            'finance.space.yml',
        );

        expect(parsed.access?.users).toEqual([
            { email: 'alice@example.com', role: SpaceMemberRole.ADMIN },
        ]);

        expect(() =>
            validateSpaceIdentity(
                {
                    ...parsed,
                    access: {
                        ...parsed.access,
                        users: [
                            {
                                email: 'alice@example.com',
                                role: SpaceMemberRole.ADMIN,
                            },
                            {
                                email: 'ALICE@example.com',
                                role: SpaceMemberRole.VIEWER,
                            },
                        ],
                    },
                },
                'finance.space.yml',
            ),
        ).toThrow('Duplicate user email "alice@example.com"');

        expect(() =>
            validateSpaceIdentity(
                {
                    ...parsed,
                    access: {
                        ...parsed.access,
                        groups: [
                            {
                                name: 'Finance team',
                                role: SpaceMemberRole.EDITOR,
                            },
                            {
                                name: 'Finance team',
                                role: SpaceMemberRole.VIEWER,
                            },
                        ],
                    },
                },
                'finance.space.yml',
            ),
        ).toThrow('Duplicate group name "Finance team"');
    });

    it('reads nested definitions parent-first', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-test-'),
        );
        try {
            await fs.mkdir(path.join(tmpDir, 'nested'));
            await fs.writeFile(
                path.join(tmpDir, 'nested', 'child.space.yml'),
                `contentType: space\nspaceName: Child\nslug: parent/child\n`,
            );
            await fs.writeFile(
                path.join(tmpDir, 'parent.space.yml'),
                `contentType: space\nspaceName: Parent\nslug: parent\n`,
            );

            await expect(readSpaceFiles(tmpDir)).resolves.toEqual([
                expect.objectContaining({
                    space: expect.objectContaining({ slug: 'parent' }),
                }),
                expect.objectContaining({
                    space: expect.objectContaining({ slug: 'parent/child' }),
                }),
            ]);
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('rejects non-canonical and colliding normalized paths', () => {
        expect(() =>
            validateSpaceIdentity(
                {
                    contentType: 'space',
                    spaceName: 'Finance',
                    slug: 'Parent_With.Space',
                },
                'finance.space.yml',
            ),
        ).toThrow('canonical lowercase slash-separated path');

        expect(() =>
            assertUniqueSpacePaths([
                {
                    filePath: 'one.space.yml',
                    space: accessSpace('parent-child'),
                },
                {
                    filePath: 'two.space.yml',
                    space: {
                        ...accessSpace('parent-child'),
                        slug: 'parent_child',
                    },
                },
            ]),
        ).toThrow('resolve to the same normalized path');
    });

    it('uses deterministic collision-safe flat filenames', () => {
        const spaces = [
            { ...accessSpace('finance-a'), spaceName: 'Finance!' },
            { ...accessSpace('finance-b'), spaceName: 'Finance?' },
        ];

        const first = getFlatSpaceFileNames(spaces);
        expect(first).toEqual(
            getFlatSpaceFileNames([...spaces].reverse()).reverse(),
        );
        expect(new Set(first).size).toBe(2);
        expect(
            first.every((fileName) =>
                /^finance-[a-f0-9]{8}\.space\.yml$/.test(fileName),
            ),
        ).toBe(true);
    });

    it('never overwrites an existing filename owned by another slug', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-protected-file-'),
        );
        const protectedContent =
            'contentType: space\nspaceName: Existing\nslug: existing\n';
        try {
            await fs.writeFile(
                path.join(tmpDir, 'finance.space.yml'),
                protectedContent,
            );
            await writeSpaceFiles(
                [
                    {
                        ...accessSpace('new-finance'),
                        spaceName: 'Finance',
                    },
                ],
                'project',
                tmpDir,
                'flat',
            );

            await expect(
                fs.readFile(path.join(tmpDir, 'finance.space.yml'), 'utf-8'),
            ).resolves.toBe(protectedContent);
            const newSpaceFile = (await fs.readdir(tmpDir)).find(
                (fileName) =>
                    fileName !== 'finance.space.yml' &&
                    fileName.endsWith('.space.yml'),
            );
            expect(newSpaceFile).toBeDefined();
            expect(
                await fs.readFile(path.join(tmpDir, newSpaceFile!), 'utf-8'),
            ).toContain('slug: new-finance');
            await expect(
                fs.access(path.join(tmpDir, 'spaces')),
            ).rejects.toMatchObject({ code: 'ENOENT' });
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('uses the legacy root layout for new slugs when a root space file exists', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-mixed-layout-'),
        );
        try {
            await fs.writeFile(
                path.join(tmpDir, 'finance.space.yml'),
                'contentType: space\nspaceName: Old finance\nslug: finance\n',
            );
            await writeSpaceFiles(
                [
                    { ...accessSpace('finance'), spaceName: 'New finance' },
                    { ...accessSpace('operations'), spaceName: 'Operations' },
                ],
                'project',
                tmpDir,
                'flat',
            );

            await expect(
                fs.readFile(path.join(tmpDir, 'finance.space.yml'), 'utf-8'),
            ).resolves.toContain('spaceName: New finance');
            await expect(
                fs.readFile(path.join(tmpDir, 'operations.space.yml'), 'utf-8'),
            ).resolves.toContain('slug: operations');
            await expect(
                fs.access(path.join(tmpDir, 'spaces')),
            ).rejects.toMatchObject({ code: 'ENOENT' });
            expect(
                (await readSpaceFiles(tmpDir)).map(({ space }) => space.slug),
            ).toEqual(['finance', 'operations']);
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('rejects duplicate existing slugs across layouts before writing', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-duplicate-layout-'),
        );
        try {
            await fs.mkdir(path.join(tmpDir, 'spaces'));
            const duplicate =
                'contentType: space\nspaceName: Finance\nslug: finance\n';
            await fs.writeFile(
                path.join(tmpDir, 'finance.space.yml'),
                duplicate,
            );
            await fs.writeFile(
                path.join(tmpDir, 'spaces', 'finance.space.yml'),
                duplicate,
            );

            await expect(
                writeSpaceFiles(
                    [accessSpace('operations')],
                    'project',
                    tmpDir,
                    'flat',
                ),
            ).rejects.toThrow(
                'Multiple existing space files use slug "finance"',
            );
            await expect(
                fs.access(path.join(tmpDir, 'spaces', 'operations.space.yml')),
            ).rejects.toMatchObject({ code: 'ENOENT' });
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('fails a space download when the space endpoint is unavailable', async () => {
        const tmpDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'space-code-api-failure-'),
        );
        vi.mocked(lightdashApi).mockRejectedValue(
            new Error('space endpoint unavailable'),
        );

        try {
            const error = await downloadSpaces(
                'project-uuid',
                'Project',
                tmpDir,
            ).catch((caughtError: unknown) => caughtError);

            expect(error).toMatchObject({
                name: 'SpaceAsCodeFetchError',
                message: 'space endpoint unavailable',
            });
            expect(shouldFallBackToEmbeddedSpaces(error, false)).toBe(true);
            expect(shouldFallBackToEmbeddedSpaces(error, true)).toBe(false);
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('uploads parent-first and aggregates API actions', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        vi.mocked(lightdashApi)
            .mockResolvedValueOnce({
                action: SpaceAsCodeAction.CREATE,
                warnings: ['A direct service-account grant will be removed'],
            } as never)
            .mockResolvedValueOnce({
                action: SpaceAsCodeAction.UPDATE,
            } as never);
        const changes = await upsertSpaces(
            'project-uuid',
            [
                { filePath: 'child.space.yml', space: accessSpace('a/b') },
                { filePath: 'parent.space.yml', space: accessSpace('a') },
            ],
            {},
            false,
            false,
        );

        expect(changes).toEqual({
            'spaces created': 1,
            'spaces updated': 1,
        });
        expect(logSpy).toHaveBeenCalledWith(
            expect.stringContaining(
                'A direct service-account grant will be removed',
            ),
        );
        expect(
            vi
                .mocked(lightdashApi)
                .mock.calls.map(
                    ([request]) =>
                        JSON.parse(
                            typeof request.body === 'string'
                                ? request.body
                                : '{}',
                        ).slug,
                ),
        ).toEqual(['a', 'a/b']);
        logSpy.mockRestore();
    });

    it('omits access and warns when skip-space-access is enabled', async () => {
        const logSpy = vi
            .spyOn(GlobalState, 'log')
            .mockImplementation(() => undefined);
        vi.mocked(lightdashApi).mockResolvedValueOnce({
            action: SpaceAsCodeAction.CREATE,
        } as never);

        await upsertSpaces(
            'project-uuid',
            [{ filePath: 'space.space.yml', space: accessSpace('finance') }],
            {},
            false,
            true,
            true,
        );

        const [request] = vi.mocked(lightdashApi).mock.calls[0];
        expect(JSON.parse(String(request.body))).toEqual({
            contentType: 'space',
            version: 1,
            spaceName: 'finance',
            slug: 'finance',
        });
        expect(request.url).toContain('publicSpaceCreate=true');
        expect(logSpy).toHaveBeenCalledWith(
            expect.stringContaining(
                'Existing destination access will be preserved',
            ),
        );
        logSpy.mockRestore();
    });

    it.each([
        'User example@lightdash.com is not a member of this organization',
        'Group finance does not exist in this organization',
    ])(
        'suggests skip-space-access when a destination identity is missing: %s',
        async (errorMessage) => {
            const logSpy = vi
                .spyOn(GlobalState, 'log')
                .mockImplementation(() => undefined);
            vi.mocked(lightdashApi).mockRejectedValueOnce(
                new Error(errorMessage),
            );

            await expect(
                upsertSpaces(
                    'project-uuid',
                    [
                        {
                            filePath: 'space.space.yml',
                            space: accessSpace('finance'),
                        },
                    ],
                    {},
                    false,
                    false,
                ),
            ).rejects.toThrow('content upload was not started');
            expect(logSpy).toHaveBeenCalledWith(
                expect.stringContaining(
                    'Hint: use --skip-space-access to upload the space without applying its access policy.',
                ),
            );
            logSpy.mockRestore();
        },
    );

    it('treats missing spaces and descendants as nonfatal with skip-space-create', async () => {
        vi.mocked(lightdashApi)
            .mockRejectedValueOnce(
                new LightdashError({
                    message: 'Space a does not exist, skipping creation',
                    name: 'NotFoundError',
                    statusCode: 404,
                    data: {},
                }),
            )
            .mockResolvedValueOnce({
                action: SpaceAsCodeAction.NO_CHANGES,
            } as never);

        await expect(
            upsertSpaces(
                'project-uuid',
                [
                    { filePath: 'child.space.yml', space: accessSpace('a/b') },
                    { filePath: 'other.space.yml', space: accessSpace('z') },
                    { filePath: 'parent.space.yml', space: accessSpace('a') },
                ],
                {},
                true,
                false,
            ),
        ).resolves.toEqual({
            'spaces skipped': 2,
            'spaces unchanged': 1,
        });
        expect(lightdashApi).toHaveBeenCalledTimes(2);
        expect(
            vi
                .mocked(lightdashApi)
                .mock.calls.map(
                    ([request]) =>
                        JSON.parse(
                            typeof request.body === 'string'
                                ? request.body
                                : '{}',
                        ).slug,
                ),
        ).toEqual(['a', 'z']);
    });

    it('skips descendants after a parent failure and blocks content', async () => {
        const summarySpy = vi
            .spyOn(console, 'info')
            .mockImplementation(() => undefined);
        vi.mocked(lightdashApi)
            .mockRejectedValueOnce(new Error('parent rejected'))
            .mockResolvedValueOnce({
                action: SpaceAsCodeAction.CREATE,
            } as never);
        const changes: Record<string, number> = {};

        await expect(
            upsertSpaces(
                'project-uuid',
                [
                    { filePath: 'child.space.yml', space: accessSpace('a/b') },
                    { filePath: 'other.space.yml', space: accessSpace('z') },
                    { filePath: 'parent.space.yml', space: accessSpace('a') },
                ],
                changes,
                false,
                false,
            ),
        ).rejects.toThrow('content upload was not started');
        expect(lightdashApi).toHaveBeenCalledTimes(2);
        expect(changes).toEqual({
            'spaces with errors': 1,
            'spaces created': 1,
            'spaces dependency skipped': 1,
        });
        expect(summarySpy.mock.calls.map(([message]) => message)).toEqual([
            'Total spaces with errors: 1 ',
            'Total spaces created: 1 ',
            'Total spaces dependency skipped: 1 ',
        ]);
        summarySpy.mockRestore();
    });
});

describe('parseContentFilters', () => {
    const { parseContentFilters } = testHelpers;

    it('passes slugs and uuids through untouched', () => {
        expect(
            parseContentFilters([
                'sales-overview',
                '00000000-0000-0000-0000-000000000001',
            ]),
        ).toBe('?ids=sales-overview&ids=00000000-0000-0000-0000-000000000001');
    });

    it('extracts uuids from legacy app urls', () => {
        expect(
            parseContentFilters([
                'https://app.lightdash.cloud/projects/00000000-0000-0000-0000-0000000000aa/dashboards/00000000-0000-0000-0000-000000000001/view',
                'https://app.lightdash.cloud/projects/00000000-0000-0000-0000-0000000000aa/saved/00000000-0000-0000-0000-000000000002',
            ]),
        ).toBe(
            '?ids=00000000-0000-0000-0000-000000000001&ids=00000000-0000-0000-0000-000000000002',
        );
    });

    it('extracts slugs from app urls that use project and content slugs', () => {
        expect(
            parseContentFilters([
                'https://app.lightdash.cloud/projects/jaffle-shop/dashboards/daily-sales/view',
                'https://app.lightdash.cloud/projects/jaffle-shop/saved/monthly-revenue/view?tab=1',
                'https://app.lightdash.cloud/projects/jaffle-shop/dashboards/sales-overview/view/tabs/some-tab',
            ]),
        ).toBe('?ids=daily-sales&ids=monthly-revenue&ids=sales-overview');
    });
});

it('downloads with an agent credential and never saves the metadata notice preference', async () => {
    vi.clearAllMocks();
    const directory = await fs.mkdtemp(
        path.join(os.tmpdir(), 'agent-download-'),
    );
    vi.stubEnv('LIGHTDASH_AGENT_CONNECTION', 'work');
    vi.spyOn(
        await import('./dbt/apiClient'),
        'checkLightdashVersion',
    ).mockResolvedValueOnce(undefined);
    const slot = slotFixture();
    selected.credential.mockResolvedValue({
        kind: 'agent_connection',
        token: 'agent',
        slot,
    });
    const config = { user: {}, context: { serverUrl: 'https://example.com' } };
    vi.mocked(getConfig).mockResolvedValue(config);
    vi.mocked(lightdashApi).mockImplementation(async ({ url }) => {
        if (url.startsWith('/api/v1/health'))
            return { version: '2.0.0' } as never;
        if (url === '/api/v1/projects/11111111-1111-4111-8111-111111111111')
            return {
                projectUuid: '11111111-1111-4111-8111-111111111111',
                name: 'Project',
            } as never;
        throw new Error(`Unexpected request ${url}`);
    });
    try {
        await downloadHandler(
            makeDownloadHandlerOptions({
                project: '11111111-1111-4111-8111-111111111111',
                path: directory,
            }),
        );
        expect(setAnswer).not.toHaveBeenCalled();
        expect(selected.credential).toHaveBeenCalled();
        expect(await fs.readdir(directory)).toContain(
            '.lightdash-metadata.json',
        );
        expect(
            vi.mocked(lightdashApi).mock.calls.map(([props]) => props.url),
        ).toEqual(['/api/v1/projects/11111111-1111-4111-8111-111111111111']);
    } finally {
        vi.unstubAllEnvs();
        await fs.rm(directory, { recursive: true, force: true });
    }
});

describe('writeSpaceContent', () => {
    let tmpDir: string;

    beforeEach(async () => {
        vi.spyOn(GlobalState, 'debug').mockImplementation(() => undefined);
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'download-test-'));
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    const chart = (slug: string): ChartAsCode =>
        ({
            slug,
            name: slug,
            spaceSlug: 'finance',
            chartConfig: { type: ChartType.TABLE, config: {} },
        }) as unknown as ChartAsCode;

    it('skips a chart whose slug does not fit in a file name and keeps downloading the rest', async () => {
        const longSlug = `${'orders-by-'.repeat(28)}customer`;
        const info = vi
            .spyOn(console, 'info')
            .mockImplementation(() => undefined);

        const entries = await writeSpaceContent({
            projectName: 'project',
            spaceSlug: 'finance',
            folder: 'charts',
            contentType: 'chart',
            contentInSpace: [
                { item: chart('orders'), index: 0 },
                { item: chart(longSlug), index: 1 },
                { item: chart('revenue'), index: 2 },
            ],
            contentAsCode: { charts: [] } as never,
            customPath: tmpDir,
            languageMap: false,
            folderScheme: 'flat',
            stripPivotSeries: false,
        });

        expect(longSlug.length).toBeGreaterThan(255);
        expect(entries.map(({ slug }) => slug)).toEqual(['orders', 'revenue']);
        expect((await fs.readdir(path.join(tmpDir, 'charts'))).sort()).toEqual([
            'orders.yml',
            'revenue.yml',
        ]);
        expect(info).toHaveBeenCalledWith(
            expect.stringContaining(
                `lightdash slug-update --type chart --from "${longSlug}"`,
            ),
        );
    });

    it('accounts for the language map suffix when deciding whether a slug fits', async () => {
        const slug = 'a'.repeat(245);
        vi.spyOn(console, 'info').mockImplementation(() => undefined);

        const withoutMap = await writeSpaceContent({
            projectName: 'project',
            spaceSlug: 'finance',
            folder: 'charts',
            contentType: 'chart',
            contentInSpace: [{ item: chart(slug), index: 0 }],
            contentAsCode: { charts: [] } as never,
            customPath: tmpDir,
            languageMap: false,
            folderScheme: 'flat',
            stripPivotSeries: false,
        });
        const withMap = await writeSpaceContent({
            projectName: 'project',
            spaceSlug: 'finance',
            folder: 'charts',
            contentType: 'chart',
            contentInSpace: [{ item: chart(slug), index: 0 }],
            contentAsCode: { charts: [], languageMap: [{}] } as never,
            customPath: tmpDir,
            languageMap: true,
            folderScheme: 'flat',
            stripPivotSeries: false,
        });

        expect(withoutMap).toHaveLength(1);
        expect(withMap).toHaveLength(0);
    });
});
