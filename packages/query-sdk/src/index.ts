// Query builder
export { query } from './query';
export { savedChart, type SavedChartQuery } from './savedChart';
export type { SavedChartVisualization } from './types';

// Drill-down helper
export { drillDown } from './drillDown';

// Client
export { createClient, LightdashClient } from './client';

// React hook
export { useLightdash } from './useLightdash';

// Provider
export { LightdashProvider, useLightdashClient } from './LightdashProvider';

// Transports
export {
    createApiTransport,
    LightdashApiError,
    SpaceChartsUnsupportedError,
    type FetchAdapter,
} from './apiTransport';
export { createPostMessageTransport } from './postMessageTransport';

export { resolveColumnUrls, type ResolvedColumnUrl } from './columnUrls';

// Feature manifest (also exported via the "./features" subpath for hosts)
export {
    SDK_FEATURES,
    SDK_FEATURE_KEYS,
    SDK_FIXES,
    SDK_FIX_KEYS,
    SDK_FEATURE_TARGETS,
    SDK_MANIFEST_MESSAGE_TYPE,
    type SdkFeature,
    type SdkFeatureTarget,
    type SdkFix,
    type SdkManifestMessage,
} from './features';

// Types
export type {
    AdditionalMetric,
    AiPromptRequest,
    AiPromptResult,
    Column,
    ColumnType,
    ColumnUrl,
    CustomDimension,
    DateRangeParameterValue,
    DownloadResultsFileType,
    DownloadResultsLimit,
    DownloadResultsOptions,
    DownloadResultsResult,
    DownloadResultsValues,
    DownloadUnderlyingDataOptions,
    ExternalFetchMethod,
    ExternalFetchOptions,
    ExternalFetchResult,
    Filter,
    FilterOperator,
    FilterValue,
    FormatFunction,
    LightdashClientConfig,
    LightdashUser,
    MetricType,
    ParametersValuesMap,
    ParameterValue,
    QueryDefinition,
    QueryResult,
    QueryResultTruncation,
    Row,
    Sort,
    TableCalculation,
    Transport,
    UnitOfTime,
    UnderlyingDataOptions,
    UnderlyingDataResult,
} from './types';

export type {
    SdkExternalFetchRequest,
    SdkExternalFetchResponse,
    SdkFetchRequest,
    SdkFetchResponse,
    SdkReadyMessage,
    SdkScreenshotAvailableMessage,
    SdkScreenshotRequest,
    SdkScreenshotResponse,
    SdkGsheetExportRequest,
    SdkGsheetExportResponse,
    SdkGsheetExportColumn,
    SdkGsheetExportColumnType,
    SdkGsheetExportRow,
} from './postMessageTransport';

// Element inspector (click-to-edit) — protocol types for parent bridge.
export type {
    InspectAvailableMessage,
    InspectSelectedMessage,
} from './inspector';

// Scheduled-delivery declarations (data apps)
export { useDelivery } from './delivery';
export type { DeliveryQuery } from './delivery';

// Google Sheets export (data apps)
export { exportToSheets } from './exportToSheets';
export type {
    ExportToSheetsOptions,
    ExportToSheetsResult,
} from './exportToSheets';

// Data app viz render context (host-pushed rows + field mapping + config options)
export {
    VizContextProvider,
    useVizContext,
    getFormatted,
    getRaw,
    getFieldLabel,
    resolveSeriesColor,
    resolveValueColor,
} from './vizContext';
export type {
    VizContext,
    VizContextCell,
    VizContextOptionValue,
    VizContextPivotDetails,
    VizContextRow,
    VizSubtotals,
    VizFieldFormat,
    VizFieldMetadata,
    VizUnderlyingData,
    VizDrillDown,
    DataAppVizContextMessage,
    VizContextRequestMessage,
} from './vizContext';

// Host light/dark mode (seeded from the iframe URL, updated by the host)
export { useColorScheme } from './colorScheme';
export type {
    HostColorScheme,
    HostColorSchemeMessage,
    HostColorSchemeRequestMessage,
} from './colorScheme';

// Delivery/preview capture flag (true when the host is capturing this render
// for a scheduled delivery or its preview, not an interactive load)
export { isDeliveryRender, useDeliveryRender } from './deliveryRender';

// Shareable URL state (seeded from and written back to the host page URL)
export { useUrlState } from './urlState';
export type { SdkUrlStateChangeMessage, UrlStateMap } from './urlState';

// Links between views of one app (a real href, so new-tab clicks work)
export { AppLink, useAppLink } from './appLink';
export type { AppLinkProps, AppLinkState } from './appLink';

// Events to the page embedding the app (data apps)
export { emitEvent } from './hostEvents';
export type { SdkAppEventMessage } from './hostEvents';

// Durable app state (saved by Lightdash per person or shared by every viewer)
export {
    AppStateError,
    useAppState,
    useSharedAppState,
    matchesDefaultShape,
} from './appState';
export type {
    AppStateMeta,
    AppStateOptions,
    AppStateScope,
    SharedAppStateMeta,
} from './appState';
export type {
    AppStateAuthor,
    AppStateErrorCode,
    AppStateErrorPayload,
    AppStateHistoryAuthor,
    AppStateHistoryEntry,
    AppStateHistoryOptions,
    AppStateSharedEntry,
    AppStateSnapshot,
    AppStateTransport,
    AppStateUserEntry,
} from './types';
export type {
    SdkAppStateOp,
    SdkAppStateRequest,
    SdkAppStateResponse,
} from './postMessageTransport';

// Free-form AI prompts over loaded results (data apps)
export { useAiPrompt } from './aiPrompt';
export type { AiPrompt, AiPromptOptions, AiPromptSource } from './aiPrompt';

// Saved AI commentary shared between viewers, keyed by selection (data apps)
export {
    commentarySelectionKey,
    useSharedAiCommentary,
} from './sharedAiCommentary';
export type {
    SharedAiCommentary,
    SharedAiCommentaryOptions,
    SharedAiCommentaryValue,
} from './sharedAiCommentary';

// List the saved charts the viewer can see in a space (data apps)
export { useSpaceCharts } from './spaceCharts';
export type { SpaceCharts } from './spaceCharts';
export type { SpaceChartsResult, SpaceChartSummary } from './types';

// AI analysis pushed by the host (data apps)
export { useInsights } from './insights';
export type {
    Insight,
    InsightInvestigation,
    InsightSeverity,
    InsightsPayload,
    InsightsStatus,
    QueryInsights,
    ViewInsights,
    ViewInsightsOptions,
} from './insights';

// Agent investigations of author-written instructions (data apps)
export { useInvestigation } from './insights';
export type {
    Investigation,
    InvestigationOptions,
    InvestigationSource,
} from './insights';

export { createGradientColorScale } from './gradientColorScale';
export type { VizGradientValue } from './gradient';
