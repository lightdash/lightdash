import { type AgentIdentityClaim } from './agentIdentity';
import { type ContentAsCodeRepositorySource } from './contentAsCode/base';
import { type ContentDraftStaleness } from './contentAsCode/draftRebase';
import { type ContentVerificationInfo } from './contentVerification';
import {
    type CustomSqlDimension,
    type FilterableDimension,
    type Metric,
} from './field';
import { type DashboardFieldTarget, type DashboardFilters } from './filter';
import { type KnexPaginatedData } from './knex-paginate';
import { type LightdashProjectParameter } from './lightdashProjectConfig';
import { type AdditionalMetric } from './metricQuery';
import {
    type DashboardParameters,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type ParameterValue,
} from './parameters';
import { type ProjectType } from './projects';
import {
    type ChartKind,
    type ChartVersionSummary,
    type CreateSavedChart,
    type SavedChartType,
} from './savedCharts';
import type { SchedulerAndTargets } from './scheduler';
import { type SpaceAccess } from './space';
import { type DateGranularity } from './timeFrames';
import { type UpdatedByUser } from './user';
import { type ValidationSummary } from './validation';

export enum DashboardTileTypes {
    SAVED_CHART = 'saved_chart',
    SQL_CHART = 'sql_chart',
    MARKDOWN = 'markdown',
    LOOM = 'loom',
    HEADING = 'heading',
    DATA_APP = 'data_app',
    COMPOSER_CHART = 'composer_chart',
}

export type DashboardTilePosition = {
    x: number;
    y: number;
    w: number;
    h: number;
};

type CreateDashboardTileBase = {
    uuid?: string;
    type: DashboardTileTypes;
    x: number;
    y: number;
    h: number;
    w: number;
    tabUuid: string | null | undefined;
};

type DashboardTileBase = Required<CreateDashboardTileBase>;

export type DashboardMarkdownTileProperties = {
    type: DashboardTileTypes.MARKDOWN;
    properties: {
        title: string;
        content: string;
        hideFrame?: boolean;
    };
};

export type DashboardLoomTileProperties = {
    type: DashboardTileTypes.LOOM;
    properties: {
        title: string;
        hideTitle?: boolean;
        url: string;
    };
};

export type DashboardChartTileProperties = {
    type: DashboardTileTypes.SAVED_CHART;
    properties: {
        title?: string;
        hideTitle?: boolean;
        savedChartUuid: string | null;
        belongsToDashboard?: boolean; // this should be required and not part of the "create" types, but we need to fix tech debt first. Open ticket https://github.com/lightdash/lightdash/issues/6450
        chartName?: string | null;
        lastVersionChartKind?: ChartKind | null;
        chartSlug?: string | null;
    };
};

export type DashboardSqlChartTileProperties = {
    type: DashboardTileTypes.SQL_CHART;
    properties: {
        title?: string;
        savedSqlUuid: string | null;
        chartName: string;
        hideTitle?: boolean;
        chartSlug?: string | null;
    };
};

export enum DashboardHeadingSize {
    XS = 'xs',
    SM = 'sm',
    MD = 'md',
    LG = 'lg',
}

export const DEFAULT_DASHBOARD_HEADING_SIZE = DashboardHeadingSize.MD;

export enum DashboardHeadingTextAlign {
    LEFT = 'left',
    CENTER = 'center',
    RIGHT = 'right',
}

export const DEFAULT_DASHBOARD_HEADING_TEXT_ALIGN =
    DashboardHeadingTextAlign.LEFT;

export enum DashboardHeadingVerticalAlign {
    TOP = 'top',
    CENTER = 'center',
    BOTTOM = 'bottom',
}

export const DEFAULT_DASHBOARD_HEADING_VERTICAL_ALIGN =
    DashboardHeadingVerticalAlign.CENTER;

export type DashboardHeadingTileProperties = {
    type: DashboardTileTypes.HEADING;
    properties: {
        title?: undefined;
        text: string;
        showDivider?: boolean;
        /** Omitted means the default size, `md` */
        size?: DashboardHeadingSize;
        /** Omitted means the default, `left` */
        textAlign?: DashboardHeadingTextAlign;
        /** Where the heading sits in the height of its tile. Omitted means the default, `center` */
        verticalAlign?: DashboardHeadingVerticalAlign;
    };
};

