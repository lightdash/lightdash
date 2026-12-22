import {
    ApiConnectorType,
    getStripeKeyError,
    getSupabaseKeyError,
    LIVE_INTEGRATION_CATALOG,
    ParameterError,
    type ApiKeyLocation,
    type ExternalConnectionApiSource,
    type ExternalConnectionAuthType,
} from '@lightdash/common';
import {
    getLiveAccessRules,
    validateLiveConnection,
} from '../../../services/QuerySourceService/live/integration';
import { getLiveIntegration } from '../../../services/QuerySourceService/live/registry';

/**
 * Api source connections reach only their integration's query and metadata
 * endpoints, whatever access rules the request carries or the stored
 * connection has.
 */
export const withApiSourceAccessRules = <
    T extends { apiSource?: ExternalConnectionApiSource | null },
>(
    config: T,
): T =>
    config.apiSource
        ? {
              ...config,
              ...getLiveAccessRules(
                  getLiveIntegration(config.apiSource.connector),
                  config.apiSource,
              ),
          }
        : config;

const KEY_ERRORS: Partial<
    Record<ApiConnectorType, (secret: string) => string | undefined>
> = {
    // A Supabase key that would scan nothing or read no rows
    [ApiConnectorType.SUPABASE]: getSupabaseKeyError,
    // A Stripe key that can do more than read
    [ApiConnectorType.STRIPE]: getStripeKeyError,
};

/** Refuses a key of a kind the integration doesn't take */
export const assertApiSourceKey = (
    apiSource: ExternalConnectionApiSource | null | undefined,
    secret: string | null | undefined,
): void => {
    if (!apiSource || !secret) return;
    const error = KEY_ERRORS[apiSource.connector]?.(secret);
    if (error) throw new ParameterError(error);
};

/**
 * A key goes in the integration's own header and nowhere else: as a query
 * parameter it would sit in the request URL.
 */
const assertApiKeyHeader = (
    apiSource: ExternalConnectionApiSource,
    apiKeyName: string | null | undefined,
    apiKeyLocation: ApiKeyLocation | null | undefined,
): void => {
    const { apiKeyHeader, label } =
        LIVE_INTEGRATION_CATALOG[apiSource.connector];
    if (apiKeyHeader === undefined) return;
    if (
        apiKeyLocation !== 'header' ||
        apiKeyName?.toLowerCase() !== apiKeyHeader.toLowerCase()
    ) {
        throw new ParameterError(
            `${label} live sources send their key in the ${apiKeyHeader} header`,
        );
    }
};

export const validateApiSourceConnection = ({
    apiSource,
    type,
    origin,
    oauthTokenUrl,
    secret,
    apiKeyName,
    apiKeyLocation,
}: {
    apiSource?: ExternalConnectionApiSource | null;
    type: ExternalConnectionAuthType;
    origin: string;
    oauthTokenUrl?: string | null;
    secret?: string | null;
    apiKeyName?: string | null;
    apiKeyLocation?: ApiKeyLocation | null;
}): void => {
    if (!apiSource) {
        if (type === 'oauth_authorization_code') {
            throw new ParameterError(
                'Only live sources can sign in with OAuth',
            );
        }
        return;
    }
    validateLiveConnection(getLiveIntegration(apiSource.connector), {
        apiSource,
        type,
        origin,
        oauthTokenUrl,
    });
    if (type === 'api_key') {
        assertApiKeyHeader(apiSource, apiKeyName, apiKeyLocation);
    }
    assertApiSourceKey(apiSource, secret);
};
