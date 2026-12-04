import {
    DashboardTileTypes,
    DEFAULT_DATA_APP_VIZ_LIST_SORT,
    LightdashSdkVersionHeader,
    LightdashVersionHeader,
} from '@lightdash/common';
import { type Request } from 'express';
import { type ServiceRepository } from '../../services/ServiceRepository';
import { EmbedController } from './embedController';

describe('EmbedController project chart type pagination', () => {
    it.each([
        {
            page: undefined,
            pageSize: undefined,
            expected: { page: 1, pageSize: 25 },
        },
        { page: 2, pageSize: undefined, expected: { page: 2, pageSize: 25 } },
        { page: undefined, pageSize: 10, expected: { page: 1, pageSize: 10 } },
        { page: 3, pageSize: 5, expected: { page: 3, pageSize: 5 } },
    ])(
        'paginates with page=$page and pageSize=$pageSize',
        async ({ page, pageSize, expected }) => {
            const listEmbedProjectDataAppVisualizations = vi
                .fn()
                .mockResolvedValue({ data: [] });
            const controller = new EmbedController({
                getEmbedService: () => ({
                    listEmbedProjectDataAppVisualizations,
                }),
            } as unknown as ServiceRepository);
            const request = {
                account: {
                    authentication: { type: 'jwt', source: 'embed-token' },
                    user: { type: 'anonymous' },
                },
            } as unknown as Request;

            await controller.listEmbedProjectDataAppVisualizations(
                request,
                '3675b69e-8324-4110-bdca-059031aa8da3',
                page,
                pageSize,
            );

            expect(listEmbedProjectDataAppVisualizations).toHaveBeenCalledWith(
                request.account,
                '3675b69e-8324-4110-bdca-059031aa8da3',
                expected,
                undefined,
                DEFAULT_DATA_APP_VIZ_LIST_SORT,
            );
        },
    );
});

describe('EmbedController dashboard tiles', () => {
    const tiles = [
        { uuid: 'markdown', type: DashboardTileTypes.MARKDOWN },
        { uuid: 'composer', type: DashboardTileTypes.COMPOSER_CHART },
    ];

    it.each([
        {
            client: 'SDK 3.244.1',
            headers: {
                [LightdashSdkVersionHeader]: '3.244.1',
                [LightdashVersionHeader]: '3.244.1',
            },
            expected: ['markdown'],
        },
        {
            client: 'SDK 3.245.0',
            headers: {
                [LightdashSdkVersionHeader]: '3.245.0',
                [LightdashVersionHeader]: '3.245.0',
            },
            expected: ['markdown', 'composer'],
        },
        {
            client: 'SDK too old to send its version',
            headers: { [LightdashVersionHeader]: '0.2600.0' },
            expected: ['markdown'],
        },
        {
            client: 'iframe',
            headers: { [LightdashVersionHeader]: '3.510.0' },
            expected: ['markdown', 'composer'],
        },
        { client: 'unknown', headers: {}, expected: ['markdown'] },
        {
            client: 'unreadable version',
            headers: { [LightdashVersionHeader]: 'undefined' },
            expected: ['markdown'],
        },
    ])('returns $expected to $client', async ({ headers, expected }) => {
        const controller = new EmbedController({
            getEmbedService: () => ({
                getDashboard: vi.fn().mockResolvedValue({ tiles }),
            }),
        } as unknown as ServiceRepository);

        const { results } = await controller.getEmbedDashboard(
            {
                account: {
                    authentication: { type: 'jwt', source: 'embed-token' },
                    user: { type: 'anonymous' },
                },
                header: (name: string) =>
                    new Map(Object.entries(headers)).get(name),
            } as unknown as Request,
            '3675b69e-8324-4110-bdca-059031aa8da3',
        );

        expect(results.tiles.map(({ uuid }) => uuid)).toEqual(expected);
    });
});
