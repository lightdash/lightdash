import {
    APP_SDK_CAPTURE_HOLD_MESSAGE,
    APP_SDK_CAPTURE_HOTKEY_MESSAGE,
    APP_SDK_COLOR_SCHEME_MESSAGE,
    APP_SDK_COLOR_SCHEME_REQUEST_MESSAGE,
    APP_SDK_INSIGHTS_REQUEST_MESSAGE,
    APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
    APP_SDK_INSIGHTS_MESSAGE,
    APP_SDK_VIZ_CONTEXT_REQUEST_MESSAGE,
    FilterOperator,
    JWT_HEADER_NAME,
    LightdashAppPreviewTokenHeader,
    LightdashAppUuidHeader,
    LightdashSignedDownloadHeader,
    QueryExecutionContext,
    type AppColorScheme,
    type DashboardFilters,
    type DataAppVizContext,
} from '@lightdash/common';
import { renderHook } from '@testing-library/react';
import { type RefObject } from 'react';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
    type Mock,
} from 'vitest';
import { createDeliveryCaptureAccumulator } from '../deliveryCapture/deliveryCaptureAccumulator';
import {
    mapAppStateApiError,
    resolveAppStateRequest,
    useAppSdkBridge,
    type AppStateEvent,
    type ExternalRequestEvent,
    type QueryEvent,
} from './useAppSdkBridge';

const mockUseEmbed = vi.fn(() => ({
    embedToken: undefined as string | undefined,
    projectUuid: undefined as string | undefined,
}));
vi.mock('../../../ee/providers/Embed/useEmbed', () => ({
    default: () => mockUseEmbed(),
}));

vi.mock('../../../providers/App/useApp', () => ({
    default: () => ({
        health: { data: undefined },
        user: { data: undefined },
    }),
}));

const PROJECT_UUID = 'project-uuid';
const POST_PATH = `/api/v2/projects/${PROJECT_UUID}/query/metric-query`;
const UNDERLYING_DATA_PATH = `/api/v2/projects/${PROJECT_UUID}/query/underlying-data`;
const POST_ID = '11111111-1111-1111-1111-111111111111';
const GET_ID = '22222222-2222-2222-2222-222222222222';
const QUERY_UUID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SCHEDULE_DOWNLOAD_PATH = `/api/v2/projects/${PROJECT_UUID}/query/${QUERY_UUID}/schedule-download`;
const JOB_STATUS_PATH = '/api/v1/schedulers/job/job-uuid/status';

const METRIC_QUERY = {
    exploreName: 'orders',
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    tableCalculations: [],
    additionalMetrics: [],
    limit: 100,
};

function dispatchFetchMessage(payload: Record<string, unknown>) {
    // MessageEvent's `source` is intentionally set to `window` so that the
    // bridge's `event.source !== iframeRef.current?.contentWindow` identity
    // check passes when the iframe ref points at window in the test (see
    // setup below). `origin: 'null'` matches the sandboxed-iframe branch of
    // the bridge's origin check.
    const event = new MessageEvent('message', {
        data: payload,
        origin: 'null',
        source: window,
    });
    window.dispatchEvent(event);
}

function mockFetchOk(json: Record<string, unknown>) {
    (fetch as Mock).mockResolvedValueOnce({
        json: async () => json,
        status: 200,
    } as Response);
}

function mockFetchNonOk(json: Record<string, unknown>, status = 500) {
    (fetch as Mock).mockResolvedValueOnce({
        json: async () => json,
        status,
    } as Response);
}

function mockFetchReject(err: Error) {
    (fetch as Mock).mockRejectedValueOnce(err);
}

function postMetricQuery() {
    dispatchFetchMessage({
        type: 'lightdash:sdk:fetch',
        id: POST_ID,
        method: 'POST',
        path: POST_PATH,
        body: { query: METRIC_QUERY },
    });
}

function pollQueryResult(id: string = GET_ID) {
    dispatchFetchMessage({
        type: 'lightdash:sdk:fetch',
        id,
        method: 'GET',
        path: `/api/v2/projects/${PROJECT_UUID}/query/${QUERY_UUID}`,
    });
}

const APP_UUID = 'app-uuid';
const PREVIEW_TOKEN = 'signed-preview-token';

function renderBridge(
    onQueryEvent: (event: QueryEvent) => void,
    previewToken = PREVIEW_TOKEN,
    dataAppVizMode = false,
    onNewerVersion?: () => void,
) {
    const iframeRef = {
        current: { contentWindow: window } as unknown as HTMLIFrameElement,
    } as RefObject<HTMLIFrameElement | null>;
    renderHook(() =>
        useAppSdkBridge({
            colorScheme: 'light',
            iframeRef,
            expectedPreviewOrigin: window.location.origin,
            projectUuid: PROJECT_UUID,
            appUuid: APP_UUID,
            previewToken,
            onQueryEvent,
            dataAppVizMode,
            onNewerVersion,
        }),
    );
}

