import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        clearMocks: false,
        name: 'migration-integration-tests',
        include: [
            'src/**/database/migrations/__tests__/*.migration.integration.ts',
            'src/models/ProjectModel/ProjectModel.membershipOrdering.integration.test.ts',
            'src/models/ProjectModel/ProjectModel.defaultUserSpaces.integration.test.ts',
            'src/models/FeatureFlagModel/FeatureFlagModel.resolution.integration.test.ts',
            'src/models/NotificationsModel/NotificationsModel.inApp.integration.test.ts',
            'src/services/NotificationsService/NotificationsService.integration.test.ts',
            'src/models/SchedulerModel/SchedulerModel.attention.integration.test.ts',
            'src/models/UsageQueryHistoryModel.integration.test.ts',
            'src/models/UserFavoritesModel.integration.test.ts',
            'src/models/GroupsModel.updateGroup.integration.test.ts',
            'src/ee/models/ManagedAgentModel.statementTimeout.integration.test.ts',
            'src/models/MobileSignInCodeModel.integration.test.ts',
            'src/models/SavedChartModel.accessTarget.integration.test.ts',
            'src/models/SpaceModel.moveToSpace.integration.test.ts',
            'src/models/SpacePermissionModel.userFilter.integration.test.ts',
            'src/models/ComposerChartModel.uuidOrSlug.integration.test.ts',
            'src/database/entities/organizationColorPalettes.integration.test.ts',
            'src/models/QueryHistoryModel/QueryHistoryModel.resultsCacheStats.integration.test.ts',
        ],
        environment: 'node',
        testTimeout: 120000,
        hookTimeout: 600000,
        teardownTimeout: 60000,
        globals: true,
        env: {
            TZ: 'UTC',
            NODE_ENV: 'test',
        },
    },
});