export type DashboardDataAppTileProperties = {
    type: DashboardTileTypes.DATA_APP;
    properties: {
        title: string;
        hideTitle?: boolean;
        appUuid: string;
        // Portable project-scoped identity, set by the backend on read.
        // Mirrors `chartSlug` on chart tiles.
        appSlug?: string | null;
        // Set by the backend when the referenced app has been soft-deleted,
        // so the frontend can render a placeholder instead of trying to load
        // a missing iframe.
        appDeletedAt?: string | null;
    };
};

export type DashboardComposerChartTileProperties = {
    type: DashboardTileTypes.COMPOSER_CHART;
    properties: {
        title?: string;
        hideTitle?: boolean;
        // Null when the tile's chart is gone, e.g. a preview copy.
        composerChartUuid: string | null;
        // Set by the backend on read.
        chartName: string | null;
        // Set by the backend on read; optional so older clients' saves validate.
        chartSlug?: string | null;
    };
};

export type CreateDashboardMarkdownTile = CreateDashboardTileBase &
    DashboardMarkdownTileProperties;
export type DashboardMarkdownTile = DashboardTileBase &
    DashboardMarkdownTileProperties;

export type CreateDashboardLoomTile = CreateDashboardTileBase &
    DashboardLoomTileProperties;
export type DashboardLoomTile = DashboardTileBase & DashboardLoomTileProperties;

export type CreateDashboardChartTile = CreateDashboardTileBase &
    DashboardChartTileProperties;
export type DashboardChartTile = DashboardTileBase &
    DashboardChartTileProperties;

export type CreateDashboardSqlChartTile = CreateDashboardTileBase &
    DashboardSqlChartTileProperties;
export type DashboardSqlChartTile = DashboardTileBase &
    DashboardSqlChartTileProperties;

export type CreateDashboardHeadingTile = CreateDashboardTileBase &
    DashboardHeadingTileProperties;
export type DashboardHeadingTile = DashboardTileBase &
    DashboardHeadingTileProperties;

export type CreateDashboardDataAppTile = CreateDashboardTileBase &
    DashboardDataAppTileProperties;
export type DashboardDataAppTile = DashboardTileBase &
    DashboardDataAppTileProperties;

export type CreateDashboardComposerChartTile = CreateDashboardTileBase &
    DashboardComposerChartTileProperties;
export type DashboardComposerChartTile = DashboardTileBase &
    DashboardComposerChartTileProperties;

export type CreateDashboard = {
    name: string;
    description?: string;
    tiles: Array<
        | CreateDashboardChartTile
        | CreateDashboardMarkdownTile
        | CreateDashboardLoomTile
        | CreateDashboardSqlChartTile
        | CreateDashboardHeadingTile
        | CreateDashboardDataAppTile
        | CreateDashboardComposerChartTile
    >;
    filters?: DashboardFilters;
    parameters?: DashboardParameters;
    pinnedParameters?: string[];
    updatedByUser?: Pick<UpdatedByUser, 'userUuid'>;
    spaceUuid?: string;
    tabs: DashboardTab[];
    config?: DashboardConfig;
    colorPaletteUuid?: string | null;
    /** Set to a user uuid to assign an owner, null for no owner. Omitted defaults to the creator */
    ownerUserUuid?: string | null;
};

export type DashboardTile =
    | DashboardChartTile
    | DashboardMarkdownTile
    | DashboardLoomTile
    | DashboardSqlChartTile
    | DashboardHeadingTile
    | DashboardDataAppTile
    | DashboardComposerChartTile;

export const isDashboardChartTileType = (
    tile: DashboardTile,
): tile is DashboardChartTile => tile.type === DashboardTileTypes.SAVED_CHART;

export const isDashboardMarkdownTileType = (
    tile: DashboardTile,
): tile is DashboardMarkdownTile => tile.type === DashboardTileTypes.MARKDOWN;

export const isDashboardLoomTileType = (
    tile: DashboardTile,
): tile is DashboardLoomTile => tile.type === DashboardTileTypes.LOOM;

export const isDashboardSqlChartTile = (
    tile: DashboardTileBase,
): tile is DashboardSqlChartTile => tile.type === DashboardTileTypes.SQL_CHART;

export const isDashboardHeadingTileType = (
    tile: DashboardTile,
): tile is DashboardHeadingTile => tile.type === DashboardTileTypes.HEADING;

