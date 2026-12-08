import {
    APP_SDK_APP_STATE_MESSAGE,
    APP_SDK_CAPTURE_HOLD_MESSAGE,
    APP_SDK_CAPTURE_HOTKEY_MESSAGE,
    APP_SDK_APP_STATE_RESPONSE_MESSAGE,
    APP_SDK_COLOR_SCHEME_MESSAGE,
    APP_SDK_COLOR_SCHEME_REQUEST_MESSAGE,
    APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
    APP_SDK_INSIGHT_ACTION_MESSAGE,
    APP_SDK_INSIGHTS_MESSAGE,
    APP_SDK_INSIGHTS_REQUEST_MESSAGE,
    APP_SDK_MOUNTED_QUERIES_MESSAGE,
    APP_SDK_VIZ_CONTEXT_REQUEST_MESSAGE,
    DATA_APP_ANALYSIS_TEXT_MAX_CHARS_CEILING,
    DATA_APP_ANALYSIS_TEXT_MAX_CHARS_DEFAULT,
    APP_SDK_VIZ_DRILL_DOWN_PATH,
    APP_SDK_VIZ_POINT_MENU_PATH,
    APP_SDK_VIZ_SUBTOTALS_PATH,
    APP_SDK_VIZ_UNDERLYING_DATA_OPEN_PATH,
    APP_SDK_VIZ_UNDERLYING_DATA_PATH,
    APP_SDK_EXPLORE_BASE_TABLE_PATH,
    APP_SDK_SPACE_CHARTS_PATH,
    emptyAppSdkSpaceCharts,
    extractAppSdkRouteProjectUuid,
    extractAppSdkSpaceCharts,
    extractExploreBaseTable,
    DATA_APP_NEWER_VERSION_CODE,
    FEATURE_NOT_ENABLED_CODE,
    isAllowedAppSdkRoute,
    parseAppSdkSpaceChartsRequest,
    resolveAppSdkSpaceUuid,
    isAppSdkScheduleDownloadRoute,
    appStateValueByteLength,
    JWT_HEADER_NAME,
    LightdashAppPreviewTokenHeader,
    LightdashAppUuidHeader,
    LightdashSignedDownloadHeader,
    parseAppSdkExploreBaseTableRequest,
    type AppColorScheme,
    type AppSdkCaptureHold,
    type AppSdkSpaceChartsResult,
    type AppSdkExploreBaseTableResult,
    type DashboardFilters,
    type DataAppInsightAction,
    type DataAppInsightsPayload,
    type DataAppVizContext,
    type ExternalFetchRequest,
    type ExternalFetchResponse,
    type QueryExecutionContext,
} from '@lightdash/common';
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { validate as isValidUuid } from 'uuid';
import { LightdashEventType } from '../../../ee/features/embed/events/types';
import useEmbed from '../../../ee/providers/Embed/useEmbed';
import {
    getGdriveAccessToken,
    triggerGdriveLogin,
} from '../../../hooks/gdrive/useGdrive';
import { reportWarehouseCredentialsError } from '../../../hooks/userWarehouseCredentials/warehouseCredentialsError';
import useApp from '../../../providers/App/useApp';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import type { DeliveryCaptureAccumulator } from '../deliveryCapture/deliveryCaptureAccumulator';
import {
    handleGsheetExport,
    type GsheetExportColumn,
    type GsheetExportRow,
} from './handleGsheetExport';
import { readAppPageUrl } from './useAppUrlStateSync';

// Same key the SDK persists `instanceUrl` under (sdk/index.tsx, api.ts).
// Duplicated rather than imported to avoid threading a shared export through
// the SDK build. Keep in sync if the key changes there.
const LIGHTDASH_SDK_INSTANCE_URL_KEY = '__lightdash_sdk_instance_url';

/**
 * In SDK embeds the host page is the consuming app's origin, so a relative
 * `fetch('/api/v2/...')` would hit *their* dev server, not Lightdash. When
 * the SDK has stashed an instance URL in sessionStorage, prepend it.
 */
const resolveFetchUrl = (path: string): string => {
    if (typeof window === 'undefined') return path;
    const instanceUrl = sessionStorage.getItem(LIGHTDASH_SDK_INSTANCE_URL_KEY);
    if (!instanceUrl) return path;
    // SDK persists with a trailing slash; `path` always starts with `/`.
    return `${instanceUrl.replace(/\/$/, '')}${path}`;
};

const getEmbedAuthHeaders = (
    embedToken: string | undefined,
): Record<string, string> =>
    embedToken ? { [JWT_HEADER_NAME]: embedToken } : {};

export type AppStateBridgeErrorCode =
    | 'conflict'
    | 'feature_disabled'
    | 'forbidden'
    | 'invalid'
    | 'unavailable'
    | 'unknown';

type AppStateBridgeError = {
    code: AppStateBridgeErrorCode;
    message: string;
    current?: unknown;
};

/**
 * Map an app state API failure to the SDK's error codes. A 409 carries the
 * key's current value so the SDK can retry an updater on top of it.
 */
export const mapAppStateApiError = (
    httpStatus: number,
    error: { message?: string; data?: unknown } | undefined,
): AppStateBridgeError => {
    const message =
        error?.message ?? `App state request failed (${httpStatus})`;
    const data =
        typeof error?.data === 'object' && error.data !== null
            ? (error.data as Record<string, unknown>)
            : {};
    if (httpStatus === 409) {
        return { code: 'conflict', message, current: data.current ?? null };
    }
    if (httpStatus === 403) {
        return {
            code:
                data.code === FEATURE_NOT_ENABLED_CODE
                    ? 'feature_disabled'
                    : 'forbidden',
            message,
        };
    }
    if (httpStatus === 400 || httpStatus === 422) {
        return { code: 'invalid', message };
    }
    return { code: 'unknown', message };
};

type AppStateBridgeRequest = {
    id: string;
    op: unknown;
    key?: unknown;
    value?: unknown;
    expectedVersion?: unknown;
    limit?: unknown;
    beforeVersion?: unknown;
};

/** Resolve an SDK app state op to the REST call the host makes as the viewer. */
export const resolveAppStateRequest = (
    base: string,
    req: AppStateBridgeRequest,
): {
    method: 'GET' | 'PUT' | 'DELETE';
    path: string;
    body?: unknown;
} | null => {
    const key =
        typeof req.key === 'string' ? encodeURIComponent(req.key) : null;
    switch (req.op) {
        case 'get':
            return { method: 'GET', path: base };
        case 'set-user':
            return key
                ? {
                      method: 'PUT',
                      path: `${base}/user/${key}`,
                      body: { value: req.value },
                  }
                : null;
        case 'delete-user':
            return key
                ? { method: 'DELETE', path: `${base}/user/${key}` }
                : null;
        case 'set-shared':
            return key
                ? {
                      method: 'PUT',
                      path: `${base}/shared/${key}`,
                      body: {
                          value: req.value,
                          expectedVersion:
                              typeof req.expectedVersion === 'number'
                                  ? req.expectedVersion
                                  : null,
                      },
                  }
                : null;
        case 'delete-shared':
            return key
                ? { method: 'DELETE', path: `${base}/shared/${key}` }
                : null;
        case 'history': {
            if (!key) return null;
            const params = new URLSearchParams();
            if (typeof req.limit === 'number') {
                params.set('limit', String(req.limit));
            }
            if (typeof req.beforeVersion === 'number') {
                params.set('beforeVersion', String(req.beforeVersion));
            }
            const query = params.toString();
            return {
                method: 'GET',
                path: `${base}/shared/${key}/history${query ? `?${query}` : ''}`,
            };
        }
        default:
            return null;
    }
};

/**
 * A single app-state call routed through the bridge, reported for the
 * inspector's Requests tab. Same single-shot lifecycle as
 * `ExternalRequestEvent`: one `pending` event when the call starts, one
 * terminal `ready`/`error` event when it settles — matched by `id`.
 */
export type AppStateEvent = {
    id: string;
    timestamp: number;
    /** SDK op, e.g. `get`, `set-shared`, `history`. */
    op: string;
    key: string | null;
    scope: 'user' | 'shared' | 'all';
    /** Serialized size (chars) of the value a set op writes; null otherwise. */
    valueSize: number | null;
    status: 'pending' | 'ready' | 'error';
    durationMs: number | null;
    /** SDK error code (`conflict`, `feature_disabled`, …) on failure. */
    errorCode: AppStateBridgeErrorCode | null;
    error: string | null;
};

const appStateOpScope = (op: unknown): AppStateEvent['scope'] => {
    switch (op) {
        case 'set-user':
        case 'delete-user':
            return 'user';
        case 'get':
            return 'all';
        default:
            return 'shared';
    }
};

