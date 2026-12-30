import * as Sentry from '@sentry/node';
import { errorsOnlyIntegrations, selfHostedIntegrations } from './sentry';
import { sensitiveUploadHttpOptions } from './sentry/sensitiveUploadHttpOptions';

vi.mock('@sentry/node', async () => {
    const actual =
        await vi.importActual<typeof import('@sentry/node')>('@sentry/node');
    return {
        ...actual,
        init: vi.fn(),
        httpIntegration: vi.fn(actual.httpIntegration),
    };
});
vi.mock('./prometheus/otelHttpMetrics', () => ({
    initOtelHttpMetrics: vi.fn(),
    shouldSelfRegisterHttpInstrumentation: () => false,
}));
vi.mock('./tracing/tracing', () => ({ otelTracingEnabled: () => false }));
// Read before the mocks are cleared: init runs once, on import.
const initOptions = vi.mocked(Sentry.init).mock.calls[0]![0]!;
beforeEach(() => vi.clearAllMocks());

const inviteUrl = 'https://app.example.org/invite/synthetic-invite-code';
const redactedInviteUrl = 'https://app.example.org/invite/[REDACTED]';

test.each(['beforeSend', 'beforeSendTransaction'] as const)(
    '%s keeps invite codes out of the URL, referer and transaction name',
    async (hook) => {
        const event = await initOptions[hook]!(
            {
                type: undefined,
                transaction: 'GET /invite/synthetic-invite-code',
                request: {
                    url: `${inviteUrl}?from=email`,
                    query_string: 'from=email',
                    headers: { referer: inviteUrl },
                },
            } as never,
            {},
        );
        expect(event).toMatchObject({
            transaction: 'GET /invite/[REDACTED]',
            request: {
                url: redactedInviteUrl,
                headers: { referer: redactedInviteUrl },
            },
        });
        expect(JSON.stringify(event)).not.toContain('synthetic-invite-code');
    },
);

test('spans and breadcrumbs keep invite codes out', () => {
    const span = initOptions.beforeSendSpan!({
        description: 'GET /api/v1/invite-links/synthetic-invite-code',
        data: {
            'http.target': '/api/v1/invite-links/synthetic-invite-code',
            'http.url': inviteUrl,
            'http.request.header.referer': inviteUrl,
        },
    } as never);
    const breadcrumb = initOptions.beforeBreadcrumb!({
        category: 'http',
        data: { url: inviteUrl },
    });
    expect(JSON.stringify([span, breadcrumb])).not.toContain(
        'synthetic-invite-code',
    );
});

test('self-hosted HTTP uses the shared attachment-body privacy policy without disabling spans', () => {
    const integrations = selfHostedIntegrations();
    expect(integrations.some(({ name }) => name === 'Http')).toBe(true);
    expect(vi.mocked(Sentry.httpIntegration).mock.calls[0]?.[0]).toBe(
        sensitiveUploadHttpOptions,
    );
    expect(
        vi.mocked(Sentry.httpIntegration).mock.calls[0]?.[0],
    ).not.toHaveProperty('spans');
});

test('errors-only HTTP uses exactly the same attachment-body predicate while preserving span stripping', () => {
    const integrations = errorsOnlyIntegrations([
        { name: 'Http' },
        { name: 'Express' },
        { name: 'RequestData' },
        { name: 'CustomAudit' },
    ]);
    expect(integrations.map(({ name }) => name)).toEqual([
        'RequestData',
        'CustomAudit',
        'Http',
        'NodeFetch',
    ]);
    expect(Sentry.httpIntegration).toHaveBeenCalledExactlyOnceWith({
        spans: false,
        ...sensitiveUploadHttpOptions,
    });
    expect(
        vi.mocked(Sentry.httpIntegration).mock.calls[0]?.[0]
            ?.ignoreIncomingRequestBody,
    ).toBe(sensitiveUploadHttpOptions.ignoreIncomingRequestBody);
});
