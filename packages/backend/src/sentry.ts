import type { Event, NodeOptions } from '@sentry/node';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import { lightdashConfig } from './config/lightdashConfig';
import { sanitizeRequestUrl } from './logging/sanitizeRequestUrl';
import { initOtelHttpMetrics } from './prometheus/otelHttpMetrics';
import { dropIgnoredErrors } from './sentry/ignoredErrors';
import {
    scrubConnectionRequest,
    scrubOutboundQuery,
} from './sentry/scrubConnectionCredentials';
import { scrubProvisioningRequest } from './sentry/scrubProvisioningRequest';
import { sensitiveUploadHttpOptions } from './sentry/sensitiveUploadHttpOptions';
import { otelTracingEnabled } from './tracing/tracing';
import { VERSION } from './version';

const sentryDsn = lightdashConfig.sentry.backend.dsn;

// Before Sentry.init() and before express loads, which the express route patch needs.
initOtelHttpMetrics(lightdashConfig.prometheus, {
    recordServerRequests: !otelTracingEnabled(),
});

/**
 * Sentry default integrations whose job is emitting spans via bundled OTel
 * instrumentations. When OTLP/GCP is the trace backend, Sentry is errors-only:
 * left in place these register global instrumentation whose spans flood our
 * OTLP exporter (e.g. a pg.query span per Postgres query — Sentry's
 * postgresIntegration, not our NodeSDK, was the source of those).
 */
const SENTRY_SPAN_INTEGRATIONS = new Set([
    'Http',
    'NodeFetch',
    'Express',
    'Postgres',
    'PostgresJs',
    'Knex',
    'Mysql',
    'Mysql2',
    'Graphql',
    'Mongo',
    'Mongoose',
    'Redis',
    'Prisma',
    'Hapi',
    'Koa',
    'Connect',
    'Fastify',
    'Tedious',
    'GenericPool',
    'Dataloader',
    'Amqplib',
    'Kafka',
    'LruMemoizer',
    'VercelAI',
    // Added to the default set in @sentry/node 10
    'Hono',
    'Firebase',
    'LangChain',
    'LangGraph',
    'Anthropic_AI',
    'Google_GenAI',
]);

/**
 * Errors-only integration set for OTel mode: strips span-emitting defaults and
 * re-adds Http/NodeFetch with spans disabled — they still provide per-request
 * isolation and breadcrumbs for error capture.
 */
// Derive the Integration type from the SDK options so it matches the SDK we call.
type Integration = Extract<NodeOptions['integrations'], unknown[]>[number];

export const errorsOnlyIntegrations = (
    defaultIntegrations: Integration[],
): Integration[] => [
    ...defaultIntegrations.filter(
        (integration) => !SENTRY_SPAN_INTEGRATIONS.has(integration.name),
    ),
    Sentry.httpIntegration({ spans: false, ...sensitiveUploadHttpOptions }),
    Sentry.nativeNodeFetchIntegration({ spans: false }),
];

const anrIntegrations = lightdashConfig.sentry.anr.enabled
    ? [
          Sentry.anrIntegration({
              pollInterval: 50, // ms
              anrThreshold: lightdashConfig.sentry.anr.timeout || 5000, // ms
              captureStackTrace: lightdashConfig.sentry.anr.captureStacktrace,
          }),
      ]
    : [];

export const selfHostedIntegrations = () => [
    Sentry.httpIntegration(sensitiveUploadHttpOptions),
    nodeProfilingIntegration(),
    ...anrIntegrations,
    ...(lightdashConfig.ai.copilot.enabled &&
    lightdashConfig.ai.copilot.telemetryEnabled
        ? [
              Sentry.vercelAIIntegration({
                  recordInputs: true,
                  recordOutputs: true,
              }),
          ]
        : []),
];

const tracesSampler: NodeOptions['tracesSampler'] = (context) => {
    const request = context.normalizedRequest;
    if (
        request?.url?.endsWith('/status') ||
        request?.url?.endsWith('/health') ||
        request?.url?.endsWith('/favicon.ico') ||
        request?.url?.endsWith('/robots.txt') ||
        request?.url?.endsWith('/openai-apps-challenge') ||
        request?.url?.endsWith('livez') ||
        request?.headers?.['user-agent']?.includes('GoogleHC')
    ) {
        return 0.0;
    }

    if (context.parentSampled) {
        return context.parentSampled;
    }

    // Boost sampling for async query execution when queryTracesSampleRate is set
    // Set SENTRY_QUERY_TRACES_SAMPLE_RATE=1.0 for 100% attribution on query traces
    const { queryTracesSampleRate } = lightdashConfig.sentry;
    if (queryTracesSampleRate !== null) {
        // Match by span/transaction name (e.g. scheduler-triggered queries)
        const spanName = context.name ?? '';
        if (spanName.includes('ProjectService.executeAsyncQuery')) {
            return queryTracesSampleRate;
        }

        // Match query endpoints (metric-query/dashboard-chart)
        if (request?.url) {
            try {
                const url = new URL(
                    request.url,
                    `http://${request.headers?.host || 'localhost'}`,
                );
                if (
                    /\/api\/v2\/projects\/[^/]+\/query\/(?:metric-query|dashboard-chart)$/.test(
                        url.pathname,
                    )
                ) {
                    return queryTracesSampleRate;
                }
            } catch {
                // Ignore URL parse errors, fall through to default
            }
        }
    }

    return lightdashConfig.sentry.tracesSampleRate;
};