describe('useAppSdkBridge', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it('accepts generic runtime observations only from this frame with a valid navigation ID', () => {
        const onRuntimeError = vi.fn();
        const onSdkManifest = vi.fn();
        const navigationId = '11111111-1111-4111-8111-111111111111';
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef: {
                    current: {
                        contentWindow: window,
                    } as unknown as HTMLIFrameElement,
                },
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onRuntimeError,
                onSdkManifest,
            }),
        );
        const data = {
            type: 'lightdash:sdk:runtime-error',
            navigationId,
            error: 'private',
        };
        window.dispatchEvent(
            new MessageEvent('message', { data, source: null, origin: 'null' }),
        );
        window.dispatchEvent(
            new MessageEvent('message', {
                data,
                source: window,
                origin: 'https://foreign.example',
            }),
        );
        dispatchFetchMessage({ ...data, navigationId: 'invalid' });
        expect(onRuntimeError).not.toHaveBeenCalled();
        dispatchFetchMessage(data);
        expect(onRuntimeError).toHaveBeenCalledExactlyOnceWith(navigationId);
        dispatchFetchMessage({
            type: 'lightdash:sdk:manifest',
            sdkVersion: '1',
            features: [],
            navigationId,
        });
        expect(onSdkManifest).toHaveBeenCalledWith({
            sdkVersion: '1',
            features: [],
            fixes: [],
            navigationId,
        });
    });

    it('preserves valid fixes and normalizes missing or malformed fix reports', () => {
        const onSdkManifest = vi.fn();
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onSdkManifest,
            }),
        );

        dispatchFetchMessage({
            type: 'lightdash:sdk:manifest',
            sdkVersion: '2.0.0',
            features: ['query'],
        });
        dispatchFetchMessage({
            type: 'lightdash:sdk:manifest',
            sdkVersion: '2.0.0',
            features: ['query'],
            fixes: ['valid-fix', 1],
        });
        dispatchFetchMessage({
            type: 'lightdash:sdk:manifest',
            sdkVersion: '2.0.0',
            features: ['query'],
            fixes: ['valid-fix'],
        });

        expect(onSdkManifest).toHaveBeenNthCalledWith(1, {
            sdkVersion: '2.0.0',
            features: ['query'],
            fixes: [],
        });
        expect(onSdkManifest).toHaveBeenNthCalledWith(2, {
            sdkVersion: '2.0.0',
            features: ['query'],
            fixes: [],
        });
        expect(onSdkManifest).toHaveBeenNthCalledWith(3, {
            sdkVersion: '2.0.0',
            features: ['query'],
            fixes: ['valid-fix'],
        });
    });

    it('accepts render acknowledgements only from this iframe and an allowed origin', () => {
        const onVizRendered = vi.fn();
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef: {
                    current: {
                        contentWindow: window,
                    } as unknown as HTMLIFrameElement,
                },
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onVizRendered,
                vizRenderId: 'render-1',
            }),
        );
        const data = {
            type: 'lightdash:sdk:viz-rendered',
            renderId: 'render-1',
        };
        window.dispatchEvent(
            new MessageEvent('message', { data, source: null, origin: 'null' }),
        );
        window.dispatchEvent(
            new MessageEvent('message', {
                data,
                source: window,
                origin: 'https://other.example',
            }),
        );
        expect(onVizRendered).not.toHaveBeenCalled();
        dispatchFetchMessage({ ...data, renderId: 'stale-render' });
        expect(onVizRendered).not.toHaveBeenCalled();
        dispatchFetchMessage(data);
        expect(onVizRendered).toHaveBeenCalledExactlyOnceWith('render-1');
    });

    it('executes and polls an SDK metric query from a custom chart type (customer regression)', async () => {
        const events: QueryEvent[] = [];
        renderBridge((event) => events.push(event), PREVIEW_TOKEN, true);
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        postMetricQuery();
        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                {
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    result: {
                        queryUuid: QUERY_UUID,
                        metricQuery: METRIC_QUERY,
                    },
                },
                '*',
            ),
        );
        expect(fetch).toHaveBeenCalledWith(
            POST_PATH,
            expect.objectContaining({
                method: 'POST',
                body: JSON.stringify({ query: METRIC_QUERY }),
            }),
        );

        const results = {
            queryUuid: QUERY_UUID,
            status: 'ready',
            rows: [{ orders_total_revenue: 42 }],
            totalResults: 1,
        };
        mockFetchOk({ status: 'ok', results });
        pollQueryResult();
        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                {
                    type: 'lightdash:sdk:fetch-response',
                    id: GET_ID,
                    result: results,
                },
                '*',
            ),
        );
        expect(fetch).toHaveBeenLastCalledWith(
            `/api/v2/projects/${PROJECT_UUID}/query/${QUERY_UUID}`,
            expect.objectContaining({ method: 'GET' }),
        );
        expect(events.map((event) => event.status)).toEqual([
            'pending',
            'running',
            'ready',
        ]);
        expect(events[2]).toMatchObject({
            id: POST_ID,
            queryUuid: QUERY_UUID,
            rowCount: 1,
        });
    });

    it('reports the cache time of a query served from cache', async () => {
        const events: QueryEvent[] = [];
        renderBridge((event) => events.push(event));
        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: QUERY_UUID,
                metricQuery: METRIC_QUERY,
                cacheMetadata: {
                    cacheHit: true,
                    cacheUpdatedTime: '2026-12-08T09:00:00.000Z',
                },
            },
        });
        postMetricQuery();

        await vi.waitFor(() =>
            expect(events.map((event) => event.status)).toContain('running'),
        );
        expect(
            events.find((event) => event.status === 'running'),
        ).toMatchObject({ cacheUpdatedTime: '2026-12-08T09:00:00.000Z' });
    });

    it('reports no cache time for a query that ran fresh', async () => {
        const events: QueryEvent[] = [];
        renderBridge((event) => events.push(event));
        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: QUERY_UUID,
                metricQuery: METRIC_QUERY,
                cacheMetadata: { cacheHit: false },
            },
        });
        postMetricQuery();

        await vi.waitFor(() =>
            expect(events.map((event) => event.status)).toContain('running'),
        );
        expect(
            events.find((event) => event.status === 'running'),
        ).toMatchObject({ cacheUpdatedTime: null });
    });

    it('keeps dashboard filters, refresh, and embed authentication on custom chart queries', async () => {
        mockUseEmbed.mockReturnValueOnce({
            embedToken: 'embed-jwt',
            projectUuid: PROJECT_UUID,
        });
        const dashboardFilters: DashboardFilters = {
            dimensions: [
                {
                    id: 'dash-filter-1',
                    target: { fieldId: 'orders_status', tableName: 'orders' },
                    operator: FilterOperator.EQUALS,
                    values: ['completed'],
                    label: undefined,
                },
            ],
            metrics: [],
            tableCalculations: [],
        };
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef: {
                    current: {
                        contentWindow: window,
                    } as unknown as HTMLIFrameElement,
                },
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                dashboardFilters,
                invalidateCache: true,
                dataAppVizMode: true,
            }),
        );
        mockFetchOk({ status: 'ok', results: { queryUuid: QUERY_UUID } });
        postMetricQuery();
        await vi.waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                POST_PATH,
                expect.objectContaining({
                    headers: expect.objectContaining({
                        [JWT_HEADER_NAME]: 'embed-jwt',
                        [LightdashAppUuidHeader]: APP_UUID,
                        [LightdashAppPreviewTokenHeader]: PREVIEW_TOKEN,
                    }),
                    body: JSON.stringify({
                        query: METRIC_QUERY,
                        dashboardFilters,
                        invalidateCache: true,
                    }),
                }),
            ),
        );
        mockFetchOk({ status: 'ok', results: { status: 'ready' } });
        pollQueryResult();
        await vi.waitFor(() =>
            expect(fetch).toHaveBeenLastCalledWith(
                `/api/v2/projects/${PROJECT_UUID}/query/${QUERY_UUID}`,
                expect.objectContaining({
                    headers: expect.objectContaining({
                        [JWT_HEADER_NAME]: 'embed-jwt',
                    }),
                }),
            ),
        );
    });

    it.each([false, true])(
        'blocks non-allowlisted query routes (viz mode: %s)',
        async (dataAppVizMode) => {
            renderBridge(() => undefined, PREVIEW_TOKEN, dataAppVizMode);
            const postMessageSpy = vi.spyOn(window, 'postMessage');
            const path = `/api/v2/projects/${PROJECT_UUID}/query/not-allowed`;
            dispatchFetchMessage({
                type: 'lightdash:sdk:fetch',
                id: POST_ID,
                method: 'POST',
                path,
                body: { query: METRIC_QUERY },
            });
            await vi.waitFor(() =>
                expect(postMessageSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        type: 'lightdash:sdk:fetch-response',
                        id: POST_ID,
                        error: `Blocked: POST ${path}`,
                    }),
                    '*',
                ),
            );
            expect(fetch).not.toHaveBeenCalled();
        },
    );

    it('re-keys ready events to the POST request id (regression: id mismatch left MinimalApp stuck on the indicator)', async () => {
        const events: QueryEvent[] = [];
        renderBridge((e) => events.push(e));

        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        postMetricQuery();
        await vi.waitFor(() =>
            expect(events.map((e) => e.status)).toEqual(['pending', 'running']),
        );

        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: QUERY_UUID,
                status: 'ready',
                totalResults: 42,
                metadata: {
                    performance: { initialQueryExecutionMs: 17 },
                },
            },
        });
        pollQueryResult();
        await vi.waitFor(() => expect(events).toHaveLength(3));

        expect(events[0]).toMatchObject({
            id: POST_ID,
            status: 'pending',
            queryUuid: null,
        });
        expect(events[1]).toMatchObject({
            id: POST_ID,
            status: 'running',
            queryUuid: QUERY_UUID,
        });
        // Previously emitted with id=GET_ID, so consumers tracking lifecycle
        // by event.id (e.g., MinimalApp's activeQueryIds set) never matched
        // the pending entry and the set never drained to zero.
        expect(events[2]).toMatchObject({
            id: POST_ID,
            status: 'ready',
            queryUuid: QUERY_UUID,
            rowCount: 42,
        });
    });

    it('drains both POST ids when two POSTs resolve to the same queryUuid', async () => {
        // Regression: when the backend's results-cache dedupe returns the
        // SAME queryUuid for two different metric-query POSTs (e.g. two
        // components firing identical queries), the second POST's mapping
        // write overwrote the first's, so the first POST's pending/running
        // entry never reached a terminal status. MinimalApp's in-flight set
        // never drained, isReady stayed false, and the screenshot indicator
        // never mounted even though every fetch had completed.
        const events: QueryEvent[] = [];
        renderBridge((e) => events.push(e));

        const POST_ID_B = '44444444-4444-4444-4444-444444444444';

        // POST A resolves first.
        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        postMetricQuery();
        await vi.waitFor(() =>
            expect(
                events.some((e) => e.id === POST_ID && e.status === 'running'),
            ).toBe(true),
        );

        // POST B — a second component's identical query — resolves to the
        // SAME queryUuid (the backend's results-cache dedupe).
        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: POST_ID_B,
            method: 'POST',
            path: POST_PATH,
            body: { query: METRIC_QUERY },
        });
        await vi.waitFor(() =>
            expect(
                events.some(
                    (e) => e.id === POST_ID_B && e.status === 'running',
                ),
            ).toBe(true),
        );

        // A single terminal GET poll for the shared queryUuid.
        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: QUERY_UUID,
                status: 'ready',
                totalResults: 10,
                metadata: { performance: { initialQueryExecutionMs: 5 } },
            },
        });
        pollQueryResult();

        // Every id that ever entered pending/running must reach a terminal
        // ready/error status. Wrapping the assertion itself in vi.waitFor
        // lets it retry until either both ids drain (fixed) or it times out
        // (bug: POST A's id is never emitted as terminal).
        await vi.waitFor(
            () => {
                const terminalIds = new Set(
                    events
                        .filter(
                            (e) => e.status === 'ready' || e.status === 'error',
                        )
                        .map((e) => e.id),
                );
                const initiatedIds = new Set(
                    events
                        .filter(
                            (e) =>
                                e.status === 'pending' ||
                                e.status === 'running',
                        )
                        .map((e) => e.id),
                );
                initiatedIds.forEach((id) => expect(terminalIds).toContain(id));
            },
            { timeout: 500 },
        );
    });

    it('attaches the app UUID header to metric-query requests for warehouse attribution', async () => {
        const previewToken = 'signed-preview-token';
        renderBridge(() => undefined, previewToken);

        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        postMetricQuery();

        await vi.waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                POST_PATH,
                expect.objectContaining({ method: 'POST' }),
            ),
        );

        const [, init] = (fetch as Mock).mock.calls[0];
        expect(init.headers).toMatchObject({
            [LightdashAppPreviewTokenHeader]: previewToken,
            [LightdashAppUuidHeader]: APP_UUID,
        });
        // App attribution rides on the header, not the request body.
        expect(JSON.parse(init.body)).toEqual({ query: METRIC_QUERY });
    });

    it('re-keys terminal error events to the POST request id', async () => {
        const events: QueryEvent[] = [];
        renderBridge((e) => events.push(e));

        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        postMetricQuery();
        await vi.waitFor(() => expect(events).toHaveLength(2));

        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: QUERY_UUID,
                status: 'error',
                error: 'Warehouse timeout',
            },
        });
        pollQueryResult();
        await vi.waitFor(() => expect(events).toHaveLength(3));

        expect(events[2]).toMatchObject({
            id: POST_ID,
            status: 'error',
            queryUuid: QUERY_UUID,
            error: 'Warehouse timeout',
        });
    });

    it('emits a terminal error event when the metric-query POST returns a non-ok payload', async () => {
        // Without this, the pending event's id stays in MinimalApp's in-flight
        // set forever, isReady never flips true, and the screenshot indicator
        // never mounts — so the headless browser hits the 60s timeout.
        const events: QueryEvent[] = [];
        renderBridge((e) => events.push(e));

        mockFetchNonOk({
            status: 'error',
            error: { message: 'Internal server error' },
        });
        postMetricQuery();

        await vi.waitFor(() => expect(events).toHaveLength(2));
        expect(events[0]).toMatchObject({ id: POST_ID, status: 'pending' });
        expect(events[1]).toMatchObject({
            id: POST_ID,
            status: 'error',
            queryUuid: null,
            error: 'Internal server error',
        });
    });

    it('tells the host when a query is refused because a newer app version is ready', async () => {
        const events: QueryEvent[] = [];
        const onNewerVersion = vi.fn();
        renderBridge(
            (e) => events.push(e),
            PREVIEW_TOKEN,
            false,
            onNewerVersion,
        );

        mockFetchNonOk(
            {
                status: 'error',
                error: {
                    message: 'This data app has a newer version.',
                    data: { code: 'data_app_newer_version' },
                },
            },
            403,
        );
        postMetricQuery();

        await vi.waitFor(() => expect(events).toHaveLength(2));
        expect(onNewerVersion).toHaveBeenCalledTimes(1);
        expect(events[1]).toMatchObject({ id: POST_ID, status: 'error' });
    });

    it('does not report a newer version for other refused queries', async () => {
        const events: QueryEvent[] = [];
        const onNewerVersion = vi.fn();
        renderBridge(
            (e) => events.push(e),
            PREVIEW_TOKEN,
            false,
            onNewerVersion,
        );

        mockFetchNonOk(
            { status: 'error', error: { message: 'Forbidden', data: {} } },
            403,
        );
        postMetricQuery();

        await vi.waitFor(() => expect(events).toHaveLength(2));
        expect(onNewerVersion).not.toHaveBeenCalled();
    });

    it('emits a terminal error event when the metric-query POST fetch throws', async () => {
        const events: QueryEvent[] = [];
        renderBridge((e) => events.push(e));

        mockFetchReject(new Error('Network unreachable'));
        postMetricQuery();

        await vi.waitFor(() => expect(events).toHaveLength(2));
        expect(events[0]).toMatchObject({ id: POST_ID, status: 'pending' });
        expect(events[1]).toMatchObject({
            id: POST_ID,
            status: 'error',
            queryUuid: null,
            error: 'Network unreachable',
        });
    });

    it('MinimalApp-style in-flight set drains to zero when the POST fails', async () => {
        // The bug this guards: a failed POST left its pending id stuck in the
        // set, blocking the screenshot indicator from ever mounting on any
        // run where a query errored. Mirrors the success-path drain test
        // below.
        const activeIds = new Set<string>();
        renderBridge((event) => {
            const inFlight =
                event.status === 'pending' || event.status === 'running';
            if (inFlight) activeIds.add(event.id);
            else activeIds.delete(event.id);
        });

        mockFetchReject(new Error('boom'));
        postMetricQuery();

        await vi.waitFor(() => expect(activeIds.size).toBe(0));
    });

    it('MinimalApp-style in-flight set drains to zero after a query completes', async () => {
        // Models MinimalApp's handleQueryEvent: pending/running add the
        // event id to a set, ready/error remove it. With the original bug,
        // the set never drained because the ready event carried the GET id
        // (not the POST id that was added), so isReady stayed false and
        // the screenshot indicator never mounted.
        const activeIds = new Set<string>();
        renderBridge((event) => {
            const inFlight =
                event.status === 'pending' || event.status === 'running';
            if (inFlight) activeIds.add(event.id);
            else activeIds.delete(event.id);
        });

        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        postMetricQuery();
        await vi.waitFor(() => expect(activeIds.size).toBe(1));

        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: QUERY_UUID,
                status: 'ready',
                totalResults: 0,
                metadata: { performance: { initialQueryExecutionMs: 1 } },
            },
        });
        pollQueryResult();
        await vi.waitFor(() => expect(activeIds.size).toBe(0));
    });

    it('allows SDK underlying-data queries through the bridge', async () => {
        renderBridge(() => undefined);

        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });

        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: POST_ID,
            method: 'POST',
            path: UNDERLYING_DATA_PATH,
            body: {
                underlyingDataSourceQueryUuid: QUERY_UUID,
                underlyingDataItemId: 'orders_total_revenue',
                filters: {},
            },
        });

        await vi.waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                UNDERLYING_DATA_PATH,
                expect.objectContaining({ method: 'POST' }),
            ),
        );
    });

    describe('space-charts virtual route', () => {
        const SPACE_CHARTS_PATH = '/__sdk/space-charts';
        const postSpaceCharts = (body: unknown) =>
            dispatchFetchMessage({
                type: 'lightdash:sdk:fetch',
                id: POST_ID,
                method: 'POST',
                path: SPACE_CHARTS_PATH,
                body,
            });
        // The space-charts handler checks `res.ok` (unlike the SDK fetch
        // pipeline, which reads the envelope's `status`).
        const mockSpacesFetchOk = (json: Record<string, unknown>) =>
            (fetch as Mock).mockResolvedValueOnce({
                ok: true,
                json: async () => json,
                status: 200,
            } as Response);

        it('resolves a slug and answers only the trimmed chart list', async () => {
            renderBridge(() => undefined);
            const postMessageSpy = vi.spyOn(window, 'postMessage');

            mockSpacesFetchOk({
                status: 'ok',
                results: [{ uuid: 'space-1', slug: 'sales', access: ['x'] }],
            });
            mockSpacesFetchOk({
                status: 'ok',
                results: {
                    uuid: 'space-1',
                    name: 'Sales',
                    slug: 'sales',
                    access: [{ userUuid: 'secret' }],
                    queries: [
                        {
                            uuid: 'chart-1',
                            name: 'Revenue',
                            description: null,
                            chartKind: 'line',
                            slug: 'revenue',
                            updatedAt: '2026-10-29T00:00:00.000Z',
                            updatedByUser: { userUuid: 'secret' },
                        },
                    ],
                },
            });

            postSpaceCharts({ space: 'sales' });

            await vi.waitFor(() =>
                expect(postMessageSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        type: 'lightdash:sdk:fetch-response',
                        id: POST_ID,
                        result: {
                            space: {
                                uuid: 'space-1',
                                name: 'Sales',
                                slug: 'sales',
                            },
                            charts: [
                                {
                                    uuid: 'chart-1',
                                    name: 'Revenue',
                                    description: null,
                                    chartKind: 'line',
                                    slug: 'revenue',
                                    updatedAt: '2026-10-29T00:00:00.000Z',
                                },
                            ],
                        },
                    }),
                    '*',
                ),
            );
            expect(fetch).toHaveBeenCalledWith(
                `/api/v1/projects/${PROJECT_UUID}/spaces`,
                expect.objectContaining({ method: 'GET' }),
            );
            expect(fetch).toHaveBeenCalledWith(
                `/api/v1/projects/${PROJECT_UUID}/spaces/space-1`,
                expect.objectContaining({ method: 'GET' }),
            );
        });

        it('answers uniformly empty for an unknown or inaccessible space', async () => {
            renderBridge(() => undefined);
            const postMessageSpy = vi.spyOn(window, 'postMessage');

            mockSpacesFetchOk({ status: 'ok', results: [] });
            postSpaceCharts({ space: 'not-mine' });

            await vi.waitFor(() =>
                expect(postMessageSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        type: 'lightdash:sdk:fetch-response',
                        id: POST_ID,
                        result: { space: null, charts: [] },
                    }),
                    '*',
                ),
            );
            // Only the (viewer-scoped) list was consulted; no probe fetch.
            expect(fetch).toHaveBeenCalledTimes(1);
        });

        it('rejects a malformed request without fetching', async () => {
            renderBridge(() => undefined);
            const postMessageSpy = vi.spyOn(window, 'postMessage');

            postSpaceCharts({ space: '  ' });

            await vi.waitFor(() =>
                expect(postMessageSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        type: 'lightdash:sdk:fetch-response',
                        id: POST_ID,
                        error: 'Invalid space-charts request.',
                    }),
                    '*',
                ),
            );
            expect(fetch).not.toHaveBeenCalled();
        });
    });

    it.each([false, true])(
        'blocks SDK routes aimed at a different project (viz mode: %s)',
        async (dataAppVizMode) => {
            renderBridge(() => undefined, PREVIEW_TOKEN, dataAppVizMode);
            const postMessageSpy = vi.spyOn(window, 'postMessage');

            dispatchFetchMessage({
                type: 'lightdash:sdk:fetch',
                id: POST_ID,
                method: 'POST',
                path: '/api/v2/projects/other-project/query/metric-query',
                body: { query: METRIC_QUERY },
            });

            await vi.waitFor(() =>
                expect(postMessageSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        type: 'lightdash:sdk:fetch-response',
                        id: POST_ID,
                        error: expect.stringContaining(
                            'request targets project other-project',
                        ),
                    }),
                    '*',
                ),
            );
            expect(fetch).not.toHaveBeenCalled();
        },
    );

    it('allows SDK download scheduling and job polling through the bridge', async () => {
        renderBridge(() => undefined);

        mockFetchOk({
            status: 'ok',
            results: { jobId: 'job-uuid' },
        });

        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: POST_ID,
            method: 'POST',
            path: SCHEDULE_DOWNLOAD_PATH,
            body: {
                type: 'csv',
                onlyRaw: false,
                attachmentDownloadName: 'orders-export',
            },
        });

        await vi.waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                SCHEDULE_DOWNLOAD_PATH,
                expect.objectContaining({ method: 'POST' }),
            ),
        );

        // The final fileUrl fetch happens inside the sandboxed iframe with no
        // session cookies, so the bridge must ask for a SIGNED download URL.
        const [, scheduleInit] = (fetch as Mock).mock.calls[0];
        expect(scheduleInit.headers).toMatchObject({
            [LightdashSignedDownloadHeader]: 'true',
        });

        mockFetchOk({
            status: 'ok',
            results: {
                status: 'completed',
                details: { fileUrl: '/api/v1/projects/project-uuid/csv/file' },
            },
        });

        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: GET_ID,
            method: 'GET',
            path: JOB_STATUS_PATH,
        });

        await vi.waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                JOB_STATUS_PATH,
                expect.objectContaining({ method: 'GET' }),
            ),
        );

        // Job-status polling rides the bridge with real credentials — no
        // signed-download request there.
        const [, pollInit] = (fetch as Mock).mock.calls[1];
        expect(pollInit.headers).not.toHaveProperty(
            LightdashSignedDownloadHeader,
        );
    });
});

