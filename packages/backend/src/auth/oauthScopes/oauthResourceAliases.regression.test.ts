import { parseOAuthMcpResourceAliases } from '../../config/oauthMcpResourceAliases';
import {
    canonicalOAuthResource,
    oauthApiResource,
    oauthMcpResource,
} from './oauthResources';

const sites = [
    'https://lightdash.example.com',
    'https://lightdash.example.com/',
    'https://lightdash.example.com/base',
    'http://localhost:8080',
];

const aliases = [
    'https://gw.example/api/v1/mcp',
    'https://gw-b.example',
    'https://gw.example/lightdash/mcp',
];

const UUID = '3f2b8c1e-5a4d-4e7f-9b6a-0c1d2e3f4a5b';

const mutate = (s: string): string[] => {
    const host = s.slice(8).split('/')[0];
    const rest = s.slice(8 + host.length);
    return [
        s.toUpperCase(),
        s.replace('https:', 'HTTPS:'),
        `https://${host.toUpperCase()}${rest}`,
        `https://${host}:443${rest}`,
        `https://${host}.${rest}`,
        `https://u@${host}${rest}`,
        `https://@${host}${rest}`,
        `https://:@${host}${rest}`,
        `https://${host}/.${rest}`,
        `https://${host}/x/..${rest}`,
        `https://${host}/${rest}`,
        `https://${host}${rest.replace(/\//g, '%2F')}`,
        `https://${host}${rest.replace(/\//g, '\\')}`,
        `https://${host.replace(/\./g, '%2E')}${rest}`,
        `https:${host}${rest}`,
        `https:/${host}${rest}`,
        `https:///${host}${rest}`,
        `http://${host}${rest}`,
        `wss://${host}${rest}`,
        ` ${s}`,
        `${s} `,
        `\t${s}`,
        `${s}\n`,
        `${s}//`,
        `${s};p`,
        `${s}?`,
        `${s}?x=1`,
        `${s}#`,
        `${s}#f`,
        `${s}/sub`,
        `${s}/projects/${UUID}`,
        `${s}/${'a'.repeat(5000)}`,
        s.replace('gw', '\uff47w'),
        s.replace('gw', 'g\u200bw'),
        encodeURIComponent(s),
        `https://x.${host}${rest}`,
        `https://${host}.evil.example${rest}`,
    ];
};

describe.each(sites)('MCP resource aliases with SITE_URL %s', (site) => {
    const api = oauthApiResource(site);
    const mcp = oauthMcpResource(site);
    const parsed = parseOAuthMcpResourceAliases(aliases.join(','), site);

    it.each(aliases)(
        'maps %s and its one-slash form to the MCP resource only',
        (alias) => {
            expect(canonicalOAuthResource(site, alias, parsed)).toBe(mcp);
            expect(canonicalOAuthResource(site, `${alias}/`, parsed)).toBe(mcp);
        },
    );

    it.each(aliases)(
        'a mutated spelling of %s gives the same result as with no aliases',
        (alias) => {
            const mutated = mutate(alias).filter(
                (raw) => raw !== alias && raw !== `${alias}/`,
            );
            expect(
                mutated.map((raw) => [
                    raw,
                    canonicalOAuthResource(site, raw, parsed),
                ]),
            ).toEqual(
                mutated.map((raw) => [
                    raw,
                    canonicalOAuthResource(site, raw, []),
                ]),
            );
        },
    );

    it('an alias never yields the API resource', () => {
        for (const alias of aliases)
            for (const raw of [alias, `${alias}/`, ...mutate(alias)])
                if (canonicalOAuthResource(site, raw, []) === null)
                    expect(canonicalOAuthResource(site, raw, parsed)).not.toBe(
                        api,
                    );
    });
});

describe('boot validation of MCP resource aliases', () => {
    const site = 'https://lightdash.example.com';
    const SECRET = 'S3CR3Tzz';

    it.each([
        `https://${SECRET}@gw.example`,
        `https://u:${SECRET}@gw.example`,
        `http://gw.example/${SECRET}`,
        `http://u:${SECRET}@gw.example`,
        `ftp://gw.example/${SECRET}`,
        `wss://gw.example/api/v1/mcp?${SECRET}`,
        `http://gw.example#${SECRET}`,
        `https://gw.example/x#${SECRET}`,
        `https://gw.example/x?token=${SECRET}`,
        `https://gw.example /${SECRET}`,
        `https://gw.example:99999/${SECRET}`,
        `gw.example/${SECRET}`,
        `https://u:${SECRET}@gw.example:99999`,
        `https:gw.example/${SECRET}`,
        `https://gw.example\\${SECRET}`,
    ])('the error for %s names neither the entry nor its secret', (entry) => {
        let message = '';
        try {
            parseOAuthMcpResourceAliases(`https://ok.example,${entry}`, site);
        } catch (e) {
            message = (e as Error).message;
        }
        expect(message).toContain('AUTH_OAUTH_SERVER_MCP_RESOURCE_ALIASES');
        expect(message).not.toContain(SECRET);
        expect(message).not.toContain(entry);
    });

    it.each([
        'https://gw.example',
        'https://gw.example/',
        'https://gw.example/api/v1/mcp',
        'https://gw.example/api/v1/mcp/',
        'https://[2001:db8::1]/mcp',
        'https://192.0.2.10:8443/mcp',
        'https://xn--bcher-kva.example/mcp',
    ])(
        'the accepted entry %s matches a request with its own spelling',
        (entry) => {
            const parsed = parseOAuthMcpResourceAliases(entry, site);
            expect(canonicalOAuthResource(site, entry, parsed)).toBe(
                oauthMcpResource(site),
            );
        },
    );

    it.each([
        'https://GW.example/mcp',
        'https://gw.example:443/mcp',
        'https://gw.example:/mcp',
        'https://bücher.example/mcp',
        'https://gw.example/x/../mcp',
        'https://gw.example/./mcp',
        'https://gw.exampl%65/mcp',
        'https://gw.example/ü',
        'https://gw.example/a"b',
        'https://g\u200bw.example/mcp',
    ])(
        'rejects %s, which a client that sends the WHATWG URL href never matches',
        (entry) => {
            expect(() => parseOAuthMcpResourceAliases(entry, site)).toThrow();
        },
    );
});
