import { FeatureFlags } from '@lightdash/common';
import {
    canonicalOAuthResource,
    requestedOAuthResource,
} from './oauthResources';
import { resolveOAuthSecurityStrict } from './security';

const site = 'https://server.example/base/';
const api = 'https://server.example/base';
const mcp = `${api}/api/v1/mcp`;
const gateway = 'https://gateway.example';
const pathGateway = 'https://gateway.example/lightdash/mcp';
const aliases = [gateway, pathGateway];
const projectUuid = '11111111-1111-4111-8111-111111111111';

it.each([api, `${api}/`])('canonicalises API resource %s', (raw) => {
    expect(canonicalOAuthResource(site, raw, [])).toBe(api);
});
it.each([
    mcp,
    `${mcp}/`,
    `${mcp}/projects/11111111-1111-4111-8111-111111111111`,
    `${mcp}/projects/11111111-1111-4111-8111-111111111111/`,
])('canonicalises MCP resource %s', (raw) => {
    expect(canonicalOAuthResource(site, raw, [])).toBe(mcp);
});
it.each([
    'https://foreign.example/base',
    `${api}/other`,
    `${api}?q=1`,
    `${api}#f`,
    `${api}?`,
    `${api}#`,
    'https://user@server.example/base',
    `${mcp}/other`,
    `${mcp}/projects/not-a-uuid`,
    `${mcp}/projects/11111111-1111-4111-8111-111111111111/other`,
])('rejects resource %s', (raw) => {
    expect(canonicalOAuthResource(site, raw, [])).toBeNull();
});
it.each([['one', 'two'], '', null, {}])(
    'rejects malformed resource %j',
    (resource) => {
        expect(() =>
            requestedOAuthResource(site, { body: { resource }, query: {} }, []),
        ).toThrow(
            expect.objectContaining({ name: 'invalid_target', status: 400 }),
        );
    },
);
it('rejects duplicate resource values across body and query', () => {
    expect(() =>
        requestedOAuthResource(
            site,
            {
                body: { resource: api },
                query: { resource: api },
            },
            [],
        ),
    ).toThrow(expect.objectContaining({ name: 'invalid_target' }));
});
it('reads only AgentIdentity and passes undefined for anonymous evaluation', async () => {
    const flags = { get: vi.fn().mockResolvedValue({ enabled: true }) };
    await expect(resolveOAuthSecurityStrict(flags, null)).resolves.toBe(true);
    expect(flags.get).toHaveBeenCalledExactlyOnceWith({
        featureFlagId: FeatureFlags.AgentIdentity,
        user: undefined,
    });
});
it('uses the authenticated user for strict evaluation', async () => {
    const flags = { get: vi.fn().mockResolvedValue({ enabled: false }) };
    const user = { userUuid: 'user', organizationUuid: 'org' };
    await expect(resolveOAuthSecurityStrict(flags, user)).resolves.toBe(false);
    expect(flags.get).toHaveBeenCalledExactlyOnceWith({
        featureFlagId: FeatureFlags.AgentIdentity,
        user,
    });
});

it('removes all configured trailing slashes from the canonical API resource', () => {
    expect(canonicalOAuthResource(`${api}///`, api, [])).toBe(api);
});

it.each([gateway, `${gateway}/`, pathGateway, `${pathGateway}/`])(
    'canonicalises configured alias %s to the MCP resource',
    (raw) => {
        expect(canonicalOAuthResource(site, raw, aliases)).toBe(mcp);
    },
);
it.each([
    `${gateway}/projects/${projectUuid}`,
    `${pathGateway}/projects/${projectUuid}`,
    `${gateway}/other`,
    `${gateway}?q=1`,
    `${gateway}#f`,
    `${gateway}?`,
    'https://other-gateway.example',
    'http://gateway.example',
    'https://Gateway.example',
    'https://user@gateway.example',
    'https://user:secret@gateway.example',
])('rejects resource %s outside the configured aliases', (raw) => {
    expect(canonicalOAuthResource(site, raw, aliases)).toBeNull();
});
it('rejects an alias-shaped resource when no aliases are configured', () => {
    expect(canonicalOAuthResource(site, gateway, [])).toBeNull();
});
it.each([api, `${api}/`])(
    'keeps the API resource %s when aliases are configured',
    (raw) => {
        expect(canonicalOAuthResource(site, raw, aliases)).toBe(api);
    },
);
it('returns the MCP resource for a requested alias', () => {
    expect(
        requestedOAuthResource(
            site,
            { body: { resource: gateway }, query: {} },
            aliases,
        ),
    ).toBe(mcp);
});
it('rejects a requested resource on an unlisted host', () => {
    expect(() =>
        requestedOAuthResource(
            site,
            { body: { resource: 'https://other-gateway.example' }, query: {} },
            aliases,
        ),
    ).toThrow(expect.objectContaining({ name: 'invalid_target', status: 400 }));
});
