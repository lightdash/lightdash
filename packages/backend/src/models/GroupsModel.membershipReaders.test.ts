import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

const reviewMessage =
    "A service account's group membership carries user attributes only. " +
    'Queries that grant access must exclude internal users (users.is_internal = false). ' +
    'Review each changed query, then update the pinned counts.';

test(reviewMessage, () => {
    const src = path.resolve(__dirname, '..');
    const counts: Record<string, number> = {};
    const files = globSync('**/*.{ts,tsx,js,sql}', {
        cwd: src,
        exclude: [
            '**/{migrations,seeds,__tests__,__mocks__,__fixtures__,fixtures,testing}/**',
            '**/*.{test,spec,mock,fixture,fixtures}.*',
            '**/*Fixture{,s}.ts',
        ],
    });
    for (const file of files) {
        const source = readFileSync(path.join(src, file), 'utf8');
        const count = source.match(
            /\b(?:GroupMembershipTableName|group_memberships)\b/g,
        )?.length;
        if (count) counts[file.split(path.sep).join('/')] = count;
    }

    expect(counts).toEqual({
        '@types/knex-tables.d.ts': 2,
        'database/entities/groupMemberships.ts': 2,
        'models/AnalyticsModelSql.ts': 3,
        'models/AppAccessModel.ts': 5,
        'models/DashboardAccessModel.ts': 5,
        'models/DirectAccessModel.ts': 4,
        'models/DocumentAccessModel.ts': 5,
        'models/GroupsModel.ts': 36,
        'models/OrganizationMemberProfileModel.ts': 4,
        'models/ProjectModel/ProjectModel.ts': 8,
        'models/SavedChartAccessModel.ts': 5,
        'models/SavedSqlAccessModel.ts': 5,
        'models/SpaceModel.ts': 3,
        'models/SpacePermissionModel.ts': 10,
        'models/UsageDimensionsModel.ts': 1,
        'models/UserAttributesModel.ts': 4,
        'models/UserModel.ts': 9,
        'models/directAccessModelUtils.ts': 5,
    });
});
