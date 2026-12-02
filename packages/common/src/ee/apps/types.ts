import { z } from 'zod';
import { type AgentIdentityClaim } from '../../types/agentIdentity';
import { type ReadyQueryResultsPage } from '../../types/api';
import { type ApiSuccess, type ApiSuccessEmpty } from '../../types/api/success';
import { type UUID } from '../../types/api/uuid';
import { type ContentVerificationInfo } from '../../types/contentVerification';
import {
    type DashboardConfig,
    type DashboardTab,
    type DashboardTile,
} from '../../types/dashboard';
import { type CustomFormat } from '../../types/field';
import { type DashboardFilters } from '../../types/filter';
import {
    type KnexPaginateArgs,
    type KnexPaginatedData,
} from '../../types/knex-paginate';
import { type MetricQuery } from '../../types/metricQuery';
import { type DashboardParameters } from '../../types/parameters';
import { type ResultRow } from '../../types/results';
import {
    type ChartConfig,
    type DataAppVizFieldMapping,
    type SavedChart,
} from '../../types/savedCharts';
import assertUnreachable from '../../utils/assertUnreachable';
import { isHexCodeColor } from '../../utils/colors';
import { toLlmJsonSchema } from '../../utils/zodJsonSchema';
import { type ChartTypeIcon } from './chartTypeIcons';
import { type DataAppConsumerAccess } from './consumerAccess';
import {
    type DataAppVizConfigOption,
    type DataAppVizOptionValue,
    type DataAppVizPaletteDeclaration,
} from './dataAppVizConfigOptions';
import { type DataAppVizPreview } from './preview';

export type {
    DataAppVizConfigOption,
    DataAppVizConfigOptionType,
    DataAppVizGradientValue,
    DataAppVizOptionValue,
    DataAppVizPaletteDeclaration,
} from './dataAppVizConfigOptions';

/**
 * Ordered pipeline stages. Index position determines progression — used to
 * skip completed stages when a build is retried after a worker crash.
 * 'ready' is included as the final stage; 'error' is terminal but not a
 * stage (not reachable through normal progression). 'compact' is optional —
 * most builds go straight from 'catalog' to 'generating'.
 */
export const APP_VERSION_STAGE_ORDER = [
    'pending',
    'sandbox',
    'catalog',
    'compact',
    'generating',
    'building',
    'packaging',
    'ready',
] as const;

export const APP_VERSION_TERMINAL_STATUSES = ['ready', 'error'] as const;

/**
 * Outcome of the compact stage. 'failed' — the agent reported it could not
 * summarize. 'error' — the call produced no verdict (config, sandbox, timeout).
 */
export type DataAppCompactionResult =
    | 'success'
    | 'failed'
    | 'error'
    // an earlier attempt compacted, its outcome died with the pod
    | 'interrupted';

/**
 * Error message stamped on a version when the user cancels its build. There is
 * no dedicated 'cancelled' status — cancellation is an 'error' carrying this
 * marker, which the pipeline also reads to detect that a previous prompt was
 * cancelled mid-generation.
 */
export const APP_VERSION_CANCELLED_BY_USER = 'Cancelled by user';

export type AppVersionStatus =
    | (typeof APP_VERSION_STAGE_ORDER)[number]
    | 'error';

export const isAppVersionInProgress = (status: AppVersionStatus): boolean =>
    !(APP_VERSION_TERMINAL_STATUSES as readonly string[]).includes(status);

/**
 * Data apps are created with an empty name and only get an auto-generated
 * title after their first version builds successfully. If that build never
 * completes the name stays blank. Everywhere an app name is shown to the user,
 * fall back to a stable, identifiable placeholder instead of rendering nothing
 * — the uuid suffix keeps two unnamed apps distinguishable. Use this as the
 * single source of truth so the convention stays consistent across the UI.
 */
export const getAppDisplayName = (name: string, appUuid: string): string =>
    name.trim().length > 0 ? name : `Untitled app ${appUuid.slice(0, 8)}`;

export type ApiGenerateAppResponse = ApiSuccess<{
    appUuid: string;
    version: number;
}>;

export type ApiAppFileUploadResponse = ApiSuccess<{
    fileId: string;
    /** @deprecated Same value as `fileId` — kept while older frontends read it. */
    imageId: string;
    /** Sanitized original filename, canonicalized server-side. */
    filename: string;
    /** Normalized MIME type as stored on the staged S3 object. */
    mimeType: string;
}>;

/** One spoken word from a Design Mode recording, timed from the start of its audio. */
export type CaptureTranscriptWord = {
    startMs: number;
    endMs: number;
    text: string;
};

export type ApiCaptureTranscriptResponse = ApiSuccess<{
    words: CaptureTranscriptWord[];
}>;

/** @deprecated Use ApiAppFileUploadResponse. */
export type ApiAppImageUploadResponse = ApiAppFileUploadResponse;

/**
 * Attachment cap per generation/iteration request. Shared by the frontend
 * composer and the backend validator so the limits can't drift apart.
 */
export const MAX_APP_FILES_PER_VERSION = 10;

/** Starter template for a single-tile renderer that emits a typed viz schema. */
export const DATA_APP_VIZ_TEMPLATE = 'data_app_viz' as const;

export const DATA_APP_TEMPLATES = [
    'dashboard',
    'slideshow',
    'pdf',
    'custom',
    DATA_APP_VIZ_TEMPLATE,
] as const;
export type DataAppTemplate = (typeof DATA_APP_TEMPLATES)[number];

export const DATA_APP_CREATION_EXPERIENCES = [
    'app_builder',
    'explorer_chart_config',
    'chart_type_builder',
    'ai_agent',
    'mcp',
] as const;
export type DataAppCreationExperience =
    (typeof DATA_APP_CREATION_EXPERIENCES)[number];

/** Coding agent used inside the data-app sandbox. */
export const DATA_APP_CODING_AGENTS = ['claude', 'codex'] as const;
export type DataAppCodingAgent = (typeof DATA_APP_CODING_AGENTS)[number];

/**
 * Claude model used to generate / iterate the data app inside the sandbox.
 * Mapped to the Claude CLI's `--model <alias>` flag verbatim. Persisted
 * per-version on `AppVersionResources.claudeModel` so the user can switch
 * mid-iteration without losing the record of which model built which version.
 */
export const DATA_APP_CLAUDE_MODELS = ['opus', 'sonnet', 'haiku'] as const;
export type DataAppClaudeModel = (typeof DATA_APP_CLAUDE_MODELS)[number];
export const DEFAULT_DATA_APP_CLAUDE_MODEL: DataAppClaudeModel = 'sonnet';

/**
 * Codex model used to generate / iterate the data app inside the sandbox.
 * These are passed to `codex exec --model` verbatim. Kept separate from the
 * Claude model contract because Claude visibility is managed by org admins,
 * while Codex currently exposes this fixed instance-level set.
 */
export const DATA_APP_CODEX_MODELS = [
    'gpt-5.6-sol',
    'gpt-5.6-terra',
    'gpt-5.6-luna',
] as const;
export type DataAppCodexModel = (typeof DATA_APP_CODEX_MODELS)[number];
export const DEFAULT_DATA_APP_CODEX_MODEL: DataAppCodexModel = 'gpt-5.6-terra';

export type DataAppCodingAgentModel = DataAppClaudeModel | DataAppCodexModel;

/**
 * Reasoning effort passed to the Claude CLI as `--effort`. Resolved from the
 * app's template and version when the generation job is enqueued.
 */
export type DataAppClaudeEffort = 'low' | 'high';

