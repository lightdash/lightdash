import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { searchConsoleCatalog } from './catalog';
import { searchConsoleConnection } from './connection';
import { searchConsoleModels } from './models';
import { searchConsoleQuery } from './query';
import { searchConsoleSpec } from './spec';

export const searchConsoleIntegration = defineLiveIntegration({
    connector: ApiConnectorType.SEARCH_CONSOLE,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.SEARCH_CONSOLE]
        .messageLabel,
    connection: searchConsoleConnection,
    catalog: searchConsoleCatalog,
    models: searchConsoleModels,
    query: searchConsoleQuery,
    spec: searchConsoleSpec,
});
