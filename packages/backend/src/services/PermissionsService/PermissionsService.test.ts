import { ForbiddenError, type AnonymousAccount } from '@lightdash/common';
import { type DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { PermissionsService } from './PermissionsService';

const service = new PermissionsService({
    dashboardModel: {} as DashboardModel,
});

const dataAppAccount = (chartUuids: string[]) =>
    ({
        embed: { projectUuid: 'project-uuid' },
        access: {
            content: { type: 'dataApp', appUuid: 'app-uuid', chartUuids },
        },
    }) as unknown as AnonymousAccount;

describe('PermissionsService.checkEmbedPermissions for data apps', () => {
    test('allows a chart the app links', async () => {
        await expect(
            service.checkEmbedPermissions(
                dataAppAccount(['chart-uuid']),
                'chart-uuid',
            ),
        ).resolves.toBeUndefined();
    });

    test.each([
        ['links another chart', ['other-chart-uuid']],
        ['links no charts', []],
    ])('rejects a chart when the app %s', async (_, chartUuids) => {
        await expect(
            service.checkEmbedPermissions(
                dataAppAccount(chartUuids),
                'chart-uuid',
            ),
        ).rejects.toThrow(ForbiddenError);
    });
});
