import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineStorageIntegration, STORAGE_FORMATS } from '../../sdk';
import { googleDriveConnection } from './connection';
import { googleDriveSpec } from './spec';
import { googleDriveSystem } from './system';

export const googleDriveIntegration = defineStorageIntegration({
    connector: ApiConnectorType.GOOGLE_DRIVE,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.GOOGLE_DRIVE].messageLabel,
    connection: googleDriveConnection,
    system: googleDriveSystem,
    formats: STORAGE_FORMATS,
    selectionOf: ({ selection }) => selection,
    models: { declared: [] },
    spec: googleDriveSpec,
});
