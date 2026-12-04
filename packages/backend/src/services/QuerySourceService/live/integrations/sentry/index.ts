import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { sentryCatalog } from './catalog';
import { sentryConnection } from './connection';
import { sentryModels } from './models';
import { sentryQuery } from './query';
import { sentrySpec } from './spec';

export const sentryIntegration = defineLiveIntegration({
    connector: ApiConnectorType.SENTRY,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.SENTRY].messageLabel,
    connection: sentryConnection,
    catalog: sentryCatalog,
    models: sentryModels,
    query: sentryQuery,
    spec: sentrySpec,
});
