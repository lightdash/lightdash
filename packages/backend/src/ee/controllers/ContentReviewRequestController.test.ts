import { ContentReviewContentType } from '@lightdash/common';
import { type Request } from 'express';
import { buildAccount } from '../../auth/account/account.mock';
import { type ServiceRepository } from '../../services/ServiceRepository';
import { ContentReviewRequestController } from './ContentReviewRequestController';

const setup = () => {
    const service = {
        findSimilarContentWithAi: vi.fn().mockResolvedValue([]),
    };
    const controller = new ContentReviewRequestController({
        getContentReviewRequestService: () => service,
    } as unknown as ServiceRepository);
    const req = { account: buildAccount() } as Request;
    return { controller, service, req };
};

it('keeps POST on the AI-only path', async () => {
    const { controller, service, req } = setup();
    const body = {
        contentType: ContentReviewContentType.CHART,
        name: 'Revenue',
        excludeContentUuid: 'source',
    };
    expect(await controller.compareSimilar(req, 'project', body)).toEqual({
        status: 'ok',
        results: [],
    });
    expect(service.findSimilarContentWithAi).toHaveBeenCalledWith(
        expect.anything(),
        'project',
        body,
    );
});