/**
 * Org-admin control over which Data App Claude models users can pick.
 * A model is hidden only when explicitly set to `false`; an absent key (or a
 * null/undefined visibility map) defaults to visible.
 */
export type DataAppModelVisibility = Partial<
    Record<DataAppClaudeModel, boolean>
>;

export const getVisibleDataAppClaudeModels = (
    visibility: DataAppModelVisibility | null | undefined,
): DataAppClaudeModel[] =>
    DATA_APP_CLAUDE_MODELS.filter((model) => visibility?.[model] !== false);

/**
 * Fallback preference when the default model is unavailable. Deliberately NOT
 * `DATA_APP_CLAUDE_MODELS` order: that list is ordered by capability for
 * display (Opus first), and reusing it here would promote a request to the
 * most expensive model when an admin hides Sonnet — turning a cost-control
 * action into a cost increase. Ordered by ascending cost instead.
 */
const DATA_APP_CLAUDE_MODEL_FALLBACK_ORDER: readonly DataAppClaudeModel[] = [
    'sonnet',
    'haiku',
    'opus',
];

/**
 * The model to use when the caller doesn't specify one. Prefers
 * `DEFAULT_DATA_APP_CLAUDE_MODEL`, then the cheapest remaining visible model,
 * so hiding the system default never leaves nothing selectable and never
 * silently upgrades the user to a pricier model. Returns `null` only when
 * every model has been hidden (rejected at write time — see
 * AiOrganizationSettingsService).
 */
export const resolveDefaultDataAppClaudeModel = (
    visibleModels: readonly DataAppClaudeModel[],
): DataAppClaudeModel | null => {
    if (visibleModels.includes(DEFAULT_DATA_APP_CLAUDE_MODEL)) {
        return DEFAULT_DATA_APP_CLAUDE_MODEL;
    }
    return (
        DATA_APP_CLAUDE_MODEL_FALLBACK_ORDER.find((model) =>
            visibleModels.includes(model),
        ) ?? null
    );
};

export const resolveDefaultVisibleDataAppClaudeModel = (
    visibility: DataAppModelVisibility | null | undefined,
): DataAppClaudeModel | null =>
    resolveDefaultDataAppClaudeModel(getVisibleDataAppClaudeModels(visibility));

/**
 * A saved-chart reference attached to a generation request.
 * `includeSampleData` is opt-in per chart: when true the backend runs the
 * underlying metric query and inlines a small sample of rows into the
 * sandbox so Claude can see actual values (e.g. "season 2026 only").
 */
export type AppChartReference = {
    uuid: string;
    includeSampleData: boolean;
    /** When true the app runs this chart live by UUID (linked) instead of
     *  copying its metric query inline. Optional for backwards compatibility —
     *  omitted (older clients) is treated as false (copy) on the server. */
    linkLive?: boolean;
};

/**
 * A dashboard reference attached to a generation request. The dashboard is
 * expanded server-side into its chart tiles. When `includeSampleData` is
 * true, every resolved chart in the dashboard receives a sample.
 */
export type AppDashboardReference = {
    uuid: string;
    includeSampleData: boolean;
};

/**
 * Structural snapshot of an attached dashboard, written into the sandbox so
 * the agent can recreate the dashboard's design — tabs, tile layout, filters —
 * instead of inventing a layout from the flattened chart queries. Built
 * server-side at enqueue time from the resolved dashboard.
 */
export type DashboardBlueprint = {
    dashboardUuid: string;
    name: string;
    description: string | null;
    /** Sorted by `order`. Empty when the dashboard has no tabs. */
    tabs: DashboardTab[];
    /** Tile positions use the dashboard's 36-column grid: `x`/`w` are column
     *  units, `y`/`h` are row units. `tabUuid` links a tile to its tab. Chart
     *  tiles carry `properties.savedChartUuid` — the same uuid as the matching
     *  ChartReference in the sandbox. */
    tiles: DashboardTile[];
    filters: DashboardFilters;
    parameters: DashboardParameters | null;
    config: DashboardConfig | null;
};

/**
 * An external connection attached to a generation request. Linked to the app
 * (under `alias`) server-side at creation — before the catalog stage — so the
 * generated app can call it via `client.externalFetch(alias, …)`. Validated
 * (must belong to the app's project) before linking.
 */
export type AppExternalConnectionReference = {
    externalConnectionUuid: string;
    alias: string;
};

/**
 * A clarifying question the backend posed to the user before the build, paired
 * with the user's answer. Persisted on the version's `resources.clarifications`
 * so the chat can render them as a structured Q&A card on the user message.
 */
export type AppClarification = {
    question: string;
    answer: string;
};

/**
 * Fold clarifications into the prompt sent to the sandbox. The persisted
 * prompt stays as the user's original words — clarifications travel
 * separately on `resources.clarifications` for chat rendering.
 */
export const formatPromptWithClarifications = (
    prompt: string,
    clarifications: AppClarification[] | undefined,
): string => {
    if (!clarifications || clarifications.length === 0) return prompt;
    const qa = clarifications
        .map(
            (c, i) =>
                `${i + 1}. Q: ${c.question.trim()}\n   A: ${c.answer.trim()}`,
        )
        .join('\n');
    return `${prompt}\n\nClarifications:\n${qa}`;
};

/** Chart-builder context sent to the coding agent for one build only. */
export type AppVizBuildContext = {
    schema?: DataAppVizSchema;
    fieldMapping?: DataAppVizFieldMapping;
    elementReferences?: string[];
    sampleRows?: Record<string, string>[];
};

export const MAX_APP_VIZ_BUILD_SAMPLE_ROWS = 10;
export const MAX_APP_VIZ_BUILD_SAMPLE_FIELDS = 20;
export const MAX_APP_VIZ_BUILD_SAMPLE_CELL_CHARS = 500;
export const MAX_APP_VIZ_BUILD_ELEMENT_REFS = 5;

export type GenerateAppRequestBody = {
    prompt: string;
    template?: DataAppTemplate; // starter template selected on app creation; ignored on iteration
    /** Transient chart context; never stored in an app version's prompt. */
    vizContext?: AppVizBuildContext;
    // Product surface that submitted this version's AI generation. Optional for
    // API compatibility; older callers remain unattributed.
    creationExperience?: DataAppCreationExperience;
    /** @deprecated Use `fileIds` — kept while older frontends send it. */
    imageIds?: string[];
    // Staged attachment ids (images, PDFs, text files) in display order.
    // Uploaded beforehand via the upload-file endpoint.
    fileIds?: string[];
    appUuid?: string; // pre-generated UUID so files can be scoped to the app in S3
    charts?: AppChartReference[]; // saved charts to resolve, optionally with sample rows
    dashboard?: AppDashboardReference; // dashboard — resolved server-side to its chart tiles
    clarifications?: AppClarification[]; // pre-build Q&A folded into the prompt server-side
    // Optional target space. When set, the app is created with `space_uuid`
    // populated and the caller must have manage rights on that space (space
    // EDITOR/ADMIN, or project admin). When omitted, the app is created as
    // personal and can be moved into a space later.
    spaceUuid?: string;
    // Claude model to use for this version's generation. Defaults to
    // DEFAULT_DATA_APP_CLAUDE_MODEL on the backend when absent. Can be
    // switched between iterations — `claude --continue` keeps the prior
    // conversation context but accepts a fresh `--model` flag per turn.
    claudeModel?: DataAppClaudeModel;
    // Codex model to use when APPS_CODING_AGENT=codex. Defaults to
    // DEFAULT_DATA_APP_CODEX_MODEL on the backend when absent.
    codexModel?: DataAppCodexModel;
    // Theme (org design) to apply to this app's source tree and system
    // prompt. On initial creation, omit to use the org default, null for no
    // theme, or pass a uuid for a specific theme. On iteration, omit to
    // inherit the current app theme; pass a uuid/null to change the app theme
    // and run a style-only rebuild.
    designUuid?: string | null;
    // External connections to link to the app before the catalog stage of this
    // build, so the generated app can call them via client.externalFetch.
    // Applied on both creation and iteration (linking is idempotent), validated
    // server-side (must belong to the project), and gated on the external-access
    // feature flag.
    externalConnections?: AppExternalConnectionReference[];
};

