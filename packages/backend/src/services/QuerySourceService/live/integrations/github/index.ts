import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { githubCatalog } from './catalog';
import { githubConnection } from './connection';
import { githubModels } from './models';
import { githubQuery } from './query';
import { githubSpec } from './spec';

export const githubIntegration = defineLiveIntegration({
    connector: ApiConnectorType.GITHUB,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.GITHUB].messageLabel,
    connection: githubConnection,
    catalog: githubCatalog,
    models: githubModels,
    query: githubQuery,
    spec: githubSpec,
});
