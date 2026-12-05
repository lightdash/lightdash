import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineStorageIntegration, STORAGE_FORMATS } from '../../sdk';
import { microsoftConnection } from './connection';
import { microsoftSpec } from './spec';
import { microsoftSystem } from './system';

export const microsoftIntegration = defineStorageIntegration({
    connector: ApiConnectorType.MICROSOFT,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.MICROSOFT].messageLabel,
    connection: microsoftConnection,
    system: microsoftSystem,
    formats: STORAGE_FORMATS,
    selectionOf: ({ selection }) => selection,
    models: { declared: [] },
    spec: microsoftSpec,
});