export type ApiClarifyAppRequest = {
    prompt: string;
    template?: DataAppTemplate;
    // Resources the user has already attached in the picker. The clarifier
    // resolves them lightly (names + explore only — no sample queries, no S3
    // image reads) and surfaces them to the LLM so it doesn't ask "which
    // chart?" when the user already pinned one. `includeSampleData` on the
    // refs is ignored at this stage; sample rows don't change *whether* a
    // question is worth asking.
    charts?: AppChartReference[];
    dashboard?: AppDashboardReference;
    /** @deprecated Use `fileIds` — kept while older frontends send it. */
    imageIds?: string[];
    fileIds?: string[];
};

/** A pre-build question with the answers the user is most likely to give. */
export type AppClarifyQuestion = {
    question: string;
    /** Short likely answers, most likely first; empty when only free text fits. */
    options: string[];
};

export type AppClarifyResult = {
    /** @deprecated Read `items`; kept for clients that predate suggested answers. */
    questions: string[];
    items: AppClarifyQuestion[];
};

export type ApiClarifyAppResponse = ApiSuccess<AppClarifyResult>;

export type ApiPreviewTokenResponse = ApiSuccess<{
    token: string;
}>;

export type AppVersionImageResource = {
    imageId: string;
};

/**
 * A non-image file attached to a generation request (JSON, Tableau workbook,
 * markdown, code, PDF…). Filename and MIME type are canonicalized server-side
 * from the staged S3 object at version creation, so the chat can render a
 * named chip without touching S3.
 */
export type AppVersionFileResource = {
    fileId: string;
    filename: string;
    mimeType: string;
};

export type AppVersionChartResource = {
    chartUuid: string;
    chartName: string;
    chartKind: string | null;
    /** Whether this chart was attached as a live link — persists the linked
     *  chip indicator across reloads. Optional for backwards compatibility. */
    linkLive?: boolean;
};

export type AppVersionExternalConnectionResource = {
    externalConnectionUuid: string;
    name: string;
    alias: string;
};

export type AppVersionDesignSnapshot = {
    designUuid: string;
    name: string;
    fileCount: number;
};

export type AppVersionResources = {
    images: AppVersionImageResource[];
    // AI-generation surface for this version. Optional for versions built
    // before creation-experience tracking and for non-generated versions.
    creationExperience?: DataAppCreationExperience;
    // Non-image attachments. Optional for backwards compatibility — versions
    // built before file uploads shipped only carry `images`.
    files?: AppVersionFileResource[];
    charts: AppVersionChartResource[];
    externalConnections?: AppVersionExternalConnectionResource[];
    dashboardName: string | null;
    // Uuid of the attached dashboard, so later features can re-resolve its
    // structure (the name alone is ambiguous). Optional for backwards
    // compatibility — versions built before dashboard blueprints shipped
    // don't carry the field.
    dashboardUuid?: string | null;
    // Pre-build Q&A captured at the time of generation. Persisted alongside
    // the prompt so the chat history can render the clarifications as their
    // own card on the user message — rather than mashing them into the
    // prompt text. Empty array when the user skipped or wasn't asked.
    clarifications: AppClarification[];
    // Claude model the user picked for this version (sonnet / haiku).
    // Optional for backwards compatibility — versions built before the picker
    // shipped don't carry the field; readers should fall back to
    // DEFAULT_DATA_APP_CLAUDE_MODEL.
    claudeModel?: DataAppClaudeModel;
    // Codex model picked for this version. Separate from claudeModel so the
    // existing Claude visibility and history contract stays unchanged.
    codexModel?: DataAppCodexModel;
    // Snapshot of the theme used to generate this version (org design). Null
    // when no theme was applied. Captured at generation time so the chat
    // history reflects which theme was active even if it was later renamed
    // or deleted.
    design?: AppVersionDesignSnapshot | null;
    // The viz declaration (fields + configOptions) for a data_app_viz version,
    // sourced from app_versions.viz_schema. Null/absent for non-viz versions or
    // versions whose generation emitted no valid schema. Optional for rows
    // predating this field.
    vizSchema?: DataAppVizSchema | null;
    vizPreview?: DataAppVizPreview | null;
};

export type AppVersionDependencyEntry = {
    name: string;
    version: string;
};

// Persisted on app_versions.dependencies (jsonb). Null on the row = the
// version builds with the template dependency set.
export type AppVersionDependencies = {
    // Packages that differ from the template baseline (new or version override).
    custom: AppVersionDependencyEntry[];
    // sha256 of the stored pnpm-lock.yaml, for integrity checks.
    lockfileHash: string;
};

export type ApiAppImageUrlResponse = ApiSuccess<{
    imageUrl: string;
}>;

export type ApiAppThumbnailUrlResponse = ApiSuccess<{
    thumbnailUrl: string;
}>;

// What produced a narration entry: a pipeline stage label, a summarized
// thinking snippet from the generation stream, or a tool-activity status.
// The chat UI renders 'thinking' (Reasoning row) and 'tool' (Activity row);
// 'stage' entries are stored but filtered out of API responses.
export type AppVersionStatusHistoryEntryKind = 'stage' | 'thinking' | 'tool';

// One narration message recorded while a version was building. Persisted on
// app_versions.status_history (jsonb) so the full chain survives the poll
// cadence and page reloads.
export type AppVersionStatusHistoryEntry = {
    message: string;
    // ISO-8601, stamped when the message was recorded.
    timestamp: string;
    kind: AppVersionStatusHistoryEntryKind;
};

/** What started a data app thread. */
export const APP_THREAD_ORIGINS = ['builder', 'ai_thread', 'import'] as const;
export type AppThreadOrigin = (typeof APP_THREAD_ORIGINS)[number];

/** One conversation between the user and the coding agent on a data app. */
export type AppThread = {
    uuid: string;
    // 1-based, unique per app; the highest number is the current thread.
    number: number;
    createdAt: Date;
};

export type ApiAppVersionSummary = {
    agentIdentity?: AgentIdentityClaim | null;
    version: number;
    // Thread the version's prompt was made in. Versions predating threads
    // read back under thread 1.
    threadUuid: string;
    threadNumber: number;
    prompt: string;
    status: AppVersionStatus;
    statusMessage: string | null;
    // Accumulated build narration, oldest first — live and after completion.
    // Server-filtered before serving; see filterStatusHistoryForApi.
    statusHistory: AppVersionStatusHistoryEntry[];
    // Detailed failure reason (e.g. the build's stderr) when `status` is
    // `error`; null otherwise. `statusMessage` carries the short user-facing
    // line (e.g. "Build failed"); this carries the why.
    error: string | null;
    createdAt: Date;
    // When the version last transitioned (e.g. into `ready` or `error`).
    // The chat UI shows this as the assistant-reply timestamp so it reflects
    // when the build actually completed, not when the prompt was submitted.
    statusUpdatedAt: Date | null;
    // Author of the version (the user who submitted the prompt). `null`
    // only when the underlying user row is missing (hard-deleted user) —
    // `created_by_user_uuid` itself is non-null on the row.
    createdByUser: {
        userUuid: string;
        firstName: string;
        lastName: string;
    } | null;
    resources: AppVersionResources | null;
    // Whether the version has a thumbnail to read.
    hasThumbnail: boolean;
    // Declared-dependency summary when the version was uploaded with a custom
    // dependency set; absent for template-dependency versions.
    dependencies?: { custom: AppVersionDependencyEntry[] };
};

