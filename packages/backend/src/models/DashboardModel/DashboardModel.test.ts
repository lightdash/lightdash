import {
    AnyType,
    CreateDashboardMarkdownTile,
    DashboardTileTypes,
    deepEqual,
    NotFoundError,
    ParameterError,
    type DashboardParameterControl,
} from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient, RawQuery, Tracker } from 'knex-mock-client';
import { FunctionQueryMatcher } from 'knex-mock-client/types/mock-client';
import { ComposerChartsTableName } from '../../database/entities/composerCharts';
import { ContentDraftsTableName } from '../../database/entities/contentDrafts';
import { ContentReviewRequestsTableName } from '../../database/entities/contentReviewRequests';
import {
    DashboardsTableName,
    DashboardTabsTableName,
    DashboardTileChartTableName,
    DashboardTileLoomsTableName,
    DashboardTileMarkdownsTableName,
    DashboardTilesTableName,
    DashboardVersionsTableName,
    DashboardViewsTableName,
} from '../../database/entities/dashboards';
import { DashboardSlugMappingsTableName } from '../../database/entities/dashboardSlugMappings';
import { OrganizationTableName } from '../../database/entities/organizations';
import { ProjectTableName } from '../../database/entities/projects';
import { SavedChartsTableName } from '../../database/entities/savedCharts';
import { SpaceTableName } from '../../database/entities/spaces';
import Logger from '../../logging/logger';
import { projectUuid } from '../ProjectModel/ProjectModel.mock';
import {
    assertValidParameterControls,
    DashboardModel,
    pruneConfigTileTargets,
} from './DashboardModel';
import {
    addDashboardVersion,
    addDashboardVersionWithAllTiles,
    addDashboardVersionWithoutChart,
    addDashboardVersionWithTileIds,
    createDashboard,
    dashboardEntry,
    dashboardTileEntry,
    dashboardTileWithSavedChartEntry,
    dashboardVersionEntry,
    dashboardViewEntry,
    dashboardWithVersionEntry,
    expectedAllDashboards,
    expectedDashboard,
    loomTileEntry,
    markdownTileEntry,
    savedChartEntry,
    spaceEntry,
    updateDashboard,
    user,
} from './DashboardModel.mock';

function queryMatcher(
    tableName: string,
    params: AnyType[] = [],
): FunctionQueryMatcher {
    return ({ sql, bindings }: RawQuery) =>
        sql.includes(tableName) &&
        params.length === bindings.length &&
        params.reduce(
            (valid, arg, index) => valid && deepEqual(bindings[index], arg),
            true,
        );
}