describe('lineage message routing', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it('routes lightdash:lineage:selected to onLineageSelected with the queryUuid', () => {
        const onLineageSelected = vi.fn();
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onLineageSelected,
            }),
        );

        dispatchFetchMessage({
            type: 'lightdash:lineage:selected',
            queryUuid: 'q-9',
        });

        expect(onLineageSelected).toHaveBeenCalledWith({ queryUuid: 'q-9' });
    });

    it('routes lightdash:lineage:available to onLineageAvailable when it carries a stamp count', () => {
        const onLineageAvailable = vi.fn();
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onLineageAvailable,
            }),
        );

        dispatchFetchMessage({
            type: 'lightdash:lineage:available',
            stampCount: 3,
        });

        expect(onLineageAvailable).toHaveBeenCalled();
    });

    it('ignores lineage:available without a stamp count (legacy SDKs announced with zero stamps)', () => {
        const onLineageAvailable = vi.fn();
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onLineageAvailable,
            }),
        );

        dispatchFetchMessage({
            type: 'lightdash:lineage:available',
        });

        expect(onLineageAvailable).not.toHaveBeenCalled();
    });

    it('ignores lineage:available with a zero or malformed stamp count', () => {
        const onLineageAvailable = vi.fn();
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onLineageAvailable,
            }),
        );

        dispatchFetchMessage({
            type: 'lightdash:lineage:available',
            stampCount: 0,
        });
        dispatchFetchMessage({
            type: 'lightdash:lineage:available',
            stampCount: 'lots',
        });

        expect(onLineageAvailable).not.toHaveBeenCalled();
    });
});

describe('capture hotkey forwarding', () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    const message = { type: APP_SDK_CAPTURE_HOTKEY_MESSAGE };

    const renderWithHandler = (onCaptureHotkey: (() => void) | undefined) => {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onCaptureHotkey,
            }),
        );
    };

    it('calls onCaptureHotkey each time the preview forwards the hotkey', () => {
        const onCaptureHotkey = vi.fn();
        renderWithHandler(onCaptureHotkey);

        dispatchFetchMessage(message);
        expect(onCaptureHotkey).toHaveBeenCalledTimes(1);
        dispatchFetchMessage(message);
        expect(onCaptureHotkey).toHaveBeenCalledTimes(2);
    });

    it('ignores the message from a window that is not the preview', () => {
        const onCaptureHotkey = vi.fn();
        renderWithHandler(onCaptureHotkey);

        window.dispatchEvent(
            new MessageEvent('message', {
                data: message,
                source: null,
                origin: 'null',
            }),
        );
        expect(onCaptureHotkey).not.toHaveBeenCalled();
    });

    it('ignores the message from another origin', () => {
        const onCaptureHotkey = vi.fn();
        renderWithHandler(onCaptureHotkey);

        window.dispatchEvent(
            new MessageEvent('message', {
                data: message,
                source: window,
                origin: 'https://foreign.example',
            }),
        );
        expect(onCaptureHotkey).not.toHaveBeenCalled();
    });

    it('does not treat other app messages as the hotkey', () => {
        const onCaptureHotkey = vi.fn();
        renderWithHandler(onCaptureHotkey);

        dispatchFetchMessage({ type: 'lightdash:sdk:theme-request' });
        dispatchFetchMessage({ type: 'lightdash:inspect:available' });
        expect(onCaptureHotkey).not.toHaveBeenCalled();
    });

    it('drops the message when the host offers no capture', () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        const postSpy = vi.spyOn(window, 'postMessage');
        renderWithHandler(undefined);
        postSpy.mockClear();

        dispatchFetchMessage(message);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(postSpy).not.toHaveBeenCalled();
        postSpy.mockRestore();
        vi.unstubAllGlobals();
    });
});

describe('url-state-change routing', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    function renderUrlStateBridge(onUrlStateChange?: Mock) {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onUrlStateChange,
            }),
        );
    }

    const readyMessage = (onUrlStateChange?: Mock, linkPageUrl?: string) => {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        const { result } = renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onUrlStateChange,
                linkPageUrl,
            }),
        );
        const postSpy = vi.spyOn(window, 'postMessage');
        postSpy.mockClear();
        result.current.handleIframeLoad();
        return postSpy.mock.calls
            .map(([message]) => message as Record<string, unknown>)
            .find((message) => message.type === 'lightdash:sdk:ready')!;
    };

    it('tells the app its page address where the page URL is the app link', () => {
        window.history.replaceState(
            null,
            '',
            '/projects/p/apps/a?state=%7B%7D',
        );
        expect(readyMessage(vi.fn()).pageUrl).toBe(
            `${window.location.origin}/projects/p/apps/a`,
        );
    });

    it('points links at the pinned version when the page shows an older one', () => {
        const pinned = `${window.location.origin}/projects/p/apps/a/versions/3/view`;
        expect(readyMessage(vi.fn(), pinned).pageUrl).toBe(pinned);
    });

    it('gives no page address where the page URL is not synced (tiles)', () => {
        expect(readyMessage()).not.toHaveProperty('pageUrl');
    });

    it('gives no page address inside an embed', () => {
        mockUseEmbed.mockReturnValueOnce({
            embedToken: 'jwt',
            projectUuid: PROJECT_UUID,
        });
        expect(readyMessage(vi.fn())).not.toHaveProperty('pageUrl');
    });

    it('forwards a valid state map to onUrlStateChange', () => {
        const onUrlStateChange = vi.fn();
        renderUrlStateBridge(onUrlStateChange);

        dispatchFetchMessage({
            type: 'lightdash:sdk:url-state-change',
            state: { period: 'last_month', globalFilters: [] },
        });

        expect(onUrlStateChange).toHaveBeenCalledWith({
            period: 'last_month',
            globalFilters: [],
        });
    });

    it('drops non-object state payloads', () => {
        const onUrlStateChange = vi.fn();
        renderUrlStateBridge(onUrlStateChange);

        for (const state of [null, undefined, 'str', 42, ['a']]) {
            dispatchFetchMessage({
                type: 'lightdash:sdk:url-state-change',
                state,
            });
        }

        expect(onUrlStateChange).not.toHaveBeenCalled();
    });

    it('drops state maps over the serialized size cap', () => {
        const onUrlStateChange = vi.fn();
        renderUrlStateBridge(onUrlStateChange);

        dispatchFetchMessage({
            type: 'lightdash:sdk:url-state-change',
            state: { big: 'x'.repeat(5000) },
        });

        expect(onUrlStateChange).not.toHaveBeenCalled();
    });
});

