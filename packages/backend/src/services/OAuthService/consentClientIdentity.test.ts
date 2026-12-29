import { classifyConsentClient } from './consentClientIdentity';

const USER_ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';

const classify = (
    overrides: Partial<Parameters<typeof classifyConsentClient>[0]>,
) =>
    classifyConsentClient({
        clientId: 'mcp-selfregistered',
        clientOrganizationUuid: null,
        userOrganizationUuid: USER_ORG,
        storedName: 'Claude',
        redirectUri: 'https://gateway.example/oauth/callback',
        isRedirectRegistered: true,
        ...overrides,
    });

describe('classifyConsentClient', () => {
    it.each([
        ['https://claude.ai/api/mcp/auth_callback', 'Claude', false],
        ['claude://claude.ai/mcp-auth-callback/sdk', 'Claude', true],
        ['https://www.cursor.com/agents/mcp/oauth/callback', 'Cursor', false],
        ['cursor://anysphere.cursor-mcp/oauth/callback', 'Cursor', true],
        ['com.lightdash.mobile://oauth/callback', 'Lightdash mobile app', true],
    ])(
        'names a self-registered client by its redirect %s',
        (redirectUri, name, onDevice) => {
            expect(classify({ redirectUri, storedName: 'Anything' })).toEqual({
                type: 'known',
                name,
                onDevice,
            });
        },
    );

    it.each([
        ['https://claude.ai/oauth/claude-code-client-metadata', 'Claude Code'],
        ['https://claude.ai/oauth/mcp-oauth-client-metadata', 'Claude'],
        ['https://chatgpt.com/oauth/client.json', 'ChatGPT'],
        ['https://chatgpt.com/oauth/abc123/client.json', 'ChatGPT'],
        ['https://chatgpt.com/oauth/codex/client.json', 'Codex'],
        ['https://chatgpt.com/oauth/codex/abc123/client.json', 'Codex'],
        ['https://vscode.dev/oauth/client-metadata.json', 'Visual Studio Code'],
        ['https://cursor.com/oauth/mcp-client.json', 'Cursor'],
        ['https://grok.com/oauth/mcp-client.json', 'Grok'],
    ])('names the document client %s', (clientId, name) => {
        expect(
            classify({
                clientId,
                storedName: 'Anything',
                redirectUri: 'http://127.0.0.1:33418/',
            }),
        ).toEqual({ type: 'known', name, onDevice: true });
    });

    it('does not lend a known name to a gateway that calls itself Claude', () => {
        expect(classify({})).toEqual({
            type: 'unverifiedHost',
            host: 'gateway.example',
            claimedName: 'Claude',
            otherRedirectHost: null,
        });
    });

    it.each([
        'https://claude.ai.evil.example/api/mcp/auth_callback',
        'https://claude.ai/other',
        'https://claude.ai/api/mcp/auth_callback?next=1',
    ])('does not match the lookalike redirect %s', (redirectUri) => {
        expect(classify({ redirectUri }).type).toBe('unverifiedHost');
    });

    it('classifies one client by the redirect used in this request', () => {
        const known = classify({
            redirectUri: 'https://claude.ai/api/mcp/auth_callback',
        });
        const unknown = classify({
            redirectUri: 'https://evil.example/callback',
        });
        expect(known.type).toBe('known');
        expect(unknown).toEqual({
            type: 'unverifiedHost',
            host: 'evil.example',
            claimedName: 'Claude',
            otherRedirectHost: null,
        });
    });

    it('withholds a known name when the redirect is not registered', () => {
        expect(
            classify({
                redirectUri: 'https://claude.ai/api/mcp/auth_callback',
                isRedirectRegistered: false,
            }),
        ).toEqual({
            type: 'unverifiedHost',
            host: 'claude.ai',
            claimedName: 'Claude',
            otherRedirectHost: null,
        });
    });

    it('leads a document client on an unknown host with that host', () => {
        expect(
            classify({
                clientId: 'https://unknown.example/client.json',
                redirectUri: 'http://localhost/callback',
            }),
        ).toEqual({
            type: 'unverifiedHost',
            host: 'unknown.example',
            claimedName: 'Claude',
            otherRedirectHost: null,
        });
    });

    it('says when a document client sends the code to another site', () => {
        expect(
            classify({
                clientId: 'https://unknown.example/client.json',
                redirectUri: 'https://elsewhere.example/callback',
            }),
        ).toEqual({
            type: 'unverifiedHost',
            host: 'unknown.example',
            claimedName: 'Claude',
            otherRedirectHost: 'elsewhere.example',
        });
    });

    it.each(['http://localhost:8787/callback', 'http://127.0.0.1/callback'])(
        'names no one for a self-registered loopback client at %s',
        (redirectUri) => {
            expect(
                classify({ redirectUri, storedName: 'Claude Code' }),
            ).toEqual({
                type: 'unverifiedDevice',
                claimedName: 'Claude Code',
            });
        },
    );

    it('names the CLI only on a loopback redirect', () => {
        expect(
            classify({
                clientId: 'lightdash-cli',
                redirectUri: 'http://localhost:8100/callback',
            }),
        ).toEqual({
            type: 'known',
            name: 'Lightdash CLI tool',
            onDevice: true,
        });
        expect(
            classify({
                clientId: 'lightdash-cli',
                redirectUri: 'https://evil.example/callback',
            }).type,
        ).toBe('unverifiedHost');
    });

    it('trusts a client added by the user’s own organization', () => {
        expect(
            classify({
                clientId: 'oauth-admin',
                clientOrganizationUuid: USER_ORG,
                storedName: 'Reporting',
            }),
        ).toEqual({ type: 'organization', name: 'Reporting' });
    });

    it('does not trust a client added by another organization', () => {
        expect(
            classify({
                clientId: 'oauth-admin',
                clientOrganizationUuid: OTHER_ORG,
            }),
        ).toEqual({
            type: 'unverifiedHost',
            host: 'gateway.example',
            claimedName: 'Claude',
            otherRedirectHost: null,
        });
    });

    it('strips control and direction characters from a claimed name', () => {
        expect(
            classify({ storedName: '\u202eClaude\u0007\u200f' }),
        ).toMatchObject({ claimedName: 'Claude' });
    });

    it.each(['', '   ', 'mcp-selfregistered', 'gateway.example'])(
        'shows no claim for the uninformative name %j',
        (storedName) => {
            expect(classify({ storedName })).toMatchObject({
                claimedName: null,
            });
        },
    );
});
