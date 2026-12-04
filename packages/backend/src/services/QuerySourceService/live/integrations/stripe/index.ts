import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { stripeCatalog } from './catalog';
import { stripeConnection } from './connection';
import { stripeModels } from './models';
import { stripeQuery } from './query';
import { stripeSpec } from './spec';

export const stripeIntegration = defineLiveIntegration({
    connector: ApiConnectorType.STRIPE,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.STRIPE].messageLabel,
    connection: stripeConnection,
    catalog: stripeCatalog,
    models: stripeModels,
    query: stripeQuery,
    spec: stripeSpec,
});
