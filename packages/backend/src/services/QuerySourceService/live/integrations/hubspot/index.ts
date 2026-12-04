import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { hubspotCatalog } from './catalog';
import { hubspotConnection } from './connection';
import { hubspotModels } from './models';
import { hubspotQuery } from './query';
import { hubspotSpec } from './spec';

export const hubspotIntegration = defineLiveIntegration({
    connector: ApiConnectorType.HUBSPOT,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.HUBSPOT].messageLabel,
    connection: hubspotConnection,
    catalog: hubspotCatalog,
    models: hubspotModels,
    query: hubspotQuery,
    spec: hubspotSpec,
});
