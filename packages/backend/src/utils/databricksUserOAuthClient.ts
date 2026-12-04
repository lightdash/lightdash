import {
    AuthorizationError,
    DatabricksAuthenticationType,
    ParameterError,
    type CreateDatabricksCredentials,
} from '@lightdash/common';
import { isDatabricksCliOAuthClientId } from '@lightdash/warehouses';

const CLIENT_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Normalises a client ID for the "Sign in with Databricks" browser flow.
 * CLI clients only accept localhost redirects, so they can never work here.
 */
export const parseDatabricksUserOauthClientId = (
    value: string | null | undefined,
): string | null => {
    const clientId = value?.trim();
    if (!clientId) return null;
    if (!CLIENT_ID_PATTERN.test(clientId)) {
        throw new ParameterError('Invalid Databricks OAuth client ID');
    }
    if (isDatabricksCliOAuthClientId(clientId)) {
        throw new ParameterError(
            'This Databricks OAuth client only supports command line sign-in. Use the client ID of a custom OAuth app.',
        );
    }
    return clientId;
};

/** The project's own browser sign-in client, if it has one. */
export const getProjectDatabricksUserOauthClientId = (
    credentials: Pick<
        CreateDatabricksCredentials,
        'authenticationType' | 'oauthClientId' | 'userOauthClientId'
    >,
): string | null => {
    const configured = parseDatabricksUserOauthClientId(
        credentials.userOauthClientId,
    );
    if (configured) return configured;
    // On any other auth type `oauthClientId` is a service principal, not an app.
    if (
        credentials.authenticationType ===
            DatabricksAuthenticationType.OAUTH_U2M &&
        credentials.oauthClientId &&
        !isDatabricksCliOAuthClientId(credentials.oauthClientId)
    ) {
        return credentials.oauthClientId;
    }
    return null;
};

export type DatabricksBrowserOAuthClient = {
    clientId: string;
    clientSecret: string | undefined;
};

/**
 * Picks the OAuth client for a browser sign-in: the client an admin is trying
 * out, then the project's, then the instance's. Only the instance client has a
 * secret; project clients are public and rely on PKCE.
 */
export const selectDatabricksBrowserOAuthClient = ({
    requestedClientId,
    projectClientId,
    instance,
}: {
    requestedClientId: string | null;
    projectClientId: string | null;
    instance: {
        clientId: string | undefined;
        clientSecret: string | undefined;
    };
}): DatabricksBrowserOAuthClient => {
    const clientId = requestedClientId ?? projectClientId ?? instance.clientId;
    if (!clientId) {
        throw new AuthorizationError(
            'Databricks OAuth client is not configured',
        );
    }
    return {
        clientId,
        clientSecret:
            clientId === instance.clientId ? instance.clientSecret : undefined,
    };
};
