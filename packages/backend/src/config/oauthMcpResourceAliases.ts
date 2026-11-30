import { ParseError } from '@lightdash/common';
import { canonicalOAuthResource } from '../auth/oauthScopes/oauthResources';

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

const hrefOf = (value: string): string | null => {
    try {
        return new URL(value).href;
    } catch {
        return null;
    }
};

const parseAlias = (
    entry: string,
    position: number,
    siteUrls: readonly string[],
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
    const href = hrefOf(entry);
    if (authority.length === 0 || href === null)
        throw invalidAlias(position, 'must be a valid URL with a host.');
    if (entry.endsWith('//'))
        throw invalidAlias(position, 'must not end with more than one slash.');
    if (entry !== href && entry !== href.replace(/\/$/, ''))
        throw invalidAlias(
            position,
            'must be in normalised URL form: a lower-case host in punycode, no default port, a percent-encoded path and no dot segments.',
        );
    const alias = entry.replace(/\/$/, '');
    if (
        siteUrls.some(
            (siteUrl) => canonicalOAuthResource(siteUrl, alias, []) !== null,
        )
    )
        throw invalidAlias(
            position,
            'must not be the site URL, its MCP URL or a project MCP URL.',
        );
    return alias;
};

export const parseOAuthMcpResourceAliases = (
    raw: string | undefined,
    siteUrl: string,
): string[] => {
    const siteUrls = [siteUrl, hrefOf(siteUrl) ?? siteUrl];
    const aliases = (raw ?? '')
        .split(',')
        .map((item, index) => ({ entry: item.trim(), position: index + 1 }))
        .filter(({ entry }) => entry.length > 0)
        .map(({ entry, position }) => parseAlias(entry, position, siteUrls));
    return [...new Set(aliases)];
};
