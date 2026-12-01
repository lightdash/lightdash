import { configDefaults, defineConfig } from 'vitest/config';

// Files that mutate state every other file reads through: the seed project's
// data timezone and embed config (secret + allowed dashboards), the admin
// user's timezone and attributes, the seed project's results cache setting,
// and the seeded dashboard. They run one at a time, after the parallel group has finished.
const serialFiles = [
    // Turn the org agent identity flag on, which refuses PATs on MCP for every file.
    'tests/aiAgentMarkerPostgres.test.ts',
    'tests/agentConnectSnowflakeStub.test.ts',
    'tests/agentIdentityBigQueryServiceAccount.test.ts',
    'tests/userTimezone.test.ts',
    'tests/embedManagement.test.ts',
    'tests/embedChart.test.ts',
    'tests/embedDashboard.test.ts',
    'tests/embedTimezone.test.ts',
    'tests/dataAppVizRender.test.ts',
    // Assigns a temporary custom role on the seed project (projectPermissions).
    'tests/chartCustomSqlSavePermissions.test.ts',
    // Assigns temporary custom roles on the seed project, which a parallel
    // preview creation would copy and leave the roles undeletable; toggles
    // the org's dashboard-controls flag.
    'tests/composerChartPermissions.test.ts',
    // Toggles the org AI setting and a user attribute other files could read.
    'tests/dataAppAnalysisIsolation.test.ts',
    'tests/dashboardAnalysisIsolation.test.ts',
    // Asserts every project member's role name; must not overlap a file
    // that assigns a temporary custom role (dataAppVizRender).
    'tests/projectPermissions.test.ts',
    'tests/attributes.test.ts',
    'tests/catalog.test.ts',
    'tests/resultsCacheSettings.test.ts',
    // Turns the seed project's results cache on for live results.
    'tests/hydraLiveSource.test.ts',
    'tests/contentAsCode.test.ts',
    // Toggles the org's composer-charts flag.
    'tests/promotionNewSpacePermissions.test.ts',
];

const shared = {
    clearMocks: false,
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    globals: true,
    setupFiles: ['vitest.setup.ts'],
    pool: 'forks' as const,
};

export default defineConfig({
    test: {
        clearMocks: false,
        // Runs once per run (root project only): creates the shared warehouse
        // projects used by the parity suites.
        globalSetup: ['vitest.global-setup.ts'],
        projects: [
            {
                extends: false,
                test: {
                    ...shared,
                    name: 'parallel',
                    include: ['tests/**/*.test.ts'],
                    exclude: [...configDefaults.exclude, ...serialFiles],
                    fileParallelism: true,
                    // The preview pod is shared with the Playwright jobs, so
                    // this is a balance between idle workers and contention.
                    maxWorkers: 6,
                    sequence: { groupOrder: 0 },
                },
            },
            {
                extends: false,
                test: {
                    ...shared,
                    name: 'serial',
                    include: serialFiles,
                    fileParallelism: false,
                    sequence: { groupOrder: 1 },
                },
            },
        ],
    },
});
