import { WarehouseConnectionError } from '@lightdash/common';
import { z } from 'zod';
import {
    toLiveHttpError,
    toNotEnabledError,
    withVendorDetail,
    type LiveHttpResponse,
} from '../../sdk';

/** Records one query reads; one fewer than 20 pages of 500, to detect more. */
export const ATTIO_PAGE_SIZE = 500;

export const ATTIO_MAX_PAGES = 20;

/** How long one query may page; Attio gives no total to refuse from up front. */
export const ATTIO_MAX_READ_MS = 20_000;

export const ATTIO_MAX_RECORDS = ATTIO_PAGE_SIZE * ATTIO_MAX_PAGES - 1;

const errorSchema = z.object({
    message: z.string().optional(),
    code: z.string().optional(),
});

/** Seconds until Attio accepts calls again; Retry-After is a date or seconds. */
const getRetryAfterSeconds = (
    headers: Record<string, string>,
    now: Date,
): number | null => {
    const retryAfter = headers['retry-after'];
    if (!retryAfter) {
        return null;
    }
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
        return Math.ceil(seconds);
    }
    const resetAt = Date.parse(retryAfter);
    return Number.isNaN(resetAt)
        ? null
        : Math.max(1, Math.ceil((resetAt - now.getTime()) / 1000));
};

/** The access token can't read an object, or the workspace lacks it; a scan skips it. */
export class AttioObjectAccessError extends WarehouseConnectionError {}

/** Turns an Attio error response into an error that says what to change. */
export const toAttioError = (
    response: LiveHttpResponse,
    now = new Date(),
): Error => {
    const parsed = errorSchema.safeParse(response.body);
    const detail = {
        message: parsed.success ? parsed.data.message : null,
        code: parsed.success ? parsed.data.code : null,
    };
    if (response.status === 404 || detail.code === 'standard_object_disabled') {
        return toNotEnabledError(
            new AttioObjectAccessError(
                withVendorDetail(
                    'Attio',
                    "This Attio workspace doesn't have this object turned on. A workspace admin turns it on in Attio's workspace settings, under Objects.",
                    detail,
                ),
            ),
        );
    }
    const error = toLiveHttpError('Attio', response, {
        detail,
        retryAfterSeconds: getRetryAfterSeconds(response.headers, now),
        now,
        messages: {
            unauthorized:
                "Attio rejected the access token. Create a new token in Attio's workspace settings and update this live data source.",
            forbidden:
                "The Attio access token can't read this object. Give it the record_permission:read and object_configuration:read scopes.",
            rateLimited:
                'Attio rate limit reached. Queries with many filters or sorts use up the limit faster.',
            invalidRequest:
                "Attio couldn't run this query. Check the filter values, or use fewer filters and sorts.",
        },
    });
    // A scan skips objects the token can't read
    return response.status === 403
        ? new AttioObjectAccessError(error.message)
        : error;
};