export type ApiGetAppResponse = ApiSuccess<{
    appUuid: string;
    name: string;
    description: string;
    createdByUserUuid: string;
    spaceUuid: string | null;
    spaceName: string | null;
    // The stored template flavor; null for "Custom" or apps predating template persistence.
    template: Exclude<DataAppTemplate, 'custom'> | null;
    pinnedListUuid: string | null;
    pinnedListOrder: number | null;
    slug: string;
    views: number;
    // The app's newest thread; new prompts land here.
    currentThread: AppThread;
    versions: ApiAppVersionSummary[];
    hasMore: boolean;
    // Latest ready version across ALL versions, not just the returned page.
    // Viewers must use this (not scan `versions`) to decide whether the app
    // can be previewed — the ready version may be older than the page window.
    latestReadyVersion: number | null;
    // Whether the latest ready version's own code wires up the AI-analysis
    // SDK surface (markers, summary, prompt hook). Null when there is no
    // ready version or the source scan is unavailable — never offer an
    // analysis upgrade on null.
    latestReadyVersionUsesAiAnalysis: boolean | null;
    // Whether the latest ready version registers a PDF builder for scheduled
    // deliveries. Null when there is no ready version or the source scan is
    // unavailable — only gate PDF deliveries on an explicit false.
    latestReadyVersionHasPdfExport: boolean | null;
    // Whether the latest ready version pulls data AI analysis can run over
    // (query or saved-chart references in the source scan). False means the
    // analysis surface would stay blank. Null when there is no ready version
    // or the source scan is unavailable.
    latestReadyVersionHasAnalyzableData: boolean | null;
    // What users without Explore access get from the latest ready version.
    // Null when consumer access is off for the organization, the caller
    // cannot manage the app, or there is no ready version.
    latestReadyVersionConsumerAccess: DataAppConsumerAccess | null;
    // Whether the builder-side "add AI analysis" offer was dismissed for
    // this app (closed, or acted on once). App-level, so the offer stops
    // nagging every builder once the build agent has declined.
    addAnalysisDismissed: boolean;
    // The registry slug it was installed from, or null for a project-authored
    // (or forked) app. Registry-installed chart types are read-only.
    registrySlug: string | null;
    // Curated Tabler icon name of a custom chart type; null for other apps
    // and for chart types with no icon chosen.
    icon: ChartTypeIcon | null;
    verification: ContentVerificationInfo | null;
}>;

export type ApiUpdateAppRequest = {
    name?: string;
    description?: string;
    // Custom chart types only; null clears the icon.
    icon?: ChartTypeIcon | null;
};

export type ApiUpdateAppResponse = ApiSuccess<{
    appUuid: string;
    name: string;
    description: string;
    icon: ChartTypeIcon | null;
}>;

export type ApiDismissAddAnalysisOfferResponse = ApiSuccessEmpty;

export type ApiCancelAppVersionResponse = ApiSuccessEmpty;

export type ApiRestoreAppVersionResponse = ApiSuccess<{
    appUuid: string;
    version: number;
}>;

export type ApiDuplicateAppRequest = {
    name?: string;
};

export type ApiDuplicateAppResponse = ApiSuccess<{
    appUuid: string;
    slug: string;
    version: number;
}>;

/**
 * A feature the frontend's SDK registry says may be new to this app.
 * Mirrors the SdkFeature shape from @lightdash/query-sdk/features.
 */
export type UpgradeCandidateFeature = {
    key: string;
    label: string;
    description: string;
    /** Agent-facing app-code wiring the feature needs before it works;
     *  absent = activates automatically on the new SDK. */
    wiring?: string;
};

export const APP_UPGRADE_PROMPT_LABEL = 'Upgrade to the latest app template';

/**
 * What the app's running bundle reported about itself via the SDK's
 * `lightdash:sdk:manifest` message. Both fields absent for legacy bundles
 * whose SDK predates feature reporting. Forwarded into the upgrade prompt —
 * the backend does not validate against any registry.
 *
 * candidateFeatures is the authoritative "possibly new" list computed by the
 * frontend from its own SDK registry — the in-sandbox agent only verifies and
 * filters it, never discovers features on its own.
 */
export type UpgradeAppRequestBody = {
    reportedSdkVersion?: string;
    reportedFeatures?: string[];
    candidateFeatures?: UpgradeCandidateFeature[];
};

export type ApiUpgradeAppResponse = ApiSuccess<{
    appUuid: string;
    version: number;
}>;

export type PromoteAppAction = 'create' | 'update';

/**
 * Preview of what promoting a data app from a preview project into its
 * upstream (production) project will do. Drives the confirmation dialog.
 */
export type PromoteAppDiff = {
    // 'create' on first promotion, 'update' when the preview app is already
    // linked to a live production app (a new version is appended).
    action: PromoteAppAction;
    upstreamProjectUuid: string;
    upstreamProjectName: string;
    // The production app that will be updated, or null when it will be created.
    upstreamAppUuid: string | null;
    // The space (mirrored by path) the app will land in, or null for the
    // production project root.
    space: { name: string; path: string } | null;
};

export type ApiPromoteAppDiffResponse = ApiSuccess<PromoteAppDiff>;

export type ApiPromoteAppResponse = ApiSuccess<{
    appUuid: string;
    projectUuid: string;
    version: number;
    action: PromoteAppAction;
}>;

export type ApiDeleteAppResponse = ApiSuccessEmpty;

export type ApiAppSummary = {
    appUuid: string;
    name: string;
    description: string;
    projectUuid: string;
    projectName: string;
    spaceUuid: string | null;
    spaceName: string | null;
    createdAt: Date;
    lastVersionNumber: number | null;
    lastVersionStatus: AppVersionStatus | null;
};

export type MyAppsSortBy = 'createdAt' | 'latestActivity';

/**
 * Narrows an app listing to real data apps ('exclude' drops custom chart
 * types) or to custom chart types only ('only'). Same vocabulary as the
 * content API's dataAppVizsFilter query param.
 */
export type DataAppVizsFilter = 'exclude' | 'only';

/** Minimal app shape for the embed config's standalone-app allowlist picker. */
export type EmbedProjectApp = {
    appUuid: string;
    name: string;
    // Project-scoped identity, used by the CLI to tell whether a dashboard's
    // app already exists in an upload target.
    slug: string;
    // The stored template flavor; distinguishes custom chart types
    // (data_app_viz) from data apps. Null for "Custom" or pre-template apps.
    // Optional because servers predating the apps/chart-types split omit it —
    // consumers must treat an absent field as "unknown", not "data app".
    template?: Exclude<DataAppTemplate, 'custom'> | null;
};

export type ApiEmbedProjectAppsResponse = ApiSuccess<EmbedProjectApp[]>;

/**
 * Sample of rows from a chart's underlying query, captured at request time
 * and inlined into the sandbox alongside the chart's metric query. Opt-in
 * per chart via `AppChartReference.includeSampleData`.
 *
 * Discriminated on `status`:
 * - `available` — query ran; up to SAMPLE_ROW_LIMIT formatted rows attached
 * - `unavailable` — query failed or was skipped; `reason` is informational
 *   text the prompt surfaces to Claude so it doesn't fabricate values
 */
export type ChartSampleData =
    | {
          status: 'available';
          rows: Record<string, string>[];
          truncated: boolean;
      }
    | {
          status: 'unavailable';
          reason: string;
      };