describe('app-event routing', () => {
    const dispatchEmbedEvent = vi.fn();

    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        mockUseEmbed.mockReturnValue({
            embedToken: 'embed-jwt',
            projectUuid: PROJECT_UUID,
            dispatchEmbedEvent,
        } as ReturnType<typeof mockUseEmbed>);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        dispatchEmbedEvent.mockReset();
        mockUseEmbed.mockReturnValue({
            embedToken: undefined,
            projectUuid: undefined,
        });
    });

    function renderAppEventBridge() {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
            }),
        );
    }

    it('relays a valid event under the fixed appEvent type', () => {
        renderAppEventBridge();

        dispatchFetchMessage({
            type: 'lightdash:sdk:app-event',
            name: 'import-confirmed',
            payload: { planId: 'p1' },
        });

        expect(dispatchEmbedEvent).toHaveBeenCalledWith('appEvent', {
            name: 'import-confirmed',
            payload: { planId: 'p1' },
        });
    });

    it('relays a missing payload as null', () => {
        renderAppEventBridge();

        dispatchFetchMessage({ type: 'lightdash:sdk:app-event', name: 'done' });

        expect(dispatchEmbedEvent).toHaveBeenCalledWith('appEvent', {
            name: 'done',
            payload: null,
        });
    });

    it('drops events with an invalid name', () => {
        renderAppEventBridge();

        for (const name of [undefined, 42, '', '   ', 'x'.repeat(101)]) {
            dispatchFetchMessage({ type: 'lightdash:sdk:app-event', name });
        }

        expect(dispatchEmbedEvent).not.toHaveBeenCalled();
    });

    it('drops payloads over the serialized size cap', () => {
        renderAppEventBridge();

        dispatchFetchMessage({
            type: 'lightdash:sdk:app-event',
            name: 'big',
            payload: { blob: 'x'.repeat(64 * 1024) },
        });

        expect(dispatchEmbedEvent).not.toHaveBeenCalled();
    });

    it('counts the cap in UTF-8 bytes, not characters', () => {
        renderAppEventBridge();

        dispatchFetchMessage({
            type: 'lightdash:sdk:app-event',
            name: 'unicode',
            payload: '界'.repeat(30000),
        });

        expect(dispatchEmbedEvent).not.toHaveBeenCalled();
    });

    it('relays the JSON form, dropping binary data the size check cannot see', () => {
        renderAppEventBridge();

        dispatchFetchMessage({
            type: 'lightdash:sdk:app-event',
            name: 'binary',
            payload: { blob: new ArrayBuffer(1024 * 1024), keep: 1 },
        });

        expect(dispatchEmbedEvent).toHaveBeenCalledWith('appEvent', {
            name: 'binary',
            payload: { blob: {}, keep: 1 },
        });
    });

    it('does not relay outside an embed', () => {
        mockUseEmbed.mockReturnValue({
            embedToken: undefined,
            projectUuid: undefined,
            dispatchEmbedEvent,
        } as ReturnType<typeof mockUseEmbed>);
        renderAppEventBridge();

        dispatchFetchMessage({
            type: 'lightdash:sdk:app-event',
            name: 'import-confirmed',
        });

        expect(dispatchEmbedEvent).not.toHaveBeenCalled();
    });
});

describe('chart-query routing', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    const CHART_UUID = 'chart-uuid';
    const CHART_PATH = `/api/v2/projects/${PROJECT_UUID}/query/chart`;
    const CHART_POST_ID = '33333333-3333-3333-3333-333333333333';
    const CHART_QUERY_UUID = 'q-1';

    it('emits a running QueryEvent (no pending) when a /query/chart POST succeeds', async () => {
        const events: QueryEvent[] = [];
        renderBridge((e) => events.push(e));

        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: CHART_QUERY_UUID,
                metricQuery: {
                    exploreName: 'orders',
                    dimensions: [],
                    metrics: [],
                    filters: {},
                    sorts: [],
                    tableCalculations: [],
                    additionalMetrics: [],
                    limit: 100,
                },
            },
        });

        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: CHART_POST_ID,
            method: 'POST',
            path: CHART_PATH,
            body: { chartUuid: CHART_UUID },
        });

        await vi.waitFor(() => expect(events).toHaveLength(1));

        expect(events[0]).toMatchObject({
            id: CHART_POST_ID,
            status: 'running',
            queryUuid: CHART_QUERY_UUID,
            exploreName: 'orders',
        });
    });

    it.each([false, true])(
        'stamps dashboardFilters onto /query/chart POST bodies (viz mode: %s)',
        async (dataAppVizMode) => {
            const dashboardFilters: DashboardFilters = {
                dimensions: [
                    {
                        id: 'dash-filter-1',
                        target: {
                            fieldId: 'orders_status',
                            tableName: 'orders',
                        },
                        operator: FilterOperator.EQUALS,
                        values: ['completed'],
                        label: undefined,
                    },
                ],
                metrics: [],
                tableCalculations: [],
            };
            const iframeRef = {
                current: {
                    contentWindow: window,
                } as unknown as HTMLIFrameElement,
            } as RefObject<HTMLIFrameElement | null>;
            renderHook(() =>
                useAppSdkBridge({
                    colorScheme: 'light',
                    iframeRef,
                    expectedPreviewOrigin: window.location.origin,
                    projectUuid: PROJECT_UUID,
                    appUuid: APP_UUID,
                    previewToken: PREVIEW_TOKEN,
                    dashboardFilters,
                    dataAppVizMode,
                }),
            );

            mockFetchOk({
                status: 'ok',
                results: { queryUuid: CHART_QUERY_UUID, metricQuery: {} },
            });

            dispatchFetchMessage({
                type: 'lightdash:sdk:fetch',
                id: CHART_POST_ID,
                method: 'POST',
                path: CHART_PATH,
                body: { chartUuid: CHART_UUID },
            });

            await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
            const [, init] = vi.mocked(fetch).mock.calls[0];
            const sentBody = JSON.parse(String(init?.body));
            expect(sentBody.chartUuid).toBe(CHART_UUID);
            expect(sentBody.dashboardFilters.dimensions).toHaveLength(1);
            expect(sentBody.dashboardFilters.dimensions[0]).toMatchObject({
                id: 'dash-filter-1',
                target: { fieldId: 'orders_status', tableName: 'orders' },
                operator: 'equals',
                values: ['completed'],
            });
        },
    );

    it('emits a terminal error QueryEvent when a /query/chart POST fails', async () => {
        const events: QueryEvent[] = [];
        renderBridge((e) => events.push(e));

        mockFetchNonOk({
            status: 'error',
            error: { message: 'Chart not found' },
        });

        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: CHART_POST_ID,
            method: 'POST',
            path: CHART_PATH,
            body: { chartUuid: CHART_UUID },
        });

        await vi.waitFor(() => expect(events).toHaveLength(1));

        expect(events[0]).toMatchObject({
            id: CHART_POST_ID,
            status: 'error',
            queryUuid: null,
            error: 'Chart not found',
        });
    });
});

describe('external-fetch branch', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
        mockUseEmbed.mockReturnValue({
            embedToken: undefined,
            projectUuid: undefined,
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    function postExternalFetch(payload: Record<string, unknown>) {
        dispatchFetchMessage({
            type: 'lightdash:sdk:external-fetch',
            id: POST_ID,
            ...payload,
        });
    }

    function renderBridgeExternal(
        onExternalRequestEvent: (event: ExternalRequestEvent) => void,
        chartContext?: { savedChartUuid: string; chartVersionUuid?: string },
    ) {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onExternalRequestEvent,
                chartContext,
            }),
        );
    }

    function captureResponses() {
        const responses: Array<Record<string, unknown>> = [];
        const spy = vi
            .spyOn(window, 'postMessage')
            .mockImplementation((msg: unknown) =>
                responses.push(msg as Record<string, unknown>),
            );
        return { responses, spy };
    }

    it('POSTs to the EE external-fetch endpoint with the app-supplied body only', async () => {
        renderBridge(() => undefined);
        mockFetchOk({
            status: 'ok',
            results: {
                status: 200,
                contentType: 'application/json',
                headers: {},
                body: { ok: true },
            },
        });

        postExternalFetch({
            alias: 'stripe',
            method: 'POST',
            path: '/v1/charges',
            query: { limit: '10' },
            body: { amount: 500 },
        });

        await vi.waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                `/api/v1/ee/projects/${PROJECT_UUID}/apps/${APP_UUID}/external-fetch`,
                expect.objectContaining({ method: 'POST' }),
            ),
        );
        const [, init] = (fetch as Mock).mock.calls[0];
        expect(JSON.parse(init.body)).toEqual({
            connectionAlias: 'stripe',
            method: 'POST',
            path: '/v1/charges',
            query: { limit: '10' },
            body: { amount: 500 },
        });
        // No app-supplied headers leak through.
        expect(Object.keys(init.headers)).toEqual(['Content-Type']);
    });

    it('stamps host chart context and ignores an iframe-supplied override', async () => {
        renderBridgeExternal(() => undefined, {
            savedChartUuid: 'host-chart-uuid',
            chartVersionUuid: 'host-version-uuid',
        });
        mockFetchOk({ status: 'ok', results: { status: 200 } });

        postExternalFetch({
            alias: 'stripe',
            path: '/v1/charges',
            chartContext: { savedChartUuid: 'other-chart-uuid' },
        });

        await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
        const [, init] = (fetch as Mock).mock.calls[0];
        expect(JSON.parse(init.body)).toMatchObject({
            chartContext: {
                savedChartUuid: 'host-chart-uuid',
                chartVersionUuid: 'host-version-uuid',
            },
        });
    });

    it('omits iframe chart context when the host has no saved chart', async () => {
        renderBridgeExternal(() => undefined);
        mockFetchOk({ status: 'ok', results: { status: 200 } });

        postExternalFetch({
            alias: 'stripe',
            path: '/v1/charges',
            chartContext: { savedChartUuid: 'other-chart-uuid' },
        });

        await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
        const [, init] = (fetch as Mock).mock.calls[0];
        expect(JSON.parse(init.body)).not.toHaveProperty('chartContext');
    });

    it('authenticates external fetches in embed mode with the embed JWT', async () => {
        mockUseEmbed.mockReturnValue({
            embedToken: 'embed-jwt',
            projectUuid: PROJECT_UUID,
        });
        renderBridge(() => undefined);
        mockFetchOk({
            status: 'ok',
            results: {
                status: 200,
                contentType: 'application/json',
                headers: {},
                body: { temperature: 18 },
            },
        });

        postExternalFetch({ alias: 'weather', path: '/today' });

        await vi.waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                `/api/v1/ee/projects/${PROJECT_UUID}/apps/${APP_UUID}/external-fetch`,
                expect.objectContaining({ method: 'POST' }),
            ),
        );
        const [, init] = (fetch as Mock).mock.calls[0];
        expect(init.headers).toEqual({
            'Content-Type': 'application/json',
            [JWT_HEADER_NAME]: 'embed-jwt',
        });
    });

    it('posts back the result on success', async () => {
        renderBridge(() => undefined);
        const { responses } = captureResponses();
        const result = {
            status: 200,
            contentType: 'application/json',
            headers: { 'retry-after': '2' },
            body: 1,
        };
        mockFetchOk({ status: 'ok', results: result });

        postExternalFetch({ alias: 'weather', path: '/today' });

        await vi.waitFor(() =>
            expect(
                responses.find(
                    (r) =>
                        r['type'] === 'lightdash:sdk:external-fetch-response',
                ),
            ).toMatchObject({ id: POST_ID, result }),
        );
    });

    it('posts back an error when the EE call fails', async () => {
        renderBridge(() => undefined);
        const { responses } = captureResponses();
        mockFetchNonOk({
            status: 'error',
            error: { message: 'Connection alias not found' },
        });

        postExternalFetch({ alias: 'nope', path: '/x' });

        await vi.waitFor(() =>
            expect(
                responses.find(
                    (r) =>
                        r['type'] === 'lightdash:sdk:external-fetch-response',
                ),
            ).toMatchObject({
                id: POST_ID,
                error: 'Connection alias not found',
            }),
        );
    });

    it('does not consult the ALLOWED_ROUTES allowlist (the EE path is not in it)', async () => {
        renderBridge(() => undefined);
        const { responses } = captureResponses();
        mockFetchOk({
            status: 'ok',
            results: {
                status: 200,
                contentType: 'application/json',
                body: null,
            },
        });

        // A GET external-fetch — would be "Blocked" if it went through
        // isAllowedRoute. It must succeed instead.
        postExternalFetch({ alias: 'weather', method: 'GET', path: '/today' });

        await vi.waitFor(() =>
            expect(
                responses.find(
                    (r) =>
                        r['type'] === 'lightdash:sdk:external-fetch-response',
                )?.['result'],
            ).toBeDefined(),
        );
    });

    it('emits pending then ready external-request events on success', async () => {
        const events: ExternalRequestEvent[] = [];
        renderBridgeExternal((e) => events.push(e));
        mockFetchOk({
            status: 'ok',
            results: {
                status: 200,
                contentType: 'application/json',
                body: { ok: true },
            },
        });

        postExternalFetch({
            alias: 'stripe',
            method: 'GET',
            path: '/v1/charges',
        });

        await vi.waitFor(() =>
            expect(events.map((e) => e.status)).toEqual(['pending', 'ready']),
        );
        expect(events[0]).toMatchObject({
            id: POST_ID,
            alias: 'stripe',
            method: 'GET',
            path: '/v1/charges',
            status: 'pending',
        });
        expect(events[1]).toMatchObject({
            id: POST_ID,
            status: 'ready',
            httpStatus: 200,
            contentType: 'application/json',
        });
        expect(events[1].responseBody).toEqual({ ok: true });
    });

    it('emits pending then error external-request events when the EE call fails', async () => {
        const events: ExternalRequestEvent[] = [];
        renderBridgeExternal((e) => events.push(e));
        mockFetchNonOk({
            status: 'error',
            error: { message: 'Connection alias not found' },
        });

        postExternalFetch({ alias: 'nope', method: 'GET', path: '/x' });

        await vi.waitFor(() =>
            expect(events.map((e) => e.status)).toEqual(['pending', 'error']),
        );
        expect(events[1]).toMatchObject({
            id: POST_ID,
            status: 'error',
            error: 'Connection alias not found',
        });
    });

    it('rejects external-fetch messages from a spoofed sender (wrong source AND wrong origin)', async () => {
        // Security invariant: the bridge guard checks BOTH event.source
        // (must match iframeRef.current.contentWindow) AND event.origin
        // (must match expectedPreviewOrigin or "null"). A message arriving
        // from a foreign window with a foreign origin — even with a
        // well-formed payload — must never trigger a fetch or post a
        // response.
        renderBridge(() => undefined);
        const { responses } = captureResponses();

        // Dispatch with source=null (not the iframe contentWindow) and a
        // foreign origin (not window.location.origin, not "null").
        const spoofedEvent = new MessageEvent('message', {
            data: {
                type: 'lightdash:sdk:external-fetch',
                id: POST_ID,
                alias: 'stripe',
                method: 'POST',
                path: '/v1/charges',
                body: { amount: 500 },
            },
            origin: 'https://evil.example.com',
            source: null,
        });
        window.dispatchEvent(spoofedEvent);

        // Give the (async) handler a chance to run — if it ran, it would
        // call fetch() and/or postMessage() before we reach this point.
        await vi.waitFor(() => expect(fetch).not.toHaveBeenCalled());
        expect(
            responses.find(
                (r) => r['type'] === 'lightdash:sdk:external-fetch-response',
            ),
        ).toBeUndefined();
    });
});

