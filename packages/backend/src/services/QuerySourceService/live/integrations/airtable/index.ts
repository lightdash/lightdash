import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { airtableCatalog } from './catalog';
import { airtableConnection } from './connection';
import { airtableModels } from './models';
import { airtableQuery } from './query';
import { airtableSpec } from './spec';

export const airtableIntegration = defineLiveIntegration({
    connector: ApiConnectorType.AIRTABLE,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.AIRTABLE].messageLabel,
    connection: airtableConnection,
    catalog: airtableCatalog,
    models: airtableModels,
    query: airtableQuery,
    spec: airtableSpec,
});
