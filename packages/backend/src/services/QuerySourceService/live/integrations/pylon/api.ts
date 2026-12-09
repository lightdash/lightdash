import {
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { z } from 'zod';
import { formatVendorDetail, type LiveHttpResponse } from '../../sdk';

const errorSchema = z.object({
    message: z.string().optional(),
    errors: z
        .array(z.union([z.string(), z.object({ message: z.string() })]))
        .optional(),
});

const readMessage = (body: unknown) => {
    const parsed = errorSchema.safeParse(body);
    const message = parsed.success
        ? [
              parsed.data.message,
              ...(parsed.data.errors ?? []).map((error) =>
                  typeof error === 'string' ? error : error.message,
              ),
          ]
              .filter(Boolean)
              .join(': ')
        : body;
    return typeof message === 'string'
        ? // Our sentence goes on after it
          formatVendorDetail({ message }).replace(/[.!\s]+$/, '')
        : '';
};

/** The token's role can't read this; a Refresh skips what it can't list. */
export class PylonAccessError extends WarehouseConnectionError {}

/** Turns a Pylon error response into an error that says what to change. */
export const toPylonError = (response: LiveHttpResponse): Error => {
    const message = readMessage(response.body);
    const detail = message ? `: ${message}` : '';
    if (response.status === 429) {
        const retryAfter = Number(response.headers['retry-after']);
        const retryAfterSeconds =
            Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null;
        return new TooManyRequestsError(
            `Pylon rate limit reached${detail}. Search allows about 120 calls a minute per workspace; retry ${
                retryAfterSeconds
                    ? `in ${retryAfterSeconds} seconds`
                    : 'shortly'
            }.`,
            { retryAfterSeconds },
        );
    }
    if (response.status === 401) {
        return new WarehouseConnectionError(
            `Pylon rejected the API token${detail}. Ask a Pylon admin for a new token and update this live source. A source created through the API with an EU workspace's token (it starts pylon_api_eu_) must use https://api.eu.usepylon.com.`,
        );
    }
    if (response.status === 403) {
        return new PylonAccessError(
            `The Pylon API token can't read this${detail}. A Pylon admin creates API tokens in Settings, Integrations & dev, API, Tokens; the token's role must be able to read issues, accounts, contacts and users.`,
        );
    }
    if (response.status >= 400 && response.status < 500) {
        return new WarehouseQueryError(
            `Pylon couldn't run this search${detail}. Check the filter values.`,
        );
    }
    return new UnexpectedServerError(
        `Pylon returned ${response.status}${detail}`,
    );
};