export const isDashboardDataAppTileType = (
    tile: DashboardTile,
): tile is DashboardDataAppTile => tile.type === DashboardTileTypes.DATA_APP;

export const isDashboardComposerChartTile = (
    tile: DashboardTileBase,
): tile is DashboardComposerChartTile =>
    tile.type === DashboardTileTypes.COMPOSER_CHART;

export type DashboardTab = {
    uuid: string;
    /**
     * @minLength 1
     */
    name: string;
    /**
     * @minimum 0
     */
    order: number;
    hidden?: boolean;
};

export type DashboardTabWithUrls = DashboardTab & {
    nextUrl: string | null;
    prevUrl: string | null;
    selfUrl: string;
};

export type DashboardDAO = Omit<
    Dashboard,
    'inheritsFromOrgOrProject' | 'access'
>;

export type DateZoomTileTarget = {
    controlUuid: string;
    // Null for param-only tiles: they reference `${ld.parameters.date_zoom}` in
    // custom SQL but plot no re-grainable date dimension, so there is no field to
    // re-grain — only the control's grain feeds the reserved parameter.
    fieldId: string | null;
    tableName: string | null;
};

export type DateZoomControl = {
    uuid: string;
    name: string;
    granularity: DateGranularity | string;
    // Hidden from viewers; grain still applies to its tiles.
    hidden?: boolean;
    /** Id of a DashboardConfig.controlSections entry; unsectioned if absent or dangling. */
    sectionId?: string;
};

export type DashboardControlSection = {
    /** Ignored: content as code derives slugs on every download. */
    slug?: string;
    /** uuid, stable across dashboard versions */
    id: string;
    name: string;
    /** Starts folded in the editor and on the bar; absent, the bar folds only a dense section */
    collapsed?: boolean;
};

export type DateZoomConfig = {
    controls: DateZoomControl[];
    tileTargets: Record<string, DateZoomTileTarget>;
};

export type DashboardParameterTarget<TileRef extends string = string> =
    | 'all'
    | { only: TileRef[] }
    | { except: TileRef[] };

export type DashboardParameterControl = {
    id: string;
    /** Ignored: content as code derives slugs on every download. */
    slug?: string;
    label: string | null;
    value: ParameterValue | null;
    valueType: Required<Pick<LightdashProjectParameter, 'type' | 'multiple'>>;
    sectionId?: string;
    parameters: Record<string, DashboardParameterTarget>;
    hidden?: boolean;
};

/**
 * Kinds of control a `DashboardControlRef` can point at. Open-ended: new kinds
 * may be added, so consumers must ignore a kind they don't know. Request
 * validation rejects unknown values, so a new kind ships in a release before
 * anything writes it.
 */
export enum DashboardControlRefKind {
    FILTER = 'filter',
    PARAMETER = 'parameter',
    DATE_ZOOM = 'dateZoom',
    SECTION = 'section',
}

export type DashboardControlRef = {
    kind: DashboardControlRefKind;
    /** The control's id: filter rule id, parameter control id, date zoom control uuid or section id */
    id: string;
    /** Starts a new bar line; absent, it shares the line of the control before it. On a section member it passes to the next loose entry in the list */
    newLine?: boolean;
};

export type DashboardConfig = {
    isDateZoomDisabled: boolean;
    isAddFilterDisabled?: boolean;
    pinnedParameters?: string[];
    parameterOrder?: string[];
    dateZoomGranularities?: (DateGranularity | string)[];
    defaultDateZoomGranularity?: DateGranularity | string;
    dateZoomConfig?: DateZoomConfig;
    /** Editor-authored note shown to viewers while filter rules are unmet */
    requiredFiltersNote?: string;
    /** Custom metrics offered to charts built inside this dashboard. Interim
     *  store — moves to a semantic-layer draft later; don't read it elsewhere. */
    customMetrics?: AdditionalMetric[];
    /** Named sets of controls, in display order. Controls point at a section
     *  by id; controls with no section render first, unsectioned. */
    controlSections?: DashboardControlSection[];
    /** Absent: filled from the parameters tiles use. Present (even empty): exactly these. */
    parameterControls?: DashboardParameterControl[];
    /** The order of controls of every kind on the bar. A hint: readers drop refs
     *  that match no control and append unlisted ones. Absent: the default order. */
    controlOrder?: DashboardControlRef[];
};