describe('DashboardModel', () => {
    const model = new DashboardModel({
        database: knex({ client: MockClient, dialect: 'pg' }),
    });
    const validDashboardUuid = '11111111-1111-4111-8111-111111111111';

    let tracker: Tracker;
    beforeAll(() => {
        tracker = getTracker();
    });
    afterEach(() => {
        tracker.reset();
    });

    test('should get dashboard summary by uuid', async () => {
        const dashboardUuid = 'dashboard-uuid';
        const summary = {
            projectUuid: 'project-uuid',
            organizationUuid: 'organization-uuid',
            spaceUuid: 'space-uuid',
        };

        tracker.on
            .select(
                ({ sql, bindings }: RawQuery) =>
                    sql.includes(DashboardsTableName) &&
                    bindings[0] === dashboardUuid,
            )
            .response([summary]);

        await expect(model.getSummaryByUuid(dashboardUuid)).resolves.toEqual(
            summary,
        );
        expect(tracker.history.select).toHaveLength(1);
        expect(tracker.history.select[0].sql).toContain(SpaceTableName);
        expect(tracker.history.select[0].sql).toContain(ProjectTableName);
        expect(tracker.history.select[0].sql).toContain(OrganizationTableName);
        expect(tracker.history.select[0].sql).not.toContain(
            DashboardVersionsTableName,
        );
    });

    test('scopes dashboard ownership reads and updates to the organization', async () => {
        const organizationUuid = 'organization-uuid';
        const fromUserUuid = 'previous-owner-uuid';
        const toUserUuid = 'new-owner-uuid';

        tracker.on.select(DashboardsTableName).response([]);
        tracker.on.update(DashboardsTableName).response(0);

        await expect(
            model.getDashboardsSummaryByOwner(organizationUuid, fromUserUuid),
        ).resolves.toEqual({ totalCount: 0, byProject: [] });
        await expect(
            model.updateOwnerByUser(
                organizationUuid,
                fromUserUuid,
                toUserUuid,
                [projectUuid],
            ),
        ).resolves.toBe(0);

        const [summaryQuery] = tracker.history.select;
        const [updateQuery] = tracker.history.update;
        for (const query of [summaryQuery, updateQuery]) {
            expect(query.sql).toContain(
                '"organizations"."organization_id" = "projects"."organization_id"',
            );
            expect(query.sql).toContain(
                '"organizations"."organization_uuid" =',
            );
            expect(query.bindings).toContain(organizationUuid);
        }
        expect(updateQuery.sql).toContain('"projects"."project_uuid" in');
        expect(updateQuery.bindings).toContain(projectUuid);
    });

    test('should throw when dashboard summary is not found', async () => {
        const dashboardUuid = 'dashboard-uuid';

        tracker.on
            .select(
                ({ sql, bindings }: RawQuery) =>
                    sql.includes(DashboardsTableName) &&
                    bindings[0] === dashboardUuid,
            )
            .response([]);

        await expect(
            model.getSummaryByUuid(dashboardUuid),
        ).rejects.toThrowError(NotFoundError);
    });

    const setupDashboardDetails = () => {
        tracker.on
            .select(
                queryMatcher(DashboardViewsTableName, [
                    dashboardWithVersionEntry.dashboard_version_id,
                ]),
            )
            .response([dashboardViewEntry]);
        tracker.on
            .select(
                queryMatcher(DashboardTilesTableName, [
                    dashboardWithVersionEntry.dashboard_version_id,
                ]),
            )
            .response([
                dashboardTileWithSavedChartEntry,
                loomTileEntry,
                markdownTileEntry,
            ]);
        tracker.on
            .select(
                queryMatcher(DashboardTabsTableName, [
                    dashboardWithVersionEntry.dashboard_version_id,
                    dashboardWithVersionEntry.dashboard_id,
                ]),
            )
            .response([]);
    };

    test('should get dashboard by uuid', async () => {
        tracker.on
            .select(
                queryMatcher(DashboardsTableName, [
                    true,
                    validDashboardUuid,
                    1,
                ]),
            )
            .response([
                {
                    ...dashboardWithVersionEntry,
                    dashboard_uuid: validDashboardUuid,
                    space_uuid: 'spaceUuid',
                    space_name: 'space name',
                },
            ]);
        setupDashboardDetails();

        const dashboard = await model.getByIdOrSlug(validDashboardUuid);

        expect(dashboard).toEqual({
            ...expectedDashboard,
            uuid: validDashboardUuid,
        });
        expect(tracker.history.select).toHaveLength(4);
        const [uuidQuery] = tracker.history.select;
        const whereClause = uuidQuery.sql.slice(
            uuidQuery.sql.indexOf(' where '),
        );
        expect(whereClause).toContain('"dashboards"."dashboard_uuid" = $');
        expect(whereClause).not.toContain('"dashboards"."slug"');
        expect(whereClause).not.toContain('exists');
    });

    describe('markdown tile content', () => {
        const unsafeContent =
            '<script>alert(1)</script><p onclick="alert(1)">Notes</p><iframe src="javascript:alert(1)"></iframe>';
        const cleanContent = '<p>Notes</p><iframe></iframe>';
        const fromTable =
            (tableName: string) =>
            ({ sql }: RawQuery) =>
                sql.includes(`from "${tableName}"`);
        const setupStoredDashboard = () => {
            tracker.on.select(fromTable(DashboardsTableName)).response([
                {
                    ...dashboardWithVersionEntry,
                    dashboard_uuid: validDashboardUuid,
                    space_uuid: 'spaceUuid',
                    space_name: 'space name',
                },
            ]);
            tracker.on
                .select(fromTable(DashboardViewsTableName))
                .response([dashboardViewEntry]);
            tracker.on
                .select(fromTable(DashboardTilesTableName))
                .response([{ ...markdownTileEntry, content: unsafeContent }]);
            tracker.on.select(fromTable(DashboardTabsTableName)).response([]);
        };

        test('is cleaned when a dashboard is read', async () => {
            setupStoredDashboard();

            const dashboard = await model.getByIdOrSlug(validDashboardUuid);

            expect(dashboard.tiles).toHaveLength(1);
            expect(dashboard.tiles[0].properties).toMatchObject({
                content: cleanContent,
            });
        });

        test('is cleaned when a dashboard version is read', async () => {
            setupStoredDashboard();

            const dashboard = await model.getVersionByUuid(
                validDashboardUuid,
                'version-uuid',
            );

            expect(dashboard.tiles).toHaveLength(1);
            expect(dashboard.tiles[0].properties).toMatchObject({
                content: cleanContent,
            });
        });

        test('is cleaned and reported when a dashboard is saved', async () => {
            const warn = vi.spyOn(Logger, 'warn').mockReturnValue(Logger);
            tracker.on
                .select(DashboardsTableName)
                .responseOnce([dashboardEntry]);
            tracker.on.select(SpaceTableName).responseOnce([spaceEntry]);
            tracker.on
                .insert(DashboardVersionsTableName)
                .responseOnce([dashboardVersionEntry]);
            tracker.on
                .insert(DashboardViewsTableName)
                .responseOnce([dashboardViewEntry]);
            tracker.on
                .insert(DashboardTilesTableName)
                .responseOnce([markdownTileEntry]);
            tracker.on.insert(DashboardTileMarkdownsTableName).responseOnce([]);
            tracker.on.update(DashboardViewsTableName).responseOnce([]);
            vi.spyOn(model, 'getByIdOrSlug').mockImplementationOnce(() =>
                Promise.resolve(expectedDashboard),
            );

            await model.addVersion(
                expectedDashboard.uuid,
                {
                    ...addDashboardVersion,
                    tiles: [
                        {
                            ...addDashboardVersionWithAllTiles.tiles[2],
                            uuid: 'markdown-tile-uuid',
                            properties: {
                                title: 'markdown title',
                                content: unsafeContent,
                            },
                        } as CreateDashboardMarkdownTile,
                    ],
                },
                user,
                projectUuid,
            );

            const markdownInsert = tracker.history.insert.find(({ sql }) =>
                sql.includes(DashboardTileMarkdownsTableName),
            );
            expect(markdownInsert?.bindings).toContain(cleanContent);
            expect(markdownInsert?.bindings).not.toContain(unsafeContent);
            expect(warn).toHaveBeenCalledWith(
                expect.stringMatching(
                    /markdown tile markdown-tile-uuid .*: <script>, onclick attribute, src URL$/,
                ),
            );
            warn.mockRestore();
        });

        const markdownScriptLink = '[x](javascript:alert(1))';

        test('is reported when saved with a script URL in markdown syntax', async () => {
            const warn = vi.spyOn(Logger, 'warn').mockReturnValue(Logger);
            tracker.on
                .select(DashboardsTableName)
                .responseOnce([dashboardEntry]);
            tracker.on.select(SpaceTableName).responseOnce([spaceEntry]);
            tracker.on
                .insert(DashboardVersionsTableName)
                .responseOnce([dashboardVersionEntry]);
            tracker.on
                .insert(DashboardViewsTableName)
                .responseOnce([dashboardViewEntry]);
            tracker.on
                .insert(DashboardTilesTableName)
                .responseOnce([markdownTileEntry]);
            tracker.on.insert(DashboardTileMarkdownsTableName).responseOnce([]);
            tracker.on.update(DashboardViewsTableName).responseOnce([]);
            vi.spyOn(model, 'getByIdOrSlug').mockImplementationOnce(() =>
                Promise.resolve(expectedDashboard),
            );

            await model.addVersion(
                expectedDashboard.uuid,
                {
                    ...addDashboardVersion,
                    tiles: [
                        {
                            ...addDashboardVersionWithAllTiles.tiles[2],
                            uuid: 'markdown-tile-uuid',
                            properties: {
                                title: 'markdown title',
                                content: markdownScriptLink,
                            },
                        } as CreateDashboardMarkdownTile,
                    ],
                },
                user,
                projectUuid,
            );

            const markdownInsert = tracker.history.insert.find(({ sql }) =>
                sql.includes(DashboardTileMarkdownsTableName),
            );
            expect(markdownInsert?.bindings).toContain(markdownScriptLink);
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn).toHaveBeenCalledWith(
                expect.stringMatching(
                    /^Saved markdown tile markdown-tile-uuid .* with a script URL in markdown syntax/,
                ),
            );
            warn.mockRestore();
        });
    });

    test('should get dashboard by current slug', async () => {
        tracker.on
            .select(
                queryMatcher(DashboardsTableName, [
                    expectedDashboard.slug,
                    projectUuid,
                    1,
                ]),
            )
            .responseOnce([{ dashboard_uuid: validDashboardUuid }]);
        tracker.on
            .select(
                queryMatcher(DashboardsTableName, [
                    true,
                    projectUuid,
                    validDashboardUuid,
                    1,
                ]),
            )
            .responseOnce([
                {
                    ...dashboardWithVersionEntry,
                    dashboard_uuid: validDashboardUuid,
                    space_uuid: 'spaceUuid',
                    space_name: 'space name',
                },
            ]);
        setupDashboardDetails();

        const dashboard = await model.getByIdOrSlug(expectedDashboard.slug, {
            projectUuid,
        });

        expect(dashboard).toEqual({
            ...expectedDashboard,
            uuid: validDashboardUuid,
        });
        expect(tracker.history.select).toHaveLength(5);
        expect(
            tracker.history.select.some((query) =>
                query.sql.includes(DashboardSlugMappingsTableName),
            ),
        ).toBe(false);
    });

    test('should get dashboard by historical slug alias', async () => {
        const alias = 'previous-dashboard-name';
        tracker.on
            .select(queryMatcher(DashboardsTableName, [alias, projectUuid, 1]))
            .responseOnce([]);
        tracker.on
            .select(
                queryMatcher(DashboardSlugMappingsTableName, [
                    alias,
                    projectUuid,
                    1,
                ]),
            )
            .responseOnce([{ dashboard_uuid: validDashboardUuid }]);
        tracker.on
            .select(
                queryMatcher(DashboardsTableName, [
                    true,
                    projectUuid,
                    validDashboardUuid,
                    1,
                ]),
            )
            .responseOnce([
                {
                    ...dashboardWithVersionEntry,
                    dashboard_uuid: validDashboardUuid,
                    space_uuid: 'spaceUuid',
                    space_name: 'space name',
                },
            ]);
        setupDashboardDetails();

        const dashboard = await model.getByIdOrSlug(alias, { projectUuid });

        expect(dashboard).toEqual({
            ...expectedDashboard,
            uuid: validDashboardUuid,
        });
        expect(tracker.history.select).toHaveLength(6);
    });

    it.each([
        ['deleted dashboards', { deleted: true as const }, 'is not null'],
        ['any dashboard', { deleted: 'any' as const }, undefined],
    ])(
        'should preserve the %s filter after uuid resolution',
        async (_, options, filter) => {
            tracker.on.select(DashboardsTableName).responseOnce([
                {
                    ...dashboardWithVersionEntry,
                    dashboard_uuid: validDashboardUuid,
                    space_uuid: 'spaceUuid',
                    space_name: 'space name',
                },
            ]);
            setupDashboardDetails();

            await model.getByIdOrSlug(validDashboardUuid, options);

            const [uuidQuery] = tracker.history.select;
            const whereClause = uuidQuery.sql.slice(
                uuidQuery.sql.indexOf(' where '),
            );
            if (filter) {
                expect(whereClause).toContain(
                    `"dashboards"."deleted_at" ${filter}`,
                );
            } else {
                expect(whereClause).not.toContain('"dashboards"."deleted_at"');
            }
            expect(whereClause).toContain('"dashboards"."dashboard_uuid" = $');
        },
    );

    test('should order dashboard tiles by y_offset then x_offset when fetching dashboard', async () => {
        // Create tiles with specific coordinates to test ordering
        const tile1 = {
            ...dashboardTileWithSavedChartEntry,
            y_offset: 1,
            x_offset: 1,
            dashboard_tile_uuid: 'uuid-c',
        };
        const tile2 = {
            ...loomTileEntry,
            y_offset: 1,
            x_offset: 2,
            dashboard_tile_uuid: 'uuid-b',
        };
        const tile3 = {
            ...markdownTileEntry,
            y_offset: 2,
            x_offset: 1,
            dashboard_tile_uuid: 'uuid-a',
        };

        tracker.on
            .select(
                queryMatcher(DashboardsTableName, [
                    true,
                    validDashboardUuid,
                    1,
                ]),
            )
            .response([
                {
                    ...dashboardWithVersionEntry,
                    dashboard_uuid: validDashboardUuid,
                    space_uuid: 'spaceUuid',
                    space_name: 'space name',
                },
            ]);
        tracker.on
            .select(
                queryMatcher(DashboardViewsTableName, [
                    dashboardWithVersionEntry.dashboard_version_id,
                ]),
            )
            .response([dashboardViewEntry]);
        tracker.on
            .select(
                queryMatcher(DashboardTilesTableName, [
                    dashboardWithVersionEntry.dashboard_version_id,
                ]),
            )
            .response([tile1, tile2, tile3]); // Provide in expected sorted order: y=1,x=1 → y=1,x=2 → y=2,x=1
        tracker.on
            .select(
                queryMatcher(DashboardTabsTableName, [
                    dashboardWithVersionEntry.dashboard_version_id,
                    dashboardWithVersionEntry.dashboard_id,
                ]),
            )
            .response([]);

        // Fetch the dashboard
        const dashboard = await model.getByIdOrSlug(validDashboardUuid);

        // Assert that tiles are returned in the expected order
        // First by y_offset (ascending), then x_offset (ascending)
        expect(dashboard.tiles.length).toBe(3);
        expect(dashboard.tiles[0].uuid).toBe(tile1.dashboard_tile_uuid); // y=1, x=1
        expect(dashboard.tiles[1].uuid).toBe(tile2.dashboard_tile_uuid); // y=1, x=2
        expect(dashboard.tiles[2].uuid).toBe(tile3.dashboard_tile_uuid); // y=2, x=1
    });

    test("should error if dashboard isn't found", async () => {
        tracker.on
            .select(
                queryMatcher(DashboardsTableName, [
                    true,
                    validDashboardUuid,
                    1,
                ]),
            )
            .response([]);
        tracker.on
            .select(queryMatcher(DashboardsTableName, [validDashboardUuid, 1]))
            .responseOnce([]);
        tracker.on
            .select(
                queryMatcher(DashboardSlugMappingsTableName, [
                    validDashboardUuid,
                    1,
                ]),
            )
            .responseOnce([]);

        await expect(
            model.getByIdOrSlug(validDashboardUuid),
        ).rejects.toThrowError(NotFoundError);
    });

    test('should pre-resolve historical aliases when finding dashboard slugs', async () => {
        const currentSlug = 'current-dashboard-name';
        const alias = 'previous-dashboard-name';
        tracker.on
            .select(
                queryMatcher(DashboardSlugMappingsTableName, [
                    currentSlug,
                    alias,
                    projectUuid,
                ]),
            )
            .responseOnce([{ dashboard_uuid: validDashboardUuid }]);
        tracker.on
            .select(
                queryMatcher(DashboardsTableName, [
                    projectUuid,
                    currentSlug,
                    alias,
                    validDashboardUuid,
                ]),
            )
            .responseOnce([
                {
                    name: 'Dashboard name',
                    dashboard_uuid: validDashboardUuid,
                    space_uuid: 'spaceUuid',
                    description: 'Dashboard description',
                    slug: currentSlug,
                },
            ]);

        const dashboards = await model.find({
            projectUuid,
            slugs: [currentSlug, alias],
        });

        expect(dashboards).toEqual([
            {
                name: 'Dashboard name',
                uuid: validDashboardUuid,
                spaceUuid: 'spaceUuid',
                description: 'Dashboard description',
                slug: currentSlug,
            },
        ]);
        const findQuery = tracker.history.select[1];
        expect(findQuery.sql).toContain('"dashboards"."slug" in');
        expect(findQuery.sql).toContain('"dashboards"."dashboard_uuid" in');
        expect(findQuery.sql).not.toContain('exists');
    });

    test('should get all by project uuid', async () => {
        tracker.on
            .select(queryMatcher(DashboardsTableName, [projectUuid]))
            .response([
                {
                    ...dashboardWithVersionEntry,
                    space_uuid: 'spaceUuid',
                    validation_errors: [],
                },
            ]);

        tracker.on.select(queryMatcher(DashboardTilesTableName, [0])).response([
            {
                type: DashboardTileTypes.SAVED_CHART,
            },
        ]);

        const dashboard = await model.getAllByProject(projectUuid);

        expect(dashboard).toEqual(expectedAllDashboards);
        expect(tracker.history.select).toHaveLength(2);
        const dashboardsQuery = tracker.history.select[0].sql;
        expect(dashboardsQuery.replace(/\s+/g, ' ')).toContain(
            `LEFT JOIN LATERAL ( SELECT * FROM "${DashboardVersionsTableName}" AS latest_version WHERE latest_version.dashboard_id = "${DashboardsTableName}"."dashboard_id" ORDER BY latest_version.created_at DESC, latest_version.dashboard_version_id DESC LIMIT 1 ) AS "${DashboardVersionsTableName}" ON TRUE`,
        );
        expect(dashboardsQuery).not.toContain(
            `join "${DashboardVersionsTableName}"`,
        );
    });

    test('should get dashboard parameters using the dashboard project uuid', async () => {
        const dashboardUuid = '11111111-1111-4111-8111-111111111111';
        const parameters = {
            test_parameter: 'test value',
        };
        const parameterControls = [
            {
                id: 'control-1',
                label: 'Test parameter',
                value: 'test value',
                valueType: { type: 'string', multiple: false },
                parameters: { test_parameter: 'all' },
            },
        ];
        tracker.on.select(DashboardsTableName).response([
            {
                parameters,
                config: { parameterControls },
                space_uuid: 'space-uuid',
            },
        ]);

        const result = await model.getDashboardParameterStateByIdOrSlug(
            dashboardUuid,
            projectUuid,
        );

        expect(result).toEqual({
            parameters,
            parameterControls,
            spaceUuid: 'space-uuid',
        });
        expect(tracker.history.select[0].sql).toContain(
            '"dashboard_versions"."config"',
        );
        expect(tracker.history.select).toHaveLength(1);
        expect(tracker.history.select[0].sql).toContain(
            '"dashboards"."project_uuid"',
        );
        // The space, for the viewer's access check; no project join
        expect(tracker.history.select[0].sql).toContain('inner join "spaces"');
        expect(tracker.history.select[0].sql).not.toContain(
            'inner join "projects"',
        );
        expect(tracker.history.select[0].bindings).toEqual(
            expect.arrayContaining([projectUuid, dashboardUuid]),
        );
    });

    test('should check if saved chart exists in dashboard', async () => {
        const testProjectUuid = 'test-project-uuid';
        const testDashboardUuid = 'test-dashboard-uuid';
        const testChartUuid = 'test-chart-uuid';

        // Mock any select query that contains these parameters
        tracker.on
            .select(
                ({ sql, bindings }: RawQuery) =>
                    sql.includes('latest_dashboard_version_cte') &&
                    bindings.includes(testDashboardUuid) &&
                    bindings.includes(testProjectUuid) &&
                    bindings.includes(testChartUuid),
            )
            .response([
                {
                    dashboard_uuid: testDashboardUuid,
                },
            ]);

        const result = await model.savedChartExistsInDashboard(
            testProjectUuid,
            testDashboardUuid,
            testChartUuid,
        );

        expect(result).toBe(true);
        expect(tracker.history.select).toHaveLength(1);
    });

    test('should return false when saved chart does not exist in dashboard', async () => {
        const testProjectUuid = 'test-project-uuid';
        const testDashboardUuid = 'test-dashboard-uuid';
        const testChartUuid = 'test-chart-uuid';

        // Mock any select query that contains these parameters with empty response
        tracker.on
            .select(
                ({ sql, bindings }: RawQuery) =>
                    sql.includes('latest_dashboard_version_cte') &&
                    bindings.includes(testDashboardUuid) &&
                    bindings.includes(testProjectUuid) &&
                    bindings.includes(testChartUuid),
            )
            .response([]);

        const result = await model.savedChartExistsInDashboard(
            testProjectUuid,
            testDashboardUuid,
            testChartUuid,
        );

        expect(result).toBe(false);
        expect(tracker.history.select).toHaveLength(1);
    });

    test('should create dashboard with tile ids', async () => {
        tracker.on.select('pg_advisory_xact_lock').response({});
        tracker.on.select(SpaceTableName).responseOnce([spaceEntry]);
        tracker.on.insert(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on
            .insert(DashboardVersionsTableName)
            .responseOnce([dashboardVersionEntry]);
        tracker.on
            .insert(DashboardViewsTableName)
            .responseOnce([dashboardViewEntry]);
        tracker.on
            .insert(DashboardTilesTableName)
            .responseOnce([dashboardTileEntry]);
        tracker.on.select(SavedChartsTableName).responseOnce([savedChartEntry]);
        tracker.on.insert(DashboardTileChartTableName).responseOnce([]);
        tracker.on.update(DashboardViewsTableName).responseOnce([]);
        tracker.on.select(DashboardsTableName).responseOnce('slug');

        vi.spyOn(model, 'getByIdOrSlug').mockImplementationOnce(() =>
            Promise.resolve(expectedDashboard),
        );
        vi.spyOn(DashboardModel, 'generateUniqueSlug').mockResolvedValue(
            createDashboard.slug,
        );

        await model.create('spaceUuid', createDashboard, user, projectUuid);

        expect(tracker.history.select).toHaveLength(3);
        expect(tracker.history.select[0].bindings).toEqual([
            2,
            `${projectUuid}:${createDashboard.slug}`,
        ]);
        expect(tracker.history.select[1].bindings).toEqual(
            expect.arrayContaining(['spaceUuid', projectUuid]),
        );
        expect(tracker.history.insert).toHaveLength(5);
        expect(tracker.history.insert[0]).toMatchObject({
            sql: expect.stringContaining(DashboardsTableName),
            bindings: expect.arrayContaining([
                createDashboard.description,
                createDashboard.name,
                createDashboard.slug,
                projectUuid,
                spaceEntry.space_id,
            ]),
        });
        expect(tracker.history.insert[0].sql).toContain('"project_uuid"');
        expect(tracker.history.insert[1]).toMatchObject({
            sql: expect.stringContaining(DashboardVersionsTableName),
            bindings: expect.arrayContaining([
                dashboardEntry.dashboard_id,
                user.userUuid,
            ]),
        });
        expect(tracker.history.insert[2]).toMatchObject({
            sql: expect.stringContaining(DashboardViewsTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                JSON.stringify(createDashboard.filters),
                'Default',
            ]),
        });
        expect(tracker.history.insert[3]).toMatchObject({
            sql: expect.stringContaining(DashboardTilesTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                createDashboard.tiles[0].h,
                createDashboard.tiles[0].type,
                createDashboard.tiles[0].w,
                createDashboard.tiles[0].x,
                createDashboard.tiles[0].y,
            ]),
        });
        expect(tracker.history.insert[4]).toMatchObject({
            sql: expect.stringContaining(DashboardTileChartTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                savedChartEntry.saved_query_id,
            ]),
        });
        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.update[0]).toMatchObject({
            sql: expect.stringContaining(DashboardViewsTableName),
            bindings: expect.arrayContaining([
                addDashboardVersionWithoutChart.filters,
                dashboardVersionEntry.dashboard_version_id,
            ]),
        });
    });

    test('revives a deleted dashboard that owns an exact slug', async () => {
        tracker.on.select('pg_advisory_xact_lock').response({});
        tracker.on.select(DashboardsTableName).responseOnce([
            {
                dashboard_uuid: 'deleted-dashboard-uuid',
                deleted_at: new Date(),
                deleted_by_user_uuid: 'deleter-user-uuid',
            },
        ]);
        tracker.on.select(SpaceTableName).responseOnce([spaceEntry]);
        tracker.on.update(DashboardsTableName).responseOnce([
            {
                dashboard_id: dashboardEntry.dashboard_id,
                dashboard_uuid: 'deleted-dashboard-uuid',
            },
        ]);
        tracker.on.update(SavedChartsTableName).responseOnce(1);
        tracker.on.update(ComposerChartsTableName).responseOnce(1);
        tracker.on
            .insert(DashboardVersionsTableName)
            .responseOnce([dashboardVersionEntry]);
        tracker.on
            .insert(DashboardViewsTableName)
            .responseOnce([dashboardViewEntry]);
        tracker.on
            .insert(DashboardTilesTableName)
            .responseOnce([dashboardTileEntry]);
        tracker.on.select(SavedChartsTableName).responseOnce([savedChartEntry]);
        tracker.on.insert(DashboardTileChartTableName).responseOnce([]);
        tracker.on.update(DashboardViewsTableName).responseOnce([]);
        vi.spyOn(model, 'getByIdOrSlug').mockImplementationOnce(() =>
            Promise.resolve(expectedDashboard),
        );

        await model.create(
            'spaceUuid',
            {
                ...createDashboard,
                forceSlug: true,
                ownerUserUuid: 'uploader-user-uuid',
            },
            user,
            projectUuid,
        );

        expect(
            tracker.history.insert.some((query) =>
                query.sql.includes(`into "${DashboardsTableName}"`),
            ),
        ).toBe(false);
        const revive = tracker.history.update.find((query) =>
            query.sql.includes(`update "${DashboardsTableName}"`),
        );
        expect(revive?.sql).toContain('"deleted_at" = $');
        // A revived dashboard keeps the owner it had before it was deleted
        expect(revive?.sql).not.toContain('owner_user_uuid');
        expect(revive?.bindings).not.toContain('uploader-user-uuid');
        expect(revive?.bindings).toEqual(
            expect.arrayContaining([
                createDashboard.name,
                spaceEntry.space_id,
                'deleted-dashboard-uuid',
            ]),
        );
        const chartRevive = tracker.history.update.find((query) =>
            query.sql.includes(`update "${SavedChartsTableName}"`),
        );
        expect(chartRevive?.bindings).toContain('deleter-user-uuid');
        const composerChartRevive = tracker.history.update.find((query) =>
            query.sql.includes(`update "${ComposerChartsTableName}"`),
        );
        expect(composerChartRevive?.bindings).toContain('deleter-user-uuid');
        expect(tracker.history.insert[0].sql).toContain(
            DashboardVersionsTableName,
        );
    });

    test('reuses an active dashboard that owns an exact slug', async () => {
        tracker.on.select('pg_advisory_xact_lock').response({});
        tracker.on.select(DashboardsTableName).responseOnce([
            {
                dashboard_uuid: 'active-dashboard-uuid',
                deleted_at: null,
                deleted_by_user_uuid: null,
            },
        ]);
        vi.spyOn(model, 'getByIdOrSlug').mockImplementationOnce(() =>
            Promise.resolve(expectedDashboard),
        );

        await model.create(
            'spaceUuid',
            { ...createDashboard, forceSlug: true },
            user,
            projectUuid,
        );

        expect(tracker.history.insert).toHaveLength(0);
        expect(tracker.history.update).toHaveLength(0);
    });

    test('should update dashboard', async () => {
        const dashboardUuid = 'dashboard uuid';
        const getByIdOrSlugSpy = vi
            .spyOn(model, 'getByIdOrSlug')
            .mockResolvedValue({
                ...expectedDashboard,
                uuid: dashboardUuid,
                projectUuid,
            });
        tracker.on.update(DashboardsTableName).response([]);

        await model.update(dashboardUuid, updateDashboard);

        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.update[0].sql).toContain('"project_uuid"');
        expect(tracker.history.update[0].bindings).toContain(projectUuid);
        getByIdOrSlugSpy.mockRestore();
    });

    test('rejects moving a dashboard to a space in another project', async () => {
        const dashboardUuid = '11111111-1111-4111-8111-111111111111';
        const targetSpaceUuid = '33333333-3333-4333-8333-333333333333';
        const getByIdOrSlugSpy = vi
            .spyOn(model, 'getByIdOrSlug')
            .mockResolvedValueOnce({
                ...expectedDashboard,
                uuid: dashboardUuid,
                projectUuid,
            });
        tracker.on.select(SpaceTableName).responseOnce([]);

        await expect(
            model.update(dashboardUuid, {
                ...updateDashboard,
                spaceUuid: targetSpaceUuid,
            }),
        ).rejects.toThrow('Space not found');

        expect(tracker.history.select[0].bindings).toEqual(
            expect.arrayContaining([targetSpaceUuid, projectUuid]),
        );
        expect(tracker.history.update).toHaveLength(0);
        getByIdOrSlugSpy.mockRestore();
    });

    test('updates multiple dashboards within the requested project', async () => {
        const dashboardUuid = '11111111-1111-4111-8111-111111111111';
        const targetSpaceUuid = '33333333-3333-4333-8333-333333333333';
        const targetSpaceId = 7;
        const getByIdOrSlugSpy = vi
            .spyOn(model, 'getByIdOrSlug')
            .mockResolvedValueOnce({
                ...expectedDashboard,
                uuid: dashboardUuid,
                projectUuid,
            });
        tracker.on
            .select(SpaceTableName)
            .responseOnce([{ space_id: targetSpaceId }]);
        tracker.on.update(DashboardsTableName).responseOnce(1);

        await model.updateMultiple(projectUuid, [
            {
                uuid: dashboardUuid,
                name: updateDashboard.name,
                description: updateDashboard.description,
                spaceUuid: targetSpaceUuid,
            },
        ]);

        expect(tracker.history.select[0].bindings).toEqual(
            expect.arrayContaining([targetSpaceUuid, projectUuid]),
        );
        expect(tracker.history.update[0].sql).toContain('"project_uuid"');
        expect(tracker.history.update[0].bindings).toEqual(
            expect.arrayContaining([dashboardUuid, projectUuid, targetSpaceId]),
        );
        getByIdOrSlugSpy.mockRestore();
    });

    test('moves a dashboard within the requested project and writes ownership', async () => {
        const dashboardUuid = '11111111-1111-4111-8111-111111111111';
        const targetSpaceUuid = '33333333-3333-4333-8333-333333333333';
        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on.update(DashboardsTableName).responseOnce(1);

        await model.moveToSpace({
            projectUuid,
            itemUuid: dashboardUuid,
            targetSpaceUuid,
        });

        expect(tracker.history.update[0].sql).toContain('"project_uuid"');
        expect(tracker.history.update[0].bindings).toEqual(
            expect.arrayContaining([dashboardUuid, projectUuid, 7]),
        );
    });

    test('moves a dashboard to a space in the same project on update', async () => {
        const requestedProjectUuid = '22222222-2222-4222-8222-222222222222';
        const dashboardUuid = '11111111-1111-4111-8111-111111111111';
        const targetSpaceUuid = '33333333-3333-4333-8333-333333333333';
        const targetSpaceId = 7;
        const dashboard = {
            ...expectedDashboard,
            uuid: dashboardUuid,
            projectUuid: requestedProjectUuid,
        };
        const getByIdOrSlugSpy = vi
            .spyOn(model, 'getByIdOrSlug')
            .mockResolvedValueOnce(dashboard)
            .mockResolvedValueOnce(dashboard);

        tracker.on
            .select(SpaceTableName)
            .responseOnce([{ space_id: targetSpaceId }]);
        tracker.on.update(DashboardsTableName).responseOnce(1);

        const result = await model.update(dashboardUuid, {
            ...updateDashboard,
            spaceUuid: targetSpaceUuid,
        });

        expect(result).toEqual(dashboard);
        expect(tracker.history.select).toHaveLength(1);
        expect(tracker.history.select[0].bindings).toEqual(
            expect.arrayContaining([targetSpaceUuid, requestedProjectUuid]),
        );
        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.update[0].bindings).toEqual(
            expect.arrayContaining([targetSpaceId, dashboardUuid]),
        );

        getByIdOrSlugSpy.mockRestore();
    });

    test('only moves dashboards between spaces in the requested project', async () => {
        const requestedProjectUuid = '22222222-2222-4222-8222-222222222222';
        const dashboardUuid = '11111111-1111-4111-8111-111111111111';
        const targetSpaceUuid = '33333333-3333-4333-8333-333333333333';

        tracker.on.select(SpaceTableName).responseOnce([{ space_id: 7 }]);
        tracker.on.update(DashboardsTableName).responseOnce(0);

        await expect(
            model.moveToSpace({
                projectUuid: requestedProjectUuid,
                itemUuid: dashboardUuid,
                targetSpaceUuid,
            }),
        ).rejects.toThrow('Failed to move dashboard to space');

        const [updateQuery] = tracker.history.update;
        expect(updateQuery.bindings).toContain(dashboardUuid);
        expect(updateQuery.bindings).toContain(requestedProjectUuid);
    });

    test('should delete dashboard', async () => {
        const dashboardUuid = '11111111-1111-4111-8111-111111111111';
        tracker.on
            .select(queryMatcher(DashboardsTableName, [true, dashboardUuid, 1]))
            .response([dashboardWithVersionEntry]);
        tracker.on
            .select(
                queryMatcher(DashboardViewsTableName, [
                    dashboardWithVersionEntry.dashboard_version_id,
                ]),
            )
            .response([dashboardViewEntry]);
        tracker.on
            .select(
                queryMatcher(DashboardTilesTableName, [
                    dashboardWithVersionEntry.dashboard_version_id,
                ]),
            )
            .response([
                dashboardTileWithSavedChartEntry,
                loomTileEntry,
                markdownTileEntry,
            ]);
        tracker.on
            .select(
                queryMatcher(DashboardTabsTableName, [
                    dashboardWithVersionEntry.dashboard_version_id,
                    dashboardWithVersionEntry.dashboard_id,
                ]),
            )
            .response([]);
        tracker.on
            .delete(queryMatcher(DashboardsTableName, [dashboardUuid]))
            .response([]);
        tracker.on
            .select(queryMatcher(SavedChartsTableName, [dashboardUuid]))
            .responseOnce([{ saved_query_uuid: 'owned-chart-uuid' }]);
        tracker.on.update(ContentDraftsTableName).response(1);
        tracker.on.update(ContentReviewRequestsTableName).response(0);

        await model.permanentDelete(dashboardUuid);
        expect(tracker.history.delete).toHaveLength(1);
        // Open drafts are dismissed and pending review requests cancelled for
        // the dashboard and its dashboard-scoped charts
        expect(tracker.history.update).toHaveLength(4);
        expect(tracker.history.update[0].bindings).toEqual(
            expect.arrayContaining(['dismissed', 'dashboard', dashboardUuid]),
        );
        expect(tracker.history.update[1].bindings).toEqual(
            expect.arrayContaining(['dismissed', 'chart', 'owned-chart-uuid']),
        );
        expect(tracker.history.update[2].bindings).toEqual(
            expect.arrayContaining(['cancelled', 'dashboard', dashboardUuid]),
        );
        expect(tracker.history.update[3].bindings).toEqual(
            expect.arrayContaining(['cancelled', 'chart', 'owned-chart-uuid']),
        );
    });

    test("should error on create dashboard version if dashboard isn't found", async () => {
        tracker.on
            .select(
                queryMatcher(DashboardsTableName, [expectedDashboard.uuid, 1]),
            )
            .response([]);

        await expect(
            model.addVersion(
                expectedDashboard.uuid,
                addDashboardVersion,
                user,
                projectUuid,
            ),
        ).rejects.toThrowError(NotFoundError);
    });

    describe('a version with parameter controls', () => {
        const control = (
            id: string,
            overrides: Partial<DashboardParameterControl> = {},
        ): DashboardParameterControl => ({
            id,
            label: id,
            value: null,
            valueType: { type: 'string', multiple: false },
            parameters: { region: 'all' },
            ...overrides,
        });
        const addVersionWith = (controls: DashboardParameterControl[]) =>
            model.addVersion(
                expectedDashboard.uuid,
                {
                    ...addDashboardVersion,
                    tiles: [
                        {
                            ...addDashboardVersion.tiles[0],
                            uuid: 'tile-uuid',
                            properties: {
                                ...addDashboardVersion.tiles[0].properties,
                                title: 'Orders by region',
                            },
                        } as AnyType,
                    ],
                    config: {
                        isDateZoomDisabled: false,
                        parameterControls: controls,
                    },
                },
                user,
                projectUuid,
            );

        test('rejects two controls setting a key everywhere before anything is written', async () => {
            tracker.on
                .select(DashboardsTableName)
                .responseOnce([dashboardEntry]);

            await expect(
                addVersionWith([control('a'), control('b')]),
            ).rejects.toThrow(
                new ParameterError(
                    'Parameter region has default controls a and b',
                ),
            );
            expect(tracker.history.insert).toHaveLength(0);
            expect(tracker.history.select).toHaveLength(1);
        });

        test('rejects malformed controls before pruning or writing', async () => {
            tracker.on
                .select(DashboardsTableName)
                .responseOnce([dashboardEntry]);
            await expect(
                addVersionWith([{ id: 'broken' } as AnyType]),
            ).rejects.toThrow('Parameter control 1 has an invalid shape');
            expect(tracker.history.insert).toHaveLength(0);
        });

        test('names tiles by their title, and checks structure only: a mismatched type still saves', async () => {
            tracker.on
                .select(DashboardsTableName)
                .responseOnce([dashboardEntry]);

            await expect(
                addVersionWith([
                    control('a', {
                        parameters: {
                            'orders.region': { only: ['tile-uuid'] },
                        },
                        valueType: { type: 'number', multiple: false },
                    }),
                    control('b', {
                        parameters: {
                            'orders.region': { only: ['tile-uuid'] },
                        },
                    }),
                ]),
            ).rejects.toThrow(
                new ParameterError(
                    'Parameter orders.region on tile Orders by region is set by both a and b',
                ),
            );
        });

        test('names an untitled chart tile by its chart name', async () => {
            tracker.on
                .select(DashboardsTableName)
                .responseOnce([dashboardEntry]);

            await expect(
                model.addVersion(
                    expectedDashboard.uuid,
                    {
                        ...addDashboardVersion,
                        tiles: [
                            {
                                ...addDashboardVersion.tiles[0],
                                uuid: 'tile-uuid',
                                properties: {
                                    ...addDashboardVersion.tiles[0].properties,
                                    title: '',
                                    chartName: 'Orders chart',
                                },
                            } as AnyType,
                        ],
                        config: {
                            isDateZoomDisabled: false,
                            parameterControls: [
                                control('a', {
                                    parameters: {
                                        region: { only: ['tile-uuid'] },
                                    },
                                }),
                                control('b', {
                                    parameters: {
                                        region: { only: ['tile-uuid'] },
                                    },
                                }),
                            ],
                        },
                    },
                    user,
                    projectUuid,
                ),
            ).rejects.toThrow(
                'Parameter region on tile Orders chart is set by both a and b',
            );
        });
    });

    test('should create dashboard version with all tile types', async () => {
        tracker.on.select(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on.select(SpaceTableName).responseOnce([spaceEntry]);
        tracker.on.insert(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on
            .insert(DashboardVersionsTableName)
            .responseOnce([dashboardVersionEntry]);
        tracker.on
            .insert(DashboardViewsTableName)
            .responseOnce([dashboardViewEntry]);
        tracker.on
            .insert(DashboardTilesTableName)
            .responseOnce([
                dashboardTileEntry,
                loomTileEntry,
                markdownTileEntry,
            ]);
        tracker.on.select(SavedChartsTableName).responseOnce([savedChartEntry]);
        tracker.on.insert(DashboardTileChartTableName).responseOnce([]);
        tracker.on.insert(DashboardTileLoomsTableName).responseOnce([]);
        tracker.on.insert(DashboardTileMarkdownsTableName).responseOnce([]);
        tracker.on.update(DashboardViewsTableName).responseOnce([]);

        vi.spyOn(model, 'getByIdOrSlug').mockImplementationOnce(() =>
            Promise.resolve(expectedDashboard),
        );

        await model.addVersion(
            expectedDashboard.uuid,
            addDashboardVersionWithAllTiles,
            user,
            projectUuid,
        );

        expect(tracker.history.select).toHaveLength(2);
        expect(tracker.history.insert).toHaveLength(6);
        expect(tracker.history.insert[0]).toMatchObject({
            sql: expect.stringContaining(DashboardVersionsTableName),
            bindings: expect.arrayContaining([
                dashboardEntry.dashboard_id,
                user.userUuid,
            ]),
        });
        expect(tracker.history.insert[1]).toMatchObject({
            sql: expect.stringContaining(DashboardViewsTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                JSON.stringify(addDashboardVersionWithAllTiles.filters),
                'Default',
            ]),
        });
        expect(tracker.history.insert[2]).toMatchObject({
            sql: expect.stringContaining(DashboardTilesTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                addDashboardVersionWithAllTiles.tiles[0].h,
                addDashboardVersionWithAllTiles.tiles[0].type,
                addDashboardVersionWithAllTiles.tiles[0].w,
                addDashboardVersionWithAllTiles.tiles[0].x,
                addDashboardVersionWithAllTiles.tiles[0].y,
                addDashboardVersionWithAllTiles.tiles[1].h,
                addDashboardVersionWithAllTiles.tiles[1].type,
                addDashboardVersionWithAllTiles.tiles[1].w,
                addDashboardVersionWithAllTiles.tiles[1].x,
                addDashboardVersionWithAllTiles.tiles[1].y,
                addDashboardVersionWithAllTiles.tiles[2].h,
                addDashboardVersionWithAllTiles.tiles[2].type,
                addDashboardVersionWithAllTiles.tiles[2].w,
                addDashboardVersionWithAllTiles.tiles[2].x,
                addDashboardVersionWithAllTiles.tiles[2].y,
            ]),
        });
        expect(tracker.history.insert[3]).toMatchObject({
            sql: expect.stringContaining(DashboardTileChartTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                savedChartEntry.saved_query_id,
            ]),
        });
        expect(tracker.history.insert[4]).toMatchObject({
            sql: expect.stringContaining(DashboardTileLoomsTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                savedChartEntry.saved_query_id,
            ]),
        });
        expect(tracker.history.insert[5]).toMatchObject({
            sql: expect.stringContaining(DashboardTileMarkdownsTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                (
                    addDashboardVersionWithAllTiles
                        .tiles[2] as CreateDashboardMarkdownTile
                ).properties.content,
                dashboardVersionEntry.dashboard_version_id,
                (
                    addDashboardVersionWithAllTiles
                        .tiles[2] as CreateDashboardMarkdownTile
                ).properties.title,
            ]),
        });
        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.update[0]).toMatchObject({
            sql: expect.stringContaining(DashboardViewsTableName),
            bindings: expect.arrayContaining([
                addDashboardVersionWithAllTiles.filters,
                dashboardVersionEntry.dashboard_version_id,
            ]),
        });
    });
    test('should create dashboard version with ids', async () => {
        tracker.on.select(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on.select(SpaceTableName).responseOnce([spaceEntry]);
        tracker.on.insert(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on
            .insert(DashboardVersionsTableName)
            .responseOnce([dashboardVersionEntry]);
        tracker.on
            .insert(DashboardViewsTableName)
            .responseOnce([dashboardViewEntry]);
        tracker.on
            .insert(DashboardTilesTableName)
            .responseOnce([
                dashboardTileEntry,
                loomTileEntry,
                markdownTileEntry,
            ]);
        tracker.on.select(SavedChartsTableName).responseOnce([savedChartEntry]);
        tracker.on.insert(DashboardTileChartTableName).responseOnce([]);
        tracker.on.update(DashboardViewsTableName).responseOnce([]);

        vi.spyOn(model, 'getByIdOrSlug').mockImplementationOnce(() =>
            Promise.resolve(expectedDashboard),
        );

        await model.addVersion(
            expectedDashboard.uuid,
            addDashboardVersionWithTileIds,
            user,
            projectUuid,
        );

        expect(tracker.history.select).toHaveLength(2);
        expect(tracker.history.insert).toHaveLength(4);
        expect(tracker.history.insert[0]).toMatchObject({
            sql: expect.stringContaining(DashboardVersionsTableName),
            bindings: expect.arrayContaining([
                dashboardEntry.dashboard_id,
                user.userUuid,
            ]),
        });
        expect(tracker.history.insert[1]).toMatchObject({
            sql: expect.stringContaining(DashboardViewsTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                JSON.stringify(addDashboardVersionWithTileIds.filters),
                'Default',
            ]),
        });
        expect(tracker.history.insert[2]).toMatchObject({
            sql: expect.stringContaining(DashboardTilesTableName),
            bindings: expect.arrayContaining([
                addDashboardVersionWithTileIds.tiles[0].uuid,
                dashboardVersionEntry.dashboard_version_id,
                addDashboardVersionWithTileIds.tiles[0].h,
                addDashboardVersionWithTileIds.tiles[0].type,
                addDashboardVersionWithTileIds.tiles[0].w,
                addDashboardVersionWithTileIds.tiles[0].x,
                addDashboardVersionWithTileIds.tiles[0].y,
            ]),
        });
        expect(tracker.history.insert[3]).toMatchObject({
            sql: expect.stringContaining(DashboardTileChartTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                savedChartEntry.saved_query_id,
            ]),
        });
        expect(tracker.history.update[0]).toMatchObject({
            sql: expect.stringContaining(DashboardViewsTableName),
            bindings: expect.arrayContaining([
                addDashboardVersionWithTileIds.filters,
                dashboardVersionEntry.dashboard_version_id,
            ]),
        });
    });

    test('should create dashboard version without a chart', async () => {
        tracker.on.select(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on.select(SpaceTableName).responseOnce([spaceEntry]);
        tracker.on.insert(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on
            .insert(DashboardVersionsTableName)
            .responseOnce([dashboardVersionEntry]);
        tracker.on
            .insert(DashboardViewsTableName)
            .responseOnce([dashboardViewEntry]);
        tracker.on
            .insert(DashboardTilesTableName)
            .responseOnce([
                dashboardTileEntry,
                loomTileEntry,
                markdownTileEntry,
            ]);
        tracker.on.select(SavedChartsTableName).responseOnce([savedChartEntry]);
        tracker.on.insert(DashboardTileChartTableName).responseOnce([]);
        tracker.on.update(DashboardViewsTableName).responseOnce([]);

        vi.spyOn(model, 'getByIdOrSlug').mockImplementationOnce(() =>
            Promise.resolve(expectedDashboard),
        );

        await model.addVersion(
            expectedDashboard.uuid,
            addDashboardVersionWithoutChart,
            user,
            projectUuid,
        );

        expect(tracker.history.select).toHaveLength(2);
        expect(tracker.history.insert).toHaveLength(4);
        expect(tracker.history.insert[0]).toMatchObject({
            sql: expect.stringContaining(DashboardVersionsTableName),
            bindings: expect.arrayContaining([
                dashboardEntry.dashboard_id,
                user.userUuid,
            ]),
        });
        expect(tracker.history.insert[1]).toMatchObject({
            sql: expect.stringContaining(DashboardViewsTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                JSON.stringify(addDashboardVersionWithoutChart.filters),
                'Default',
            ]),
        });
        expect(tracker.history.insert[2]).toMatchObject({
            sql: expect.stringContaining(DashboardTilesTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                addDashboardVersionWithoutChart.tiles[0].h,
                addDashboardVersionWithoutChart.tiles[0].type,
                addDashboardVersionWithoutChart.tiles[0].w,
                addDashboardVersionWithoutChart.tiles[0].x,
                addDashboardVersionWithoutChart.tiles[0].y,
            ]),
        });
        expect(tracker.history.insert[3]).toMatchObject({
            sql: expect.stringContaining(DashboardTileChartTableName),
            bindings: expect.arrayContaining([
                dashboardVersionEntry.dashboard_version_id,
                null,
            ]),
        });
        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.update[0]).toMatchObject({
            sql: expect.stringContaining(DashboardViewsTableName),
            bindings: expect.arrayContaining([
                addDashboardVersionWithoutChart.filters,
                dashboardVersionEntry.dashboard_version_id,
            ]),
        });
    });

    test("should error on create dashboard version if saved chart isn't found", async () => {
        tracker.on.select(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on.select(SpaceTableName).responseOnce([spaceEntry]);
        tracker.on.insert(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on
            .insert(DashboardVersionsTableName)
            .responseOnce([dashboardVersionEntry]);
        tracker.on
            .insert(DashboardViewsTableName)
            .responseOnce([dashboardViewEntry]);
        tracker.on
            .insert(DashboardTilesTableName)
            .responseOnce([
                dashboardTileEntry,
                loomTileEntry,
                markdownTileEntry,
            ]);
        tracker.on.select(SavedChartsTableName).responseOnce([]); // simulate saved charts not found

        await expect(
            model.addVersion(
                expectedDashboard.uuid,
                addDashboardVersion,
                user,
                projectUuid,
            ),
        ).rejects.toThrowError(NotFoundError);
    });

    test('should null out tile.tabUuid that does not match any tab in this version (PROD-5905)', async () => {
        // Simulates the bad payload that triggered the FK violation in
        // production: tabs[] empty (or missing the tile's tab) while a tile
        // still carries a stale tabUuid.
        const staleTabUuid = '00000000-0000-0000-0000-000000000000';
        const versionWithStaleTabUuid: typeof addDashboardVersion = {
            ...addDashboardVersion,
            tabs: [],
            tiles: [
                {
                    ...addDashboardVersion.tiles[0],
                    tabUuid: staleTabUuid,
                },
            ],
        };

        tracker.on.select(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on.select(SpaceTableName).responseOnce([spaceEntry]);
        tracker.on.insert(DashboardsTableName).responseOnce([dashboardEntry]);
        tracker.on
            .insert(DashboardVersionsTableName)
            .responseOnce([dashboardVersionEntry]);
        tracker.on
            .insert(DashboardViewsTableName)
            .responseOnce([dashboardViewEntry]);
        tracker.on
            .insert(DashboardTilesTableName)
            .responseOnce([dashboardTileEntry]);
        tracker.on.select(SavedChartsTableName).responseOnce([savedChartEntry]);
        tracker.on.insert(DashboardTileChartTableName).responseOnce([]);
        tracker.on.update(DashboardViewsTableName).responseOnce([]);

        vi.spyOn(model, 'getByIdOrSlug').mockImplementationOnce(() =>
            Promise.resolve(expectedDashboard),
        );

        await expect(
            model.addVersion(
                expectedDashboard.uuid,
                versionWithStaleTabUuid,
                user,
                projectUuid,
            ),
        ).resolves.not.toThrow();

        const tilesInsert = tracker.history.insert.find((q) =>
            q.sql.includes(DashboardTilesTableName),
        );
        expect(tilesInsert).toBeDefined();
        // Stale uuid must have been dropped before the FK insert.
        expect(tilesInsert!.bindings).not.toContain(staleTabUuid);
        expect(tilesInsert!.bindings).toContain(null);
    });

    // A dashboard version may have a missing or malformed dashboard_views row
    // (legacy or partially-written data). Reading such a version must degrade
    // gracefully rather than throwing an unguarded `view.filters` NPE — this
    // guards the shared filters-normalisation path used by both getByIdOrSlug
    // and getVersionByUuid.
    describe('reading a version degrades gracefully on malformed view data', () => {
        const setupDashboardQueries = (viewResponse: AnyType[]) => {
            tracker.on
                .select(
                    queryMatcher(DashboardsTableName, [
                        true,
                        validDashboardUuid,
                        1,
                    ]),
                )
                .response([
                    {
                        ...dashboardWithVersionEntry,
                        dashboard_uuid: validDashboardUuid,
                        space_uuid: 'spaceUuid',
                        space_name: 'space name',
                    },
                ]);
            tracker.on
                .select(
                    queryMatcher(DashboardViewsTableName, [
                        dashboardWithVersionEntry.dashboard_version_id,
                    ]),
                )
                .response(viewResponse);
            tracker.on
                .select(
                    queryMatcher(DashboardTilesTableName, [
                        dashboardWithVersionEntry.dashboard_version_id,
                    ]),
                )
                .response([]);
            tracker.on
                .select(
                    queryMatcher(DashboardTabsTableName, [
                        dashboardWithVersionEntry.dashboard_version_id,
                        dashboardWithVersionEntry.dashboard_id,
                    ]),
                )
                .response([]);
        };

        test('returns default filters when the version has no dashboard_views row', async () => {
            setupDashboardQueries([]); // regression: this used to throw an NPE

            const dashboard = await model.getByIdOrSlug(validDashboardUuid);

            expect(dashboard.filters).toEqual({
                dimensions: [],
                metrics: [],
                tableCalculations: [],
            });
        });

        it.each<[string, AnyType]>([
            ['null filters', null],
            ['undefined filters', undefined],
            ['empty object filters', {}],
            [
                'filters missing tableCalculations',
                { dimensions: [], metrics: [] },
            ],
            ['filters with only dimensions', { dimensions: [{ id: 'a' }] }],
        ])(
            'does not throw and always normalises tableCalculations to an array: %s',
            async (_label, filters) => {
                setupDashboardQueries([
                    { ...dashboardViewEntry, filters } as AnyType,
                ]);

                const dashboard = await model.getByIdOrSlug(validDashboardUuid);

                expect(Array.isArray(dashboard.filters.tableCalculations)).toBe(
                    true,
                );
            },
        );
    });
});

describe('pruneConfigTileTargets', () => {
    const control: DashboardParameterControl = {
        id: 'p1',
        label: 'Region',
        value: 'EU',
        valueType: { type: 'string', multiple: false },
        parameters: { region: { except: ['kept', 'removed'] } },
    };

    test('drops date zoom targets and parameter control tile targets of removed tiles', () => {
        expect(
            pruneConfigTileTargets(
                {
                    isDateZoomDisabled: false,
                    dateZoomConfig: {
                        controls: [],
                        tileTargets: {
                            kept: {
                                controlUuid: 'c1',
                                fieldId: 'f',
                                tableName: 't',
                            },
                            removed: {
                                controlUuid: 'c1',
                                fieldId: 'f',
                                tableName: 't',
                            },
                        },
                    },
                    parameterControls: [control],
                },
                new Set(['kept']),
            ),
        ).toEqual({
            isDateZoomDisabled: false,
            dateZoomConfig: {
                controls: [],
                tileTargets: {
                    kept: { controlUuid: 'c1', fieldId: 'f', tableName: 't' },
                },
            },
            parameterControls: [
                { ...control, parameters: { region: { except: ['kept'] } } },
            ],
        });
    });

    test('keeps a config without targets as it is', () => {
        expect(
            pruneConfigTileTargets({ isDateZoomDisabled: true }, new Set()),
        ).toEqual({ isDateZoomDisabled: true });
        expect(pruneConfigTileTargets(undefined, new Set())).toBeUndefined();
    });
});

describe('assertValidParameterControls', () => {
    test('rejects two controls setting a key everywhere, naming them', () => {
        expect(() =>
            assertValidParameterControls([
                {
                    id: 'a',
                    label: 'Region',
                    value: null,
                    valueType: { type: 'string', multiple: false },
                    parameters: { region: 'all' },
                },
                {
                    id: 'b',
                    label: 'Compare',
                    value: null,
                    valueType: { type: 'string', multiple: false },
                    parameters: { region: 'all' },
                },
            ]),
        ).toThrow(
            new ParameterError(
                'Parameter region has default controls Region and Compare',
            ),
        );
        expect(() => assertValidParameterControls(undefined)).not.toThrow();
    });
});
