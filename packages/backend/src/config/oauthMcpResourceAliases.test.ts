import { ParseError } from '@lightdash/common';
import { parseOAuthMcpResourceAliases } from './oauthMcpResourceAliases';

const site = 'https://server.example/';

it.each([undefined, '', ' ', ' , ,'])('returns no aliases for %j', (raw) => {
    expect(parseOAuthMcpResourceAliases(raw, site)).toEqual([]);
});

it('trims entries, strips trailing slashes and removes duplicates', () => {
    expect(
        parseOAuthMcpResourceAliases(
            ' https://gateway.example/ ,https://gateway.example,https://gateway.example/lightdash/mcp//, https://Gateway.example ',
            site,
        ),
    ).toEqual([
        'https://gateway.example',
        'https://gateway.example/lightdash/mcp',
        'https://Gateway.example',
    ]);
});

it.each([
    'gateway.example',
    '/api/v1/mcp',
    'http://gateway.example',
    'https://gateway.example?q=1',
    'https://gateway.example?',
    'https://gateway.example#f',
    'https://gateway.example#',
    'https://server.example',
    'https://server.example/',
])('rejects alias %s', (entry) => {
    const parse = () =>
        parseOAuthMcpResourceAliases(`https://gateway.example,${entry}`, site);
    expect(parse).toThrow(ParseError);
    expect(parse).toThrow('AUTH_OAUTH_SERVER_MCP_RESOURCE_ALIASES');
    expect(parse).toThrow(entry);
});

it.each([
    'https://user@gateway.example',
    'https://user:secret@gateway.example',
    'http://user:secret@gateway.example',
])('rejects alias with credentials without repeating it', (entry) => {
    const parse = () =>
        parseOAuthMcpResourceAliases(`https://gateway.example,${entry}`, site);
    expect(parse).toThrow(ParseError);
    expect(parse).toThrow(
        'AUTH_OAUTH_SERVER_MCP_RESOURCE_ALIASES". An entry must not contain credentials.',
    );
    expect(parse).not.toThrow('secret');
    expect(parse).not.toThrow('user');
});

it('explains that an alias cannot rename the API resource', () => {
    expect(() =>
        parseOAuthMcpResourceAliases('https://server.example/', site),
    ).toThrow('API resource');
});