export type DashboardOwner = {
    userUuid: string;
    firstName: string;
    lastName: string;
    email: string | null;
};

export type DashboardDraftOverlayError = {
    code: 'invalid_dashboard_draft';
    draftUuid: string;
};

export type Dashboard = {
    createdAt?: Date;
    projectName?: string;
    projectType?: ProjectType;
    organizationUuid: string;
    projectUuid: string;
    /** The repo owns this dashboard: UI saves become drafts until written back */
    managedFromRepository?: ContentAsCodeRepositorySource;
    /** Set when the viewer has an unpublished draft applied on top */
    hasUnpublishedChanges?: boolean;
    /** For reviewers: open drafts by other users awaiting review */
    draftsAwaitingReview?: number;
    /** The author draft was preserved but could not be safely rendered */
    draftOverlayError?: DashboardDraftOverlayError;
    /** The viewer authored a dismissed draft that can be reopened */
    dismissedDraftUuid?: string;
    /** The viewer's draft started from an upload snapshot the repo has since moved past */
    draftStaleness?: ContentDraftStaleness;
    dashboardVersionId: number;
    versionUuid: string;
    uuid: string;
    name: string;
    verification: ContentVerificationInfo | null;
    description?: string;
    updatedAt: Date;
    tiles: Array<DashboardTile>;
    filters: DashboardFilters;
    parameters?: DashboardParameters;
    updatedByUser?: UpdatedByUser;
    spaceUuid: string;
    spaceName: string;
    views: number;
    firstViewedAt: Date | string | null;
    pinnedListUuid: string | null;
    pinnedListOrder: number | null;
    tabs: DashboardTab[];
    inheritsFromOrgOrProject: boolean;
    access: SpaceAccess[] | null;
    slug: string;
    config?: DashboardConfig;
    colorPaletteUuid: string | null;
    owner: DashboardOwner | null;
    deletedAt?: Date;
    deletedBy?: {
        userUuid: string;
        firstName: string;
        lastName: string;
    } | null;
};

export type DashboardBasicDetails = Pick<
    Dashboard,
    | 'uuid'
    | 'slug'
    | 'name'
    | 'description'
    | 'updatedAt'
    | 'projectUuid'
    | 'updatedByUser'
    | 'organizationUuid'
    | 'spaceUuid'
    | 'views'
    | 'firstViewedAt'
    | 'pinnedListUuid'
    | 'pinnedListOrder'
> & {
    validationErrors?: ValidationSummary[];
    verification: ContentVerificationInfo | null;
    /** Only populated by the v2 content API */
    owner?: DashboardOwner | null;
};

export type DashboardBasicDetailsWithTileTypes = DashboardBasicDetails & {
    tileTypes: DashboardTileTypes[];
};

export type SpaceDashboard = DashboardBasicDetails;

export type DashboardUnversionedFields = Pick<
    CreateDashboard,
    'name' | 'description' | 'spaceUuid' | 'colorPaletteUuid' | 'ownerUserUuid'
>;

export type DashboardVersionedFields = Pick<
    CreateDashboard,
    'tiles' | 'filters' | 'parameters' | 'updatedByUser' | 'tabs' | 'config'
>;

export type UpdateDashboardDetails = Pick<Dashboard, 'name' | 'description'>;

type PreserveContentVerification = {
    preserveVerification?: boolean;
};

export type UpdateDashboard = (
    | DashboardUnversionedFields
    | DashboardVersionedFields
    | (DashboardUnversionedFields & DashboardVersionedFields)
) &
    PreserveContentVerification;

export type UpdateMultipleDashboards = Pick<
    Dashboard,
    'uuid' | 'name' | 'description' | 'spaceUuid'
>;

export type DashboardTileSource = {
    sourceId: string;
    label: string;
    /** Indexes into `allFilterableFields` */
    fieldIndexes: number[];
    /** Hidden join-key fields, kept out of `allFilterableFields` */
    hiddenKeyFields: FilterableDimension[];
    /** Another source's field id to this source's join-key field id */
    joinKeyTargetByFieldId: { [fromFieldId: string]: string };
    /** False when the source's explore can't be loaded: listed with no fields */
    isAvailable: boolean;
    /** Runnable dimension ids `fieldIndexes` doesn't cover, hidden ones included */
    hiddenExecutableFieldIds: string[];
};

