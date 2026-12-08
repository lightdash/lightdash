import type { Breadcrumb, ErrorEvent } from '@sentry/node';

const FILTERED = '[Filtered]';

// The routes that create, update, test and rotate a data app connection or a
// live source take its credential in the request body.
const CREDENTIAL_ROUTE =
    /\/api\/v1\/ee\/projects\/[^/]+\/(external-connections|live-sources)(\/|\?|$)/;

/** Keeps a connection's credential out of error reports: these requests are reported without their body. */
export const scrubConnectionRequest = (event: ErrorEvent): ErrorEvent => {
    const { request } = event;
    if (!request?.url || !CREDENTIAL_ROUTE.test(request.url)) return event;
    return { ...event, request: { ...request, data: undefined } };
};

/**
 * Keeps query-string values of outgoing requests out of error reports: a
 * connection can send its API key as a query parameter, and the breadcrumb
 * of that request rides on any error reported after it. Names stay, so the
 * shape of the call is still readable.
 */
export const scrubOutboundQuery = (breadcrumb: Breadcrumb): Breadcrumb => {
    const query: unknown = breadcrumb.data?.['http.query'];
    if (breadcrumb.category !== 'http' || typeof query !== 'string') {
        return breadcrumb;
    }
    const names = [...new URLSearchParams(query).keys()];
    return {
        ...breadcrumb,
        data: {
            ...breadcrumb.data,
            'http.query':
                names.length > 0
                    ? `?${names.map((name) => `${encodeURIComponent(name)}=${FILTERED}`).join('&')}`
                    : '',
        },
    };
};
