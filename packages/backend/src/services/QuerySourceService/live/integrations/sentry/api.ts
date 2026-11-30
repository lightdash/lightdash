import { toLiveHttpError, type LiveHttpResponse } from '../../sdk';

/** Sentry keeps events and sessions for 90 days. */
export const SENTRY_RETENTION_DAYS = 90;

export type Params = [string, string][];

export const toRawQuery = (params: Params) =>
    params
        .map(
            ([key, value]) =>
                `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
        )
        .join('&');

/** Seconds until Sentry accepts calls again, from its rate limit headers. */
const getRetryAfterSeconds = (
    headers: Record<string, string>,
    now: Date,
): number | null => {
    const retryAfter = Number(headers['retry-after']);
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
        return retryAfter;
    }
    const reset = Number(headers['x-sentry-rate-limit-reset']);
    if (Number.isFinite(reset) && reset > 0) {
        return Math.max(1, Math.ceil(reset - now.getTime() / 1000));
    }
    return null;
};

/**
 * Turns a Sentry error response into an error that says what to change.
 * Sentry's own text is left out: it names Sentry's fields and functions,
 * which the explores never show, and the teams and projects the token sees.
 */
export const toSentryError = (
    response: LiveHttpResponse,
    { organizationSlug }: { organizationSlug: string },
    now = new Date(),
): Error =>
    toLiveHttpError('Sentry', response, {
        retryAfterSeconds: getRetryAfterSeconds(response.headers, now),
        now,
        messages: {
            unauthorized:
                'Sentry rejected the auth token. Create a new token in the internal integration and update this live data source.',
            forbidden:
                "The Sentry auth token can't read this. Check the project slugs, and give the internal integration read access to Organization, Project and Issue & Event.",
            notFound: `Sentry couldn't find what this query reads in the organization "${organizationSlug}". Check the project slugs and the filter values.`,
            rateLimited:
                'Sentry refused the call because of its rate limit. Sentry limits each endpoint for each caller.',
            invalidRequest:
                "Sentry couldn't run this query. Check the filter values and the date range, or select fewer fields.",
        },
    });