export type DashboardAvailableFilters = {
    savedQueryFilters: Record<string, number[]>;
    allFilterableFields: FilterableDimension[];
    allFilterableMetrics: Metric[];
    savedQueryMetricFilters: Record<string, number[]>;
    // Hidden fields stay out of the pickers but saved filters on them still apply
    hiddenFilterableFieldIds: string[];
    // Wire-compat with SDK bundles 1.64.0-1.197.x: those frontends call
    // Object.entries() on this key unguarded, so it must stay present (empty)
    // even though the auto-mapping feature it fed was removed in #27619.
    defaultTimeDimensions?: Record<string, DashboardFieldTarget>;
    /** Tiles that run several sources (merged charts): each source's filter fields. Absent from older servers. */
    sourcesByTile?: { [tileUuid: string]: DashboardTileSource[] };
    /** Custom SQL dimensions the tiles' own charts define. Absent from older servers. */
    allFilterableCustomDimensions?: CustomSqlDimension[];
    /** Tile uuid to indexes into `allFilterableCustomDimensions`. Absent from older servers. */
    savedQueryCustomDimensionFilters?: Record<string, number[]>;
};

export type SavedChartsInfoForDashboardAvailableFilters = {
    // Optional: older clients send saved-chart items untagged
    tileType?: DashboardTileTypes.SAVED_CHART;
    tileUuid: string;
    savedChartUuid: string;
}[];

/** A composer chart tile in a dashboard lookup request; embeds never send one. */
export type ComposerChartTileRequest = {
    tileType: DashboardTileTypes.COMPOSER_CHART;
    tileUuid: string;
    composerChartUuid: string;
};

export const isComposerChartTileRequest = <
    T extends { tileType?: DashboardTileTypes },
>(
    tile: T,
): tile is Extract<T, ComposerChartTileRequest> =>
    tile.tileType === DashboardTileTypes.COMPOSER_CHART;

export type DashboardAvailableFiltersTile =
    | SavedChartsInfoForDashboardAvailableFilters[number]
    | ComposerChartTileRequest;

/** A composer chart the caller may view, with its semantic-layer nodes' explores. */
export type ComposerAvailableFilterSource = {
    uuid: string;
    projectUuid: string;
    exploreNames: string[];
};

export type SavedQueryTileParameterReferencesTile = {
    // Optional: older clients send saved-chart and SQL items untagged
    tileType?: DashboardTileTypes.SAVED_CHART | DashboardTileTypes.SQL_CHART;
    tileUuid: string;
    savedChartUuid: string | null;
    savedSqlUuid: string | null;
};

export type DashboardTileParameterReferencesTile =
    | SavedQueryTileParameterReferencesTile
    | ComposerChartTileRequest;

export type DashboardTileParameterReferencesRequest = {
    tiles: DashboardTileParameterReferencesTile[];
};

export type DashboardTileParameterReferences =
    | {
          tileUuid: string;
          parameterReferences: string[];
          parameterDefinitions?: ParameterDefinitions;
          chartSavedValues: ParametersValuesMap;
          virtualViewSavedValues: ParametersValuesMap;
          error: null;
      }
    | { tileUuid: string; parameterReferences: null; error: string };

/** One chart's parameters as the tile lookup lists them */
export type ChartParameterReferencesResult =
    | {
          parameterReferences: string[];
          parameterDefinitions: ParameterDefinitions;
          chartSavedValues: ParametersValuesMap;
          virtualViewSavedValues: ParametersValuesMap;
          error: null;
      }
    | { parameterReferences: null; error: string };

export type ApiDashboardTileParameterReferencesResponse = {
    status: 'ok';
    results: DashboardTileParameterReferences[];
};

export const isDashboardUnversionedFields = (
    data: UpdateDashboard,
): data is DashboardUnversionedFields =>
    ('name' in data && !!data.name) ||
    ('spaceUuid' in data && !!data.spaceUuid) ||
    ('ownerUserUuid' in data && data.ownerUserUuid !== undefined);

export const isDashboardVersionedFields = (
    data: UpdateDashboard,
): data is DashboardVersionedFields => 'tiles' in data && !!data.tiles;

export const defaultTileSize = {
    h: 9,
    w: 15,
    x: 0,
    y: 0,
};

