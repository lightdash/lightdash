import {
    ApiConnectorType,
    TimeoutError,
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
    type ExternalConnectionApiSource,
} from '@lightdash/common';
import {
    formatVendorDetail,
    getLiveHttpError,
    readVendorDetail,
    toLiveHttpError,
} from './httpErrors';
import { getLiveQueryFailure } from './query/outcome';
import { getLiveIntegration } from './registry';

const NOW = new Date('2026-11-30T12:00:00Z');

const toError = (status: number, headers: Record<string, string> = {}) =>
    toLiveHttpError(
        'Acme',
        { status, headers },
        {
            detail: { message: 'Missing scope deals:read.', code: 'forbidden' },
            now: NOW,
        },
    );

describe('toLiveHttpError', () => {
    it.each([
        [401, WarehouseConnectionError, 'live_source.upstream.auth'],
        [403, WarehouseConnectionError, 'live_source.upstream.auth'],
        [404, WarehouseQueryError, 'live_source.upstream.invalid_request'],
        [422, WarehouseQueryError, 'live_source.upstream.invalid_request'],
        [429, TooManyRequestsError, 'live_source.upstream.rate_limited'],
        [504, TimeoutError, 'live_source.upstream.timeout'],
        [503, UnexpectedServerError, 'live_source.upstream.unknown'],
    ])('maps a %i the shared way', (status, type, code) => {
        const error = toError(status);
        expect(error).toBeInstanceOf(type);
        expect(getLiveQueryFailure(error).errorCode).toBe(code);
    });

    it('tells an invalid credential from a missing scope, keeping the scope the vendor names', () => {
        expect(toError(401).message).toBe(
            'Acme rejected the credentials: they are invalid or expired. Reconnect, or update this live data source with a new key. Acme says: Missing scope deals:read (forbidden).',
        );
        expect(toError(403).message).toBe(
            "The Acme credentials can't read this. Give them the scope or access the request needs. Acme says: Missing scope deals:read (forbidden).",
        );
    });

    it('honours retry-after on a 429, as seconds or a date', () => {
        expect(toError(429, { 'retry-after': '12' })).toMatchObject({
            data: { retryAfterSeconds: 12 },
        });
        const dated = toError(429, {
            'retry-after': 'Mon, 30 Nov 2026 12:01:00 GMT',
        });
        expect(dated.message).toMatch(/Retry in 60 seconds\.$/);
        expect(dated).toMatchObject({ data: { retryAfterSeconds: 60 } });
        expect(toError(429).message).toMatch(/Retry in a minute\.$/);
    });

    it("keeps an integration's own reading of when to retry, even when it found none", () => {
        const error = toLiveHttpError(
            'Acme',
            { status: 429, headers: { 'retry-after': '0' } },
            { retryAfterSeconds: null },
        );
        expect(error.message).toBe(
            'Acme is limiting calls. Retry in a minute.',
        );
    });

    it('uses the sentence an integration supplies', () => {
        const error = toLiveHttpError(
            'Acme',
            { status: 404, headers: {} },
            { messages: { notFound: 'Acme has no such board.' } },
        );
        expect(error.message).toBe('Acme has no such board.');
    });
});

describe('formatVendorDetail', () => {
    it('trims long vendor text to one short line', () => {
        const long = `${'word '.repeat(150)}\n\nend.`;
        const formatted = formatVendorDetail({ message: long });
        expect(formatted.length).toBe(200);
        expect(formatted).toMatch(/…$/);
        expect(formatted).not.toContain('\n');
    });

    it('keeps the code alone when there is no text', () => {
        expect(formatVendorDetail({ code: 'E42' })).toBe('E42');
        expect(formatVendorDetail({})).toBe('');
    });
});

describe('readVendorDetail', () => {
    it.each([
        [
            { message: 'Bad', code: 'x' },
            { message: 'Bad', code: 'x' },
        ],
        [{ detail: 'Bad' }, { message: 'Bad', code: null }],
        [
            { error: { message: 'Bad', code: 'x' } },
            { message: 'Bad', code: 'x' },
        ],
        [
            { error: 'invalid_grant', error_description: 'Bad' },
            { message: 'Bad', code: 'invalid_grant' },
        ],
        ['Bad Gateway', {}],
    ])('reads %j', (body, expected) => {
        expect(readVendorDetail(body)).toEqual(expected);
    });
});

describe('getLiveHttpError', () => {
    const settings = {} as ExternalConnectionApiSource;
    const unmapped = {
        label: 'Acme',
        query: {
            toError: ({ status }: { status: number }) =>
                new UnexpectedServerError(`Acme returned ${status}`),
        },
    } as unknown as Parameters<typeof getLiveHttpError>[0];

    it('gives a status an integration leaves unknown the shared mapping', () => {
        const error = getLiveHttpError(
            unmapped,
            {
                status: 429,
                headers: { 'retry-after': '5' },
                body: { message: 'Slow down' },
            },
            settings,
        );
        expect(error).toBeInstanceOf(TooManyRequestsError);
        expect(error.message).toBe(
            'Acme is limiting calls. Acme says: Slow down. Retry in 5 seconds.',
        );
    });

    it('keeps a server error unknown', () => {
        expect(
            getLiveHttpError(
                unmapped,
                { status: 502, headers: {}, body: null },
                settings,
            ),
        ).toBeInstanceOf(UnexpectedServerError);
    });

    it('gives Hydra, which maps no status itself, the shared 401', () => {
        const hydra = getLiveIntegration(ApiConnectorType.HYDRA);
        const error = getLiveHttpError(
            hydra,
            { status: 401, headers: {}, body: { message: 'Bad key' } },
            settings,
        );
        expect(error).toBeInstanceOf(WarehouseConnectionError);
        expect(error.message).toContain('Hydra says: Bad key.');
    });

    it("keeps an integration's own mapping", () => {
        const postHog = getLiveIntegration(ApiConnectorType.POSTHOG);
        const error = getLiveHttpError(
            postHog,
            { status: 400, headers: {}, body: { detail: 'bad HogQL' } },
            { projectId: '1' } as ExternalConnectionApiSource,
        );
        expect(error.message).toBe('PostHog rejected the query: bad HogQL');
    });
});
