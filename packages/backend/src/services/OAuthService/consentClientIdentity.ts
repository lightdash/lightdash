import {
    assertUnreachable,
    isOnDeviceRedirect,
    type OAuthConsentClientIdentity,
} from '@lightdash/common';
import { isClientIdMetadataDocumentUrl } from './clientIdMetadataDocument';

// A name on the consent page is only stated as fact for these matches. Each
// one fixes where the authorization code can go, so whoever registered the
// client cannot receive it unless they are the named app.
type KnownOAuthClient = {
    name: string;
    match:
        | { type: 'document'; clientId: RegExp }
        | { type: 'redirect'; uri: string }
        | { type: 'redirectScheme'; protocol: string }
        | { type: 'loopbackClient'; clientId: string };
};

const KNOWN_OAUTH_CLIENTS: KnownOAuthClient[] = [
    {
        name: 'Claude Code',
        match: {
            type: 'document',
            clientId:
                /^https:\/\/claude\.ai\/oauth\/claude-code-client-metadata$/,
        },
    },
    {
        name: 'Claude',
        match: {
            type: 'document',
            clientId:
                /^https:\/\/claude\.ai\/oauth\/mcp-oauth-client-metadata$/,
        },
    },
    {
        name: 'Codex',
        match: {
            type: 'document',
            clientId:
                /^https:\/\/chatgpt\.com\/oauth\/codex(\/[\w-]+)?\/client\.json$/,
        },
    },
    {
        name: 'ChatGPT',
        match: {
            type: 'document',
            clientId:
                /^https:\/\/chatgpt\.com\/oauth(\/[\w-]+)?\/client\.json$/,
        },
    },
    {
        name: 'Visual Studio Code',
        match: {
            type: 'document',
            clientId: /^https:\/\/vscode\.dev\/oauth\/client-metadata\.json$/,
        },
    },
    {
        name: 'Cursor',
        match: {
            type: 'document',
            clientId: /^https:\/\/cursor\.com\/oauth\/mcp-client\.json$/,
        },
    },
    {
        name: 'Grok',
        match: {
            type: 'document',
            clientId: /^https:\/\/grok\.com\/oauth\/mcp-client\.json$/,
        },
    },
    {
        name: 'Claude',
        match: {
            type: 'redirect',
            uri: 'https://claude.ai/api/mcp/auth_callback',
        },
    },
    {
        name: 'Claude',
        match: {
            type: 'redirect',
            uri: 'claude://claude.ai/mcp-auth-callback/sdk',
        },
    },
    {
        name: 'Cursor',
        match: {
            type: 'redirect',
            uri: 'https://www.cursor.com/agents/mcp/oauth/callback',
        },
    },
    {
        name: 'Cursor',
        match: {
            type: 'redirect',
            uri: 'cursor://anysphere.cursor-mcp/oauth/callback',
        },
    },
    {
        name: 'Lightdash mobile app',
        match: { type: 'redirectScheme', protocol: 'com.lightdash.mobile:' },
    },
    {
        name: 'Lightdash CLI tool',
        match: { type: 'loopbackClient', clientId: 'lightdash-cli' },
    },
];

const MAX_CLAIMED_NAME_LENGTH = 60;

const isLoopbackHost = (hostname: string): boolean =>
    ['localhost', '127.0.0.1', '[::1]'].includes(hostname);

const matchesKnownClient = (
    { match }: KnownOAuthClient,
    clientId: string,
    redirectUri: string,
    redirect: URL,
): boolean => {
    const isDocument = isClientIdMetadataDocumentUrl(clientId);
    switch (match.type) {
        case 'document':
            return isDocument && match.clientId.test(clientId);
        case 'redirect':
            return !isDocument && redirectUri === match.uri;
        case 'redirectScheme':
            return !isDocument && redirect.protocol === match.protocol;
        case 'loopbackClient':
            return (
                clientId === match.clientId &&
                redirect.protocol === 'http:' &&
                isLoopbackHost(redirect.hostname)
            );
        default:
            return assertUnreachable(match, 'Unknown known-client match');
    }
};

// Control and direction-override characters could make a claim read as ours.
const cleanClaimedName = (
    name: string | null,
    clientId: string,
): string | null => {
    const cleaned = (name ?? '')
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
        .trim()
        .slice(0, MAX_CLAIMED_NAME_LENGTH);
    return cleaned === '' || cleaned === clientId ? null : cleaned;
};

/**
 * Decides what the consent page may say about the app that is asking. A known
 * name needs a redirect this client may use, or the match proves nothing.
 */
export const classifyConsentClient = ({
    clientId,
    clientOrganizationUuid,
    userOrganizationUuid,
    storedName,
    redirectUri,
    isRedirectRegistered,
}: {
    clientId: string;
    clientOrganizationUuid: string | null;
    userOrganizationUuid: string;
    storedName: string | null;
    redirectUri: string;
    isRedirectRegistered: boolean;
}): OAuthConsentClientIdentity => {
    const claimedName = cleanClaimedName(storedName, clientId);
    let redirect: URL;
    try {
        redirect = new URL(redirectUri);
    } catch {
        return { type: 'unverifiedDevice', claimedName };
    }
    const onDevice = isOnDeviceRedirect(redirectUri);

    if (
        clientOrganizationUuid !== null &&
        clientOrganizationUuid === userOrganizationUuid
    ) {
        return { type: 'organization', name: claimedName ?? clientId };
    }

    const known = isRedirectRegistered
        ? KNOWN_OAUTH_CLIENTS.find((client) =>
              matchesKnownClient(client, clientId, redirectUri, redirect),
          )
        : undefined;
    if (known) return { type: 'known', name: known.name, onDevice };

    if (isClientIdMetadataDocumentUrl(clientId)) {
        const { host } = new URL(clientId);
        return {
            type: 'unverifiedHost',
            host,
            claimedName: claimedName === host ? null : claimedName,
            otherRedirectHost:
                onDevice || redirect.host === host ? null : redirect.host,
        };
    }
    if (onDevice) return { type: 'unverifiedDevice', claimedName };
    return {
        type: 'unverifiedHost',
        host: redirect.host,
        claimedName: claimedName === redirect.host ? null : claimedName,
        otherRedirectHost: null,
    };
};