describe('data-app-viz-context push', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const dataAppVizContext: DataAppVizContext = {
        fieldMapping: { category: 'orders_status', value: 'orders_count' },
        fields: {
            orders_status: { label: 'Status', tableLabel: 'Orders' },
            orders_count: { label: 'Count', tableLabel: 'Orders' },
        },
        rows: [
            {
                orders_status: {
                    value: { raw: 'completed', formatted: 'Completed' },
                },
                orders_count: { value: { raw: 42, formatted: '42' } },
            },
        ],
        options: { showLegend: true, barColor: '#ff0000' },
        colorPalette: ['#7162FF', '#1A1B1E'],
        seriesColors: {},
        valueColors: {},
        pivotDetails: null,
        underlyingData: { enabled: false },
        drillDown: { enabled: false },
        pointMenu: { enabled: false },
        subtotals: { enabled: false, dimensions: [] },
    };

    function renderWithDataAppVizContext(ctx: DataAppVizContext | undefined) {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        return renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                dataAppVizContext: ctx,
            }),
        );
    }

    it('pushes the render context to the iframe when set', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        renderWithDataAppVizContext(dataAppVizContext);
        expect(postSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
                fieldMapping: dataAppVizContext.fieldMapping,
                rows: dataAppVizContext.rows,
                options: dataAppVizContext.options,
                colorPalette: dataAppVizContext.colorPalette,
                pivotDetails: null,
            }),
            '*',
        );
    });

    it('re-pushes the context when only the option values change', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        const { rerender } = renderHook(
            ({ ctx }: { ctx: DataAppVizContext }) =>
                useAppSdkBridge({
                    colorScheme: 'light',
                    iframeRef,
                    expectedPreviewOrigin: window.location.origin,
                    projectUuid: PROJECT_UUID,
                    appUuid: APP_UUID,
                    previewToken: PREVIEW_TOKEN,
                    dataAppVizContext: ctx,
                }),
            { initialProps: { ctx: dataAppVizContext } },
        );
        // Isolate the options-change push from the on-mount push.
        postSpy.mockClear();

        rerender({
            ctx: { ...dataAppVizContext, options: { showLegend: false } },
        });

        expect(postSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
                fieldMapping: dataAppVizContext.fieldMapping,
                rows: dataAppVizContext.rows,
                options: { showLegend: false },
            }),
            '*',
        );
    });

    it('re-pushes the context when only the color palette changes', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        const { rerender } = renderHook(
            ({ ctx }: { ctx: DataAppVizContext }) =>
                useAppSdkBridge({
                    colorScheme: 'light',
                    iframeRef,
                    expectedPreviewOrigin: window.location.origin,
                    projectUuid: PROJECT_UUID,
                    appUuid: APP_UUID,
                    previewToken: PREVIEW_TOKEN,
                    dataAppVizContext: ctx,
                }),
            { initialProps: { ctx: dataAppVizContext } },
        );
        postSpy.mockClear();

        rerender({
            ctx: { ...dataAppVizContext, colorPalette: ['#F2C94C'] },
        });

        expect(postSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
                fieldMapping: dataAppVizContext.fieldMapping,
                rows: dataAppVizContext.rows,
                options: dataAppVizContext.options,
                colorPalette: ['#F2C94C'],
            }),
            '*',
        );
    });

    it('re-pushes the context in response to the iframe handshake request', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        renderWithDataAppVizContext(dataAppVizContext);
        // Isolate the handshake push from the on-mount push.
        postSpy.mockClear();
        dispatchFetchMessage({ type: APP_SDK_VIZ_CONTEXT_REQUEST_MESSAGE });
        expect(postSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
                fieldMapping: dataAppVizContext.fieldMapping,
                rows: dataAppVizContext.rows,
            }),
            '*',
        );
    });

    it('does not push a render context for ordinary apps (no context)', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        renderWithDataAppVizContext(undefined);
        expect(postSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({
                type: APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
            }),
            '*',
        );
    });

    it('ignores a handshake request for ordinary apps (no context)', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        renderWithDataAppVizContext(undefined);
        postSpy.mockClear();
        dispatchFetchMessage({ type: APP_SDK_VIZ_CONTEXT_REQUEST_MESSAGE });
        expect(postSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({
                type: APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
            }),
            '*',
        );
    });
});

describe('delivery capture accumulator integration', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it('records a metric POST + ready poll as one ready manifest item whose captureKey ignores stamped fields', async () => {
        const deliveryCapture = createDeliveryCaptureAccumulator();
        const dashboardFilters: DashboardFilters = {
            dimensions: [],
            metrics: [],
            tableCalculations: [],
        };
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                dashboardFilters,
                invalidateCache: true,
                deliveryCapture,
                colorScheme: 'light',
            }),
        );

        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        postMetricQuery();
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: QUERY_UUID,
                status: 'ready',
                totalResults: 42,
                metadata: { performance: { initialQueryExecutionMs: 5 } },
            },
        });
        pollQueryResult();
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

        // fetch having been called doesn't mean the bridge has read the body
        // yet, so wait on the accumulator rather than on the fetch count.
        const manifest = await vi.waitFor(async () => {
            const current = await deliveryCapture.getManifest();
            expect(current.items[0]?.status).toBe('ready');
            return current;
        });
        expect(manifest.items).toHaveLength(1);
        expect(manifest.items[0]).toMatchObject({
            status: 'ready',
            exploreName: 'orders',
            rowCount: 42,
        });

        // dashboardFilters/invalidateCache are stamped onto the outgoing fetch
        // body but must never reach the captureKey hash — onInitiation is
        // given the pre-stamp body. A reference accumulator fed the same
        // unstamped body must hash to the identical captureKey.
        const reference = createDeliveryCaptureAccumulator();
        reference.onInitiation({
            requestId: 'reference',
            method: 'POST',
            path: POST_PATH,
            body: { query: METRIC_QUERY },
            label: null,
        });
        reference.onPostResponse('reference', { queryUuid: 'reference-uuid' });
        reference.onTerminal('reference-uuid', {
            status: 'ready',
            rowCount: 1,
        });
        const referenceManifest = await reference.getManifest();
        expect(manifest.items[0].captureKey).toBe(
            referenceManifest.items[0].captureKey,
        );
    });

    it('records a /query/chart POST, resolving exploreName/limit only from the response', async () => {
        const deliveryCapture = createDeliveryCaptureAccumulator();
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                deliveryCapture,
                colorScheme: 'light',
            }),
        );

        const chartPath = `/api/v2/projects/${PROJECT_UUID}/query/chart`;
        const chartQueryUuid = 'chart-query-uuid';
        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: chartQueryUuid,
                metricQuery: { exploreName: 'customers', limit: 50 },
            },
        });
        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: 'chart-post-id',
            method: 'POST',
            path: chartPath,
            body: { chartUuid: 'chart-uuid' },
        });
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

        mockFetchOk({
            status: 'ok',
            results: {
                queryUuid: chartQueryUuid,
                status: 'ready',
                totalResults: 12,
                metadata: { performance: { initialQueryExecutionMs: 3 } },
            },
        });
        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: 'chart-get-id',
            method: 'GET',
            path: `/api/v2/projects/${PROJECT_UUID}/query/${chartQueryUuid}`,
        });
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

        const manifest = await vi.waitFor(async () => {
            const current = await deliveryCapture.getManifest();
            expect(current.items[0]?.status).toBe('ready');
            return current;
        });
        expect(manifest.items).toHaveLength(1);
        expect(manifest.items[0]).toMatchObject({
            status: 'ready',
            exploreName: 'customers',
            rowCount: 12,
        });
    });

    it('stamps queryContextOverride onto the body alongside the existing invalidateCache stamp', async () => {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                invalidateCache: true,
                queryContextOverride: QueryExecutionContext.SCHEDULED_DELIVERY,
                colorScheme: 'light',
            }),
        );

        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        postMetricQuery();

        await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
        const [, init] = vi.mocked(fetch).mock.calls[0];
        const sentBody = JSON.parse(String(init?.body));
        expect(sentBody.invalidateCache).toBe(true);
        expect(sentBody.context).toBe(QueryExecutionContext.SCHEDULED_DELIVERY);
    });

    it('does not call deliveryCapture methods when no accumulator is provided', async () => {
        renderBridge(() => undefined);

        mockFetchOk({
            status: 'ok',
            results: { queryUuid: QUERY_UUID, metricQuery: METRIC_QUERY },
        });
        postMetricQuery();

        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
        const [, init] = vi.mocked(fetch).mock.calls[0];
        const sentBody = JSON.parse(String(init?.body));
        // No deliveryCapture/queryContextOverride passed — body is untouched.
        expect(sentBody).toEqual({ query: METRIC_QUERY });
    });
});

