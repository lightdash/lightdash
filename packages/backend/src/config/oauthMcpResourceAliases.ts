import { ParseError } from '@lightdash/common';
import { oauthApiResource } from '../auth/oauthScopes/oauthResources';

export const OAUTH_MCP_RESOURCE_ALIASES_ENV =
    'AUTH_OAUTH_SERVER_MCP_RESOURCE_ALIASES';

const HTTPS_AUTHORITY_PREFIX = 'https://';

const invalidAlias = (position: number, reason: string) =>
    new ParseError(
        `Cannot parse environment variable "${OAUTH_MCP_RESOURCE_ALIASES_ENV}". Entry ${position} ${reason}`,
    );

const isControlCharacter = (character: string): boolean => {
    const code = character.codePointAt(0) ?? 0;
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
};

const hasUnsafeCharacter = (entry: string): boolean =>
    /[\s\\]/.test(entry) || [...entry].some(isControlCharacter);

const authorityOf = (entry: string): string =>
    entry.slice(HTTPS_AUTHORITY_PREFIX.length).split('/')[0];

const canParseUrl = (entry: string): boolean => {
    try {
        return new URL(entry).protocol === 'https:';
    } catch {
        return false;
    }
};

const parseAlias = (
    entry: string,
    position: number,
    apiResource: string,
): string => {
    if (hasUnsafeCharacter(entry))
        throw invalidAlias(
            position,
            'must not contain whitespace, control characters or backslashes.',
        );
    if (!entry.startsWith(HTTPS_AUTHORITY_PREFIX))
        throw invalidAlias(position, 'must start with "https://".');
    if (entry.includes('?') || entry.includes('#'))
        throw invalidAlias(position, 'must not contain a query or a fragment.');
    const authority = authorityOf(entry);
    if (authority.includes('@'))
        throw invalidAlias(position, 'must not contain credentials.');
    if (authority.length === 0 || !canParseUrl(entry))
        throw invalidAlias(position, 'must be a valid URL with a host.');
    if (entry.endsWith('//'))
        throw invalidAlias(position, 'must not end with more than one slash.');
    const alias = entry.replace(/\/$/, '');
    if (alias === apiResource)
        throw invalidAlias(
            position,
            'must not equal the site URL, which is the API resource.',
        );
    return alias;
};

export const parseOAuthMcpResourceAliases = (
    raw: string | undefined,
    siteUrl: string,
): string[] => {
    const apiResource = oauthApiResource(siteUrl);
    const aliases = (raw ?? '')
        .split(',')
        .map((item, index) => ({ entry: item.trim(), position: index + 1 }))
        .filter(({ entry }) => entry.length > 0)
        .map(({ entry, position }) => parseAlias(entry, position, apiResource));
    return [...new Set(aliases)];
};