export const getDefaultChartTileSize = (
    chartType: SavedChartType | string | undefined,
) => {
    switch (chartType) {
        case 'big_number':
            return {
                h: 6,
                w: 9,
                x: 0,
                y: 0,
            };
        default:
            return defaultTileSize;
    }
};

export const hasChartsInDashboard = (dashboard: DashboardDAO) =>
    dashboard.tiles.some(
        (tile) =>
            isDashboardChartTileType(tile) &&
            tile.properties.belongsToDashboard,
    );

export type ApiGetDashboardsResponse = {
    status: 'ok';
    results: DashboardBasicDetailsWithTileTypes[];
};

export type ApiCreateDashboardResponse = {
    status: 'ok';
    results: Dashboard;
};

export type ApiUpdateDashboardsResponse = {
    status: 'ok';
    results: Dashboard[];
};

export type DuplicateDashboardParams = {
    dashboardName: string;
    dashboardDesc: string;
};

export function isDuplicateDashboardParams(
    params: DuplicateDashboardParams | CreateDashboard,
): params is DuplicateDashboardParams {
    return 'dashboardName' in params && 'dashboardDesc' in params;
}

export type CreateDashboardWithCharts = {
    name: string;
    description?: string;
    spaceUuid: string;
    charts: CreateSavedChart[];
    /** Optional complete grid placement, in charts array order. */
    tilePositions?: DashboardTilePosition[];
};

export type ApiCreateDashboardWithChartsResponse = {
    status: 'ok';
    results: Dashboard;
};

export type ApiDashboardSchedulersResponse = {
    status: 'ok';
    results: SchedulerAndTargets[];
};

export type ApiDashboardResponse = {
    status: 'ok';
    results: Dashboard;
};

export type ApiDashboardPaginatedSchedulersResponse = {
    status: 'ok';
    results: KnexPaginatedData<SchedulerAndTargets[]>;
};

export type ApiCreateDashboardSchedulerResponse = {
    status: 'ok';
    results: SchedulerAndTargets;
};

export type DashboardVersionSummary = {
    agentIdentity?: AgentIdentityClaim | null;
    dashboardUuid: string;
    versionUuid: string;
    createdAt: Date;
    createdBy: Pick<
        UpdatedByUser,
        'userUuid' | 'firstName' | 'lastName'
    > | null;
};

export type DashboardHistory = {
    history: DashboardVersionSummary[];
};

export type ChartVersionDifference = {
    tileUuid: string;
    chartUuid: string;
    chartName: string | null;
    currentVersion?: ChartVersionSummary | null;
    selectedVersion?: ChartVersionSummary | null;
};

export type DashboardVersion = DashboardVersionSummary & {
    dashboard: Dashboard;
    chartVersionDifferences?: ChartVersionDifference[];
};

export type ApiGetDashboardHistoryResponse = {
    status: 'ok';
    results: DashboardHistory;
};

export type DashboardCustomMetricAffectedChart = {
    uuid: string;
    name: string;
};

export type UpdateDashboardCustomMetric = {
    /** Replacement definition; must keep the existing table and name */
    metric: AdditionalMetric;
    /** Report affected charts without writing anything */
    dryRun?: boolean;
};

export type DashboardCustomMetricUpdateResult = {
    customMetrics: AdditionalMetric[];
    /** Dashboard-owned charts whose snapshot references the metric */
    affectedCharts: DashboardCustomMetricAffectedChart[];
    dryRun: boolean;
};

export type ApiUpdateDashboardCustomMetricResponse = {
    status: 'ok';
    results: DashboardCustomMetricUpdateResult;
};

export type ApiGetDashboardVersionResponse = {
    status: 'ok';
    results: DashboardVersion;
};

export type ApiDashboardRollbackResponse = {
    status: 'ok';
    results: undefined;
};

/** Dashboards owned by a user across all projects, e.g. for offboarding */
export type UserDashboardsSummary = {
    totalCount: number;
    byProject: Array<{
        projectUuid: string;
        projectName: string;
        count: number;
    }>;
};

export type ReassignUserDashboardsRequest = {
    newOwnerUserUuid: string;
};

export type ApiUserDashboardsSummaryResponse = {
    status: 'ok';
    results: UserDashboardsSummary;
};

export type ApiReassignUserDashboardsResponse = {
    status: 'ok';
    results: { reassignedCount: number };
};
