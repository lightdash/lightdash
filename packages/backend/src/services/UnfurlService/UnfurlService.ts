import { subject } from '@casl/ability';
import {
    ApiGetAsyncQueryResults,
    APP_PDF_EXPORT_GLOBAL,
    assertUnreachable,
    AuthorizationError,
    ChartType,
    CUSTOM_CHART_READY_FALLBACK_ATTRIBUTE,
    DashboardTileTypes,
    DELIVERY_CAPTURE_GLOBAL,
    DownloadFileType,
    EMBED_MINIMAL_SEARCH_PARAM,
    expandSelectedTabs,
    EXPORT_TAB_PAGE_CLASS,
    ForbiddenError,
    getChartType,
    getErrorMessage,
    HealthState,
    isDashboardChartTileType,
    isDashboardSqlChartTile,
    isTileInEmbedExport,
    isTileInPagedExport,
    isTileInSelectedTabs,
    LightdashMode,
    LightdashPage,
    LightdashRequestMethodHeader,
    NotFoundError,
    ParameterError,
    parseAppPdfExportResult,
    parseDeliveryCaptureManifest,
    PersistentDownloadFileAccessMode,
    QueryHistoryStatus,
    RequestMethod,
    resolveEffectiveOrganizationSettings,
    resolveExportTabs,
    SCREENSHOT_FAILED_STATUS,
    SCREENSHOT_SELECTORS,
    ScreenshotError,
    SessionStorageKeys,
    SessionUser,
    SlackInstallationNotFoundError,
    sleep,
    snakeCaseName,
    UnexpectedServerError,
    validateSelectedTabs,
    type AiArtifact,
    type DashboardFilterRule,
    type DashboardFilters,
    type DashboardTileRenderRequest,
    type DeliveryCaptureManifest,
    type ExportContentPayload,
    type Filters,
    type ParametersValuesMap,
    type SchedulerParameterControlValues,
    type UUID,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import {
    AllMiddlewareArgs,
    LinkSharedEvent,
    SlackEventMiddlewareArgs,
} from '@slack/bolt';
import { StringIndexed } from '@slack/bolt/dist/types/helpers';
import { WebClient } from '@slack/web-api';
import { nanoid as useNanoid } from 'nanoid';
import fetch from 'node-fetch';
import playwright, { type ElementHandle, type Page } from 'playwright';
import { type Readable } from 'stream';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { fromSession } from '../../auth/account';
import { type FileStorageClient } from '../../clients/FileStorage/FileStorageClient';
import { SlackClient } from '../../clients/Slack/SlackClient';
import {
    getUnfurlBlocks,
    Unfurl,
} from '../../clients/Slack/SlackMessageBlocks';
import { LightdashConfig } from '../../config/parseConfig';
import { slackErrorHandler } from '../../errors';
import {
    buildCapturePurpose,
    ScreenshotContext,
    type CapturePurpose,
} from '../../logging/captureAudit';
import Logger from '../../logging/logger';
import {
    logSlackLinkPreviewRequested,
    logSlackPreviewLinkCreated,
    withStorageAudit,
    type StorageAuditContext,
} from '../../logging/storageAudit';
import { AppModel } from '../../models/AppModel';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { DocumentModel } from '../../models/DocumentModel';
import { HeadlessBrowserLoginGrantModel } from '../../models/HeadlessBrowserLoginGrantModel';
import { OrganizationSettingsModel } from '../../models/OrganizationSettingsModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import { SavedSqlModel } from '../../models/SavedSqlModel';
import type { SessionModel } from '../../models/SessionModel';
import { ShareModel } from '../../models/ShareModel';
import { SlackAuthenticationModel } from '../../models/SlackAuthenticationModel';
import { SlackUnfurlImageModel } from '../../models/SlackUnfurlImageModel';
import { UserModel } from '../../models/UserModel';
import { traceSpan } from '../../tracing/tracing';
import { validatePublicHttpUrl } from '../../utils/ssrfProtection';
import { type AgentDeliveryGuard } from '../AgentPermissionService/agentWorkAuthority';
import { BaseService } from '../BaseService';
import type { DocumentService } from '../DocumentService/DocumentService';
import { getOrganizationSettingsInstanceDefaults } from '../OrganizationSettingsService/getInstanceDefaults';
import type {
    PersistentDownloadFileService,
    PersistentDownloadFileSource,
} from '../PersistentDownloadFileService/PersistentDownloadFileService';
import type { SpacePermissionService } from '../SpaceService/SpacePermissionService';
import { countPdfPages } from './countPdfPages';
import {
    assertHeadlessBrowserEnabled,
    isHeadlessBrowserEnabled,
} from './headlessBrowserPrecondition';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const uuidRegex = new RegExp(uuid, 'g');
const uuidExactRegex = new RegExp(`^${uuid}$`);
const nanoid = '[\\w-]{21}';
const nanoidRegex = new RegExp(nanoid);
const shareUrlRegex = new RegExp(`/share/(${nanoid})`);

export const matchShareUrlNanoid = (url: string): string | null =>
    url.match(shareUrlRegex)?.[1] ?? null;
const createQueryEndpointRegex = /\/query/;
// Matches /query/{uuid} but NOT /query/{uuid}/results (SQL chart endpoint)
const paginatedQueryEndpointRegex = new RegExp(`/query/${uuid}(?!/results)`);

/**
 * Crop a PDF to a clip area using a PDF incremental update (PDF spec §7.5.6).
 * Appends a modified Page object with an updated MediaBox, leaving original
 * bytes untouched. This is the standard mechanism PDF editors use for
 * modifications without rewriting the entire file.
 */
function cropPdfToClipInternal(
    buffer: Buffer,
    clip: { x: number; y: number; width: number; height: number },
): Buffer {
    const PX_TO_PT = 72 / 96;
    const pdfStr = buffer.toString('binary');

    // Find startxref to get the previous xref offset
    const startxrefIdx = pdfStr.lastIndexOf('startxref');
    if (startxrefIdx === -1) return buffer;
    const newlineAfter = pdfStr.indexOf('\n', startxrefIdx + 10);
    const prevXrefOffset = parseInt(
        pdfStr.substring(startxrefIdx + 10, newlineAfter),
        10,
    );

    // Find the Page object ("/Type /Page" but not "/Type /Pages")
    let pageObjNum = -1;
    let pageObjContent = '';
    let searchPos = 0;
    while (searchPos < pdfStr.length) {
        const objIdx = pdfStr.indexOf(' 0 obj\n', searchPos);
        if (objIdx === -1) break;
        const lineStart = pdfStr.lastIndexOf('\n', objIdx - 1) + 1;
        const endObjIdx = pdfStr.indexOf('endobj', objIdx);
        if (endObjIdx === -1) {
            searchPos = objIdx + 7;
            // eslint-disable-next-line no-continue
            continue;
        }
        const content = pdfStr.substring(lineStart, endObjIdx + 6);
        const typeIdx = content.indexOf('/Type /Page');
        if (typeIdx !== -1) {
            const charAfter = content[typeIdx + 11];
            if (!charAfter || /[\n\r/>]/.test(charAfter)) {
                pageObjNum = parseInt(pdfStr.substring(lineStart, objIdx), 10);
                pageObjContent = content;
                break;
            }
        }
        searchPos = endObjIdx + 6;
    }
    if (pageObjNum === -1) return buffer;

    // Get page height from existing MediaBox
    const mediaBoxMatch = pageObjContent.match(
        /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/,
    );
    if (!mediaBoxMatch) return buffer;
    const pageHeightPt = parseFloat(mediaBoxMatch[4]);

    // New MediaBox (PDF coords: origin at bottom-left, Y up)
    const llx = clip.x * PX_TO_PT;
    const lly = pageHeightPt - (clip.y + clip.height) * PX_TO_PT;
    const urx = (clip.x + clip.width) * PX_TO_PT;
    const ury = pageHeightPt - clip.y * PX_TO_PT;
    const newMediaBox = `[${llx.toFixed(2)} ${lly.toFixed(2)} ${urx.toFixed(2)} ${ury.toFixed(2)}]`;

    // Replace MediaBox in Page object
    const bracketStart = pageObjContent.indexOf(
        '[',
        pageObjContent.indexOf('/MediaBox'),
    );
    const bracketEnd = pageObjContent.indexOf(']', bracketStart);
    if (bracketStart === -1 || bracketEnd === -1) return buffer;
    const newPageObj =
        pageObjContent.substring(0, bracketStart) +
        newMediaBox +
        pageObjContent.substring(bracketEnd + 1);

    // Parse trailer
    const trailerIdx = pdfStr.lastIndexOf('trailer');
    if (trailerIdx === -1) return buffer;
    const tStart = pdfStr.indexOf('<<', trailerIdx);
    const tEnd = pdfStr.indexOf('>>', tStart);
    if (tStart === -1 || tEnd === -1) return buffer;
    const tDict = pdfStr.substring(tStart + 2, tEnd);

    const sizeMatch = tDict.match(/\/Size\s+(\d+)/);
    const rootMatch = tDict.match(/\/Root\s+\d+\s+0\s+R/);
    const infoMatch = tDict.match(/\/Info\s+\d+\s+0\s+R/);
    if (!sizeMatch || !rootMatch) return buffer;

    // Build incremental update
    const newObjOffset = buffer.length + 1;
    let appendix = '\n';
    appendix += `${newPageObj}\n`;
    const newXrefOffset = buffer.length + appendix.length;
    appendix += `xref\n${pageObjNum} 1\n`;
    appendix += `${String(newObjOffset).padStart(10, '0')} 00000 n \n`;
    appendix += `trailer\n<</Size ${sizeMatch[1]} ${rootMatch[0]}`;
    if (infoMatch) appendix += ` ${infoMatch[0]}`;
    appendix += ` /Prev ${prevXrefOffset}>>\n`;
    appendix += `startxref\n${newXrefOffset}\n%%EOF\n`;

    return Buffer.from(pdfStr + appendix, 'binary');
}

function cropPdfToClip(
    buffer: Buffer,
    clip: { x: number; y: number; width: number; height: number },
): Buffer {
    try {
        return cropPdfToClipInternal(buffer, clip);
    } catch (e) {
        Logger.warn(
            `Failed to crop PDF, returning uncropped: ${e instanceof Error ? e.message : String(e)}`,
        );
        return buffer;
    }
}

const viewport = {
    width: 1400,
    height: 768,
};

const appViewport = {
    ...viewport,
    height: 4000,
};

const APP_SCREENSHOT_MIN_HEIGHT = 600;

// A4 less margins is 680px wide; at 0.85 scale the page lays out at the 800px
// viewport, so charts print at the size they rendered.
const DOCUMENT_PDF_MARGIN = '15mm';
const DOCUMENT_PDF_SCALE = 0.85;
const documentViewport = {
    width: 800,
    height: 1024,
};

// How long we wait for `MinimalApp` to mount the ready indicator.

const bigNumberViewport = {
    width: 768,
    height: 500,
};

// Fixed-frame AI artifact card, captured @2x for crisp Slack rendering.
const aiArtifactViewport = {
    width: 800,
    height: 600,
    deviceScaleFactor: 2,
} as const;

export { ScreenshotContext } from '../../logging/captureAudit';

// Default values
// Can be overridden via:
// - HEADLESS_BROWSER_MAX_SCREENSHOT_RETRIES
// - HEADLESS_BROWSER_RETRY_BASE_DELAY_MS
const DEFAULT_SCREENSHOT_RETRIES = 5;
const DEFAULT_BACKOFF_BASE_DELAY_MS = 3000;

const getBackoffDelay = (retryCount: number, baseDelayMs: number): number => {
    const exponentialDelay = baseDelayMs * 2 ** retryCount;
    const jitter = exponentialDelay * 0.25 * (Math.random() * 2 - 1);
    return Math.round(exponentialDelay + jitter);
};

// Headroom over the screenshot timeout for goto + evaluate around the wait, so
// the requested session budget always outlives the work.
const BROWSERLESS_SESSION_BUFFER_MS = 30_000;

// Browserless honours the window size only through launch args, not the
// Playwright viewport, and app iframes size themselves to the window. The
// explicit `timeout` overrides the container's TIMEOUT config, which otherwise
// can kill the session before the app's ready indicator appears.
const getAppBrowserEndpoint = (
    browserEndpoint: string,
    size: { width: number; height: number },
    timeoutMs: number,
    internalHost?: string,
): string => {
    const endpoint = new URL(browserEndpoint);
    endpoint.searchParams.set('timeout', String(timeoutMs));
    const args = [`--window-size=${size.width},${size.height}`];
    // App bundles call secure-context APIs (crypto.randomUUID in the SDK
    // transport), which a plain-http internal host silently breaks.
    if (internalHost?.startsWith('http://')) {
        args.push(
            `--unsafely-treat-insecure-origin-as-secure=${new URL(internalHost).origin}`,
        );
    }
    endpoint.searchParams.set('launch', JSON.stringify({ args }));
    return endpoint.toString();
};

/**
 * Grow the viewport to cover the whole dashboard grid before waiting for the
 * ready indicator. Chromium stops running animation frames in cross-origin
 * iframes outside the viewport, so a custom chart tile below the fold never
 * acknowledges its render and holds the ready indicator back. Grid height is
 * fixed by the layout, so it is known before any tile has loaded.
 *
 * The height is capped: loading a very tall dashboard with every tile on
 * screen at once can crash the shared browser. Custom chart tiles below the
 * cap fall back to the renderer's render-acknowledgement timeout.
 *
 * Returns the new viewport height, or undefined when the grid already fits.
 */
export const MAX_PRE_READY_VIEWPORT_HEIGHT = 16_384;

export const expandViewportToDashboardGrid = async (
    page: Pick<Page, 'locator' | 'setViewportSize' | 'viewportSize'>,
    width: number,
    timeoutMs: number,
    selector: string = SCREENSHOT_SELECTORS.DASHBOARD_GRID,
): Promise<number | undefined> => {
    const grid = page.locator(selector).first();
    await grid.waitFor({ state: 'attached', timeout: timeoutMs });
    const box = await grid.boundingBox({ timeout: timeoutMs });
    if (!box) return undefined;

    const height = Math.min(
        Math.ceil(box.y + box.height),
        MAX_PRE_READY_VIEWPORT_HEIGHT,
    );
    if (height <= (page.viewportSize()?.height ?? 0)) return undefined;

    await page.setViewportSize({ width, height });
    return height;
};

const isBrowserQueueFullError = (error: unknown): boolean => {
    const message = getErrorMessage(error);
    return (
        message.includes('429') ||
        message.includes('Too Many Requests') ||
        message.includes('queue is full')
    );
};

// The browser answers 401 or 403 when it requires a token the backend did not send.
const isBrowserRejectedConnectionError = (error: unknown): boolean =>
    /\b(401 Unauthorized|403 Forbidden)\b/.test(getErrorMessage(error));

const BROWSER_REJECTED_CONNECTION_MESSAGE =
    'The headless browser refused the connection. Check that HEADLESS_BROWSER_TOKEN matches the token set on the browser.';

/** A PDF in the bucket, by storage key. Hand out a file link, not a raw link. */
export type StoredPdf = { fileName: string };

type EmbedDashboardExportArgs = {
    projectUuid: UUID;
    dashboardUuid: UUID;
    embedToken: string;
    externalId: string;
    selectedTabs: string[] | null;
    dashboardFilters: DashboardFilters | null;
    parameters: ParametersValuesMap | null;
    tileParameters?: ExportContentPayload['tileParameters'];
    dateZoomGranularity: ExportContentPayload['dateZoomGranularity'];
    gridWidth: number | null;
    contextId: string;
};

type HeadlessBrowserAuth =
    | { type: 'session'; userUuid: string }
    | { type: 'embedToken'; embedToken: string };

type CaptureSession = { cookieValue: string; sid: string };

export const parseCaptureSessionCookie = (
    setCookieHeader: string,
): CaptureSession => {
    const cookieValue = setCookieHeader.match(/connect\.sid=([^;,]+)/)?.[1];
    // Signed express-session value: s:<sid>.<signature>
    const sid = cookieValue
        ? decodeURIComponent(cookieValue).match(/^s:(.+)\.[^.]+$/)?.[1]
        : undefined;
    if (!cookieValue || !sid) {
        throw new UnexpectedServerError(
            'Could not read the session from the login response',
        );
    }
    return { cookieValue, sid };
};

export const buildCaptureSessionCookie = (
    pageUrl: string,
    { cookieValue }: CaptureSession,
) => {
    const { hostname, protocol } = new URL(pageUrl);
    return {
        name: 'connect.sid',
        value: cookieValue,
        domain: hostname,
        path: '/',
        sameSite: 'Strict' as const,
        httpOnly: true,
        // Internal hosts may be plain http; a secure cookie would never be sent
        secure: protocol === 'https:',
    };
};

export type ParsedUrl = {
    isValid: boolean;
    lightdashPage?: LightdashPage;
    url: string;
    minimalUrl: string;
    dashboardUuid?: string;
    projectUuid?: string;
    chartUuid?: string;
    savedSqlUuid?: string;
    appUuid?: string;
    documentUuid?: string;
    exploreModel?: string;
};

const notifySlackError = async (
    error: unknown,
    url: string,
    client: WebClient,
    event: LinkSharedEvent,
    { appProfilePhotoUrl }: { appProfilePhotoUrl?: string },
): Promise<void> => {
    /** Expected slack errors:
     * - cannot_parse_attachment: Means the image on the blocks is not accessible from slack, is the URL public ?
     */
    Logger.error(`Unable to unfurl slack URL ${url}: ${error} `);

    // Send message in thread
    await client.chat
        .postMessage({
            thread_ts: event.message_ts,
            channel: event.channel,
            ...(appProfilePhotoUrl ? { icon_url: appProfilePhotoUrl } : {}),
            text: `:fire: Unable to unfurl ${url}: ${error}`,
        })
        .catch((er: unknown) =>
            Logger.error(
                `Unable send slack error message: ${getErrorMessage(er)}`,
            ),
        );
};

type UnfurlServiceArguments = {
    lightdashConfig: LightdashConfig;
    dashboardModel: DashboardModel;
    savedChartModel: SavedChartModel;
    savedSqlModel: SavedSqlModel;
    appModel: AppModel;
    shareModel: ShareModel;
    fileStorageClient: FileStorageClient;
    slackClient: SlackClient;
    projectModel: ProjectModel;
    slackUnfurlImageModel: SlackUnfurlImageModel;
    analytics: LightdashAnalytics;
    slackAuthenticationModel: SlackAuthenticationModel;
    spacePermissionService: SpacePermissionService;
    headlessBrowserLoginGrantModel: HeadlessBrowserLoginGrantModel;
    sessionModel: Pick<SessionModel, 'deleteBySid'>;
    documentModel: DocumentModel;
    documentService: DocumentService;
    userModel: UserModel;
    organizationSettingsModel: Pick<OrganizationSettingsModel, 'get'>;
    persistentDownloadFileService: Pick<
        PersistentDownloadFileService,
        'createPersistentUrl'
    >;
};

type UnfurlImageArgs = {
    url: string;
    lightdashPage?: LightdashPage;
    imageId: string;
    authUserUuid: string;
    gridWidth?: number | undefined;
    withPdf?: boolean;
    outputFormat?: 'image' | 'pdf';
    selector?: string;
    context: ScreenshotContext;
    contextId?: unknown;
    captureId?: string;
    deliverySchedulerUuid?: string | null;
    selectedTabs: string[] | null;
    sendNowSchedulerDashboardFilters?: DashboardFilters | undefined;
    sendNowSchedulerFilters?: DashboardFilterRule[] | undefined;
    sendNowSchedulerChartFilters?: Filters | undefined;
    sendNowSchedulerParameters?: ParametersValuesMap | undefined;
    sendNowSchedulerParameterControlValues?: SchedulerParameterControlValues;
    tileParameters?: ExportContentPayload['tileParameters'];
};

export class SlackPreviewExpiredError extends NotFoundError {
    constructor() {
        super('Slack unfurl image object missing');
    }
}

export class UnfurlService extends BaseService {
    lightdashConfig: LightdashConfig;

    dashboardModel: DashboardModel;

    savedChartModel: SavedChartModel;

    savedSqlModel: SavedSqlModel;

    appModel: AppModel;

    shareModel: ShareModel;

    fileStorageClient: FileStorageClient;

    slackClient: SlackClient;

    projectModel: ProjectModel;

    slackUnfurlImageModel: SlackUnfurlImageModel;

    analytics: LightdashAnalytics;

    slackAuthenticationModel: SlackAuthenticationModel;

    spacePermissionService: SpacePermissionService;

    headlessBrowserLoginGrantModel: HeadlessBrowserLoginGrantModel;

    sessionModel: Pick<SessionModel, 'deleteBySid'>;

    documentModel: DocumentModel;

    documentService: DocumentService;

    userModel: UserModel;

    organizationSettingsModel: Pick<OrganizationSettingsModel, 'get'>;

    persistentDownloadFileService: UnfurlServiceArguments['persistentDownloadFileService'];

    private readonly screenshotTimeoutMs: number;

    constructor({
        lightdashConfig,
        dashboardModel,
        savedChartModel,
        savedSqlModel,
        appModel,
        shareModel,
        fileStorageClient,
        projectModel,
        slackUnfurlImageModel,
        slackClient,
        analytics,
        slackAuthenticationModel,
        spacePermissionService,
        headlessBrowserLoginGrantModel,
        sessionModel,
        documentModel,
        documentService,
        userModel,
        organizationSettingsModel,
        persistentDownloadFileService,
    }: UnfurlServiceArguments) {
        super();
        this.lightdashConfig = lightdashConfig;
        this.dashboardModel = dashboardModel;
        this.savedChartModel = savedChartModel;
        this.savedSqlModel = savedSqlModel;
        this.appModel = appModel;
        this.shareModel = shareModel;
        this.fileStorageClient = fileStorageClient;
        this.slackClient = slackClient;
        this.projectModel = projectModel;
        this.slackUnfurlImageModel = slackUnfurlImageModel;
        this.analytics = analytics;
        this.slackAuthenticationModel = slackAuthenticationModel;
        this.spacePermissionService = spacePermissionService;
        this.headlessBrowserLoginGrantModel = headlessBrowserLoginGrantModel;
        this.sessionModel = sessionModel;
        this.documentModel = documentModel;
        this.documentService = documentService;
        this.userModel = userModel;
        this.organizationSettingsModel = organizationSettingsModel;
        this.persistentDownloadFileService = persistentDownloadFileService;
        this.screenshotTimeoutMs =
            lightdashConfig.headlessBrowser.screenshotTimeoutMs;
    }

    /**
     * The org's effective "allow screenshots and attachments in data app
     * builds" switch. A data app renders live data, so its Slack preview
     * image follows it.
     */
    private async areDataAppCapturesEnabled(
        organizationUuid: string,
    ): Promise<boolean> {
        const settings = resolveEffectiveOrganizationSettings(
            await this.organizationSettingsModel.get(organizationUuid),
            getOrganizationSettingsInstanceDefaults(this.lightdashConfig),
        );
        return settings.dataAppCapturesEnabled !== false;
    }

    async getPreviewImageStream(previewId: string): Promise<Readable> {
        const record = await this.slackUnfurlImageModel.get(previewId);

        try {
            return (await this.fileStorageClient.getFileStream(record.s3_key))
                .stream;
        } catch (error) {
            if (error instanceof NotFoundError) {
                await this.slackUnfurlImageModel.delete(previewId).catch(() => {
                    this.logger.warn(
                        'Failed to delete orphan Slack preview record',
                    );
                });
                throw new SlackPreviewExpiredError();
            }
            throw error;
        }
    }

    async getTitleAndDescription(
        parsedUrl: ParsedUrl,
        selectedTabs: string[] | null,
    ): Promise<
        Pick<
            Unfurl,
            'title' | 'description' | 'chartType' | 'organizationUuid'
        > & {
            resourceUuid?: string;
            chartTileUuids?: (string | null)[];
            sqlChartTileUuids?: (string | null)[];
            loomTileUuids?: (string | null)[];
        }
    > {
        switch (parsedUrl.lightdashPage) {
            case LightdashPage.DASHBOARD:
                if (!parsedUrl.dashboardUuid)
                    throw new ParameterError(
                        `Missing dashboardUuid when unfurling Dashboard URL ${parsedUrl.url}`,
                    );
                const dashboard = await this.dashboardModel.getByIdOrSlug(
                    parsedUrl.dashboardUuid,
                );

                validateSelectedTabs(selectedTabs, dashboard.tiles);

                // Filter tiles based on selected tabs if they exist.
                // Orphan tiles (tabUuid=null) are always included to match the
                // frontend behaviour that renders them on the first tab.
                const filteredTiles = dashboard.tiles.filter((tile) =>
                    isTileInSelectedTabs(tile, selectedTabs),
                );

                return {
                    title: dashboard.name,
                    description: dashboard.description,
                    organizationUuid: dashboard.organizationUuid,
                    resourceUuid: dashboard.uuid,
                    chartTileUuids: filteredTiles
                        .filter(isDashboardChartTileType)
                        .map((t) => t.properties.savedChartUuid),
                    sqlChartTileUuids: filteredTiles
                        .filter(isDashboardSqlChartTile)
                        .map((t) => t.properties.savedSqlUuid),
                    loomTileUuids: filteredTiles
                        .filter((t) => t.type === DashboardTileTypes.LOOM)
                        .map((t) => t.uuid),
                };
            case LightdashPage.CHART:
                if (!parsedUrl.chartUuid)
                    throw new Error(
                        `Missing chartUuid when unfurling Dashboard URL ${parsedUrl.url}`,
                    );
                const chart = await this.savedChartModel.getSummary(
                    parsedUrl.chartUuid,
                );
                return {
                    title: chart.name,
                    description: chart.description,
                    organizationUuid: chart.organizationUuid,
                    chartType: chart.chartType,
                    resourceUuid: chart.uuid,
                };
            case LightdashPage.SQL_CHART:
                if (!parsedUrl.savedSqlUuid)
                    throw new ParameterError(
                        `Missing savedSqlUuid when unfurling SQL Runner URL ${parsedUrl.url}`,
                    );
                const sqlChart = await this.savedSqlModel.getByUuid(
                    parsedUrl.savedSqlUuid,
                );
                return {
                    title: sqlChart.name,
                    description: sqlChart.description ?? undefined,
                    organizationUuid: sqlChart.organization.organizationUuid,
                    // Drives the screenshot viewport; big numbers get a
                    // shorter one so the value isn't lost in whitespace.
                    chartType: getChartType(sqlChart.chartKind),
                    resourceUuid: sqlChart.savedSqlUuid,
                };
            case LightdashPage.EXPLORE:
                const project = await this.projectModel.getSummary(
                    parsedUrl.projectUuid!,
                );

                const exploreName = parsedUrl.exploreModel
                    ? `Exploring ${parsedUrl.exploreModel}`
                    : 'Explore';
                return {
                    title: exploreName,
                    organizationUuid: project.organizationUuid,
                };
            case LightdashPage.APP:
                if (!parsedUrl.appUuid)
                    throw new ParameterError(
                        `Missing appUuid when unfurling App URL ${parsedUrl.url}`,
                    );
                const app = await this.appModel.findAppByUuid(
                    parsedUrl.appUuid,
                );
                if (!app) {
                    throw new ParameterError(
                        `App not found when unfurling URL ${parsedUrl.url}`,
                    );
                }
                return {
                    title: app.name,
                    description: app.description,
                    organizationUuid: app.organization_uuid,
                    resourceUuid: app.app_id,
                };
            case LightdashPage.AI_ARTIFACT:
                // Never produced by parseUrl; artifact exports go through
                // exportAiAgentArtifact, not unfurls.
                throw new ParameterError(
                    `AI artifact pages cannot be unfurled: ${parsedUrl.url}`,
                );
            case LightdashPage.DOCUMENT:
                if (!parsedUrl.projectUuid || !parsedUrl.documentUuid) {
                    throw new ParameterError(
                        `Missing documentUuid when unfurling Document URL ${parsedUrl.url}`,
                    );
                }
                const document = await this.documentModel.get(
                    parsedUrl.projectUuid,
                    parsedUrl.documentUuid,
                );
                return {
                    title: document.name,
                    description: document.description || undefined,
                    organizationUuid: document.organizationUuid,
                    resourceUuid: document.documentUuid,
                };
            case undefined:
                throw new Error(`Unrecognized page for URL ${parsedUrl.url}`);
            default:
                return assertUnreachable(
                    parsedUrl.lightdashPage,
                    `No lightdash page Slack unfurl implemented`,
                );
        }
    }

    async unfurlDetails(
        originUrl: string,
        selectedTabs: string[] | null,
        organizationUuidContext?: string,
    ): Promise<Unfurl | undefined> {
        const parsedUrl = await this.parseUrl(
            originUrl,
            organizationUuidContext,
        );

        if (
            !parsedUrl.isValid ||
            parsedUrl.lightdashPage === undefined ||
            parsedUrl.url === undefined
        ) {
            return undefined;
        }

        const {
            title,
            description,
            organizationUuid,
            chartType,
            resourceUuid,
            ...rest
        } = await this.getTitleAndDescription(parsedUrl, selectedTabs);

        return {
            title,
            description,
            pageType: parsedUrl.lightdashPage,
            imageUrl: undefined,
            minimalUrl: parsedUrl.minimalUrl,
            organizationUuid,
            projectUuid: parsedUrl.projectUuid,
            chartType,
            resourceUuid,
            chartTileUuids: rest.chartTileUuids,
            sqlChartTileUuids: rest.sqlChartTileUuids,
            loomTileUuids: rest.loomTileUuids,
        };
    }

    // Returns only the storage key: each caller picks who may open the PDF.
    private async uploadPdf(
        id: string,
        pdfBuffer: Buffer,
        attribution: StorageAuditContext,
    ): Promise<StoredPdf> {
        const { fileName } = await withStorageAudit(attribution, () =>
            this.fileStorageClient.uploadPdf(pdfBuffer, id),
        );
        return { fileName };
    }

    async unfurlImage(args: UnfurlImageArgs): Promise<{
        imageUrl?: string;
        pdfFile?: StoredPdf;
    }> {
        const capture = await this.capturePage(args);
        if (capture === undefined) {
            return {};
        }

        const { imageBuffer, pdfBuffer, attribution } = capture;
        const { imageId } = args;

        let imageUrl;
        if (imageBuffer) {
            imageUrl = await this.hostImage(imageBuffer, imageId, attribution);
        }

        let pdfFile;
        if (pdfBuffer) {
            pdfFile = await this.uploadPdf(imageId, pdfBuffer, attribution);
        }

        return {
            imageUrl,
            pdfFile,
        };
    }

    /**
     * Uploads an interactive export's screenshot and returns a file link that
     * only `user` can open, never a preview or raw link.
     */
    private async exportImageForCreator(
        user: SessionUser,
        file: {
            organizationUuid: string;
            projectUuid: string;
            source: Extract<
                PersistentDownloadFileSource,
                'chart' | 'dashboard'
            >;
        },
        args: UnfurlImageArgs,
    ): Promise<string | undefined> {
        const capture = await this.capturePage(args);
        const imageBuffer = capture?.imageBuffer;
        if (capture === undefined || imageBuffer === undefined) {
            return undefined;
        }
        await withStorageAudit(capture.attribution, () =>
            this.fileStorageClient.uploadImage(imageBuffer, args.imageId),
        );
        return this.persistentDownloadFileService.createPersistentUrl({
            ...file,
            s3Key: `${args.imageId}.png`,
            fileType: DownloadFileType.IMAGE,
            createdByUserUuid: user.userUuid,
            accessMode: PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
        });
    }

    private async capturePage({
        url,
        lightdashPage,
        imageId,
        authUserUuid,
        gridWidth,
        withPdf = false,
        outputFormat = 'image',
        selector = undefined,
        context,
        contextId,
        captureId = useNanoid(),
        deliverySchedulerUuid,
        selectedTabs,
        sendNowSchedulerDashboardFilters,
        sendNowSchedulerFilters,
        sendNowSchedulerChartFilters,
        sendNowSchedulerParameters,
        sendNowSchedulerParameterControlValues,
        tileParameters,
    }: UnfurlImageArgs): Promise<
        | {
              imageBuffer?: Buffer;
              pdfBuffer?: Buffer;
              attribution: StorageAuditContext;
          }
        | undefined
    > {
        const details = await this.unfurlDetails(url, selectedTabs);
        const attribution: StorageAuditContext = {
            ...buildCapturePurpose(
                context,
                captureId,
                contextId,
                deliverySchedulerUuid,
            ),
            organizationUuid: details?.organizationUuid ?? null,
            projectUuid: details?.projectUuid ?? null,
            userUuid: authUserUuid,
        };

        const screenshotParams = {
            authUserUuid,
            imageId,
            auth: { type: 'session' as const, userUuid: authUserUuid },
            url,
            lightdashPage,
            chartType: details?.chartType,
            organizationUuid: details?.organizationUuid,
            gridWidth,
            resourceUuid: details?.resourceUuid,
            resourceName: details?.title,
            selector,
            chartTileUuids: details?.chartTileUuids,
            sqlChartTileUuids: details?.sqlChartTileUuids,
            loomTileUuids: details?.loomTileUuids,
            context,
            contextId,
            captureId,
            deliverySchedulerUuid,
            selectedTabs,
            sendNowSchedulerDashboardFilters,
            sendNowSchedulerFilters,
            sendNowSchedulerChartFilters,
            sendNowSchedulerParameters,
            sendNowSchedulerParameterControlValues,
            tileParameters,
        };

        const result = await this.saveScreenshot({
            ...screenshotParams,
            outputFormat,
            withPdf: outputFormat === 'pdf' ? false : withPdf,
        });

        if (result === undefined) {
            return undefined;
        }

        const { imageBuffer, pdfBuffer } = result;
        return { imageBuffer, pdfBuffer, attribution };
    }

    /** Uploads a screenshot and returns its preview link, never a raw link. */
    private async hostImage(
        imageBuffer: Buffer,
        imageId: string,
        attribution: StorageAuditContext,
        deliveryGuard: AgentDeliveryGuard | null = null,
    ): Promise<string> {
        if (deliveryGuard !== null) await deliveryGuard.assert();
        const { organizationUuid } = attribution;
        if (!organizationUuid) {
            throw new UnexpectedServerError(
                'Cannot host an image without an organization',
            );
        }
        await withStorageAudit(attribution, () =>
            this.fileStorageClient.uploadImage(imageBuffer, imageId),
        );

        const previewId = useNanoid();
        await this.slackUnfurlImageModel.create({
            nanoid: previewId,
            s3Key: `${imageId}.png`,
            organizationUuid,
        });
        const location = this.fileStorageClient.getObjectLocation?.(
            `${imageId}.png`,
        );
        if (location)
            logSlackPreviewLinkCreated(attribution, previewId, location);
        return new URL(
            `/api/v1/slack/preview/${previewId}`,
            this.lightdashConfig.siteUrl,
        ).href;
    }

    /**
     * Render every selected tab in ONE browser session, paginated by CSS print
     * page breaks with a uniform page size (tallest tab). Produces a native
     * multi-page PDF from a single `page.pdf()` call — one navigation instead of
     * one browser session per tab. The PDF `/Title` comes from the frontend's
     * `document.title` (set to the dashboard name in paged mode).
     */
    async unfurlPdfCssPaged({
        minimalUrl,
        dashboardUuid,
        imageId,
        authUserUuid,
        gridWidth,
        context,
        contextId,
        deliverySchedulerUuid,
        selectedTabs,
        sendNowSchedulerDashboardFilters,
        sendNowSchedulerFilters,
        sendNowSchedulerParameters,
        sendNowSchedulerParameterControlValues,
        tileParameters,
    }: {
        minimalUrl: string;
        dashboardUuid: string;
        imageId: string;
        authUserUuid: string;
        gridWidth: number | undefined;
        context: ScreenshotContext;
        contextId?: unknown;
        deliverySchedulerUuid?: string | null;
        selectedTabs: string[] | null;
        sendNowSchedulerDashboardFilters?: DashboardFilters;
        sendNowSchedulerFilters?: DashboardFilterRule[];
        sendNowSchedulerParameters?: ParametersValuesMap;
        sendNowSchedulerParameterControlValues?: SchedulerParameterControlValues;
        tileParameters?: ExportContentPayload['tileParameters'];
    }): Promise<{
        pdfFile: StoredPdf;
        pdfPageCount: number;
    }> {
        return traceSpan(
            {
                op: 'unfurl.pdf_css_paged',
                name: 'UnfurlService.unfurlPdfCssPaged',
            },
            async (span) => {
                const startTime = Date.now();
                const dashboard =
                    await this.dashboardModel.getByIdOrSlug(dashboardUuid);
                const resolvedTabs = resolveExportTabs(
                    dashboard.tabs,
                    selectedTabs,
                );

                // Untabbed dashboard (stale flag): render exactly like a plain
                // PDF — one stacked page cropped to content, no headers.
                const isUntabbed = dashboard.tabs.length === 0;
                if (!isUntabbed && resolvedTabs.length === 0) {
                    throw new ParameterError(
                        `Page-per-tab PDF requested for dashboard ${dashboardUuid} but it has no visible or selected tabs to export`,
                    );
                }

                // Single render URL: all resolved tab UUIDs plus the orphan
                // sentinel (null), paginated on the frontend by print CSS.
                const pagedUrl = new URL(minimalUrl);
                if (!isUntabbed) {
                    const tabSelection: (string | null)[] = [
                        ...resolvedTabs.map((tab) => tab.uuid),
                        null,
                    ];
                    pagedUrl.searchParams.set(
                        'selectedTabs',
                        JSON.stringify(tabSelection),
                    );
                    pagedUrl.searchParams.set('exportPagedTabs', 'true');
                }

                // Derive the readiness tile sets locally from the dashboard
                // record instead of unfurlDetails — unfurlDetails runs
                // validateSelectedTabs, which throws on a zero-tile selection
                // and would kill a scheduler that picked ONLY an empty tab.
                // isTileInPagedExport is the shared predicate the frontend
                // renders by, so the awaited-tile sets (charts + looms) stay in
                // lock-step — orphan tiles ride the first resolved tab's page.
                const resolvedTabUuids = resolvedTabs.map((tab) => tab.uuid);
                const renderedTiles = isUntabbed
                    ? dashboard.tiles
                    : dashboard.tiles.filter((tile) =>
                          isTileInPagedExport(tile, resolvedTabUuids),
                      );

                const captureId = useNanoid();
                const attribution = {
                    ...buildCapturePurpose(
                        context,
                        captureId,
                        contextId,
                        deliverySchedulerUuid,
                    ),
                    organizationUuid: dashboard.organizationUuid,
                    projectUuid: dashboard.projectUuid,
                    userUuid: authUserUuid,
                };
                const result = await this.saveScreenshot({
                    authUserUuid,
                    imageId,
                    auth: { type: 'session', userUuid: authUserUuid },
                    url: pagedUrl.href,
                    lightdashPage: LightdashPage.DASHBOARD,
                    organizationUuid: dashboard.organizationUuid,
                    gridWidth,
                    resourceUuid: dashboard.uuid,
                    resourceName: dashboard.name,
                    chartTileUuids: renderedTiles
                        .filter(isDashboardChartTileType)
                        .map((t) => t.properties.savedChartUuid),
                    sqlChartTileUuids: renderedTiles
                        .filter(isDashboardSqlChartTile)
                        .map((t) => t.properties.savedSqlUuid),
                    loomTileUuids: renderedTiles
                        .filter((t) => t.type === DashboardTileTypes.LOOM)
                        .map((t) => t.uuid),
                    context,
                    contextId,
                    captureId,
                    deliverySchedulerUuid,
                    selectedTabs,
                    sendNowSchedulerDashboardFilters,
                    sendNowSchedulerFilters,
                    sendNowSchedulerParameters,
                    sendNowSchedulerParameterControlValues,
                    tileParameters,
                    outputFormat: 'pdf',
                    withPdf: false,
                    pdfPagination: isUntabbed ? 'crop' : 'cssPaged',
                });
                if (!result?.pdfBuffer) {
                    throw new UnexpectedServerError(
                        `Unable to render css-paged PDF for dashboard "${dashboard.name}"`,
                    );
                }

                // Hard invariant: exactly one PDF page per rendered tab
                // container (untabbed fallback = one stacked page). Count pages
                // straight from the bytes and fail the job on any mismatch —
                // never deliver a subtly broken document. pdfPageCount reports
                // the VERIFIED count.
                const expectedPageCount = isUntabbed ? 1 : resolvedTabs.length;
                const pdfPageCount = countPdfPages(result.pdfBuffer);
                if (pdfPageCount !== expectedPageCount) {
                    throw new UnexpectedServerError(
                        `css-paged PDF for dashboard ${dashboardUuid} rendered ${pdfPageCount} pages but expected ${expectedPageCount} (one per tab) - unfurlId: ${imageId}`,
                    );
                }

                const pdfFile = await this.uploadPdf(
                    imageId,
                    result.pdfBuffer,
                    attribution,
                );

                const executionTime = Date.now() - startTime;
                span.setAttributes({
                    tabsCount: resolvedTabs.length,
                    pdfPageCount,
                    pagePerTab: true,
                });
                this.logger.info(
                    `UnfurlService unfurlPdfCssPaged rendered ${pdfPageCount} pages for dashboard ${dashboardUuid} in ${executionTime} ms - unfurlId: ${imageId}`,
                );

                return { pdfFile, pdfPageCount };
            },
        );
    }

    async exportDashboard(
        dashboardUuid: string,
        queryFilters: string,
        gridWidth: number | undefined,
        user: SessionUser,
        selectedTabs: string[] | null,
    ): Promise<string> {
        const dashboard =
            await this.dashboardModel.getByIdOrSlug(dashboardUuid);
        const { inheritsFromOrgOrProject, access } =
            await this.spacePermissionService.resolveAccess(user.userUuid, {
                type: 'dashboard',
                dashboardUuid: dashboard.uuid,
                spaceUuid: dashboard.spaceUuid,
            });

        validateSelectedTabs(selectedTabs, dashboard.tiles);

        const selectedTabsParams = new URLSearchParams();
        const selectedTabsList = expandSelectedTabs(
            selectedTabs,
            dashboard.tiles,
        );

        if (selectedTabsList.length > 0)
            selectedTabsParams.set(
                'selectedTabs',
                JSON.stringify(selectedTabsList),
            );

        const urlBase = `/minimal/projects/${dashboard.projectUuid}/dashboards/${dashboardUuid}`;

        // Normalize the query filters
        const suffix =
            queryFilters &&
            !(queryFilters.startsWith('?') || queryFilters.startsWith('&'))
                ? `?${queryFilters}`
                : (queryFilters ?? '');

        const url = new URL(
            urlBase + suffix,
            this.lightdashConfig.headlessBrowser.internalLightdashHost,
        );

        for (const [k, v] of selectedTabsParams.entries()) {
            url.searchParams.set(k, v);
        }

        const { organizationUuid, projectUuid, name, minimalUrl, pageType } = {
            organizationUuid: dashboard.organizationUuid,
            projectUuid: dashboard.projectUuid,
            name: dashboard.name,
            minimalUrl: url.href,
            pageType: LightdashPage.DASHBOARD,
        };

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Dashboard', {
                    organizationUuid,
                    projectUuid,
                    inheritsFromOrgOrProject,
                    access,
                    metadata: {
                        dashboardUuid: dashboard.uuid,
                        dashboardName: name,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        this.logger.info(
            `Exporting dashboard ${name} with minimalUrl ${minimalUrl}${
                selectedTabs
                    ? ` and selected tabs: ${selectedTabs.join(', ')}`
                    : ''
            }`,
        );

        const imageUrl = await this.exportImageForCreator(
            user,
            { organizationUuid, projectUuid, source: 'dashboard' },
            {
                url: minimalUrl,
                lightdashPage: pageType,
                imageId: `slack-image_${snakeCaseName(name)}_${useNanoid()}`,
                authUserUuid: user.userUuid,
                gridWidth,
                context: ScreenshotContext.EXPORT_DASHBOARD,
                selectedTabs,
            },
        );
        if (imageUrl === undefined) {
            throw new Error('Unable to unfurl image');
        }
        this.logger.info(`Dashboard "${name}" exported successfully`);
        return imageUrl;
    }

    /**
     * Renders an embedded dashboard to a PDF with the viewer's embed token, so
     * the export has the same access, filters and parameters the viewer has.
     * Callers must have verified the token can export this dashboard.
     */
    async exportEmbedDashboardPdf(
        args: EmbedDashboardExportArgs,
    ): Promise<StoredPdf> {
        const { dashboard, imageId, result } = await this.renderEmbedDashboard(
            args,
            'pdf',
        );
        if (!result?.pdfBuffer) {
            throw new UnexpectedServerError(
                `Unable to render PDF for embedded dashboard "${dashboard.name}"`,
            );
        }
        return this.uploadPdf(imageId, result.pdfBuffer, {
            purpose: ScreenshotContext.EXPORT_DASHBOARD,
            jobId: String(args.contextId),
            organizationUuid: dashboard.organizationUuid,
            projectUuid: dashboard.projectUuid,
            userUuid: null,
        });
    }

    /**
     * Renders an embedded dashboard to a PNG with the viewer's embed token and
     * returns its storage key; the caller hands out a file link.
     * Callers must have verified the token can export this dashboard.
     */
    async exportEmbedDashboardImage(
        args: EmbedDashboardExportArgs,
    ): Promise<string> {
        const { dashboard, imageId, result } = await this.renderEmbedDashboard(
            args,
            'image',
        );
        if (!result?.imageBuffer) {
            throw new UnexpectedServerError(
                `Unable to render image for embedded dashboard "${dashboard.name}"`,
            );
        }
        const { imageBuffer } = result;
        await withStorageAudit(
            {
                purpose: ScreenshotContext.EXPORT_DASHBOARD,
                jobId: String(args.contextId),
                organizationUuid: dashboard.organizationUuid,
                projectUuid: dashboard.projectUuid,
                userUuid: null,
            },
            () => this.fileStorageClient.uploadImage(imageBuffer, imageId),
        );
        return `${imageId}.png`;
    }

    private async renderEmbedDashboard(
        {
            projectUuid,
            dashboardUuid,
            embedToken,
            externalId,
            selectedTabs,
            dashboardFilters,
            parameters,
            tileParameters,
            dateZoomGranularity,
            gridWidth,
            contextId,
        }: EmbedDashboardExportArgs,
        outputFormat: 'image' | 'pdf',
    ) {
        const dashboard =
            await this.dashboardModel.getByIdOrSlug(dashboardUuid);
        if (dashboard.projectUuid !== projectUuid) {
            throw new ForbiddenError();
        }
        const visibleTabUuids = dashboard.tabs
            .filter((tab) => !tab.hidden)
            .map((tab) => tab.uuid);
        const invalidTabUuids = (selectedTabs ?? []).filter(
            (tabUuid) => !visibleTabUuids.includes(tabUuid),
        );
        if (invalidTabUuids.length > 0) {
            throw new ParameterError(
                `Tabs ${invalidTabUuids.join(', ')} are not visible tabs of dashboard ${dashboardUuid}`,
            );
        }
        const exportTabUuids =
            selectedTabs && selectedTabs.length > 0
                ? selectedTabs
                : visibleTabUuids;

        const url = new URL(
            `/embed/${projectUuid}`,
            this.lightdashConfig.headlessBrowser.internalLightdashHost,
        );
        url.searchParams.set(EMBED_MINIMAL_SEARCH_PARAM, 'true');
        if (selectedTabs && selectedTabs.length > 0) {
            url.searchParams.set('selectedTabs', JSON.stringify(selectedTabs));
        }
        if (dateZoomGranularity !== undefined) {
            // Empty means no date zoom; without the param the default applies
            url.searchParams.set(
                'dateZoom',
                dateZoomGranularity?.toLowerCase() ?? '',
            );
        }

        const renderedTiles = dashboard.tiles.filter((tile) =>
            isTileInEmbedExport(tile, exportTabUuids),
        );

        const imageId = `embed-${outputFormat}_${snakeCaseName(dashboard.name)}_${useNanoid()}`;
        const result = await this.saveScreenshot({
            imageId,
            auth: { type: 'embedToken', embedToken },
            url: url.href,
            lightdashPage: LightdashPage.DASHBOARD,
            organizationUuid: dashboard.organizationUuid,
            authUserUuid: externalId,
            gridWidth: gridWidth ?? undefined,
            resourceUuid: dashboard.uuid,
            resourceName: dashboard.name,
            chartTileUuids: renderedTiles
                .filter(isDashboardChartTileType)
                .map((t) => t.properties.savedChartUuid),
            sqlChartTileUuids: renderedTiles
                .filter(isDashboardSqlChartTile)
                .map((t) => t.properties.savedSqlUuid),
            loomTileUuids: renderedTiles
                .filter((t) => t.type === DashboardTileTypes.LOOM)
                .map((t) => t.uuid),
            context: ScreenshotContext.EXPORT_DASHBOARD,
            contextId,
            selectedTabs,
            sendNowSchedulerDashboardFilters: dashboardFilters ?? undefined,
            sendNowSchedulerParameters: parameters ?? undefined,
            tileParameters,
            outputFormat,
        });
        return { dashboard, imageId, result };
    }

    private async getViewableChartForExport(
        chartUuidOrSlug: string,
        user: SessionUser,
        projectUuid?: string,
    ) {
        const chart = await this.savedChartModel.get(
            chartUuidOrSlug,
            undefined,
            projectUuid ? { projectUuid } : undefined,
        );
        const { inheritsFromOrgOrProject, access } =
            await this.spacePermissionService.resolveAccess(user.userUuid, {
                type: 'chart',
                chartUuid: chart.uuid,
                dashboardUuid: chart.dashboardUuid,
                spaceUuid: chart.spaceUuid,
            });

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('SavedChart', {
                    organizationUuid: chart.organizationUuid,
                    projectUuid: chart.projectUuid,
                    inheritsFromOrgOrProject,
                    access,
                    metadata: {
                        savedChartUuid: chart.uuid,
                        savedChartName: chart.name,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const minimalUrl = new URL(
            `/minimal/projects/${chart.projectUuid}/saved/${chart.uuid}`,
            this.lightdashConfig.headlessBrowser.internalLightdashHost,
        ).href;

        return { chart, minimalUrl };
    }

    async exportChart(
        chartUuidOrSlug: string,
        user: SessionUser,
        projectUuid?: string,
    ): Promise<string> {
        const { chart, minimalUrl } = await this.getViewableChartForExport(
            chartUuidOrSlug,
            user,
            projectUuid,
        );

        this.logger.info(
            `Exporting chart "${chart.name}" with minimalUrl ${minimalUrl}`,
        );

        const imageUrl = await this.exportImageForCreator(
            user,
            {
                organizationUuid: chart.organizationUuid,
                projectUuid: chart.projectUuid,
                source: 'chart',
            },
            {
                url: minimalUrl,
                lightdashPage: LightdashPage.CHART,
                imageId: `chart-image_${snakeCaseName(chart.name)}_${useNanoid()}`,
                authUserUuid: user.userUuid,
                context: ScreenshotContext.EXPORT_CHART,
                selectedTabs: null,
            },
        );
        if (imageUrl === undefined) {
            throw new Error('Unable to export chart image');
        }
        this.logger.info(`Chart "${chart.name}" exported successfully`);
        return imageUrl;
    }

    /**
     * Renders a saved chart to a PNG buffer without hosting it, for callers
     * that embed the image in another file (e.g. an XLSX export). A dashboard
     * tile request renders the chart as that tile ran it, and a scheduled
     * chart delivery's filters render the chart as the delivery ran it. Fails
     * rather than returning a screenshot of an errored chart.
     */
    async captureChartImage({
        chartUuid,
        user,
        projectUuid,
        dashboardTileRenderRequest,
        parameters,
        schedulerFilters,
    }: {
        chartUuid: string;
        user: SessionUser;
        projectUuid: string;
        dashboardTileRenderRequest?: DashboardTileRenderRequest;
        parameters?: ParametersValuesMap;
        schedulerFilters?: Filters;
    }): Promise<Buffer> {
        const { chart, minimalUrl } = await this.getViewableChartForExport(
            chartUuid,
            user,
            projectUuid,
        );
        const result = await this.saveScreenshot({
            imageId: `chart-image_${snakeCaseName(chart.name)}_${useNanoid()}`,
            auth: { type: 'session', userUuid: user.userUuid },
            url: minimalUrl,
            lightdashPage: LightdashPage.CHART,
            chartType: chart.chartConfig.type,
            organizationUuid: chart.organizationUuid,
            authUserUuid: user.userUuid,
            resourceUuid: chart.uuid,
            resourceName: chart.name,
            context: ScreenshotContext.EXPORT_CHART,
            selectedTabs: null,
            dashboardTileRenderRequest,
            sendNowSchedulerChartFilters: schedulerFilters,
            sendNowSchedulerParameters: parameters,
            requireSuccessfulRender: true,
        });
        if (!result?.imageBuffer) {
            throw new UnexpectedServerError(
                `Unable to render chart "${chart.name}" to an image`,
            );
        }
        return result.imageBuffer;
    }

    /**
     * Renders a custom chart type AI artifact version to a hosted PNG under
     * the acting user's identity (one-time login grant). The caller must
     * resolve `artifact` — and the project/agent refs it passes — via
     * AiAgentService.getArtifact for the same user, which enforces the
     * agent + thread access chain. Returns the buffer beside the hosted URL
     * so callers with their own delivery path (e.g. Slack file send) don't
     * need to fetch the image back.
     */
    async exportAiAgentArtifact(
        user: SessionUser,
        {
            projectUuid,
            agentUuid,
            artifact,
            cachedQueryUuid,
            signal,
        }: {
            projectUuid: UUID;
            agentUuid: UUID;
            artifact: AiArtifact;
            cachedQueryUuid?: string;
            signal?: AbortSignal;
        },
        deliveryGuard: AgentDeliveryGuard | null = null,
    ): Promise<{ imageBuffer: Buffer; imageUrl: string }> {
        const { artifactUuid, versionUuid } = artifact;
        if (artifact.chartConfig?.source !== 'customChartType') {
            throw new ParameterError(
                `Artifact version ${artifactUuid}/${versionUuid} is not a custom chart type answer`,
            );
        }

        const minimalPage = new URL(
            `/minimal/projects/${projectUuid}/ai-agents/${agentUuid}/artifacts/${artifactUuid}/versions/${versionUuid}`,
            this.lightdashConfig.headlessBrowser.internalLightdashHost,
        );
        if (cachedQueryUuid)
            minimalPage.searchParams.set('cachedQueryUuid', cachedQueryUuid);
        const minimalUrl = minimalPage.href;
        signal?.throwIfAborted();

        this.logger.info(`Exporting AI artifact to hosted image`, {
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid,
            projectUuid,
            agentUuid,
            artifactUuid,
            versionUuid,
            minimalUrl,
        });

        const imageId = `ai-artifact-image_${snakeCaseName(
            artifact.title ?? 'chart',
        )}_${useNanoid()}`;
        const captureId = useNanoid();

        const result = await this.saveScreenshot({
            authUserUuid: user.userUuid,
            imageId,
            auth: { type: 'session', userUuid: user.userUuid },
            url: minimalUrl,
            lightdashPage: LightdashPage.AI_ARTIFACT,
            organizationUuid: user.organizationUuid,
            resourceUuid: versionUuid,
            resourceName: artifact.title ?? undefined,
            context: ScreenshotContext.EXPORT_AI_ARTIFACT,
            captureId,
            selectedTabs: null,
            signal,
            requireSuccessfulRender: cachedQueryUuid !== undefined,
            ...(cachedQueryUuid ? { retries: 1 } : {}),
        });
        if (!result?.imageBuffer) {
            throw new UnexpectedServerError(
                'Unable to export AI artifact image',
            );
        }

        signal?.throwIfAborted();

        const imageUrl = await this.hostImage(
            result.imageBuffer,
            imageId,
            {
                organizationUuid: user.organizationUuid ?? null,
                projectUuid,
                userUuid: user.userUuid,
                purpose: ScreenshotContext.EXPORT_AI_ARTIFACT,
                captureId,
            },
            deliveryGuard,
        );
        this.logger.info(`AI artifact exported successfully`, {
            userUuid: user.userUuid,
            artifactUuid,
            versionUuid,
        });
        return { imageBuffer: result.imageBuffer, imageUrl };
    }

    /**
     * Renders a data app's minimal page to a hosted PNG under the acting
     * user's identity (one-time login grant). The caller is responsible for
     * verifying the user may see the app. Returns the buffer beside the
     * hosted URL so callers with their own delivery path (e.g. Slack file
     * upload) don't need to fetch the image back. A `version` that is missing
     * or not ready renders the page's empty state, never another version.
     */
    async exportDataApp({
        projectUuid,
        appUuid,
        appName,
        authUserUuid,
        organizationUuid,
        context,
        contextId,
        version,
    }: {
        projectUuid: UUID;
        appUuid: UUID;
        appName: string;
        authUserUuid: UUID;
        organizationUuid: UUID;
        context: ScreenshotContext;
        contextId?: unknown;
        // Omit to render the latest ready version.
        version?: number;
    }): Promise<{ imageBuffer: Buffer; imageUrl: string }> {
        const imageId = `app-image_${snakeCaseName(appName)}_${useNanoid()}`;
        const captureId = useNanoid();
        const imageBuffer = await this.renderDataApp({
            projectUuid,
            appUuid,
            appName,
            authUserUuid,
            organizationUuid,
            context,
            contextId,
            captureId,
            version: version ?? null,
            imageId,
            failureMessage: 'Unable to export data app image',
        });

        const imageUrl = await this.hostImage(imageBuffer, imageId, {
            ...buildCapturePurpose(context, captureId, contextId),
            organizationUuid,
            projectUuid,
            userUuid: authUserUuid,
        });
        this.logger.info(`Data app exported successfully`, {
            userUuid: authUserUuid,
            appUuid,
        });
        return { imageBuffer, imageUrl };
    }

    // The one data app render: the minimal page as the acting user, to a PNG buffer.
    private async renderDataApp({
        projectUuid,
        appUuid,
        appName,
        authUserUuid,
        organizationUuid,
        context,
        contextId,
        captureId,
        version,
        imageId,
        failureMessage,
    }: {
        projectUuid: UUID;
        appUuid: UUID;
        appName: string;
        authUserUuid: UUID;
        organizationUuid: UUID;
        context: ScreenshotContext;
        contextId: unknown;
        captureId?: string;
        // Null renders the latest ready version.
        version: number | null;
        imageId: string;
        failureMessage: string;
    }): Promise<Buffer> {
        const minimalAppUrl = new URL(
            `/minimal/projects/${projectUuid}/apps/${appUuid}`,
            this.lightdashConfig.headlessBrowser.internalLightdashHost,
        );
        if (version !== null) {
            minimalAppUrl.searchParams.set('version', String(version));
        }
        const minimalUrl = minimalAppUrl.href;

        this.logger.info(`Rendering data app to image`, {
            userUuid: authUserUuid,
            organizationUuid,
            projectUuid,
            appUuid,
            version,
            context,
            minimalUrl,
        });

        const result = await this.saveScreenshot({
            authUserUuid,
            imageId,
            auth: { type: 'session', userUuid: authUserUuid },
            url: minimalUrl,
            lightdashPage: LightdashPage.APP,
            organizationUuid,
            resourceUuid: appUuid,
            resourceName: appName,
            context,
            contextId,
            captureId,
            selectedTabs: null,
        });
        if (!result?.imageBuffer) {
            throw new UnexpectedServerError(failureMessage);
        }
        return result.imageBuffer;
    }

    /**
     * Prints a saved Document version to A4 PDF as the user, so their access and
     * user attributes apply; charts that fail print an error and count in `numFailures`.
     */
    async exportDocumentPdf({
        projectUuid,
        documentUuid,
        versionUuid,
        documentName,
        authUserUuid,
        organizationUuid,
        context,
        contextId,
    }: {
        projectUuid: string;
        documentUuid: string;
        versionUuid: string;
        documentName: string;
        authUserUuid: string;
        organizationUuid: string;
        context: ScreenshotContext;
        contextId?: unknown;
    }): Promise<{
        pdfFile: StoredPdf;
        numFailures: number;
    }> {
        const minimalPage = new URL(
            `/minimal/projects/${projectUuid}/documents/${documentUuid}`,
            this.lightdashConfig.headlessBrowser.internalLightdashHost,
        );
        minimalPage.searchParams.set('versionUuid', versionUuid);

        this.logger.info(`Exporting document to PDF`, {
            userUuid: authUserUuid,
            organizationUuid,
            projectUuid,
            documentUuid,
            versionUuid,
        });

        const imageId = `document-pdf_${snakeCaseName(documentName)}_${useNanoid()}`;
        const captureId = useNanoid();
        const result = await this.saveScreenshot({
            authUserUuid,
            imageId,
            auth: { type: 'session', userUuid: authUserUuid },
            url: minimalPage.href,
            lightdashPage: LightdashPage.DOCUMENT,
            organizationUuid,
            resourceUuid: documentUuid,
            resourceName: documentName,
            context,
            contextId,
            captureId,
            selectedTabs: null,
            outputFormat: 'pdf',
            pdfPagination: 'a4',
        });
        if (!result?.pdfBuffer) {
            throw new UnexpectedServerError('Unable to export document PDF');
        }

        const pdfFile = await this.uploadPdf(imageId, result.pdfBuffer, {
            ...buildCapturePurpose(context, captureId, contextId),
            organizationUuid,
            projectUuid,
            userUuid: authUserUuid,
        });
        this.logger.info(`Document exported to PDF successfully`, {
            userUuid: authUserUuid,
            documentUuid,
            versionUuid,
        });
        return { pdfFile, numFailures: result.erroredCount ?? 0 };
    }

    /**
     * Reads the always-mounted #lightdash-screenshot-progress element and
     * logs which tile UUIDs are still unaccounted for, so that on
     * #lightdash-ready-indicator timeouts we can identify the specific
     * tile(s) blocking the screenshot.
     *
     * Best-effort: never throws. If the element is absent the page either
     * never mounted the React tree (e.g. JS module-init crash) or pre-dates
     * the progress indicator deploy, both of which are logged distinctly.
     */
    /**
     * Custom chart tiles whose bundle never acknowledged its render are
     * released by a frontend fallback timer and may be captured before they
     * paint. Log them so we can tell how often that happens.
     */
    private async logCustomChartReadyFallbacks(
        page: Page,
        url: string,
        unfurlId: string,
    ): Promise<void> {
        try {
            const fallbacks = await page
                .locator(SCREENSHOT_SELECTORS.CUSTOM_CHART_READY_FALLBACK)
                .evaluateAll(
                    (elements, attribute) =>
                        elements.map((el) => el.getAttribute(attribute)),
                    CUSTOM_CHART_READY_FALLBACK_ATTRIBUTE,
                );
            if (fallbacks.length > 0) {
                this.logger.warn(
                    `Custom chart render acknowledgement fallback used for ${fallbacks.length} tile(s) - unfurlId: ${unfurlId}, url: ${url}, chartTypes: ${JSON.stringify(fallbacks)}`,
                );
            }
        } catch (e) {
            this.logger.debug(
                `Failed to check custom chart ready fallbacks - unfurlId: ${unfurlId}, error: ${getErrorMessage(
                    e,
                )}`,
            );
        }
    }

    private async logUnreadyTilesOnTimeout(
        page: Page,
        url: string,
        unfurlId: string,
    ): Promise<void> {
        try {
            // Inline JSON parsing instead of a named inner helper — esbuild's
            // keep-names option (used by tsx in dev) wraps named consts with
            // __name(...), which fails in the browser context where __name
            // is undefined. Inline arrow function args don't get this wrapping.
            const progress = await page.evaluate((selector) => {
                const el = document.querySelector(selector);
                if (!el) return null;
                const expected: string[] = [];
                const ready: string[] = [];
                const errored: string[] = [];
                try {
                    const v = el.getAttribute('data-tiles-expected');
                    if (v) expected.push(...(JSON.parse(v) as string[]));
                } catch {
                    /* ignore malformed attribute */
                }
                try {
                    const v = el.getAttribute('data-tiles-ready');
                    if (v) ready.push(...(JSON.parse(v) as string[]));
                } catch {
                    /* ignore malformed attribute */
                }
                try {
                    const v = el.getAttribute('data-tiles-errored');
                    if (v) errored.push(...(JSON.parse(v) as string[]));
                } catch {
                    /* ignore malformed attribute */
                }
                return { expected, ready, errored };
            }, SCREENSHOT_SELECTORS.PROGRESS_INDICATOR);

            if (!progress) {
                this.logger.error(
                    `Screenshot ready timeout: progress indicator not in DOM. The frontend likely never mounted (JS module-init failure or pre-deploy build) - unfurlId: ${unfurlId}, url: ${url}`,
                );
                return;
            }

            const accounted = new Set([...progress.ready, ...progress.errored]);
            const unready = progress.expected.filter(
                (tileUuid) => !accounted.has(tileUuid),
            );

            this.logger.error(
                `Screenshot ready timeout: ${unready.length}/${progress.expected.length} tiles never reported ready or errored - unfurlId: ${unfurlId}, url: ${url}, unreadyTileUuids: ${JSON.stringify(unready)}, expectedTileUuids: ${JSON.stringify(progress.expected)}, readyTileUuids: ${JSON.stringify(progress.ready)}, erroredTileUuids: ${JSON.stringify(progress.errored)}`,
            );
        } catch (probeError) {
            this.logger.warn(
                `Failed to probe screenshot progress indicator on timeout - unfurlId: ${unfurlId}, url: ${url}, error: ${getErrorMessage(
                    probeError,
                )}`,
            );
        }
    }

    private async registerHeadlessBrowserRoutes({
        browserContext,
        context,
        contextId,
    }: {
        browserContext: playwright.BrowserContext;
        context: ScreenshotContext;
        contextId?: unknown;
    }): Promise<void> {
        const internalLightdashUrl = new URL(
            this.lightdashConfig.headlessBrowser.internalLightdashHost,
        );
        const isInternalLightdashUrl = (url: URL): boolean => {
            const getHttpProtocol = (): string => {
                if (url.protocol === 'ws:') {
                    return 'http:';
                }
                if (url.protocol === 'wss:') {
                    return 'https:';
                }
                return url.protocol;
            };

            return (
                getHttpProtocol() === internalLightdashUrl.protocol &&
                url.host === internalLightdashUrl.host
            );
        };
        const isAllowedDestination = async (
            url: URL,
            allowedProtocols: string[],
        ): Promise<boolean> => {
            if (isInternalLightdashUrl(url)) {
                return true;
            }

            try {
                await validatePublicHttpUrl(url.toString(), {
                    allowedProtocols,
                });
                return true;
            } catch {
                this.logger.warn(
                    `Blocked headless browser request to non-public origin: ${url.origin}`,
                );
                return false;
            }
        };

        // Redirect hops are only observable here.
        browserContext.on('request', (request) => {
            let firstRequest = request.redirectedFrom();
            if (firstRequest === null) {
                return;
            }
            for (
                let previous = firstRequest.redirectedFrom();
                previous !== null;
                previous = firstRequest.redirectedFrom()
            ) {
                firstRequest = previous;
            }
            if (
                !URL.canParse(request.url()) ||
                !URL.canParse(firstRequest.url())
            ) {
                return;
            }
            const requestUrl = new URL(request.url());
            const firstUrl = new URL(firstRequest.url());
            if (
                isInternalLightdashUrl(requestUrl) ||
                isInternalLightdashUrl(firstUrl)
            ) {
                return;
            }
            validatePublicHttpUrl(requestUrl.toString(), {
                allowedProtocols: ['http:', 'https:'],
            }).catch(() => {
                this.logger.warn(
                    `Headless browser request redirected to non-public origin: ${requestUrl.origin}, first requested origin: ${firstUrl.origin}`,
                );
            });
        });

        // Only sockets the websocket route below never saw are reported here.
        const logUnroutedWebSockets = (page: playwright.Page) => {
            page.on('websocket', (webSocket) => {
                if (!URL.canParse(webSocket.url())) {
                    return;
                }
                const socketUrl = new URL(webSocket.url());
                if (isInternalLightdashUrl(socketUrl)) {
                    return;
                }
                validatePublicHttpUrl(socketUrl.toString(), {
                    allowedProtocols: ['ws:', 'wss:'],
                }).catch(() => {
                    this.logger.warn(
                        `Headless browser websocket opened to non-public origin: ${socketUrl.origin}`,
                    );
                });
            });
        };
        browserContext.pages().forEach(logUnroutedWebSockets);
        browserContext.on('page', logUnroutedWebSockets);

        // A render only ever loads pages on the instance; a top-frame
        // navigation to any other origin means something drove the page away.
        const logTopFrameNavigationAway = (page: playwright.Page) => {
            page.on('framenavigated', (frame) => {
                if (frame !== page.mainFrame() || !URL.canParse(frame.url())) {
                    return;
                }
                const frameUrl = new URL(frame.url());
                if (
                    (frameUrl.protocol !== 'http:' &&
                        frameUrl.protocol !== 'https:') ||
                    isInternalLightdashUrl(frameUrl)
                ) {
                    return;
                }
                this.logger.warn(
                    `Headless browser top frame navigated away from the instance: ${frameUrl.origin}`,
                );
            });
        };
        browserContext.pages().forEach(logTopFrameNavigationAway);
        browserContext.on('page', logTopFrameNavigationAway);

        await Promise.all([
            browserContext.route('**', async (route) => {
                const requestUrl = new URL(route.request().url());

                if (isInternalLightdashUrl(requestUrl)) {
                    try {
                        await route.continue({
                            headers: {
                                ...route.request().headers(),
                                [LightdashRequestMethodHeader]:
                                    RequestMethod.HEADLESS_BROWSER,
                                'Lightdash-Headless-Browser-Context': context,
                                'Lightdash-Headless-Browser-Context-Id': String(
                                    contextId ?? 'undefined',
                                ),
                            },
                        });
                    } catch {
                        await route.continue().catch(() => {});
                    }
                    return;
                }

                if (
                    await isAllowedDestination(requestUrl, ['http:', 'https:'])
                ) {
                    await route.continue().catch(() => {});
                    return;
                }

                await route.abort('accessdenied').catch(() => {});
            }),
            browserContext.routeWebSocket('**', async (webSocketRoute) => {
                const requestUrl = new URL(webSocketRoute.url());
                if (await isAllowedDestination(requestUrl, ['ws:', 'wss:'])) {
                    webSocketRoute.connectToServer();
                    return;
                }

                await webSocketRoute.close({
                    code: 1008,
                    reason: 'Destination is not permitted',
                });
            }),
        ]);
    }

    private async saveScreenshot({
        imageId,
        auth,
        url,
        lightdashPage,
        chartType,
        organizationUuid,
        authUserUuid,
        gridWidth = undefined,
        resourceUuid = undefined,
        resourceName = undefined,
        selector = 'body',
        chartTileUuids = undefined,
        sqlChartTileUuids = undefined,
        loomTileUuids = undefined,
        retries = this.lightdashConfig.headlessBrowser.maxScreenshotRetries ??
            DEFAULT_SCREENSHOT_RETRIES,
        context,
        contextId,
        captureId = useNanoid(),
        deliverySchedulerUuid,
        selectedTabs,
        sendNowSchedulerDashboardFilters,
        sendNowSchedulerFilters,
        sendNowSchedulerChartFilters,
        sendNowSchedulerParameters,
        sendNowSchedulerParameterControlValues,
        tileParameters,
        dashboardTileRenderRequest,
        outputFormat = 'image',
        withPdf = false,
        pdfPagination = 'crop',
        signal,
        requireSuccessfulRender = false,
    }: {
        imageId: string;
        auth: HeadlessBrowserAuth;
        url: string;
        lightdashPage?: LightdashPage;
        chartType?: string;
        organizationUuid?: string;
        authUserUuid: string;
        gridWidth?: number | undefined;
        resourceUuid?: string;
        resourceName?: string;
        selector?: string;
        chartTileUuids?: (string | null)[] | undefined;
        sqlChartTileUuids?: (string | null)[] | undefined;
        loomTileUuids?: (string | null)[] | undefined;
        retries?: number;
        context: ScreenshotContext;
        contextId?: unknown;
        captureId?: string;
        deliverySchedulerUuid?: string | null;
        selectedTabs: string[] | null;
        sendNowSchedulerDashboardFilters?: DashboardFilters | undefined;
        sendNowSchedulerFilters?: DashboardFilterRule[] | undefined;
        sendNowSchedulerChartFilters?: Filters | undefined;
        sendNowSchedulerParameters?: ParametersValuesMap | undefined;
        sendNowSchedulerParameterControlValues?: SchedulerParameterControlValues;
        tileParameters?: ExportContentPayload['tileParameters'];
        // Chart page only: run the chart as this dashboard tile ran it
        dashboardTileRenderRequest?: DashboardTileRenderRequest;
        outputFormat?: 'image' | 'pdf';
        withPdf?: boolean;
        // 'crop' (default): single-page PDF clipped to content.
        // 'cssPaged': multi-page PDF, uniform page height, print page breaks
        // between EXPORT_TAB_PAGE_CLASS containers (one per tab).
        // 'a4': A4 portrait pages, content flowing across them.
        pdfPagination?: 'crop' | 'cssPaged' | 'a4';
        signal?: AbortSignal;
        requireSuccessfulRender?: boolean;
    }): Promise<
        | {
              imageBuffer?: Buffer;
              pdfBuffer?: Buffer;
              /** Charts that rendered an error instead of their data. */
              erroredCount?: number;
          }
        | undefined
    > {
        this.logger.info(
            `with tiles ${JSON.stringify(chartTileUuids)} and ${JSON.stringify(
                sqlChartTileUuids,
            )}`,
        );
        assertHeadlessBrowserEnabled(this.lightdashConfig);
        if (this.lightdashConfig.headlessBrowser?.host === undefined) {
            this.logger.error(
                `Can't get screenshot if HEADLESS_BROWSER_HOST env variable is not defined`,
            );
            throw new Error(
                `Can't get screenshot if HEADLESS_BROWSER_HOST env variable is not defined`,
            );
        }
        const startTime = Date.now();
        let hasError = false;

        // eslint-disable-next-line no-param-reassign
        retries -= 1;

        return traceSpan(
            {
                name: 'UnfurlService.saveScreenshot',
                op: 'saveScreenshot',
            },
            async (span) => {
                Sentry.setTags({
                    'page.type': lightdashPage ?? 'undefined',
                    'page.context': context ?? 'undefined',
                    'page.minimalUrl': url ?? 'undefined',
                    'page.resourceUuid': resourceUuid ?? 'undefined',
                    'page.resourceName': resourceName ?? 'undefined',
                    'page.chartType': chartType ?? 'undefined',
                    'page.organizationUuid': organizationUuid ?? 'undefined',
                    'page.userUuid': authUserUuid ?? 'undefined',
                });

                let browser: playwright.Browser | undefined;
                let page: playwright.Page | undefined;
                let session: CaptureSession | undefined;
                let appContentHeight: number | undefined;
                const releaseSession = async () => {
                    const opened = session;
                    session = undefined;
                    if (opened) await this.closeCaptureSession(opened);
                };
                const abortCapture = () => {
                    void page?.close().catch(() => {});
                    void browser?.close().catch(() => {});
                };
                signal?.addEventListener('abort', abortCapture, { once: true });

                try {
                    signal?.throwIfAborted();
                    const { browserEndpoint } =
                        this.lightdashConfig.headlessBrowser;

                    // APP renders inside a cross-origin iframe sized 100vh.
                    // Starting tall avoids a mid-flight resize race where the
                    // child paints into the new area after the screenshot fires.
                    let initialViewport: { width: number; height: number };
                    if (chartType === ChartType.BIG_NUMBER) {
                        initialViewport = bigNumberViewport;
                    } else if (lightdashPage === LightdashPage.APP) {
                        initialViewport = {
                            ...appViewport,
                            width: gridWidth ?? appViewport.width,
                        };
                    } else if (lightdashPage === LightdashPage.AI_ARTIFACT) {
                        // Fixed frame: never widened by gridWidth or content.
                        initialViewport = {
                            width: aiArtifactViewport.width,
                            height: aiArtifactViewport.height,
                        };
                    } else if (lightdashPage === LightdashPage.DOCUMENT) {
                        initialViewport = documentViewport;
                    } else {
                        initialViewport = {
                            ...viewport,
                            width: gridWidth ?? viewport.width,
                        };
                    }

                    // Both page types host the sandboxed iframe SDK, which
                    // needs the app-style launch args (window sizing + secure
                    // context).
                    const usesAppLaunchArgs =
                        lightdashPage === LightdashPage.APP ||
                        lightdashPage === LightdashPage.AI_ARTIFACT;

                    const browserConnectionEndpoint = usesAppLaunchArgs
                        ? getAppBrowserEndpoint(
                              browserEndpoint,
                              initialViewport,
                              this.screenshotTimeoutMs +
                                  BROWSERLESS_SESSION_BUFFER_MS,
                              this.lightdashConfig.headlessBrowser
                                  .internalLightdashHost,
                          )
                        : browserEndpoint;

                    browser = await playwright.chromium.connectOverCDP(
                        browserConnectionEndpoint,
                        {
                            timeout: 1000 * 60 * 30, // 30 minutes
                            headers:
                                this.lightdashConfig.headlessBrowser
                                    .connectHeaders,
                            logger: {
                                isEnabled() {
                                    return true;
                                },
                                log: (name, severity, message, args): void => {
                                    const logMessage = `[${name}] ${message} ${JSON.stringify(
                                        args,
                                    )}`;
                                    switch (severity) {
                                        case 'warning':
                                            this.logger.warn(logMessage);
                                            break;
                                        case 'error':
                                            this.logger.error(logMessage);
                                            break;
                                        default:
                                            this.logger.debug(logMessage);
                                            break;
                                    }
                                },
                            },
                        },
                    );

                    signal?.throwIfAborted();
                    page = await browser.newPage({
                        viewport: initialViewport,
                        ...(lightdashPage === LightdashPage.AI_ARTIFACT
                            ? {
                                  deviceScaleFactor:
                                      aiArtifactViewport.deviceScaleFactor,
                              }
                            : {}),
                        serviceWorkers: 'block',
                        // Allow self-signed / untrusted certs when the
                        // internal Lightdash host is reached through an
                        // HTTPS ingress whose cert isn't in the browserless
                        // trust store. Opt-in via env var because it
                        // disables TLS validation for the entire context.
                        ignoreHTTPSErrors:
                            this.lightdashConfig.headlessBrowser
                                .internalLightdashHostIgnoreHttpsErrors,
                    });
                    signal?.throwIfAborted();

                    if (lightdashPage === LightdashPage.APP) {
                        await this.overrideCdpViewport(
                            page,
                            initialViewport,
                            `unfurlId: ${imageId}`,
                        );
                    } else if (lightdashPage === LightdashPage.AI_ARTIFACT) {
                        await this.overrideCdpViewport(
                            page,
                            initialViewport,
                            `unfurlId: ${imageId}`,
                            aiArtifactViewport.deviceScaleFactor,
                        );
                    }

                    await this.registerHeadlessBrowserRoutes({
                        browserContext: page.context(),
                        context,
                        contextId,
                    });

                    // Polyfill crypto.randomUUID (needed for Loom iframes)
                    await page.addInitScript(() => {
                        if (
                            typeof crypto !== 'undefined' &&
                            !crypto.randomUUID
                        ) {
                            /* eslint-disable no-bitwise */
                            crypto.randomUUID =
                                (): `${string}-${string}-${string}-${string}-${string}` =>
                                    '10000000-1000-4000-8000-100000000000'.replace(
                                        /[018]/g,
                                        (c: string) =>
                                            (
                                                Number(c) ^
                                                (crypto.getRandomValues(
                                                    new Uint8Array(1),
                                                )[0] &
                                                    (15 >> (Number(c) / 4)))
                                            ).toString(16),
                                    ) as `${string}-${string}-${string}-${string}-${string}`;
                            /* eslint-enable no-bitwise */
                        }
                    });

                    // Add sendNowSchedulerFilters and sendNowSchedulerParameters to the page session storage
                    await page.addInitScript(
                        (storage) => {
                            for (const [key, value] of Object.entries(
                                storage,
                            )) {
                                if (value) {
                                    window.sessionStorage.setItem(
                                        key,
                                        JSON.stringify(value),
                                    );
                                }
                            }
                        },
                        {
                            [SessionStorageKeys.SEND_NOW_SCHEDULER_FILTERS]:
                                sendNowSchedulerFilters,
                            [SessionStorageKeys.SEND_NOW_SCHEDULER_CHART_FILTERS]:
                                sendNowSchedulerChartFilters,
                            [SessionStorageKeys.SEND_NOW_SCHEDULER_DASHBOARD_FILTERS]:
                                sendNowSchedulerDashboardFilters,
                            [SessionStorageKeys.SEND_NOW_SCHEDULER_PARAMETERS]:
                                sendNowSchedulerParameters,
                            [SessionStorageKeys.SEND_NOW_SCHEDULER_PARAMETER_CONTROL_VALUES]:
                                sendNowSchedulerParameterControlValues,
                            [`dashboardExportTileParameters:${resourceUuid}`]:
                                tileParameters,
                            [SessionStorageKeys.DASHBOARD_TILE_RENDER_REQUEST]:
                                dashboardTileRenderRequest,
                            [SessionStorageKeys.HEADLESS_CAPTURE]: true,
                        },
                    );

                    if (auth.type === 'session') {
                        // Minted per attempt, after any browser queue wait
                        const purpose = buildCapturePurpose(
                            context,
                            captureId,
                            contextId,
                            deliverySchedulerUuid,
                        );
                        session = await this.openCaptureSession(
                            auth.userUuid,
                            purpose,
                        );
                        await page
                            .context()
                            .addCookies([
                                buildCaptureSessionCookie(url, session),
                            ]);
                    }

                    page.on('requestfailed', (request) => {
                        this.logger.warn(
                            `Headless browser request error - method: ${request.method()}, url: ${request.url()}, text: ${
                                request.failure()?.errorText
                            }`,
                        );
                    });

                    page.on('console', (msg) => {
                        const type = msg.type();
                        if (type === 'error') {
                            const location = msg.location();
                            const text = msg.text();
                            // Match across both the message text and the
                            // resource URL: Chrome puts the URL in
                            // location.url for resource-fetch failures
                            // ("Failed to load resource: net::ERR_FAILED")
                            // and in text for CORS rejections
                            // ("Access to font at '...' has been blocked").
                            const surface = `${location.url} ${text}`;
                            // Suppress known-benign noise (Google Fonts
                            // CORS/fetch failures, CSP report-only
                            // directives) so real JS errors dominate the
                            // error stream.
                            const isBenign =
                                /upgrade-insecure-requests.*report-only/i.test(
                                    surface,
                                ) ||
                                /Cross-Origin-Opener-Policy.*ignored/i.test(
                                    surface,
                                ) ||
                                /fonts\.gstatic\.com/i.test(surface);

                            if (isBenign) {
                                this.logger.debug(
                                    `Headless browser console error (benign) - file: ${location.url}, text: ${text}`,
                                );
                            } else {
                                this.logger.error(
                                    `Headless browser console error - unfurlId: ${imageId}, pageUrl: ${url}, file: ${location.url}:${location.lineNumber}:${location.columnNumber}, text: ${text}`,
                                );
                            }
                        }
                    });

                    // Log all query results errors
                    page.on('response', async (response) => {
                        const responseUrl = response.url();

                        // Skip /query/{uuid}/results - uses chunked encoding, handled separately
                        const isSqlResultsEndpoint =
                            /\/query\/[0-9a-f-]+\/results/.test(responseUrl);
                        if (isSqlResultsEndpoint) {
                            return; // Skip logging for SQL chart results (chunked response)
                        }

                        const resultsEndpointRegexes = [
                            createQueryEndpointRegex, // create query
                            paginatedQueryEndpointRegex, // get paginated results
                        ];
                        const isResultsEndpointMatch =
                            resultsEndpointRegexes.some((regex) =>
                                regex.test(responseUrl),
                            );

                        const isHealthEndpointMatch =
                            responseUrl.includes('api/v1/health');

                        if (isHealthEndpointMatch) {
                            response.body().then(
                                (buffer) => {
                                    const status = response.status();
                                    if (status >= 400) {
                                        this.logger.error(
                                            `Headless browser response error - url: ${responseUrl}, code: ${response.status()}, text: ${buffer}`,
                                        );
                                    } else {
                                        try {
                                            const json = JSON.parse(
                                                buffer.toString(),
                                            ) as {
                                                status: 'ok';
                                                results: HealthState;
                                            };
                                            if (
                                                json.results.isAuthenticated ===
                                                false
                                            ) {
                                                this.logger.error(
                                                    `Headless browser health check failed: user is not authenticated - url: ${responseUrl}`,
                                                );
                                            }
                                        } catch (parseError) {
                                            this.logger.warn(
                                                `Failed to parse health response - url: ${responseUrl}, error: ${getErrorMessage(
                                                    parseError,
                                                )}`,
                                            );
                                        }
                                    }
                                },
                                (error) => {
                                    this.logger.error(
                                        `Headless browser response buffer error: ${getErrorMessage(
                                            error,
                                        )}`,
                                    );
                                },
                            );
                        }

                        if (isResultsEndpointMatch) {
                            response.body().then(
                                (buffer) => {
                                    const status = response.status();
                                    if (status >= 400) {
                                        this.logger.error(
                                            `Headless browser response error - url: ${responseUrl}, code: ${response.status()}, text: ${buffer}`,
                                        );
                                    } else if (
                                        paginatedQueryEndpointRegex.test(
                                            responseUrl,
                                        )
                                    ) {
                                        try {
                                            const json = JSON.parse(
                                                buffer.toString(),
                                            ) as Partial<{
                                                status: 'ok';
                                                results: ApiGetAsyncQueryResults;
                                            }>;
                                            if (
                                                json.results?.status ===
                                                QueryHistoryStatus.ERROR
                                            ) {
                                                this.logger.error(
                                                    `Headless browser response error while fetching paginated results - url: ${responseUrl}, text: ${json.results.error}`,
                                                );
                                            }
                                        } catch (parseError) {
                                            this.logger.warn(
                                                `Failed to parse paginated query response - url: ${responseUrl}, error: ${getErrorMessage(
                                                    parseError,
                                                )}`,
                                            );
                                        }
                                    }
                                },
                                (error) => {
                                    this.logger.error(
                                        `Headless browser response buffer error: ${getErrorMessage(
                                            error,
                                        )}`,
                                    );
                                },
                            );
                        }
                    });

                    try {
                        let chartResultsPromises:
                            | (Promise<unknown> | undefined)[]
                            | undefined;

                        if (lightdashPage === LightdashPage.DASHBOARD) {
                            // Wait for the all charts to load if we are in a dashboard
                            let exploreChartResultsPromise:
                                | Promise<unknown>
                                | undefined;

                            // Create separate arrays for each type of SQL response
                            let sqlInitialLoadPromises:
                                | (Promise<playwright.Response> | undefined)[]
                                | undefined;
                            let sqlResultsJobPromises:
                                | (Promise<playwright.Response> | undefined)[]
                                | undefined;
                            let sqlResultsPromises:
                                | (Promise<void> | undefined)[]
                                | undefined;
                            let sqlPivotPromises:
                                | (Promise<playwright.Response> | undefined)[]
                                | undefined;

                            const filteredSqlChartTileUuids =
                                sqlChartTileUuids?.filter(
                                    (id): id is string => !!id,
                                );

                            this.logger.info(
                                `Dashboard screenshot: SQL chart tiles - original count: ${
                                    sqlChartTileUuids?.length || 0
                                }, filtered count: ${
                                    filteredSqlChartTileUuids?.length || 0
                                }`,
                            );

                            let loomTileResultsPromises:
                                | (Promise<ElementHandle | null> | undefined)[]
                                | undefined;

                            if (loomTileUuids && loomTileUuids.length > 0) {
                                this.logger.info(
                                    `Dashboard screenshot: Waiting for ${loomTileUuids.length} Loom tile(s) to load`,
                                );
                                loomTileResultsPromises = loomTileUuids.map(
                                    (id) =>
                                        page?.waitForSelector(
                                            `#loom-loaded-${id}`,
                                            {
                                                state: 'attached',
                                                timeout:
                                                    this.screenshotTimeoutMs,
                                            },
                                        ),
                                );
                            }

                            chartResultsPromises = [
                                exploreChartResultsPromise,
                                ...(loomTileResultsPromises || []),
                                ...(sqlInitialLoadPromises || []),
                                ...(sqlResultsJobPromises || []),
                                ...(sqlResultsPromises || []),
                                ...(sqlPivotPromises || []),
                            ];
                        }

                        // The embed token lives only in the hash so it never reaches logs.
                        await page.goto(
                            auth.type === 'embedToken'
                                ? `${url}#${auth.embedToken}`
                                : url,
                            {
                                timeout: 150000,
                            },
                        );

                        const blockingElementChecks = [
                            {
                                selector: SCREENSHOT_SELECTORS.ERROR_BOUNDARY,
                                getError: async (
                                    el: playwright.ElementHandle,
                                ) => {
                                    const errorMessage =
                                        await el.getAttribute(
                                            'data-error-message',
                                        );
                                    const sentryEventId = await el.getAttribute(
                                        'data-sentry-event-id',
                                    );
                                    const details = `message: ${errorMessage}, sentryEventId: ${sentryEventId}, url: ${url}`;
                                    return {
                                        logMessage: `Error boundary detected on page - ${details}`,
                                        message: `Frontend error boundary detected: ${
                                            errorMessage || 'Unknown error'
                                        }`,
                                    };
                                },
                            },
                            {
                                selector: SCREENSHOT_SELECTORS.LOGIN_PAGE,
                                getError: async () => ({
                                    logMessage: `Login page detected - authentication failed for screenshot request, url: ${url}`,
                                    message:
                                        'Authentication failed: redirected to login page instead of requested content',
                                }),
                            },
                        ];

                        const blockingResults = await Promise.all(
                            blockingElementChecks.map(async (check) => ({
                                check,
                                element: await page!
                                    .locator(check.selector)
                                    .first()
                                    .elementHandle({ timeout: 1000 })
                                    .catch(() => null),
                            })),
                        );

                        const blocking = blockingResults.find(
                            (r) => r.element !== null,
                        );
                        if (blocking && blocking.element) {
                            const errorInfo = await blocking.check.getError(
                                blocking.element,
                            );
                            this.logger.error(errorInfo.logMessage);
                            throw new ScreenshotError(errorInfo.message, {
                                lightdashPage,
                                context,
                            });
                        }

                        if (chartResultsPromises) {
                            await Promise.allSettled(chartResultsPromises);
                        }
                    } catch (e) {
                        // Re-throw ScreenshotError (e.g., from error boundary detection)
                        if (e instanceof ScreenshotError) {
                            throw e;
                        }
                        this.logger.warn(
                            `Got a timeout when waiting for the page to load, returning current content`,
                        );
                    }

                    if (lightdashPage === LightdashPage.APP) {
                        // Apps render inside a sandboxed cross-origin iframe,
                        // so a DOM-level indicator inside the iframe doesn't
                        // bubble out to the parent. `MinimalApp` mounts the
                        // ready indicator on the *parent* page once the iframe
                        // has loaded and all SDK-bridge queries have settled
                        // (the bridge sees every metric query the iframe
                        // runs). After the signal we sleep briefly so CSS /
                        // chart entrance animations can finish.
                        const APP_ANIMATION_BUFFER_MS = 5_000;
                        this.logger.info(
                            `Waiting for app screenshot ready indicator (timeout ${this.screenshotTimeoutMs}ms) - unfurlId: ${imageId}`,
                        );
                        const waitStart = Date.now();
                        try {
                            await page.waitForSelector(
                                SCREENSHOT_SELECTORS.READY_INDICATOR,
                                {
                                    state: 'attached',
                                    timeout: this.screenshotTimeoutMs,
                                },
                            );
                            this.logger.info(
                                `App ready indicator found - waiting ${APP_ANIMATION_BUFFER_MS}ms for animations - unfurlId: ${imageId}`,
                            );
                            this.analytics.track({
                                event: 'headless_browser.app_ready_wait',
                                anonymousId: LightdashAnalytics.anonymousId,
                                properties: {
                                    ready: true,
                                    waitMs: Date.now() - waitStart,
                                    context,
                                    imageId,
                                },
                            });
                        } catch (waitError) {
                            if (requireSuccessfulRender) throw waitError;
                            // Fall through to the animation buffer so the
                            // screenshot still happens for apps that never
                            // signal (older bundles, or pathological cases).
                            this.logger.warn(
                                `App ready indicator not detected within ${this.screenshotTimeoutMs}ms; proceeding with animation buffer only - unfurlId: ${imageId}`,
                            );
                            this.analytics.track({
                                event: 'headless_browser.app_ready_wait',
                                anonymousId: LightdashAnalytics.anonymousId,
                                properties: {
                                    ready: false,
                                    waitMs: Date.now() - waitStart,
                                    context,
                                    imageId,
                                },
                            });
                        }
                        // page.evaluate keeps CDP traffic flowing during the
                        // animation buffer so a remote Chromium doesn't drop
                        // the connection on idle.
                        await page.evaluate(
                            (ms) =>
                                new Promise((resolve) => {
                                    setTimeout(resolve, ms);
                                }),
                            APP_ANIMATION_BUFFER_MS,
                        );
                    } else {
                        if (
                            lightdashPage === LightdashPage.DASHBOARD ||
                            lightdashPage === LightdashPage.DOCUMENT
                        ) {
                            try {
                                const expandedHeight =
                                    await expandViewportToDashboardGrid(
                                        page,
                                        initialViewport.width,
                                        this.screenshotTimeoutMs,
                                        lightdashPage === LightdashPage.DOCUMENT
                                            ? SCREENSHOT_SELECTORS.DOCUMENT_EXPORT
                                            : SCREENSHOT_SELECTORS.DASHBOARD_GRID,
                                    );
                                if (expandedHeight) {
                                    this.logger.info(
                                        `Expanded viewport to dashboard grid height ${expandedHeight}px before ready wait - unfurlId: ${imageId}`,
                                    );
                                }
                            } catch (expandError) {
                                // Best effort: the ready wait below still
                                // runs and reports which tiles never settled.
                                this.logger.warn(
                                    `Could not expand viewport to dashboard grid before ready wait - unfurlId: ${imageId}, error: ${getErrorMessage(
                                        expandError,
                                    )}`,
                                );
                            }
                        }
                        this.logger.info(
                            `Waiting for screenshot ready indicator - unfurlId: ${imageId}`,
                        );
                        try {
                            await page.waitForSelector(
                                SCREENSHOT_SELECTORS.READY_INDICATOR,
                                {
                                    state: 'attached',
                                    timeout: this.screenshotTimeoutMs,
                                },
                            );
                            this.logger.info(
                                `Screenshot ready indicator found - page is ready - unfurlId: ${imageId}`,
                            );
                            await this.logCustomChartReadyFallbacks(
                                page,
                                url,
                                imageId,
                            );
                        } catch (waitError) {
                            // Probe the always-mounted progress indicator to
                            // find out which tiles never reported
                            // ready/errored. Logged before re-throwing so
                            // callers (and retries) can see exactly which
                            // tile is blocking the indicator.
                            await this.logUnreadyTilesOnTimeout(
                                page,
                                url,
                                imageId,
                            );
                            throw waitError;
                        }
                    }

                    if (
                        requireSuccessfulRender &&
                        (await page.getAttribute(
                            SCREENSHOT_SELECTORS.READY_INDICATOR,
                            'data-status',
                        )) !== 'ready'
                    ) {
                        throw new UnexpectedServerError(
                            'Artifact visualization did not render successfully',
                        );
                    }
                    let erroredCount: number | undefined;
                    if (lightdashPage === LightdashPage.DOCUMENT) {
                        const indicator = page.locator(
                            SCREENSHOT_SELECTORS.READY_INDICATOR,
                        );
                        // Never deliver a Document's load error as its PDF
                        if (
                            (await indicator.getAttribute('data-status')) ===
                            SCREENSHOT_FAILED_STATUS
                        ) {
                            throw new UnexpectedServerError(
                                'The document could not be loaded for export',
                            );
                        }
                        erroredCount = Number(
                            (await indicator.getAttribute(
                                'data-tiles-errored',
                            )) ?? 0,
                        );
                    }
                    signal?.throwIfAborted();

                    if (lightdashPage === LightdashPage.APP) {
                        // The app is rendered inside a sandboxed iframe sized
                        // to 100vh on the parent. The initial app viewport is
                        // deliberately tall enough to hold normal app content,
                        // so measure the iframe's inner content but do not
                        // resize the iframe here. Post-load iframe/viewport
                        // resizes force cross-origin OOPIF apps to re-layout
                        // and can race with the screenshot paint.
                        try {
                            const frames = page!.frames();
                            const mainFrame = page!.mainFrame();
                            const appFrame = frames.find(
                                (f) => f !== mainFrame,
                            );
                            if (appFrame) {
                                // `scrollHeight` is unreliable: it
                                // under-reports when ancestor overflow
                                // hides content, and over-reports when
                                // `min-height: 100vh` is set. Instead,
                                // walk leaf elements and use
                                // getBoundingClientRect, which reflects
                                // actual rendered position regardless
                                // of overflow.
                                const contentHeight = await appFrame.evaluate(
                                    () => {
                                        // Opt-in: honor an element flagged with
                                        // `data-screenshot-bounds` as the content extent.
                                        const explicit = document.querySelector(
                                            '[data-screenshot-bounds]',
                                        );
                                        if (explicit) {
                                            const r =
                                                explicit.getBoundingClientRect();
                                            if (r.width > 0 && r.height > 0) {
                                                return Math.ceil(r.bottom);
                                            }
                                        }
                                        let maxBottom = 0;
                                        const root =
                                            document.querySelector('#root') ??
                                            document.body;
                                        if (root) {
                                            const walker =
                                                document.createTreeWalker(
                                                    root,
                                                    NodeFilter.SHOW_ELEMENT,
                                                );
                                            let node: Node | null =
                                                walker.currentNode;
                                            while (node) {
                                                const el = node as Element;
                                                if (el.children.length === 0) {
                                                    const rect =
                                                        el.getBoundingClientRect();
                                                    if (
                                                        rect.width > 0 &&
                                                        rect.height > 0
                                                    ) {
                                                        maxBottom = Math.max(
                                                            maxBottom,
                                                            rect.bottom,
                                                        );
                                                    }
                                                }
                                                node = walker.nextNode();
                                            }
                                        }
                                        // Empty body — shouldn't happen for a
                                        // real app, but fall back to
                                        // scrollHeight rather than collapsing
                                        // the iframe to zero.
                                        if (maxBottom === 0) {
                                            return Math.max(
                                                document.documentElement
                                                    .scrollHeight,
                                                document.body?.scrollHeight ??
                                                    0,
                                            );
                                        }
                                        return Math.ceil(maxBottom);
                                    },
                                );
                                this.logger.info(
                                    `App content measured at ${contentHeight}px - unfurlId: ${imageId}`,
                                );
                                appContentHeight = Math.min(
                                    Math.max(
                                        contentHeight,
                                        APP_SCREENSHOT_MIN_HEIGHT,
                                    ),
                                    appViewport.height,
                                );
                            }
                        } catch (err) {
                            this.logger.warn(
                                `App content measurement failed; falling back to viewport capture - unfurlId: ${imageId}, err: ${getErrorMessage(
                                    err,
                                )}`,
                            );
                        }
                    }

                    // Auto-detect CJK language from page content and set
                    // <html lang="..."> so CSS :lang() rules select the
                    // correct Noto Sans CJK font variant for screenshots.
                    const detectedLang = await page.evaluate(() => {
                        const text = document.body.innerText;
                        if (/[\u3040-\u309F\u30A0-\u30FF]/.test(text))
                            return 'ja';
                        if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(text))
                            return 'ko';
                        if (/[\u4E00-\u9FFF]/.test(text)) {
                            // Distinguish Simplified vs Traditional Chinese
                            // by checking for script-specific character variants
                            const simplified = (
                                text.match(
                                    /[\u4EEC\u56FD\u5B66\u5BF9\u8FD9\u8BA9\u8BF4\u4E1C\u7ECF\u5F00]/g,
                                ) ?? []
                            ).length;
                            const traditional = (
                                text.match(
                                    /[\u5011\u570B\u5B78\u5C0D\u9019\u8B93\u8AAA\u6771\u7D93\u958B]/g,
                                ) ?? []
                            ).length;
                            return traditional > simplified ? 'zh-TW' : 'zh-CN';
                        }
                        return null;
                    });
                    if (detectedLang) {
                        await page.evaluate(
                            (lang) =>
                                document.documentElement.setAttribute(
                                    'lang',
                                    lang,
                                ),
                            detectedLang,
                        );
                        this.logger.info(
                            `Auto-detected CJK language: ${detectedLang}`,
                        );
                    }

                    let finalSelector = selector;

                    if (lightdashPage === LightdashPage.EXPLORE) {
                        finalSelector = `[data-testid="visualization"]`;
                    } else if (lightdashPage === LightdashPage.DASHBOARD) {
                        finalSelector = SCREENSHOT_SELECTORS.DASHBOARD_GRID;
                        // Rolling-deploy fallback: a new backend may briefly
                        // serve an old frontend bundle that doesn't render
                        // the wrapper introduced for multi-tab PDF exports.
                        // In that case the new selector matches nothing —
                        // fall back to the legacy `.react-grid-layout` class
                        // (which the third-party grid library still applies)
                        // so the screenshot still finds an element. Safe to
                        // remove once all in-flight bundles are past this
                        // change.
                        if ((await page.locator(finalSelector).count()) === 0) {
                            finalSelector = '.react-grid-layout';
                        }
                    } else if (lightdashPage === LightdashPage.DOCUMENT) {
                        finalSelector = SCREENSHOT_SELECTORS.DOCUMENT_EXPORT;
                    }

                    // AI artifacts keep their fixed frame; Documents print
                    // to pages, so their viewport height doesn't matter.
                    if (
                        lightdashPage !== LightdashPage.AI_ARTIFACT &&
                        lightdashPage !== LightdashPage.DOCUMENT
                    ) {
                        const fullPage = await page.locator(finalSelector);
                        const fullPageSize = await fullPage?.boundingBox({
                            timeout: this.screenshotTimeoutMs,
                        });

                        if (
                            chartType !== ChartType.BIG_NUMBER &&
                            lightdashPage !== LightdashPage.APP &&
                            fullPageSize?.height
                        ) {
                            await page.setViewportSize({
                                width: gridWidth ?? viewport.width,
                                height: Math.round(fullPageSize.height),
                            });
                            // Viewport changes can trigger layout shifts - wait for things to settle
                            // before taking the shot 📸
                            await page.waitForTimeout(100);
                        }
                    }

                    // Helper: generate PDF from the current page state
                    const generatePdf = async () => {
                        if (pdfPagination === 'a4') {
                            const pdfBytes = await page!.pdf({
                                format: 'A4',
                                scale: DOCUMENT_PDF_SCALE,
                                printBackground: true,
                                displayHeaderFooter: true,
                                headerTemplate: '<span></span>',
                                footerTemplate:
                                    '<div style="width:100%;padding:0 15mm;font-size:8px;color:#868e96;text-align:right;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
                                margin: {
                                    top: DOCUMENT_PDF_MARGIN,
                                    right: DOCUMENT_PDF_MARGIN,
                                    bottom: DOCUMENT_PDF_MARGIN,
                                    left: DOCUMENT_PDF_MARGIN,
                                },
                            });
                            return Buffer.from(pdfBytes);
                        }
                        const pdfWidth = gridWidth ?? viewport.width;
                        // One native multi-page PDF. Uniform page height =
                        // tallest tab container; print CSS breaks each tab onto
                        // its own page. No pageRanges, no crop — let it paginate.
                        // Every page is the tallest tab's height, so shorter
                        // tabs get bottom whitespace — a deliberate product
                        // decision (single render over native per-tab heights).
                        if (pdfPagination === 'cssPaged') {
                            const tallestTab = await page!.evaluate(
                                (tabPageClass) => {
                                    const els = Array.from(
                                        document.querySelectorAll(
                                            `.${tabPageClass}`,
                                        ),
                                    );
                                    let maxHeight = 0;
                                    for (const el of els) {
                                        const { height } =
                                            el.getBoundingClientRect();
                                        if (height > maxHeight)
                                            maxHeight = height;
                                    }
                                    return Math.ceil(maxHeight);
                                },
                                EXPORT_TAB_PAGE_CLASS,
                            );
                            // Buffer absorbs sub-pixel rounding so the tallest
                            // tab never spills onto a blank extra page.
                            const pageHeight =
                                tallestTab > 0 ? tallestTab + 4 : 800;
                            const pdfBytes = await page!.pdf({
                                width: `${pdfWidth}px`,
                                height: `${pageHeight}px`,
                                printBackground: true,
                                margin: {
                                    top: 0,
                                    right: 0,
                                    bottom: 0,
                                    left: 0,
                                },
                            });
                            return Buffer.from(pdfBytes);
                        }
                        // Measure the actual content area: use the element's
                        // bounding box bottom (accounts for position on page)
                        // but also check children in case the container has
                        // extra CSS height beyond its content
                        const contentBottom = await page!.evaluate(
                            (sel: string) => {
                                const container = document.querySelector(sel);
                                if (!container) return 800;
                                let maxBottom = 0;
                                for (const child of Array.from(
                                    container.children,
                                )) {
                                    const rect = child.getBoundingClientRect();
                                    if (
                                        rect.height > 0 &&
                                        rect.bottom > maxBottom
                                    )
                                        maxBottom = rect.bottom;
                                }
                                // Fall back to container's own bottom if no
                                // children found
                                if (maxBottom === 0) {
                                    maxBottom =
                                        container.getBoundingClientRect()
                                            .bottom;
                                }
                                return Math.ceil(maxBottom);
                            },
                            finalSelector,
                        );
                        const clip = {
                            x: 0,
                            y: 0,
                            width: pdfWidth,
                            height: contentBottom,
                        };
                        const pdfBytes = await page!.pdf({
                            width: `${clip.width}px`,
                            height: `${clip.height}px`,
                            printBackground: true,
                            pageRanges: '1',
                            margin: {
                                top: 0,
                                right: 0,
                                bottom: 0,
                                left: 0,
                            },
                        });
                        return cropPdfToClip(Buffer.from(pdfBytes), clip);
                    };

                    // PDF-only output
                    // Take a screenshot first to force the browser to fully
                    // paint all canvas elements (e.g. ECharts).  page.pdf()
                    // alone unreliably captures canvas content.  This matches
                    // the IMAGE+withPdf path where screenshot precedes PDF.
                    if (outputFormat === 'pdf') {
                        if (
                            lightdashPage === LightdashPage.DASHBOARD ||
                            lightdashPage === LightdashPage.EXPLORE
                        ) {
                            await page.locator(finalSelector).screenshot({
                                animations: 'disabled',
                                timeout: this.screenshotTimeoutMs,
                            });
                        } else {
                            await page.screenshot({
                                fullPage: true,
                                animations: 'disabled',
                            });
                        }
                        const pdfBuffer = await generatePdf();
                        return { pdfBuffer, erroredCount };
                    }

                    // Take screenshot
                    let imageBuffer: Buffer;
                    if (
                        lightdashPage === LightdashPage.DASHBOARD ||
                        lightdashPage === LightdashPage.EXPLORE
                    ) {
                        imageBuffer = await page
                            .locator(finalSelector)
                            .screenshot({
                                animations: 'disabled',
                                timeout: this.screenshotTimeoutMs,
                            });
                    } else if (lightdashPage === LightdashPage.APP) {
                        // Leave the iframe at the initial tall viewport and
                        // crop the screenshot to the measured app content.
                        // Cropping avoids another iframe or page viewport
                        // resize after the app has painted.
                        const iframeBox = await page
                            .locator('iframe')
                            .first()
                            .boundingBox({ timeout: this.screenshotTimeoutMs });

                        if (iframeBox) {
                            const clipWidth = Math.max(
                                1,
                                Math.min(
                                    Math.round(iframeBox.width),
                                    gridWidth ?? appViewport.width,
                                ),
                            );
                            const clipHeight = Math.max(
                                1,
                                Math.min(
                                    Math.round(iframeBox.height),
                                    Math.round(
                                        appContentHeight ?? appViewport.height,
                                    ),
                                ),
                            );
                            imageBuffer = await page.screenshot({
                                animations: 'disabled',
                                timeout: this.screenshotTimeoutMs,
                                clip: {
                                    x: iframeBox.x,
                                    y: iframeBox.y,
                                    width: clipWidth,
                                    height: clipHeight,
                                },
                            });
                        } else {
                            imageBuffer = await page
                                .locator('iframe')
                                .first()
                                .screenshot({
                                    animations: 'disabled',
                                    timeout: this.screenshotTimeoutMs,
                                });
                        }
                    } else if (lightdashPage === LightdashPage.AI_ARTIFACT) {
                        // Fixed-frame capture at the declared viewport.
                        imageBuffer = await page.screenshot({
                            animations: 'disabled',
                            timeout: this.screenshotTimeoutMs,
                        });
                    } else if (lightdashPage === LightdashPage.DOCUMENT) {
                        // A preview of a long Document stays one viewport tall
                        const documentBox = await page
                            .locator(finalSelector)
                            .boundingBox({ timeout: this.screenshotTimeoutMs });
                        imageBuffer = await page.screenshot({
                            animations: 'disabled',
                            timeout: this.screenshotTimeoutMs,
                            clip: {
                                x: documentBox?.x ?? 0,
                                y: documentBox?.y ?? 0,
                                width:
                                    documentBox?.width ??
                                    documentViewport.width,
                                height: Math.min(
                                    documentBox?.height ??
                                        documentViewport.height,
                                    documentViewport.height,
                                ),
                            },
                        });
                    } else {
                        // Full page screenshot for charts
                        imageBuffer = await page.screenshot({
                            fullPage: true,
                            animations: 'disabled',
                        });
                    }

                    // Also generate PDF in the same browser session
                    const pdfBuffer = withPdf ? await generatePdf() : undefined;

                    return { imageBuffer, pdfBuffer };
                } catch (e) {
                    const errorMessage = getErrorMessage(e);
                    const isQueueFullError = isBrowserQueueFullError(e);
                    const isRetryableError =
                        e instanceof playwright.errors.TimeoutError ||
                        // Following error messages were taken from the Playwright source code
                        errorMessage.includes('Protocol error') ||
                        errorMessage.includes('ECONNREFUSED') ||
                        errorMessage.includes('Target crashed') ||
                        errorMessage.includes(
                            'Target page, context or browser has been closed',
                        ) ||
                        errorMessage.includes('not attached to the DOM') ||
                        isQueueFullError;

                    if (isRetryableError && retries && !signal?.aborted) {
                        const maxRetries =
                            this.lightdashConfig.headlessBrowser
                                .maxScreenshotRetries ??
                            DEFAULT_SCREENSHOT_RETRIES;
                        const baseDelayMs =
                            this.lightdashConfig.headlessBrowser
                                .retryBaseDelayMs ??
                            DEFAULT_BACKOFF_BASE_DELAY_MS;

                        const retryCount = maxRetries - retries - 1;
                        const delay = getBackoffDelay(retryCount, baseDelayMs);

                        this.logger.info(
                            `Retrying screenshot (attempt ${retryCount + 2}/${
                                maxRetries + 1
                            }) after ${delay}ms for url ${url}, type: ${lightdashPage}, unfurlId: ${imageId}. Error: ${getErrorMessage(
                                e,
                            )}`,
                        );

                        span.setAttributes({
                            is_retrying: true,
                        });

                        // Clean up resources and wait before retry
                        if (page) await page.close().catch(() => {});
                        if (browser) await browser.close().catch(() => {});
                        await releaseSession();
                        await sleep(delay);

                        return await this.saveScreenshot({
                            authUserUuid,
                            imageId,
                            auth,
                            url,
                            lightdashPage,
                            chartType,
                            organizationUuid,
                            gridWidth,
                            resourceUuid,
                            resourceName,
                            selector,
                            chartTileUuids,
                            sqlChartTileUuids,
                            loomTileUuids,
                            retries,
                            context,
                            contextId,
                            captureId,
                            deliverySchedulerUuid,
                            selectedTabs,
                            sendNowSchedulerDashboardFilters,
                            sendNowSchedulerFilters,
                            sendNowSchedulerChartFilters,
                            sendNowSchedulerParameters,
                            sendNowSchedulerParameterControlValues,
                            tileParameters,
                            dashboardTileRenderRequest,
                            outputFormat,
                            withPdf,
                            pdfPagination,
                            signal,
                            requireSuccessfulRender,
                        });
                    }

                    hasError = true;
                    // Capture login refused: keep the caller-facing error type
                    if (e instanceof AuthorizationError) throw e;

                    this.logger.error(
                        `Unable to fetch screenshots for scheduler with url ${url}, of type: ${lightdashPage}, unfurlId: ${imageId}. Message: ${getErrorMessage(
                            e,
                        )}`,
                    );

                    const errorType =
                        e instanceof playwright.errors.TimeoutError
                            ? 'timeout'
                            : 'failed';
                    span.setStatus({
                        code: 2, // Error
                    });

                    // All of these errors are related to connection issues and usually
                    // arise because the headless browser either crashed while handling the request
                    // or crash before and can't be reached. We are grouping them togther here
                    // for a user-friendly error message, but we keep the original error message in the logs.
                    const isConnectionError =
                        errorMessage.includes('ECONNREFUSED') ||
                        errorMessage.includes('ENOTFOUND') ||
                        errorMessage.includes('ECONNRESET');

                    const rejectedOrOriginalMessage =
                        isBrowserRejectedConnectionError(e)
                            ? BROWSER_REJECTED_CONNECTION_MESSAGE
                            : errorMessage;

                    throw new ScreenshotError(
                        `Screenshot ${errorType}: ${
                            isConnectionError
                                ? 'There was a connection error while capturing the screenshot. This often indicates a heavy load on the screenshot service and the delivery cannot be completed at this time.'
                                : rejectedOrOriginalMessage
                        }`,
                        // The raw error and URL stay in the logs: this data is returned to the caller.
                        { lightdashPage, context },
                    );
                } finally {
                    signal?.removeEventListener('abort', abortCapture);
                    try {
                        if (page) await page.close();
                        if (browser) await browser.close(); // clears all created contexts belonging to this browser and disconnects from the browser server.
                    } finally {
                        await releaseSession();
                    }

                    const executionTime = Date.now() - startTime;
                    this.logger.info(
                        `UnfurlService saveScreenshot took ${executionTime} ms - unfurlId: ${imageId}`,
                    );
                }
            },
        );
    }

    // Browserless drops Playwright's viewport over CDP; push it to Chrome.
    private async overrideCdpViewport(
        page: playwright.Page,
        size: { width: number; height: number },
        logContext: string,
        deviceScaleFactor = 1,
    ): Promise<void> {
        try {
            const cdp = await page.context().newCDPSession(page);
            await cdp.send('Emulation.setDeviceMetricsOverride', {
                width: size.width,
                height: size.height,
                deviceScaleFactor,
                mobile: false,
            });
        } catch (cdpErr) {
            this.logger.warn(
                `[APP] CDP viewport override failed; falling through - ${logContext}, err: ${
                    cdpErr instanceof Error ? cdpErr.message : String(cdpErr)
                }`,
            );
        }
    }

    // Fail-closed: a missing ready indicator, missing global or invalid
    // manifest all throw — an empty manifest would ship a partial delivery.
    async captureAppDeliveryManifest({
        url,
        authUserUuid,
        contextId,
        deliverySchedulerUuid,
    }: {
        url: string;
        authUserUuid: string;
        contextId?: string;
        deliverySchedulerUuid?: string | null;
    }): Promise<DeliveryCaptureManifest> {
        assertHeadlessBrowserEnabled(this.lightdashConfig);
        if (this.lightdashConfig.headlessBrowser?.host === undefined) {
            throw new UnexpectedServerError(
                `Can't capture app delivery queries if HEADLESS_BROWSER_HOST env variable is not defined`,
            );
        }
        let browser: playwright.Browser | undefined;
        let page: playwright.Page | undefined;
        let session: CaptureSession | undefined;
        try {
            browser = await playwright.chromium.connectOverCDP(
                getAppBrowserEndpoint(
                    this.lightdashConfig.headlessBrowser.browserEndpoint,
                    appViewport,
                    this.screenshotTimeoutMs + BROWSERLESS_SESSION_BUFFER_MS,
                    this.lightdashConfig.headlessBrowser.internalLightdashHost,
                ),
                {
                    timeout: 1000 * 60 * 30,
                    headers:
                        this.lightdashConfig.headlessBrowser.connectHeaders,
                },
            );
            page = await browser.newPage({
                viewport: appViewport,
                serviceWorkers: 'block',
                ignoreHTTPSErrors:
                    this.lightdashConfig.headlessBrowser
                        .internalLightdashHostIgnoreHttpsErrors,
            });
            // Same geometry as the screenshot render so the app issues the
            // same set of queries.
            await this.overrideCdpViewport(
                page,
                appViewport,
                `contextId: ${contextId}`,
            );

            await this.registerHeadlessBrowserRoutes({
                browserContext: page.context(),
                context: ScreenshotContext.SCHEDULED_DELIVERY,
                contextId,
            });

            session = await this.openCaptureSession(authUserUuid, {
                purpose: ScreenshotContext.SCHEDULED_DELIVERY,
                schedulerUuid: deliverySchedulerUuid ?? null,
                jobId: contextId === undefined ? null : String(contextId),
            });
            await page
                .context()
                .addCookies([buildCaptureSessionCookie(url, session)]);

            page.on('console', (msg) => {
                if (msg.type() === 'error') {
                    this.logger.error(
                        `Delivery capture console error - contextId: ${contextId}, text: ${msg.text()}`,
                    );
                }
            });

            await page.goto(url, { timeout: 150000 });

            try {
                await page.waitForSelector(
                    SCREENSHOT_SELECTORS.READY_INDICATOR,
                    { state: 'attached', timeout: this.screenshotTimeoutMs },
                );
            } catch (waitError) {
                // Fail-closed: unlike the screenshot path there is no partial
                // result worth shipping, so the timeout propagates.
                this.logger.error(
                    `App delivery capture ready indicator not detected within ${this.screenshotTimeoutMs}ms - contextId: ${contextId}`,
                );
                throw waitError;
            }

            const raw = await page.evaluate(
                (globalName) =>
                    (window as unknown as Record<string, unknown>)[globalName],
                DELIVERY_CAPTURE_GLOBAL,
            );
            const manifest = parseDeliveryCaptureManifest(raw);
            if (manifest === null) {
                throw new UnexpectedServerError(
                    `App delivery capture missing or malformed - contextId: ${contextId}`,
                );
            }

            this.logger.info(
                `App delivery capture returned ${manifest.items.length} queries (overflow ${manifest.overflowCount}) - contextId: ${contextId}`,
            );
            return manifest;
        } finally {
            if (page) await page.close().catch(() => {});
            if (browser) await browser.close().catch(() => {});
            if (session) await this.closeCaptureSession(session);
        }
    }

    /**
     * Renders the app in `exportMode=pdf` and returns the PDF the app's own
     * registered Download PDF builder produced. Fails loud — including for
     * apps generated before the builder registration existed, which publish
     * a typed "no PDF export" error — so a delivery never silently falls
     * back to a page capture.
     */
    async unfurlAppPdf({
        minimalUrl,
        appName,
        authUserUuid,
        imageId,
        contextId,
        deliverySchedulerUuid,
        organizationUuid,
        projectUuid,
    }: {
        minimalUrl: string;
        appName: string;
        authUserUuid: string;
        imageId: string;
        contextId?: string;
        deliverySchedulerUuid?: string | null;
        organizationUuid?: string;
        projectUuid?: string;
    }): Promise<{ pdfFile: StoredPdf }> {
        assertHeadlessBrowserEnabled(this.lightdashConfig);
        if (this.lightdashConfig.headlessBrowser?.host === undefined) {
            throw new UnexpectedServerError(
                `Can't export app PDF if HEADLESS_BROWSER_HOST env variable is not defined`,
            );
        }
        const exportUrl = new URL(minimalUrl);
        exportUrl.searchParams.set('exportMode', 'pdf');
        const purpose = buildCapturePurpose(
            ScreenshotContext.SCHEDULED_DELIVERY,
            useNanoid(),
            contextId,
            deliverySchedulerUuid,
        );

        let browser: playwright.Browser | undefined;
        let page: playwright.Page | undefined;
        let session: CaptureSession | undefined;
        try {
            browser = await playwright.chromium.connectOverCDP(
                getAppBrowserEndpoint(
                    this.lightdashConfig.headlessBrowser.browserEndpoint,
                    appViewport,
                    this.screenshotTimeoutMs + BROWSERLESS_SESSION_BUFFER_MS,
                    this.lightdashConfig.headlessBrowser.internalLightdashHost,
                ),
                {
                    timeout: 1000 * 60 * 30,
                    headers:
                        this.lightdashConfig.headlessBrowser.connectHeaders,
                },
            );
            page = await browser.newPage({
                viewport: appViewport,
                serviceWorkers: 'block',
                ignoreHTTPSErrors:
                    this.lightdashConfig.headlessBrowser
                        .internalLightdashHostIgnoreHttpsErrors,
            });
            // Same geometry as the screenshot render so the app lays out the
            // report the way its builder expects.
            await this.overrideCdpViewport(
                page,
                appViewport,
                `contextId: ${contextId}`,
            );

            await this.registerHeadlessBrowserRoutes({
                browserContext: page.context(),
                context: ScreenshotContext.SCHEDULED_DELIVERY,
                contextId,
            });

            session = await this.openCaptureSession(authUserUuid, purpose);
            await page
                .context()
                .addCookies([
                    buildCaptureSessionCookie(exportUrl.href, session),
                ]);

            page.on('console', (msg) => {
                if (msg.type() === 'error') {
                    this.logger.error(
                        `App PDF export console error - contextId: ${contextId}, text: ${msg.text()}`,
                    );
                }
            });

            await page.goto(exportUrl.href, { timeout: 150000 });

            // In exportMode=pdf the indicator mounts only once the app's PDF
            // build settled (success or typed error), so the global is
            // guaranteed readable right after.
            await page.waitForSelector(SCREENSHOT_SELECTORS.READY_INDICATOR, {
                state: 'attached',
                timeout: this.screenshotTimeoutMs,
            });

            const raw = await page.evaluate(
                (globalName) =>
                    (window as unknown as Record<string, unknown>)[globalName],
                APP_PDF_EXPORT_GLOBAL,
            );
            const result = parseAppPdfExportResult(raw);
            if (result === null) {
                throw new UnexpectedServerError(
                    `App PDF export result missing or malformed - contextId: ${contextId}`,
                );
            }
            if (result.status === 'error') {
                throw new UnexpectedServerError(result.error);
            }

            const pdfBuffer = Buffer.from(result.pdfBase64, 'base64');
            if (pdfBuffer.length === 0) {
                throw new UnexpectedServerError(
                    `App PDF export returned an empty document - contextId: ${contextId}`,
                );
            }
            this.logger.info(
                `App PDF export produced ${pdfBuffer.length} bytes - contextId: ${contextId}`,
            );
            const pdfFile = await this.uploadPdf(imageId, pdfBuffer, {
                ...purpose,
                organizationUuid: organizationUuid ?? null,
                projectUuid: projectUuid ?? null,
                userUuid: authUserUuid,
            });
            return { pdfFile };
        } finally {
            if (page) await page.close().catch(() => {});
            if (browser) await browser.close().catch(() => {});
            if (session) await this.closeCaptureSession(session);
        }
    }

    private async getSharedUrl(linkUrl: string): Promise<string> {
        const [shareId] = linkUrl.match(nanoidRegex) || [];
        if (!shareId) return linkUrl;

        const shareUrl = await this.shareModel.getSharedUrl(shareId);

        const fullUrl = new URL(
            `${shareUrl.path}${shareUrl.params}`,
            this.lightdashConfig.siteUrl,
        ).href;
        return fullUrl;
    }

    private async resolveProjectUuid(
        projectIdentifier: string,
        organizationUuid?: string,
    ): Promise<string> {
        const decodedIdentifier = decodeURIComponent(projectIdentifier);
        if (uuidExactRegex.test(decodedIdentifier)) {
            return decodedIdentifier;
        }
        if (!organizationUuid) {
            throw new NotFoundError(
                `Cannot resolve project slug without an organization`,
            );
        }

        return this.projectModel.getUuidBySlug(
            organizationUuid,
            decodedIdentifier,
        );
    }

    async parseUrl(
        linkUrl: string,
        organizationUuid?: string,
    ): Promise<ParsedUrl> {
        const url = matchShareUrlNanoid(linkUrl)
            ? await this.getSharedUrl(linkUrl)
            : linkUrl;

        const projectMatch = url.match(/\/projects\/([^/?#]+)/);
        let resolvedUrl = url;
        if (projectMatch) {
            const [, projectIdentifier] = projectMatch;
            try {
                const projectUuid = await this.resolveProjectUuid(
                    projectIdentifier,
                    organizationUuid,
                );
                resolvedUrl = url.replace(
                    `/projects/${projectIdentifier}`,
                    `/projects/${projectUuid}`,
                );
            } catch (e) {
                this.logger.debug(
                    `Project ${projectIdentifier} did not resolve: ${getErrorMessage(
                        e,
                    )}`,
                );
                return {
                    isValid: false,
                    url,
                    minimalUrl: url,
                };
            }
        }

        const dashboardUrl = new RegExp(
            `/projects/(${uuid})/dashboards/([^/?#]+)`,
        );
        const chartUrl = new RegExp(`/projects/(${uuid})/saved/([^/?#]+)`);
        const documentUrl = new RegExp(
            `/projects/(${uuid})/documents/([^/?#]+)`,
        );
        const exploreUrl = new RegExp(`/projects/${uuid}/tables/`);
        const sqlChartUrl = new RegExp(
            `/projects/(${uuid})/sql-runner/([^/?#]+)`,
        );
        const appUrl = new RegExp(`/projects/${uuid}/apps/${uuid}`);

        if (resolvedUrl.match(appUrl) !== null) {
            const [projectUuid, appUuid] = resolvedUrl.match(uuidRegex) || [];
            return {
                isValid: true,
                lightdashPage: LightdashPage.APP,
                url,
                minimalUrl: new URL(
                    `/minimal/projects/${projectUuid}/apps/${appUuid}`,
                    this.lightdashConfig.headlessBrowser.internalLightdashHost,
                ).href,
                projectUuid,
                appUuid,
            };
        }
        const dashboardMatch = resolvedUrl.match(dashboardUrl);
        if (dashboardMatch !== null) {
            const [, projectUuid, encodedIdentifier] = dashboardMatch;
            try {
                const dashboardIdentifier =
                    decodeURIComponent(encodedIdentifier);
                const dashboardUuid = uuidExactRegex.test(dashboardIdentifier)
                    ? dashboardIdentifier
                    : (
                          await this.dashboardModel.getByIdOrSlug(
                              dashboardIdentifier,
                              { projectUuid },
                          )
                      ).uuid;

                const { searchParams } = new URL(url);
                return {
                    isValid: true,
                    lightdashPage: LightdashPage.DASHBOARD,
                    url,
                    minimalUrl: `${
                        this.lightdashConfig.headlessBrowser
                            .internalLightdashHost
                    }/minimal/projects/${projectUuid}/dashboards/${dashboardUuid}?${searchParams.toString()}`,
                    projectUuid,
                    dashboardUuid,
                };
            } catch (e) {
                this.logger.debug(
                    `Dashboard ${encodedIdentifier} did not resolve in project ${projectUuid}: ${getErrorMessage(
                        e,
                    )}`,
                );
            }
        }
        const chartMatch = resolvedUrl.match(chartUrl);
        if (chartMatch !== null) {
            const [, projectUuid, encodedIdentifier] = chartMatch;
            try {
                const chartIdentifier = decodeURIComponent(encodedIdentifier);
                const chartUuid = uuidExactRegex.test(chartIdentifier)
                    ? chartIdentifier
                    : (
                          await this.savedChartModel.get(
                              chartIdentifier,
                              undefined,
                              { projectUuid },
                          )
                      ).uuid;

                return {
                    isValid: true,
                    lightdashPage: LightdashPage.CHART,
                    url,
                    minimalUrl: new URL(
                        `/minimal/projects/${projectUuid}/saved/${chartUuid}`,
                        this.lightdashConfig.headlessBrowser
                            .internalLightdashHost,
                    ).href,
                    projectUuid,
                    chartUuid,
                };
            } catch (e) {
                this.logger.debug(
                    `Chart ${encodedIdentifier} did not resolve in project ${projectUuid}: ${getErrorMessage(
                        e,
                    )}`,
                );
            }
        }
        const documentMatch = resolvedUrl.match(documentUrl);
        if (documentMatch !== null) {
            const [, projectUuid, encodedIdentifier] = documentMatch;
            try {
                const documentIdentifier =
                    decodeURIComponent(encodedIdentifier);
                const document = uuidExactRegex.test(documentIdentifier)
                    ? await this.documentModel.get(
                          projectUuid,
                          documentIdentifier,
                      )
                    : await this.documentModel.getBySlug(
                          projectUuid,
                          documentIdentifier,
                      );
                const minimalUrl = new URL(
                    `/minimal/projects/${projectUuid}/documents/${document.documentUuid}`,
                    this.lightdashConfig.headlessBrowser.internalLightdashHost,
                );
                minimalUrl.searchParams.set(
                    'versionUuid',
                    document.version.versionUuid,
                );

                return {
                    isValid: true,
                    lightdashPage: LightdashPage.DOCUMENT,
                    url,
                    minimalUrl: minimalUrl.href,
                    projectUuid,
                    documentUuid: document.documentUuid,
                };
            } catch (e) {
                this.logger.debug(
                    `Document ${encodedIdentifier} did not resolve in project ${projectUuid}: ${getErrorMessage(
                        e,
                    )}`,
                );
            }
        }
        if (resolvedUrl.match(exploreUrl) !== null) {
            const [projectUuid] = resolvedUrl.match(uuidRegex) || [];

            const urlWithoutParams = resolvedUrl.split('?')[0];
            const exploreModel = urlWithoutParams.split('/tables/')[1];
            const internalUrl = resolvedUrl.replace(
                this.lightdashConfig.siteUrl,
                this.lightdashConfig.headlessBrowser.internalLightdashHost,
            );
            return {
                isValid: true,
                lightdashPage: LightdashPage.EXPLORE,
                url,
                minimalUrl: internalUrl,
                projectUuid,
                exploreModel,
            };
        }
        const sqlChartMatch = resolvedUrl.match(sqlChartUrl);
        if (sqlChartMatch !== null) {
            const [, projectUuid, identifier] = sqlChartMatch;
            try {
                // Minimal URLs carry the UUID; shared links carry the slug.
                const sqlChart = uuidExactRegex.test(identifier)
                    ? await this.savedSqlModel.getByUuid(identifier, {
                          projectUuid,
                      })
                    : await this.savedSqlModel.getBySlug(
                          projectUuid,
                          identifier,
                      );
                return {
                    isValid: true,
                    lightdashPage: LightdashPage.SQL_CHART,
                    url,
                    minimalUrl: new URL(
                        `/minimal/projects/${projectUuid}/sql-runner/${sqlChart.savedSqlUuid}`,
                        this.lightdashConfig.headlessBrowser
                            .internalLightdashHost,
                    ).href,
                    projectUuid,
                    savedSqlUuid: sqlChart.savedSqlUuid,
                };
            } catch (e) {
                this.logger.debug(
                    `SQL chart ${identifier} did not resolve in project ${projectUuid}: ${getErrorMessage(
                        e,
                    )}`,
                );
                // fall through to isValid: false
            }
        }

        this.logger.debug('URL to unfurl is not valid');
        return {
            isValid: false,
            url,
            minimalUrl: url,
        };
    }

    private async getUserCookie(
        userUuid: string,
        purpose: CapturePurpose,
    ): Promise<string> {
        assertHeadlessBrowserEnabled(this.lightdashConfig);
        this.logger.debug(`Getting cookie for user ${userUuid}`);
        const token =
            await this.headlessBrowserLoginGrantModel.createLoginGrant(
                userUuid,
                purpose,
            );
        // Use internal URL for the request (could be the same as the site URL)
        const internalUrl = new URL(
            '/api/v1/headless-browser/login',
            this.lightdashConfig.headlessBrowser.internalLightdashHost,
        );

        const response = await fetch(internalUrl.href, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ token }),
            timeout: 30_000,
        });
        if (response.status !== 200) {
            throw new AuthorizationError(
                `Unable to get cookie for user ${userUuid}: ${await response.text()}`,
            );
        }
        const header = response.headers.get('set-cookie');
        // Headers arrive before the login's last session write; the body follows it
        const loginBody = (await response.json()) as Partial<{
            status: string;
            results: SessionUser;
        }>;
        if (header === null) {
            throw new AuthorizationError(
                `Cannot sign in user before taking screenshot:\n${
                    loginBody.results?.userUuid ?? ''
                }`,
            );
        }
        this.logger.debug(`Successfully got cookie for user ${userUuid}`);
        return header;
    }

    private async openCaptureSession(
        userUuid: string,
        purpose: CapturePurpose,
    ): Promise<CaptureSession> {
        return parseCaptureSessionCookie(
            await this.getUserCookie(userUuid, purpose),
        );
    }

    // Server-side destroy; the session also expires on its own if this fails
    private async closeCaptureSession({ sid }: CaptureSession): Promise<void> {
        try {
            await this.sessionModel.deleteBySid(sid);
        } catch (e) {
            this.logger.warn(
                `Failed to destroy capture session: ${getErrorMessage(e)}`,
            );
        }
    }

    private async sendUnfurl(
        event: LinkSharedEvent,
        originalUrl: string,
        unfurl: Unfurl,
        client: WebClient,
    ) {
        const unfurlBlocks = getUnfurlBlocks(originalUrl, unfurl);
        await client.chat
            .unfurl({
                ts: event.message_ts,
                channel: event.channel,
                unfurls: unfurlBlocks,
            })
            .catch((e: unknown) => {
                this.analytics.track({
                    event: 'share_slack.unfurl_error',
                    userId: event.user,
                    properties: {
                        error: `${getErrorMessage(e)}`,
                    },
                });
                Logger.error(
                    `Unable to unfurl on slack ${JSON.stringify(
                        unfurlBlocks,
                    )}: ${JSON.stringify(e)}`,
                );
            });
    }

    // Unfurls render as the Slack installer, so a Document they can't view
    // must not unfurl at all: its title would otherwise reach the channel.
    private async canSlackInstallerViewDocument(
        teamId: string,
        { organizationUuid, projectUuid, resourceUuid }: Unfurl,
    ): Promise<boolean> {
        if (!projectUuid || !resourceUuid) {
            return false;
        }
        try {
            const installerUuid =
                await this.slackAuthenticationModel.getUserUuid(teamId);
            const installer = await this.userModel.findSessionUserAndOrgByUuid(
                installerUuid,
                organizationUuid,
            );
            await this.documentService.getByIdOrSlug(
                fromSession(installer),
                projectUuid,
                resourceUuid,
            );
            return true;
        } catch (e) {
            this.logger.info(
                `Skipping Slack unfurl of Document ${resourceUuid}: the Slack installer cannot view it (${getErrorMessage(
                    e,
                )})`,
            );
            return false;
        }
    }

    public async unfurlSlackUrls(
        message: SlackEventMiddlewareArgs<'link_shared'> &
            AllMiddlewareArgs<StringIndexed>,
    ) {
        const { event, client, context } = message;
        let appProfilePhotoUrl: string | undefined;

        if (event.channel === 'COMPOSER') return; // Do not unfurl urls when typing, only when message is sent

        Logger.debug(`Got link_shared slack event ${event.message_ts}`);

        const { teamId } = context;
        if (!teamId) {
            Logger.warn(
                `Slack unfurl skipped: no teamId on link_shared event ${event.message_ts}`,
            );
            return;
        }

        const unfurlsEnabled =
            await this.slackAuthenticationModel.getUnfurlsEnabled(teamId);
        if (!unfurlsEnabled) {
            Logger.info(
                `Slack unfurl skipped for team ${teamId}: link unfurls disabled in integration settings`,
            );
            return;
        }

        const organizationUuid =
            await this.slackAuthenticationModel.getOrganizationUuidFromTeamId(
                teamId,
            );

        void event.links.map(async (l) => {
            const eventUserId = context.botUserId;

            try {
                const details = await this.unfurlDetails(
                    l.url,
                    null,
                    organizationUuid,
                );

                if (
                    details?.pageType === LightdashPage.DOCUMENT &&
                    !(await this.canSlackInstallerViewDocument(teamId, details))
                ) {
                    return;
                }

                if (details) {
                    const auditRequest = (
                        captureId: string | null,
                        userUuid: string | null,
                    ) =>
                        logSlackLinkPreviewRequested({
                            organizationUuid: details.organizationUuid,
                            projectUuid: details.projectUuid ?? null,
                            resourceUuid: details.resourceUuid ?? null,
                            resourceType: details.pageType,
                            teamId,
                            channelId: event.channel,
                            slackUserId: event.user,
                            userUuid,
                            captureId,
                        });
                    this.analytics.track({
                        event: 'share_slack.unfurl',
                        userId: eventUserId,
                        properties: {
                            organizationId: details?.organizationUuid,
                        },
                    });

                    Logger.debug(`Unfurling ${details.pageType}`);

                    await this.sendUnfurl(event, l.url, details, client);

                    // Skip image generation if link preview images are disabled
                    if (
                        !this.lightdashConfig.slack
                            ?.linkShareImagePreviewEnabled ||
                        !isHeadlessBrowserEnabled(this.lightdashConfig)
                    ) {
                        auditRequest(null, null);
                        return;
                    }

                    // A data app renders live data, so its preview image
                    // follows the org's captures switch: text unfurl only.
                    if (
                        details.pageType === LightdashPage.APP &&
                        !(await this.areDataAppCapturesEnabled(
                            details.organizationUuid,
                        ))
                    ) {
                        Logger.info(
                            'Slack unfurl image skipped because data app captures are off',
                        );
                        auditRequest(null, null);
                        return;
                    }

                    const captureId = useNanoid();
                    const imageId = `slack-image-${captureId}`;
                    const authUserUuid =
                        await this.slackAuthenticationModel.getUserUuid(teamId);

                    const installation =
                        await this.slackAuthenticationModel.getInstallationFromOrganizationUuid(
                            details?.organizationUuid,
                        );

                    if (!installation) {
                        throw new SlackInstallationNotFoundError();
                    }

                    appProfilePhotoUrl = installation.appProfilePhotoUrl;
                    auditRequest(captureId, authUserUuid);

                    const { imageUrl } = await this.unfurlImage({
                        url: details.minimalUrl,
                        lightdashPage: details.pageType,
                        imageId,
                        authUserUuid,
                        context: ScreenshotContext.SLACK,
                        captureId,
                        selectedTabs: null,
                    });

                    if (imageUrl) {
                        await this.sendUnfurl(
                            event,
                            l.url,
                            { ...details, imageUrl },
                            client,
                        );

                        this.analytics.track({
                            event: 'share_slack.unfurl_completed',
                            userId: eventUserId,
                            properties: {
                                pageType: details.pageType,
                                organizationId: details?.organizationUuid,
                            },
                        });
                    }
                }
            } catch (e) {
                if (this.lightdashConfig.mode === LightdashMode.PR) {
                    void notifySlackError(e, l.url, client, event, {
                        appProfilePhotoUrl,
                    });
                }
                if (!(e instanceof ScreenshotError)) {
                    slackErrorHandler(e, 'Unable to unfurl slack URL');
                }

                this.analytics.track({
                    event: 'share_slack.unfurl_error',
                    userId: eventUserId,

                    properties: {
                        error: `${e}`,
                    },
                });
            }
        });
    }
}
