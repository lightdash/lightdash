import * as Sentry from '@sentry/node';
import { once } from 'node:events';
import { get, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import type { LightdashConfig } from '../config/parseConfig';
import {
    initOtelHttpMetrics,
    serializeOtelHttpMetrics,
    shutdownOtelHttpMetrics,
} from './otelHttpMetrics';

describe('initOtelHttpMetrics', () => {
    let server: Server | undefined;

    afterAll(async () => {
        server?.close();
        await Sentry.close();
        await shutdownOtelHttpMetrics();
    });

    it('records request duration with a Sentry DSN set', async () => {
        const transactions: Sentry.Event[] = [];
        initOtelHttpMetrics(
            { httpMetricsEnabled: true } as LightdashConfig['prometheus'],
            { recordServerRequests: true },
        );
        Sentry.init({
            dsn: 'http://public@127.0.0.1:9/1',
            transport: () => ({
                send: async () => ({}),
                flush: async () => true,
            }),
            tracesSampleRate: 1,
            beforeSendTransaction: (event) => {
                transactions.push(event);
                return null;
            },
        });
        // Required after init, as in the app, so the express route patch applies.
        const express: typeof import('express') =
            createRequire(__filename)('express');
        const app = express();
        app.use('/things', express.Router());
        app.get('/things/:id', (_req, res) => {
            Sentry.startSpan({ name: 'handler work' }, () => res.json({}));
        });
        server = app.listen(0, '127.0.0.1') as Server;
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;

        await new Promise((resolve, reject) => {
            get(`http://127.0.0.1:${port}/things/42`, (res) => {
                res.resume().on('end', resolve);
            }).on('error', reject);
        });

        await vi.waitFor(async () =>
            expect(await serializeOtelHttpMetrics()).toContain(
                'http_server_request_duration_seconds_count{http_request_method="GET",url_scheme="http",network_protocol_version="1.1",http_route="/things/:id",http_response_status_code="200",otel_scope_name="lightdash-http"} 1',
            ),
        );
        // One Sentry transaction per request, still holding the handler's spans.
        await vi.waitFor(() => expect(transactions).toHaveLength(1));
        expect(transactions[0].transaction).toBe('GET /things/:id');
        expect(
            transactions[0].spans?.map((span) => span.description),
        ).toContain('handler work');
    });
});