const redactEventUrls = <T extends Event>(event: T): T => {
    const { request, transaction } = event;
    const redacted = {
        ...event,
        ...(transaction && { transaction: sanitizeRequestUrl(transaction) }),
    };
    if (!request) return redacted;
    const { referer } = request.headers ?? {};
    const headers = referer
        ? { ...request.headers, referer: sanitizeRequestUrl(referer) }
        : request.headers;
    const url = request.url && sanitizeRequestUrl(request.url);
    return {
        ...redacted,
        request: {
            ...request,
            ...(headers && { headers }),
            ...(url !== request.url && {
                url: url?.split(/[?#]/u)[0],
                query_string: undefined,
            }),
        },
    };
};

Sentry.init({
    release: VERSION,
    enabled: process.env.NODE_ENV !== 'test',
    dsn: sentryDsn,
    environment:
        process.env.NODE_ENV === 'development'
            ? 'development'
            : lightdashConfig.mode,
    skipOpenTelemetrySetup: otelTracingEnabled(),
    registerEsmLoaderHooks: !otelTracingEnabled(),
    /**
     * OTel mode (LIGHTDASH_OTEL_TRACES_ENABLED — Lightdash Cloud, and local dev
     * exporting to Maple): Sentry is errors-only — span integrations are
     * stripped and no sampler/profiler is configured; traces are owned by the
     * OTel SDK (see tracing.ts). Otherwise Sentry tracing behaves as it always
     * has (self-hosted).
     * @ref https://docs.sentry.io/platforms/javascript/guides/node/configuration/integrations/
     */
    integrations: otelTracingEnabled()
        ? (defaultIntegrations) => [
              ...errorsOnlyIntegrations(defaultIntegrations),
              ...anrIntegrations,
          ]
        : selfHostedIntegrations(),
    beforeSend: (event) =>
        dropIgnoredErrors(
            scrubConnectionRequest(
                scrubProvisioningRequest(redactEventUrls(event)),
            ),
        ),
    beforeSendTransaction: (event) => redactEventUrls(event),
    beforeSendSpan(span) {
        const data = { ...span.data };
        const description =
            span.description && sanitizeRequestUrl(span.description);
        let redactedPath = description !== span.description;
        for (const key of [
            'http.target',
            'http.url',
            'url.full',
            'url.path',
            'http.request.header.referer',
        ]) {
            const value = data[key];
            if (typeof value === 'string') {
                const redacted = sanitizeRequestUrl(value);
                if (redacted !== value) {
                    [data[key]] = redacted.split(/[?#]/u);
                    redactedPath = true;
                }
            }
        }
        if (!redactedPath) return span;
        const {
            'url.query': _urlQuery,
            'http.query': _httpQuery,
            ...safeData
        } = data;
        return { ...span, description, data: safeData };
    },
    ...(otelTracingEnabled()
        ? {}
        : {
              tracesSampler,
              // x% of samples will be profiled
              profilesSampleRate: lightdashConfig.sentry.profilesSampleRate,
          }),
    beforeBreadcrumb(rawBreadcrumb) {
        const breadcrumb = scrubOutboundQuery(rawBreadcrumb);
        if (breadcrumb.category === 'http' && breadcrumb.data?.url) {
            const redacted = sanitizeRequestUrl(breadcrumb.data.url);
            if (redacted !== breadcrumb.data.url) {
                return {
                    ...breadcrumb,
                    data: {
                        ...breadcrumb.data,
                        url: redacted.split(/[?#]/u)[0],
                    },
                };
            }
            const url = new URL(breadcrumb.data.url);
            if (url.hostname === 'basemaps.cartocdn.com') {
                // CARTO requires a query-string credential; keep it out of telemetry.
                url.searchParams.delete('key');
                return {
                    ...breadcrumb,
                    data: { ...breadcrumb.data, url: url.toString() },
                };
            }
        }
        if (
            breadcrumb.category === 'http' &&
            breadcrumb?.data?.url &&
            new URL(breadcrumb?.data.url).host ===
                new URL('https://hub.docker.com').host
        ) {
            return null;
        }
        return breadcrumb;
    },
});
