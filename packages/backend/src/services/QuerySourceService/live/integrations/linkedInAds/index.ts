import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { linkedInAdsCatalog } from './catalog';
import { linkedInAdsConnection } from './connection';
import { linkedInAdsModels } from './models';
import { linkedInAdsQuery } from './query';
import { linkedInAdsSpec } from './spec';

export const linkedInAdsIntegration = defineLiveIntegration({
    connector: ApiConnectorType.LINKEDIN_ADS,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.LINKEDIN_ADS].messageLabel,
    connection: linkedInAdsConnection,
    catalog: linkedInAdsCatalog,
    models: linkedInAdsModels,
    query: linkedInAdsQuery,
    spec: linkedInAdsSpec,
});
