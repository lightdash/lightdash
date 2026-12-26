import {
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { z } from 'zod';
import { type LiveHttpResponse } from '../../sdk';

/**
 * Amplitude's built-in user properties, which every project has. A
 * project's custom ones (`gp:` names) are added by a Refresh.
 */
export const AMPLITUDE_USER_PROPERTIES = [
    'country',
    'region',
    'city',
    'platform',
    'os',
    'device_type',
    'language',
    'version',
] as const;

export type AmplitudeUserProperty = (typeof AMPLITUDE_USER_PROPERTIES)[number];

/** Amplitude's prefix for a project's custom user properties. */
export const AMPLITUDE_CUSTOM_USER_PROPERTY_PREFIX = 'gp:';

/**
 * Names Amplitude's reports take for a property: letters, digits and
 * `_ .$-`, the custom `gp:` prefix allowed. Discovery skips the rest.
 */
export const AMPLITUDE_PROPERTY_NAME = /^(gp:)?[A-Za-z0-9_ .$-]{1,200}$/;

/** A built-in user property, or a custom `gp:` one a Refresh found. */
export const isAmplitudeUserProperty = (apiName: string): boolean =>
    (AMPLITUDE_USER_PROPERTIES as readonly string[]).includes(apiName) ||
    (apiName.startsWith(AMPLITUDE_CUSTOM_USER_PROPERTY_PREFIX) &&
        AMPLITUDE_PROPERTY_NAME.test(apiName));

/**
 * How a project's event properties are named in the catalog (`event.path`),
 * apart from user properties with the same name.
 */
export const AMPLITUDE_EVENT_PROPERTY_PREFIX = 'event.';

/** The raw event property an `event.<name>` field reads, or null. */
export const toAmplitudeEventProperty = (apiName: string): string | null => {
    if (!apiName.startsWith(AMPLITUDE_EVENT_PROPERTY_PREFIX)) return null;
    const name = apiName.slice(AMPLITUDE_EVENT_PROPERTY_PREFIX.length);
    return AMPLITUDE_PROPERTY_NAME.test(name) &&
        !name.startsWith(AMPLITUDE_CUSTOM_USER_PROPERTY_PREFIX)
        ? name
        : null;
};

/**
 * A saved chart's results (Dashboard REST API), by the id in the chart's
 * URL: `app.amplitude.com/analytics/<org>/chart/<id>`.
 */
export const AMPLITUDE_SAVED_CHART_PATH = '/api/3/chart/{chartId}/query';

/** Amplitude's chart ids: short letters and digits, such as `yw8qnhzr`. */
export const AMPLITUDE_CHART_ID = /^[A-Za-z0-9]{1,32}$/;

export const toAmplitudeSavedChartPath = (chartId: string) =>
    AMPLITUDE_SAVED_CHART_PATH.replace('{chartId}', chartId);

/** Hour, day, week and month as Amplitude's `i` interval. */
export const AMPLITUDE_INTERVALS = {
    hour: -3_600_000,
    date: 1,
    week: 7,
    month: 30,
} as const;

/** The most days Amplitude's event segmentation reads by hour. */
export const AMPLITUDE_MAX_HOURLY_DAYS = 7;

// Amplitude's error bodies differ by endpoint: plain text, an `error` object
// whose `metadata.details` names the problem, or JSON with an `error` string
// or a `message`.
const errorSchema = z.union([
    z.string(),
    z
        .object({
            error: z.object({
                message: z.string(),
                metadata: z.object({ details: z.string() }).optional(),
            }),
        })
        .transform(({ error }) => error.metadata?.details ?? error.message),
    z.object({ error: z.string() }).transform(({ error }) => error),
    z.object({ message: z.string() }).transform(({ message }) => message),
]);

const MAX_DETAIL_LENGTH = 300;

const getDetail = (body: unknown) => {
    const parsed = errorSchema.safeParse(body);
    if (!parsed.success) return '';
    const message = parsed.data
        .trim()
        .replace(/[.!]+$/, '')
        .slice(0, MAX_DETAIL_LENGTH);
    // An HTML error page says nothing useful
    return message && !message.startsWith('<') ? `: ${message}` : '';
};

/** Seconds until Amplitude accepts calls again, when it says. */
const getRetryAfterSeconds = (headers: Record<string, string>) => {
    const seconds = Number(headers['retry-after']);
    return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null;
};

/** Turns a Dashboard API error into an error that says what to change. */
export const toAmplitudeError = (response: LiveHttpResponse): Error => {
    const detail = getDetail(response.body);
    if (response.status === 429) {
        const retryAfterSeconds = getRetryAfterSeconds(response.headers);
        return new TooManyRequestsError(
            `Amplitude rate limit reached${detail}. Amplitude allows 5 queries at once per project and limits their cost per hour; retry ${
                retryAfterSeconds
                    ? `in ${retryAfterSeconds} seconds`
                    : 'in a few minutes'
            }, or shorten the date range.`,
            { retryAfterSeconds },
        );
    }
    if (response.status === 401) {
        return new WarehouseConnectionError(
            `Amplitude rejected the API key and secret key${detail}. Copy both from the project's settings in Amplitude and update this live source.`,
        );
    }
    if (response.status === 403) {
        return new WarehouseConnectionError(
            `Amplitude denied access${detail}. Check that the API key and secret key belong to the same project, and that the source's data region (US or EU) is the project's.`,
        );
    }
    if (response.status >= 400 && response.status < 500) {
        return new WarehouseQueryError(
            `Amplitude rejected the request${detail}.`,
        );
    }
    return new UnexpectedServerError(
        `Amplitude returned ${response.status}${detail}.`,
    );
};
