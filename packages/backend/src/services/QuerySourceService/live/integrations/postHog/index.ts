import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { postHogCatalog } from './catalog';
import { postHogConnection } from './connection';
import { postHogModels } from './models';
import { postHogQuery } from './query';
import { postHogSpec } from './spec';

export const postHogIntegration = defineLiveIntegration({
    connector: ApiConnectorType.POSTHOG,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.POSTHOG].messageLabel,
    connection: postHogConnection,
    catalog: postHogCatalog,
    models: postHogModels,
    query: postHogQuery,
    spec: postHogSpec,
});