describe('color scheme push', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const iframeRef = {
        current: { contentWindow: window } as unknown as HTMLIFrameElement,
    } as RefObject<HTMLIFrameElement | null>;

    const renderWithColorScheme = (colorScheme: AppColorScheme) =>
        renderHook(
            ({ scheme }: { scheme: AppColorScheme }) =>
                useAppSdkBridge({
                    iframeRef,
                    expectedPreviewOrigin: window.location.origin,
                    projectUuid: PROJECT_UUID,
                    appUuid: APP_UUID,
                    previewToken: PREVIEW_TOKEN,
                    colorScheme: scheme,
                }),
            { initialProps: { scheme: colorScheme } },
        );

    it('pushes the host scheme to the iframe on mount', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        renderWithColorScheme('dark');
        expect(postSpy).toHaveBeenCalledWith(
            { type: APP_SDK_COLOR_SCHEME_MESSAGE, colorScheme: 'dark' },
            '*',
        );
    });

    it('re-pushes when the host toggles theme', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        const { rerender } = renderWithColorScheme('light');
        postSpy.mockClear();
        rerender({ scheme: 'dark' });
        expect(postSpy).toHaveBeenCalledWith(
            { type: APP_SDK_COLOR_SCHEME_MESSAGE, colorScheme: 'dark' },
            '*',
        );
    });

    it('re-sends the scheme on iframe load, after the ready signal', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        const { result } = renderWithColorScheme('dark');
        postSpy.mockClear();
        result.current.handleIframeLoad();
        expect(postSpy.mock.calls.map(([message]) => message)).toEqual([
            {
                type: 'lightdash:sdk:ready',
                appUuid: APP_UUID,
                spaceCharts: true,
            },
            { type: APP_SDK_COLOR_SCHEME_MESSAGE, colorScheme: 'dark' },
            // No insights supplied: the host says so instead of staying silent.
            {
                type: APP_SDK_INSIGHTS_MESSAGE,
                payload: expect.objectContaining({ status: 'unavailable' }),
            },
        ]);
    });

    // The recovery path: an app whose SDK mounted after the load-time push (its
    // `createClient()` isn't at module scope) asks, and gets an answer. Without
    // this the app would keep the seed forever and silently ignore toggles.
    it('answers a theme request from an app that missed the load-time push', async () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        renderWithColorScheme('dark');
        postSpy.mockClear();

        window.dispatchEvent(
            new MessageEvent('message', {
                data: { type: APP_SDK_COLOR_SCHEME_REQUEST_MESSAGE },
                source: window,
                origin: window.location.origin,
            }),
        );
        await vi.waitFor(() =>
            expect(postSpy).toHaveBeenCalledWith(
                { type: APP_SDK_COLOR_SCHEME_MESSAGE, colorScheme: 'dark' },
                '*',
            ),
        );
    });

    it('reports an app that subscribes to analysis, and answers plain requests quietly', async () => {
        const onInsightsInUse = vi.fn();
        renderHook(() =>
            useAppSdkBridge({
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                colorScheme: 'light',
                onInsightsInUse,
            }),
        );
        const request = (data: unknown) =>
            window.dispatchEvent(
                new MessageEvent('message', {
                    data,
                    source: window,
                    origin: window.location.origin,
                }),
            );
        request({ type: APP_SDK_INSIGHTS_REQUEST_MESSAGE });
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
        expect(onInsightsInUse).not.toHaveBeenCalled();
        request({ type: APP_SDK_INSIGHTS_REQUEST_MESSAGE, inUse: true });
        await vi.waitFor(() =>
            expect(onInsightsInUse).toHaveBeenCalledTimes(1),
        );
    });

    it.each([
        [undefined, 2000],
        [5000, 3000],
    ])(
        'trims analysis instructions to the organization cap (%s)',
        async (analysisTextMaxChars, expectedLength) => {
            const onInsightInstructionsChange = vi.fn();
            renderHook(() =>
                useAppSdkBridge({
                    iframeRef,
                    expectedPreviewOrigin: window.location.origin,
                    projectUuid: PROJECT_UUID,
                    appUuid: APP_UUID,
                    previewToken: PREVIEW_TOKEN,
                    colorScheme: 'light',
                    onInsightInstructionsChange,
                    analysisTextMaxChars,
                }),
            );
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: APP_SDK_INSIGHTS_REQUEST_MESSAGE,
                        instructions: 'x'.repeat(3000),
                    },
                    source: window,
                    origin: window.location.origin,
                }),
            );
            await vi.waitFor(() =>
                expect(onInsightInstructionsChange).toHaveBeenCalledWith(
                    'x'.repeat(expectedLength),
                ),
            );
        },
    );

    it('reapplies the cap to declared instructions when it arrives late', async () => {
        const onInsightInstructionsChange = vi.fn();
        const { rerender } = renderHook(
            ({ analysisTextMaxChars }: { analysisTextMaxChars?: number }) =>
                useAppSdkBridge({
                    iframeRef,
                    expectedPreviewOrigin: window.location.origin,
                    projectUuid: PROJECT_UUID,
                    appUuid: APP_UUID,
                    previewToken: PREVIEW_TOKEN,
                    colorScheme: 'light',
                    onInsightInstructionsChange,
                    analysisTextMaxChars,
                }),
            { initialProps: {} },
        );
        window.dispatchEvent(
            new MessageEvent('message', {
                data: {
                    type: APP_SDK_INSIGHTS_REQUEST_MESSAGE,
                    instructions: 'x'.repeat(3000),
                },
                source: window,
                origin: window.location.origin,
            }),
        );
        await vi.waitFor(() =>
            expect(onInsightInstructionsChange).toHaveBeenLastCalledWith(
                'x'.repeat(2000),
            ),
        );
        // Settings load after the app declared its instructions.
        rerender({ analysisTextMaxChars: 5000 });
        expect(onInsightInstructionsChange).toHaveBeenLastCalledWith(
            'x'.repeat(3000),
        );
    });

    it('ignores a theme request from a window that is not the iframe', async () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        renderWithColorScheme('dark');
        postSpy.mockClear();

        window.dispatchEvent(
            new MessageEvent('message', {
                data: { type: APP_SDK_COLOR_SCHEME_REQUEST_MESSAGE },
                source: null,
                origin: window.location.origin,
            }),
        );
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
        expect(postSpy).not.toHaveBeenCalled();
    });
});

describe('delivery-render flag on the ready handshake', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const iframeRef = {
        current: { contentWindow: window } as unknown as HTMLIFrameElement,
    } as RefObject<HTMLIFrameElement | null>;

    const renderWithCaptureRender = (captureRender?: boolean) =>
        renderHook(() =>
            useAppSdkBridge({
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                colorScheme: 'light',
                captureRender,
            }),
        );

    it('rides deliveryRender: true on the ready message when captureRender is set', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        const { result } = renderWithCaptureRender(true);
        postSpy.mockClear();
        result.current.handleIframeLoad();
        expect(postSpy.mock.calls[0][0]).toEqual({
            type: 'lightdash:sdk:ready',
            deliveryRender: true,
            appUuid: APP_UUID,
            spaceCharts: true,
        });
    });

    // Absent, not `false` — old SDKs ignore unknown fields either way, and a
    // new SDK on an old host that never sets captureRender must default false.
    it('omits deliveryRender entirely when captureRender is not set', () => {
        const postSpy = vi.spyOn(window, 'postMessage');
        const { result } = renderWithCaptureRender(undefined);
        postSpy.mockClear();
        result.current.handleIframeLoad();
        expect(postSpy.mock.calls[0][0]).toEqual({
            type: 'lightdash:sdk:ready',
            appUuid: APP_UUID,
            spaceCharts: true,
        });
    });
});

describe('viz underlying-data virtual route', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    const VIRTUAL_PATH = '/__sdk/viz/underlying-data';
    const INTENT = {
        row: {
            orders_status: {
                value: { raw: 'completed', formatted: 'Completed' },
            },
        },
        metric: 'value',
    };

    function renderBridgeWithRewrite(
        rewriteVizUnderlyingDataRequest?: (intentBody: unknown) => {
            method: 'POST';
            path: string;
            body: unknown;
        },
        dataAppVizMode = false,
    ) {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                rewriteVizUnderlyingDataRequest,
                dataAppVizMode,
            }),
        );
    }

    function postVirtualRoute() {
        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: POST_ID,
            method: 'POST',
            path: VIRTUAL_PATH,
            body: INTENT,
        });
    }

    it.each([false, true])(
        'rewrites the virtual route and continues through the standard pipeline (viz mode: %s)',
        async (dataAppVizMode) => {
            const rewrite = vi.fn((intentBody: unknown) => ({
                method: 'POST' as const,
                path: UNDERLYING_DATA_PATH,
                body: { rewritten: true, original: intentBody },
            }));
            renderBridgeWithRewrite(rewrite, dataAppVizMode);

            mockFetchOk({
                status: 'ok',
                results: { queryUuid: QUERY_UUID },
            });
            const postMessageSpy = vi.spyOn(window, 'postMessage');
            postVirtualRoute();

            await vi.waitFor(() =>
                expect(fetch).toHaveBeenCalledWith(
                    UNDERLYING_DATA_PATH,
                    expect.objectContaining({
                        method: 'POST',
                        body: JSON.stringify({
                            rewritten: true,
                            original: INTENT,
                        }),
                    }),
                ),
            );
            expect(rewrite).toHaveBeenCalledWith(INTENT);
            await vi.waitFor(() =>
                expect(postMessageSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        type: 'lightdash:sdk:fetch-response',
                        id: POST_ID,
                        result: { queryUuid: QUERY_UUID },
                    }),
                    '*',
                ),
            );
        },
    );

    it('answers the virtual route with an error when no rewrite callback is installed', async () => {
        renderBridgeWithRewrite(undefined);
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    error: expect.stringMatching(/not available/i),
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });

    it('answers with the thrown message when the rewrite callback rejects the intent', async () => {
        renderBridgeWithRewrite(() => {
            throw new Error(
                '"nope" is not bound to a query field on this chart.',
            );
        });
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    error: '"nope" is not bound to a query field on this chart.',
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });

    it('a rewritten path is still subject to the allowlist', async () => {
        renderBridgeWithRewrite(() => ({
            method: 'POST' as const,
            path: '/api/v1/org/projects',
            body: {},
        }));
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    error: expect.stringMatching(/^Blocked:/),
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('viz drill-down virtual route', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    const VIRTUAL_PATH = '/__sdk/viz/drill-down';
    const INTENT = { row: {}, metric: 'x' };

    function renderBridgeWithDrillDown(
        onVizDrillDownIntent?: (intentBody: unknown) => void,
    ) {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onVizDrillDownIntent,
            }),
        );
    }

    function postVirtualRoute() {
        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: POST_ID,
            method: 'POST',
            path: VIRTUAL_PATH,
            body: INTENT,
        });
    }

    it('answers with an error when no handler is mounted', async () => {
        renderBridgeWithDrillDown(undefined);
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    error: 'Drill-down is not available for this visualization.',
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });

    it('invokes the handler and acks without forwarding to the API', async () => {
        const handler = vi.fn();
        renderBridgeWithDrillDown(handler);
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    result: {},
                }),
                '*',
            ),
        );
        expect(handler).toHaveBeenCalledWith(INTENT);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('answers with the thrown message when the handler rejects the intent', async () => {
        renderBridgeWithDrillDown(() => {
            throw new Error('"x" is not a metric on this chart.');
        });
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    error: '"x" is not a metric on this chart.',
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('viz point-menu virtual route', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    const VIRTUAL_PATH = '/__sdk/viz/point-menu';
    const INTENT = { row: {}, metric: 'x', x: 12, y: 34 };

    function renderBridgeWithPointMenu(
        onVizPointMenuIntent?: (intentBody: unknown) => { shown: boolean },
    ) {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onVizPointMenuIntent,
            }),
        );
    }

    function postVirtualRoute() {
        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: POST_ID,
            method: 'POST',
            path: VIRTUAL_PATH,
            body: INTENT,
        });
    }

    it('answers with an error when no handler is mounted', async () => {
        renderBridgeWithPointMenu(undefined);
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    error: 'The data point menu is not available for this visualization.',
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });

    it('relays the handler result without forwarding to the API', async () => {
        const handler = vi.fn(() => ({ shown: true }));
        renderBridgeWithPointMenu(handler);
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    result: { shown: true },
                }),
                '*',
            ),
        );
        expect(handler).toHaveBeenCalledWith(INTENT);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('relays shown:false when the host has no applicable action', async () => {
        renderBridgeWithPointMenu(() => ({ shown: false }));
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    result: { shown: false },
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });

    it('answers with the thrown message when the handler rejects the intent', async () => {
        renderBridgeWithPointMenu(() => {
            throw new Error('"x" is not a metric on this chart.');
        });
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    error: '"x" is not a metric on this chart.',
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });

    it('leaves ordinary allowlisted routes untouched when no handler is mounted', async () => {
        renderBridgeWithPointMenu(undefined);
        mockFetchOk({ results: { status: 'ready' } });
        pollQueryResult();

        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    });
});

