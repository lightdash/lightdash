import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { attioCatalog } from './catalog';
import { attioConnection } from './connection';
import { attioModels } from './models';
import { attioQuery } from './query';
import { attioSpec } from './spec';

export const attioIntegration = defineLiveIntegration({
    connector: ApiConnectorType.ATTIO,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.ATTIO].messageLabel,
    connection: attioConnection,
    catalog: attioCatalog,
    models: attioModels,
    query: attioQuery,
    spec: attioSpec,
});
