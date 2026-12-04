import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { amplitudeCatalog } from './catalog';
import { amplitudeConnection } from './connection';
import { amplitudeModels } from './models';
import { amplitudeQuery } from './query';
import { amplitudeSpec } from './spec';

export const amplitudeIntegration = defineLiveIntegration({
    connector: ApiConnectorType.AMPLITUDE,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.AMPLITUDE].messageLabel,
    connection: amplitudeConnection,
    catalog: amplitudeCatalog,
    models: amplitudeModels,
    query: amplitudeQuery,
    spec: amplitudeSpec,
});
