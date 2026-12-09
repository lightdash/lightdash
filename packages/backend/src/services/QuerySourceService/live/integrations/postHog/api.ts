import {
    ApiConnectorType,
    TimeoutError,
    WarehouseConnectionError,
    WarehouseQueryError,
    type ApiSourceOf,
} from '@lightdash/common';
import { z } from 'zod';
import {
    formatVendorDetail,
    toLiveHttpError,
    withVendorDetail,
    type LiveHttpResponse,
} from '../../sdk';

// PostHog runs a query for up to 10s once it leaves the queue.
const POSTHOG_QUERY_RUN_MS = 10_000;
export const WRAP_PREFIX = 'SELECT * FROM (\n';

export type PostHogSettings = ApiSourceOf<ApiConnectorType.POSTHOG>;

export const getPostHogQueryPath = (projectId: string) =>
    `/api/projects/${projectId}/query/`;

export const getPostHogPropertyDefinitionsPrefix = (projectId: string) =>
    `/api/projects/${projectId}/property_definitions/`;

export const getPostHogOAuthEndpoints = (origin: string) => ({
    authorizeUrl: new URL('/oauth/authorize/', origin).href,
    tokenUrl: new URL('/oauth/token/', origin).href,
});

const errorSchema = z.object({
    detail: z.string().optional(),
    code: z.string().optional(),
    extra: z
        .object({
            hogql_metadata: z
                .object({
                    errors: z.array(
                        z.object({ start: z.number(), end: z.number() }),
                    ),
                })
                .optional(),
        })
        .optional(),
});

export const toPostHogError = (
    response: LiveHttpResponse,
    { projectId }: PostHogSettings,
): Error => {
    const parsed = errorSchema.safeParse(response.body);
    const detail = parsed.success
        ? formatVendorDetail({ message: parsed.data.detail }) || undefined
        : undefined;
    switch (response.status) {
        case 400: {
            // Positions point into the wrapped query; shift them back to the caller's.
            const position =
                parsed.success && parsed.data.extra?.hogql_metadata?.errors[0];
            return new WarehouseQueryError(
                `PostHog rejected the query: ${detail ?? 'invalid HogQL'}`,
                {
                    code: parsed.success ? (parsed.data.code ?? null) : null,
                    ...(position && position.start >= WRAP_PREFIX.length
                        ? {
                              start: position.start - WRAP_PREFIX.length,
                              end: position.end - WRAP_PREFIX.length,
                          }
                        : {}),
                },
            );
        }
        // The connection names a project the region doesn't have
        case 404:
            return new WarehouseConnectionError(
                withVendorDetail(
                    'PostHog',
                    `PostHog project ${projectId} was not found in the connection's region. Check the project ID and the region.`,
                    { message: detail },
                ),
            );
        case 504:
            return new TimeoutError(
                `PostHog stopped the query after ${
                    POSTHOG_QUERY_RUN_MS / 1000
                } seconds. Narrow the date range or aggregate further.`,
            );
        default:
            return toLiveHttpError('PostHog', response, {
                detail: {
                    message: detail,
                    code: parsed.success ? parsed.data.code : null,
                },
                messages: {
                    unauthorized:
                        "PostHog rejected the credentials: they are invalid or expired. Reconnect a signed-in source, or check that the API key belongs to the connection's region (US or EU).",
                    forbidden:
                        "The PostHog credentials can't read this. Give the API key the Query Read and Property Definition Read scopes.",
                    rateLimited: 'PostHog query budget exceeded.',
                },
            });
    }
};