export type ChartReference = {
    chartName: string;
    chartDescription: string;
    exploreName: string;
    metricQuery: MetricQuery;
    /** Saved visualization config (bar/line/table/big number…) so the agent
     *  can reproduce the chart type and styling, not just the query. */
    chartConfig: ChartConfig;
    /** Saved pivot layout, including ordered row fields when configured. */
    pivotConfig: NonNullable<SavedChart['pivotConfig']> | null;
    sampleData: ChartSampleData | null; // null when the user did not opt in
    /** Saved chart UUID — surfaced into the sandbox so a linked chart can be
     *  run live via savedChart(uuid). */
    chartUuid: string;
    /** true = run live by UUID; false = inline the metricQuery (copy). */
    linked: boolean;
};

export type ApiMyAppsResponse = ApiSuccess<{
    data: ApiAppSummary[];
    pagination?: KnexPaginateArgs & {
        totalPageCount: number;
        totalResults: number;
    };
}>;

/**
 * Usage for one generation, aggregated across every coding-agent invocation in
 * that version's pipeline, including build-fix retries.
 *
 * This is spend attributable to a generation, not all data-app AI spend: the
 * short prompt-clarification and app-naming calls happen outside any version.
 *
 * `costUsd` is an estimate rather than an invoice. It is null when the coding
 * agent reports tokens without a trustworthy price.
 */
export type DataAppGenerationUsage = {
    inputTokens: number;
    outputTokens: number;
    cacheReadInputTokens: number;
    cacheCreationInputTokens: number;
    numTurns: number;
    durationApiMs: number;
    costUsd: number | null;
};

/**
 * The coding agent CLI's running totals for one session, as of its last
 * result event. A resumed run reports cost, API time and per-model tokens
 * since the session began, so the next run subtracts this to find its own.
 */
export type DataAppCodingAgentSessionUsage = {
    sessionId: string;
    costUsd: number;
    durationApiMs: number;
    modelUsage: Record<
        string,
        {
            inputTokens: number;
            outputTokens: number;
            cacheReadInputTokens: number;
            cacheCreationInputTokens: number;
        }
    > | null;
};

/**
 * One data app generation event — a row of the org-wide activity log. Backed by
 * an `app_versions` row, so it covers both new apps and iterations, and both
 * successful and failed generations.
 */
export type DataAppActivityEvent = {
    appUuid: string;
    appName: string;
    // Activity outlives the app: a deleted app's generations still show, so the
    // log stays a complete record of what the org spent effort on.
    appDeleted: boolean;
    // 'data_app_viz' marks a custom chart type build rather than a data app,
    // so admins can tell the two products' spend apart. Null for "Custom" or
    // pre-template apps.
    template: Exclude<DataAppTemplate, 'custom'> | null;
    // Version 1 created the app; every later version iterated on it.
    version: number;
    status: AppVersionStatus;
    prompt: string;
    codingAgent: DataAppCodingAgent;
    codingAgentModel: DataAppCodingAgentModel;
    // Backwards-compatible Claude-only field. Codex activity omits it rather
    // than reporting the Claude default for a model that did not run.
    claudeModel?: DataAppClaudeModel;
    createdAt: Date;
    projectUuid: string;
    projectName: string;
    // Null only when the author's user row is gone (hard-deleted user).
    user: {
        userUuid: string;
        firstName: string;
        lastName: string;
    } | null;
    // Null for versions generated before spend was recorded, and for those that
    // never called the model at all — "not recorded", not "spent nothing".
    usage: DataAppGenerationUsage | null;
};

export type DataAppActivityFilters = {
    projectUuids?: string[];
    userUuids?: string[];
    // Matches the model as reported, so filtering on the default model also
    // returns versions that carry no model of their own — the ones that ran on
    // the default before the picker shipped.
    models?: DataAppCodingAgentModel[];
    // ISO-8601, inclusive.
    dateFrom?: string;
    dateTo?: string;
    // 'exclude' = data app builds only, 'only' = custom chart type builds
    // only. Omitted = both.
    dataAppVizsFilter?: DataAppVizsFilter;
};

export type ApiDataAppActivityResponse = ApiSuccess<{
    data: DataAppActivityEvent[];
    pagination?: KnexPaginateArgs & {
        totalPageCount: number;
        totalResults: number;
    };
}>;

// Data app viz declaration: explicit TS types (for the OpenAPI spec) plus a zod
// schema (runtime validation of the generated declaration), kept in sync by the
// compile-time assertion below.

// Binds a host query column: dimension (grouping), metric (measure), series
// (splits/colours), column (any result column — metric or dimension).
export type DataAppVizFieldType = 'dimension' | 'metric' | 'series' | 'column';
export type DataAppVizField = {
    name: string;
    label: string;
    type: DataAppVizFieldType;
    required: boolean;
    /** Whether this slot accepts an ordered collection of query fields. */
    multiple?: boolean;
    /** Explain what belongs in this slot for a reusable visualization. */
    description?: string;
    /** Scalar display examples for this slot, independent of any one query. */
    examples?: Array<string | number | boolean | null>;
};

/** The full declaration a data app viz emits: data-binding fields + config form. */
export type DataAppVizSchema = {
    fields: DataAppVizField[];
    configOptions: DataAppVizConfigOption[];
    /** Null when the viz colours nothing from the resolved palette. */
    colorPalette: DataAppVizPaletteDeclaration | null;
    /** Ordered dimension slot whose levels can be subtotalled. */
    hierarchy?: { field: string };
    /** Explains the row shape, ordering, and recovery needed to use this viz. */
    inputGuidance?: string;
};

const vizHierarchy = z
    .object({
        field: z
            .string()
            .describe(
                'Name of a declared dimension field with `multiple: true`, ordered from the top level down.',
            ),
    })
    .nullable()
    .transform((value) => value ?? undefined)
    .optional()
    .describe(
        'Declare this when the component shows aggregated rows for the levels of a hierarchy, such as a total per country above its cities. Null when it does not.',
    );

const hasValidVizHierarchy = (schema: {
    fields: DataAppVizField[];
    hierarchy?: { field: string };
}): boolean =>
    !schema.hierarchy ||
    schema.fields.some(
        (field) =>
            field.name === schema.hierarchy?.field &&
            field.type === 'dimension' &&
            field.multiple === true,
    );

const invalidVizHierarchy = {
    message: 'hierarchy must name a dimension field with multiple: true',
    path: ['hierarchy', 'field'],
};

const uniqueNames = <T extends { name: string }>(arr: T[]): boolean =>
    new Set(arr.map((a) => a.name)).size === arr.length;

export const MAX_DATA_APP_VIZ_FIELD_DESCRIPTION_LENGTH = 160;

const optionalInputHelp = (maxLength?: number) => {
    const text = z.string().trim();
    return (maxLength === undefined ? text : text.max(maxLength))
        .nullable()
        .transform((value) => value || undefined)
        .optional();
};

const nullableOptionalFieldExamples = () =>
    z
        .array(z.union([z.string(), z.number(), z.boolean(), z.null()]))
        .nullable()
        .transform((value) => value ?? undefined)
        .optional();

const vizInputGuidance = (strict: boolean) =>
    optionalInputHelp(strict ? 200 : undefined).describe(
        strict
            ? 'Optional setup guidance in at most two short, plain sentences (maximum 200 characters). Describe the expected rows, ordering where relevant, and how to change a query that has a different shape.'
            : 'Optional setup guidance describing the expected rows, ordering, and how to adapt a query with a different shape.',
    );

