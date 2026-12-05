import dns from 'dns/promises';
import https from 'https';
import * as ipaddr from 'ipaddr.js';
import { LookupFunction } from 'net';
import fetch, { FetchError } from 'node-fetch';
import { isPrivateAddress } from '../ssrfProtection';

export type AllowedPrivateHostCidrs = Readonly<
    Record<string, readonly string[]>
>;

export type SecureFetchReason =
    | 'non_https'
    | 'blocked_ip'
    | 'invalid_url'
    | 'redirect'
    | 'timeout'
    | 'too_large'
    | 'disallowed_content_type'
    | 'request_failed';

export class SecureFetchError extends Error {
    public readonly reason: SecureFetchReason;

    constructor(reason: SecureFetchReason, message: string) {
        super(message);
        this.name = 'SecureFetchError';
        this.reason = reason;
        Object.setPrototypeOf(this, SecureFetchError.prototype);
    }
}

export type SecureFetchOptions = {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: string;
    headers?: Record<string, string>;
    timeoutMs: number;
    /**
     * The longest this caller may wait, up to `SECURE_FETCH_HARD_MAX_TIMEOUT_MS`;
     * `SECURE_FETCH_MAX_TIMEOUT_MS` when absent.
     */
    maxTimeoutMs?: number;
    maxResponseBytes: number;
    allowedContentTypes: string[];
    /**
     * Read the body as bytes (`bodyBytes`), for file downloads; the
     * content type isn't checked.
     */
    binary?: boolean;
    /**
     * Follow one redirect to a pre-signed download URL, sending none of
     * this request's headers there; the target is validated like any URL.
     */
    followSignedRedirect?: boolean;
    // Operator-approved exceptions to private/internal address blocking.
    allowedPrivateHostCidrs?: AllowedPrivateHostCidrs;
};

// Non-2xx responses are returned, not thrown, so callers can forward upstream
// errors; only security failures and network errors throw SecureFetchError.
export type SecureFetchResult = {
    status: number;
    contentType: string;
    /** Upstream response headers, normalized to lowercase names. Callers must
     *  still apply their own exposure policy before returning these to users. */
    headers: Record<string, string>;
    bodyText: string;
    /** The body, for a `binary` request that succeeded. */
    bodyBytes?: Buffer;
};

const parseHttpsUrl = (rawUrl: string): URL => {
    if (!rawUrl) {
        throw new SecureFetchError('invalid_url', 'URL is required');
    }
    let parsedUrl: URL;
    try {
        parsedUrl = new URL(rawUrl);
    } catch {
        throw new SecureFetchError('invalid_url', 'Invalid URL format');
    }
    if (parsedUrl.protocol !== 'https:') {
        throw new SecureFetchError(
            'non_https',
            'Only HTTPS protocol is allowed',
        );
    }
    return parsedUrl;
};

// Unparseable addresses and all private/special-use ranges fail closed.
const isNonPublicAddress = (address: string): boolean => {
    if (!ipaddr.isValid(address)) return true;
    return isPrivateAddress(address);
};

const isAllowedPrivateAddress = (
    address: string,
    cidrs: readonly string[],
): boolean =>
    cidrs.some((cidr) => {
        try {
            const parsed = ipaddr.process(address);
            const [network, prefix] = ipaddr.parseCIDR(cidr);
            if (
                parsed instanceof ipaddr.IPv4 &&
                network instanceof ipaddr.IPv4
            ) {
                return parsed.match(network, prefix);
            }
            if (
                parsed instanceof ipaddr.IPv6 &&
                network instanceof ipaddr.IPv6
            ) {
                return parsed.match(network, prefix);
            }
            return false;
        } catch {
            return false;
        }
    });

