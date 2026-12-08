import type { Breadcrumb, ErrorEvent } from '@sentry/node';
import {
    scrubConnectionRequest,
    scrubOutboundQuery,
} from './scrubConnectionCredentials';

const eventFor = (url: string): ErrorEvent => ({
    type: undefined,
    request: {
        url,
        method: 'POST',
        headers: { 'user-agent': 'browser' },
        data: { secret: 'stored-credential', name: 'CRM' },
    },
});

const BASE = 'https://lightdash.example/api/v1/ee/projects/project-uuid';

describe('scrubConnectionRequest', () => {
    it.each([
        `${BASE}/external-connections`,
        `${BASE}/external-connections/test-config`,
        `${BASE}/external-connections/connection-uuid`,
        `${BASE}/external-connections/connection-uuid/rotate-secret`,
        `${BASE}/external-connections/connection-uuid/test`,
        `${BASE}/live-sources`,
        `${BASE}/live-sources/test-config`,
        `${BASE}/live-sources/source-uuid`,
        `${BASE}/live-sources/source-uuid/rotate-secret`,
        `${BASE}/live-sources/source-uuid/test?x=1`,
        '/api/v1/ee/projects/project-uuid/live-sources',
    ])('reports %s without its body', (url) => {
        const scrubbed = scrubConnectionRequest(eventFor(url));

        expect(scrubbed.request?.data).toBeUndefined();
        expect(JSON.stringify(scrubbed)).not.toContain('stored-credential');
        expect(scrubbed.request?.headers).toEqual({ 'user-agent': 'browser' });
    });

    it('leaves other requests as they are', () => {
        const event = eventFor(`${BASE}/dashboards`);

        expect(scrubConnectionRequest(event)).toBe(event);
    });

    it('leaves an event without a request as it is', () => {
        const event: ErrorEvent = { type: undefined };

        expect(scrubConnectionRequest(event)).toBe(event);
    });
});

describe('scrubOutboundQuery', () => {
    const breadcrumb = (data: Breadcrumb['data']): Breadcrumb => ({
        category: 'http',
        type: 'http',
        data,
    });

    it('keeps the names of query parameters and drops their values', () => {
        const scrubbed = scrubOutboundQuery(
            breadcrumb({
                url: 'https://api.example.com/v1/x',
                'http.method': 'GET',
                'http.query': '?api_key=stored-credential&page=2',
            }),
        );

        expect(scrubbed.data).toEqual({
            url: 'https://api.example.com/v1/x',
            'http.method': 'GET',
            'http.query': '?api_key=[Filtered]&page=[Filtered]',
        });
    });

    it('leaves a request without a query string as it is', () => {
        const plain = breadcrumb({ url: 'https://api.example.com/v1/x' });

        expect(scrubOutboundQuery(plain)).toBe(plain);
    });

    it('leaves other breadcrumbs as they are', () => {
        const other: Breadcrumb = {
            category: 'console',
            data: { 'http.query': '?a=b' },
        };

        expect(scrubOutboundQuery(other)).toBe(other);
    });
});
