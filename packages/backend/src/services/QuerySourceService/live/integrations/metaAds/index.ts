import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { metaAdsCatalog } from './catalog';
import { metaAdsConnection } from './connection';
import { metaAdsModels } from './models';
import { metaAdsQuery } from './query';
import { metaAdsSpec } from './spec';

export const metaAdsIntegration = defineLiveIntegration({
    connector: ApiConnectorType.META_ADS,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.META_ADS].messageLabel,
    connection: metaAdsConnection,
    catalog: metaAdsCatalog,
    models: metaAdsModels,
    query: metaAdsQuery,
    spec: metaAdsSpec,
});
