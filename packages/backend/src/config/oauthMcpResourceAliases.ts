import { ParseError } from '@lightdash/common';
import { oauthApiResource } from '../auth/oauthScopes/oauthResources';

export const OAUTH_MCP_RESOURCE_ALIASES_ENV =
    'AUTH_OAUTH_SERVER_MCP_RESOURCE_ALIASES';

const invalidAlias = (entry: string, reason: string) =>
    new ParseError(
        `Cannot parse environment variable "${OAUTH_MCP_RESOURCE_ALIASES_ENV}". Entry "${entry}" ${reason}`,
    );

const aliasWithCredentials = () =>
    new ParseError(
        `Cannot parse environment variable "${OAUTH_MCP_RESOURCE_ALIASES_ENV}". An entry must not contain credentials.`,
    );

const parseAbsoluteUrl = (entry: string): URL | null => {
    try {
        return new URL(entry);
    } catch {
        return null;
    }
};

export const parseOAuthMcpResourceAliases = (
    raw: string | undefined,
    siteUrl: string,
): string[] => {
    const entries = (raw ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);
    const aliases = entries.map((entry) => {
        const url = parseAbsoluteUrl(entry);
        if (url === null) throw invalidAlias(entry, 'must be an absolute URL.');
        if (url.username || url.password) throw aliasWithCredentials();
        if (url.protocol !== 'https:')
            throw invalidAlias(entry, 'must use https.');
        if (entry.includes('?') || entry.includes('#'))
            throw invalidAlias(
                entry,
                'must not contain a query or a fragment.',
            );
        const normalized = entry.replace(/\/+$/, '');
        if (normalized === oauthApiResource(siteUrl))
            throw invalidAlias(
                entry,
                'must not equal the site URL, which is the API resource.',
            );
        return normalized;
    });
    return [...new Set(aliases)];
};
