import {
    AMAZON_S3_ORIGIN,
    ApiConnectorType,
    describeLiveStorageSelection,
    LIVE_INTEGRATION_CATALOG,
    ParameterError,
} from '@lightdash/common';
import { readRule, type LiveConnection } from '../../sdk';

const CATALOG = LIVE_INTEGRATION_CATALOG[ApiConnectorType.AMAZON_S3];

export const amazonS3Connection: LiveConnection<ApiConnectorType.AMAZON_S3> = {
    settings: CATALOG.settings,
    origins: [AMAZON_S3_ORIGIN],
    // The AWS SDK reads the bucket itself, with the access key; no request
    // goes through the HTTP transport, so the one rule only states reading
    access: () => ({ rules: [readRule('GET', '/')] }),
    // The secret access key is stored as the source's token
    checkAuth: ({ type }) => {
        if (type !== 'bearer_token') {
            throw new ParameterError(
                'Amazon S3 live sources sign in with an access key and its secret',
            );
        }
    },
    describeTarget: ({ settings: { bucket, prefix, selection } }) =>
        `Amazon S3 bucket ${bucket}${prefix ? `, under ${prefix}` : ''}: ${describeLiveStorageSelection(selection)}, one table per sheet`,
};
