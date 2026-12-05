import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineStorageIntegration, STORAGE_FORMATS } from '../../sdk';
import { gdriveConnection } from './connection';
import { gdriveSpec } from './spec';
import { gdriveSystem } from './system';

export const gdriveIntegration = defineStorageIntegration({
    connector: ApiConnectorType.GDRIVE,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.GDRIVE].messageLabel,
    connection: gdriveConnection,
    system: gdriveSystem,
    formats: STORAGE_FORMATS,
    selectionOf: ({ selection }) => selection,
    models: { declared: [] },
    spec: gdriveSpec,
});
