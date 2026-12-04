import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { youtubeAnalyticsCatalog } from './catalog';
import { youtubeAnalyticsConnection } from './connection';
import { youtubeAnalyticsModels } from './models';
import { youtubeAnalyticsQuery } from './query';
import { youtubeAnalyticsSpec } from './spec';

export const youtubeAnalyticsIntegration = defineLiveIntegration({
    connector: ApiConnectorType.YOUTUBE_ANALYTICS,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.YOUTUBE_ANALYTICS]
        .messageLabel,
    connection: youtubeAnalyticsConnection,
    catalog: youtubeAnalyticsCatalog,
    models: youtubeAnalyticsModels,
    query: youtubeAnalyticsQuery,
    spec: youtubeAnalyticsSpec,
});
