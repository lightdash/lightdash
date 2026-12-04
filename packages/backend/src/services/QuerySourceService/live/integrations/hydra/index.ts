import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { hydraCatalog } from './catalog';
import { hydraConnection } from './connection';
import { hydraModels } from './models';
import { hydraQuery } from './query';
import { hydraSpec } from './spec';

/**
 * Hydra, an integration with seeded data and no vendor behind it: it
 * answers from rows it makes itself, so nothing is called. An organization
 * has it until its feature flag is turned off.
 */
export const hydraIntegration = defineLiveIntegration({
    connector: ApiConnectorType.HYDRA,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.HYDRA].messageLabel,
    connection: hydraConnection,
    catalog: hydraCatalog,
    models: hydraModels,
    query: hydraQuery,
    spec: hydraSpec,
});
