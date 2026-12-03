import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { statsigCatalog } from './catalog';
import { statsigConnection } from './connection';
import { statsigModels } from './models';
import { statsigQuery } from './query';
import { statsigSpec } from './spec';

export const statsigIntegration = defineLiveIntegration({
    connector: ApiConnectorType.STATSIG,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.STATSIG].messageLabel,
    connection: statsigConnection,
    catalog: statsigCatalog,
    models: statsigModels,
    query: statsigQuery,
    spec: statsigSpec,
});
