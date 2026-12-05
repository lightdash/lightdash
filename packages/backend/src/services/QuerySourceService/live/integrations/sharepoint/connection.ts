import {
    ApiConnectorType,
    describeLiveStorageSelection,
    LIVE_INTEGRATION_CATALOG,
    MICROSOFT_GRAPH_ORIGIN,
    ParameterError,
} from '@lightdash/common';
import { readRule, type LiveConnection } from '../../sdk';
import { MICROSOFT_GRAPH_VERSION } from './system';

const CATALOG = LIVE_INTEGRATION_CATALOG[ApiConnectorType.SHAREPOINT];

// login.microsoftonline.com/<tenant id>/oauth2/v2.0/token
const TOKEN_URL =
    /^https:\/\/login\.microsoftonline\.com\/[0-9a-f-]{36}\/oauth2\/v2\.0\/token$/i;

export const sharepointConnection: LiveConnection<ApiConnectorType.SHAREPOINT> =
    {
        settings: CATALOG.settings,
        origins: [MICROSOFT_GRAPH_ORIGIN],
        // GET only reads: the sites, libraries and items the app was granted,
        // and the files' bytes
        access: () => ({
            rules: [
                readRule('GET', `${MICROSOFT_GRAPH_VERSION}/sites`),
                readRule('GET', `${MICROSOFT_GRAPH_VERSION}/drives`),
            ],
        }),
        // The customer's own Entra app, signed in with its client secret
        checkAuth: ({ type, oauthTokenUrl }) => {
            if (
                type !== 'oauth_client_credentials' ||
                (oauthTokenUrl && !TOKEN_URL.test(oauthTokenUrl))
            ) {
                throw new ParameterError(
                    "SharePoint live sources sign in with an Entra app's client id and secret",
                );
            }
        },
        describeTarget: ({ settings: { selection } }) =>
            `SharePoint: ${describeLiveStorageSelection(selection)}, one table per sheet`,
    };