const resolveAndValidateHost = async (
    hostname: string,
    allowedPrivateHostCidrs: AllowedPrivateHostCidrs = {},
): Promise<{ address: string; family: 4 | 6 }> => {
    // URL.hostname wraps IPv6 literals in brackets ("[::1]") — strip them.
    const cleanHost = hostname.replace(/^\[/, '').replace(/\]$/, '');
    const policyHost = cleanHost.toLowerCase().replace(/\.$/, '');
    const allowedCidrs = Object.hasOwn(allowedPrivateHostCidrs, policyHost)
        ? allowedPrivateHostCidrs[policyHost]
        : [];

    let addresses: Array<{ address: string; family: number }>;
    try {
        addresses = await dns.lookup(cleanHost, { all: true, verbatim: true });
    } catch {
        throw new SecureFetchError('blocked_ip', 'Unable to resolve hostname');
    }
    if (addresses.length === 0) {
        throw new SecureFetchError('blocked_ip', 'Unable to resolve hostname');
    }
    for (const { address } of addresses) {
        if (
            isNonPublicAddress(address) &&
            !isAllowedPrivateAddress(address, allowedCidrs)
        ) {
            throw new SecureFetchError(
                'blocked_ip',
                'Access to private/internal addresses is not allowed',
            );
        }
    }
    const { address, family } = addresses[0];
    return { address, family: family === 6 ? 6 : 4 };
};

/** The longest a call waits unless its caller allows longer. */
export const SECURE_FETCH_MAX_TIMEOUT_MS = 30_000;

/** The longest any caller may allow a call to wait. */
export const SECURE_FETCH_HARD_MAX_TIMEOUT_MS = 60_000;

/** The timeout a call actually gets: its own, within its caller's maximum. */
export const getSecureFetchTimeoutMs = ({
    timeoutMs,
    maxTimeoutMs = SECURE_FETCH_MAX_TIMEOUT_MS,
}: Pick<SecureFetchOptions, 'timeoutMs' | 'maxTimeoutMs'>): number =>
    Math.min(timeoutMs, maxTimeoutMs, SECURE_FETCH_HARD_MAX_TIMEOUT_MS);

// Identify the proxy to upstreams. Some APIs (e.g. GitHub) reject requests with
// no User-Agent. Callers can still override it via options.headers.
const DEFAULT_USER_AGENT = 'Lightdash-DataApp-Proxy';

const normalizeContentType = (contentType: string): string =>
    contentType.split(';')[0].trim().toLowerCase();

const isAllowedContentType = (
    contentType: string,
    allowedContentTypes: string[],
): boolean => {
    if (allowedContentTypes.length === 0) {
        return true;
    }

    const allowed = allowedContentTypes.map(normalizeContentType);
    if (allowed.includes(contentType)) {
        return true;
    }

    // Treat structured-syntax JSON media types (RFC 6839), like
    // application/geo+json, as JSON when a connection allows application/json.
    return (
        allowed.includes('application/json') && contentType.endsWith('+json')
    );
};

// HTTPS agent whose DNS lookup is pinned to a single pre-validated IP. This
// defeats DNS rebinding between validation and socket open: the kernel never
// resolves the hostname a second time.
const createPinnedHttpsAgent = (
    address: string,
    family: 4 | 6,
): https.Agent => {
    const lookup: LookupFunction = (_hostname, lookupOptions, callback) => {
        if (lookupOptions && (lookupOptions as { all?: boolean }).all) {
            (
                callback as (
                    err: NodeJS.ErrnoException | null,
                    addrs: Array<{ address: string; family: number }>,
                ) => void
            )(null, [{ address, family }]);
            return;
        }
        callback(null, address, family);
    };
    return new https.Agent({ lookup } as https.AgentOptions);
};

/**
 * An https agent pinned to the address `rawUrl`'s host resolves to, checked
 * as `secureFetch` checks it, for clients that make their own requests,
 * such as the AWS SDK. Throws `SecureFetchError` for a URL `secureFetch`
 * would refuse.
 */
export const createSecureHttpsAgent = async (
    rawUrl: string,
    allowedPrivateHostCidrs?: AllowedPrivateHostCidrs,
): Promise<https.Agent> => {
    const parsedUrl = parseHttpsUrl(rawUrl);
    const { address, family } = await resolveAndValidateHost(
        parsedUrl.hostname,
        allowedPrivateHostCidrs,
    );
    return createPinnedHttpsAgent(address, family);
};

