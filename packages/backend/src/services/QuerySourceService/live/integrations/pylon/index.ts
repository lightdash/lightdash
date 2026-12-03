import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { pylonCatalog } from './catalog';
import { pylonConnection } from './connection';
import { pylonModels } from './models';
import { pylonQuery } from './query';
import { pylonSpec } from './spec';

export const pylonIntegration = defineLiveIntegration({
    connector: ApiConnectorType.PYLON,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.PYLON].messageLabel,
    connection: pylonConnection,
    catalog: pylonCatalog,
    models: pylonModels,
    query: pylonQuery,
    spec: pylonSpec,
});
