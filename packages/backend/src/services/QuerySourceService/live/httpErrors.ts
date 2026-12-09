import {
    TimeoutError,
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
    type ExternalConnectionApiSource,
    type LiveSourceErrorCode,
} from '@lightdash/common';
import type {
    LiveErrorReader,
    LiveHttpResponse,
    LiveIntegration,
} from './types';

/** `Retry-After` as seconds from now: a number of seconds, or an HTTP date. */
export const parseRetryAfterSeconds = (
    value: string | undefined,
    now: Date,
): number | null => {
    if (!value) return null;
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    const date = Date.parse(trimmed);
    return Number.isNaN(date)
        ? null
        : Math.max(0, Math.ceil((date - now.getTime()) / 1_000));
};

/** Longest vendor text kept after our own sentence. */
const MAX_VENDOR_DETAIL_LENGTH = 200;

/** The vendor's own short error text and code, as they sent them. */
export type LiveVendorDetail = {
    message?: string | null;
    code?: string | null;
};

/** The vendor's text, trimmed to one short line, with its code in brackets. */
export const formatVendorDetail = ({
    message,
    code,
}: LiveVendorDetail): string => {
    const text = (message ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\.+$/, '');
    const short =
        text.length > MAX_VENDOR_DETAIL_LENGTH
            ? `${text.slice(0, MAX_VENDOR_DETAIL_LENGTH - 1).trimEnd()}…`
            : text;
    if (short && code) return `${short} (${code})`;
    return short || code || '';
};

const stringOrNull = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value : null;

/**
 * The error text and code from a vendor's JSON error body, in the shapes most
 * vendors use: `message`, `detail` or `error_description`, or the same inside
 * an `error` object, and `code` or `error` as a string.
 */
export const readVendorDetail = (body: unknown): LiveVendorDetail => {
    if (!body || typeof body !== 'object') return {};
    const record = body as Record<string, unknown>;
    const nested =
        record.error && typeof record.error === 'object'
            ? (record.error as Record<string, unknown>)
            : {};
    return {
        message:
            stringOrNull(record.message) ??
            stringOrNull(record.detail) ??
            stringOrNull(record.error_description) ??
            stringOrNull(nested.message) ??
            stringOrNull(nested.detail),
        code:
            stringOrNull(record.code) ??
            stringOrNull(nested.code) ??
            stringOrNull(record.error),
    };
};

/** Our sentence, then the vendor's own words when it sent any. */
export const withVendorDetail = (
    integrationLabel: string,
    sentence: string,
    detail: LiveVendorDetail,
): string => {
    const said = formatVendorDetail(detail);
    return said ? `${sentence} ${integrationLabel} says: ${said}.` : sentence;
};

/**
 * A per-status sentence an integration supplies in place of the default. For a
 * 429 it says why; the retry time follows it.
 */
export type LiveHttpErrorMessages = Partial<{
    unauthorized: string;
    forbidden: string;
    notFound: string;
    rateLimited: string;
    timeout: string;
    invalidRequest: string;
}>;

/** An error that keeps its live source code, for codes the outcome can't tell apart. */
const withCode = <E extends Error & { data: Record<string, unknown> }>(
    error: E,
    code: LiveSourceErrorCode,
): E => {
    Object.assign(error.data, {
        liveSourceErrorCode: code,
        liveSourceErrorCodes: [code],
    });
    return error;
};

/** The object the request read is turned off in the vendor, though the credential is fine. */
export const toNotEnabledError = <E extends WarehouseConnectionError>(
    error: E,
): E => withCode(error, 'live_source.upstream.not_enabled');

/**
 * One mapping from a vendor's HTTP status to the error a user sees, shared by
 * every integration:
 *
 * - 401: the credential is invalid or expired (`upstream.auth`).
 * - 403: the credential lacks a scope or access (`upstream.auth`).
 * - 404: the request named something that isn't there (`upstream.invalid_request`).
 * - 429: the vendor is limiting calls; `retry-after` says for how long.
 * - 408 and 504: the vendor stopped waiting (`upstream.timeout`).
 * - Other 4xx: the vendor rejected the request (`upstream.invalid_request`).
 * - 5xx: the vendor failed (`upstream.unknown`).
 *
 * The vendor's own short text and code follow our sentence.
 */
export const toLiveHttpError = (
    integrationLabel: string,
    response: Pick<LiveHttpResponse, 'status' | 'headers'>,
    {
        detail = {},
        messages = {},
        retryAfterSeconds: retryAfter,
        now = new Date(),
    }: {
        detail?: LiveVendorDetail;
        messages?: LiveHttpErrorMessages;
        /**
         * For a 429, when the integration read it itself (null: the vendor
         * didn't say). Omitted, `retry-after` is read.
         */
        retryAfterSeconds?: number | null;
        now?: Date;
    } = {},
): Error => {
    const say = (sentence: string) =>
        withVendorDetail(integrationLabel, sentence, detail);
    const { status } = response;
    if (status === 401) {
        return new WarehouseConnectionError(
            say(
                messages.unauthorized ??
                    `${integrationLabel} rejected the credentials: they are invalid or expired. Reconnect, or update this live source with a new key.`,
            ),
        );
    }
    if (status === 403) {
        return new WarehouseConnectionError(
            say(
                messages.forbidden ??
                    `The ${integrationLabel} credentials can't read this. Give them the scope or access the request needs.`,
            ),
        );
    }
    if (status === 404) {
        return new WarehouseQueryError(
            say(
                messages.notFound ??
                    `${integrationLabel} couldn't find what this query reads. Refresh the explores, or check the filter values.`,
            ),
        );
    }
    if (status === 429) {
        const retryAfterSeconds =
            retryAfter === undefined
                ? parseRetryAfterSeconds(response.headers['retry-after'], now)
                : retryAfter;
        return new TooManyRequestsError(
            `${say(
                messages.rateLimited ??
                    `${integrationLabel} is limiting calls.`,
            )} Retry ${
                retryAfterSeconds !== null
                    ? `in ${retryAfterSeconds} seconds`
                    : 'in a minute'
            }.`,
            { retryAfterSeconds },
        );
    }
    if (status === 408 || status === 504) {
        return new TimeoutError(
            say(
                messages.timeout ??
                    `${integrationLabel} took too long to answer. Narrow the date range or select fewer fields.`,
            ),
        );
    }
    if (status >= 400 && status < 500) {
        return new WarehouseQueryError(
            say(
                messages.invalidRequest ??
                    `${integrationLabel} couldn't run this query. Check the filter values, or select fewer fields.`,
            ),
        );
    }
    return new UnexpectedServerError(
        say(`${integrationLabel} returned the status ${status}.`),
    );
};

/**
 * The integration's error for a failed response. A 4xx or 504 it leaves as an
 * unknown upstream error gets the shared mapping instead, so a 401, 403, 404,
 * 429 or timeout reads the same in every integration.
 */
export const getLiveHttpError = (
    integration: Pick<LiveIntegration, 'label' | 'query'>,
    response: LiveHttpResponse,
    settings: ExternalConnectionApiSource,
    reader: LiveErrorReader = 'viewer',
): Error => {
    const error = integration.query.toError(response, settings, reader);
    const isUnmapped =
        error instanceof UnexpectedServerError &&
        ((response.status >= 400 && response.status < 500) ||
            response.status === 504);
    return isUnmapped
        ? toLiveHttpError(integration.label, response, {
              detail: readVendorDetail(response.body),
          })
        : error;
};
