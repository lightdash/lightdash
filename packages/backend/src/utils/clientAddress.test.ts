import { type Request } from 'express';
import { getClientAddress, getCloudTraceId } from './clientAddress';

const request = (
    remoteAddress: string,
    forwardedFor?: string,
): Pick<Request, 'socket' | 'get'> =>
    ({
        socket: { remoteAddress },
        get: (header: string) =>
            header.toLowerCase() === 'x-forwarded-for'
                ? forwardedFor
                : undefined,
    }) as unknown as Pick<Request, 'socket' | 'get'>;

describe('getClientAddress', () => {
    it('ignores X-Forwarded-For when TRUST_PROXY is off', () => {
        expect(
            getClientAddress(request('10.0.0.5', '203.0.113.7'), false),
        ).toBe('10.0.0.5');
    });

    it('takes the client from X-Forwarded-For behind a private proxy', () => {
        expect(getClientAddress(request('10.0.0.5', '203.0.113.7'), true)).toBe(
            '203.0.113.7',
        );
        expect(
            getClientAddress(
                request('::ffff:10.0.0.5', '203.0.113.7, 10.1.2.3'),
                true,
            ),
        ).toBe('203.0.113.7');
    });

    it('ignores addresses a client prepends to X-Forwarded-For', () => {
        expect(
            getClientAddress(
                request('10.0.0.5', '198.51.100.1, 203.0.113.7'),
                true,
            ),
        ).toBe('203.0.113.7');
    });

    it('ignores X-Forwarded-For from a public address that is not a proxy', () => {
        expect(
            getClientAddress(request('198.51.100.9', '203.0.113.7'), true),
        ).toBe('198.51.100.9');
    });

    it('falls back to the socket address when the header is missing or invalid', () => {
        expect(getClientAddress(request('10.0.0.5'), true)).toBe('10.0.0.5');
        expect(getClientAddress(request('10.0.0.5', 'not-an-ip'), true)).toBe(
            '10.0.0.5',
        );
    });

    it('accepts the port forms some proxies append', () => {
        expect(
            getClientAddress(request('10.0.0.5', '203.0.113.7:51234'), true),
        ).toBe('203.0.113.7');
        expect(
            getClientAddress(request('10.0.0.5', '[2001:db8::7]:443'), true),
        ).toBe('2001:db8::7');
    });

    it('returns unknown when the request has no socket', () => {
        expect(
            getClientAddress(
                { get: () => '203.0.113.7' } as unknown as Pick<
                    Request,
                    'socket' | 'get'
                >,
                true,
                2,
            ),
        ).toBe('unknown');
    });

    describe('with TRUST_PROXY_HOPS', () => {
        // A Google Cloud load balancer connects from 35.191.0.0/16 and appends
        // "client, load balancer" to whatever the client sent.
        const googleFrontEnd = '::ffff:35.191.12.34';
        const loadBalancer = '34.120.0.9';

        it('takes the entry the load balancer wrote for the client', () => {
            expect(
                getClientAddress(
                    request(googleFrontEnd, `203.0.113.7, ${loadBalancer}`),
                    true,
                    2,
                ),
            ).toBe('203.0.113.7');
        });

        it('ignores addresses a client prepends', () => {
            expect(
                getClientAddress(
                    request(
                        googleFrontEnd,
                        `198.51.100.1, 10.0.0.1, 203.0.113.7, ${loadBalancer}`,
                    ),
                    true,
                    2,
                ),
            ).toBe('203.0.113.7');
        });

        it('counts one hop for a single proxy', () => {
            expect(
                getClientAddress(
                    request('10.0.0.5', '198.51.100.1, 203.0.113.7'),
                    true,
                    1,
                ),
            ).toBe('203.0.113.7');
        });

        it('ignores the header when it has fewer entries than hops', () => {
            expect(
                getClientAddress(
                    request(googleFrontEnd, '203.0.113.7'),
                    true,
                    2,
                ),
            ).toBe('35.191.12.34');
            expect(getClientAddress(request(googleFrontEnd), true, 2)).toBe(
                '35.191.12.34',
            );
        });

        it('ignores the header when the peer is not a proxy', () => {
            expect(
                getClientAddress(
                    request('198.51.100.9', `203.0.113.7, ${loadBalancer}`),
                    true,
                    2,
                ),
            ).toBe('198.51.100.9');
        });

        it('ignores the header when TRUST_PROXY is off', () => {
            expect(
                getClientAddress(
                    request(googleFrontEnd, `203.0.113.7, ${loadBalancer}`),
                    false,
                    2,
                ),
            ).toBe('35.191.12.34');
        });

        it('never returns text that is not an IP address', () => {
            expect(
                getClientAddress(
                    request(
                        googleFrontEnd,
                        `{{process.exit()}}\n"injected", ${loadBalancer}`,
                    ),
                    true,
                    2,
                ),
            ).toBe('35.191.12.34');
        });
    });
});

describe('getCloudTraceId', () => {
    const withHeader = (value?: string | string[]) =>
        ({ headers: { 'x-cloud-trace-context': value } }) as unknown as Pick<
            Request,
            'headers'
        >;

    it('returns the trace ID from a load balancer header', () => {
        expect(
            getCloudTraceId(
                withHeader('105445AA7843BC8BF206B12000100000/1;o=1'),
            ),
        ).toBe('105445aa7843bc8bf206b12000100000');
        expect(
            getCloudTraceId(withHeader('105445aa7843bc8bf206b12000100000')),
        ).toBe('105445aa7843bc8bf206b12000100000');
    });

    it('returns nothing for a missing or malformed header', () => {
        expect(getCloudTraceId(withHeader())).toBeUndefined();
        expect(
            getCloudTraceId(withHeader('{{process.exit()}}')),
        ).toBeUndefined();
        expect(
            getCloudTraceId(
                withHeader(
                    '105445aa7843bc8bf206b12000100000/1;o=1\nlevel=error',
                ),
            ),
        ).toBeUndefined();
        expect(
            getCloudTraceId(withHeader(['105445aa7843bc8bf206b12000100000'])),
        ).toBeUndefined();
    });
});
