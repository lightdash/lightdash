import { LightdashSdkVersionHeader } from '@lightdash/common';
import { type Request } from 'express';
import { type ServiceRepository } from '../../services/ServiceRepository';
import { ProjectDashboardControllerV2 } from './ProjectDashboardController';

describe('ProjectDashboardControllerV2 update', () => {
    it.each([
        { sdkVersion: '3.244.1', shown: false },
        { sdkVersion: '3.245.0', shown: true },
    ])(
        'saves from SDK $sdkVersion, shown composer tiles: $shown',
        async ({ sdkVersion, shown }) => {
            const updateFromAccount = vi.fn().mockResolvedValue({});
            const controller = new ProjectDashboardControllerV2({
                getDashboardService: () => ({ updateFromAccount }),
            } as unknown as ServiceRepository);
            const body = { name: 'Renamed' };
            const request = {
                account: {},
                header: (name: string) =>
                    name === LightdashSdkVersionHeader ? sdkVersion : undefined,
            } as unknown as Request;

            await controller.update('project', 'dashboard', body, request);

            expect(updateFromAccount).toHaveBeenCalledWith(
                request.account,
                'dashboard',
                body,
                {
                    projectUuid: 'project',
                    clientShowsComposerChartTiles: shown,
                },
            );
        },
    );
});
