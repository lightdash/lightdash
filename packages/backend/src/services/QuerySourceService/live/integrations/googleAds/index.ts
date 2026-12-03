import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { googleAdsCatalog } from './catalog';
import { googleAdsConnection } from './connection';
import { googleAdsModels } from './models';
import { googleAdsQuery } from './query';
import { googleAdsSpec } from './spec';

export const googleAdsIntegration = defineLiveIntegration({
    connector: ApiConnectorType.GOOGLE_ADS,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.GOOGLE_ADS].messageLabel,
    connection: googleAdsConnection,
    catalog: googleAdsCatalog,
    models: googleAdsModels,
    query: googleAdsQuery,
    spec: googleAdsSpec,
});