// UTF-8 bytes, matching the backend's enforced value-size limit.
const appStateValueSize = (req: AppStateBridgeRequest): number | null => {
    if (req.op !== 'set-user' && req.op !== 'set-shared') return null;
    return appStateValueByteLength(req.value);
};

// Headers every API call made on the app's behalf carries: embed auth and
// self-reported app attribution (the backend tags warehouse queries with it).
const getAppSdkRequestHeaders = (
    embedToken: string | undefined,
    appUuid: string,
): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...getEmbedAuthHeaders(embedToken),
    ...(appUuid ? { [LightdashAppUuidHeader]: appUuid } : {}),
});

const fetchExploreBaseTable = async ({
    projectUuid,
    exploreName,
    embedToken,
    appUuid,
}: {
    projectUuid: string;
    exploreName: string;
    embedToken: string | undefined;
    appUuid: string;
}): Promise<string | null> => {
    try {
        const res = await fetch(
            resolveFetchUrl(
                `/api/v1/projects/${projectUuid}/explores/${encodeURIComponent(exploreName)}`,
            ),
            {
                method: 'GET',
                headers: getAppSdkRequestHeaders(embedToken, appUuid),
            },
        );
        if (!res.ok) return null;
        return extractExploreBaseTable(await res.json());
    } catch {
        return null;
    }
};

/**
 * Resolve a slug-or-uuid space reference to its trimmed chart list with the
 * viewer's credentials. Any failure — unknown space, no access, network —
 * answers uniformly empty, so apps can't probe for spaces they can't see.
 */
const fetchSpaceCharts = async ({
    projectUuid,
    spaceRef,
    embedToken,
    appUuid,
}: {
    projectUuid: string;
    spaceRef: string;
    embedToken: string | undefined;
    appUuid: string;
}): Promise<AppSdkSpaceChartsResult> => {
    const headers = getAppSdkRequestHeaders(embedToken, appUuid);
    try {
        const listRes = await fetch(
            resolveFetchUrl(`/api/v1/projects/${projectUuid}/spaces`),
            { method: 'GET', headers },
        );
        if (!listRes.ok) return emptyAppSdkSpaceCharts();
        const spaceUuid = resolveAppSdkSpaceUuid(
            await listRes.json(),
            spaceRef,
        );
        if (spaceUuid === null) return emptyAppSdkSpaceCharts();
        const res = await fetch(
            resolveFetchUrl(
                `/api/v1/projects/${projectUuid}/spaces/${spaceUuid}`,
            ),
            { method: 'GET', headers },
        );
        if (!res.ok) return emptyAppSdkSpaceCharts();
        return (
            extractAppSdkSpaceCharts(await res.json()) ??
            emptyAppSdkSpaceCharts()
        );
    } catch {
        return emptyAppSdkSpaceCharts();
    }
};

export type QueryEventTableCalculation = {
    name: string;
    displayName: string;
    sql: string;
};

export type QueryEventAdditionalMetric = {
    name: string;
    label: string;
    table: string;
    type: string;
};

export type QueryEvent = {
    id: string;
    timestamp: number;
    label: string | null;
    exploreName: string;
    dimensions: string[];
    metrics: string[];
    filters: unknown;
    sorts: unknown[];
    tableCalculations: QueryEventTableCalculation[];
    additionalMetrics: QueryEventAdditionalMetric[];
    limit: number;
    queryUuid: string | null;
    status: 'pending' | 'running' | 'ready' | 'error';
    rowCount: number | null;
    durationMs: number | null;
    error: string | null;
    /** The raw metric query body sent to the API */
    rawMetricQuery: Record<string, unknown> | null;
    /**
     * Set on the 'running' event: when the cached results this query is
     * served from were stored (ISO string), or null when it ran fresh.
     */
    cacheUpdatedTime?: string | null;
};

/**
 * Shared null/empty field defaults for a terminal (ready/error) QueryEvent.
 * A terminal event carries no query shape of its own — only the fields the
 * emitter actually knows (id, queryUuid, status, rowCount/durationMs/error)
 * vary between call sites.
 */
const TERMINAL_EVENT_DEFAULTS: Pick<
    QueryEvent,
    | 'label'
    | 'exploreName'
    | 'dimensions'
    | 'metrics'
    | 'filters'
    | 'sorts'
    | 'tableCalculations'
    | 'additionalMetrics'
    | 'limit'
    | 'rawMetricQuery'
> = {
    label: null,
    exploreName: '',
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    tableCalculations: [],
    additionalMetrics: [],
    limit: 0,
    rawMetricQuery: null,
};

/**
 * A single external-connection fetch proxied through the bridge, reported for
 * the external-requests inspector tab. Single-shot lifecycle: one `pending`
 * event when the fetch starts, one terminal `ready`/`error` event when it
 * settles — matched by `id` (no queryUuid remap like metric queries need).
 */
export type ExternalRequestEvent = {
    id: string;
    timestamp: number;
    /** Connection alias the app called, e.g. `stripe`. */
    alias: string;
    method: 'GET' | 'POST';
    path: string;
    query: Record<string, string> | null;
    /** JSON request body (POST); null for GET or an empty body. */
    requestBody: unknown;
    status: 'pending' | 'ready' | 'error';
    /** Upstream HTTP status (null until the fetch settles / on proxy error). */
    httpStatus: number | null;
    contentType: string | null;
    /** Parsed response body; null until the fetch settles. */
    responseBody: unknown;
    durationMs: number | null;
    error: string | null;
};

// Routes the SDK is allowed to call through the postMessage bridge live in
// @lightdash/common (APP_SDK_ALLOWED_ROUTES) — shared with the CLI preview
// proxy so preview and deployed authority can't drift. Everything else is
// rejected.

// Keep in sync with MAX_URL_STATE_CHARS in packages/query-sdk/src/urlState.ts.
// Caps what an app can push into the host page's URL / browser history.
const MAX_URL_STATE_CHARS = 4096;

// Keep in sync with the caps in packages/query-sdk/src/hostEvents.ts.
const MAX_APP_EVENT_NAME_CHARS = 100;
const MAX_APP_EVENT_PAYLOAD_BYTES = 64 * 1024;

const UNAVAILABLE_INSIGHTS: DataAppInsightsPayload = {
    status: 'unavailable',
    analysisId: null,
    headline: null,
    summary: null,
    limitations: [],
    dataAsOf: null,
    generatedAt: null,
    stale: false,
    canInvestigate: false,
    canContinue: false,
    error: null,
    anomalies: [],
};

const isMetricQueryPost = (method: string, path: string): boolean =>
    method.toUpperCase() === 'POST' &&
    /^\/api\/v2\/projects\/[^/]+\/query\/metric-query$/.test(path);

const isChartQueryPost = (method: string, path: string): boolean =>
    method.toUpperCase() === 'POST' &&
    /^\/api\/v2\/projects\/[^/]+\/query\/chart$/.test(path);

const isQueryResultGet = (method: string, path: string): boolean =>
    method.toUpperCase() === 'GET' &&
    /^\/api\/v2\/projects\/[^/]+\/query\/[^/]+$/.test(path);

/** Capability manifest reported by the iframe SDK bundle. */
export type SdkManifest = {
    sdkVersion: string;
    features: string[];
    fixes: string[];
    navigationId?: string;
};

export type ElementRect = {
    x: number;
    y: number;
    width: number;
    height: number;
};

export type ElementSelectedEvent = {
    /** Bracketed reference produced by the iframe inspector, e.g. `[button "Save"]`. */
    label: string;
    /** The element's bounds in the iframe's viewport. Bundles built before
     *  the SDK sent them leave it out. */
    rect?: ElementRect;
};

export const parseElementRect = (value: unknown): ElementRect | null => {
    if (!value || typeof value !== 'object') return null;
    const { x, y, width, height } = value as Record<string, unknown>;
    return [x, y, width, height].every(Number.isFinite)
        ? ({ x, y, width, height } as ElementRect)
        : null;
};

// Bundles built while there were two hold keys name the key as a tool: only
// the Option one ('stylus') is still a hold.
const parseCaptureHold = (data: {
    tool?: unknown;
    phase?: unknown;
}): AppSdkCaptureHold | null => {
    const { tool, phase } = data;
    if (tool !== undefined && tool !== 'stylus') return null;
    if (phase !== 'down' && phase !== 'up') return null;
    return { phase };
};

/**
 * Parent-side fetch proxy for sandboxed iframe SDK communication.
 *
 * The iframe's SDK sends HTTP requests via postMessage (because it has
 * no direct API access). This hook receives those requests, validates
 * them against an allowlist, executes them with the current user's
 * session cookies, and posts the raw API response back.
 *
 * When onQueryEvent is provided, metric query requests and their results
 * are intercepted and reported for the query inspector overlay.
 *
 * When onElementSelected is provided, click-to-edit selections from the
 * iframe inspector are forwarded to the caller. Use the returned
 * enableInspector / disableInspector helpers to toggle the iframe-side
 * overlay.
 *
 * `onInspectorAvailable` and `onScreenshotAvailable` fire when the iframe
 * SDK announces those capabilities on mount. The bridge doesn't track
 * availability state itself — the parent owns it and is responsible for
 * resetting on iframe `src` change.
 */
