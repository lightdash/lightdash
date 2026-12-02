import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { statsigConnection } from './connection';
import { statsigModel } from './model';
import { statsigQuery } from './query';
import { statsigSpec } from './spec';

export const statsigIntegration = defineLiveIntegration({
    connector: ApiConnectorType.STATSIG,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.STATSIG].messageLabel,
    kind: 'reports',
    connection: statsigConnection,
    model: statsigModel,
    query: statsigQuery,
    spec: statsigSpec,
});
