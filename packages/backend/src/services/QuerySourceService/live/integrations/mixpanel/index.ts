import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { mixpanelCatalog } from './catalog';
import { mixpanelConnection } from './connection';
import { mixpanelModels } from './models';
import { mixpanelQuery } from './query';
import { mixpanelSpec } from './spec';

export const mixpanelIntegration = defineLiveIntegration({
    connector: ApiConnectorType.MIXPANEL,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.MIXPANEL].messageLabel,
    connection: mixpanelConnection,
    catalog: mixpanelCatalog,
    models: mixpanelModels,
    query: mixpanelQuery,
    spec: mixpanelSpec,
});
