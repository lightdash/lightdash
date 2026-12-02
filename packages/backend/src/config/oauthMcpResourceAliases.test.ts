import { ParseError } from '@lightdash/common';
import { canonicalOAuthResource } from '../auth/oauthScopes/oauthResources';
import { parseOAuthMcpResourceAliases } from './oauthMcpResourceAliases';

const site = 'https://server.example/';
const mcp = 'https://server.example/api/v1/mcp';
const marker = 'EXAMPLE_MARKER';
const projectUuid = '11111111-1111-4111-8111-111111111111';
const normalised =
    'must be in normalised URL form: a lower-case host in punycode, no default port, a percent-encoded path and no dot segments.';
const instanceUrl =
    'must not be the site URL, its MCP URL or a project MCP URL.';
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
            ' https://gateway.example/ ,https://gateway.example,https://gateway.example/lightdash/mcp/, https://other-gateway.example ',
            site,
        ),
    ).toEqual([
        'https://gateway.example',
        'https://gateway.example/lightdash/mcp',
        'https://other-gateway.example',
    ]);
});

it.each([
    'https://gateway.example',
    'https://gateway.example/',
    'https://gateway.example/lightdash/mcp',
    'https://gateway.example/lightdash/mcp/',
    'https://gateway.example:8443/mcp/',
    'https://gateway.example/MCP',
    'https://gateway.example./mcp',
    'https://192.0.2.10:8443/mcp',
    'https://gateway.example/a//b',
    'https://gateway.example/a%20b',
    'https://gateway.example/@me',
    'https://xn--gteway-fta.example/mcp',
    'https://[::1]/mcp',
    'https://server.example/gateway',
    'https://server.example/api/v1/mcp/other',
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
    ['https://Gateway.example/mcp', normalised],
    ['https://gateway.example:443/mcp', normalised],
    ['https://gateway.example:/mcp', normalised],
    ['https://b\u00fccher.example/mcp', normalised],
    ['https://gateway.exampl%65/mcp', normalised],
    ['https://g\u200bateway.example/mcp', normalised],
    ['https://gateway.example/x/../mcp', normalised],
    ['https://gateway.example/./mcp', normalised],
    ['https://gateway.example/\u00fc', normalised],
    ['https://gateway.example/a"b', normalised],
    ['https://[2001:0db8::1]/mcp', normalised],
    ['https://0x7f.1/mcp', normalised],
    ['https://SERVER.example', normalised],
    ['https://server.example:443', normalised],
    ['https://server.example', instanceUrl],
    ['https://server.example/', instanceUrl],
    ['https://server.example/api/v1/mcp', instanceUrl],
    ['https://server.example/api/v1/mcp/', instanceUrl],
    [`https://server.example/api/v1/mcp/projects/${projectUuid}`, instanceUrl],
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
    [`https://${marker}.example/mcp`, normalised],
    [`https://gateway.example/${marker}/../mcp`, normalised],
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

it.each([
    'https://SERVER.example:443',
    'https://SERVER.example:443/',
    'https://server.example/base/../',
    'https://Server.example',
])(
    'rejects an alias that is another spelling of site URL %s',
    (nonNormalisedSite) => {
        const parse = (entry: string) => () =>
            parseOAuthMcpResourceAliases(entry, nonNormalisedSite);
        expect(parse('https://server.example')).toThrow(
            errorFor(1, instanceUrl),
        );
        expect(parse('https://server.example/api/v1/mcp')).toThrow(
            errorFor(1, instanceUrl),
        );
        expect(
            parse(`https://server.example/api/v1/mcp/projects/${projectUuid}/`),
        ).toThrow(errorFor(1, instanceUrl));
        expect(parse('https://gateway.example')()).toEqual([
            'https://gateway.example',
        ]);
    },
);

it('keeps a site URL that is not a valid URL as a literal', () => {
    expect(parseOAuthMcpResourceAliases('https://gateway.example', '')).toEqual(
        ['https://gateway.example'],
    );
});