export type UseAppSdkBridgeParams = {
    iframeRef: RefObject<HTMLIFrameElement | null>;
    /**
     * The origin this iframe is expected to load from. When previews are
     * served cross-origin this is `https://{customer}.lightdash.app`; in
     * same-origin dev it's `window.location.origin`. The bridge accepts
     * either this origin or the literal `"null"` — the latter is what
     * sandboxed iframes without `allow-same-origin` report, since they
     * have an opaque origin. Identity is established by `event.source`
     * matching our iframe's contentWindow (unforgeable); origin is a
     * defence-in-depth check for the non-sandboxed/dev case.
     */
    expectedPreviewOrigin: string;
    /** Project the proxied EE external-fetch calls run against. */
    projectUuid: string;
    /** App the proxied EE external-fetch calls are attributed to. */
    appUuid: string;
    /** Signed token binding this bridge to the rendered app version. */
    previewToken: string;
    onQueryEvent?: (event: QueryEvent) => void;
    onElementSelected?: (event: ElementSelectedEvent) => void;
    onInspectorAvailable?: () => void;
    onScreenshotAvailable?: () => void;
    onPdfExportAvailable?: () => void;
    /**
     * When set, these filters are stamped onto every intercepted metric-query
     * POST before it reaches the backend. Used by dashboard data-app tiles so
     * the dashboard filter bar applies to the app's queries. The iframe SDK
     * is not involved — generated apps stay filter-agnostic.
     */
    dashboardFilters?: DashboardFilters;
    /**
     * When true, `invalidateCache` is stamped onto every intercepted
     * metric-query POST so the backend bypasses the warehouse results cache —
     * mirrors what chart tiles send after the dashboard refresh button is
     * pressed. Set by `DashboardDataAppTile`; left undefined elsewhere.
     */
    invalidateCache?: boolean;
    /**
     * Feature capabilities the host page opts into. Currently gates the
     * Google Sheets export flow — hosts that don't pass `gsheetExport: true`
     * will receive an error response for those requests.
     */
    capabilities?: { gsheetExport?: boolean };
    onLineageAvailable?: () => void;
    onLineageSelected?: (event: { queryUuid: string }) => void;
    /**
     * Fires when the iframe SDK reports its capability manifest
     * (`lightdash:sdk:manifest`) — sent by SDKs new enough to have a feature
     * registry. Old bundles never send it; the parent owns the "no manifest
     * yet" timeout that classifies them as legacy.
     */
    onSdkManifest?: (manifest: SdkManifest) => void;
    onRuntimeError?: (navigationId: string) => void;
    /**
     * Called when the iframe acknowledges painting the matching render context.
     */
    onVizRendered?: (renderId: string) => void;
    /** Identity attached to the next viz context push and its acknowledgement. */
    vizRenderId?: string;
    /** Called when the iframe SDK requests its initial viz context. */
    onVizContextRequest?: () => void;
    /**
     * When provided, external-connection fetches proxied through this bridge
     * are reported for the external-requests inspector tab — mirrors
     * `onQueryEvent` for metric queries. Emits `pending` when the fetch starts
     * and a terminal `ready`/`error` event when it settles.
     */
    onExternalRequestEvent?: (event: ExternalRequestEvent) => void;
    /**
     * When provided, app-state calls routed through this bridge are reported
     * for the inspector's Requests tab — mirrors `onExternalRequestEvent`.
     * Emits `pending` when the call starts and a terminal `ready`/`error`
     * event when it settles.
     */
    onAppStateEvent?: (event: AppStateEvent) => void;
    /** A request was refused because a newer app version is now the ready one. */
    onNewerVersion?: () => void;
    // When set, the host pushes this render context into the iframe over the
    // existing bridge — on load and on every change. Only set for data app vizs.
    dataAppVizContext?: DataAppVizContext;
    /** Enables host-provided subtotals for custom chart types. */
    dataAppVizMode?: boolean;
    /** Saved chart identity supplied by the host for external fetch authorization. */
    chartContext?: ExternalFetchRequest['chartContext'];
    /**
     * Rewrites the viz underlying-data virtual route
     * (`APP_SDK_VIZ_UNDERLYING_DATA_PATH`) into the real API request, which
     * then flows through the standard pipeline (allowlist, project pinning,
     * authenticated fetch). Absent = the capability is off and the virtual
     * route answers with an error — availability is enforced here, not in the
     * iframe's menu. Throws on invalid intent (untrusted iframe input).
     */
    rewriteVizUnderlyingDataRequest?: (intentBody: unknown) => {
        method: 'POST';
        path: string;
        body: unknown;
    };
    /**
     * Handles the host-owned underlying-data dialog route. Never forwarded to
     * the API; the handler resolves the click intent and opens Lightdash UI.
     */
    onVizUnderlyingDataIntent?: (intentBody: unknown) => void;
    /**
     * Handles the viz drill-down virtual route
     * (`APP_SDK_VIZ_DRILL_DOWN_PATH`): resolves the click intent and opens the
     * host drill dialog. Never forwarded to the API. Absent = the capability
     * is off and the route answers with an error — availability is enforced
     * here, not in the iframe's menu. Throws on invalid intent (untrusted
     * iframe input).
     */
    onVizDrillDownIntent?: (intentBody: unknown) => void;
    /**
     * Handles the viz point-menu virtual route
     * (`APP_SDK_VIZ_POINT_MENU_PATH`): the host renders its native data-point
     * context menu at the intent's coordinates. Never forwarded to the API.
     * Absent = the capability is reported unavailable to the iframe.
     */
    onVizPointMenuIntent?: (intentBody: unknown) => { shown: boolean };
    onVizSubtotalsIntent?: (
        intentBody: unknown,
    ) => Promise<{ rows: DataAppVizContext['rows'] }>;
    // When set, `lightdash:sdk:url-state-change` messages from the iframe SDK
    // are validated and forwarded. Left undefined, they're ignored.
    onUrlStateChange?: (state: Record<string, unknown>) => void;
    /** Where the app's links to its own views point, when not this page: a
     *  preview pinned to a version, which the page URL does not carry. */
    linkPageUrl?: string;
    /** When set, every metric/chart query POST is recorded into this accumulator
     *  (initiation, response, terminal) — the delivery/preview capture source. */
    deliveryCapture?: DeliveryCaptureAccumulator;
    /** Rides as `deliveryRender: true` on the `lightdash:sdk:ready` handshake
     *  so the iframe SDK's `useDeliveryRender()` reports true. Absent (never
     *  `false`) on interactive loads, so old SDKs ignore the unknown field
     *  and new SDKs on old hosts default to false. */
    captureRender?: boolean;
    /** When set, stamped as `context` onto metric/chart POST bodies (delivery
     *  renders send SCHEDULED_DELIVERY for honest attribution). */
    queryContextOverride?: QueryExecutionContext;
    /**
     * The light/dark mode the app should render in — the host's resolved
     * scheme. Pushed on load and on every change so a host theme toggle
     * restyles the app without reloading the iframe. Bundles built before the
     * SDK understood the message ignore it.
     */
    colorScheme: AppColorScheme;
    /**
     * The host's AI analysis of the current view, pushed into the app on
     * change and whenever the SDK asks. Null when the feature is off; the
     * app's `useInsights()` then stays idle.
     */
    insights?: DataAppInsightsPayload | null;
    /** The viewer clicked an analysis action the app rendered. */
    onInsightAction?: (action: DataAppInsightAction) => void;
    /** The app subscribed to analysis: it renders `useInsights`/`useAiPrompt`. */
    onInsightsInUse?: () => void;
    /** Author guidance for the analysis model declared in app code, or null
     *  when the running bundle declares none. */
    onInsightInstructionsChange?: (instructions: string | null) => void;
    /** The org's cap on analysis instructions and instruction-button text. */
    analysisTextMaxChars?: number;
    /** Whether app code asks to analyse on load, or null when the running
     *  bundle declares nothing. */
    onInsightAnalyseOnLoadChange?: (analyseOnLoad: boolean | null) => void;
    /** Which query uuids the app currently has on screen (SDKs that report). */
    onMountedQueriesChange?: (queryUuids: string[]) => void;
    /**
     * The user pressed the capture hotkey (mod+shift+X) while focus was inside
     * the app, where the host page cannot see key presses. Absent = the host
     * offers no capture here and the message is dropped. Bundles built before
     * the SDK forwarded the hotkey never send it.
     */
    onCaptureHotkey?: () => void;
    /**
     * Design Mode's hold key (Option/Alt, on its own) went down or came up
     * while focus was inside the app. Absent = dropped. Bundles built
     * before the SDK forwarded the hold keys never send it.
     */
    onCaptureHold?: (hold: AppSdkCaptureHold) => void;
};

