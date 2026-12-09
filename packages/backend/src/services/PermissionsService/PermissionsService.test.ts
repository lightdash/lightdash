import { ForbiddenError, type AnonymousAccount } from '@lightdash/common';
import { type AppModel } from '../../models/AppModel';
import { type DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { PermissionsService } from './PermissionsService';

const buildService = (latestVersion: unknown) =>
    new PermissionsService({
        dashboardModel: {} as DashboardModel,
        appModel: {
            getLatestReadyVersion: vi.fn(async () => latestVersion),
        } as unknown as AppModel,
    });

const dataAppAccount = {
    embed: { projectUuid: 'project-uuid' },
    access: { content: { type: 'dataApp', appUuid: 'app-uuid' } },
} as unknown as AnonymousAccount;

const versionLinking = (chartUuid: string | null) => ({
    consumer_data_references: {
        references: [{ kind: 'savedChart', chartUuid }],
    },
});

describe('PermissionsService.checkEmbedPermissions for data apps', () => {
    test('allows a chart the latest app version links', async () => {
        await expect(
            buildService(versionLinking('chart-uuid')).checkEmbedPermissions(
                dataAppAccount,
                'chart-uuid',
            ),
        ).resolves.toBeUndefined();
    });

    test.each([
        ['links another chart', versionLinking('other-chart-uuid')],
        ['has an unresolved link', versionLinking(null)],
        ['has no saved data references', { consumer_data_references: null }],
        ['has no ready version', null],
    ])('rejects a chart when the app %s', async (_, latestVersion) => {
        await expect(
            buildService(latestVersion).checkEmbedPermissions(
                dataAppAccount,
                'chart-uuid',
            ),
        ).rejects.toThrow(ForbiddenError);
    });
});