const optionBase = {
    name: z
        .string()
        .min(1)
        .describe(
            'Key the component reads from `options`. Unique across options, no spaces.',
        ),
    label: z
        .string()
        .describe('Human label shown next to the control in the config panel.'),
    group: z
        .string()
        .nullable()
        .transform((value) => value ?? undefined)
        .optional()
        .describe(
            'Optional tab name. Options sharing a group are rendered in the same config tab; ungrouped options share a default tab.',
        ),
};

const vizField = (strict: boolean) =>
    z.object({
        name: z
            .string()
            .min(1)
            .describe(
                'Key the component reads from `fieldMapping`. Unique across fields, no spaces.',
            ),
        label: z
            .string()
            .describe('Human label shown in the field-mapping UI.'),
        type: z
            .enum(['dimension', 'metric', 'series', 'column'])
            .describe(
                'dimension = a category/grouping column, metric = a numeric measure, series = a dimension used to split or colour the chart, column = any result column (metric or dimension) — use when the chart handles non-numeric values.',
            ),
        required: z
            .boolean()
            .describe(
                'false only when the chart still renders with this field unmapped.',
            ),
        multiple: z
            .boolean()
            .nullable()
            .transform((value) => value ?? undefined)
            .optional()
            .describe(
                'Whether this slot accepts an ordered collection of fields. Omit or set false for one field.',
            ),
        description: optionalInputHelp(
            strict ? MAX_DATA_APP_VIZ_FIELD_DESCRIPTION_LENGTH : undefined,
        ).describe(
            strict
                ? 'Optional mapping help in one or two short, plain sentences (maximum 160 characters). Explain what this field represents and how to choose it, without naming a particular query.'
                : 'Optional reusable mapping help explaining what this field represents.',
        ),
    });

const vizFieldsDescription =
    'Every data column the component reads. Declare exactly what you read — no more, no less.';

const vizFieldsForRead = z
    .array(
        vizField(false).extend({
            examples: nullableOptionalFieldExamples().describe(
                'Optional legacy scalar display examples for this field. Each value stands alone.',
            ),
        }),
    )
    .describe(vizFieldsDescription);

const vizFieldsForGeneration = z
    .array(vizField(true))
    .describe(vizFieldsDescription);

export const dataAppVizGradientValueSchema = z.object({
    colors: z
        .array(
            z
                .string()
                .refine(
                    isHexCodeColor,
                    'Expected a 3, 6, or 8-digit hex color',
                ),
        )
        .min(2)
        .max(5),
    min: z.union([z.number().finite(), z.literal('auto')]),
    max: z.union([z.number().finite(), z.literal('auto')]),
});

const vizConfigOptionBranches = [
    z.object({
        ...optionBase,
        type: z.literal('boolean'),
        default: z
            .boolean()
            .describe('Value used until the viewer changes it.'),
    }),
    z.object({
        ...optionBase,
        type: z.literal('select'),
        choices: z
            .array(
                z.object({
                    value: z.string().describe('Value delivered on `options`.'),
                    label: z.string().describe('Human label in the list.'),
                }),
            )
            .min(1)
            .describe('The selectable choices; at least one.'),
        default: z.string().describe('One of the declared choice `value`s.'),
    }),
    z.object({
        ...optionBase,
        type: z.literal('number'),
        default: z.number().describe('Value used until the viewer changes it.'),
        min: z
            .number()
            .nullable()
            .transform((value) => value ?? undefined)
            .optional()
            .describe('Optional lower bound.'),
        max: z
            .number()
            .nullable()
            .transform((value) => value ?? undefined)
            .optional()
            .describe('Optional upper bound.'),
    }),
    z.object({
        ...optionBase,
        type: z.literal('text'),
        default: z.string().describe('Value used until the viewer changes it.'),
    }),
    z.object({
        ...optionBase,
        type: z.literal('color'),
        default: z
            .string()
            .describe('Hex colour used until the viewer changes it.'),
    }),
    z.object({
        ...optionBase,
        type: z.literal('gradient'),
        showBounds: z
            .boolean()
            .nullable()
            .transform((value) => value ?? undefined)
            .optional()
            .describe(
                'Show minimum and maximum controls in the config panel. Defaults to true; false hides the controls without changing the gradient value or bounds.',
            ),
        default: dataAppVizGradientValueSchema.describe(
            'Fixed hex colors and numeric or automatic bounds used until the viewer changes them.',
        ),
    }),
] as const;

const vizConfigOptions = z.array(
    z.discriminatedUnion('type', vizConfigOptionBranches),
);

// z.union, not z.discriminatedUnion: zod renders a discriminated union as
// JSON Schema `oneOf`, which OpenAI's strict structured outputs reject
// ("'oneOf' is not permitted"). The branches have distinct `type` literals, so
// z.union parses the same inputs; reads keep the discriminator for clearer errors.
const vizConfigOptionsForGeneration = z.array(z.union(vizConfigOptionBranches));

const vizColorPalette = z
    .object({
        group: z
            .string()
            .nullable()
            .transform((value) => value ?? undefined)
            .optional()
            .describe(
                'Optional tab name, matching a config option `group`. The picker gets its own tab when no option shares it.',
            ),
    })
    .nullable()
    .describe(
        'Declare this when the component colours anything from `colorPalette`. It surfaces the standard Lightdash palette picker, so the viz inherits the same colours as the charts around it. Not a config option: the chosen colours arrive on `colorPalette`, never on `options`. Null when the component colours nothing.',
    );

// Read validator for persisted schemas and app manifests. Older generated
// metadata may exceed today's authoring limits; keep those charts usable.
// `configOptions` defaults to `[]` for declarations from before it existed.
export const dataAppVizSchema = z
    .object({
        fields: vizFieldsForRead.refine(uniqueNames, 'duplicate field name'),
        configOptions: vizConfigOptions
            .default([])
            .refine(uniqueNames, 'duplicate option name'),
        colorPalette: vizColorPalette.default(null),
        hierarchy: vizHierarchy,
        inputGuidance: vizInputGuidance(false),
    })
    .refine(hasValidVizHierarchy, invalidVizHierarchy);

// The stricter contract handed to the generator CLI: `configOptions` and
// `colorPalette` are required, so an empty declaration is a deliberate answer
// rather than the shape of the schema's defaults.
export const dataAppVizGenerationSchema = z
    .object({
        fields: vizFieldsForGeneration.refine(
            uniqueNames,
            'duplicate field name',
        ),
        configOptions: vizConfigOptionsForGeneration
            .refine(uniqueNames, 'duplicate option name')
            .describe(
                'Every setting the viewer can change from the chart config panel without regenerating the viz — one per literal the component would otherwise hardcode: what it shows or hides, which variant it picked, and the numbers and labels it wrote in. Each `name` must be a key the component reads from `options`. Series colours are not among them: declare `colorPalette` instead. Empty is only right for a component that hardcodes nothing a viewer would want different.',
            ),
        colorPalette: vizColorPalette,
        hierarchy: vizHierarchy,
        inputGuidance: vizInputGuidance(true),
    })
    .refine(hasValidVizHierarchy, invalidVizHierarchy);

// Compile-time guard: the zod schema's output type must match the explicit
// type exposed through the API. If either side drifts, this line fails to type.
type AssertMutuallyAssignable<A, B> = [A] extends [B]
    ? [B] extends [A]
        ? true
        : never
    : never;
type AssertAssignable<A, B> = [A] extends [B] ? true : never;
const dataAppVizSchemaMatchesApiType: AssertMutuallyAssignable<
    z.infer<typeof dataAppVizSchema>,
    DataAppVizSchema
> = true;
void dataAppVizSchemaMatchesApiType;

