import {
    context,
    INVALID_SPAN_CONTEXT,
    metrics,
    ProxyTracerProvider,
    trace,
    ValueType,
    type Attributes,
    type Meter,
} from '@opentelemetry/api';
import { RPCType, setRPCMetadata, type RPCMetadata } from '@opentelemetry/core';
import {
    PrometheusExporter,
    PrometheusSerializer,
} from '@opentelemetry/exporter-prometheus';
import {
    ExpressInstrumentation,
    ExpressLayerType,
} from '@opentelemetry/instrumentation-express';
import { AggregationType, MeterProvider } from '@opentelemetry/sdk-metrics';
import diagnosticsChannel from 'node:diagnostics_channel';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { TLSSocket } from 'node:tls';
import type { LightdashConfig } from '../config/parseConfig';
import Logger from '../logging/logger';

// Semconv-recommended boundaries for http.server.request.duration (seconds),
// extended into the long tail (up to 2 minutes) to capture slow requests.
const HTTP_SERVER_DURATION_BUCKETS = [
    0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10,
    30, 60, 120,
];

let initialized = false;
let reader: PrometheusExporter | null = null;
let provider: MeterProvider | null = null;
let expressInstrumentation: ExpressInstrumentation | null = null;

const HTTP_SERVER_REQUEST_START = 'http.server.request.start';
const KNOWN_METHODS = new Set([
    'GET',
    'HEAD',
    'POST',
    'PUT',
    'DELETE',
    'CONNECT',
    'OPTIONS',
    'TRACE',
    'PATCH',
    'QUERY',
]);

// Same attributes as @opentelemetry/instrumentation-http, which can't be used here:
// next to Sentry 10's own request span it sends Sentry a second transaction per request.
function recordServerRequestDuration(meter: Meter) {
    const histogram = meter.createHistogram('http.server.request.duration', {
        description: 'Duration of HTTP server requests.',
        unit: 's',
        valueType: ValueType.DOUBLE,
    });
    // Only sets rpcMetadata.route. Routers stay unignored so a router the request falls
    // through drops its path; their no-op spans never become active.
    expressInstrumentation = new ExpressInstrumentation({
        ignoreLayersType: [
            ExpressLayerType.MIDDLEWARE,
            ExpressLayerType.REQUEST_HANDLER,
        ],
    });
    expressInstrumentation.setTracerProvider(new ProxyTracerProvider());
    const instrumented = new WeakSet<Server>();
    const onRequestStart = (message: unknown) => {
        const { server } = message as { server: Server };
        if (instrumented.has(server)) return;
        instrumented.add(server);
        const { emit } = server;
        server.emit = function emitWithDuration(
            this: Server,
            event: string | symbol,
            ...args: unknown[]
        ) {
            if (event !== 'request')
                return Reflect.apply(emit, this, [event, ...args]);
            const [request, response] = args as [
                IncomingMessage,
                ServerResponse,
            ];
            const startTime = performance.now();
            const method = (request.method ?? 'GET').toUpperCase();
            const attributes: Attributes = {
                'http.request.method': KNOWN_METHODS.has(method)
                    ? method
                    : '_OTHER',
                'url.scheme':
                    request.socket instanceof TLSSocket ? 'https' : 'http',
            };
            if (request.httpVersion) {
                attributes['network.protocol.version'] = request.httpVersion;
            }
            const rpcMetadata: RPCMetadata = {
                type: RPCType.HTTP,
                span: trace.wrapSpanContext(INVALID_SPAN_CONTEXT),
            };
            response.once('close', () => {
                const { statusCode } = response;
                if (rpcMetadata.route !== undefined) {
                    attributes['http.route'] = rpcMetadata.route;
                }
                attributes['http.response.status_code'] = statusCode;
                if (statusCode >= 500 && statusCode < 600) {
                    attributes['error.type'] = String(statusCode);
                }
                histogram.record(
                    (performance.now() - startTime) / 1000,
                    attributes,
                );
            });
            let ctx = setRPCMetadata(context.active(), rpcMetadata);
            // Express only tracks routers under an active span; without Sentry there is none.
            if (!trace.getSpan(ctx)) ctx = trace.setSpan(ctx, rpcMetadata.span);
            return context.with(ctx, () =>
                Reflect.apply(emit, this, [event, ...args]),
            );
        } as Server['emit'];
    };
    diagnosticsChannel.subscribe(HTTP_SERVER_REQUEST_START, onRequestStart);
}

// Registers the MeterProvider for http.server.request.duration; must run before express
// loads. With OTel tracing on, its http instrumentation records the metric instead.
export function initOtelHttpMetrics(
    config: LightdashConfig['prometheus'],
    { recordServerRequests }: { recordServerRequests: boolean },
) {
    if (initialized) {
        return;
    }
    if (!config.httpMetricsEnabled) {
        return;
    }
    initialized = true;
    try {
        process.env.OTEL_SEMCONV_STABILITY_OPT_IN = 'http';
        reader = new PrometheusExporter({ preventServerStart: true });
        provider = new MeterProvider({
            readers: [reader],
            views: [
                // Rename to the canonical Prometheus name (the serializer does
                // not append the `s` unit suffix) and set our bucket layout.
                {
                    instrumentName: 'http.server.request.duration',
                    name: 'http_server_request_duration_seconds',
                    aggregation: {
                        type: AggregationType.EXPLICIT_BUCKET_HISTOGRAM,
                        options: { boundaries: HTTP_SERVER_DURATION_BUCKETS },
                    },
                },
                // Drop the outbound client metric — instrumentation-http emits it
                // too, but it is out of scope here and its server_address/
                // server_port labels add unwanted cardinality.
                {
                    instrumentName: 'http.client.request.duration',
                    aggregation: { type: AggregationType.DROP },
                },
            ],
        });
        metrics.setGlobalMeterProvider(provider);

        if (recordServerRequests) {
            recordServerRequestDuration(provider.getMeter('lightdash-http'));
        }
    } catch (e) {
        Logger.error('Error initializing OTel HTTP metrics', e);
    }
}

// Serializes the OTel-collected HTTP metrics in Prometheus text format, to be
// concatenated onto the prom-client exposition on the existing /metrics body.
export async function serializeOtelHttpMetrics(): Promise<string> {
    if (!reader) {
        return '';
    }
    const { resourceMetrics } = await reader.collect();
    return new PrometheusSerializer().serialize(resourceMetrics);
}

export async function shutdownOtelHttpMetrics() {
    expressInstrumentation?.disable();
    await provider?.shutdown();
}
