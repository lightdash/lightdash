import { NotFoundError, type DashboardTile } from '@lightdash/common';
import type { DashboardModel } from '../../../models/DashboardModel/DashboardModel';
import { canRecipientViewSpace } from '../../SpaceService/canRecipientViewSpace';
import type { SpacePermissionService } from '../../SpaceService/SpacePermissionService';
import type { NotificationSubjectLoader } from '../NotificationLoaders';

const getTileName = ({ properties }: DashboardTile): string | null =>
    properties.title ||
    ('chartName' in properties && properties.chartName) ||
    null;

export const createDashboardTileLoader =
    ({
        dashboardModel,
        spacePermissionService,
    }: {
        dashboardModel: Pick<DashboardModel, 'getByIdOrSlug'>;
        spacePermissionService: Pick<SpacePermissionService, 'resolveAccess'>;
    }): NotificationSubjectLoader<'dashboardTile'> =>
    async (ref) => {
        try {
            const dashboard = await dashboardModel.getByIdOrSlug(
                ref.dashboardUuid,
            );
            const tile = dashboard.tiles.find(
                ({ uuid }) => uuid === ref.dashboardTileUuid,
            );
            if (!tile) return null;

            return {
                subject: {
                    ...ref,
                    organizationUuid: dashboard.organizationUuid,
                    projectUuid: dashboard.projectUuid,
                    dashboardName: dashboard.name,
                    tileName: getTileName(tile),
                    tabUuid: tile.tabUuid ?? null,
                },
                canView: (recipient) =>
                    canRecipientViewSpace(
                        spacePermissionService,
                        recipient,
                        dashboard.spaceUuid,
                    ),
            };
        } catch (error) {
            if (error instanceof NotFoundError) return null;
            throw error;
        }
    };
