import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { salesforceCatalog } from './catalog';
import { salesforceConnection } from './connection';
import { salesforceModels } from './models';
import { salesforceQuery } from './query';
import { salesforceSpec } from './spec';

export const salesforceIntegration = defineLiveIntegration({
    connector: ApiConnectorType.SALESFORCE,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.SALESFORCE].messageLabel,
    connection: salesforceConnection,
    catalog: salesforceCatalog,
    models: salesforceModels,
    query: salesforceQuery,
    spec: salesforceSpec,
});
