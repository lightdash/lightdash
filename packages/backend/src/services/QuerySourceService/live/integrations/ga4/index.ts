import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { ga4Catalog } from './catalog';
import { ga4Connection } from './connection';
import { ga4Models } from './models';
import { ga4Query } from './query';
import { ga4Spec } from './spec';

export const ga4Integration = defineLiveIntegration({
    connector: ApiConnectorType.GA4,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.GA4].messageLabel,
    connection: ga4Connection,
    catalog: ga4Catalog,
    models: ga4Models,
    query: ga4Query,
    spec: ga4Spec,
});