export function useAppSdkBridge({
    iframeRef,
    expectedPreviewOrigin,
    projectUuid,
    appUuid,
    previewToken,
    onQueryEvent,
    onElementSelected,
    onInspectorAvailable,
    onScreenshotAvailable,
    onPdfExportAvailable,
    dashboardFilters,
    invalidateCache,
    capabilities,
    onLineageAvailable,
    onLineageSelected,
    onExternalRequestEvent,
    onAppStateEvent,
    onNewerVersion,
    dataAppVizContext,
    dataAppVizMode = false,
    chartContext,
    rewriteVizUnderlyingDataRequest,
    onVizUnderlyingDataIntent,
    onVizDrillDownIntent,
    onVizPointMenuIntent,
    onVizSubtotalsIntent,
    onUrlStateChange,
    linkPageUrl,
    onSdkManifest,
    onRuntimeError,
    onVizRendered,
    vizRenderId,
    onVizContextRequest,
    deliveryCapture,
    captureRender,
    queryContextOverride,
    colorScheme,
    insights = null,
    onInsightAction,
    onInsightsInUse,
    onInsightInstructionsChange,
    analysisTextMaxChars = DATA_APP_ANALYSIS_TEXT_MAX_CHARS_DEFAULT,
    onInsightAnalyseOnLoadChange,
    onMountedQueriesChange,
    onCaptureHotkey,
    onCaptureHold,
}: UseAppSdkBridgeParams) {
    const lightdashApi = useLightdashApi();
    // What the app last declared, before the org cap; undefined until it does.
    const declaredInstructionsRef = useRef<string | null | undefined>(
        undefined,
    );
    // The org cap can load after the app declared its instructions, and the
    // SDK does not resend them, so reapply it to what was declared.
    useEffect(() => {
        const declared = declaredInstructionsRef.current;
        if (declared === undefined) return;
        onInsightInstructionsChange?.(
            declared?.slice(0, analysisTextMaxChars) ?? null,
        );
        // Only a cap change reapplies; a new callback identity must not re-emit.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [analysisTextMaxChars]);
    // Embed mode adapts the bridge's outgoing fetches in two ways:
    //   - Attaches the embed JWT header in lieu of session cookies
    //     (the parent in embed mode has no session, only the JWT).
    //   - Rewrites `GET /api/v1/user` to the embed-specific user-info
    //     endpoint so that existing data apps built before embedding existed
    //     don't break on `client.auth.getUser()`. The SDK protocol is
    //     unchanged — the rewrite happens entirely on the parent side.
    const {
        embedToken,
        projectUuid: embedProjectUuid,
        dispatchEmbedEvent,
    } = useEmbed();
    const { health, user } = useApp();

    // Maps queryUuid → POST request id. The SDK transport assigns a fresh
    // request id to the POST (`/metric-query`) and again to each GET poll
    // (`/query/{uuid}`), so terminal events emitted from the GET handler
    // would otherwise carry a different id than the pending/running events
    // emitted from the POST handler. We record the mapping when the POST
    // resolves with a queryUuid, then re-key ready/error events to the
    // POST id so consumers can track the full pending → ready/error
    // lifecycle by a single stable id (without this, MinimalApp's
    // in-flight set never drains and the screenshot indicator never
    // mounts).
    const queryUuidToPostIdRef = useRef<Map<string, string>>(new Map());

    // Push the render context into the iframe. Sent in response to the iframe's
    // `viz-context-request` handshake (the renderer mounts after its bundle
    // loads, so a single push on `load` can arrive before its listener exists)
    // and re-sent whenever the context changes. No-op for non-viz apps.
    const pushDataAppVizContext = useCallback(() => {
        if (!dataAppVizContext) return;
        iframeRef.current?.contentWindow?.postMessage(
            {
                type: APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
                ...dataAppVizContext,
                ...(vizRenderId ? { renderId: vizRenderId } : {}),
            },
            '*',
        );
    }, [iframeRef, dataAppVizContext, vizRenderId]);

    // Tell the iframe which scheme to render in. Wildcard target for the same
    // reason as every other outbound message: the sandboxed iframe has an
    // opaque origin, and the payload is a single non-sensitive enum.
    const pushColorScheme = useCallback(() => {
        iframeRef.current?.contentWindow?.postMessage(
            { type: APP_SDK_COLOR_SCHEME_MESSAGE, colorScheme },
            '*',
        );
    }, [iframeRef, colorScheme]);

    // Push the analysis in; the SDK validates the payload on its side.
    // A host with nothing to offer says so, so the app hides its AI controls
    // instead of showing an "Analyse" that the backend would reject.
    const pushInsights = useCallback(() => {
        iframeRef.current?.contentWindow?.postMessage(
            {
                type: APP_SDK_INSIGHTS_MESSAGE,
                payload: insights ?? UNAVAILABLE_INSIGHTS,
            },
            '*',
        );
    }, [iframeRef, insights]);

    const handleMessage = useCallback(
        async (event: MessageEvent) => {
            if (event.source !== iframeRef.current?.contentWindow) return;
            // Sandboxed iframes without `allow-same-origin` report `"null"`
            // as their origin. The `event.source` check above is the strong
            // identity guarantee; this is defence-in-depth for the
            // non-sandboxed dev path.
            if (
                event.origin !== expectedPreviewOrigin &&
                event.origin !== 'null'
            ) {
                return;
            }

            const { data } = event;

            if (data?.type === 'lightdash:sdk:runtime-error') {
                if (
                    typeof data.navigationId === 'string' &&
                    isValidUuid(data.navigationId)
                ) {
                    onRuntimeError?.(data.navigationId);
                }
                return;
            }

            if (data?.type === 'lightdash:inspect:available') {
                onInspectorAvailable?.();
                return;
            }

            if (data?.type === 'lightdash:sdk:manifest') {
                if (!onSdkManifest) return;
                // Untrusted app payload: require sane strings, cap sizes, and
                // drop anything malformed rather than partially trusting it.
                const sdkVersion: unknown = data.sdkVersion;
                const features: unknown = data.features;
                // Fix reporting was added after feature reporting. An older
                // otherwise-valid manifest omits it, which means no fixes are
                // known rather than that its feature report is unusable.
                const fixes: unknown = data.fixes;
                if (
                    typeof sdkVersion !== 'string' ||
                    sdkVersion.length === 0 ||
                    sdkVersion.length > 50 ||
                    !Array.isArray(features) ||
                    features.length > 200 ||
                    !features.every(
                        (f: unknown): f is string =>
                            typeof f === 'string' &&
                            f.length > 0 &&
                            f.length <= 100,
                    )
                ) {
                    return;
                }
                const validFixes =
                    fixes === undefined ||
                    !Array.isArray(fixes) ||
                    fixes.length > 200 ||
                    !fixes.every(
                        (fix: unknown): fix is string =>
                            typeof fix === 'string' &&
                            fix.length > 0 &&
                            fix.length <= 100,
                    )
                        ? []
                        : fixes;
                onSdkManifest({
                    sdkVersion,
                    features,
                    fixes: validFixes,
                    ...(typeof data.navigationId === 'string' &&
                    isValidUuid(data.navigationId)
                        ? { navigationId: data.navigationId }
                        : {}),
                });
                return;
            }

            if (data?.type === 'lightdash:sdk:viz-rendered') {
                if (vizRenderId && data.renderId === vizRenderId) {
                    onVizRendered?.(vizRenderId);
                }
                return;
            }

            if (data?.type === 'lightdash:sdk:screenshot-available') {
                onScreenshotAvailable?.();
                return;
            }

            if (data?.type === 'lightdash:sdk:pdf-export-available') {
                onPdfExportAvailable?.();
                return;
            }

            // Handshake: the iframe's viz renderer asks for the current context
            // once its listener is mounted. Reply with a push (no-op if this
            // isn't a data app viz).
            if (data?.type === APP_SDK_VIZ_CONTEXT_REQUEST_MESSAGE) {
                onVizContextRequest?.();
                pushDataAppVizContext();
                return;
            }

            // Same handshake for the color scheme: the SDK asks as soon as its
            // listener is live, so it can't miss the load-time push.
            if (data?.type === APP_SDK_COLOR_SCHEME_REQUEST_MESSAGE) {
                pushColorScheme();
                return;
            }

            // The one key combination the SDK forwards. It carries no payload,
            // so there is nothing to validate beyond the sender checks above.
            if (data?.type === APP_SDK_CAPTURE_HOTKEY_MESSAGE) {
                onCaptureHotkey?.();
                return;
            }

            if (data?.type === APP_SDK_CAPTURE_HOLD_MESSAGE) {
                const hold = parseCaptureHold(data);
                if (hold) onCaptureHold?.(hold);
                return;
            }

            if (data?.type === APP_SDK_INSIGHTS_REQUEST_MESSAGE) {
                const { inUse, instructions, analyseOnLoad } = data as {
                    inUse?: unknown;
                    instructions?: unknown;
                    analyseOnLoad?: unknown;
                };
                if (inUse === true) {
                    onInsightsInUse?.();
                }
                // App code is untrusted: cap the author guidance here so a
                // runaway string never reaches the analysis request. The
                // declaration is kept so a cap that arrives later reapplies.
                declaredInstructionsRef.current =
                    typeof instructions === 'string'
                        ? instructions
                              .trim()
                              .slice(
                                  0,
                                  DATA_APP_ANALYSIS_TEXT_MAX_CHARS_CEILING,
                              ) || null
                        : null;
                onInsightInstructionsChange?.(
                    declaredInstructionsRef.current?.slice(
                        0,
                        analysisTextMaxChars,
                    ) ?? null,
                );
                onInsightAnalyseOnLoadChange?.(
                    typeof analyseOnLoad === 'boolean' ? analyseOnLoad : null,
                );
                pushInsights();
                return;
            }

            if (data?.type === APP_SDK_INSIGHT_ACTION_MESSAGE) {
                const { action, anomalyId, requestId, instruction, sources } =
                    data as {
                        action?: unknown;
                        anomalyId?: unknown;
                        requestId?: unknown;
                        instruction?: unknown;
                        sources?: unknown;
                    };
                if (action === 'analyse') {
                    onInsightAction?.({ action });
                } else if (
                    (action === 'investigate' || action === 'continue') &&
                    typeof anomalyId === 'string'
                ) {
                    onInsightAction?.({ action, anomalyId });
                } else if (
                    action === 'investigate-instruction' &&
                    typeof requestId === 'string' &&
                    typeof instruction === 'string' &&
                    instruction.trim().length > 0 &&
                    Array.isArray(sources) &&
                    sources.length > 0 &&
                    sources.every(
                        (s): s is { queryUuid: string; label?: unknown } =>
                            typeof (s as { queryUuid?: unknown })?.queryUuid ===
                            'string',
                    )
                ) {
                    // App code is untrusted: cap the instruction here so a
                    // runaway string never reaches the investigation request.
                    onInsightAction?.({
                        action,
                        requestId,
                        instruction: instruction
                            .trim()
                            .slice(0, analysisTextMaxChars),
                        sources: sources.map((s) => ({
                            queryUuid: s.queryUuid,
                            label: typeof s.label === 'string' ? s.label : null,
                        })),
                    });
                } else if (
                    action === 'continue-instruction' &&
                    typeof requestId === 'string'
                ) {
                    onInsightAction?.({ action, requestId });
                }
                return;
            }

            if (data?.type === APP_SDK_MOUNTED_QUERIES_MESSAGE) {
                const { queryUuids } = data as { queryUuids?: unknown };
                if (
                    Array.isArray(queryUuids) &&
                    queryUuids.every((q) => typeof q === 'string')
                ) {
                    onMountedQueriesChange?.(queryUuids);
                }
                return;
            }

            if (data?.type === 'lightdash:inspect:selected') {
                const label = typeof data.label === 'string' ? data.label : '';
                if (label && onElementSelected) {
                    const rect = parseElementRect(data.rect);
                    onElementSelected(rect ? { label, rect } : { label });
                }
                return;
            }

            if (data?.type === 'lightdash:lineage:available') {
                // Only trust announces that carry proof of stamped elements.
                // Legacy SDK bundles announced unconditionally, enabling the
                // Inspect-data toggle in apps where clicks can never resolve.
                const stampCount: unknown = data.stampCount;
                if (typeof stampCount === 'number' && stampCount > 0) {
                    onLineageAvailable?.();
                }
                return;
            }

            if (data?.type === 'lightdash:sdk:url-state-change') {
                if (!onUrlStateChange) return;
                const state: unknown = data.state;
                // Untrusted app payload: accept only a plain object under the
                // size cap, and warn — a silent drop looks like a broken URL.
                const reject = (reason: string) =>
                    console.warn(
                        `[lightdash] Ignoring app URL state update: ${reason}`,
                    );
                if (
                    typeof state !== 'object' ||
                    state === null ||
                    Array.isArray(state)
                ) {
                    reject('not a plain object');
                    return;
                }
                try {
                    if (JSON.stringify(state).length > MAX_URL_STATE_CHARS) {
                        reject(`over ${MAX_URL_STATE_CHARS} chars serialized`);
                        return;
                    }
                } catch {
                    reject('not JSON-serializable');
                    return;
                }
                onUrlStateChange(state as Record<string, unknown>);
                return;
            }

            if (data?.type === 'lightdash:sdk:app-event') {
                // Only an embed has a host page to tell.
                if (!embedToken) return;
                const reject = (reason: string) =>
                    console.warn(`[lightdash] Ignoring app event: ${reason}`);
                const name: unknown = data.name;
                if (
                    typeof name !== 'string' ||
                    name.trim().length === 0 ||
                    name.length > MAX_APP_EVENT_NAME_CHARS
                ) {
                    reject('invalid event name');
                    return;
                }
                let serialized: string | undefined;
                try {
                    serialized = JSON.stringify(data.payload ?? null);
                } catch {
                    serialized = undefined;
                }
                if (serialized === undefined) {
                    reject('payload not JSON-serializable');
                    return;
                }
                if (
                    new TextEncoder().encode(serialized).length >
                    MAX_APP_EVENT_PAYLOAD_BYTES
                ) {
                    reject(
                        `payload over ${MAX_APP_EVENT_PAYLOAD_BYTES} bytes serialized`,
                    );
                    return;
                }
                // Relay what was measured: a structured clone can carry
                // binary data that JSON.stringify counts as `{}`.
                const payload: unknown = JSON.parse(serialized);
                // Fixed outer type: the app picks only the inner name, so it
                // can't pose as one of Lightdash's own events.
                dispatchEmbedEvent(LightdashEventType.AppEvent, {
                    name,
                    payload,
                });
                return;
            }

            if (data?.type === 'lightdash:lineage:selected') {
                const queryUuid =
                    typeof data.queryUuid === 'string' ? data.queryUuid : '';
                if (queryUuid && onLineageSelected) {
                    onLineageSelected({ queryUuid });
                }
                return;
            }

            if (data?.type === 'lightdash:sdk:gsheet-export-request') {
                const req = data as {
                    id: string;
                    title: string;
                    columns: GsheetExportColumn[];
                    rows: GsheetExportRow[];
                };
                const respondGsheet = (resp: {
                    fileUrl?: string;
                    error?: string;
                }) =>
                    iframeRef.current?.contentWindow?.postMessage(
                        {
                            type: 'lightdash:sdk:gsheet-export-response',
                            id: req.id,
                            ...resp,
                        },
                        '*',
                    );
                // Guard against iframe requests that arrive before health/user
                // queries resolve — otherwise the non-null assertions below
                // throw a TypeError that the app developer sees as a generic
                // "Export failed" with no diagnostic.
                if (!health.data || !user.data) {
                    respondGsheet({
                        error: 'Still loading, try again shortly',
                    });
                    return;
                }
                try {
                    const { fileUrl } = await handleGsheetExport(
                        {
                            title: req.title,
                            columns: req.columns,
                            rows: req.rows,
                        },
                        {
                            capability: capabilities?.gsheetExport === true,
                            health: health.data,
                            ability: user.data.ability,
                            projectUuid: projectUuid ?? '',
                            organizationUuid: user.data.organizationUuid ?? '',
                            getAccessToken: () =>
                                getGdriveAccessToken(lightdashApi),
                            triggerLogin: triggerGdriveLogin,
                            lightdashApi: ({ url, method, body }) =>
                                lightdashApi({
                                    url,
                                    method,
                                    body: body ?? undefined,
                                }),
                        },
                    );
                    respondGsheet({ fileUrl });
                } catch (e) {
                    respondGsheet({
                        error: e instanceof Error ? e.message : 'Export failed',
                    });
                }
                return;
            }

            if (data?.type === APP_SDK_APP_STATE_MESSAGE) {
                const req = data as AppStateBridgeRequest;
                // Report the call to the inspector's Requests tab. Base fields
                // are captured up front; every response path funnels through
                // `respondAppState`, which emits the matching terminal event.
                const appStateStartedAt = Date.now();
                const emitAppState = (
                    fields: Partial<AppStateEvent> & {
                        status: AppStateEvent['status'];
                    },
                ) => {
                    onAppStateEvent?.({
                        id: typeof req.id === 'string' ? req.id : '',
                        timestamp: appStateStartedAt,
                        op: typeof req.op === 'string' ? req.op : 'unknown',
                        key: typeof req.key === 'string' ? req.key : null,
                        scope: appStateOpScope(req.op),
                        valueSize: appStateValueSize(req),
                        durationMs: null,
                        errorCode: null,
                        error: null,
                        ...fields,
                    });
                };
                const respondAppState = (response: {
                    result?: unknown;
                    error?: AppStateBridgeError;
                }) => {
                    emitAppState(
                        response.error
                            ? {
                                  status: 'error',
                                  errorCode: response.error.code,
                                  error: response.error.message,
                                  durationMs: Date.now() - appStateStartedAt,
                              }
                            : {
                                  status: 'ready',
                                  durationMs: Date.now() - appStateStartedAt,
                              },
                    );
                    iframeRef.current?.contentWindow?.postMessage(
                        {
                            type: APP_SDK_APP_STATE_RESPONSE_MESSAGE,
                            id: req.id,
                            ...response,
                        },
                        '*',
                    );
                };
                emitAppState({ status: 'pending' });
                // The backend authorizes the viewer against the app and
                // enforces the flag and caps; the host only routes the call.
                const resolved = resolveAppStateRequest(
                    `/api/v1/ee/projects/${projectUuid}/apps/${appUuid}/state`,
                    req,
                );
                if (!resolved) {
                    respondAppState({
                        error: {
                            code: 'invalid',
                            message: 'Unknown app state request',
                        },
                    });
                    return;
                }
                try {
                    const res = await fetch(resolveFetchUrl(resolved.path), {
                        method: resolved.method,
                        headers: {
                            'Content-Type': 'application/json',
                            ...getEmbedAuthHeaders(embedToken),
                        },
                        ...(resolved.body !== undefined
                            ? { body: JSON.stringify(resolved.body) }
                            : {}),
                        // Writes flushed as the page unloads must outlive it.
                        keepalive: resolved.method !== 'GET',
                    });
                    const json = await res.json();
                    if (json.status === 'ok') {
                        respondAppState({
                            result:
                                req.op === 'history'
                                    ? (json.results?.versions ?? [])
                                    : json.results,
                        });
                    } else {
                        respondAppState({
                            error: mapAppStateApiError(res.status, json.error),
                        });
                    }
                } catch (err) {
                    respondAppState({
                        error: {
                            code: 'unavailable',
                            message:
                                err instanceof Error
                                    ? err.message
                                    : 'App state request failed',
                        },
                    });
                }
                return;
            }

            if (data?.type === 'lightdash:sdk:external-fetch') {
                const {
                    id: externalId,
                    alias,
                    method: externalMethod,
                    path: externalPath,
                    query: externalQuery,
                    body: externalBody,
                } = data;

                const respondExternal = (response: {
                    result?: unknown;
                    error?: string;
                }) => {
                    iframeRef.current?.contentWindow?.postMessage(
                        {
                            type: 'lightdash:sdk:external-fetch-response',
                            id: externalId,
                            ...response,
                        },
                        '*',
                    );
                };

                // Report the fetch to the external-requests inspector. Base
                // request fields are captured up front; each call overlays the
                // lifecycle status (and, on settle, the response/duration).
                const startedAt = Date.now();
                const emitExternal = (
                    fields: Partial<ExternalRequestEvent> & {
                        status: ExternalRequestEvent['status'];
                    },
                ) => {
                    onExternalRequestEvent?.({
                        id: externalId,
                        timestamp: startedAt,
                        alias: typeof alias === 'string' ? alias : 'unknown',
                        method: externalMethod === 'POST' ? 'POST' : 'GET',
                        path:
                            typeof externalPath === 'string'
                                ? externalPath
                                : '',
                        query:
                            (externalQuery as
                                | Record<string, string>
                                | undefined) ?? null,
                        requestBody: externalBody ?? null,
                        httpStatus: null,
                        contentType: null,
                        responseBody: null,
                        durationMs: null,
                        error: null,
                        ...fields,
                    });
                };

                emitExternal({ status: 'pending' });

                // Host-supplied chart context only; the backend resolves the
                // alias, attaches secrets, and authorizes this endpoint, so
                // ALLOWED_ROUTES is deliberately not consulted here.
                const externalFetchPath = `/api/v1/ee/projects/${projectUuid}/apps/${appUuid}/external-fetch`;
                const externalFetchBody: ExternalFetchRequest = {
                    connectionAlias: alias,
                    method: externalMethod ?? 'GET',
                    path: externalPath,
                    query: externalQuery,
                    body: externalBody,
                    chartContext,
                };

                try {
                    const res = await fetch(
                        resolveFetchUrl(externalFetchPath),
                        {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                ...getEmbedAuthHeaders(embedToken),
                            },
                            body: JSON.stringify(externalFetchBody),
                        },
                    );
                    const json = await res.json();
                    if (json.status === 'ok') {
                        const result = json.results as
                            | ExternalFetchResponse
                            | undefined;
                        emitExternal({
                            status: 'ready',
                            httpStatus: result?.status ?? null,
                            contentType: result?.contentType ?? null,
                            responseBody: result?.body ?? null,
                            durationMs: Date.now() - startedAt,
                        });
                        respondExternal({ result: json.results });
                    } else {
                        const errorMessage =
                            json.error?.message ??
                            `External fetch failed (${res.status})`;
                        emitExternal({
                            status: 'error',
                            error: errorMessage,
                            durationMs: Date.now() - startedAt,
                        });
                        respondExternal({ error: errorMessage });
                    }
                } catch (err) {
                    const errorMessage =
                        err instanceof Error ? err.message : 'Unknown error';
                    emitExternal({
                        status: 'error',
                        error: errorMessage,
                        durationMs: Date.now() - startedAt,
                    });
                    respondExternal({ error: errorMessage });
                }
                return;
            }

            if (data?.type !== 'lightdash:sdk:fetch') return;

            const { id, metadata } = data;
            let { method, path, body } = data;

            const respond = (response: {
                result?: unknown;
                error?: string;
            }) => {
                // Wildcard targetOrigin — see handleIframeLoad below. The
                // parent's `event.source` and route allowlist do the security
                // work; matching against expectedPreviewOrigin only adds
                // noise from race conditions during iframe (re)mount.
                iframeRef.current?.contentWindow?.postMessage(
                    { type: 'lightdash:sdk:fetch-response', id, ...response },
                    '*',
                );
            };

            // Bridge-only virtual route: the viz posts semantic click intent;
            // the host rewrites it into the real underlying-data request, then
            // the standard pipeline (allowlist, project pinning, auth) applies.
            if (path === APP_SDK_VIZ_UNDERLYING_DATA_PATH) {
                if (!rewriteVizUnderlyingDataRequest) {
                    respond({
                        error: 'Underlying data is not available for this visualization.',
                    });
                    return;
                }
                try {
                    ({ method, path, body } =
                        rewriteVizUnderlyingDataRequest(body));
                } catch (err) {
                    respond({
                        error:
                            err instanceof Error
                                ? err.message
                                : 'Invalid underlying-data request.',
                    });
                    return;
                }
            }

            if (path === APP_SDK_VIZ_UNDERLYING_DATA_OPEN_PATH) {
                if (!onVizUnderlyingDataIntent) {
                    respond({
                        error: 'Underlying data is not available for this visualization.',
                    });
                    return;
                }
                try {
                    onVizUnderlyingDataIntent(body);
                    respond({ result: {} });
                } catch (err) {
                    respond({
                        error:
                            err instanceof Error
                                ? err.message
                                : 'Invalid underlying-data request.',
                    });
                }
                return;
            }

            // Bridge-only virtual route: the viz posts a drill click intent;
            // the host resolves it and opens its drill dialog. Answered here —
            // nothing is forwarded to the API.
            if (path === APP_SDK_VIZ_DRILL_DOWN_PATH) {
                if (!onVizDrillDownIntent) {
                    respond({
                        error: 'Drill-down is not available for this visualization.',
                    });
                    return;
                }
                try {
                    onVizDrillDownIntent(body);
                    respond({ result: {} });
                } catch (err) {
                    respond({
                        error:
                            err instanceof Error
                                ? err.message
                                : 'Invalid drill-down request.',
                    });
                }
                return;
            }

            // Bridge-only virtual route: the viz posts a data-point click;
            // the host renders its native context menu. Answered here —
            // nothing is forwarded to the API.
            if (path === APP_SDK_VIZ_POINT_MENU_PATH) {
                if (!onVizPointMenuIntent) {
                    respond({
                        error: 'The data point menu is not available for this visualization.',
                    });
                    return;
                }
                try {
                    respond({ result: onVizPointMenuIntent(body) });
                } catch (err) {
                    respond({
                        error:
                            err instanceof Error
                                ? err.message
                                : 'Invalid point-menu request.',
                    });
                }
                return;
            }

            if (path === APP_SDK_VIZ_SUBTOTALS_PATH) {
                const unavailable = {
                    error: 'Subtotals are not available for this visualization.',
                };
                if (
                    !dataAppVizMode ||
                    method.toUpperCase() !== 'POST' ||
                    !onVizSubtotalsIntent
                ) {
                    respond(unavailable);
                    return;
                }
                // The failure reason stays in the host; the iframe is untrusted.
                try {
                    respond({ result: await onVizSubtotalsIntent(body) });
                } catch {
                    respond(unavailable);
                }
                return;
            }

            // Host-answered virtual route: only the trimmed chart list leaves
            // the host — space access/member data never enters the iframe.
            if (path === APP_SDK_SPACE_CHARTS_PATH) {
                const request = parseAppSdkSpaceChartsRequest(body);
                if (request === null) {
                    respond({ error: 'Invalid space-charts request.' });
                    return;
                }
                respond({
                    result: await fetchSpaceCharts({
                        projectUuid,
                        spaceRef: request.space,
                        embedToken,
                        appUuid,
                    }),
                });
                return;
            }

            // Host-answered virtual route: only the base table leaves the
            // host, never the explore itself.
            if (path === APP_SDK_EXPLORE_BASE_TABLE_PATH) {
                const request = parseAppSdkExploreBaseTableRequest(body);
                if (request === null) {
                    respond({ error: 'Invalid explore base-table request.' });
                    return;
                }
                const result: AppSdkExploreBaseTableResult = {
                    baseTable: await fetchExploreBaseTable({
                        projectUuid,
                        exploreName: request.exploreName,
                        embedToken,
                        appUuid,
                    }),
                };
                respond({ result });
                return;
            }

            if (!isAllowedAppSdkRoute(method, path)) {
                respond({ error: `Blocked: ${method} ${path}` });
                return;
            }

            const requestProjectUuid = extractAppSdkRouteProjectUuid(path);
            if (
                requestProjectUuid !== null &&
                requestProjectUuid !== projectUuid
            ) {
                respond({
                    error: `Blocked: request targets project ${requestProjectUuid}, but this app belongs to ${projectUuid}`,
                });
                return;
            }

            // Record the pre-stamp body — dashboard filters/invalidateCache/
            // context are per-render decoration, not part of the query's identity.
            if (
                isMetricQueryPost(method, path) ||
                isChartQueryPost(method, path)
            ) {
                deliveryCapture?.onInitiation({
                    requestId: id,
                    method,
                    path,
                    body,
                    label:
                        ((metadata as Record<string, unknown> | undefined)
                            ?.label as string | undefined) ?? null,
                });
            }

            // Stamp dashboard filters, the cache-invalidation flag, and a
            // query-context override onto outgoing query bodies. The backend
            // drops filters whose fields aren't in the query's/chart's
            // explore, so it's safe to send the full set on every call. All
            // three apply to inline metric queries AND linked (/query/chart)
            // charts, so a dashboard filter, refresh, or delivery-capture
            // context reaches linked charts too. App attribution rides on the
            // LightdashAppUuidHeader instead (see the fetch below).
            const stampFilters =
                (isMetricQueryPost(method, path) ||
                    isChartQueryPost(method, path)) &&
                !!dashboardFilters;
            const stampInvalidate =
                (isMetricQueryPost(method, path) ||
                    isChartQueryPost(method, path)) &&
                !!invalidateCache;
            const stampContext =
                (isMetricQueryPost(method, path) ||
                    isChartQueryPost(method, path)) &&
                !!queryContextOverride;
            const effectiveBody =
                stampFilters || stampInvalidate || stampContext
                    ? {
                          ...(body as Record<string, unknown> | undefined),
                          ...(stampFilters ? { dashboardFilters } : {}),
                          ...(stampInvalidate ? { invalidateCache } : {}),
                          ...(stampContext
                              ? { context: queryContextOverride }
                              : {}),
                      }
                    : body;

            // Track metric query submissions
            if (isMetricQueryPost(method, path) && onQueryEvent && body) {
                const query = (body as { query?: Record<string, unknown> })
                    ?.query;
                const sdkLabel = (
                    metadata as Record<string, unknown> | undefined
                )?.label as string | undefined;
                if (query) {
                    onQueryEvent({
                        id,
                        timestamp: Date.now(),
                        label: sdkLabel ?? null,
                        exploreName: (query.exploreName as string) ?? 'unknown',
                        dimensions: (query.dimensions as string[]) ?? [],
                        metrics: (query.metrics as string[]) ?? [],
                        filters: query.filters ?? {},
                        sorts: (query.sorts as unknown[]) ?? [],
                        tableCalculations:
                            (query.tableCalculations as QueryEventTableCalculation[]) ??
                            [],
                        additionalMetrics:
                            (query.additionalMetrics as QueryEventAdditionalMetric[]) ??
                            [],
                        limit: (query.limit as number) ?? 0,
                        queryUuid: null,
                        status: 'pending',
                        rowCount: null,
                        durationMs: null,
                        error: null,
                        rawMetricQuery: query,
                    });
                }
            }

            // In embed mode, rewrite the user-info fetch to the embed
            // endpoint so the SDK's getUser() resolves against the JWT's
            // synthesized user instead of a session-only route.
            const effectivePath =
                embedToken &&
                embedProjectUuid &&
                method.toUpperCase() === 'GET' &&
                path === '/api/v1/user'
                    ? `/api/v1/embed/${embedProjectUuid}/user-info`
                    : path;

            // Emits a terminal `error` QueryEvent re-keyed to the POST id
            // when a metric-query POST fails before the SDK ever gets a
            // queryUuid. Without it, the pending entry stays in
            // MinimalApp's in-flight set forever and the screenshot
            // indicator never mounts. The GET-poll error/ready paths
            // already emit their own terminal events, so this only runs
            // for the POST.
            const emitPostFailure = (errorMessage: string) => {
                if (
                    !isMetricQueryPost(method, path) &&
                    !isChartQueryPost(method, path)
                )
                    return;
                deliveryCapture?.onPostFailure(id, errorMessage);
                if (!onQueryEvent) return;
                onQueryEvent({
                    id,
                    timestamp: Date.now(),
                    label: null,
                    exploreName: '',
                    dimensions: [],
                    metrics: [],
                    filters: {},
                    sorts: [],
                    tableCalculations: [],
                    additionalMetrics: [],
                    limit: 0,
                    queryUuid: null,
                    status: 'error',
                    rowCount: null,
                    durationMs: null,
                    error: errorMessage,
                    rawMetricQuery: null,
                });
            };

            try {
                // SDK embeds: a bare `fetch(path)` resolves against the
                // host's origin, not Lightdash. Rewrite to an absolute URL
                // against the SDK's stashed instance URL when present.
                const res = await fetch(resolveFetchUrl(effectivePath), {
                    method,
                    headers: {
                        ...getAppSdkRequestHeaders(embedToken, appUuid),
                        ...(isMetricQueryPost(method, path)
                            ? {
                                  [LightdashAppPreviewTokenHeader]:
                                      previewToken,
                              }
                            : {}),
                        // The SDK fetches the export's fileUrl from inside
                        // the sandboxed iframe, where session cookies don't
                        // attach — ask the backend for a SIGNED URL that
                        // survives that credential-less fetch.
                        ...(isAppSdkScheduleDownloadRoute(method, path)
                            ? { [LightdashSignedDownloadHeader]: 'true' }
                            : {}),
                    },
                    ...(effectiveBody
                        ? { body: JSON.stringify(effectiveBody) }
                        : {}),
                });

                const json = await res.json();

                if (json.status === 'ok') {
                    if (
                        isMetricQueryPost(method, path) ||
                        isChartQueryPost(method, path)
                    ) {
                        deliveryCapture?.onPostResponse(
                            id,
                            json.results ?? null,
                        );
                    }

                    // Track metric query initiation response (has queryUuid)
                    if (
                        (isMetricQueryPost(method, path) ||
                            isChartQueryPost(method, path)) &&
                        onQueryEvent &&
                        json.results?.queryUuid
                    ) {
                        const initLabel = (
                            metadata as Record<string, unknown> | undefined
                        )?.label as string | undefined;

                        // Displaced by results-cache dedupe (see ref comment
                        // above); `queryUuid: null` avoids masking the real terminal.
                        const displacedId = queryUuidToPostIdRef.current.get(
                            json.results.queryUuid,
                        );
                        if (displacedId !== undefined && displacedId !== id) {
                            onQueryEvent({
                                ...TERMINAL_EVENT_DEFAULTS,
                                id: displacedId,
                                timestamp: Date.now(),
                                queryUuid: null,
                                status: 'ready',
                                rowCount: null,
                                durationMs: null,
                                error: null,
                            });
                        }
                        queryUuidToPostIdRef.current.set(
                            json.results.queryUuid,
                            id,
                        );
                        onQueryEvent({
                            id,
                            timestamp: Date.now(),
                            label: initLabel ?? null,
                            exploreName:
                                json.results?.metricQuery?.exploreName ??
                                'unknown',
                            dimensions:
                                json.results?.metricQuery?.dimensions ?? [],
                            metrics: json.results?.metricQuery?.metrics ?? [],
                            filters: json.results?.metricQuery?.filters ?? {},
                            sorts: json.results?.metricQuery?.sorts ?? [],
                            tableCalculations:
                                json.results?.metricQuery?.tableCalculations ??
                                [],
                            additionalMetrics:
                                json.results?.metricQuery?.additionalMetrics ??
                                [],
                            limit: json.results?.metricQuery?.limit ?? 0,
                            queryUuid: json.results.queryUuid,
                            status: 'running',
                            rowCount: null,
                            durationMs: null,
                            error: null,
                            rawMetricQuery: null,
                            cacheUpdatedTime:
                                json.results.cacheMetadata?.cacheHit &&
                                typeof json.results.cacheMetadata
                                    .cacheUpdatedTime === 'string'
                                    ? json.results.cacheMetadata
                                          .cacheUpdatedTime
                                    : null,
                        });
                    }

                    // Track query result polling responses
                    if (isQueryResultGet(method, path)) {
                        const result = json.results;
                        // Re-key terminal events to the POST id so consumers
                        // see a single stable id across the pending →
                        // ready/error lifecycle. Falls back to the GET id
                        // only if the mapping is missing (shouldn't happen
                        // in normal flow — the POST always runs first).
                        const lifecycleId: string =
                            (result?.queryUuid &&
                                queryUuidToPostIdRef.current.get(
                                    result.queryUuid,
                                )) ??
                            id;
                        if (result?.status === 'ready') {
                            queryUuidToPostIdRef.current.delete(
                                result.queryUuid,
                            );
                            deliveryCapture?.onTerminal(result.queryUuid, {
                                status: 'ready',
                                rowCount: result.totalResults ?? null,
                            });
                            onQueryEvent?.({
                                ...TERMINAL_EVENT_DEFAULTS,
                                id: lifecycleId,
                                timestamp: Date.now(),
                                queryUuid: result.queryUuid,
                                status: 'ready',
                                // Use totalResults (full row count across all
                                // pages), not rows.length (just this page).
                                // The SDK paginates internally — the app sees
                                // every row, so the inspector should too.
                                rowCount: result.totalResults ?? null,
                                durationMs:
                                    result.metadata?.performance
                                        ?.initialQueryExecutionMs ?? null,
                                error: null,
                            });
                        } else if (
                            result?.status === 'error' ||
                            result?.status === 'expired'
                        ) {
                            queryUuidToPostIdRef.current.delete(
                                result.queryUuid,
                            );
                            deliveryCapture?.onTerminal(result.queryUuid, {
                                status: 'error',
                                error: result.error ?? 'Query failed',
                            });
                            onQueryEvent?.({
                                ...TERMINAL_EVENT_DEFAULTS,
                                id: lifecycleId,
                                timestamp: Date.now(),
                                queryUuid: result.queryUuid,
                                status: 'error',
                                rowCount: null,
                                durationMs: null,
                                error: result.error ?? 'Query failed',
                            });
                        }
                    }

                    respond({ result: json.results });
                } else {
                    const errorMessage =
                        json.error?.message ?? `API error (${res.status})`;
                    if (json.error?.data?.code === DATA_APP_NEWER_VERSION_CODE)
                        onNewerVersion?.();
                    // The navbar prompts for personal warehouse credentials
                    if (!embedToken)
                        reportWarehouseCredentialsError(
                            projectUuid,
                            json.error,
                        );
                    emitPostFailure(errorMessage);
                    respond({ error: errorMessage });
                }
            } catch (err) {
                const errorMessage =
                    err instanceof Error ? err.message : 'Unknown error';
                emitPostFailure(errorMessage);
                respond({ error: errorMessage });
            }
        },
        [
            iframeRef,
            expectedPreviewOrigin,
            projectUuid,
            appUuid,
            previewToken,
            onQueryEvent,
            onElementSelected,
            onInspectorAvailable,
            onScreenshotAvailable,
            onPdfExportAvailable,
            dashboardFilters,
            invalidateCache,
            embedToken,
            embedProjectUuid,
            dispatchEmbedEvent,
            capabilities,
            onLineageAvailable,
            onLineageSelected,
            onExternalRequestEvent,
            onAppStateEvent,
            onNewerVersion,
            pushDataAppVizContext,
            rewriteVizUnderlyingDataRequest,
            onVizUnderlyingDataIntent,
            onVizDrillDownIntent,
            onVizPointMenuIntent,
            onVizSubtotalsIntent,
            pushColorScheme,
            onUrlStateChange,
            onSdkManifest,
            onRuntimeError,
            onVizRendered,
            vizRenderId,
            onVizContextRequest,
            dataAppVizMode,
            chartContext,
            health.data,
            user.data,
            deliveryCapture,
            queryContextOverride,
            pushInsights,
            onInsightAction,
            onInsightsInUse,
            onInsightInstructionsChange,
            analysisTextMaxChars,
            onInsightAnalyseOnLoadChange,
            onMountedQueriesChange,
            onCaptureHotkey,
            onCaptureHold,
            lightdashApi,
        ],
    );

    useEffect(() => {
        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [handleMessage]);

    // Re-push on every host theme change so an already-loaded app restyles in
    // place. The initial value also rides in the iframe URL hash, which the SDK
    // applies as the app boots — this message would arrive too late for that.
    useEffect(() => {
        pushColorScheme();
    }, [pushColorScheme]);

    useEffect(() => {
        pushInsights();
    }, [pushInsights]);

    const linksToPage = onUrlStateChange !== undefined && !embedToken;
    const handleIframeLoad = useCallback(() => {
        // `*` because the load event fires once for the initial about:blank
        // (which inherits the parent's origin) and again after the iframe
        // navigates to its actual src. With a specific targetOrigin the
        // first call logs a noisy postMessage warning. The :ready signal
        // carries no sensitive data (the page address has no query), so
        // wildcard is safe here.
        iframeRef.current?.contentWindow?.postMessage(
            {
                type: 'lightdash:sdk:ready',
                // Omitted (not `false`) outside capture modes so old SDKs —
                // which ignore unknown fields — and new SDKs on old hosts
                // both default to `useDeliveryRender() === false`.
                ...(captureRender ? { deliveryRender: true } : {}),
                // Lets the SDK address app-scoped routes (AI prompts).
                ...(appUuid ? { appUuid } : {}),
                // Negotiates the space-charts virtual route: SDKs only call
                // it on hosts that announce it, so `useSpaceCharts` can
                // report `available: false` on older hosts instead of
                // hitting a blocked route.
                spaceCharts: true,
                // Where the page URL is the app's link, the app can link to
                // its other views (`useAppLink`). Not in an embed: the page
                // there is ours, inside someone else's.
                ...(linksToPage
                    ? { pageUrl: linkPageUrl ?? readAppPageUrl() }
                    : {}),
            },
            '*',
        );
        pushColorScheme();
        pushInsights();
    }, [
        iframeRef,
        pushColorScheme,
        pushInsights,
        captureRender,
        appUuid,
        linksToPage,
        linkPageUrl,
    ]);

    // Re-push the render context whenever the host's field mapping or rows
    // change, so an already-loaded iframe re-renders live. The initial delivery
    // is driven by the iframe's `viz-context-request` handshake, so no push on
    // `load` is needed here.
    useEffect(() => {
        pushDataAppVizContext();
    }, [pushDataAppVizContext]);

    const enableInspector = useCallback(() => {
        iframeRef.current?.contentWindow?.postMessage(
            { type: 'lightdash:inspect:enable' },
            '*',
        );
    }, [iframeRef]);

    const disableInspector = useCallback(() => {
        iframeRef.current?.contentWindow?.postMessage(
            { type: 'lightdash:inspect:disable' },
            '*',
        );
    }, [iframeRef]);

    const enableLineage = useCallback(() => {
        iframeRef.current?.contentWindow?.postMessage(
            { type: 'lightdash:lineage:enable' },
            '*',
        );
    }, [iframeRef]);

    const disableLineage = useCallback(() => {
        iframeRef.current?.contentWindow?.postMessage(
            { type: 'lightdash:lineage:disable' },
            '*',
        );
    }, [iframeRef]);

    const highlightLineage = useCallback(
        (queryUuid: string | null) => {
            iframeRef.current?.contentWindow?.postMessage(
                { type: 'lightdash:lineage:highlight', queryUuid },
                '*',
            );
        },
        [iframeRef],
    );

    return {
        handleIframeLoad,
        enableInspector,
        disableInspector,
        enableLineage,
        disableLineage,
        highlightLineage,
    };
}