describe('viz subtotal virtual route', () => {
    const VIRTUAL_PATH = '/__sdk/viz/subtotals';
    const INTENT = { level: 1, parentValues: ['Portugal'] };
    const UNAVAILABLE = 'Subtotals are not available for this visualization.';

    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    function requestSubtotals({
        onVizSubtotalsIntent,
        dataAppVizMode = true,
        method = 'POST',
    }: {
        onVizSubtotalsIntent?: (intentBody: unknown) => Promise<{
            rows: DataAppVizContext['rows'];
        }>;
        dataAppVizMode?: boolean;
        method?: string;
    }) {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                dataAppVizMode,
                onVizSubtotalsIntent,
            }),
        );
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: POST_ID,
            method,
            path: VIRTUAL_PATH,
            body: INTENT,
        });
        return postMessageSpy;
    }

    const expectResponse = (
        postMessageSpy: ReturnType<typeof requestSubtotals>,
        response: Record<string, unknown>,
    ) =>
        vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({ id: POST_ID, ...response }),
                '*',
            ),
        );

    it('answers subtotals from the host without an API request', async () => {
        const rows = [
            {
                orders_country: {
                    value: { raw: 'Portugal', formatted: 'Portugal' },
                },
            },
        ];
        const onVizSubtotalsIntent = vi.fn().mockResolvedValue({ rows });
        const postMessageSpy = requestSubtotals({ onVizSubtotalsIntent });

        await expectResponse(postMessageSpy, { result: { rows } });
        expect(onVizSubtotalsIntent).toHaveBeenCalledWith(INTENT);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('reports subtotals as unavailable when the host has no handler', async () => {
        const postMessageSpy = requestSubtotals({});

        await expectResponse(postMessageSpy, { error: UNAVAILABLE });
        expect(fetch).not.toHaveBeenCalled();
    });

    it('reports subtotals as unavailable outside viz mode', async () => {
        const onVizSubtotalsIntent = vi.fn();
        const postMessageSpy = requestSubtotals({
            onVizSubtotalsIntent,
            dataAppVizMode: false,
        });

        await expectResponse(postMessageSpy, { error: UNAVAILABLE });
        expect(onVizSubtotalsIntent).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });

    it('reports subtotals as unavailable for a method other than POST', async () => {
        const onVizSubtotalsIntent = vi.fn();
        const postMessageSpy = requestSubtotals({
            onVizSubtotalsIntent,
            method: 'GET',
        });

        await expectResponse(postMessageSpy, { error: UNAVAILABLE });
        expect(onVizSubtotalsIntent).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });

    it("keeps the handler's failure reason away from the iframe", async () => {
        const postMessageSpy = requestSubtotals({
            onVizSubtotalsIntent: vi
                .fn()
                .mockRejectedValue(
                    new Error('relation "orders" does not exist'),
                ),
        });

        await expectResponse(postMessageSpy, { error: UNAVAILABLE });
    });
});

