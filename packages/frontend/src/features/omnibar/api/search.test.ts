import { SearchItemType } from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import { type LightdashApi } from '../../../api';
import { getSearchResults, trackSearchResultOpened } from './search';

describe('omnibar search api', () => {
    it('passes searchSessionId when fetching search results', async () => {
        const lightdashApi = vi.fn().mockResolvedValue({});
        await getSearchResults(lightdashApi as unknown as LightdashApi, {
            projectUuid: 'project-1',
            query: 'monthly arr',
            source: 'omnibar',
            searchSessionId: 'session-123',
        });

        expect(lightdashApi).toHaveBeenCalledWith({
            url: '/projects/project-1/search/monthly%20arr?source=omnibar&searchSessionId=session-123',
            method: 'GET',
            body: undefined,
        });
    });

    it('posts search result opened outcome to backend', async () => {
        const lightdashApi = vi.fn().mockResolvedValue(null);
        await trackSearchResultOpened(lightdashApi as unknown as LightdashApi, {
            projectUuid: 'project-1',
            searchSessionId: 'session-123',
            query: 'monthly arr',
            source: 'omnibar',
            resultType: SearchItemType.CHART,
            resultId: 'chart-1',
        });

        expect(lightdashApi).toHaveBeenCalledWith({
            url: '/projects/project-1/search/opened',
            method: 'POST',
            body: JSON.stringify({
                searchSessionId: 'session-123',
                query: 'monthly arr',
                source: 'omnibar',
                resultType: SearchItemType.CHART,
                resultId: 'chart-1',
            }),
        });
    });
});