// Whatever the generator emits must be persistable without a second shape.
const dataAppVizGenerationSchemaIsPersistable: AssertAssignable<
    z.infer<typeof dataAppVizGenerationSchema>,
    DataAppVizSchema
> = true;
void dataAppVizGenerationSchemaIsPersistable;

// JSON Schema form of the generation contract for the generator CLI's
// `--json-schema` flag. Refinements (e.g. unique names) don't survive the
// conversion and stay enforced by the runtime `safeParse`. `makeOpenAiStrict`
// represents optional properties as required and nullable for strict structured
// output. Inline shared schemas because Codex only accepts top-level references,
// and retain draft-07 because the Claude CLI does not support the 2019-09
// meta-schema.
type JsonSchemaObject = Record<string, unknown>;

const isJsonSchemaObject = (value: unknown): value is JsonSchemaObject =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

const makeOpenAiStrict = (value: unknown): unknown => {
    if (Array.isArray(value)) {
        return value.map(makeOpenAiStrict);
    }
    if (!isJsonSchemaObject(value)) {
        return value;
    }

    const schema = Object.fromEntries(
        Object.entries(value).map(([key, child]) => [
            key,
            makeOpenAiStrict(child),
        ]),
    );
    if (!isJsonSchemaObject(schema.properties)) {
        return schema;
    }

    const required = new Set(
        Array.isArray(schema.required) ? schema.required : [],
    );
    const properties = Object.fromEntries(
        Object.entries(schema.properties).map(([property, propertySchema]) => [
            property,
            required.has(property)
                ? propertySchema
                : { anyOf: [propertySchema, { type: 'null' }] },
        ]),
    );

    return {
        ...schema,
        properties,
        required: Object.keys(properties),
    };
};

export const dataAppVizJsonSchema = makeOpenAiStrict(
    toLlmJsonSchema(dataAppVizGenerationSchema),
);

/** Whether a stored value still has the shape the option declares. */
const matchesDeclaredType = (
    option: DataAppVizConfigOption,
    value: DataAppVizOptionValue,
): boolean => {
    switch (option.type) {
        case 'gradient':
            return dataAppVizGradientValueSchema.safeParse(value).success;
        case 'boolean':
            return typeof value === 'boolean';
        case 'number':
            return typeof value === 'number';
        case 'select':
            // A choice dropped by a regeneration is as stale as a wrong type.
            return option.choices.some((choice) => choice.value === value);
        case 'text':
        case 'color':
            return typeof value === 'string';
        default:
            return assertUnreachable(
                option,
                'Unknown data app viz config option type',
            );
    }
};

/**
 * Effective value of one option: the stored value, or the declared default when
 * nothing is stored or the stored value no longer matches the declared type —
 * stored values are untyped JSONB and a regeneration can change an option's
 * type (derive, never seed).
 */
export const getEffectiveOptionValue = <T extends DataAppVizConfigOption>(
    option: T,
    storedValue: DataAppVizOptionValue | undefined,
): T['default'] =>
    storedValue !== undefined && matchesDeclaredType(option, storedValue)
        ? (storedValue as T['default'])
        : option.default;

/**
 * The explicitly stored values that still fit the declared options. Used when
 * a chart moves to a newer contract: stale names and mistyped values go,
 * defaults are still never seeded.
 */
export const pruneDataAppVizOptionValues = (
    configOptions: DataAppVizConfigOption[],
    optionValues: Record<string, DataAppVizOptionValue>,
): Record<string, DataAppVizOptionValue> =>
    Object.fromEntries(
        configOptions.flatMap((option) => {
            const stored = optionValues[option.name];
            return stored !== undefined && matchesDeclaredType(option, stored)
                ? [[option.name, stored]]
                : [];
        }),
    );

/** Effective values for every declared option. */
export const getEffectiveOptionValues = (
    configOptions: DataAppVizConfigOption[],
    optionValues: Record<string, DataAppVizOptionValue>,
): Record<string, DataAppVizOptionValue> =>
    Object.fromEntries(
        configOptions.map((o) => [
            o.name,
            getEffectiveOptionValue(o, optionValues[o.name]),
        ]),
    );

// A reusable, by-reference data app viz: a single-tile data app that declares a
// schema. Consumers store the `dataAppVizUuid` plus their own mapping, never a
// copy. `schema` is null until a version generates one.
export type DataAppViz = {
    dataAppVizUuid: string;
    slug: string;
    name: string;
    description: string;
    projectUuid: string;
    spaceUuid: string | null;
    schema: DataAppVizSchema | null;
    // Tabler icon name from the curated set; null renders the puzzle piece.
    icon: ChartTypeIcon | null;
    createdAt: Date;
    createdByUserUuid: string;
    // Registry slug it was installed from, or null if project-authored (or
    // forked). Registry-installed chart types are read-only; fork to edit.
    registrySlug: string | null;
};

/** Whether a chart type is a registry install: read-only, only editable by forking. */
export const isOfficialChartType = (
    viz: Pick<DataAppViz, 'registrySlug'>,
): boolean => viz.registrySlug !== null;

/** Order of a data app viz list; the default is newest first. */
export type DataAppVizListSortBy = 'createdAt' | 'name';
export type DataAppVizListSortDirection = 'asc' | 'desc';
export type DataAppVizListSort = {
    sortBy: DataAppVizListSortBy;
    sortDirection: DataAppVizListSortDirection;
};
export const DEFAULT_DATA_APP_VIZ_LIST_SORT: DataAppVizListSort = {
    sortBy: 'createdAt',
    sortDirection: 'desc',
};

export type ApiListDataAppVizsResponse = ApiSuccess<
    KnexPaginatedData<DataAppViz[]>
>;
export type ApiGetDataAppVizResponse = ApiSuccess<DataAppViz>;

export type DataAppVizDeleteImpact = {
    chartCount: number;
};

export type ApiDataAppVizDeleteImpactResponse =
    ApiSuccess<DataAppVizDeleteImpact>;

export type DataAppVizUpgradeImpact = {
    chartCount: number;
    /** Charts whose config pins a chart type version (`dataAppVizVersion`). */
    pinnedChartCount: number;
};

export type ApiDataAppVizUpgradeImpactResponse =
    ApiSuccess<DataAppVizUpgradeImpact>;

export type DataAppVizRenderMetadata =
    | {
          state: 'ready';
          version: number;
          schema: DataAppVizSchema;
          preview: DataAppVizPreview | null;
          latestBuildInProgress: boolean;
      }
    | {
          state: 'building';
          latestBuildInProgress: true;
      }
    // Built successfully, but its bundle is no longer in storage.
    | {
          state: 'unavailable';
          latestBuildInProgress: false;
      }
    | {
          state: 'failed';
          latestBuildInProgress: false;
      };

export type ApiDataAppVizRenderMetadataResponse =
    ApiSuccess<DataAppVizRenderMetadata>;

export type ApiDataAppVizPreviewTokenResponse = ApiSuccess<{
    token: string;
}>;

export {
    APP_SDK_CAPTURE_HOLD_MESSAGE,
    APP_SDK_CAPTURE_HOTKEY_MESSAGE,
    APP_SDK_CAPTURE_SCROLL_MESSAGE,
    APP_SDK_COLOR_SCHEME_MESSAGE,
    APP_SDK_COLOR_SCHEME_REQUEST_MESSAGE,
    APP_SDK_DATA_APP_VIZ_CONTEXT_MESSAGE,
    APP_SDK_INSPECT_AT_AVAILABLE_MESSAGE,
    APP_SDK_INSPECT_AT_MESSAGE,
    APP_SDK_INSPECT_AT_RESPONSE_MESSAGE,
    APP_SDK_VIZ_CONTEXT_REQUEST_MESSAGE,
    type AppColorScheme,
    type AppSdkCaptureHold,
} from './sdkMessages';

