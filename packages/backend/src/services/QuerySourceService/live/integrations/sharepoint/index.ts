import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineStorageIntegration, STORAGE_FORMATS } from '../../sdk';
import { sharepointConnection } from './connection';
import { sharepointSpec } from './spec';
import { sharepointSystem } from './system';

export const sharepointIntegration = defineStorageIntegration({
    connector: ApiConnectorType.SHAREPOINT,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.SHAREPOINT].messageLabel,
    connection: sharepointConnection,
    system: sharepointSystem,
    formats: STORAGE_FORMATS,
    selectionOf: ({ selection }) => selection,
    models: { declared: [] },
    spec: sharepointSpec,
});
