import type { ErrorEvent } from '@sentry/node';

const PROVISIONING_PATHS = ['/api/v1/provisioning/', '/api/v2/provisioning/'];

/** Keeps the caller's identity token and the request body out of error reports. */
export const scrubProvisioningRequest = (event: ErrorEvent): ErrorEvent => {
    const { request } = event;
    // Express matches paths whatever their case.
    const url = request?.url?.toLowerCase();
    if (!request || !url || !PROVISIONING_PATHS.some((p) => url.includes(p))) {
        return event;
    }
    const headers = Object.fromEntries(
        Object.entries(request.headers ?? {}).filter(
            ([name]) => name.toLowerCase() !== 'authorization',
        ),
    );
    return { ...event, request: { ...request, headers, data: undefined } };
};