// AI analysis pushed into a running app (mirrors packages/query-sdk/src/insights.ts).
// Host → iframe with the current analysis, in reply to a request and on change.
export const APP_SDK_INSIGHTS_MESSAGE = 'lightdash:sdk:insights';
/** Iframe → parent: a durable app state call to run as the viewer. */
export const APP_SDK_APP_STATE_MESSAGE = 'lightdash:sdk:app-state';
export const APP_SDK_APP_STATE_RESPONSE_MESSAGE =
    'lightdash:sdk:app-state-response';
// Iframe → host once the SDK's listener is live (and on sdk:ready);
// `inUse: true` once a hook subscribed, i.e. the app renders analysis.
export const APP_SDK_INSIGHTS_REQUEST_MESSAGE =
    'lightdash:sdk:insights-request';
// Iframe → host: the viewer clicked an action rendered by the app.
export const APP_SDK_INSIGHT_ACTION_MESSAGE = 'lightdash:sdk:insight-action';
// Iframe → host: which query uuids are rendered on screen right now.
export const APP_SDK_MOUNTED_QUERIES_MESSAGE = 'lightdash:sdk:mounted-queries';

export type DataAppInsightAction =
    | { action: 'analyse' }
    | { action: 'investigate'; anomalyId: string }
    | { action: 'continue'; anomalyId: string }
    // App-authored instruction for the agent; `requestId` keys the status the
    // host pushes back in `instructionInvestigations`, and `sources` name the
    // viewer's own query results the agent starts from.
    | {
          action: 'investigate-instruction';
          requestId: string;
          instruction: string;
          sources: { queryUuid: string; label: string | null }[];
      }
    // Open an instruction investigation's thread in Ask AI.
    | { action: 'continue-instruction'; requestId: string };

// Bridge-only virtual route: the viz posts semantic click intent here and the
// host rewrites it into the real underlying-data POST. Never forwarded to the
// API — `useAppSdkBridge` resolves it before allowlist matching.
export const APP_SDK_VIZ_UNDERLYING_DATA_PATH = '/__sdk/viz/underlying-data';

// Bridge-only virtual route for the current host-owned underlying-data dialog.
// The fetch path above remains available for deployed bundles that still draw
// their own dialog.
export const APP_SDK_VIZ_UNDERLYING_DATA_OPEN_PATH =
    '/__sdk/viz/underlying-data/open';

/** Host-owned subtotal query bridge route for custom chart types. */
export const APP_SDK_VIZ_SUBTOTALS_PATH = '/__sdk/viz/subtotals';

export type DataAppVizSubtotalsRequest = {
    level: number;
    parentValues: Array<string | number | boolean | null>;
};

// Click intent a viz sends to the virtual route: the untransformed source row
// (as pushed in the viz context) and the declared field NAME bound to the
// clicked metric slot. The host resolves everything else at request time.
export type DataAppVizUnderlyingDataIntent = {
    row: ResultRow;
    metric: string;
    /** Required by hosts for a multi-metric slot; must belong to that slot. */
    fieldId?: string;
    limit?: number | null;
};

// Bridge-only virtual route: the viz posts a drill click intent here and the
// host resolves it and opens its drill dialog. Never forwarded to the API —
// `useAppSdkBridge` answers it before allowlist matching.
export const APP_SDK_VIZ_DRILL_DOWN_PATH = '/__sdk/viz/drill-down';

// Drill click intent a viz sends to the virtual route: the untransformed
// source row (as pushed in the viz context) and the declared field NAME bound
// to the clicked metric slot. The host resolves everything else.
export type DataAppVizDrillDownIntent = {
    row: ResultRow;
    metric: string;
    /** Required by hosts for a multi-metric slot; must belong to that slot. */
    fieldId?: string;
};

// Bridge-only virtual route: the viz posts a data-point click here and the
// host renders its native context menu over the iframe. Never forwarded to
// the API — `useAppSdkBridge` answers it before allowlist matching.
export const APP_SDK_VIZ_POINT_MENU_PATH = '/__sdk/viz/point-menu';

// Host-answered virtual route: the SDK asks for an explore's base table to
// qualify short field names. The bridge and the CLI preview proxy reply with
// only the base table; never forwarded to the API.
export const APP_SDK_EXPLORE_BASE_TABLE_PATH = '/__sdk/explore-base-table';

// Host-answered virtual route: the SDK asks for the saved charts in a space
// (by slug or uuid). The bridge and the CLI preview proxy answer with a
// trimmed chart list resolved with the viewer's own credentials — space
// access/member data never enters the iframe. Never forwarded to the API.
export const APP_SDK_SPACE_CHARTS_PATH = '/__sdk/space-charts';

// Data-point menu intent a viz sends to the virtual route: the untransformed
// source row and metric slot (as for drill-down), plus the click position in
// the iframe's client coordinates so the host can place the menu.
export type DataAppVizPointMenuIntent = {
    row: ResultRow;
    metric: string;
    /** Required by hosts for a multi-metric slot; must belong to that slot. */
    fieldId?: string;
    x: number;
    y: number;
};

// Display metadata for one bound query field, keyed by field id in
// `DataAppVizContext.fields`. `label` is the field label without the table
// prefix; `format` is the normalized semantic-layer format so a viz can build
// axis-tick and legend formatters (per-cell `formatted` only covers values the
// rows contain).
export type DataAppVizFieldMetadata = {
    label: string;
    tableLabel?: string;
    format?: CustomFormat;
};

// Host-owned render context pushed into a data app viz: field name → bound query
// field id, the host-fetched result rows the renderer reads, the effective
// config option values (stored value ?? declared default), and the palette
// resolved for this chart (org → project → space → dashboard → chart, dark-mode
// corrected), plus the host-resolved colors for pivot columns and raw dimension
// values. `colorPalette` is pushed whether or not the viz declared one, so a viz
// that colours series never has to check first. `underlyingData.enabled`,
// `drillDown.enabled` and `pointMenu.enabled` are required so every push site
// decides availability explicitly. `fields` carries display metadata for every
// bound field id, so a viz labels axes and legends without parsing raw ids.
export type DataAppVizContext = {
    fieldMapping: Record<string, string | string[]>;
    fields: Record<string, DataAppVizFieldMetadata>;
    rows: ResultRow[];
    options: Record<string, DataAppVizOptionValue>;
    colorPalette: string[];
    seriesColors: Record<string, string>;
    valueColors: Record<string, Record<string, string>>;
    pivotDetails: ReadyQueryResultsPage['pivotDetails'];
    subtotals: { enabled: boolean; dimensions: string[] };
    underlyingData: { enabled: boolean; openEnabled?: boolean };
    drillDown: { enabled: boolean };
    pointMenu: { enabled: boolean };
};

/**
 * Client-supplied context for signed-in app previews; unknown keeps older clients
 * unclassified. The separate embed endpoint assigns 'embed' server-side after
 * verifying embed access, so it is intentionally excluded from this input type.
 */
export type DataAppViewContext =
    | 'builder'
    | 'standalone'
    | 'dashboard'
    | 'chart'
    | 'delivery'
    | 'unknown';

export type DataAppViewOutcome =
    | 'html_loaded'
    | 'html_error'
    | 'sdk_started'
    | 'runtime_error';

export type RecordDataAppViewOutcome = {
    previewToken: string;
    navigationId: UUID;
    outcome: Extract<DataAppViewOutcome, 'sdk_started' | 'runtime_error'>;
};