export async function secureFetch(
    rawUrl: string,
    options: SecureFetchOptions,
): Promise<SecureFetchResult> {
    const parsedUrl = parseHttpsUrl(rawUrl);
    const { address, family } = await resolveAndValidateHost(
        parsedUrl.hostname,
        options.allowedPrivateHostCidrs,
    );
    const agent = createPinnedHttpsAgent(address, family);

    const controller = new AbortController();
    const effectiveTimeout = getSecureFetchTimeoutMs(options);
    const timer = setTimeout(() => controller.abort(), effectiveTimeout);

    // The timeout covers the whole exchange, including the body. Aborting on
    // exit closes the connection when a response is rejected before it is read.
    try {
        let response: import('node-fetch').Response;
        try {
            response = await fetch(rawUrl, {
                method: options.method,
                body: options.body,
                headers: {
                    'User-Agent': DEFAULT_USER_AGENT,
                    ...options.headers,
                },
                agent,
                redirect: 'manual',
                signal: controller.signal as never,
                size: options.maxResponseBytes,
            });
        } catch (error) {
            if (
                controller.signal.aborted ||
                (error instanceof FetchError && error.type === 'aborted')
            ) {
                throw new SecureFetchError('timeout', 'Request timed out');
            }
            if (error instanceof FetchError) {
                throw new SecureFetchError(
                    'request_failed',
                    `Request failed: ${error.message}`,
                );
            }
            throw new SecureFetchError('request_failed', 'Request failed');
        }

        // Validation only covered the initial URL; any redirect target is
        // unvalidated, so the chain ends here, unless the caller follows
        // one to a signed download URL, validated afresh and sent no
        // credentials.
        const location = response.headers.get('location');
        if (
            options.followSignedRedirect &&
            location &&
            [301, 302, 303, 307, 308].includes(response.status)
        ) {
            return await secureFetch(new URL(location, rawUrl).toString(), {
                ...options,
                method: 'GET',
                body: undefined,
                headers: {},
                followSignedRedirect: false,
            });
        }
        if (response.status >= 300 && response.status < 400) {
            throw new SecureFetchError(
                'redirect',
                'Redirects are not allowed for security reasons',
            );
        }
        const contentLength = response.headers.get('content-length');
        if (
            contentLength &&
            Number.parseInt(contentLength, 10) > options.maxResponseBytes
        ) {
            throw new SecureFetchError(
                'too_large',
                `Response too large (max ${options.maxResponseBytes} bytes)`,
            );
        }

        const contentType = normalizeContentType(
            response.headers.get('content-type') ?? '',
        );
        // Empty allowlist = no content-type restriction (explicit opt-out; the proxy
        // always passes a non-empty list). Enforced only on success responses: error
        // bodies are often text/html (gateway 502 pages) and must survive.
        if (
            response.ok &&
            !options.binary &&
            !isAllowedContentType(contentType, options.allowedContentTypes)
        ) {
            throw new SecureFetchError(
                'disallowed_content_type',
                `Disallowed content-type: ${contentType || '(none)'}`,
            );
        }

        let bodyText = '';
        let bodyBytes: Buffer | undefined;
        try {
            if (options.binary && response.ok) {
                bodyBytes = Buffer.from(await response.arrayBuffer());
            } else {
                bodyText = await response.text();
            }
        } catch (error) {
            // node-fetch's `size` option throws FetchError type 'max-size' when the
            // streamed body exceeds the limit.
            if (error instanceof FetchError && error.type === 'max-size') {
                throw new SecureFetchError(
                    'too_large',
                    `Response too large (max ${options.maxResponseBytes} bytes)`,
                );
            }
            if (controller.signal.aborted) {
                throw new SecureFetchError('timeout', 'Request timed out');
            }
            throw new SecureFetchError(
                'request_failed',
                'Failed to read response',
            );
        }

        const headers = Object.create(null) as Record<string, string>;
        response.headers.forEach((value, name) => {
            headers[name.toLowerCase()] = value;
        });

        return {
            status: response.status,
            contentType,
            headers,
            bodyText,
            ...(bodyBytes && { bodyBytes }),
        };
    } finally {
        clearTimeout(timer);
        controller.abort();
    }
}
