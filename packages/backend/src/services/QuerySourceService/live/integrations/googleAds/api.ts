import { WarehouseConnectionError } from '@lightdash/common';
import { z } from 'zod';
import { type LiveHttpResponse } from '../../sdk';
import { toGoogleApiError } from '../google/errors';

export const GOOGLE_ADS_ORIGIN = 'https://googleads.googleapis.com';
// Each version is sunset about a year after release; v26 runs to November 2027
// (https://developers.google.com/google-ads/api/docs/sunset-dates).
export const GOOGLE_ADS_API_VERSION = 'v26';
export const GOOGLE_ADS_LIST_CUSTOMERS_PATH = `/${GOOGLE_ADS_API_VERSION}/customers:listAccessibleCustomers`;

export const getGoogleAdsSearchPath = (customerId: string) =>
    `/${GOOGLE_ADS_API_VERSION}/customers/${customerId}/googleAds:search`;

/** Money fields GAQL reports in millionths of the account currency. */
export const GOOGLE_ADS_MICROS_FIELDS: ReadonlySet<string> = new Set([
    'metrics.cost_micros',
    'metrics.average_cpc',
    'metrics.average_cpm',
    'metrics.cost_per_conversion',
]);

const googleAdsFailureSchema = z.object({
    error: z.object({
        message: z.string().optional(),
        status: z.string().optional(),
        details: z
            .array(
                z.object({
                    errors: z
                        .array(
                            z.object({
                                message: z.string().optional(),
                                errorCode: z
                                    .record(z.string(), z.unknown())
                                    .optional(),
                            }),
                        )
                        .optional(),
                }),
            )
            .optional(),
    }),
});

// Test access can't read production accounts; v25+ says
// CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION, older versions ACTION_NOT_PERMITTED
// (https://developers.google.com/google-ads/api/docs/api-policy/access-levels).
const GOOGLE_ADS_ACCESS_LEVEL_CODES: ReadonlySet<string> = new Set([
    'AuthorizationError.CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION',
    'AuthorizationError.ACTION_NOT_PERMITTED',
]);

export const GOOGLE_ADS_ACCESS_LEVEL_HINT =
    "This server's Google Cloud project can only read Google Ads test accounts. Whoever runs this Lightdash server needs to apply for Explorer or Basic Google Ads API access for the Cloud project that owns its Google sign-in client.";

export type GoogleAdsFailure = {
    status: string | undefined;
    /** Each reason with its code, or Google's top-level message without details. */
    message: string | undefined;
    /** Such as `AuthorizationError.CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`. */
    codes: string[];
    isAccessLevel: boolean;
};

const toErrorCodes = (errorCode: Record<string, unknown> | undefined) =>
    Object.entries(errorCode ?? {}).flatMap(([kind, code]) =>
        typeof code === 'string'
            ? [`${kind.charAt(0).toUpperCase()}${kind.slice(1)}.${code}`]
            : [],
    );

/**
 * Google's top-level message is often just "invalid argument" or "The caller
 * does not have permission"; the reason and code are in the GoogleAdsFailure
 * details.
 */
export const readGoogleAdsFailure = (
    body: unknown,
): GoogleAdsFailure | null => {
    const parsed = googleAdsFailureSchema.safeParse(body);
    if (!parsed.success) return null;
    const { error } = parsed.data;
    const failures = (error.details ?? []).flatMap(
        ({ errors }) => errors ?? [],
    );
    const codes = failures.flatMap(({ errorCode }) => toErrorCodes(errorCode));
    const reasons = failures.flatMap(({ message, errorCode }) => {
        const code = toErrorCodes(errorCode).join(', ');
        const reason = [message, code && `(${code})`].filter(Boolean).join(' ');
        return reason ? [reason] : [];
    });
    return {
        status: error.status,
        message: reasons.length > 0 ? reasons.join(' ') : error.message,
        codes,
        isAccessLevel: codes.some((code) =>
            GOOGLE_ADS_ACCESS_LEVEL_CODES.has(code),
        ),
    };
};

export const toGoogleAdsApiError = (
    response: LiveHttpResponse,
    resource: string,
): Error => {
    const failure = readGoogleAdsFailure(response.body);
    if (!failure) {
        return toGoogleApiError(response, { label: 'Google Ads', resource });
    }
    if (failure.isAccessLevel) {
        return new WarehouseConnectionError(
            `Google denied access to ${resource}: ${failure.message} ${GOOGLE_ADS_ACCESS_LEVEL_HINT}`,
        );
    }
    return toGoogleApiError(
        {
            ...response,
            body: {
                error: { status: failure.status, message: failure.message },
            },
        },
        { label: 'Google Ads', resource },
    );
};
