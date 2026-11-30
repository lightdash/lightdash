import {
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { z } from 'zod';
import { type LiveHttpResponse } from '../../sdk';

const errorSchema = z.object({
    message: z.string().optional(),
    errors: z.array(z.object({ message: z.string().optional() })).optional(),
});

/** Seconds until GitHub accepts calls again, from its rate limit headers. */
/**
 * How long to wait when GitHub names no resume time: at least a minute, it
 * says. Without it, the shortest bucket the call charged, an hour for calls
 * other than search, would hold every GitHub call to the end of its window.
 */
export const GITHUB_RETRY_AFTER_SECONDS = 60;

const getRetryAfterSeconds = (
    headers: Record<string, string>,
    now: Date,
): number => {
    const retryAfter = Number(headers['retry-after']);
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
        return retryAfter;
    }
    const reset = Number(headers['x-ratelimit-reset']);
    if (Number.isFinite(reset) && reset > 0) {
        return Math.max(1, Math.ceil(reset - now.getTime() / 1000));
    }
    return GITHUB_RETRY_AFTER_SECONDS;
};

const isRateLimited = (response: LiveHttpResponse, message: string) =>
    response.status === 429 ||
    (response.status === 403 &&
        (response.headers['x-ratelimit-remaining'] === '0' ||
            /rate limit/i.test(message)));

// How long each of GitHub's rate limits counts calls over
const LIMIT_WINDOWS: Record<string, string> = {
    search: 'a minute',
    code_search: 'a minute',
    core: 'an hour',
    graphql: 'an hour',
};

/** Which of GitHub's limits the call hit, from its headers. */
const getLimitReached = (
    headers: Record<string, string>,
    message: string,
): string => {
    // GitHub's own message names the account's user ID or IP address
    if (/secondary rate limit/i.test(message)) {
        return 'GitHub secondary rate limit reached: too many calls in a short time';
    }
    const resource = headers['x-ratelimit-resource'];
    const limit = Number(headers['x-ratelimit-limit']);
    const window = resource ? LIMIT_WINDOWS[resource] : undefined;
    if (!resource) return 'GitHub rate limit reached';
    const calls =
        Number.isFinite(limit) && limit > 0 && window
            ? ` (${limit.toLocaleString('en-US')} calls ${window} per token)`
            : '';
    return `GitHub ${resource.replace('_', ' ')} rate limit reached${calls}`;
};

/** Turns a GitHub error response into an error that says what to change. */
export const toGithubError = (
    response: LiveHttpResponse,
    { owner, repo }: { owner: string; repo: string },
    now = new Date(),
): Error => {
    const parsed = errorSchema.safeParse(response.body);
    const message = parsed.success
        ? [
              parsed.data.message,
              ...(parsed.data.errors ?? []).map((error) => error.message),
          ]
              .filter(Boolean)
              .join(': ')
        : '';
    const detail = message ? `: ${message}` : '';
    if (isRateLimited(response, message)) {
        const retryAfterSeconds = getRetryAfterSeconds(response.headers, now);
        return new TooManyRequestsError(
            `${getLimitReached(response.headers, message)}; retry in ${retryAfterSeconds} seconds.`,
            { retryAfterSeconds },
        );
    }
    if (response.status === 401) {
        return new WarehouseConnectionError(
            `GitHub rejected the token${detail}. Create a new personal access token and update this live data source.`,
        );
    }
    if (response.status === 403 || response.status === 404) {
        return new WarehouseConnectionError(
            `GitHub can't read ${owner}/${repo}${detail}. Check the repository name and that the token can read it (for a fine-grained token: Metadata, Issues and Pull requests read access).`,
        );
    }
    if (response.status === 422) {
        return new WarehouseQueryError(
            `GitHub couldn't run this search${detail}. Check the filter values.`,
        );
    }
    if (response.status >= 400 && response.status < 500) {
        return new WarehouseQueryError(`GitHub rejected the request${detail}`);
    }
    return new UnexpectedServerError(
        `GitHub returned ${response.status}${detail}`,
    );
};
