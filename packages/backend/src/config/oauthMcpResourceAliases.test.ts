import { ParseError } from '@lightdash/common';
import { canonicalOAuthResource } from '../auth/oauthScopes/oauthResources';
import { parseOAuthMcpResourceAliases } from './oauthMcpResourceAliases';

const site = 'https://server.example/';
const mcp = 'https://server.example/api/v1/mcp';
const marker = 'EXAMPLE_MARKER';
const errorFor = (position: number, reason: string) =>
    `Cannot parse environment variable "AUTH_OAUTH_SERVER_MCP_RESOURCE_ALIASES". Entry ${position} ${reason}`;
const parseError = (raw: string): unknown => {
    try {
        parseOAuthMcpResourceAliases(raw, site);
    } catch (error) {
        return error;
    }
    return undefined;
};

it.each([undefined, '', ' ', ' , ,'])('returns no aliases for %j', (raw) => {
    expect(parseOAuthMcpResourceAliases(raw, site)).toEqual([]);
});

it('trims entries, strips one trailing slash and removes duplicates', () => {
    expect(
        parseOAuthMcpResourceAliases(
            ' https://gateway.example/ ,https://gateway.example,https://gateway.example/lightdash/mcp/, https://Gateway.example ',
            site,
        ),
    ).toEqual([
        'https://gateway.example',
        'https://gateway.example/lightdash/mcp',
        'https://Gateway.example',
    ]);
});

it.each([
    'https://gateway.example',
    'https://gateway.example/',
    'https://gateway.example/lightdash/mcp',
    'https://gateway.example/lightdash/mcp/',
    'https://gateway.example:8443/mcp/',
    'https://Gateway.example/MCP',
    'https://gateway.example/a//b',
    'https://gateway.example/a%20b',
    'https://gateway.example/@me',
    'https://xn--gteway-fta.example/mcp',
    'https://[::1]/mcp',
    'https://server.example/gateway',
])('accepts %s and matches a request with the same spelling', (entry) => {
    const aliases = parseOAuthMcpResourceAliases(entry, site);
    expect(aliases).toHaveLength(1);
    expect(canonicalOAuthResource(site, entry, aliases)).toBe(mcp);
});

it.each([
    ['gateway.example', 'must start with "https://".'],
    ['/api/v1/mcp', 'must start with "https://".'],
    ['http://gateway.example', 'must start with "https://".'],
    ['HTTPS://gateway.example', 'must start with "https://".'],
    ['https:gateway.example/gw', 'must start with "https://".'],
    ['https:/gateway.example/gw', 'must start with "https://".'],
    ['https:///gateway.example', 'must be a valid URL with a host.'],
    ['https://', 'must be a valid URL with a host.'],
    ['https://gateway.example:invalid', 'must be a valid URL with a host.'],
    [
        'https://gateway.example/a b',
        'must not contain whitespace, control characters or backslashes.',
    ],
    [
        'https://gateway.example/a\tb',
        'must not contain whitespace, control characters or backslashes.',
    ],
    [
        'https://gateway.example/a\u0007b',
        'must not contain whitespace, control characters or backslashes.',
    ],
    [
        'https://gateway.example/a\u0085b',
        'must not contain whitespace, control characters or backslashes.',
    ],
    [
        'https://gateway.example\\mcp',
        'must not contain whitespace, control characters or backslashes.',
    ],
    ['https://gateway.example?q=1', 'must not contain a query or a fragment.'],
    ['https://gateway.example?', 'must not contain a query or a fragment.'],
    ['https://gateway.example#f', 'must not contain a query or a fragment.'],
    ['https://gateway.example#', 'must not contain a query or a fragment.'],
    ['https://user@gateway.example', 'must not contain credentials.'],
    ['https://@gateway.example', 'must not contain credentials.'],
    ['https://gateway.example//', 'must not end with more than one slash.'],
    ['https://gateway.example/mcp//', 'must not end with more than one slash.'],
    [
        'https://gateway.example/mcp///',
        'must not end with more than one slash.',
    ],
    [
        'https://server.example',
        'must not equal the site URL, which is the API resource.',
    ],
    [
        'https://server.example/',
        'must not equal the site URL, which is the API resource.',
    ],
])('rejects alias %j by its position and reason', (entry, reason) => {
    const error = parseError(`https://gateway.example,${entry}`);
    expect(error).toBeInstanceOf(ParseError);
    expect((error as ParseError).message).toBe(errorFor(2, reason));
});

it.each([
    [`https://user:${marker}@gateway.example`, 'must not contain credentials.'],
    [
        `https://user:${marker}@gateway.example:invalid`,
        'must not contain credentials.',
    ],
    [
        `https://gateway.example/mcp?token=${marker}`,
        'must not contain a query or a fragment.',
    ],
    [
        `https://gateway.example/mcp#${marker}`,
        'must not contain a query or a fragment.',
    ],
    [`http://user:${marker}@gateway.example`, 'must start with "https://".'],
    [`${marker}`, 'must start with "https://".'],
    [
        `https://gateway.example\\${marker}`,
        'must not contain whitespace, control characters or backslashes.',
    ],
    [`https://gateway.example:${marker}`, 'must be a valid URL with a host.'],
    [
        `https://gateway.example/${marker}//`,
        'must not end with more than one slash.',
    ],
])('does not repeat rejected entry %j in the error', (entry, reason) => {
    const error = parseError(entry);
    expect(error).toBeInstanceOf(ParseError);
    expect((error as ParseError).message).toBe(errorFor(1, reason));
    expect((error as ParseError).message).not.toContain(marker);
    expect(String((error as ParseError).stack)).not.toContain(marker);
});

it('counts the position of an entry in the comma-separated list', () => {
    expect(
        (
            parseError(
                'https://gateway.example, ,https://gateway.example/mcp,http://gateway.example',
            ) as ParseError
        ).message,
    ).toBe(errorFor(4, 'must start with "https://".'));
});
