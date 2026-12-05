import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineStorageIntegration, STORAGE_FORMATS } from '../../sdk';
import { amazonS3Connection } from './connection';
import { amazonS3Spec } from './spec';
import { amazonS3System } from './system';

export const amazonS3Integration = defineStorageIntegration({
    connector: ApiConnectorType.AMAZON_S3,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.AMAZON_S3].messageLabel,
    connection: amazonS3Connection,
    system: amazonS3System,
    formats: STORAGE_FORMATS,
    selectionOf: ({ selection }) => selection,
    models: { declared: [] },
    spec: amazonS3Spec,
});