describe('viz underlying-data host dialog virtual route', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    const VIRTUAL_PATH = '/__sdk/viz/underlying-data/open';
    const INTENT = { row: {}, metric: 'x' };

    function renderBridge(
        onVizUnderlyingDataIntent?: (intentBody: unknown) => void,
    ) {
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onVizUnderlyingDataIntent,
            }),
        );
    }

    function postVirtualRoute() {
        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: POST_ID,
            method: 'POST',
            path: VIRTUAL_PATH,
            body: INTENT,
        });
    }

    it('answers with an error when no host dialog handler is mounted', async () => {
        renderBridge();
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    error: 'Underlying data is not available for this visualization.',
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });

    it('invokes the host handler and acks without forwarding to the API', async () => {
        const handler = vi.fn();
        renderBridge(handler);
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    result: {},
                }),
                '*',
            ),
        );
        expect(handler).toHaveBeenCalledWith(INTENT);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('answers with the thrown validation message', async () => {
        renderBridge(() => {
            throw new Error('Invalid underlying-data request.');
        });
        const postMessageSpy = vi.spyOn(window, 'postMessage');
        postVirtualRoute();

        await vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    error: 'Invalid underlying-data request.',
                }),
                '*',
            ),
        );
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('explore base-table virtual route', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
        mockUseEmbed.mockReturnValue({
            embedToken: undefined,
            projectUuid: undefined,
        });
    });

    const BASE_TABLE_PATH = '/__sdk/explore-base-table';
    const EXPLORE_PATH = `/api/v1/projects/${PROJECT_UUID}/explores/orders_with_custom_dims`;

    function requestBaseTable(
        path = BASE_TABLE_PATH,
        body: unknown = { exploreName: 'orders_with_custom_dims' },
    ) {
        dispatchFetchMessage({
            type: 'lightdash:sdk:fetch',
            id: POST_ID,
            method: 'POST',
            path,
            body,
        });
    }

    function mockExploreResponse() {
        (fetch as Mock).mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({
                status: 'ok',
                results: {
                    name: 'orders_with_custom_dims',
                    baseTable: 'orders',
                    tables: { orders: { sqlTable: 'secret_schema.orders' } },
                },
            }),
        } as unknown as Response);
    }

    const expectResponse = async (
        postMessageSpy: ReturnType<typeof vi.spyOn>,
        response: Record<string, unknown>,
    ) =>
        vi.waitFor(() =>
            expect(postMessageSpy).toHaveBeenCalledWith(
                {
                    type: 'lightdash:sdk:fetch-response',
                    id: POST_ID,
                    ...response,
                },
                '*',
            ),
        );

    it('answers locally with only the base table, though the route is not allowlisted', async () => {
        mockExploreResponse();
        renderBridge(() => {});
        const postMessageSpy = vi.spyOn(window, 'postMessage');

        requestBaseTable();

        await expectResponse(postMessageSpy, {
            result: { baseTable: 'orders' },
        });
        expect(fetch).toHaveBeenCalledTimes(1);
        const [url, init] = (fetch as Mock).mock.calls[0];
        expect(url).toBe(EXPLORE_PATH);
        expect(init.method).toBe('GET');
        expect(init.headers).toMatchObject({
            [LightdashAppUuidHeader]: APP_UUID,
        });
        expect(init.headers).not.toHaveProperty(JWT_HEADER_NAME);
    });

    it('authenticates the explore fetch with the embed token', async () => {
        mockUseEmbed.mockReturnValue({
            embedToken: 'embed-jwt',
            projectUuid: PROJECT_UUID,
        });
        mockExploreResponse();
        renderBridge(() => {});
        const postMessageSpy = vi.spyOn(window, 'postMessage');

        requestBaseTable();

        await expectResponse(postMessageSpy, {
            result: { baseTable: 'orders' },
        });
        expect((fetch as Mock).mock.calls[0][1].headers).toMatchObject({
            [JWT_HEADER_NAME]: 'embed-jwt',
        });
    });

    it('answers null when the explore fetch fails', async () => {
        (fetch as Mock).mockResolvedValueOnce({
            ok: false,
            status: 403,
            json: async () => ({
                status: 'error',
                error: { message: 'Forbidden: secret detail' },
            }),
        } as unknown as Response);
        renderBridge(() => {});
        const postMessageSpy = vi.spyOn(window, 'postMessage');

        requestBaseTable();

        await expectResponse(postMessageSpy, { result: { baseTable: null } });
    });

    it('answers null when the explore fetch rejects or the body is not JSON', async () => {
        mockFetchReject(new Error('network down'));
        renderBridge(() => {});
        const postMessageSpy = vi.spyOn(window, 'postMessage');

        requestBaseTable();
        await expectResponse(postMessageSpy, { result: { baseTable: null } });

        postMessageSpy.mockClear();
        (fetch as Mock).mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => {
                throw new SyntaxError('Unexpected token <');
            },
        } as unknown as Response);
        requestBaseTable();
        await expectResponse(postMessageSpy, { result: { baseTable: null } });
    });

    it('rejects a request without an explore name without fetching', async () => {
        renderBridge(() => {});
        const postMessageSpy = vi.spyOn(window, 'postMessage');

        requestBaseTable(BASE_TABLE_PATH, { exploreName: '' });

        await expectResponse(postMessageSpy, {
            error: 'Invalid explore base-table request.',
        });
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('app-state branch', () => {
    const STATE_BASE = `/api/v1/ee/projects/${PROJECT_UUID}/apps/${APP_UUID}/state`;

    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
        mockUseEmbed.mockReturnValue({
            embedToken: undefined,
            projectUuid: undefined,
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    function captureResponses() {
        const responses: Array<Record<string, unknown>> = [];
        vi.spyOn(window, 'postMessage').mockImplementation((msg: unknown) =>
            responses.push(msg as Record<string, unknown>),
        );
        return responses;
    }

    function postAppState(payload: Record<string, unknown>) {
        dispatchFetchMessage({
            type: 'lightdash:sdk:app-state',
            id: POST_ID,
            ...payload,
        });
    }

    it('resolves each op to the viewer-scoped REST call', () => {
        expect(
            resolveAppStateRequest(STATE_BASE, { id: '1', op: 'get' }),
        ).toEqual({
            method: 'GET',
            path: STATE_BASE,
        });
        expect(
            resolveAppStateRequest(STATE_BASE, {
                id: '1',
                op: 'set-shared',
                key: 'a/b',
                value: [1],
                expectedVersion: 3,
            }),
        ).toEqual({
            method: 'PUT',
            path: `${STATE_BASE}/shared/a%2Fb`,
            body: { value: [1], expectedVersion: 3 },
        });
        expect(
            resolveAppStateRequest(STATE_BASE, {
                id: '1',
                op: 'history',
                key: 'k',
                limit: 5,
                beforeVersion: 9,
            }),
        ).toEqual({
            method: 'GET',
            path: `${STATE_BASE}/shared/k/history?limit=5&beforeVersion=9`,
        });
        expect(
            resolveAppStateRequest(STATE_BASE, { id: '1', op: 'set-user' }),
        ).toBeNull();
        expect(
            resolveAppStateRequest(STATE_BASE, { id: '1', op: 'nope' }),
        ).toBeNull();
    });

    it('maps API failures to SDK error codes, carrying the current value on 409', () => {
        expect(
            mapAppStateApiError(409, {
                message: 'stale',
                data: { current: { version: 2 } },
            }),
        ).toEqual({
            code: 'conflict',
            message: 'stale',
            current: { version: 2 },
        });
        expect(
            mapAppStateApiError(403, {
                message: 'off',
                data: { code: 'feature_not_enabled' },
            }).code,
        ).toBe('feature_disabled');
        expect(mapAppStateApiError(403, { message: 'no' }).code).toBe(
            'forbidden',
        );
        expect(mapAppStateApiError(422, { message: 'bad' }).code).toBe(
            'invalid',
        );
        expect(mapAppStateApiError(500, undefined)).toEqual({
            code: 'unknown',
            message: 'App state request failed (500)',
        });
    });

    it('PUTs shared state as the viewer and relays the result', async () => {
        renderBridge(() => undefined);
        const responses = captureResponses();
        const entry = {
            value: { q1: 1 },
            version: 1,
            updatedAt: 't',
            updatedBy: null,
        };
        mockFetchOk({ status: 'ok', results: entry });

        postAppState({
            op: 'set-shared',
            key: 'targets',
            value: { q1: 1 },
            expectedVersion: null,
        });

        await vi.waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                `${STATE_BASE}/shared/targets`,
                expect.objectContaining({ method: 'PUT' }),
            ),
        );
        const [, init] = (fetch as Mock).mock.calls[0];
        expect(JSON.parse(init.body)).toEqual({
            value: { q1: 1 },
            expectedVersion: null,
        });
        expect(Object.keys(init.headers)).toEqual(['Content-Type']);
        await vi.waitFor(() =>
            expect(responses).toContainEqual({
                type: 'lightdash:sdk:app-state-response',
                id: POST_ID,
                result: entry,
            }),
        );
    });

    it('relays a conflict with the current value', async () => {
        renderBridge(() => undefined);
        const responses = captureResponses();
        mockFetchNonOk(
            {
                status: 'error',
                error: {
                    name: 'ConflictError',
                    message: 'stale',
                    data: { current: { version: 4 } },
                },
            },
            409,
        );
        postAppState({
            op: 'set-shared',
            key: 'targets',
            value: 1,
            expectedVersion: 3,
        });
        await vi.waitFor(() =>
            expect(responses).toContainEqual({
                type: 'lightdash:sdk:app-state-response',
                id: POST_ID,
                error: {
                    code: 'conflict',
                    message: 'stale',
                    current: { version: 4 },
                },
            }),
        );
    });

    it('unwraps history versions and attaches the embed token when embedded', async () => {
        mockUseEmbed.mockReturnValue({
            embedToken: 'jwt-token',
            projectUuid: PROJECT_UUID,
        });
        renderBridge(() => undefined);
        const responses = captureResponses();
        mockFetchOk({ status: 'ok', results: { versions: [{ version: 1 }] } });
        postAppState({ op: 'history', key: 'targets', limit: 10 });
        await vi.waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                `${STATE_BASE}/shared/targets/history?limit=10`,
                expect.objectContaining({
                    method: 'GET',
                    headers: expect.objectContaining({
                        [JWT_HEADER_NAME]: 'jwt-token',
                    }),
                }),
            ),
        );
        await vi.waitFor(() =>
            expect(responses).toContainEqual({
                type: 'lightdash:sdk:app-state-response',
                id: POST_ID,
                result: [{ version: 1 }],
            }),
        );
    });

    it('answers an unknown op without calling the API', async () => {
        renderBridge(() => undefined);
        const responses = captureResponses();
        postAppState({ op: 'explode' });
        await vi.waitFor(() =>
            expect(responses).toContainEqual({
                type: 'lightdash:sdk:app-state-response',
                id: POST_ID,
                error: {
                    code: 'invalid',
                    message: 'Unknown app state request',
                },
            }),
        );
        expect(fetch).not.toHaveBeenCalled();
    });

    it('reports a network failure as unavailable', async () => {
        renderBridge(() => undefined);
        const responses = captureResponses();
        mockFetchReject(new Error('offline'));
        postAppState({ op: 'get' });
        await vi.waitFor(() =>
            expect(responses).toContainEqual({
                type: 'lightdash:sdk:app-state-response',
                id: POST_ID,
                error: { code: 'unavailable', message: 'offline' },
            }),
        );
    });

    describe('inspector events', () => {
        function renderBridgeWithAppStateEvents() {
            const events: AppStateEvent[] = [];
            const iframeRef = {
                current: {
                    contentWindow: window,
                } as unknown as HTMLIFrameElement,
            } as RefObject<HTMLIFrameElement | null>;
            renderHook(() =>
                useAppSdkBridge({
                    colorScheme: 'light',
                    iframeRef,
                    expectedPreviewOrigin: window.location.origin,
                    projectUuid: PROJECT_UUID,
                    appUuid: APP_UUID,
                    previewToken: PREVIEW_TOKEN,
                    onAppStateEvent: (event) => events.push(event),
                }),
            );
            return events;
        }

        it('emits pending then ready with op, key, scope and value size', async () => {
            const events = renderBridgeWithAppStateEvents();
            mockFetchOk({ status: 'ok', results: {} });

            postAppState({
                op: 'set-shared',
                key: 'targets',
                value: { q1: 1 },
                expectedVersion: null,
            });

            await vi.waitFor(() => expect(events).toHaveLength(2));
            expect(events[0]).toMatchObject({
                id: POST_ID,
                op: 'set-shared',
                key: 'targets',
                scope: 'shared',
                valueSize: JSON.stringify({ q1: 1 }).length,
                status: 'pending',
                durationMs: null,
                errorCode: null,
                error: null,
            });
            expect(events[1]).toMatchObject({
                id: POST_ID,
                status: 'ready',
                errorCode: null,
            });
            expect(events[1].durationMs).not.toBeNull();
        });

        it('sizes values in UTF-8 bytes, matching the backend limit', async () => {
            const events = renderBridgeWithAppStateEvents();
            mockFetchOk({ status: 'ok', results: {} });

            postAppState({
                op: 'set-user',
                key: 'note',
                value: '日本語',
            });

            await vi.waitFor(() => expect(events).toHaveLength(2));
            // '"日本語"' is 5 chars but 11 UTF-8 bytes
            expect(events[0].valueSize).toBe(11);
        });

        it('emits a terminal error carrying the SDK error code', async () => {
            const events = renderBridgeWithAppStateEvents();
            mockFetchNonOk(
                {
                    status: 'error',
                    error: { message: 'stale', data: { current: 1 } },
                },
                409,
            );

            postAppState({
                op: 'set-shared',
                key: 'targets',
                value: 1,
                expectedVersion: 3,
            });

            await vi.waitFor(() => expect(events).toHaveLength(2));
            expect(events[1]).toMatchObject({
                status: 'error',
                errorCode: 'conflict',
                error: 'stale',
            });
        });

        it('reports an invalid op without a fetch, with user scope and no value size', async () => {
            const events = renderBridgeWithAppStateEvents();

            postAppState({ op: 'delete-user', key: undefined });

            await vi.waitFor(() => expect(events).toHaveLength(2));
            expect(events[0]).toMatchObject({
                op: 'delete-user',
                key: null,
                scope: 'user',
                valueSize: null,
                status: 'pending',
            });
            expect(events[1]).toMatchObject({
                status: 'error',
                errorCode: 'invalid',
            });
            expect(fetch).not.toHaveBeenCalled();
        });
    });
});

describe('element picker selections', () => {
    const renderWithHandler = () => {
        const onElementSelected = vi.fn();
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onElementSelected,
            }),
        );
        return onElementSelected;
    };

    it('parses rect when present and tolerates its absence', () => {
        const onElementSelected = renderWithHandler();

        dispatchFetchMessage({
            type: 'lightdash:inspect:selected',
            label: '[button "Save"]',
            rect: { x: 12, y: 34, width: 120, height: 40 },
        });
        expect(onElementSelected).toHaveBeenLastCalledWith({
            label: '[button "Save"]',
            rect: { x: 12, y: 34, width: 120, height: 40 },
        });

        // A bundle built before the SDK sent the element's bounds.
        dispatchFetchMessage({
            type: 'lightdash:inspect:selected',
            label: '[button "Save"]',
        });
        expect(onElementSelected).toHaveBeenLastCalledWith({
            label: '[button "Save"]',
        });
    });

    it('drops a rect that is not four finite numbers', () => {
        const onElementSelected = renderWithHandler();

        dispatchFetchMessage({
            type: 'lightdash:inspect:selected',
            label: '[button "Save"]',
            rect: { x: 12, y: 'top', width: 120, height: Infinity },
        });
        expect(onElementSelected).toHaveBeenLastCalledWith({
            label: '[button "Save"]',
        });
    });
});

describe('Design Mode hold keys forwarded from the app', () => {
    const renderWithHandler = () => {
        const onCaptureHold = vi.fn();
        const iframeRef = {
            current: { contentWindow: window } as unknown as HTMLIFrameElement,
        } as RefObject<HTMLIFrameElement | null>;
        renderHook(() =>
            useAppSdkBridge({
                colorScheme: 'light',
                iframeRef,
                expectedPreviewOrigin: window.location.origin,
                projectUuid: PROJECT_UUID,
                appUuid: APP_UUID,
                previewToken: PREVIEW_TOKEN,
                onCaptureHold,
            }),
        );
        return onCaptureHold;
    };

    it('passes on the hold key going down and coming up', () => {
        const onCaptureHold = renderWithHandler();

        dispatchFetchMessage({
            type: APP_SDK_CAPTURE_HOLD_MESSAGE,
            phase: 'down',
        });
        dispatchFetchMessage({
            type: APP_SDK_CAPTURE_HOLD_MESSAGE,
            phase: 'up',
        });
        expect(onCaptureHold.mock.calls).toEqual([
            [{ phase: 'down' }],
            [{ phase: 'up' }],
        ]);
    });

    it("keeps an older bundle's Option hold and drops its Control hold", () => {
        const onCaptureHold = renderWithHandler();

        dispatchFetchMessage({
            type: APP_SDK_CAPTURE_HOLD_MESSAGE,
            tool: 'stylus',
            phase: 'down',
        });
        dispatchFetchMessage({
            type: APP_SDK_CAPTURE_HOLD_MESSAGE,
            tool: 'cursor',
            phase: 'down',
        });
        expect(onCaptureHold.mock.calls).toEqual([[{ phase: 'down' }]]);
    });

    it('ignores a hold message with an unknown tool or phase', () => {
        const onCaptureHold = renderWithHandler();

        dispatchFetchMessage({
            type: APP_SDK_CAPTURE_HOLD_MESSAGE,
            tool: 'eraser',
            phase: 'down',
        });
        dispatchFetchMessage({
            type: APP_SDK_CAPTURE_HOLD_MESSAGE,
            tool: 'stylus',
            phase: 'sideways',
        });
        dispatchFetchMessage({ type: APP_SDK_CAPTURE_HOLD_MESSAGE });
        expect(onCaptureHold).not.toHaveBeenCalled();
    });
});
