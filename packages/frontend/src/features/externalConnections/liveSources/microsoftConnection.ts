import {
    ApiConnectorType,
    getMicrosoftTokenUrl,
    MICROSOFT_ENTRA_ID,
    MICROSOFT_GRAPH_ORIGIN,
    MICROSOFT_GRAPH_SCOPE,
    type ExternalConnectionApiSource,
} from '@lightdash/common';
import { type TokenLiveSourceForm } from './tokenLiveSource';

// The tenant id and the app's client id, one per line
const SEPARATOR = '\n';

const splitTarget = (target: string) => {
    const [tenantId = '', clientId = ''] = target.split(SEPARATOR);
    return { tenantId, clientId };
};

const isEntraId = (value: string) => MICROSOFT_ENTRA_ID.test(value.trim());

/**
 * OneDrive and SharePoint through the customer's own Entra app: its
 * client secret is the token, and the server signs in with client credentials.
 */
export const MICROSOFT_TOKEN_FORM = {
    origin: MICROSOFT_GRAPH_ORIGIN,
    account: {
        label: 'Entra app',
        description: 'The app registered in your Microsoft tenant',
        placeholder: '00000000-0000-0000-0000-000000000000',
        invalidMessage:
            'Enter the directory (tenant) id and the application (client) id',
        normalize: (value) => value.trim(),
        parts: {
            fields: [
                {
                    label: 'Directory (tenant) ID',
                    description: "On the app's Overview page in Entra",
                    placeholder: '00000000-0000-0000-0000-000000000000',
                    kind: 'text',
                    invalidMessage: 'Use the tenant id, a GUID',
                    clean: (value) => value.trim(),
                    isValid: isEntraId,
                },
                {
                    label: 'Application (client) ID',
                    description: 'The client secret goes below',
                    placeholder: '00000000-0000-0000-0000-000000000000',
                    kind: 'text',
                    invalidMessage: 'Use the client id, a GUID',
                    clean: (value) => value.trim(),
                    isValid: isEntraId,
                },
            ],
            split: (target) => {
                const { tenantId, clientId } = splitTarget(target);
                return [tenantId, clientId];
            },
            join: (values) =>
                values.some(Boolean) ? values.join(SEPARATOR) : '',
        },
        isValid: (value) => {
            const { tenantId, clientId } = splitTarget(value);
            return isEntraId(tenantId) && isEntraId(clientId);
        },
    },
    tokenLabel: 'Client secret',
    tokenHint:
        'The app needs the Graph application permission Sites.Read.All, with admin consent',
    getAuth: (target) => {
        const { tenantId, clientId } = splitTarget(target);
        return {
            type: 'oauth_client_credentials',
            oauthTokenUrl: getMicrosoftTokenUrl(tenantId),
            oauthClientId: clientId,
            oauthClientAuthMethod: 'body',
            oauthScopes: [MICROSOFT_GRAPH_SCOPE],
        };
    },
    toApiSource: (target: string, existing?: ExternalConnectionApiSource) => ({
        connector: ApiConnectorType.MICROSOFT,
        tenantId: splitTarget(target).tenantId,
        // Files are picked after connecting; editing keeps them
        selection:
            existing?.connector === ApiConnectorType.MICROSOFT
                ? existing.selection
                : { items: [] },
    }),
    getAccountId: ({ apiSource, oauthClientId }) =>
        apiSource?.connector === ApiConnectorType.MICROSOFT
            ? [apiSource.tenantId, oauthClientId ?? ''].join(SEPARATOR)
            : '',
    getAccess: () => ({
        allowedMethods: ['GET'],
        allowedPathPrefixes: ['/v1.0/sites', '/v1.0/drives'],
        allowedContentTypes: [],
    }),
} satisfies TokenLiveSourceForm;
