import { subject } from '@casl/ability';
import {
    Account,
    AdditionalMetric,
    AgentCapability,
    AlertAsCode,
    AlreadyExistsError,
    ApiAlertAsCodeListResponse,
    ApiAlertAsCodeUpsertResponse,
    ApiChartAsCodeListResponse,
    ApiComposerChartAsCodeListResponse,
    ApiComposerChartAsCodeUpsertResponse,
    ApiDashboardAsCodeListResponse,
    ApiGoogleSheetsSyncAsCodeListResponse,
    ApiGoogleSheetsSyncAsCodeUpsertResponse,
    ApiScheduledDeliveryAsCodeListResponse,
    ApiScheduledDeliveryAsCodeUpsertResponse,
    ApiSpaceAsCodeListResponse,
    ApiSpaceAsCodeUpsertResponse,
    ApiVirtualViewAsCodeListResponse,
    ApiVirtualViewAsCodeUpsertResponse,
    applyNewChartDefaults,
    assertDashboardWithinLimits,
    assertUnreachable,
    ChartAsCode,
    ChartAsCodeConfig,
    ChartAsCodeInternalization,
    ChartConfig,
    ChartGoogleSheetsSyncAsCode,
    ChartScheduledDeliveryAsCode,
    ChartSummary,
    ChartType,
    ComposerChart,
    ComposerChartAsCode,
    ComposerChartOwner,
    ComposerStoredChart,
    ComposerStoredChartAsCode,
    ContentAsCodeType,
    ContentSlugRenameRequest,
    ContentType,
    CreateSavedChart,
    CreateSchedulerTarget,
    currentVersion,
    DashboardAsCode,
    DashboardAsCodeInternalization,
    DashboardAsCodeUpsertResult,
    DashboardChartTileAsCode,
    DashboardDAO,
    DashboardDataAppTileAsCode,
    DashboardFilterRule,
    DashboardGoogleSheetsSyncAsCode,
    DashboardMarkdownTileAsCode,
    DashboardScheduledDeliveryAsCode,
    DashboardSqlChartTileAsCode,
    DashboardTileAsCode,
    DashboardTileChartQuery,
    DashboardTileTarget,
    DashboardTileTypes,
    DimensionType,
    DirectAccessPrincipalType,
    DirectAccessResourceType,
    Explore,
    ExploreType,
    FeatureFlags,
    ForbiddenError,
    friendlyName,
    generateSlug,
    getAllowedParameterValue,
    getContentAsCodePathFromLtreePath,
    getControlledKeys,
    getLtreePathFromContentAsCodePath,
    getParameterMirror,
    getParameterReferences,
    hasChartsInDashboard,
    isChartScheduler,
    isDashboardChartTileType,
    isDashboardComposerChartTile,
    isDashboardScheduler,
    isEmailTarget,
    isExploreError,
    isGoogleChatTarget,
    isMsTeamsTarget,
    isParameterCompatible,
    isSchedulerCsvOptions,
    isSchedulerGsheetsOptions,
    isSchedulerImageOptions,
    isSlackTarget,
    MAX_CONTENT_SLUG_LENGTH,
    normalizeContentAsCodePath,
    normalizeContentAsCodeSourcePath,
    normalizeSavedMergeDefinition,
    NotFoundError,
    NotificationFrequency,
    NotImplementedError,
    OrganizationMemberRole,
    ParameterError,
    Project,
    ProjectType,
    PromotionAction,
    PromotionChanges,
    SavedChartDAO,
    ScheduledDeliveryAsCode,
    ScheduledDeliveryFormatAsCode,
    ScheduledDeliveryTargetAsCode,
    SchedulerAndTargets,
    SchedulerFormat,
    SessionUser,
    snakeCaseName,
    Space,
    SpaceAsCode,
    SpaceAsCodeAction,
    SpaceMemberRole,
    SqlChartAsCode,
    UpdatedByUser,
    validateEmail,
    VirtualViewAsCode,
    type ContentAsCodeDirectAccess,
    type ContentAsCodeProjectSettings,
    type ContentAsCodeSettingsStamp,
    type ContentVerificationInfo,
    type DashboardConfig,
    type DashboardTileWithSlug,
    type DirectAccessAssignment,
    type DirectAccessPrincipalRef,
    type Filters,
    type GoogleSheetsSyncAsCode,
    type MetricQuery,
    type ParameterDefinitions,
    type RegisteredAccount,
    type SpaceSummaryBase,
    type UUID,
    type UuidOrSlug,
} from '@lightdash/common';
import { isEqual, isPlainObject, omit } from 'es-toolkit/compat';
import type { Knex } from 'knex';
import { v4 as uuidv4 } from 'uuid';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { fromSession, getAccountApiAccessContext } from '../../auth/account';
import {
    grantUploadBodySchema,
    uploadEffectCapabilities,
} from '../../auth/agentConnectionGrants/operationContracts';
import { grantAllowsCapabilities } from '../../auth/agentConnectionGrants/resourceConstraints';
import { LightdashConfig } from '../../config/parseConfig';
import { type AgentActionLogModel } from '../../models/AgentActionLogModel';
import { AppModel } from '../../models/AppModel';
import type { ComposerChartModel } from '../../models/ComposerChartModel';
import { ContentAsCodeProjectSettingsModel } from '../../models/ContentAsCodeProjectSettingsModel';
import {
    ContentAsCodeSnapshotModel,
    type ContentAsCodeSnapshotType,
} from '../../models/ContentAsCodeSnapshotModel';
import { ContentVerificationModel } from '../../models/ContentVerificationModel';
import {
    assertValidParameterControls,
    DashboardModel,
} from '../../models/DashboardModel/DashboardModel';
import { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { GroupsModel } from '../../models/GroupsModel';
import { type OnContentVersionCreated } from '../../models/OnContentVersionCreated';
import { OrganizationMemberProfileModel } from '../../models/OrganizationMemberProfileModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import {
    SavedSqlModel,
    type SqlChartConnectionBinding,
} from '../../models/SavedSqlModel';
import { SchedulerModel } from '../../models/SchedulerModel';
import {
    SpaceModel,
    type ResolvedSpaceCodeUserAccess,
} from '../../models/SpaceModel';
import type { RawSpaceDirectAccess } from '../../models/SpacePermissionModel';
import { UserModel } from '../../models/UserModel';
import { type WarehouseConnectionModel } from '../../models/WarehouseConnectionModel/WarehouseConnectionModel';
import { SchedulerClient } from '../../scheduler/SchedulerClient';
import {
    assertHumanOnlyMutation,
    getRestrictingAgentPolicy,
} from '../AgentPermissionService/assertHumanOnlyMutation';
import { getContentWriteAgentIdentity } from '../AiAccessService/agentExecutionContext';
import {
    logAgentContentWrite,
    recordAgentRefusal,
} from '../AiAccessService/logAgentContentWrite';
import { BaseService } from '../BaseService';
import type { ComposerChartService } from '../ComposerChartService/ComposerChartService';
import { DashboardService } from '../DashboardService/DashboardService';
import type { DirectAccessService } from '../DirectAccess/DirectAccessService';
import { getCustomMetricSqlPermissionMessage } from '../ProjectService/customMetricSqlPermission';
import { getAvailableParameterDefinitions } from '../ProjectService/parameters';
import { ProjectService } from '../ProjectService/ProjectService';
import { PromoteService } from '../PromoteService/PromoteService';
import { mergeDraftIntoChart } from '../SavedChartsService/chartDraftOverlay';
import { getMergeSourcePairs } from '../SavedChartsService/chartSqlChanges';
import { SavedChartService } from '../SavedChartsService/SavedChartService';
import { SchedulerService } from '../SchedulerService/SchedulerService';
import {
    spaceContextsByUuid,
    type SpacePermissionService,
} from '../SpaceService/SpacePermissionService';
import {
    getChartContentAsCodePermissionChecks,
    type ChartAsCodeSqlItems,
    type ContentAsCodeSqlPermissionCheckResult,
    type CurrentChartSqlItems,
} from './chartPermissions';
import {
    assertComposerChartOwnerTypeKept,
    assertNotComposerChartFile,
    isComposerChartAsCodeUnchanged,
    isSameSpaceSlug,
    toComposerChartAsCode,
} from './composerChartsAsCode';
import {
    isNotComposerChartTile,
    resolveComposerChartTiles,
    toComposerChartTileAsCode,
} from './composerChartTiles';
import {
    buildContentAsCodeSnapshot,
    type SnapshotAsCodeContent,
} from './contentAsCodeSnapshot';
import {
    assertValidFilterSlugs,
    getControlOrderAsCode,
    getControlOrderWithIds,
    getFilterSlugsAsCode,
    getUploadedControlSlugs,
} from './controlOrder';
import {
    getConfigWithDateZoomTileSlugs,
    getConfigWithDateZoomTileUuids,
    getConfigWithParameterControlTileSlugs,
    getConfigWithParameterControlTileUuids,
    getFiltersWithTileSlugs,
    getFiltersWithTileUuids,
    getParameterControlTileSlugs,
    getTileSlugForTileUuid,
    getTileSlugsByUuid,
    isAnyChartTile,
    withTileWarnings,
} from './dashboardReferences';
import { preserveDashboardTileUuids } from './dashboardTileIdentity';
import { resolveDataAppVizBinding } from './dataAppVizBinding';
import {
    getDateZoomConfigWithoutSlugs,
    getDateZoomConfigWithSlugs,
} from './dateZoomControlSlugs';
import { normalizeFilterIds, stripFilterIds } from './filterIds';
import {
    getContentConnectionName,
    listContentConnections,
    resolveContentConnection,
} from './handlers/contentConnections';
import { ScheduledContentCoder } from './handlers/ScheduledContentCoder';
import { VirtualViewCoder } from './handlers/VirtualViewCoder';
import { paginateAsCode } from './pagination';
import {
    getParameterControlsWithIds,
    getParameterControlsWithSlugs,
} from './parameterControlSlugs';
import {
    getDashboardScheduledDeliveryFiltersWithTileSlugs,
    getDashboardScheduledDeliveryFiltersWithTileUuids,
    getDashboardTabSlug,
    getDashboardTabUuid,
    getScheduledDeliveryFormat,
    getScheduledDeliveryTargetKey,
    getScheduledDeliveryTargetsAsCode,
} from './scheduledContent';
import {
    getDashboardWithSectionIds,
    getDashboardWithSectionSlugs,
    withoutStoredOnlyKeys,
    type DashboardWithSectionIds,
} from './sectionSlugs';

type RuntimeChartAsCode = Omit<ChartAsCode, 'chartConfig'> & {
    chartConfig: ChartConfig;
};

type ContentAsCodeSpaceContentMetadata = {
    savedChartUuid?: string;
    composerChartUuid?: string;
    dashboardUuid?: string;
    savedSqlUuid?: string | null;
};

type CoderServiceArguments = {
    agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    projectModel: ProjectModel;
    savedChartModel: SavedChartModel;
    savedSqlModel: SavedSqlModel;
    appModel: AppModel;
    dashboardModel: DashboardModel;
    spaceModel: SpaceModel;
    schedulerModel: SchedulerModel;
    schedulerService: SchedulerService;
    savedChartService: SavedChartService;
    dashboardService: DashboardService;
    schedulerClient: SchedulerClient;
    promoteService: PromoteService;
    spacePermissionService: SpacePermissionService;
    contentAsCodeSnapshotModel: ContentAsCodeSnapshotModel;
    contentAsCodeProjectSettingsModel: ContentAsCodeProjectSettingsModel;
    contentVerificationModel: ContentVerificationModel;
    projectService?: ProjectService;
    groupsModel: GroupsModel;
    organizationMemberProfileModel: OrganizationMemberProfileModel;
    userModel: UserModel;
    directAccessService: DirectAccessService;
    warehouseConnectionModel: Pick<
        WarehouseConnectionModel,
        'getProject' | 'list'
    >;
    composerChartModel: Pick<
        ComposerChartModel,
        | 'findForCode'
        | 'findBySlugs'
        | 'findIdentityBySlug'
        | 'isChartUuid'
        | 'get'
        | 'getUuidByUuidOrSlug'
    >;
    composerChartService: Pick<
        ComposerChartService,
        | 'isEnabled'
        | 'writeFromCode'
        | 'preflightWrite'
        | 'assertCanView'
        | 'preflightSpaceChartEdit'
        | 'moveToSpace'
    >;
    // Lazy accessor (not the instance): AppGenerateService depends on
    // CoderService, so resolving it eagerly here would cycle. Only wired when
    // EE license is active; core builds resolve undefined and data-app slug
    // renames stay unsupported.
    getAppGenerateService?: () => DataAppSlugRenamer | undefined;
};

type DataAppSlugRenamer = {
    renameAppSlug(
        user: SessionUser,
        projectUuid: string,
        args: { from: string; to: string },
    ): Promise<void>;
};

type SqlChartsAsCodeResult = {
    sqlCharts: SqlChartAsCode[];
    missingIds: string[];
    spaces: SpaceAsCode[];
    total: number;
    offset: number;
};

type UpsertContentAsCodeOptions = {
    account?: Account;
    skipSpaceCreate?: boolean;
    publicSpaceCreate?: boolean;
    force?: boolean;
    spaceNames?: Record<string, string>;
    mode?: 'upsert' | 'create';
    // Gates snapshot recording. true: a repo upload opted into
    // content_as_code.sync. false: not a repo upload (agent tools, internal
    // seeding), never record. Absent: fall back to the stamped project setting.
    syncEnabled?: boolean;
    // Repo file the document came from, relative to the project dir, so
    // write-back returns to the same place
    filePath?: string;
    authorization?: ContentWriteAuthorization;
};

// Content as code needs the create:ContentAsCode scope on top of space
// access; the agent surfaces mirror the app and rely on space access alone.
type ContentWriteAuthorization = 'content_as_code' | 'space_access';

export class CoderService extends BaseService {
    lightdashConfig: LightdashConfig;

    analytics: LightdashAnalytics;

    projectModel: ProjectModel;

    savedChartModel: SavedChartModel;

    savedSqlModel: SavedSqlModel;

    appModel: AppModel;

    dashboardModel: DashboardModel;

    spaceModel: SpaceModel;

    schedulerModel: SchedulerModel;

    schedulerService: SchedulerService;

    savedChartService: SavedChartService;

    dashboardService: DashboardService;

    schedulerClient: SchedulerClient;

    promoteService: PromoteService;

    spacePermissionService: SpacePermissionService;

    contentAsCodeSnapshotModel: ContentAsCodeSnapshotModel;
    contentAsCodeProjectSettingsModel: ContentAsCodeProjectSettingsModel;

    contentVerificationModel: ContentVerificationModel;

    projectService?: ProjectService;

    groupsModel: GroupsModel;

    organizationMemberProfileModel: OrganizationMemberProfileModel;

    userModel: UserModel;

    warehouseConnectionModel: Pick<
        WarehouseConnectionModel,
        'getProject' | 'list'
    >;

    private readonly virtualViewCoder: VirtualViewCoder;

    private readonly composerChartModel: CoderServiceArguments['composerChartModel'];

    private readonly composerChartService: CoderServiceArguments['composerChartService'];

    private readonly scheduledContentCoder: ScheduledContentCoder;

    static getChartContentAsCodePermissionChecks(
        nextChart: ChartAsCodeSqlItems,
        currentChart?: CurrentChartSqlItems,
    ): ContentAsCodeSqlPermissionCheckResult[] {
        return getChartContentAsCodePermissionChecks(nextChart, currentChart);
    }

    /** Run after the space access checks: it loads the explore and saved charts. */
    private async assertCanUploadCustomMetricSql({
        account,
        auditedAbility,
        project,
        chart,
        getSavedChart,
    }: {
        account: Account;
        auditedAbility: ReturnType<CoderService['createAuditedAbility']>;
        project: Pick<Project, 'projectUuid' | 'organizationUuid'>;
        chart: ChartAsCodeSqlItems;
        getSavedChart: () => Promise<Pick<
            SavedChartDAO,
            'metricQuery' | 'merge'
        > | null>;
    }): Promise<void> {
        const merge = chart.merge ?? null;
        const hasAdditionalMetrics = [
            chart.metricQuery.additionalMetrics,
            ...Object.values(merge?.queries ?? {}).map(
                (query) => query.additionalMetrics,
            ),
        ].some((metrics) => (metrics ?? []).length > 0);
        if (
            !hasAdditionalMetrics ||
            auditedAbility.can(
                'manage',
                subject('CustomFields', {
                    organizationUuid: project.organizationUuid,
                    projectUuid: project.projectUuid,
                    metadata: { slug: chart.slug },
                }),
            )
        ) {
            return;
        }
        if (!this.projectService) {
            throw new Error(
                'ProjectService is required to check custom metric uploads',
            );
        }
        const saved = await getSavedChart();
        // Each merge source is checked against its own explore and saved source
        const sourceChecks = [
            {
                exploreName: chart.metricQuery.exploreName,
                additionalMetrics: chart.metricQuery.additionalMetrics ?? [],
                savedAdditionalMetrics:
                    saved?.metricQuery.additionalMetrics ?? [],
            },
            ...(merge
                ? getMergeSourcePairs(merge, saved?.merge ?? null)
                : []
            ).map((source) => ({
                exploreName: source.next.explore,
                additionalMetrics: source.next.additionalMetrics ?? [],
                savedAdditionalMetrics: source.saved?.additionalMetrics ?? [],
            })),
        ];
        for (const query of sourceChecks) {
            if (query.additionalMetrics.length > 0) {
                const needingPermission =
                    // eslint-disable-next-line no-await-in-loop -- the first refusal stops
                    await this.projectService.getCustomMetricsNeedingPermission(
                        {
                            account,
                            projectUuid: project.projectUuid,
                            ...query,
                        },
                    );
                if (needingPermission.length > 0) {
                    throw new ForbiddenError(
                        `${getCustomMetricSqlPermissionMessage(needingPermission)} (chart slug "${chart.slug}")`,
                    );
                }
            }
        }
    }

    directAccessService: DirectAccessService;

    private readonly agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;

    private readonly getAppGenerateService?: () =>
        | DataAppSlugRenamer
        | undefined;

    constructor({
        agentActionLogModel,
        lightdashConfig,
        analytics,
        projectModel,
        savedChartModel,
        savedSqlModel,
        appModel,
        dashboardModel,
        spaceModel,
        schedulerModel,
        schedulerService,
        savedChartService,
        dashboardService,
        schedulerClient,
        promoteService,
        spacePermissionService,
        contentAsCodeSnapshotModel,
        contentAsCodeProjectSettingsModel,
        contentVerificationModel,
        projectService,
        groupsModel,
        organizationMemberProfileModel,
        userModel,
        directAccessService,
        warehouseConnectionModel,
        composerChartModel,
        composerChartService,
        getAppGenerateService,
    }: CoderServiceArguments) {
        super();
        this.agentActionLogModel = agentActionLogModel;
        this.lightdashConfig = lightdashConfig;
        this.analytics = analytics;
        this.projectModel = projectModel;
        this.savedChartModel = savedChartModel;
        this.savedSqlModel = savedSqlModel;
        this.appModel = appModel;
        this.dashboardModel = dashboardModel;
        this.spaceModel = spaceModel;
        this.schedulerModel = schedulerModel;
        this.schedulerService = schedulerService;
        this.savedChartService = savedChartService;
        this.dashboardService = dashboardService;
        this.schedulerClient = schedulerClient;
        this.promoteService = promoteService;
        this.spacePermissionService = spacePermissionService;
        this.contentAsCodeSnapshotModel = contentAsCodeSnapshotModel;
        this.contentAsCodeProjectSettingsModel =
            contentAsCodeProjectSettingsModel;
        this.contentVerificationModel = contentVerificationModel;
        this.projectService = projectService;
        this.groupsModel = groupsModel;
        this.directAccessService = directAccessService;
        this.organizationMemberProfileModel = organizationMemberProfileModel;
        this.userModel = userModel;
        this.warehouseConnectionModel = warehouseConnectionModel;
        this.composerChartModel = composerChartModel;
        this.composerChartService = composerChartService;
        this.getAppGenerateService = getAppGenerateService;
        this.virtualViewCoder = new VirtualViewCoder({
            projectModel,
            projectService,
            warehouseConnectionModel,
        });
        this.scheduledContentCoder = new ScheduledContentCoder({
            projectModel,
            savedChartModel,
            dashboardModel,
            schedulerModel,
            schedulerService,
            savedChartService,
            dashboardService,
        });
    }

    async getVirtualViews(
        user: SessionUser,
        projectUuid: string,
        slugs?: string[],
    ): Promise<ApiVirtualViewAsCodeListResponse['results']> {
        return this.virtualViewCoder.list(user, projectUuid, slugs);
    }

    async upsertVirtualView(
        account: Account,
        projectUuid: string,
        slug: string,
        virtualView: VirtualViewAsCode,
        force = false,
    ): Promise<ApiVirtualViewAsCodeUpsertResponse['results']> {
        await this.assertAgentUploadAllowed(
            account,
            getAccountApiAccessContext(account).user,
            projectUuid,
            virtualView,
        );
        return this.virtualViewCoder.upsert(
            account,
            projectUuid,
            slug,
            virtualView,
            force,
        );
    }

    private static handleContentAsCodeSqlPermissionChecks({
        checks,
        auditedAbility,
        project,
        slug,
    }: {
        checks: ContentAsCodeSqlPermissionCheckResult[];
        auditedAbility: ReturnType<CoderService['createAuditedAbility']>;
        project: Pick<Project, 'projectUuid' | 'organizationUuid'>;
        slug: string;
    }) {
        const missingChecks = checks.filter(({ check }) => {
            switch (check) {
                case 'customSqlDimension':
                    return auditedAbility.cannot(
                        'manage',
                        subject('CustomFields', {
                            organizationUuid: project.organizationUuid,
                            projectUuid: project.projectUuid,
                            metadata: { slug },
                        }),
                    );
                case 'sqlTableCalculation':
                    return auditedAbility.cannot(
                        'manage',
                        subject('CustomSqlTableCalculations', {
                            organizationUuid: project.organizationUuid,
                            projectUuid: project.projectUuid,
                            metadata: { slug },
                        }),
                    );
                default:
                    return assertUnreachable(
                        check,
                        `Unknown content-as-code SQL permission check: ${check}`,
                    );
            }
        });

        if (missingChecks.length === 0) return;
        throw new ForbiddenError(
            missingChecks.map(({ message }) => message).join('; '),
        );
    }

    private static transformSpaces(
        spaces: Pick<SpaceSummaryBase, 'uuid' | 'name' | 'path'>[],
    ): SpaceAsCode[] {
        return spaces.map((space) => ({
            contentType: ContentAsCodeType.SPACE,
            spaceName: space.name,
            slug: getContentAsCodePathFromLtreePath(space.path),
        }));
    }

    private static assertObjectKeys(
        value: unknown,
        allowedKeys: readonly string[],
        label: string,
    ): asserts value is Record<string, unknown> {
        if (
            typeof value !== 'object' ||
            value === null ||
            Array.isArray(value)
        ) {
            throw new ParameterError(`${label} must be an object`);
        }
        const unknownKeys = Object.keys(value).filter(
            (key) => !allowedKeys.includes(key),
        );
        if (unknownKeys.length > 0) {
            throw new ParameterError(
                `${label} contains unknown properties: ${unknownKeys.join(', ')}`,
            );
        }
    }

    private static normalizeSpaceAsCode(spaceInput: SpaceAsCode): SpaceAsCode {
        CoderService.assertObjectKeys(
            spaceInput,
            ['contentType', 'version', 'spaceName', 'slug', 'access'],
            'Space',
        );
        if (spaceInput.contentType !== ContentAsCodeType.SPACE) {
            throw new ParameterError('Invalid space contentType');
        }
        if (spaceInput.version !== undefined && spaceInput.version !== 1) {
            throw new ParameterError(
                `Unsupported space version ${spaceInput.version}`,
            );
        }
        if (
            typeof spaceInput.spaceName !== 'string' ||
            !spaceInput.spaceName.trim()
        ) {
            throw new ParameterError('Space name is required');
        }
        if (
            typeof spaceInput.slug !== 'string' ||
            spaceInput.slug !== spaceInput.slug.trim() ||
            !/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(spaceInput.slug) ||
            getContentAsCodePathFromLtreePath(
                getLtreePathFromContentAsCodePath(spaceInput.slug),
            ) !== spaceInput.slug
        ) {
            throw new ParameterError(
                'Space slug must be a canonical hierarchy path',
            );
        }
        if (spaceInput.access === undefined) {
            return {
                contentType: ContentAsCodeType.SPACE,
                ...(spaceInput.version === 1 ? { version: 1 as const } : {}),
                spaceName: spaceInput.spaceName,
                slug: spaceInput.slug,
            };
        }
        if (spaceInput.version !== 1) {
            throw new ParameterError(
                'Space access requires space schema version 1',
            );
        }

        CoderService.assertObjectKeys(
            spaceInput.access,
            [
                'inheritParentPermissions',
                'projectMemberAccessRole',
                'users',
                'groups',
            ],
            'Space access',
        );
        const { access } = spaceInput;
        if (typeof access.inheritParentPermissions !== 'boolean') {
            throw new ParameterError(
                'inheritParentPermissions must be a boolean',
            );
        }
        const validRoles = new Set(Object.values(SpaceMemberRole));
        if (
            access.projectMemberAccessRole !== null &&
            !validRoles.has(access.projectMemberAccessRole)
        ) {
            throw new ParameterError(
                'projectMemberAccessRole must be viewer, editor, admin, or null',
            );
        }
        if (!Array.isArray(access.users) || !Array.isArray(access.groups)) {
            throw new ParameterError(
                'Space access users and groups must be arrays',
            );
        }

        const users = access.users.map((entry, index) => {
            CoderService.assertObjectKeys(
                entry,
                ['email', 'role'],
                `Space access user ${index + 1}`,
            );
            if (
                typeof entry.email !== 'string' ||
                !validateEmail(entry.email.trim())
            ) {
                throw new ParameterError(
                    `Space access user ${index + 1} has an invalid email`,
                );
            }
            if (!validRoles.has(entry.role)) {
                throw new ParameterError(
                    `Space access user ${entry.email} has an invalid role`,
                );
            }
            return {
                email: entry.email.trim().toLowerCase(),
                role: entry.role,
            };
        });
        const duplicateEmails = users
            .map(({ email }) => email)
            .filter((email, index, emails) => emails.indexOf(email) !== index);
        if (duplicateEmails.length > 0) {
            throw new ParameterError(
                `Space access contains duplicate users: ${[
                    ...new Set(duplicateEmails),
                ].join(', ')}`,
            );
        }

        const groups = access.groups.map((entry, index) => {
            CoderService.assertObjectKeys(
                entry,
                ['name', 'role'],
                `Space access group ${index + 1}`,
            );
            if (typeof entry.name !== 'string' || !entry.name.trim()) {
                throw new ParameterError(
                    `Space access group ${index + 1} requires a name`,
                );
            }
            if (!validRoles.has(entry.role)) {
                throw new ParameterError(
                    `Space access group ${entry.name} has an invalid role`,
                );
            }
            return { name: entry.name, role: entry.role };
        });
        const duplicateGroups = groups
            .map(({ name }) => name)
            .filter((name, index, names) => names.indexOf(name) !== index);
        if (duplicateGroups.length > 0) {
            throw new ParameterError(
                `Space access contains duplicate groups: ${[
                    ...new Set(duplicateGroups),
                ].join(', ')}`,
            );
        }

        return {
            contentType: ContentAsCodeType.SPACE,
            version: 1,
            spaceName: spaceInput.spaceName,
            slug: spaceInput.slug,
            access: {
                inheritParentPermissions: access.inheritParentPermissions,
                projectMemberAccessRole: access.projectMemberAccessRole,
                users: users.sort((left, right) =>
                    left.email.localeCompare(right.email),
                ),
                groups: groups.sort((left, right) =>
                    left.name.localeCompare(right.name),
                ),
            },
        };
    }

    async getSpaces(
        account: Account,
        projectUuid: string,
    ): Promise<ApiSpaceAsCodeListResponse['results']> {
        const { user } = getAccountApiAccessContext(account);
        const project = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('ContentAsCode', {
                    projectUuid,
                    organizationUuid: project.organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError('You are not allowed to download spaces');
        }

        const allProjectSpaces =
            await this.spaceModel.getSpacesByProjectUuid(projectUuid);
        const projectSpaces = allProjectSpaces.filter(
            (space) => !space.isDefaultUserSpace,
        );
        const accessibleSpaceUuids = new Set(
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                user,
                projectSpaces.map(({ uuid }) => uuid),
            ),
        );
        const rawAccess = await this.spacePermissionService.getRawDirectAccess(
            projectSpaces.map(({ uuid }) => uuid),
        );
        const directUserEmails = [
            ...new Set(
                Object.values(rawAccess)
                    .flatMap(({ users }) => users)
                    .flatMap(({ email }) =>
                        email === null ? [] : [email.toLowerCase()],
                    ),
            ),
        ];
        const organizationMembers =
            await this.organizationMemberProfileModel.findOrganizationMembersByEmails(
                project.organizationUuid,
                directUserEmails,
            );
        const membersByUuid = new Map(
            organizationMembers.map((member) => [member.userUuid, member]),
        );
        const memberEmailCounts = organizationMembers.reduce<
            Map<string, number>
        >((counts, member) => {
            const email = member.email.toLowerCase();
            counts.set(email, (counts.get(email) ?? 0) + 1);
            return counts;
        }, new Map());
        const rawGroups = Object.values(rawAccess).flatMap(
            ({ groups }) => groups,
        );
        const uniqueRawGroups = [
            ...new Map(
                rawGroups.map((group) => [group.groupUuid, group]),
            ).values(),
        ];
        const portableGroupUuids = new Set(
            (
                await Promise.all(
                    uniqueRawGroups.map(async (group) => {
                        if (group.name === null) return null;
                        const matches = (
                            await this.groupsModel.find({
                                organizationUuid: project.organizationUuid,
                                name: group.name,
                            })
                        ).data;
                        return matches.length === 1 &&
                            matches[0].uuid === group.groupUuid
                            ? group.groupUuid
                            : null;
                    }),
                )
            ).filter((groupUuid): groupUuid is string => groupUuid !== null),
        );
        const pathCounts = allProjectSpaces.reduce<Map<string, number>>(
            (counts, space) =>
                counts.set(space.path, (counts.get(space.path) ?? 0) + 1),
            new Map(),
        );
        const spaces: SpaceAsCode[] = [];
        const skipped: ApiSpaceAsCodeListResponse['results']['skipped'] = [];
        const skippedPaths = new Set<string>();
        const skippedSpaceUuids = new Set<string>();
        const spacesByUuid = new Map(
            allProjectSpaces.map((space) => [space.uuid, space]),
        );

        projectSpaces
            .filter(({ uuid }) => accessibleSpaceUuids.has(uuid))
            .sort((left, right) => {
                const depthDifference =
                    left.path.split('.').length - right.path.split('.').length;
                return depthDifference || left.path.localeCompare(right.path);
            })
            .forEach((space) => {
                const slug = getContentAsCodePathFromLtreePath(space.path);
                if ((pathCounts.get(space.path) ?? 0) > 1) {
                    skippedSpaceUuids.add(space.uuid);
                    if (!skippedPaths.has(space.path)) {
                        skipped.push({
                            slug,
                            reason: 'Multiple spaces use this hierarchy path',
                        });
                        skippedPaths.add(space.path);
                    }
                    return;
                }
                const directParentPath = space.path.includes('.')
                    ? space.path.slice(0, space.path.lastIndexOf('.'))
                    : null;
                if (
                    (directParentPath === null) !==
                    (space.parentSpaceUuid === null)
                ) {
                    skippedSpaceUuids.add(space.uuid);
                    skipped.push({
                        slug,
                        reason: 'Space parent does not match its hierarchy path',
                    });
                    return;
                }
                const visitedAncestorUuids = new Set<string>();
                let ancestorUuid = space.parentSpaceUuid;
                let descendantPath = space.path;
                while (ancestorUuid !== null) {
                    if (visitedAncestorUuids.has(ancestorUuid)) {
                        skippedSpaceUuids.add(space.uuid);
                        skipped.push({
                            slug,
                            reason: 'Space hierarchy contains a parent cycle',
                        });
                        return;
                    }
                    visitedAncestorUuids.add(ancestorUuid);
                    const ancestor = spacesByUuid.get(ancestorUuid);
                    const expectedAncestorPath = descendantPath.slice(
                        0,
                        descendantPath.lastIndexOf('.'),
                    );
                    if (
                        !ancestor ||
                        ancestor.isDefaultUserSpace ||
                        !accessibleSpaceUuids.has(ancestorUuid) ||
                        skippedSpaceUuids.has(ancestorUuid)
                    ) {
                        skippedSpaceUuids.add(space.uuid);
                        skipped.push({
                            slug,
                            reason: skippedSpaceUuids.has(ancestorUuid)
                                ? 'An ancestor space could not be exported portably'
                                : 'An ancestor space is not accessible for portable export',
                        });
                        return;
                    }
                    if (ancestor.path !== expectedAncestorPath) {
                        skippedSpaceUuids.add(space.uuid);
                        skipped.push({
                            slug,
                            reason: 'Space parent does not match its hierarchy path',
                        });
                        return;
                    }
                    descendantPath = ancestor.path;
                    ancestorUuid = ancestor.parentSpaceUuid;
                }

                const directAccess = rawAccess[space.uuid] ?? {
                    users: [],
                    groups: [],
                };
                const metadataOnlySpace: SpaceAsCode = {
                    contentType: ContentAsCodeType.SPACE,
                    spaceName: space.name,
                    slug,
                };
                if (
                    directAccess.users.some(
                        ({ userUuid, email, isInternal }) => {
                            if (isInternal || email === null) return true;
                            const member = membersByUuid.get(userUuid);
                            const normalizedEmail = email.toLowerCase();
                            return (
                                member === undefined ||
                                member.email.toLowerCase() !==
                                    normalizedEmail ||
                                memberEmailCounts.get(normalizedEmail) !== 1
                            );
                        },
                    )
                ) {
                    spaces.push(metadataOnlySpace);
                    skipped.push({
                        slug,
                        reason: 'Direct access contains a user without a portable organization identity',
                    });
                    return;
                }
                if (
                    directAccess.groups.some(
                        ({ groupUuid, name }) =>
                            name === null || !portableGroupUuids.has(groupUuid),
                    )
                ) {
                    spaces.push(metadataOnlySpace);
                    skipped.push({
                        slug,
                        reason: 'Direct access contains a group without a portable name',
                    });
                    return;
                }

                const users = directAccess.users.map(({ email, role }) => ({
                    email: email!.toLowerCase(),
                    role,
                }));
                const groups = directAccess.groups.map(({ name, role }) => ({
                    name: name!,
                    role,
                }));
                if (
                    new Set(users.map(({ email }) => email)).size !==
                        users.length ||
                    new Set(groups.map(({ name }) => name)).size !==
                        groups.length
                ) {
                    spaces.push(metadataOnlySpace);
                    skipped.push({
                        slug,
                        reason: 'Direct access contains ambiguous portable principals',
                    });
                    return;
                }

                spaces.push({
                    ...metadataOnlySpace,
                    version: 1,
                    access: {
                        inheritParentPermissions:
                            space.inheritParentPermissions,
                        projectMemberAccessRole: space.projectMemberAccessRole,
                        users: users.sort((left, right) =>
                            left.email.localeCompare(right.email),
                        ),
                        groups: groups.sort((left, right) =>
                            left.name.localeCompare(right.name),
                        ),
                    },
                });
            });

        return { spaces, skipped };
    }

    private async assertSpaceUploaderRetainsManage({
        user,
        auditedAbility,
        project,
        parentSpaceUuid,
        access,
        trx,
        resolvedUserAccess,
    }: {
        user: SessionUser;
        auditedAbility: ReturnType<CoderService['createAuditedAbility']>;
        project: Pick<Project, 'projectUuid' | 'organizationUuid'>;
        parentSpaceUuid: string | null;
        access: NonNullable<SpaceAsCode['access']>;
        trx: Knex;
        resolvedUserAccess: ResolvedSpaceCodeUserAccess[];
    }): Promise<void> {
        let inheritsFromOrgOrProject =
            access.inheritParentPermissions && parentSpaceUuid === null;
        const proposedUserAccess: Array<{
            userUuid: string;
            role: SpaceMemberRole;
        }> = [];

        if (access.inheritParentPermissions && parentSpaceUuid !== null) {
            const parentContext =
                await this.spacePermissionService.resolveAccess(
                    user.userUuid,
                    { type: 'space', spaceUuid: parentSpaceUuid },
                    { trx },
                );
            inheritsFromOrgOrProject = parentContext.inheritsFromOrgOrProject;
            proposedUserAccess.push(...parentContext.access);
        }
        const directActorAccess = resolvedUserAccess.find(
            ({ userUuid }) => userUuid === user.userUuid,
        );
        if (directActorAccess) {
            proposedUserAccess.push({
                userUuid: user.userUuid,
                role: directActorAccess.role,
            });
        }
        if (
            access.projectMemberAccessRole !== null &&
            ((await this.projectModel.hasProjectMembership(
                project.projectUuid,
                user.userUuid,
                { trx },
            )) ||
                (user.role !== undefined &&
                    user.role !== OrganizationMemberRole.MEMBER))
        ) {
            proposedUserAccess.push({
                userUuid: user.userUuid,
                role: access.projectMemberAccessRole,
            });
        }

        const requestedGroups = access.groups.filter(
            ({ role }) => role === SpaceMemberRole.ADMIN,
        );
        if (requestedGroups.length > 0) {
            const groups = (
                await Promise.all(
                    requestedGroups.map(({ name }) =>
                        this.groupsModel.find(
                            {
                                organizationUuid: project.organizationUuid,
                                name,
                            },
                            undefined,
                            { trx },
                        ),
                    ),
                )
            ).flatMap(({ data }) => data);
            if (groups.length !== requestedGroups.length) {
                // Let transactional principal validation report missing or
                // ambiguous groups instead of masking it as a lockout.
                return;
            }
            const memberships = await this.groupsModel.findUserInGroups(
                {
                    userUuid: user.userUuid,
                    organizationUuid: project.organizationUuid,
                    groupUuids: groups.map(({ uuid }) => uuid),
                },
                { trx },
            );
            if (
                memberships.some(({ userUuid }) => userUuid === user.userUuid)
            ) {
                proposedUserAccess.push({
                    userUuid: user.userUuid,
                    role: SpaceMemberRole.ADMIN,
                });
            }
        }

        if (
            auditedAbility.cannot(
                'manage',
                subject('Space', {
                    organizationUuid: project.organizationUuid,
                    projectUuid: project.projectUuid,
                    inheritsFromOrgOrProject,
                    access: proposedUserAccess,
                }),
            )
        ) {
            throw new ForbiddenError(
                'Space access would remove your permission to manage the space',
            );
        }
    }

    /**
     * Resolve portable as-code principals (organization email / group name) to
     * concrete uuids, rejecting anything that is missing or ambiguous. Shared
     * by space access blocks and resource direct-access blocks — the identity
     * rules are the same, only the error prefix differs.
     */
    private async resolveAsCodeAccessPrincipals(
        organizationUuid: string,
        access: {
            users: { email: string; role: SpaceMemberRole }[];
            groups: { name: string; role: SpaceMemberRole }[];
        },
        errorPrefix: string = '',
    ): Promise<{
        users: { userUuid: string; role: SpaceMemberRole }[];
        groups: { groupUuid: string; role: SpaceMemberRole }[];
    }> {
        const members =
            await this.organizationMemberProfileModel.findOrganizationMembersByEmails(
                organizationUuid,
                access.users.map(({ email }) => email),
            );
        const membersByEmail = members.reduce<Map<string, typeof members>>(
            (map, member) => {
                const email = member.email.toLowerCase();
                map.set(email, [...(map.get(email) ?? []), member]);
                return map;
            },
            new Map(),
        );
        const resolvedUsers = access.users.map(({ email, role }) => {
            const matches = membersByEmail.get(email.toLowerCase()) ?? [];
            if (matches.length === 0) {
                throw new ParameterError(
                    `${errorPrefix}User ${email} is not a member of this organization`,
                );
            }
            if (matches.length > 1) {
                throw new ParameterError(
                    `${errorPrefix}User email ${email} is ambiguous in this organization`,
                );
            }
            return { userUuid: matches[0].userUuid, role };
        });

        const resolvedGroups = await Promise.all(
            access.groups.map(async ({ name, role }) => {
                const matches = (
                    await this.groupsModel.find({ organizationUuid, name })
                ).data;
                if (matches.length === 0) {
                    throw new ParameterError(
                        `${errorPrefix}Group ${name} does not exist in this organization`,
                    );
                }
                if (matches.length > 1) {
                    throw new ParameterError(
                        `${errorPrefix}Group name ${name} is ambiguous in this organization`,
                    );
                }
                return { groupUuid: matches[0].uuid, role };
            }),
        );

        return { users: resolvedUsers, groups: resolvedGroups };
    }

    private async hasNonPortableDirectSpaceAccess(
        organizationUuid: string,
        access: RawSpaceDirectAccess,
    ): Promise<boolean> {
        const emails = access.users.flatMap(({ email }) =>
            email === null ? [] : [email.toLowerCase()],
        );
        const members =
            await this.organizationMemberProfileModel.findOrganizationMembersByEmails(
                organizationUuid,
                [...new Set(emails)],
            );
        const membersByUuid = new Map(
            members.map((member) => [member.userUuid, member]),
        );
        const memberEmailCounts = members.reduce<Map<string, number>>(
            (counts, member) => {
                const email = member.email.toLowerCase();
                counts.set(email, (counts.get(email) ?? 0) + 1);
                return counts;
            },
            new Map(),
        );
        if (
            access.users.some(({ userUuid, email, isInternal }) => {
                if (isInternal || email === null) return true;
                const normalizedEmail = email.toLowerCase();
                const member = membersByUuid.get(userUuid);
                return (
                    member === undefined ||
                    member.email.toLowerCase() !== normalizedEmail ||
                    memberEmailCounts.get(normalizedEmail) !== 1
                );
            })
        ) {
            return true;
        }

        const portableGroups = await Promise.all(
            access.groups.map(async ({ groupUuid, name }) => {
                if (name === null) return false;
                const matches = (
                    await this.groupsModel.find({ organizationUuid, name })
                ).data;
                return matches.length === 1 && matches[0].uuid === groupUuid;
            }),
        );
        return portableGroups.some((portable) => !portable);
    }

    /**
     * Portable access blocks for one resource type, keyed by resource uuid.
     * Mirrors the space export rules: principals are identified by unique
     * organization email or unique group name, and a policy containing any
     * principal without a portable identity is omitted entirely — a file
     * never half-represents a policy. Resources without direct assignments
     * get no entry, so their files carry no access block and an upload of
     * that file leaves the target environment's policy untouched.
     *
     * Public because the data-app bundle export (AppGenerateService) shares
     * it — app manifests carry the same portable access block.
     */
    async getPortableDirectAccessByUuid(
        user: SessionUser,
        organizationUuid: string,
        resourceType: DirectAccessResourceType,
        resourceUuids: string[],
    ): Promise<Map<string, ContentAsCodeDirectAccess>> {
        const policies = await this.directAccessService.listPoliciesForExport(
            { userUuid: user.userUuid, organizationUuid },
            resourceType,
            resourceUuids,
        );
        const assignmentsByUuid = Object.entries(policies);
        if (assignmentsByUuid.length === 0) {
            return new Map();
        }

        const allAssignments = assignmentsByUuid.flatMap(
            ([, assignments]) => assignments,
        );
        const userEmails = [
            ...new Set(
                allAssignments.flatMap(({ principal }) =>
                    principal.type === DirectAccessPrincipalType.USER &&
                    principal.email !== null
                        ? [principal.email.toLowerCase()]
                        : [],
                ),
            ),
        ];
        const members =
            await this.organizationMemberProfileModel.findOrganizationMembersByEmails(
                organizationUuid,
                userEmails,
            );
        const membersByUuid = new Map(
            members.map((member) => [member.userUuid, member]),
        );
        const memberEmailCounts = members.reduce<Map<string, number>>(
            (counts, member) => {
                const email = member.email.toLowerCase();
                counts.set(email, (counts.get(email) ?? 0) + 1);
                return counts;
            },
            new Map(),
        );

        const uniqueGroups = [
            ...new Map(
                allAssignments.flatMap(({ principal }) =>
                    principal.type === DirectAccessPrincipalType.GROUP
                        ? [[principal.groupUuid, principal] as const]
                        : [],
                ),
            ).values(),
        ];
        const portableGroupUuids = new Set(
            (
                await Promise.all(
                    uniqueGroups.map(async (group) => {
                        const matches = (
                            await this.groupsModel.find({
                                organizationUuid,
                                name: group.name,
                            })
                        ).data;
                        return matches.length === 1 &&
                            matches[0].uuid === group.groupUuid
                            ? group.groupUuid
                            : null;
                    }),
                )
            ).filter((groupUuid): groupUuid is string => groupUuid !== null),
        );

        const isPortable = (assignment: DirectAccessAssignment): boolean => {
            const { principal } = assignment;
            if (principal.type === DirectAccessPrincipalType.USER) {
                if (principal.email === null) return false;
                const normalizedEmail = principal.email.toLowerCase();
                const member = membersByUuid.get(principal.userUuid);
                return (
                    member !== undefined &&
                    member.email.toLowerCase() === normalizedEmail &&
                    memberEmailCounts.get(normalizedEmail) === 1
                );
            }
            return portableGroupUuids.has(principal.groupUuid);
        };

        return assignmentsByUuid.reduce<Map<string, ContentAsCodeDirectAccess>>(
            (map, [resourceUuid, assignments]) => {
                if (
                    assignments.length === 0 ||
                    !assignments.every(isPortable)
                ) {
                    return map;
                }
                const users = assignments.flatMap(({ principal, role }) =>
                    principal.type === DirectAccessPrincipalType.USER
                        ? [{ email: principal.email!.toLowerCase(), role }]
                        : [],
                );
                const groups = assignments.flatMap(({ principal, role }) =>
                    principal.type === DirectAccessPrincipalType.GROUP
                        ? [{ name: principal.name, role }]
                        : [],
                );
                map.set(resourceUuid, {
                    users: users.sort((left, right) =>
                        left.email.localeCompare(right.email),
                    ),
                    groups: groups.sort((left, right) =>
                        left.name.localeCompare(right.name),
                    ),
                });
                return map;
            },
            new Map(),
        );
    }

    /**
     * Preflight for an as-code access block: shape and role validation,
     * duplicate rejection, and portable-identity resolution to concrete
     * principal refs — all before any content write, so a bad block fails
     * the upload with the target environment fully untouched. Returns null
     * when the block is absent (existing policy preserved on upload).
     *
     * Public because the data-app bundle import (AppGenerateService) shares
     * it.
     */
    async prepareDirectAccessReplace({
        user,
        organizationUuid,
        access,
        contentLabel,
    }: {
        user: SessionUser;
        organizationUuid: string;
        access: ContentAsCodeDirectAccess | undefined;
        contentLabel: string;
    }): Promise<
        | {
              principal: DirectAccessPrincipalRef;
              role: SpaceMemberRole;
          }[]
        | null
    > {
        if (access === undefined) {
            return null;
        }
        // Fail closed before any write: with sharing disabled the policy
        // could never be applied, and importing the content first would
        // leave the upload half-done.
        await this.directAccessService.assertEnabled(fromSession(user));

        if (!Array.isArray(access.users) || !Array.isArray(access.groups)) {
            throw new ParameterError(
                `${contentLabel} access users and groups must be arrays`,
            );
        }
        const validRoles = new Set<string>(Object.values(SpaceMemberRole));
        access.users.forEach(({ email, role }) => {
            if (typeof email !== 'string' || email.trim() === '') {
                throw new ParameterError(
                    `${contentLabel} access contains a user without an email`,
                );
            }
            if (!validRoles.has(role)) {
                throw new ParameterError(
                    `${contentLabel} access user ${email} has an invalid role`,
                );
            }
        });
        access.groups.forEach(({ name, role }) => {
            if (typeof name !== 'string' || name.trim() === '') {
                throw new ParameterError(
                    `${contentLabel} access contains a group without a name`,
                );
            }
            if (!validRoles.has(role)) {
                throw new ParameterError(
                    `${contentLabel} access group ${name} has an invalid role`,
                );
            }
        });

        const normalizedUsers = access.users.map(({ email, role }) => ({
            email: email.trim().toLowerCase(),
            role,
        }));
        const userEmails = normalizedUsers.map(({ email }) => email);
        if (new Set(userEmails).size !== userEmails.length) {
            throw new ParameterError(
                `${contentLabel} access contains duplicate user emails`,
            );
        }
        const groupNames = access.groups.map(({ name }) => name);
        if (new Set(groupNames).size !== groupNames.length) {
            throw new ParameterError(
                `${contentLabel} access contains duplicate group names`,
            );
        }

        const resolved = await this.resolveAsCodeAccessPrincipals(
            organizationUuid,
            { users: normalizedUsers, groups: access.groups },
            `${contentLabel} access: `,
        );

        return [
            ...resolved.users.map(({ userUuid, role }) => ({
                principal: {
                    type: DirectAccessPrincipalType.USER,
                    uuid: userUuid,
                },
                role,
            })),
            ...resolved.groups.map(({ groupUuid, role }) => ({
                principal: {
                    type: DirectAccessPrincipalType.GROUP,
                    uuid: groupUuid,
                },
                role,
            })),
        ];
    }

    /**
     * Preflight twin of `applyDirectAccessPolicy`: raises the same
     * authorization errors without writing, so an import can reject before
     * it creates anything.
     */
    async assertCanApplyDirectAccessPolicy(
        user: SessionUser,
        projectUuid: string,
        resourceType: DirectAccessResourceType,
        resourceUuid: string,
    ): Promise<void> {
        await this.directAccessService.assertCanManage(
            fromSession(user),
            projectUuid,
            resourceType,
            resourceUuid,
        );
    }

    /**
     * Apply a preflighted access block to a resource that now exists:
     * authorization, atomic replacement, and audit all run inside
     * DirectAccessService.replacePolicy. No-op for null (block absent).
     * An empty array clears the policy.
     *
     * Public because the data-app bundle import (AppGenerateService) shares
     * it.
     */
    async applyDirectAccessPolicy(
        user: SessionUser,
        projectUuid: string,
        resourceType: DirectAccessResourceType,
        resourceUuid: string,
        assignments:
            | { principal: DirectAccessPrincipalRef; role: SpaceMemberRole }[]
            | null,
    ): Promise<void> {
        if (assignments === null) {
            return;
        }
        await this.directAccessService.replacePolicy(
            fromSession(user),
            projectUuid,
            resourceType,
            resourceUuid,
            assignments,
        );
        await logAgentContentWrite({
            model: this.agentActionLogModel,
            agentIdentity: getContentWriteAgentIdentity({
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
            }),
            projectUuid,
            objectType: 'direct_access_policy',
            objectUuid: resourceUuid,
            versionUuid: null,
            action: 'replace',
        });
    }

    async upsertSpace(
        account: Account,
        projectUuid: string,
        spaceInput: SpaceAsCode,
        options: {
            skipSpaceCreate?: boolean;
            publicSpaceCreate?: boolean;
        } = {},
    ): Promise<ApiSpaceAsCodeUpsertResponse['results']> {
        const { user } = getAccountApiAccessContext(account);
        const desiredSpace = CoderService.normalizeSpaceAsCode(spaceInput);
        const project = await this.projectModel.get(projectUuid);
        if (!project) {
            throw new NotFoundError(`Project ${projectUuid} not found`);
        }
        const auditedAbility = this.createAuditedAbility(account);
        CoderService.checkContentAsCodeWriteAccess({
            auditedAbility,
            project,
            slug: desiredSpace.slug,
        });

        const path = getLtreePathFromContentAsCodePath(desiredSpace.slug);
        const matches = await this.spaceModel.findByProjectAndPath(
            projectUuid,
            path,
        );
        if (matches.some(({ isDefaultUserSpace }) => isDefaultUserSpace)) {
            throw new ParameterError(
                `Generated personal space "${desiredSpace.slug}" cannot be managed as code`,
            );
        }
        if (matches.length > 1) {
            throw new ParameterError(
                `Multiple spaces use hierarchy path "${desiredSpace.slug}"`,
            );
        }
        const existingSpace = matches[0];
        if (!existingSpace && options.skipSpaceCreate) {
            throw new NotFoundError(
                `Space ${desiredSpace.slug} does not exist, skipping creation`,
            );
        }

        const humanOnlyMutationContext = {
            organizationUuid: project.organizationUuid,
            ability: user.ability,
            oauth: account.authentication.type === 'oauth',
            database: this.groupsModel.database,
            featureFlagModel: new FeatureFlagModel({
                database: this.groupsModel.database,
                lightdashConfig: this.lightdashConfig,
            }),
        };
        if (!existingSpace) {
            if (
                auditedAbility.cannot(
                    'create',
                    subject('Space', {
                        organizationUuid: project.organizationUuid,
                        projectUuid,
                        metadata: { spaceName: desiredSpace.spaceName },
                    }),
                )
            ) {
                throw new ForbiddenError(
                    `You don't have permission to create space "${desiredSpace.slug}"`,
                );
            }
            await assertHumanOnlyMutation(humanOnlyMutationContext);
        }

        const parentPath = path.includes('.')
            ? path.slice(0, path.lastIndexOf('.'))
            : null;
        let parentSpace = null;
        if (parentPath !== null) {
            let parentMatches = await this.spaceModel.findByProjectAndPath(
                projectUuid,
                parentPath,
            );
            if (
                parentMatches.length === 0 &&
                desiredSpace.access === undefined &&
                !existingSpace
            ) {
                const parentSlug =
                    getContentAsCodePathFromLtreePath(parentPath);
                const parentPathSegment = parentPath.slice(
                    parentPath.lastIndexOf('.') + 1,
                );
                await this.upsertSpace(
                    account,
                    projectUuid,
                    {
                        contentType: ContentAsCodeType.SPACE,
                        spaceName: friendlyName(parentPathSegment),
                        slug: parentSlug,
                    },
                    options,
                );
                parentMatches = await this.spaceModel.findByProjectAndPath(
                    projectUuid,
                    parentPath,
                );
            }
            if (
                parentMatches.some(
                    ({ isDefaultUserSpace }) => isDefaultUserSpace,
                )
            ) {
                throw new ParameterError(
                    `Generated personal space "${getContentAsCodePathFromLtreePath(
                        parentPath,
                    )}" cannot be used as an as-code parent`,
                );
            }
            if (parentMatches.length !== 1) {
                throw new ParameterError(
                    parentMatches.length === 0
                        ? `Parent space "${getContentAsCodePathFromLtreePath(
                              parentPath,
                          )}" must exist before "${desiredSpace.slug}"`
                        : `Multiple spaces use parent hierarchy path "${getContentAsCodePathFromLtreePath(
                              parentPath,
                          )}"`,
                );
            }
            [parentSpace] = parentMatches;
        }
        const parentSpaceUuid = parentSpace?.uuid ?? null;
        if (
            existingSpace &&
            existingSpace.parentSpaceUuid !== parentSpaceUuid
        ) {
            throw new ParameterError(
                `Existing space "${desiredSpace.slug}" has an inconsistent parent`,
            );
        }

        const metadataChanged =
            !existingSpace || existingSpace.name !== desiredSpace.spaceName;
        if (
            existingSpace &&
            desiredSpace.access === undefined &&
            !metadataChanged
        ) {
            if (
                !(await this.spacePermissionService.can(
                    'view',
                    user,
                    existingSpace.uuid,
                ))
            ) {
                throw new ForbiddenError(
                    `You don't have permission to view space "${desiredSpace.slug}"`,
                );
            }
            return { action: SpaceAsCodeAction.NO_CHANGES };
        }

        if (existingSpace) {
            if (
                !(await this.spacePermissionService.can(
                    'manage',
                    user,
                    existingSpace.uuid,
                ))
            ) {
                throw new ForbiddenError(
                    `You don't have permission to manage space "${desiredSpace.slug}"`,
                );
            }
        } else if (
            parentSpaceUuid !== null &&
            !(await this.spacePermissionService.can(
                'manage',
                user,
                parentSpaceUuid,
            ))
        ) {
            throw new ForbiddenError(
                `You don't have permission to create a child of space "${getContentAsCodePathFromLtreePath(
                    parentPath!,
                )}"`,
            );
        }

        const rawAccess = existingSpace
            ? ((
                  await this.spacePermissionService.getRawDirectAccess([
                      existingSpace.uuid,
                  ])
              )[existingSpace.uuid] ?? { users: [], groups: [] })
            : { users: [], groups: [] };
        const hasNonPortableDirectAccess =
            desiredSpace.access !== undefined && existingSpace !== undefined
                ? await this.hasNonPortableDirectSpaceAccess(
                      project.organizationUuid,
                      rawAccess,
                  )
                : false;
        const warnings =
            desiredSpace.access && hasNonPortableDirectAccess
                ? [
                      'Applying this access policy will remove direct service-account, internal-user, or unresolved user/group grants that cannot be represented as code',
                  ]
                : [];

        if (desiredSpace.access) {
            await this.resolveAsCodeAccessPrincipals(
                project.organizationUuid,
                desiredSpace.access,
            );
        }

        let accessChanged = desiredSpace.access !== undefined;
        if (
            existingSpace &&
            desiredSpace.access &&
            !hasNonPortableDirectAccess
        ) {
            const currentAccess = {
                inheritParentPermissions:
                    existingSpace.inheritParentPermissions,
                projectMemberAccessRole: existingSpace.projectMemberAccessRole,
                users: rawAccess.users
                    .map(({ email, role }) => ({
                        email: email!.toLowerCase(),
                        role,
                    }))
                    .sort((left, right) =>
                        left.email.localeCompare(right.email),
                    ),
                groups: rawAccess.groups
                    .map(({ name, role }) => ({ name: name!, role }))
                    .sort((left, right) => left.name.localeCompare(right.name)),
            };
            accessChanged = !isEqual(currentAccess, desiredSpace.access);
        }
        if (accessChanged) {
            await assertHumanOnlyMutation(humanOnlyMutationContext);
        }
        if (existingSpace && !metadataChanged && !accessChanged) {
            return { action: SpaceAsCodeAction.NO_CHANGES };
        }

        const omitUnchangedAccess =
            !accessChanged &&
            desiredSpace.access !== undefined &&
            (await getRestrictingAgentPolicy(humanOnlyMutationContext)) !==
                null;

        const applyInput = {
            projectUuid,
            userId: user.userId,
            actorUserUuid: user.userUuid,
            actorServiceAccountUuid:
                account.authentication.type === 'service-account'
                    ? account.authentication.serviceAccountUuid
                    : null,
            spaceUuid: existingSpace?.uuid ?? null,
            name: desiredSpace.spaceName,
            path,
            parentSpaceUuid,
            inheritParentPermissionsOnCreate:
                parentSpace?.inheritParentPermissions ??
                options.publicSpaceCreate === true,
            ...(desiredSpace.access === undefined && parentSpaceUuid !== null
                ? { copyParentAccessOnLegacyCreate: true }
                : {}),
            ...(desiredSpace.access && !omitUnchangedAccess
                ? { access: desiredSpace.access }
                : {}),
        };
        await this.spaceModel.applySpaceAsCode(applyInput, {
            beforeMutation: async (trx, { userAccess }) => {
                const reloadedUser =
                    await this.userModel.findSessionUserAndOrgByUuid(
                        user.userUuid,
                        project.organizationUuid,
                        { trx },
                    );
                // Service-account users are always inactive by design;
                // applySpaceAsCode rechecks the service_accounts row instead.
                if (
                    account.authentication.type !== 'service-account' &&
                    !reloadedUser.isActive
                ) {
                    throw new ForbiddenError(
                        'The authenticated user is no longer active',
                    );
                }
                const currentUser: SessionUser = {
                    ...reloadedUser,
                    requestContext: user.requestContext,
                    serviceAccount: user.serviceAccount,
                };
                const currentAbility = this.createAuditedAbility(currentUser);
                CoderService.checkContentAsCodeWriteAccess({
                    auditedAbility: currentAbility,
                    project,
                    slug: desiredSpace.slug,
                });

                if (
                    existingSpace &&
                    !(await this.spacePermissionService.can(
                        'manage',
                        currentUser,
                        existingSpace.uuid,
                        { trx },
                    ))
                ) {
                    throw new ForbiddenError(
                        `You don't have permission to manage space "${desiredSpace.slug}"`,
                    );
                }
                if (
                    !existingSpace &&
                    currentAbility.cannot(
                        'create',
                        subject('Space', {
                            organizationUuid: project.organizationUuid,
                            projectUuid,
                            metadata: {
                                spaceName: desiredSpace.spaceName,
                            },
                        }),
                    )
                ) {
                    throw new ForbiddenError(
                        `You don't have permission to create space "${desiredSpace.slug}"`,
                    );
                }
                if (
                    !existingSpace &&
                    parentSpaceUuid !== null &&
                    !(await this.spacePermissionService.can(
                        'manage',
                        currentUser,
                        parentSpaceUuid,
                        { trx },
                    ))
                ) {
                    throw new ForbiddenError(
                        `You don't have permission to create a child of space "${getContentAsCodePathFromLtreePath(
                            parentPath!,
                        )}"`,
                    );
                }
                if (applyInput.access) {
                    await this.assertSpaceUploaderRetainsManage({
                        user: currentUser,
                        auditedAbility: currentAbility,
                        project,
                        parentSpaceUuid,
                        access: applyInput.access,
                        trx,
                        resolvedUserAccess: userAccess,
                    });
                }
            },
        });

        return {
            action: existingSpace
                ? SpaceAsCodeAction.UPDATE
                : SpaceAsCodeAction.CREATE,
            ...(warnings.length > 0 ? { warnings } : {}),
        };
    }

    private static transformChart(
        chart: SavedChartDAO,
        spaceSummary: Pick<SpaceSummaryBase, 'uuid' | 'name' | 'path'>[],
        dashboardSlugs: Record<string, string>,
        verificationMap: Map<string, ContentVerificationInfo>,
    ): RuntimeChartAsCode {
        const contentSpace = spaceSummary.find(
            (space) => space.uuid === chart.spaceUuid,
        );
        if (!contentSpace) {
            throw new NotFoundError(`Space ${chart.spaceUuid} not found`);
        }

        const spaceSlug = getContentAsCodePathFromLtreePath(contentSpace.path);

        const additionalMetrics = chart.metricQuery.additionalMetrics?.map(
            ({ uuid: _uuid, ...metric }) => metric,
        );
        const dimensionOverrides =
            chart.metricQuery.dimensionOverrides &&
            Object.keys(chart.metricQuery.dimensionOverrides).length > 0
                ? chart.metricQuery.dimensionOverrides
                : undefined;

        return {
            name: chart.name,
            description: chart.description,
            tableName: chart.tableName,
            updatedAt: chart.updatedAt,
            metricQuery: {
                ...chart.metricQuery,
                additionalMetrics,
                dimensionOverrides,
            },
            chartConfig: chart.chartConfig,
            pivotConfig: chart.pivotConfig,
            ...(chart.merge ? { merge: chart.merge } : {}),
            dashboardSlug: chart.dashboardUuid
                ? dashboardSlugs[chart.dashboardUuid]
                : undefined,
            slug: chart.slug,
            tableConfig: chart.tableConfig,
            spaceSlug,
            version: currentVersion,
            contentType: ContentAsCodeType.CHART,
            downloadedAt: new Date(),
            parameters: chart.parameters,
            verified: verificationMap.has(chart.uuid) ? true : undefined,
            verification: verificationMap.get(chart.uuid) ?? null,
        };
    }

    private static transformSqlChart(
        sqlChart: {
            name: string;
            description: string | null;
            slug: string;
            sql: string;
            limit: number;
            config: SqlChartAsCode['config'];
            chartKind: SqlChartAsCode['chartKind'];
            lastUpdatedAt: Date;
        },
        spacePath: string,
    ): SqlChartAsCode {
        const spaceSlug = getContentAsCodePathFromLtreePath(spacePath);

        return {
            name: sqlChart.name,
            description: sqlChart.description,
            slug: sqlChart.slug,
            sql: sqlChart.sql,
            limit: sqlChart.limit,
            config: sqlChart.config,
            chartKind: sqlChart.chartKind,
            updatedAt: sqlChart.lastUpdatedAt,
            spaceSlug,
            version: currentVersion,
            contentType: ContentAsCodeType.SQL_CHART,
            downloadedAt: new Date(),
        };
    }

    static isUuid(id: string) {
        return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            id,
        );
    }

    static getTileSlugForTileUuid = getTileSlugForTileUuid;

    static getFiltersWithTileSlugs = getFiltersWithTileSlugs;

    static getFiltersWithTileUuids = getFiltersWithTileUuids;

    static getConfigWithDateZoomTileSlugs = getConfigWithDateZoomTileSlugs;

    static getConfigWithDateZoomTileUuids = getConfigWithDateZoomTileUuids;

    private static transformDashboard(
        dashboard: DashboardDAO,
        spaceSummary: Pick<SpaceSummaryBase, 'uuid' | 'name' | 'path'>[],
        verificationMap: Map<string, ContentVerificationInfo>,
        controlsEnabled = false,
        withFilterSlugs = false,
    ): DashboardAsCode {
        const contentSpace = spaceSummary.find(
            (space) => space.uuid === dashboard.spaceUuid,
        );
        if (!contentSpace) {
            throw new NotFoundError(`Space ${dashboard.spaceUuid} not found`);
        }

        const spaceSlug = getContentAsCodePathFromLtreePath(contentSpace.path);
        const sortedTabs = [...dashboard.tabs].sort(
            (left, right) => left.order - right.order,
        );
        const dashboardWithSortedTabs = {
            ...dashboard,
            tabs: sortedTabs,
        };

        const controlTileSlugs =
            dashboard.config?.parameterControls !== undefined
                ? getParameterControlTileSlugs(dashboard)
                : undefined;
        const controlledTileUuids = new Set(
            (dashboard.config?.parameterControls ?? []).flatMap((control) =>
                Object.values(control.parameters).flatMap((target) => {
                    if (target === 'all') return [];
                    return 'only' in target ? target.only : target.except;
                }),
            ),
        );
        const tilesWithoutUuids: DashboardTileAsCode[] = dashboard.tiles
            .filter(isNotComposerChartTile)
            .map((tile): DashboardTileAsCode => {
                const tabSlug = tile.tabUuid
                    ? getDashboardTabSlug(dashboardWithSortedTabs, tile.tabUuid)
                    : null;
                if (isAnyChartTile(tile)) {
                    if (tile.type === DashboardTileTypes.SAVED_CHART) {
                        const chartTile: DashboardChartTileAsCode = {
                            ...tile,
                            type: DashboardTileTypes.SAVED_CHART,
                            uuid: undefined,
                            tabUuid: undefined,
                            tabSlug,
                            tileSlug:
                                controlTileSlugs?.get(tile.uuid) ??
                                CoderService.getTileSlugForTileUuid(
                                    dashboard,
                                    tile.uuid,
                                ),
                            properties: {
                                title: tile.properties.title,
                                hideTitle: tile.properties.hideTitle,
                                chartSlug: tile.properties.chartSlug ?? null,
                                chartName:
                                    tile.properties.chartName ?? undefined,
                            },
                        };
                        return chartTile;
                    }

                    const sqlTile: DashboardSqlChartTileAsCode = {
                        ...tile,
                        type: DashboardTileTypes.SQL_CHART,
                        uuid: undefined,
                        tabUuid: undefined,
                        tabSlug,
                        tileSlug:
                            controlTileSlugs?.get(tile.uuid) ??
                            CoderService.getTileSlugForTileUuid(
                                dashboard,
                                tile.uuid,
                            ),
                        properties: {
                            title: tile.properties.title,
                            hideTitle: tile.properties.hideTitle,
                            chartSlug: tile.properties.chartSlug ?? null,
                            chartName: tile.properties.chartName,
                        },
                    };
                    return sqlTile;
                }

                if (tile.type === DashboardTileTypes.MARKDOWN) {
                    const markdownTile: DashboardMarkdownTileAsCode = {
                        ...tile,
                        type: DashboardTileTypes.MARKDOWN,
                        uuid: undefined,
                        tabUuid: undefined,
                        tabSlug,
                        tileSlug: controlledTileUuids.has(tile.uuid)
                            ? controlTileSlugs?.get(tile.uuid)
                            : undefined,
                        properties: {
                            title: tile.properties.title,
                            content: tile.properties.content,
                            hideFrame: tile.properties.hideFrame,
                        },
                    };
                    return markdownTile;
                }

                if (tile.type === DashboardTileTypes.DATA_APP) {
                    const dataAppTile: DashboardDataAppTileAsCode = {
                        ...tile,
                        type: DashboardTileTypes.DATA_APP,
                        uuid: undefined,
                        tabUuid: undefined,
                        tabSlug,
                        tileSlug:
                            controlTileSlugs?.get(tile.uuid) ??
                            CoderService.getTileSlugForTileUuid(
                                dashboard,
                                tile.uuid,
                            ),
                        properties: {
                            title: tile.properties.title,
                            hideTitle: tile.properties.hideTitle,
                            appSlug: tile.properties.appSlug ?? null,
                        },
                    };
                    return dataAppTile;
                }

                // Other non-chart tiles already match the as-code shape
                return {
                    ...tile,
                    tileSlug: controlledTileUuids.has(tile.uuid)
                        ? controlTileSlugs?.get(tile.uuid)
                        : undefined,
                    uuid: undefined,
                    tabUuid: undefined,
                    tabSlug,
                };
            });
        dashboard.tiles.filter(isDashboardComposerChartTile).forEach((tile) => {
            tilesWithoutUuids.push(
                toComposerChartTileAsCode(tile, {
                    tabSlug: tile.tabUuid
                        ? getDashboardTabSlug(
                              dashboardWithSortedTabs,
                              tile.tabUuid,
                          )
                        : null,
                    tileSlug:
                        controlTileSlugs?.get(tile.uuid) ??
                        CoderService.getTileSlugForTileUuid(
                            dashboard,
                            tile.uuid,
                        ),
                }),
            );
        });
        tilesWithoutUuids.sort(
            (left, right) =>
                left.y - right.y ||
                left.x - right.x ||
                (left.tabSlug ?? '').localeCompare(right.tabSlug ?? '') ||
                (left.tileSlug ?? '').localeCompare(right.tileSlug ?? '') ||
                left.type.localeCompare(right.type) ||
                JSON.stringify(left.properties).localeCompare(
                    JSON.stringify(right.properties),
                ),
        );

        const config = getConfigWithParameterControlTileSlugs(
            dashboard,
            CoderService.getConfigWithDateZoomTileSlugs(
                dashboard,
                controlTileSlugs,
            ),
        );
        // A stored empty order renders as none
        const storedOrder = config?.controlOrder?.length
            ? config.controlOrder
            : undefined;
        // The order appears only once stored; agents also get filter slugs so they can write one
        const orderedControls =
            controlsEnabled && (withFilterSlugs || storedOrder !== undefined)
                ? {
                      filters: {
                          dimensions: dashboard.filters.dimensions,
                          // Stored filters can predate the metric list
                          metrics: dashboard.filters.metrics ?? [],
                      },
                      parameterControls: config?.parameterControls ?? [],
                      sections: config?.controlSections ?? [],
                      dateZoomControls: config?.dateZoomConfig?.controls ?? [],
                  }
                : undefined;
        const dashboardAsCode: DashboardWithSectionIds = {
            name: dashboard.name,
            description: dashboard.description,
            updatedAt: dashboard.updatedAt,
            tiles: tilesWithoutUuids,

            filters: CoderService.getFiltersWithTileSlugs(
                dashboard,
                controlTileSlugs,
                orderedControls ? getFilterSlugsAsCode(orderedControls) : null,
            ),
            tabs: sortedTabs.map(({ uuid, name, order, hidden }) => ({
                slug: getDashboardTabSlug(dashboardWithSortedTabs, uuid),
                name,
                order,
                hidden,
            })),
            slug: dashboard.slug,
            ...(config && {
                config: {
                    ...withoutStoredOnlyKeys(config),
                    ...(config?.parameterControls !== undefined && {
                        parameterControls: getParameterControlsWithSlugs(
                            config.parameterControls,
                        ),
                    }),
                    // Zoom slugs appear under the same condition as filter slugs
                    ...(orderedControls &&
                        config.dateZoomConfig && {
                            dateZoomConfig: getDateZoomConfigWithSlugs(
                                config.dateZoomConfig,
                            ),
                        }),
                    ...(orderedControls &&
                        storedOrder !== undefined && {
                            controlOrder: getControlOrderAsCode({
                                ...orderedControls,
                                controlOrder: storedOrder,
                            }),
                        }),
                },
            }),
            ...(dashboard.parameters
                ? { parameters: dashboard.parameters }
                : {}),

            spaceSlug,
            version: currentVersion,
            contentType: ContentAsCodeType.DASHBOARD,
            downloadedAt: new Date(),
            ownerEmail: dashboard.owner?.email ?? undefined,
            verified: verificationMap.has(dashboard.uuid) ? true : undefined,
            verification: verificationMap.get(dashboard.uuid) ?? null,
        };

        return getDashboardWithSectionSlugs(dashboardAsCode);
    }

    private static convertTabsWithSlugsToUuids(
        tabs: DashboardAsCode['tabs'],
        existingTabs: DashboardDAO['tabs'] = [],
    ): {
        tabs: DashboardDAO['tabs'];
        tabUuidsBySlug: Map<string, string>;
    } {
        const sortedExistingTabs = [...existingTabs].sort(
            (left, right) => left.order - right.order,
        );
        const existingDashboard = { tabs: sortedExistingTabs };
        const existingTabUuidsBySlug = new Map(
            sortedExistingTabs.map((tab) => [
                getDashboardTabSlug(existingDashboard, tab.uuid),
                tab.uuid,
            ]),
        );
        const tabUuidsBySlug = new Map<string, string>();

        const tabsWithUuids = tabs.map(({ slug, uuid, ...tab }) => {
            if (slug && tabUuidsBySlug.has(slug)) {
                throw new ParameterError(
                    `Dashboard tab slug "${slug}" is duplicated`,
                );
            }

            const resolvedUuid =
                (slug ? existingTabUuidsBySlug.get(slug) : undefined) ??
                uuid ??
                uuidv4();

            if (slug) {
                tabUuidsBySlug.set(slug, resolvedUuid);
            }

            return {
                ...tab,
                uuid: resolvedUuid,
            };
        });

        return { tabs: tabsWithUuids, tabUuidsBySlug };
    }

    async convertTileWithSlugsToUuids(
        projectUuid: string,
        tilesAsCode: DashboardTileAsCode[],
        tabUuidsBySlug: ReadonlyMap<string, string> = new Map(),
    ): Promise<{ tiles: DashboardTileWithSlug[]; warnings: string[] }> {
        const tiles = CoderService.withoutTileChartQuery(tilesAsCode);
        const chartSlugs: string[] = tiles.reduce<string[]>((acc, tile) => {
            if (!isAnyChartTile(tile) || tile.properties.chartSlug == null) {
                return acc;
            }

            return [...acc, tile.properties.chartSlug];
        }, []);

        const appTiles = tiles.filter(
            (tile): tile is DashboardDataAppTileAsCode =>
                tile.type === DashboardTileTypes.DATA_APP,
        );
        const appSlugs = appTiles.reduce<string[]>((acc, tile) => {
            const { appSlug } = tile.properties;
            return appSlug ? [...acc, appSlug] : acc;
        }, []);
        // Pre-slug YAML carries appUuid instead of appSlug; resolve those too
        // so legacy content-as-code files keep working.
        const legacyAppUuids = appTiles.reduce<string[]>((acc, tile) => {
            const { appSlug, appUuid } = tile.properties;
            return !appSlug && appUuid ? [...acc, appUuid] : acc;
        }, []);
        const [slugRows, legacyRows] =
            appTiles.length > 0
                ? await Promise.all([
                      this.appModel.findAppsBySlugs(projectUuid, appSlugs),
                      this.appModel.findAppsByUuids(
                          projectUuid,
                          legacyAppUuids,
                      ),
                  ])
                : [[], []];
        const appRows = [...slugRows, ...legacyRows];
        const appUuidBySlug = new Map(
            appRows.map((row) => [row.slug, row.app_id]),
        );
        const knownAppUuids = new Set(appRows.map((row) => row.app_id));
        const warnings: string[] = [];

        const withResolvedTileUuid = (
            tile: DashboardTileAsCode,
            chartInfo?: { uuid: string; isSql: boolean },
        ): DashboardTileWithSlug | null => {
            const { tabSlug, ...tileWithoutTabSlug } = tile;
            let { tabUuid } = tile;
            if (tabSlug === null) {
                tabUuid = null;
            } else if (tabSlug !== undefined) {
                tabUuid = tabUuidsBySlug.get(tabSlug);
            }
            if (tabSlug && !tabUuid) {
                throw new NotFoundError(
                    `Dashboard tab "${tabSlug}" referenced by tile was not found`,
                );
            }

            if (tile.type === DashboardTileTypes.DATA_APP) {
                const { appSlug, appUuid: legacyAppUuid } = tile.properties;
                // Pre-slug YAML carries appUuid; accept it only when the app
                // actually lives in this project.
                let resolvedAppUuid: string | undefined;
                if (appSlug) {
                    resolvedAppUuid = appUuidBySlug.get(appSlug);
                } else if (legacyAppUuid && knownAppUuids.has(legacyAppUuid)) {
                    resolvedAppUuid = legacyAppUuid;
                }
                if (!resolvedAppUuid) {
                    warnings.push(
                        appSlug || legacyAppUuid
                            ? `Data app "${
                                  appSlug ?? legacyAppUuid
                              }" was not found in this project — tile skipped. Upload the app first, then re-upload the dashboard.`
                            : `Data app tile "${tile.properties.title}" has no app reference to resolve — tile skipped.`,
                    );
                    return null;
                }
                return {
                    ...tileWithoutTabSlug,
                    tabUuid,
                    uuid: tile.uuid ?? uuidv4(),
                    properties: {
                        ...tile.properties,
                        appUuid: resolvedAppUuid,
                    },
                } as DashboardTileWithSlug;
            }

            if (!isAnyChartTile(tile)) {
                return {
                    ...tileWithoutTabSlug,
                    tabUuid,
                    uuid: tile.uuid ?? uuidv4(),
                } as DashboardTileWithSlug;
            }

            if (tile.properties.chartSlug != null && chartInfo === undefined) {
                warnings.push(
                    `Chart "${tile.properties.chartSlug}" was not found in this project — the tile was saved without a chart. Upload the chart first, then re-upload the dashboard.`,
                );
            }

            const isSqlChart =
                chartInfo?.isSql ?? tile.type === DashboardTileTypes.SQL_CHART;

            if (isSqlChart) {
                return {
                    ...tileWithoutTabSlug,
                    tabUuid,
                    uuid: tile.uuid ?? uuidv4(),
                    type: DashboardTileTypes.SQL_CHART,
                    properties: {
                        ...tile.properties,
                        chartSlug: tile.properties.chartSlug ?? null,
                        savedSqlUuid: chartInfo?.uuid ?? null,
                    },
                } as DashboardTileWithSlug;
            }

            return {
                ...tileWithoutTabSlug,
                tabUuid,
                uuid: tile.uuid ?? uuidv4(),
                type: DashboardTileTypes.SAVED_CHART,
                properties: {
                    ...tile.properties,
                    chartSlug: tile.properties.chartSlug ?? null,
                    savedChartUuid: chartInfo?.uuid ?? null,
                },
            } as DashboardTileWithSlug;
        };

        if (chartSlugs.length === 0) {
            return {
                tiles: tiles
                    .map((tile) => withResolvedTileUuid(tile))
                    .filter(
                        (tile): tile is DashboardTileWithSlug => tile !== null,
                    ),
                warnings,
            };
        }

        // Query both regular charts and SQL charts in parallel
        const [charts, sqlChartRows] = await Promise.all([
            this.savedChartModel.find({
                slugs: chartSlugs,
                projectUuid,
                excludeChartsSavedInDashboard: false,
                includeOrphanChartsWithinDashboard: true,
            }),
            this.savedSqlModel.find({
                slugs: chartSlugs,
                projectUuid,
            }),
        ]);
        const chartAliasMappings =
            await this.savedChartModel.getSlugAliasMappingsForUuids(
                projectUuid,
                charts.map((chart) => chart.uuid),
            );

        // Create a unified map of slug -> { uuid, isSql } for both chart types
        const chartSlugToInfo = new Map<
            string,
            { uuid: string; isSql: boolean }
        >();
        charts.forEach((chart) =>
            chartSlugToInfo.set(chart.slug, { uuid: chart.uuid, isSql: false }),
        );
        chartAliasMappings.forEach(({ slug, savedChartUuid }) =>
            chartSlugToInfo.set(slug, {
                uuid: savedChartUuid,
                isSql: false,
            }),
        );
        sqlChartRows.forEach((row) =>
            chartSlugToInfo.set(row.slug, {
                uuid: row.saved_sql_uuid,
                isSql: true,
            }),
        );

        return {
            tiles: tiles
                .map((tile) => {
                    if (isAnyChartTile(tile)) {
                        const { chartSlug } = tile.properties;
                        if (chartSlug == null) {
                            return withResolvedTileUuid(tile);
                        }
                        const chartInfo = chartSlugToInfo.get(chartSlug);
                        return withResolvedTileUuid(tile, chartInfo);
                    }

                    return withResolvedTileUuid(tile);
                })
                .filter((tile): tile is DashboardTileWithSlug => tile !== null),
            warnings,
        };
    }

    /*
    Dashboard or chart ids can be uuids or slugs
     We need to convert uuids to slugs before making the query
    */
    async convertIdsToSlugs(
        type: 'dashboard' | 'chart',
        ids: string[] | undefined,
    ) {
        if (!ids) return ids; // return [] or undefined

        const uuids = ids?.filter((id) => CoderService.isUuid(id));
        let uuidsToSlugs: string[] = [];

        if (uuids.length > 0) {
            if (type === 'dashboard') {
                const dashboardSlugs =
                    await this.dashboardModel.getSlugsForUuids(uuids);
                uuidsToSlugs = Object.values(dashboardSlugs);
            } else if (type === 'chart') {
                uuidsToSlugs =
                    await this.savedChartModel.getSlugsForUuids(uuids);
            }
        }
        const slugs = ids?.filter((id) => !CoderService.isUuid(id)) ?? [];

        return [...uuidsToSlugs, ...slugs];
    }

    static getMissingIds(
        ids: string[] | undefined,
        items: Pick<SavedChartDAO | DashboardDAO, 'slug' | 'uuid'>[],
        aliases: string[] = [],
    ) {
        const aliasSet = new Set(aliases);
        return ids
            ? ids.reduce<string[]>((acc, id) => {
                  const exists = items.some(
                      (item) => id === item.uuid || id === item.slug,
                  );
                  if (!exists && !aliasSet.has(id)) {
                      acc.push(id);
                  }
                  return acc;
              }, [])
            : [];
    }

    private async filterPrivateContent<
        T extends
            | DashboardDAO
            | SavedChartDAO
            | (ChartSummary & { updatedAt: Date })
            | Pick<
                  DashboardDAO,
                  'uuid' | 'name' | 'spaceUuid' | 'description' | 'slug'
              >,
    >(
        user: SessionUser,
        project: Project,
        content: T[],
        spaces: SpaceSummaryBase[],
    ): Promise<T[]> {
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.can(
                'manage',
                subject('Project', {
                    projectUuid: project.projectUuid,
                    organizationUuid: project.organizationUuid,
                }),
            )
        ) {
            // User is an admin, return all content
            return content;
        }

        const spaceUuids = spaces.map((s) => s.uuid);

        const accessibleSpaceUuids =
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                user,
                spaceUuids,
            );

        const accessibleSet = new Set(accessibleSpaceUuids);
        return content.filter((c) => accessibleSet.has(c.spaceUuid));
    }

    /*
    @param dashboardIds: Dashboard ids can be uuids or slugs, if undefined return all dashboards, if [] we return no dashboards
    @returns: DashboardAsCode[]
    */
    async getDashboardsForExport(
        user: SessionUser,
        projectUuid: string,
        dashboardIds: string[] | undefined,
        offset?: number,
        languageMap?: boolean,
    ): Promise<ApiDashboardAsCodeListResponse['results']> {
        await this.assertCanDownloadContentAsCode(
            user,
            projectUuid,
            'You are not allowed to download dashboards',
        );
        return this.findDashboardsAsCode(
            user,
            projectUuid,
            dashboardIds,
            offset,
            languageMap,
            { includeAccess: true },
        );
    }

    // Single-item read for AI/MCP read_content: no export gate; callers
    // enforce per-item view access and private-space filtering still applies.
    async getDashboardsForRead(
        user: SessionUser,
        projectUuid: string,
        slugs: string[],
    ): Promise<ApiDashboardAsCodeListResponse['results']> {
        const results = await this.findDashboardsAsCode(
            user,
            projectUuid,
            slugs,
            undefined,
            undefined,
            { withFilterSlugs: true },
        );
        const chartSlugs = [
            ...new Set(
                results.dashboards.flatMap((dashboard) =>
                    dashboard.tiles.flatMap((tile) =>
                        tile.type === DashboardTileTypes.SAVED_CHART &&
                        tile.properties.chartSlug !== null
                            ? [tile.properties.chartSlug]
                            : [],
                    ),
                ),
            ),
        ];
        const chartQueriesBySlug =
            await this.savedChartModel.getLatestVersionQueriesBySlugs(
                projectUuid,
                chartSlugs,
            );
        return {
            ...results,
            dashboards: results.dashboards.map((dashboard) =>
                CoderService.withTileChartQueries(
                    dashboard,
                    chartQueriesBySlug,
                ),
            ),
        };
    }

    static withTileChartQueries(
        dashboard: DashboardAsCode,
        chartQueriesBySlug: Record<string, DashboardTileChartQuery>,
    ): DashboardAsCode {
        return {
            ...dashboard,
            tiles: dashboard.tiles.map((tile) => {
                if (tile.type !== DashboardTileTypes.SAVED_CHART) {
                    return tile;
                }
                const { chartSlug } = tile.properties;
                const chartQuery =
                    chartSlug === null
                        ? null
                        : (chartQueriesBySlug[chartSlug] ?? null);
                return {
                    ...tile,
                    properties: { ...tile.properties, chartQuery },
                };
            }),
        };
    }

    /** The upload schema accepts chartQuery so AI patches round-trip, but it is derived data that must not be stored. */
    static withoutTileChartQuery(
        tiles: DashboardTileAsCode[],
    ): DashboardTileAsCode[] {
        return tiles.map((tile) => {
            if (tile.type !== DashboardTileTypes.SAVED_CHART) {
                return tile;
            }
            const { chartQuery, ...properties } = tile.properties;
            return { ...tile, properties };
        });
    }

    private async assertCanDownloadContentAsCode(
        user: SessionUser,
        projectUuid: string,
        forbiddenMessage: string,
    ): Promise<void> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('ContentAsCode', {
                    projectUuid,
                    organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError(forbiddenMessage);
        }
    }

    private async findDashboardsAsCode(
        user: SessionUser,
        projectUuid: string,
        dashboardIds: string[] | undefined,
        offset?: number,
        languageMap?: boolean,
        // Access blocks are export-only: the AI/MCP read path enforces
        // per-item view access, which is not enough to see who a resource
        // is shared with.
        {
            includeAccess = false,
            withFilterSlugs = false,
        }: { includeAccess?: boolean; withFilterSlugs?: boolean } = {},
    ): Promise<ApiDashboardAsCodeListResponse['results']> {
        const project = await this.projectModel.get(projectUuid);
        if (!project) {
            throw new NotFoundError(`Project ${projectUuid} not found`);
        }

        const slugs = await this.convertIdsToSlugs('dashboard', dashboardIds);

        if (slugs?.length === 0) {
            this.logger.warn(
                `No dashboards to download for project ${projectUuid} with ids ${dashboardIds?.join(
                    ', ',
                )}`,
            );
            return {
                dashboards: [],
                languageMap: undefined,
                missingIds: dashboardIds || [],
                spaces: [],
                total: 0,
                offset: 0,
            };
        }

        const dashboardSummaries = await this.dashboardModel.find({
            projectUuid,
            slugs,
        });
        const spaceUuids = dashboardSummaries.map((chart) => chart.spaceUuid);
        // get all spaces to map  spaceSlug
        const spaces = await this.spaceModel.find({ spaceUuids });

        const dashboardSummariesWithAccess = await this.filterPrivateContent(
            user,
            project,
            dashboardSummaries,
            spaces,
        );
        const {
            page: limitedDashboardSummaries,
            total: dashboardsTotal,
            offset: newOffset,
        } = paginateAsCode({
            items: dashboardSummariesWithAccess,
            offset,
            pageSize: this.lightdashConfig.contentAsCode.maxDownloads,
        });

        const dashboardPromises = limitedDashboardSummaries.map((dash) =>
            this.dashboardModel.getByIdOrSlug(dash.uuid),
        );
        const dashboards = await Promise.all(dashboardPromises);

        const aliases = await this.dashboardModel.getSlugAliasesForUuids(
            dashboards.map((dashboard) => dashboard.uuid),
        );
        const missingIds = CoderService.getMissingIds(
            dashboardIds,
            dashboards,
            aliases,
        );
        if (missingIds.length > 0) {
            this.logger.warn(
                `Missing filtered dashboards for project ${projectUuid} with ids ${missingIds.join(
                    ', ',
                )}`,
            );
        }

        const dashboardsWithAccess = await this.filterPrivateContent(
            user,
            project,
            dashboards,
            spaces,
        );

        const dashboardUuidsForVerification = dashboardsWithAccess.map(
            (d) => d.uuid,
        );
        const dashboardVerificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.DASHBOARD,
                dashboardUuidsForVerification,
            );

        const controlsEnabled =
            dashboardsWithAccess.length > 0 &&
            (withFilterSlugs ||
                dashboardsWithAccess.some(
                    (dashboard) =>
                        dashboard.config?.parameterControls !== undefined ||
                        dashboard.config?.controlSections !== undefined ||
                        dashboard.config?.controlOrder !== undefined,
                ))
                ? await this.dashboardService.areDashboardControlsEnabled(
                      user,
                      project.organizationUuid,
                  )
                : false;
        const transformedDashboards = dashboardsWithAccess.map((dashboard) => {
            if (controlsEnabled || !dashboard.config) {
                return CoderService.transformDashboard(
                    dashboard,
                    spaces,
                    dashboardVerificationMap,
                    controlsEnabled,
                    withFilterSlugs,
                );
            }
            const { parameterControls: _ignored, ...config } = dashboard.config;
            return CoderService.transformDashboard(
                { ...dashboard, config },
                spaces,
                dashboardVerificationMap,
                controlsEnabled,
                withFilterSlugs,
            );
        });

        const dashboardAccessByUuid = includeAccess
            ? await this.getPortableDirectAccessByUuid(
                  user,
                  project.organizationUuid,
                  DirectAccessResourceType.DASHBOARD,
                  dashboardsWithAccess.map((dashboard) => dashboard.uuid),
              )
            : new Map<string, ContentAsCodeDirectAccess>();
        const dashboardsWithPolicies = transformedDashboards.map(
            (dashboard, index) => {
                const access = dashboardAccessByUuid.get(
                    dashboardsWithAccess[index].uuid,
                );
                return access === undefined
                    ? dashboard
                    : { ...dashboard, access };
            },
        );

        return {
            dashboards: dashboardsWithPolicies,
            languageMap: languageMap
                ? dashboardsWithPolicies.map((dashboard) => {
                      try {
                          return new DashboardAsCodeInternalization().getLanguageMap(
                              dashboard,
                          );
                      } catch (e: unknown) {
                          this.logger.error(
                              `Error getting language map for dashboard ${dashboard.slug}`,
                              e,
                          );
                          return undefined;
                      }
                  })
                : undefined,
            missingIds,
            spaces: CoderService.transformSpaces(
                spaces.filter((s) =>
                    dashboardsWithAccess.some((d) => d.spaceUuid === s.uuid),
                ),
            ),
            total: dashboardsTotal,
            offset: newOffset,
        };
    }

    /**
     * Swap each DATA_APP_VIZ chart's binding to its viz's portable slug —
     * the uuid is dropped from the file entirely. A viz whose slug can't be
     * resolved (deleted since) keeps the uuid so the file still round-trips
     * within its source project.
     */
    private static withDataAppVizSlugs(
        charts: RuntimeChartAsCode[],
        dataAppVizSlugByUuid: ReadonlyMap<string, string>,
    ): ChartAsCode[] {
        return charts.map((chart) => {
            if (
                chart.chartConfig.type !== ChartType.DATA_APP_VIZ ||
                chart.chartConfig.config === undefined
            ) {
                return chart;
            }
            const { dataAppVizUuid, ...portableConfig } =
                chart.chartConfig.config;
            const dataAppVizSlug =
                dataAppVizUuid !== undefined
                    ? dataAppVizSlugByUuid.get(dataAppVizUuid)
                    : undefined;
            if (dataAppVizSlug === undefined) return chart;
            return {
                ...chart,
                chartConfig: {
                    ...chart.chartConfig,
                    config: { ...portableConfig, dataAppVizSlug },
                },
            };
        });
    }

    /**
     * Convert a chart YAML's viz binding to the runtime shape; see
     * resolveDataAppVizBinding.
     */
    private async resolveDataAppVizBinding(
        projectUuid: string,
        chartConfig: ChartAsCodeConfig,
    ): Promise<ChartConfig> {
        const resolved = await resolveDataAppVizBinding({
            appModel: this.appModel,
            logger: this.logger,
            projectUuid,
            chartConfig,
            source: 'contentAsCode',
        });
        return resolved.chartConfig;
    }

    async getChartsForExport(
        user: SessionUser,
        projectUuid: string,
        chartIds?: string[],
        offset?: number,
        languageMap?: boolean,
    ): Promise<ApiChartAsCodeListResponse['results']> {
        await this.assertCanDownloadContentAsCode(
            user,
            projectUuid,
            'You are not allowed to download charts',
        );
        return this.findChartsAsCode(
            user,
            projectUuid,
            chartIds,
            offset,
            languageMap,
            { includeAccess: true },
        );
    }

    // Single-item read for AI/MCP read_content: no export gate; callers
    // enforce per-item view access and private-space filtering still applies.
    async getChartsForRead(
        user: SessionUser,
        projectUuid: string,
        slugs: string[],
    ): Promise<ApiChartAsCodeListResponse['results']> {
        return this.findChartsAsCode(user, projectUuid, slugs);
    }

    private async findChartsAsCode(
        user: SessionUser,
        projectUuid: string,
        chartIds?: string[],
        offset?: number,
        languageMap?: boolean,
        // Access blocks are export-only: the AI/MCP read path enforces
        // per-item view access, which is not enough to see who a resource
        // is shared with.
        { includeAccess = false }: { includeAccess?: boolean } = {},
    ): Promise<ApiChartAsCodeListResponse['results']> {
        const project = await this.projectModel.get(projectUuid);
        if (!project) {
            throw new NotFoundError(`Project ${projectUuid} not found`);
        }

        const slugs = await this.convertIdsToSlugs('chart', chartIds);
        if (slugs?.length === 0) {
            this.logger.warn(
                `No charts to download for project ${projectUuid} with ids ${chartIds?.join(
                    ', ',
                )}`,
            );
            return {
                charts: [],
                languageMap: undefined,
                missingIds: chartIds || [],
                spaces: [],
                total: 0,
                offset: 0,
            };
        }

        const chartSummaries = await this.savedChartModel.find({
            projectUuid,
            slugs,
            excludeChartsSavedInDashboard: false,
            includeOrphanChartsWithinDashboard: true,
        });
        const spaceUuids = chartSummaries.map((chart) => chart.spaceUuid);
        // get all spaces to map  spaceSlug
        const spaces = await this.spaceModel.find({ spaceUuids });
        const chartsSummariesWithAccess = await this.filterPrivateContent(
            user,
            project,
            chartSummaries,
            spaces,
        );
        const {
            page: limitedChartSummaries,
            total: chartsTotal,
            offset: newOffset,
        } = paginateAsCode({
            items: chartsSummariesWithAccess,
            offset,
            pageSize: this.lightdashConfig.contentAsCode.maxDownloads,
        });

        const chartPromises = limitedChartSummaries.map((chart) =>
            this.savedChartModel.get(chart.uuid),
        );
        const charts = await Promise.all(chartPromises);

        // get all spaces to map  dashboardSlug
        const dashboardUuids = charts.reduce<string[]>((acc, chart) => {
            if (chart.dashboardUuid) {
                acc.push(chart.dashboardUuid);
            }
            return acc;
        }, []);
        const dashboards =
            await this.dashboardModel.getSlugsForUuids(dashboardUuids);

        const chartUuids = charts.map((chart) => chart.uuid);
        const [chartVerificationMap, chartAliases] = await Promise.all([
            this.contentVerificationModel.getByContentUuids(
                ContentType.CHART,
                chartUuids,
            ),
            this.savedChartModel.getSlugAliasesForUuids(chartUuids),
        ]);

        // Charts on a custom chart type reference it by uuid at runtime;
        // stamp the viz's project-scoped slug into the YAML so the binding
        // stays portable across projects.
        const dataAppVizUuids = charts.reduce<string[]>((acc, chart) => {
            if (
                chart.chartConfig.type === ChartType.DATA_APP_VIZ &&
                chart.chartConfig.config?.dataAppVizUuid
            ) {
                acc.push(chart.chartConfig.config.dataAppVizUuid);
            }
            return acc;
        }, []);
        const dataAppVizRows = await this.appModel.findAppsByUuids(
            projectUuid,
            [...new Set(dataAppVizUuids)],
            { dataAppVizsFilter: 'only' },
        );
        const dataAppVizSlugByUuid = new Map(
            dataAppVizRows.map((row) => [row.app_id, row.slug]),
        );

        const transformedCharts = CoderService.withDataAppVizSlugs(
            charts.map((chart) =>
                CoderService.transformChart(
                    chart,
                    spaces,
                    dashboards,
                    chartVerificationMap,
                ),
            ),
            dataAppVizSlugByUuid,
        );

        // Dashboard-owned chart definitions are not grantable, so only
        // independently saved charts can carry an access block.
        const chartAccessByUuid = includeAccess
            ? await this.getPortableDirectAccessByUuid(
                  user,
                  project.organizationUuid,
                  DirectAccessResourceType.CHART,
                  charts.flatMap((chart) =>
                      chart.dashboardUuid ? [] : [chart.uuid],
                  ),
              )
            : new Map<string, ContentAsCodeDirectAccess>();
        const chartsWithPolicies = transformedCharts.map((chart, index) => {
            const access = chartAccessByUuid.get(charts[index].uuid);
            return access === undefined ? chart : { ...chart, access };
        });

        const missingIds = CoderService.getMissingIds(
            chartIds,
            charts,
            chartAliases,
        );

        return {
            charts: chartsWithPolicies,
            languageMap: languageMap
                ? chartsWithPolicies.map((chart) => {
                      try {
                          return new ChartAsCodeInternalization().getLanguageMap(
                              chart,
                          );
                      } catch (e: unknown) {
                          this.logger.error(
                              `Error getting language map for chart ${chart.slug}`,
                              e,
                          );
                          return undefined;
                      }
                  })
                : undefined,
            missingIds,
            spaces: CoderService.transformSpaces(
                spaces.filter((s) =>
                    limitedChartSummaries.some((c) => c.spaceUuid === s.uuid),
                ),
            ),
            total: chartsTotal,
            offset: newOffset,
        };
    }

    async getCurrentContentVersionBySlug(
        user: SessionUser,
        projectUuid: string,
        type: 'dashboard' | 'chart' | 'sql_chart' | 'composer_chart',
        slug: string,
    ): Promise<{ contentUuid: string; versionUuid: string | null }> {
        const { name: projectName, organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName, type, slug },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        switch (type) {
            case 'dashboard': {
                const [dashboard] = await this.dashboardModel.find({
                    projectUuid,
                    slugs: [slug],
                });
                if (!dashboard) {
                    throw new NotFoundError(
                        `Dashboard with slug "${slug}" not found`,
                    );
                }

                const currentDashboard =
                    await this.dashboardModel.getByIdOrSlug(dashboard.uuid);
                return {
                    contentUuid: dashboard.uuid,
                    versionUuid: currentDashboard.versionUuid,
                };
            }
            case 'chart': {
                const [chart] = await this.savedChartModel.find({
                    projectUuid,
                    slugs: [slug],
                    excludeChartsSavedInDashboard: false,
                    includeOrphanChartsWithinDashboard: true,
                });
                if (!chart) {
                    throw new NotFoundError(
                        `Chart with slug "${slug}" not found`,
                    );
                }

                const version =
                    await this.savedChartModel.getLatestVersionSummary(
                        chart.uuid,
                    );
                return {
                    contentUuid: chart.uuid,
                    versionUuid: version?.versionUuid ?? null,
                };
            }
            case 'sql_chart': {
                const [sqlChart] = await this.savedSqlModel.find({
                    projectUuid,
                    slugs: [slug],
                });
                if (!sqlChart) {
                    throw new NotFoundError(
                        `SQL chart with slug "${slug}" not found`,
                    );
                }
                return {
                    contentUuid: sqlChart.saved_sql_uuid,
                    versionUuid: sqlChart.saved_sql_version_uuid,
                };
            }
            case 'composer_chart': {
                const identity =
                    await this.composerChartModel.findIdentityBySlug(
                        projectUuid,
                        slug,
                    );
                if (!identity || identity.deleted) {
                    throw new NotFoundError(
                        `Composer chart with slug "${slug}" not found`,
                    );
                }
                const { versionUuid } = await this.composerChartModel.get(
                    identity.uuid,
                );
                return { contentUuid: identity.uuid, versionUuid };
            }
            default:
                return assertUnreachable(type, 'Invalid content type');
        }
    }

    async getSqlCharts(
        user: SessionUser,
        projectUuid: string,
        chartIds?: string[],
        offset?: number,
    ): Promise<SqlChartsAsCodeResult> {
        const project = await this.projectModel.get(projectUuid);
        if (!project) {
            throw new NotFoundError(`Project ${projectUuid} not found`);
        }

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('ContentAsCode', {
                    projectUuid: project.projectUuid,
                    organizationUuid: project.organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'You are not allowed to download SQL charts',
            );
        }

        return this.findSqlChartsAsCode(user, project, chartIds, offset, {
            includeAccess: true,
        });
    }

    // Slug-list read for AI/MCP read_content: no export gate; private-space
    // filtering still applies and access blocks are left out.
    async getSqlChartsForRead(
        user: SessionUser,
        projectUuid: string,
        slugs: string[],
    ): Promise<SqlChartsAsCodeResult> {
        const project = await this.projectModel.get(projectUuid);
        if (!project) {
            throw new NotFoundError(`Project ${projectUuid} not found`);
        }
        return this.findSqlChartsAsCode(user, project, slugs, undefined, {
            includeAccess: false,
        });
    }

    private async findSqlChartsAsCode(
        user: SessionUser,
        project: Project,
        chartIds: string[] | undefined,
        offset: number | undefined,
        { includeAccess }: { includeAccess: boolean },
    ): Promise<SqlChartsAsCodeResult> {
        const { projectUuid } = project;

        // For SQL charts, we use slugs directly (no UUID to slug conversion needed)
        // since SQL charts are only identified by slug in the as-code workflow
        const slugs = chartIds;

        if (slugs?.length === 0) {
            return {
                sqlCharts: [],
                missingIds: chartIds || [],
                spaces: [],
                total: 0,
                offset: 0,
            };
        }

        const sqlChartRows = await this.savedSqlModel.find({
            projectUuid,
            slugs,
        });

        // Filter SQL charts by space access
        const sqlChartSpaceUuids = sqlChartRows.map((row) => row.space_uuid);
        const sqlChartSpaces = await this.spaceModel.find({
            spaceUuids: sqlChartSpaceUuids,
        });
        const sqlChartsWithAccess = await this.filterPrivateContent(
            user,
            project,
            sqlChartRows.map((row) => ({
                uuid: row.saved_sql_uuid,
                name: row.name,
                spaceUuid: row.space_uuid,
                description: row.description ?? undefined,
                slug: row.slug,
            })),
            sqlChartSpaces,
        );

        // Filter rows by access permissions first
        const sqlChartSlugsWithAccess = new Set(
            sqlChartsWithAccess.map((c) => c.slug),
        );
        const accessibleSqlChartRows = sqlChartRows.filter((row) =>
            sqlChartSlugsWithAccess.has(row.slug),
        );

        // Apply pagination to the filtered results
        const maxResults = this.lightdashConfig.contentAsCode.maxDownloads;
        const {
            page: paginatedSqlChartRows,
            total: sqlChartsTotal,
            offset: newOffset,
        } = paginateAsCode({
            items: accessibleSqlChartRows,
            offset,
            pageSize: maxResults,
        });

        const connections = await listContentConnections(this, projectUuid);
        const transformedSqlCharts = paginatedSqlChartRows.map((row) => {
            const sqlChart = CoderService.transformSqlChart(
                {
                    name: row.name,
                    description: row.description,
                    slug: row.slug,
                    sql: row.sql,
                    limit: row.limit,
                    config: row.config as SqlChartAsCode['config'],
                    chartKind: row.chart_kind,
                    lastUpdatedAt: row.last_version_updated_at,
                },
                row.path,
            );
            const connection = getContentConnectionName(
                connections,
                row.warehouse_connection_uuid,
            );
            return connection === undefined
                ? sqlChart
                : { ...sqlChart, connection };
        });

        // Access blocks only ride along on the export path. Dashboard-owned
        // SQL charts never reach this listing (the space join excludes them)
        // and are not grantable.
        const sqlChartAccessByUuid = includeAccess
            ? await this.getPortableDirectAccessByUuid(
                  user,
                  project.organizationUuid,
                  DirectAccessResourceType.SQL_CHART,
                  paginatedSqlChartRows.flatMap((row) =>
                      row.space_uuid ? [row.saved_sql_uuid] : [],
                  ),
              )
            : new Map<string, ContentAsCodeDirectAccess>();
        const sqlChartsWithPolicies = transformedSqlCharts.map(
            (sqlChart, index) => {
                const access = sqlChartAccessByUuid.get(
                    paginatedSqlChartRows[index].saved_sql_uuid,
                );
                return access === undefined
                    ? sqlChart
                    : { ...sqlChart, access };
            },
        );

        // Calculate missing IDs
        const foundSlugs = new Set(sqlChartRows.map((c) => c.slug));
        const missingIds = chartIds
            ? chartIds.filter((id) => !foundSlugs.has(id))
            : [];

        return {
            sqlCharts: sqlChartsWithPolicies,
            missingIds,
            spaces: CoderService.transformSpaces(
                sqlChartSpaces.filter((s) =>
                    paginatedSqlChartRows.some(
                        (row) => row.space_uuid === s.uuid,
                    ),
                ),
            ),
            total: sqlChartsTotal,
            offset: newOffset,
        };
    }

    private async getComposerChartsAsCode(
        projectUuid: string,
        charts: Array<
            ComposerChart & { dashboardSlug: string | null; spaceSlug: string }
        >,
    ): Promise<ComposerChartAsCode[]> {
        const dataAppVizUuids = charts.flatMap(({ chart }) =>
            chart.chartConfig.type === ChartType.DATA_APP_VIZ &&
            chart.chartConfig.config
                ? [chart.chartConfig.config.dataAppVizUuid]
                : [],
        );
        const dataAppVizRows =
            dataAppVizUuids.length > 0
                ? await this.appModel.findAppsByUuids(
                      projectUuid,
                      [...new Set(dataAppVizUuids)],
                      { dataAppVizsFilter: 'only' },
                  )
                : [];
        const dataAppVizSlugByUuid = new Map(
            dataAppVizRows.map((row) => [row.app_id, row.slug]),
        );
        return charts.map((chart) =>
            toComposerChartAsCode(chart, {
                dashboardSlug: chart.dashboardSlug,
                spaceSlug: chart.spaceSlug,
                dataAppVizSlugByUuid,
            }),
        );
    }

    private static withSpaceSlugs<T extends { spacePath: string }>(
        items: T[],
    ): Array<T & { spaceSlug: string }> {
        return items.map((item) => ({
            ...item,
            spaceSlug: getContentAsCodePathFromLtreePath(item.spacePath),
        }));
    }

    /** Download's file shape, unchecked against the user, for git write-back. */
    async getPortableComposerChartsAsCode(
        projectUuid: string,
        slugs: string[],
    ): Promise<ComposerChartAsCode[]> {
        const charts = await this.composerChartModel.findForCode(
            projectUuid,
            slugs,
        );
        return this.getComposerChartsAsCode(
            projectUuid,
            CoderService.withSpaceSlugs(charts),
        );
    }

    /** Download works with the composer-charts flag off, so an upload never drops tiles. */
    async getComposerCharts(
        user: SessionUser,
        account: RegisteredAccount,
        projectUuid: string,
        slugs: string[] | undefined,
        offset: number | undefined,
    ): Promise<ApiComposerChartAsCodeListResponse['results']> {
        await this.assertCanDownloadContentAsCode(
            user,
            projectUuid,
            'You are not allowed to download composer charts',
        );
        return this.findComposerChartsAsCode(
            account,
            projectUuid,
            slugs,
            offset,
        );
    }

    /** One chart for AI/MCP read_content, by slug or the uuid a page link carries, with its owner's space: no export gate; view through the owner still applies. */
    async getComposerChartForRead(
        account: RegisteredAccount,
        projectUuid: UUID,
        composerChartUuidOrSlug: UuidOrSlug,
    ): Promise<{
        composerChart: ComposerChartAsCode;
        composerChartUuid: string;
        spaceUuid: string;
    } | null> {
        // A uuid resolves in this project only; slugs are unique per project
        const resolved = CoderService.isUuid(composerChartUuidOrSlug)
            ? await this.composerChartModel
                  .getUuidByUuidOrSlug(projectUuid, composerChartUuidOrSlug)
                  .then((uuid) => this.composerChartModel.get(uuid))
                  .then(
                      ({ uuid, slug }) => ({ uuid, slug }),
                      (error) => {
                          if (error instanceof NotFoundError) return null;
                          throw error;
                      },
                  )
            : { uuid: null, slug: composerChartUuidOrSlug };
        if (resolved === null) return null;
        const [chart] = await this.findViewableComposerCharts(
            account,
            projectUuid,
            [resolved.slug],
        );
        if (
            !chart ||
            (resolved.uuid !== null && chart.uuid !== resolved.uuid)
        ) {
            return null;
        }
        const [composerChart] = await this.getComposerChartsAsCode(
            projectUuid,
            CoderService.withSpaceSlugs([chart]),
        );
        return {
            composerChart,
            composerChartUuid: chart.uuid,
            spaceUuid: chart.spaceUuid,
        };
    }

    // Viewing a composer chart follows its owner, as on every other read
    private async findViewableComposerCharts(
        account: RegisteredAccount,
        projectUuid: UUID,
        slugs: string[] | undefined,
    ) {
        const charts = await this.composerChartModel.findForCode(
            projectUuid,
            slugs,
        );
        const viewable = await Promise.all(
            charts.map((chart) =>
                this.composerChartService
                    .assertCanView(account, projectUuid, chart.uuid)
                    .then(
                        () => true,
                        (error) => {
                            // An owner deleted since the list was read is a miss
                            if (
                                error instanceof ForbiddenError ||
                                error instanceof NotFoundError
                            ) {
                                return false;
                            }
                            throw error;
                        },
                    ),
            ),
        );
        return charts.filter((_, index) => viewable[index]);
    }

    private async findComposerChartsAsCode(
        account: RegisteredAccount,
        projectUuid: UUID,
        slugs: string[] | undefined,
        offset: number | undefined,
    ): Promise<ApiComposerChartAsCodeListResponse['results']> {
        const viewable = await this.findViewableComposerCharts(
            account,
            projectUuid,
            slugs,
        );
        const {
            page,
            total,
            offset: nextOffset,
        } = paginateAsCode({
            items: viewable,
            offset,
            pageSize: this.lightdashConfig.contentAsCode.maxDownloads,
        });
        const found = new Set(viewable.map(({ slug }) => slug));
        return {
            composerCharts: await this.getComposerChartsAsCode(
                projectUuid,
                CoderService.withSpaceSlugs(page),
            ),
            missingIds: (slugs ?? []).filter((slug) => !found.has(slug)),
            total,
            offset: nextOffset,
        };
    }

    /** A composer chart file's chart as stored: its custom chart type bound by uuid and version. */
    async toStoredComposerChart(
        projectUuid: string,
        chart: ComposerStoredChartAsCode,
    ): Promise<ComposerStoredChart> {
        return {
            ...chart,
            chartConfig: await this.resolveDataAppVizBinding(
                projectUuid,
                chart.chartConfig,
            ),
        };
    }

    /** An unchanged file writes nothing and needs only create:ContentAsCode; any other runs every write check. */
    async upsertComposerChart(
        user: SessionUser,
        account: RegisteredAccount,
        projectUuid: string,
        slug: string,
        file: ComposerChartAsCode,
        options: Pick<
            UpsertContentAsCodeOptions,
            | 'skipSpaceCreate'
            | 'publicSpaceCreate'
            | 'spaceNames'
            | 'authorization'
        > = {},
    ): Promise<ApiComposerChartAsCodeUpsertResponse['results']> {
        const project = await this.projectModel.get(projectUuid);
        const auditedAbility = this.createAuditedAbility(account);
        const { allowSpaceCreate } = CoderService.checkContentAsCodeWriteAccess(
            {
                auditedAbility,
                project,
                slug,
                authorization: options.authorization,
            },
        );
        if (file.contentType !== ContentAsCodeType.COMPOSER_CHART) {
            throw new ParameterError(
                `Composer chart "${slug}" must have contentType ${ContentAsCodeType.COMPOSER_CHART}`,
            );
        }

        const existing = await this.composerChartModel.findIdentityBySlug(
            projectUuid,
            slug,
        );
        if (
            existing === null &&
            (await this.composerChartModel.isChartUuid(projectUuid, slug))
        ) {
            throw new ParameterError(
                `Composer chart slug "${slug}" is another composer chart's uuid, so a link to the chart would open that chart. Use a different slug.`,
            );
        }
        const dashboardSlug = file.dashboardSlug ?? null;
        const live = existing && !existing.deleted ? existing : null;
        // View first, so a hidden chart's owner is never named
        if (live && (live.owner.type === 'space' || dashboardSlug === null)) {
            await this.composerChartService.assertCanView(
                account,
                projectUuid,
                live.uuid,
            );
        }
        if (existing) {
            assertComposerChartOwnerTypeKept(
                slug,
                existing.owner,
                dashboardSlug,
            );
        }
        const current = live
            ? await this.getCurrentComposerChartAsCode(projectUuid, live, {
                  dashboardSlug,
              })
            : null;
        if (live && current && isComposerChartAsCodeUnchanged(file, current)) {
            return {
                action: PromotionAction.NO_CHANGES,
                composerChartUuid: live.uuid,
            };
        }
        if (
            !(await this.composerChartService.isEnabled({
                userUuid: user.userUuid,
                organizationUuid: project.organizationUuid,
            }))
        ) {
            throw new ForbiddenError(
                `Composer charts are not enabled for this organization, so composer chart "${slug}" cannot be created or changed`,
                { featureFlagId: FeatureFlags.ComposerCharts },
            );
        }
        const chart = await this.toStoredComposerChart(projectUuid, file.chart);
        if (dashboardSlug === null) {
            return this.writeSpaceComposerChart(user, account, project, {
                slug,
                file,
                chart,
                live:
                    live?.owner.type === 'space' && current
                        ? {
                              uuid: live.uuid,
                              spaceUuid: live.owner.spaceUuid,
                              current,
                          }
                        : null,
                options: { ...options, allowSpaceCreate },
            });
        }

        const [dashboard] = live
            ? []
            : await this.dashboardModel.find({
                  projectUuid,
                  slug: dashboardSlug,
              });
        let dashboardUuid = dashboard?.uuid;
        let placeholderUuid: string | null = null;
        try {
            if (dashboardUuid === undefined && !live) {
                await this.composerChartService.preflightWrite(
                    account,
                    project,
                    { pipeline: file.pipeline, chart },
                );
                placeholderUuid = await this.createPlaceholderDashboard(
                    user,
                    projectUuid,
                    { dashboardSlug, spaceSlug: file.spaceSlug },
                    { ...options, allowSpaceCreate },
                );
                dashboardUuid = placeholderUuid;
            }
            const composerChartUuid =
                await this.composerChartService.writeFromCode(
                    account,
                    projectUuid,
                    {
                        slug,
                        owner:
                            dashboardUuid === undefined
                                ? null
                                : { type: 'dashboard', dashboardUuid },
                        liveOwner: { type: 'dashboard' },
                        name: file.name,
                        description: file.description ?? null,
                        pipeline: file.pipeline,
                        chart,
                    },
                );
            return {
                action: live ? PromotionAction.UPDATE : PromotionAction.CREATE,
                composerChartUuid,
            };
        } catch (error) {
            if (placeholderUuid) {
                await this.dashboardModel.permanentDelete(placeholderUuid);
            }
            throw error;
        }
    }

    /** A live chart as a file would hold it: a dashboard chart takes the file's dashboard, which it ignores; a space chart its space. */
    private async getCurrentComposerChartAsCode(
        projectUuid: string,
        live: { uuid: string; owner: ComposerChartOwner },
        file: { dashboardSlug: string | null },
    ): Promise<ComposerChartAsCode> {
        const stored = await this.composerChartModel.get(live.uuid);
        const { owner } = live;
        const getSlugs = async () => {
            switch (owner.type) {
                case 'dashboard':
                    return { dashboardSlug: file.dashboardSlug, spaceSlug: '' };
                case 'space':
                    return {
                        dashboardSlug: null,
                        spaceSlug: getContentAsCodePathFromLtreePath(
                            (
                                await this.spaceModel.getSpaceSummary(
                                    owner.spaceUuid,
                                )
                            ).path,
                        ),
                    };
                default:
                    return assertUnreachable(
                        owner,
                        'Unknown composer chart owner',
                    );
            }
        };
        const [current] = await this.getComposerChartsAsCode(projectUuid, [
            { ...stored, ...(await getSlugs()) },
        ]);
        return current;
    }

    /** Creates or revives a chart in the file's space, or writes a live one and moves it there; every check runs before any write. */
    private async writeSpaceComposerChart(
        user: SessionUser,
        account: RegisteredAccount,
        project: Project,
        {
            slug,
            file,
            chart,
            live,
            options,
        }: {
            slug: string;
            file: ComposerChartAsCode;
            chart: ComposerStoredChart;
            live: {
                uuid: string;
                spaceUuid: string;
                current: ComposerChartAsCode;
            } | null;
            options: Pick<
                UpsertContentAsCodeOptions,
                'skipSpaceCreate' | 'publicSpaceCreate' | 'spaceNames'
            > & { allowSpaceCreate: boolean };
        },
    ): Promise<ApiComposerChartAsCodeUpsertResponse['results']> {
        const { projectUuid } = project;
        const auditedAbility = this.createAuditedAbility(account);
        const getOrCreateSpace = async () => {
            const { space } = await this.getOrCreateSpace(
                projectUuid,
                file.spaceSlug,
                user,
                options.skipSpaceCreate,
                options.publicSpaceCreate,
                options.spaceNames,
                options.allowSpaceCreate,
            );
            return space.uuid;
        };
        // A slug must name one space, or one parent for a new one: slugs map to paths lossily
        const assertUploadSpacePath = async () => {
            if (file.spaceSlug.trim() === '') {
                throw new ParameterError(
                    `Composer chart "${slug}" needs a spaceSlug or a dashboardSlug`,
                );
            }
            const path = getLtreePathFromContentAsCodePath(file.spaceSlug);
            let spaces = await this.spaceModel.find({ projectUuid, path });
            if (spaces.length === 0) {
                const ancestorUuid =
                    await this.spaceModel.findClosestAncestorByPath({
                        path,
                        projectUuid,
                    });
                spaces = ancestorUuid
                    ? await this.spaceModel.find({
                          projectUuid,
                          path: (
                              await this.spaceModel.getSpaceSummary(
                                  ancestorUuid,
                              )
                          ).path,
                      })
                    : [];
            }
            if (spaces.length > 1) {
                throw new ParameterError(
                    `More than one space has the path "${getContentAsCodePathFromLtreePath(spaces[0].path)}", so composer chart "${slug}" cannot be uploaded to "${file.spaceSlug}". Rename one of those spaces.`,
                );
            }
        };

        if (live === null) {
            await assertUploadSpacePath();
            await this.assertContentAccessForMissingSpace({
                user,
                auditedAbility,
                projectUuid,
                spaceSlug: file.spaceSlug,
                subjectType: 'SavedChart',
                errorMessage: `You don't have access to create charts in space "${file.spaceSlug}"`,
            });
            await this.composerChartService.preflightWrite(account, project, {
                pipeline: file.pipeline,
                chart,
            });
            const spaceUuid = await getOrCreateSpace();
            const composerChartUuid =
                await this.composerChartService.writeFromCode(
                    account,
                    projectUuid,
                    {
                        slug,
                        owner: { type: 'space', spaceUuid },
                        liveOwner: { type: 'space', spaceUuid },
                        name: file.name,
                        description: file.description ?? null,
                        pipeline: file.pipeline,
                        chart,
                    },
                );
            return { action: PromotionAction.CREATE, composerChartUuid };
        }

        const { current } = live;
        const writesVersion = !isComposerChartAsCodeUnchanged(
            { ...file, spaceSlug: current.spaceSlug },
            current,
        );
        if (writesVersion) {
            await this.composerChartService.preflightWrite(account, project, {
                pipeline: file.pipeline,
                chart,
            });
        }
        let targetSpaceUuid: string | null = null;
        if (!isSameSpaceSlug(file.spaceSlug, current.spaceSlug)) {
            await assertUploadSpacePath();
            await this.assertContentAccessForMissingSpace({
                user,
                auditedAbility,
                projectUuid,
                spaceSlug: file.spaceSlug,
                subjectType: 'SavedChart',
                action: 'update',
                metadata: { composerChartUuid: live.uuid },
                errorMessage: `You don't have access to update chart "${slug}"`,
            });
            // Write on the source before a missing target is created
            await this.composerChartService.preflightSpaceChartEdit(
                account,
                projectUuid,
                live.uuid,
                { targetSpaceUuid: null },
            );
            targetSpaceUuid = await getOrCreateSpace();
            await this.composerChartService.preflightSpaceChartEdit(
                account,
                projectUuid,
                live.uuid,
                { targetSpaceUuid },
            );
        }
        if (writesVersion) {
            await this.composerChartService.writeFromCode(
                account,
                projectUuid,
                {
                    slug,
                    owner: null,
                    liveOwner: { type: 'space', spaceUuid: live.spaceUuid },
                    name: file.name,
                    description: file.description ?? null,
                    pipeline: file.pipeline,
                    chart,
                },
            );
        }
        if (targetSpaceUuid !== null) {
            await this.composerChartService.moveToSpace(account, {
                projectUuid,
                itemUuid: live.uuid,
                targetSpaceUuid,
            });
        }
        return {
            action: PromotionAction.UPDATE,
            composerChartUuid: live.uuid,
        };
    }

    /** As for a classic chart: a chart's dashboard missing from the project is created empty. */
    private async createPlaceholderDashboard(
        user: SessionUser,
        projectUuid: string,
        file: { dashboardSlug: string; spaceSlug: string },
        options: Pick<
            UpsertContentAsCodeOptions,
            'skipSpaceCreate' | 'publicSpaceCreate' | 'spaceNames'
        > & { allowSpaceCreate: boolean },
    ): Promise<string> {
        const auditedAbility = this.createAuditedAbility(user);
        const errorMessage = `You don't have access to create dashboards in space "${file.spaceSlug}"`;
        await this.assertContentAccessForMissingSpace({
            user,
            auditedAbility,
            projectUuid,
            spaceSlug: file.spaceSlug,
            subjectType: 'Dashboard',
            errorMessage,
        });
        const { space } = await this.getOrCreateSpace(
            projectUuid,
            file.spaceSlug,
            user,
            options.skipSpaceCreate,
            options.publicSpaceCreate,
            options.spaceNames,
            options.allowSpaceCreate,
        );
        await this.assertSpaceContentAccess({
            userUuid: user.userUuid,
            auditedAbility,
            action: 'create',
            subjectType: 'Dashboard',
            spaceUuids: [space.uuid],
            errorMessage,
        });
        const agentIdentity = getContentWriteAgentIdentity({
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid ?? null,
        });
        const dashboard = await this.dashboardModel.create(
            space.uuid,
            {
                name: friendlyName(file.dashboardSlug),
                tiles: [],
                slug: file.dashboardSlug,
                forceSlug: true,
                tabs: [],
                ownerUserUuid: DashboardService.getDefaultOwnerUserUuid(user),
            },
            user,
            projectUuid,
            agentIdentity,
            (trx, versionUuid, objectUuid) =>
                logAgentContentWrite({
                    trx,
                    model: this.agentActionLogModel,
                    projectUuid,
                    agentIdentity,
                    objectType: 'dashboard',
                    objectUuid,
                    versionUuid,
                    action: 'create',
                }),
        );
        return dashboard.uuid;
    }

    static getDashboardTabSlug = getDashboardTabSlug;

    static getDashboardTabUuid = getDashboardTabUuid;

    async getScheduledDeliveries(
        user: SessionUser,
        projectUuid: string,
        slugs?: string[],
        contentType?: ContentAsCodeType.SCHEDULED_DELIVERY,
    ): Promise<ApiScheduledDeliveryAsCodeListResponse['results']>;

    async getScheduledDeliveries(
        user: SessionUser,
        projectUuid: string,
        slugs: string[] | undefined,
        contentType: ContentAsCodeType.ALERT,
    ): Promise<ApiAlertAsCodeListResponse['results']>;

    async getScheduledDeliveries(
        user: SessionUser,
        projectUuid: string,
        slugs: string[] | undefined,
        contentType: ContentAsCodeType.GOOGLE_SHEETS_SYNC,
    ): Promise<ApiGoogleSheetsSyncAsCodeListResponse['results']>;

    async getScheduledDeliveries(
        user: SessionUser,
        projectUuid: string,
        slugs?: string[],
        contentType:
            | ContentAsCodeType.SCHEDULED_DELIVERY
            | ContentAsCodeType.ALERT
            | ContentAsCodeType.GOOGLE_SHEETS_SYNC = ContentAsCodeType.SCHEDULED_DELIVERY,
    ): Promise<
        | ApiScheduledDeliveryAsCodeListResponse['results']
        | ApiAlertAsCodeListResponse['results']
        | ApiGoogleSheetsSyncAsCodeListResponse['results']
    > {
        switch (contentType) {
            case ContentAsCodeType.ALERT:
                return this.scheduledContentCoder.getScheduledDeliveries(
                    user,
                    projectUuid,
                    slugs,
                    ContentAsCodeType.ALERT,
                );
            case ContentAsCodeType.GOOGLE_SHEETS_SYNC:
                return this.scheduledContentCoder.getScheduledDeliveries(
                    user,
                    projectUuid,
                    slugs,
                    ContentAsCodeType.GOOGLE_SHEETS_SYNC,
                );
            case ContentAsCodeType.SCHEDULED_DELIVERY:
                return this.scheduledContentCoder.getScheduledDeliveries(
                    user,
                    projectUuid,
                    slugs,
                    ContentAsCodeType.SCHEDULED_DELIVERY,
                );
            default:
                return assertUnreachable(
                    contentType,
                    'Unknown scheduled content type',
                );
        }
    }

    async upsertScheduledDelivery(
        user: SessionUser,
        projectUuid: string,
        slug: string,
        delivery:
            | ScheduledDeliveryAsCode
            | AlertAsCode
            | GoogleSheetsSyncAsCode,
        force = false,
    ): Promise<
        | ApiScheduledDeliveryAsCodeUpsertResponse['results']
        | ApiAlertAsCodeUpsertResponse['results']
        | ApiGoogleSheetsSyncAsCodeUpsertResponse['results']
    > {
        return this.scheduledContentCoder.upsertScheduledDelivery(
            user,
            projectUuid,
            slug,
            delivery,
            force,
        );
    }

    private async syncVerification({
        user,
        projectUuid,
        organizationUuid,
        contentType,
        contentUuid,
        verified,
    }: {
        user: SessionUser;
        projectUuid: string;
        organizationUuid: string;
        contentType: ContentType;
        contentUuid: string;
        verified: boolean | undefined;
    }): Promise<void> {
        if (verified === undefined) return;

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('ContentVerification', {
                    organizationUuid,
                    projectUuid,
                    uuid: projectUuid,
                    metadata: { contentType, contentUuid },
                }),
            )
        ) {
            await recordAgentRefusal({
                model: this.agentActionLogModel,
                userUuid: user.userUuid,
                organizationUuid,
                projectUuid,
                objectType: 'content_verification',
                objectUuid: contentUuid,
                action: verified ? 'verify' : 'unverify',
                policyLayer: 'casl',
                reasonCode: 'content_verification_forbidden',
            });
            // Warn and skip so CI pipelines run by non-admin deployers don't fail.
            this.logger.warn(
                `User ${user.userUuid} cannot ${
                    verified ? 'verify' : 'unverify'
                } ${contentType} ${contentUuid}; skipping verification sync.`,
            );
            return;
        }

        const current = await this.contentVerificationModel.getByContent(
            contentType,
            contentUuid,
        );
        const isCurrentlyVerified = current !== null;

        if (verified && !isCurrentlyVerified) {
            await this.contentVerificationModel.verify(
                contentType,
                contentUuid,
                projectUuid,
                user.userUuid,
            );
            await logAgentContentWrite({
                model: this.agentActionLogModel,
                agentIdentity: getContentWriteAgentIdentity({
                    userUuid: user.userUuid,
                    organizationUuid: user.organizationUuid,
                }),
                projectUuid,
                objectType: 'content_verification',
                objectUuid: contentUuid,
                versionUuid: null,
                action: 'verify',
            });
            this.analytics.track({
                event: 'content_verification.created',
                userId: user.userUuid,
                properties: {
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    contentType,
                    contentId: contentUuid,
                },
            });
        } else if (!verified && isCurrentlyVerified) {
            await this.contentVerificationModel.unverify(
                contentType,
                contentUuid,
            );
            await logAgentContentWrite({
                model: this.agentActionLogModel,
                agentIdentity: getContentWriteAgentIdentity({
                    userUuid: user.userUuid,
                    organizationUuid: user.organizationUuid,
                }),
                projectUuid,
                objectType: 'content_verification',
                objectUuid: contentUuid,
                versionUuid: null,
                action: 'unverify',
            });
            this.analytics.track({
                event: 'content_verification.deleted',
                userId: user.userUuid,
                properties: {
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    contentType,
                    contentId: contentUuid,
                },
            });
        }
    }

    private async recordAppliedSnapshot(
        projectUuid: string,
        contentType: ContentAsCodeSnapshotType,
        content: SnapshotAsCodeContent,
        appliedByUserUuid: string,
        filePath: string | undefined,
    ): Promise<void> {
        const { snapshot, snapshotHash } = buildContentAsCodeSnapshot(content);
        await this.contentAsCodeSnapshotModel.upsert({
            projectUuid,
            contentType,
            slug: content.slug,
            snapshot,
            snapshotHash,
            appliedByUserUuid,
            filePath: CoderService.sourceFilePath(filePath),
        });
    }

    // A malformed path from a client is not worth failing the upload over
    private static sourceFilePath(filePath: string | undefined): string | null {
        if (filePath === undefined) return null;
        try {
            const normalized = normalizeContentAsCodeSourcePath(filePath);
            return normalized === '' ? null : normalized;
        } catch {
            return null;
        }
    }

    // The instance content in its canonical as-code form — the same document
    // an upload of the current state would have applied.
    async getCurrentChartAsCode(
        chartUuid: string,
    ): Promise<RuntimeChartAsCode> {
        const chart = await this.savedChartModel.get(chartUuid);
        const spaces = await this.spaceModel.find({
            spaceUuids: chart.spaceUuid ? [chart.spaceUuid] : [],
        });
        const dashboardSlugs = chart.dashboardUuid
            ? await this.dashboardModel.getSlugsForUuids([chart.dashboardUuid])
            : {};
        const verificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.CHART,
                [chart.uuid],
            );
        return CoderService.transformChart(
            chart,
            spaces,
            dashboardSlugs,
            verificationMap,
        );
    }

    // The repo form uses portable dataAppVizSlug bindings rather than
    // instance-local UUIDs.
    async getPortableChartAsCode(
        projectUuid: string,
        chartUuid: string,
    ): Promise<ChartAsCode> {
        const chartAsCode = await this.getCurrentChartAsCode(chartUuid);
        return this.makeChartAsCodePortable(projectUuid, chartAsCode);
    }

    private async makeChartAsCodePortable(
        projectUuid: string,
        chartAsCode: RuntimeChartAsCode,
    ): Promise<ChartAsCode> {
        const dataAppVizUuid =
            chartAsCode.chartConfig.type === ChartType.DATA_APP_VIZ
                ? chartAsCode.chartConfig.config?.dataAppVizUuid
                : undefined;
        if (dataAppVizUuid === undefined) return chartAsCode;
        const dataAppVizRows = await this.appModel.findAppsByUuids(
            projectUuid,
            [dataAppVizUuid],
            { dataAppVizsFilter: 'only' },
        );
        const [transformed] = CoderService.withDataAppVizSlugs(
            [chartAsCode],
            new Map(dataAppVizRows.map((row) => [row.app_id, row.slug])),
        );
        return transformed;
    }

    async getPortableChartAsCodeWithOverlay(
        projectUuid: string,
        chartUuid: string,
        overlay: object,
    ): Promise<ChartAsCode> {
        const chart = await this.savedChartModel.get(chartUuid);
        const fields = overlay as Partial<typeof chart> & {
            verified?: boolean;
        };
        const merged = mergeDraftIntoChart(chart, overlay);
        const spaces = await this.spaceModel.find({
            spaceUuids: merged.spaceUuid ? [merged.spaceUuid] : [],
        });
        const dashboardSlugs = merged.dashboardUuid
            ? await this.dashboardModel.getSlugsForUuids([merged.dashboardUuid])
            : {};
        const verificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.CHART,
                [merged.uuid],
            );
        const chartAsCode = CoderService.transformChart(
            merged,
            spaces,
            dashboardSlugs,
            verificationMap,
        );
        if (fields.verified !== undefined) {
            chartAsCode.verified = fields.verified;
        }
        return this.makeChartAsCodePortable(projectUuid, chartAsCode);
    }

    private async transformDashboardForExport(
        user: SessionUser,
        dashboard: DashboardDAO,
        spaces: Pick<SpaceSummaryBase, 'uuid' | 'name' | 'path'>[],
        verificationMap: Map<string, ContentVerificationInfo>,
    ): Promise<DashboardAsCode> {
        const controlsEnabled =
            dashboard.config?.parameterControls !== undefined ||
            dashboard.config?.controlSections !== undefined ||
            dashboard.config?.controlOrder !== undefined
                ? await this.dashboardService.areDashboardControlsEnabled(
                      user,
                      dashboard.organizationUuid,
                  )
                : false;
        const { parameterControls, ...config } = dashboard.config ?? {
            isDateZoomDisabled: false,
        };
        return CoderService.transformDashboard(
            !controlsEnabled && parameterControls !== undefined
                ? { ...dashboard, config }
                : dashboard,
            spaces,
            verificationMap,
            controlsEnabled,
        );
    }

    async getCurrentDashboardAsCode(
        user: SessionUser,
        dashboardUuid: string,
    ): Promise<DashboardAsCode> {
        const dashboard =
            await this.dashboardModel.getByIdOrSlug(dashboardUuid);
        const spaces = await this.spaceModel.find({
            spaceUuids: dashboard.spaceUuid ? [dashboard.spaceUuid] : [],
        });
        const verificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.DASHBOARD,
                [dashboard.uuid],
            );
        return this.transformDashboardForExport(
            user,
            dashboard,
            spaces,
            verificationMap,
        );
    }

    async getContentAsCodeSettings(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ContentAsCodeProjectSettings | null> {
        const project = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        const settings =
            await this.contentAsCodeProjectSettingsModel.get(projectUuid);
        return settings ?? null;
    }

    // Drafts review: render the dashboard's as-code document with an
    // unpublished draft's fields applied on top of the published version
    async getDashboardAsCodeWithOverlay(
        user: SessionUser,
        dashboardUuid: string,
        overlay: object,
    ): Promise<DashboardAsCode> {
        const dashboard =
            await this.dashboardModel.getByIdOrSlug(dashboardUuid);
        const fields = overlay as Partial<typeof dashboard>;
        const merged = {
            ...dashboard,
            ...(fields.name !== undefined && { name: fields.name }),
            ...(fields.description !== undefined && {
                description: fields.description,
            }),
            ...(fields.tiles !== undefined && { tiles: fields.tiles }),
            ...(fields.filters !== undefined && { filters: fields.filters }),
            ...(fields.parameters !== undefined && {
                parameters: fields.parameters,
            }),
            ...(fields.tabs !== undefined && { tabs: fields.tabs }),
            ...(fields.config !== undefined && { config: fields.config }),
            ...(fields.spaceUuid !== undefined && {
                spaceUuid: fields.spaceUuid,
            }),
        };
        const spaces = await this.spaceModel.find({
            spaceUuids: merged.spaceUuid ? [merged.spaceUuid] : [],
        });
        const verificationMap =
            await this.contentVerificationModel.getByContentUuids(
                ContentType.DASHBOARD,
                [merged.uuid],
            );
        return this.transformDashboardForExport(
            user,
            merged,
            spaces,
            verificationMap,
        );
    }

    // The repo's content_as_code flags travel with uploads; stamping them as
    // project-level state is how the instance (settings UI, write-back)
    // learns what the repo has opted into.
    async stampContentAsCodeSettings(
        user: SessionUser,
        projectUuid: string,
        settings: ContentAsCodeSettingsStamp,
    ): Promise<void> {
        const project = await this.projectModel.get(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('ContentAsCode', {
                    projectUuid: project.projectUuid,
                    organizationUuid: project.organizationUuid,
                    upstreamProjectUuid: project.upstreamProjectUuid,
                    type: project.type,
                    createdByUserUuid: project.createdByUserUuid,
                    metadata: { slug: '' },
                }),
            )
        ) {
            throw new ForbiddenError(
                `You don't have permission to update content-as-code settings on this project`,
            );
        }
        await this.contentAsCodeProjectSettingsModel.upsert({
            projectUuid,
            syncEnabled: settings.sync,
            path:
                settings.path === undefined
                    ? null
                    : normalizeContentAsCodePath(settings.path),
        });
        this.analytics.track({
            event: 'content_as_code.settings_stamped',
            userId: user.userUuid,
            properties: {
                projectId: projectUuid,
                syncEnabled: settings.sync,
                pathConfigured: settings.path !== undefined,
            },
        });
    }

    // Stamped project settings keep snapshot recording consistent for callers
    // that do not send the repo-owned sync flag on every request.
    private async resolveSyncEnabled(
        projectUuid: string,
        options: UpsertContentAsCodeOptions,
    ): Promise<boolean> {
        if (options.syncEnabled !== undefined) return options.syncEnabled;
        try {
            const settings =
                await this.contentAsCodeProjectSettingsModel.get(projectUuid);
            return settings?.syncEnabled === true;
        } catch (error) {
            this.logger.warn(
                `Could not read content-as-code settings for project ${projectUuid}; treating sync as request-flag only`,
                error,
            );
            return false;
        }
    }

    // Snapshot stamping marks uploaded content as Git-backed. It never fails
    // an upload and only runs for repos opted into content_as_code.sync.
    private async stampAppliedChartSnapshot(
        user: SessionUser,
        projectUuid: string,
        chartUuid: string,
        syncEnabled: boolean,
        filePath: string | undefined,
    ): Promise<void> {
        if (!syncEnabled) return;
        try {
            const chart = await this.savedChartModel.get(chartUuid);
            const spaces = await this.spaceModel.find({
                spaceUuids: chart.spaceUuid ? [chart.spaceUuid] : [],
            });
            const dashboardSlugs = chart.dashboardUuid
                ? await this.dashboardModel.getSlugsForUuids([
                      chart.dashboardUuid,
                  ])
                : {};
            const verificationMap =
                await this.contentVerificationModel.getByContentUuids(
                    ContentType.CHART,
                    [chart.uuid],
                );
            await this.recordAppliedSnapshot(
                projectUuid,
                ContentAsCodeType.CHART,
                CoderService.transformChart(
                    chart,
                    spaces,
                    dashboardSlugs,
                    verificationMap,
                ),
                user.userUuid,
                filePath,
            );
        } catch (error) {
            this.logger.warn(
                `Failed to record as-code snapshot for chart ${chartUuid} on project ${projectUuid}`,
                error,
            );
        }
    }

    private async stampAppliedDashboardSnapshot(
        user: SessionUser,
        projectUuid: string,
        dashboardUuid: string,
        syncEnabled: boolean,
        filePath: string | undefined,
    ): Promise<void> {
        if (!syncEnabled) return;
        try {
            const dashboard =
                await this.dashboardModel.getByIdOrSlug(dashboardUuid);
            const spaces = await this.spaceModel.find({
                spaceUuids: dashboard.spaceUuid ? [dashboard.spaceUuid] : [],
            });
            const verificationMap =
                await this.contentVerificationModel.getByContentUuids(
                    ContentType.DASHBOARD,
                    [dashboard.uuid],
                );
            await this.recordAppliedSnapshot(
                projectUuid,
                ContentAsCodeType.DASHBOARD,
                await this.transformDashboardForExport(
                    user,
                    dashboard,
                    spaces,
                    verificationMap,
                ),
                user.userUuid,
                filePath,
            );
        } catch (error) {
            this.logger.warn(
                `Failed to record as-code snapshot for dashboard ${dashboardUuid} on project ${projectUuid}`,
                error,
            );
        }
    }

    private async stampAppliedSqlChartSnapshot(
        user: SessionUser,
        projectUuid: string,
        slug: string,
        syncEnabled: boolean,
    ): Promise<void> {
        if (!syncEnabled) return;
        try {
            const [row] = await this.savedSqlModel.find({
                projectUuid,
                slugs: [slug],
            });
            if (row === undefined) return;
            await this.recordAppliedSnapshot(
                projectUuid,
                ContentAsCodeType.SQL_CHART,
                CoderService.transformSqlChart(
                    {
                        name: row.name,
                        description: row.description,
                        slug: row.slug,
                        sql: row.sql,
                        limit: row.limit,
                        config: row.config as SqlChartAsCode['config'],
                        chartKind: row.chart_kind,
                        lastUpdatedAt: row.last_version_updated_at,
                    },
                    row.path,
                ),
                user.userUuid,
                undefined,
            );
        } catch (error) {
            this.logger.warn(
                `Failed to record as-code snapshot for SQL chart ${slug} on project ${projectUuid}`,
                error,
            );
        }
    }

    /**
     * Applies the declarative `ownerEmail` from dashboard-as-code: a string
     * assigns the matching organization member as owner, null unassigns the
     * owner, undefined leaves the current owner untouched.
     * Returns warnings when the email does not match any organization member.
     */
    private async syncDashboardOwner({
        user,
        projectUuid,
        organizationUuid,
        dashboardUuid,
        currentOwnerUserUuid,
        ownerEmail,
    }: {
        user: SessionUser;
        projectUuid: string;
        organizationUuid: string;
        dashboardUuid: string;
        currentOwnerUserUuid: string | null;
        ownerEmail: string | null | undefined;
    }): Promise<string[]> {
        if (ownerEmail === undefined) return [];

        if (ownerEmail === null) {
            if (currentOwnerUserUuid !== null) {
                await this.dashboardModel.update(dashboardUuid, {
                    ownerUserUuid: null,
                });
                await logAgentContentWrite({
                    model: this.agentActionLogModel,
                    agentIdentity: getContentWriteAgentIdentity({
                        userUuid: user.userUuid,
                        organizationUuid: user.organizationUuid,
                    }),
                    projectUuid,
                    objectType: 'dashboard_owner',
                    objectUuid: dashboardUuid,
                    versionUuid: null,
                    action: 'update',
                });
            }
            return [];
        }

        const [member] =
            await this.organizationMemberProfileModel.findOrganizationMembersByEmails(
                organizationUuid,
                [ownerEmail],
            );
        if (!member) {
            return [
                `Dashboard owner email "${ownerEmail}" does not match any organization member; owner left unchanged.`,
            ];
        }
        if (member.userUuid !== currentOwnerUserUuid) {
            await this.dashboardModel.update(dashboardUuid, {
                ownerUserUuid: member.userUuid,
            });
            await logAgentContentWrite({
                model: this.agentActionLogModel,
                agentIdentity: getContentWriteAgentIdentity({
                    userUuid: user.userUuid,
                    organizationUuid: user.organizationUuid,
                }),
                projectUuid,
                objectType: 'dashboard_owner',
                objectUuid: dashboardUuid,
                versionUuid: null,
                action: 'update',
            });
        }
        return [];
    }

    private async assertAgentUploadAllowed(
        account: Account | null,
        user: SessionUser,
        projectUuid: string,
        payload: unknown,
    ): Promise<void> {
        if (
            account?.authentication.type !== 'oauth' ||
            !account.authentication.agentConnectionGrant
        )
            return;
        const grant = account.authentication.agentConnectionGrant;
        const parsed = grantUploadBodySchema.safeParse(payload);
        if (!parsed.success)
            throw new ForbiddenError(
                "This agent connection can't upload an access policy or an unresolved space.",
            );
        if (
            uploadEffectCapabilities(parsed.data).some(
                (capability) =>
                    !grantAllowsCapabilities(
                        grant,
                        [projectUuid],
                        [capability],
                    ),
            )
        )
            throw new ForbiddenError(
                'This agent connection is not approved for Publish and share.',
            );
        if (
            parsed.data.spaceSlug !== undefined &&
            (await this.findAccessibleSpace(
                projectUuid,
                parsed.data.spaceSlug,
                user,
            )) === undefined
        )
            throw new ForbiddenError(
                "This agent connection can't create a space during upload.",
            );
    }

    private static getChangedAgentChartSqlItems(
        incoming: Partial<
            Pick<
                MetricQuery,
                'tableCalculations' | 'customDimensions' | 'additionalMetrics'
            >
        >,
        current:
            | Partial<
                  Pick<
                      MetricQuery,
                      | 'tableCalculations'
                      | 'customDimensions'
                      | 'additionalMetrics'
                  >
              >
            | undefined,
        stripMetricUuids = false,
    ): Pick<
        MetricQuery,
        'tableCalculations' | 'customDimensions' | 'additionalMetrics'
    > {
        // JSON transport drops undefined properties at every depth
        const definedProperties = (item: unknown): unknown => {
            if (Array.isArray(item)) return item.map(definedProperties);
            if (!isPlainObject(item)) return item;
            return Object.fromEntries(
                Object.entries(item as object)
                    .filter(([, value]) => value !== undefined)
                    .map(([key, value]) => [key, definedProperties(value)]),
            );
        };
        const changedItems = <T extends object>(
            items: T[] | undefined,
            previous: T[] | undefined,
        ): T[] =>
            (items ?? []).filter(
                (item) =>
                    !(previous ?? []).some((stored) =>
                        isEqual(
                            definedProperties(item),
                            definedProperties(stored),
                        ),
                    ),
            );
        const withoutMetricUuids = (
            metrics: MetricQuery['additionalMetrics'],
        ) => metrics?.map(({ uuid: _uuid, ...metric }) => metric);
        return {
            tableCalculations: changedItems(
                incoming.tableCalculations,
                current?.tableCalculations,
            ),
            customDimensions: changedItems(
                incoming.customDimensions,
                current?.customDimensions,
            ),
            additionalMetrics: changedItems(
                stripMetricUuids
                    ? withoutMetricUuids(incoming.additionalMetrics)
                    : incoming.additionalMetrics,
                stripMetricUuids
                    ? withoutMetricUuids(current?.additionalMetrics)
                    : current?.additionalMetrics,
            ),
        };
    }

    async upsertChart(
        user: SessionUser,
        projectUuid: string,
        slug: string,
        chartAsCode: ChartAsCode,
        options: UpsertContentAsCodeOptions = {},
    ) {
        assertNotComposerChartFile(slug, chartAsCode);
        await this.assertAgentUploadAllowed(
            options.account ?? null,
            user,
            projectUuid,
            chartAsCode,
        );
        const {
            skipSpaceCreate,
            publicSpaceCreate,
            force,
            spaceNames,
            mode = 'upsert',
            authorization = 'content_as_code',
        } = options;
        const shouldUpdateExistingContent = mode === 'upsert';
        const shouldUseExactSlug = mode === 'upsert';
        const syncEnabled = await this.resolveSyncEnabled(projectUuid, options);
        const project = await this.projectModel.get(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        const { canUploadAnyContent, allowSpaceCreate: userCanCreateSpace } =
            CoderService.checkContentAsCodeWriteAccess({
                auditedAbility,
                project,
                slug,
                authorization,
            });

        const allowSpaceCreate =
            userCanCreateSpace &&
            !(
                options.account?.authentication.type === 'oauth' &&
                options.account.authentication.agentConnectionGrant
            );
        const metricQuery = {
            ...chartAsCode.metricQuery,
            filters: normalizeFilterIds(chartAsCode.metricQuery.filters),
        };
        const merge = chartAsCode.merge
            ? normalizeSavedMergeDefinition(chartAsCode.merge, metricQuery)
            : chartAsCode.merge;
        if (chartAsCode.merge && !merge) {
            throw new ParameterError('Invalid saved merge definition.');
        }

        // Default optional fields when missing (e.g. user-authored YAML)
        const chartWithDefaults = {
            ...chartAsCode,
            updatedAt: chartAsCode.updatedAt ?? new Date(),
            tableConfig: chartAsCode.tableConfig ?? { columnOrder: [] },
            // Portable chart-type slug → this project's viz uuid (slug stripped)
            chartConfig: await this.resolveDataAppVizBinding(
                projectUuid,
                chartAsCode.chartConfig,
            ),
            metricQuery,
            merge,
        };

        // Access block preflight runs before any write; dashboard-owned
        // chart definitions are not grantable and reject one outright.
        if (
            chartAsCode.access !== undefined &&
            chartAsCode.dashboardSlug !== undefined
        ) {
            throw new ParameterError(
                `Chart ${slug} is saved in a dashboard and cannot carry an access block`,
            );
        }
        const directAccessAssignments = await this.prepareDirectAccessReplace({
            user,
            organizationUuid: project.organizationUuid,
            access: chartAsCode.access,
            contentLabel: `Chart ${slug}`,
        });

        // Create mode treats the requested slug as a base for a new unique
        // slug instead of updating content that already owns it.
        const existingCharts = shouldUpdateExistingContent
            ? await this.savedChartModel.find({
                  slug,
                  projectUuid,
                  excludeChartsSavedInDashboard: false,
                  includeOrphanChartsWithinDashboard: true,
              })
            : [];
        if (existingCharts.length > 1) {
            throw new AlreadyExistsError(
                `There are multiple charts with the same identifier ${slug}`,
            );
        }
        const [chart] = existingCharts;
        const grantAccount =
            options.account?.authentication.type === 'oauth' &&
            options.account.authentication.agentConnectionGrant
                ? options.account
                : null;
        const currentChart =
            chart && grantAccount
                ? await this.savedChartModel.get(chart.uuid)
                : undefined;
        if (grantAccount) {
            const { projectService } = this;
            if (!projectService) {
                throw new Error(
                    'ProjectService is required to check agent chart uploads',
                );
            }
            const sameChartExplore =
                currentChart?.tableName === chartAsCode.tableName &&
                currentChart?.metricQuery.exploreName ===
                    metricQuery.exploreName;
            const currentQuery = sameChartExplore
                ? currentChart?.metricQuery
                : undefined;
            await projectService.assertAgentCustomSqlAuthorizedForQuery({
                account: grantAccount,
                projectUuid,
                exploreName: metricQuery.exploreName,
                metricQuery: CoderService.getChangedAgentChartSqlItems(
                    metricQuery,
                    currentQuery,
                    true,
                ),
            });
            if (merge) {
                const currentMerge =
                    sameChartExplore && currentChart?.merge
                        ? normalizeSavedMergeDefinition(
                              currentChart.merge,
                              currentChart.metricQuery,
                          )
                        : null;
                await Promise.all(
                    Object.entries(merge.queries).map(([name, query]) => {
                        const currentMergeQuery = currentMerge?.queries[name];
                        return projectService.assertAgentCustomSqlAuthorizedForQuery(
                            {
                                account: grantAccount,
                                projectUuid,
                                exploreName: query.explore,
                                metricQuery:
                                    CoderService.getChangedAgentChartSqlItems(
                                        query,
                                        currentMergeQuery?.explore ===
                                            query.explore
                                            ? currentMergeQuery
                                            : undefined,
                                    ),
                            },
                        );
                    }),
                );
                await projectService.assertAgentCustomSqlAuthorizedForQuery({
                    account: grantAccount,
                    projectUuid,
                    exploreName: metricQuery.exploreName,
                    metricQuery: CoderService.getChangedAgentChartSqlItems(
                        { tableCalculations: merge.tableCalculations },
                        {
                            tableCalculations: currentMerge?.tableCalculations,
                        },
                    ),
                });
            }
        }

        // If chart does not exist, we can't use promoteService,
        // since it relies on information that's not available in ChartAsCode, and other uuids
        if (chart === undefined) {
            if (!canUploadAnyContent) {
                CoderService.handleContentAsCodeSqlPermissionChecks({
                    checks: CoderService.getChartContentAsCodePermissionChecks(
                        chartWithDefaults,
                    ),
                    auditedAbility,
                    project,
                    slug,
                });
            }
            await this.assertContentAccessForMissingSpace({
                user,
                auditedAbility,
                projectUuid,
                spaceSlug: chartWithDefaults.spaceSlug,
                subjectType: 'SavedChart',
                errorMessage: `You don't have access to create charts in space "${chartWithDefaults.spaceSlug}"`,
            });

            const { space, created: spaceCreated } =
                await this.getOrCreateSpace(
                    projectUuid,
                    chartWithDefaults.spaceSlug,
                    user,
                    skipSpaceCreate,
                    publicSpaceCreate,
                    spaceNames,
                    allowSpaceCreate,
                );
            // Fetched once, reused by the placeholder-dashboard check below
            const spaceAccessContexts =
                await this.spacePermissionService.resolveAccessBatch(
                    user.userUuid,
                    [{ type: 'space', spaceUuid: space.uuid }],
                );
            await this.assertSpaceContentAccess({
                userUuid: user.userUuid,
                auditedAbility,
                action: 'create',
                subjectType: 'SavedChart',
                spaceUuids: [space.uuid],
                errorMessage: `You don't have access to create charts in space "${chartWithDefaults.spaceSlug}"`,
                accessContexts: spaceAccessContexts,
            });
            if (!canUploadAnyContent) {
                await this.assertCanUploadCustomMetricSql({
                    account: options.account ?? fromSession(user),
                    auditedAbility,
                    project,
                    chart: chartWithDefaults,
                    getSavedChart: async () => null,
                });
            }

            console.info(
                `Creating chart "${chartWithDefaults.name}" on project ${projectUuid}`,
            );

            let createChart: CreateSavedChart & {
                updatedByUser: UpdatedByUser;
                slug: string;
                forceSlug: boolean;
            };

            if (chartWithDefaults.dashboardSlug) {
                const [dashboard] = await this.dashboardModel.find({
                    projectUuid,
                    slug: chartWithDefaults.dashboardSlug,
                });

                let dashboardUuid: string = dashboard?.uuid;
                if (!dashboard) {
                    await this.assertSpaceContentAccess({
                        userUuid: user.userUuid,
                        auditedAbility,
                        action: 'create',
                        subjectType: 'Dashboard',
                        spaceUuids: [space.uuid],
                        errorMessage: `You don't have access to create dashboards in space "${chartWithDefaults.spaceSlug}"`,
                        accessContexts: spaceAccessContexts,
                    });
                    // Charts within dashboards need a dashboard first,
                    // so we will create a placeholder dashboard for this
                    // which we can update later
                    console.debug(
                        'Creating placeholder dashboard for chart within dashboard',
                        chartWithDefaults.slug,
                    );
                    const agentIdentity = getContentWriteAgentIdentity({
                        userUuid: user.userUuid,
                        organizationUuid: user.organizationUuid ?? null,
                    });
                    const newDashboard = await this.dashboardModel.create(
                        space.uuid,
                        {
                            name: friendlyName(chartWithDefaults.dashboardSlug),
                            tiles: [],
                            slug: chartWithDefaults.dashboardSlug,
                            forceSlug: shouldUseExactSlug,
                            tabs: [],
                            ownerUserUuid:
                                DashboardService.getDefaultOwnerUserUuid(user),
                        },
                        user,
                        projectUuid,
                        agentIdentity,
                        (trx, versionUuid, objectUuid) =>
                            logAgentContentWrite({
                                trx,
                                model: this.agentActionLogModel,
                                projectUuid,
                                agentIdentity,
                                objectType: 'dashboard',
                                objectUuid,
                                versionUuid,
                                action: 'create',
                            }),
                    );

                    dashboardUuid = newDashboard.uuid;
                } else {
                    // Chart lives in the dashboard, not the YAML space.
                    // Mirrors SavedChartService: only SavedChart create in
                    // the dashboard's space is required.
                    if (!dashboard.spaceUuid) {
                        throw new ForbiddenError(
                            `You don't have access to create charts in dashboard "${chartWithDefaults.dashboardSlug}"`,
                        );
                    }
                    await this.assertSpaceContentAccess({
                        userUuid: user.userUuid,
                        auditedAbility,
                        action: 'create',
                        subjectType: 'SavedChart',
                        spaceUuids: [dashboard.spaceUuid],
                        errorMessage: `You don't have access to create charts in dashboard "${chartWithDefaults.dashboardSlug}"`,
                    });
                }
                createChart = {
                    ...chartWithDefaults,
                    chartConfig: applyNewChartDefaults(
                        chartWithDefaults.chartConfig,
                    ),
                    spaceUuid: null,
                    dashboardUuid,
                    updatedByUser: user,
                    forceSlug: shouldUseExactSlug,
                };
            } else {
                createChart = {
                    ...chartWithDefaults,
                    chartConfig: applyNewChartDefaults(
                        chartWithDefaults.chartConfig,
                    ),
                    spaceUuid: space.uuid,
                    dashboardUuid: null,
                    updatedByUser: user,
                    forceSlug: shouldUseExactSlug,
                };
            }

            const agentIdentity = getContentWriteAgentIdentity({
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid ?? null,
            });
            const newChart = await this.savedChartModel.create(
                projectUuid,
                user.userUuid,
                createChart,
                agentIdentity,
                (trx, versionUuid, objectUuid) =>
                    logAgentContentWrite({
                        trx,
                        model: this.agentActionLogModel,
                        projectUuid,
                        agentIdentity,
                        objectType: 'chart',
                        objectUuid,
                        versionUuid,
                        action: 'create',
                    }),
            );

            await this.syncVerification({
                user,
                projectUuid,
                organizationUuid: project.organizationUuid,
                contentType: ContentType.CHART,
                contentUuid: newChart.uuid,
                verified: chartAsCode.verified,
            });

            if (mode === 'upsert') {
                await this.stampAppliedChartSnapshot(
                    user,
                    projectUuid,
                    newChart.uuid,
                    syncEnabled,
                    options.filePath,
                );
            }

            await this.applyDirectAccessPolicy(
                user,
                projectUuid,
                DirectAccessResourceType.CHART,
                newChart.uuid,
                directAccessAssignments,
            );

            console.info(
                `Finished creating chart "${chartWithDefaults.name}" on project ${projectUuid}`,
            );
            const promotionChanges: PromotionChanges = {
                charts: [
                    {
                        action: PromotionAction.CREATE,
                        data: {
                            ...newChart,
                            spaceSlug: chartWithDefaults.spaceSlug,
                            spacePath: getContentAsCodePathFromLtreePath(
                                chartWithDefaults.spaceSlug,
                            ),
                            oldUuid: newChart.uuid,
                        },
                    },
                ],
                spaces: spaceCreated
                    ? [{ action: PromotionAction.CREATE, data: space }]
                    : [],
                dashboards: [],
            };
            return promotionChanges;
        }
        console.info(
            `Updating chart "${chartWithDefaults.name}" on project ${projectUuid}`,
        );
        const targetSpace = await this.findAccessibleSpace(
            projectUuid,
            chartWithDefaults.spaceSlug,
            user,
        );
        if (
            targetSpace === undefined &&
            !skipSpaceCreate &&
            !allowSpaceCreate
        ) {
            throw new ForbiddenError(
                `You don't have access to create space "${chartWithDefaults.spaceSlug}"`,
            );
        }

        // find() coalesces spaceUuid to the dashboard's space for
        // dashboard-contained charts, so this covers both kinds
        if (!chart.spaceUuid) {
            throw new ForbiddenError(
                `You don't have access to update chart "${slug}"`,
            );
        }

        await this.assertSpaceContentAccess({
            userUuid: user.userUuid,
            auditedAbility,
            action: 'update',
            subjectType: 'SavedChart',
            spaceUuids: [
                ...(targetSpace ? [targetSpace.uuid] : []),
                ...(chart.spaceUuid ? [chart.spaceUuid] : []),
            ],
            metadata: { savedChartUuid: chart.uuid },
            errorMessage: `You don't have access to update chart "${slug}"`,
        });

        if (!canUploadAnyContent) {
            CoderService.handleContentAsCodeSqlPermissionChecks({
                checks: CoderService.getChartContentAsCodePermissionChecks(
                    chartWithDefaults,
                    currentChart ??
                        (await this.savedChartModel.get(chart.uuid)),
                ),
                auditedAbility,
                project,
                slug,
            });
        }

        if (targetSpace === undefined && !skipSpaceCreate) {
            await this.assertContentAccessForMissingSpace({
                user,
                auditedAbility,
                projectUuid,
                spaceSlug: chartWithDefaults.spaceSlug,
                subjectType: 'SavedChart',
                action: 'update',
                metadata: { savedChartUuid: chart.uuid },
                errorMessage: `You don't have access to update chart "${slug}"`,
            });
        }

        if (!canUploadAnyContent) {
            await this.assertCanUploadCustomMetricSql({
                account: options.account ?? fromSession(user),
                auditedAbility,
                project,
                chart: chartWithDefaults,
                getSavedChart: async () =>
                    currentChart ??
                    (await this.savedChartModel.get(chart.uuid)),
            });
        }

        const { space } = await this.getOrCreateSpace(
            projectUuid,
            chartWithDefaults.spaceSlug,
            user,
            skipSpaceCreate,
            undefined,
            spaceNames,
            allowSpaceCreate,
        );
        if (space.uuid !== targetSpace?.uuid) {
            await this.assertSpaceContentAccess({
                userUuid: user.userUuid,
                auditedAbility,
                action: 'update',
                subjectType: 'SavedChart',
                spaceUuids: [space.uuid],
                metadata: { savedChartUuid: chart.uuid },
                errorMessage: `You don't have access to update chart "${slug}"`,
            });
        }

        const { promotedChart, upstreamChart } =
            await this.promoteService.getPromoteCharts(
                user,
                projectUuid, // We use the same projectUuid for both promoted and upstream
                chart.uuid,
                true, // includeOrphanChartsWithinDashboard
                chart, // upstream === promoted project, reuse the chart we already loaded
            );
        const updatedChart = {
            ...promotedChart,
            chart: {
                ...promotedChart.chart,
                ...chartWithDefaults,
                slug: chart.slug,
                projectUuid,
                organizationUuid: project.organizationUuid,
            },
        };

        //  we force the new space on the upstreamChart
        if (upstreamChart.chart) upstreamChart.chart.spaceUuid = space.uuid;
        let promotionChanges: PromotionChanges =
            await this.promoteService.getChartChanges(
                updatedChart,
                upstreamChart,
            );
        const resolvedConfig = chartWithDefaults.chartConfig;
        const existingConfig = promotedChart.chart.chartConfig;
        const vizBindingChanged =
            resolvedConfig.type === ChartType.DATA_APP_VIZ &&
            (existingConfig?.type !== ChartType.DATA_APP_VIZ ||
                existingConfig.config?.dataAppVizUuid !==
                    resolvedConfig.config?.dataAppVizUuid ||
                existingConfig.config?.dataAppVizVersion !==
                    resolvedConfig.config?.dataAppVizVersion);
        // Promotion compares chart metadata and timestamps, not chart config.
        // An as-code upload can change only the resolved chart-type pin.
        if (force || vizBindingChanged) {
            promotionChanges = {
                ...promotionChanges,
                charts: promotionChanges.charts.map((c) =>
                    c.action === PromotionAction.NO_CHANGES
                        ? { ...c, action: PromotionAction.UPDATE }
                        : c,
                ),
            };
        }
        promotionChanges = await this.promoteService.upsertCharts(
            user,
            promotionChanges,
        );

        await this.syncVerification({
            user,
            projectUuid,
            organizationUuid: project.organizationUuid,
            contentType: ContentType.CHART,
            contentUuid: chart.uuid,
            verified: chartAsCode.verified,
        });

        if (mode === 'upsert') {
            await this.stampAppliedChartSnapshot(
                user,
                projectUuid,
                chart.uuid,
                syncEnabled,
                options.filePath,
            );
        }

        await this.applyDirectAccessPolicy(
            user,
            projectUuid,
            DirectAccessResourceType.CHART,
            chart.uuid,
            directAccessAssignments,
        );

        console.info(
            `Finished updating chart "${chartWithDefaults.name}" on project ${projectUuid}: ${promotionChanges.charts[0].action}`,
        );

        return promotionChanges;
    }

    async renameContentSlug(
        user: SessionUser,
        projectUuid: string,
        request: ContentSlugRenameRequest,
    ): Promise<void> {
        const { resourceType, from, to } = request;
        if (!from) {
            throw new ParameterError('The source slug must not be empty');
        }
        // Data-app slugs follow the server's own shape check
        // (isValidDataAppSlug, applied in AppGenerateService.renameAppSlug),
        // which allows more than generateSlug emits — e.g. consecutive
        // hyphens and up to 255 characters.
        if (
            resourceType !== ContentType.DATA_APP &&
            (!to ||
                to.length > MAX_CONTENT_SLUG_LENGTH ||
                generateSlug(to) !== to)
        ) {
            throw new ParameterError(
                `The target slug must contain between 1 and ${MAX_CONTENT_SLUG_LENGTH} lowercase letters, numbers, or hyphen-separated words`,
            );
        }

        const project = await this.projectModel.get(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        CoderService.checkContentAsCodeWriteAccess({
            auditedAbility,
            project,
            slug: from,
        });

        switch (resourceType) {
            case ContentType.CHART: {
                const chart = await this.savedChartModel.get(from, undefined, {
                    projectUuid,
                });
                const { inheritsFromOrgOrProject, access } =
                    await this.spacePermissionService.resolveAccess(
                        user.userUuid,
                        {
                            type: 'space',
                            spaceUuid: chart.spaceUuid,
                        },
                    );
                if (
                    auditedAbility.cannot(
                        'update',
                        subject('SavedChart', {
                            organizationUuid: project.organizationUuid,
                            projectUuid,
                            inheritsFromOrgOrProject,
                            access,
                            metadata: {
                                savedChartUuid: chart.uuid,
                                savedChartName: chart.name,
                            },
                        }),
                    )
                ) {
                    throw new ForbiddenError(
                        `You don't have access to rename chart "${from}"`,
                    );
                }
                await this.savedChartModel.renameSlug({
                    projectUuid,
                    savedChartUuid: chart.uuid,
                    from,
                    to,
                });
                return;
            }
            case ContentType.DASHBOARD: {
                const dashboard = await this.dashboardModel.getByIdOrSlug(
                    from,
                    {
                        projectUuid,
                    },
                );
                await this.assertDashboardUpdateAccess({
                    userUuid: user.userUuid,
                    auditedAbility,
                    dashboard,
                });
                await this.dashboardModel.renameSlug({
                    projectUuid,
                    dashboardUuid: dashboard.uuid,
                    from,
                    to,
                });
                return;
            }
            case ContentType.DATA_APP: {
                // Permission checks (manage on the app, registry guard) live
                // in AppGenerateService.renameAppSlug.
                const appGenerateService = this.getAppGenerateService?.();
                if (!appGenerateService) {
                    throw new NotImplementedError(
                        'Data apps are not available on this instance',
                    );
                }
                await appGenerateService.renameAppSlug(user, projectUuid, {
                    from,
                    to,
                });
                return;
            }
            case ContentType.SPACE:
            case ContentType.DOCUMENT:
            case ContentType.COMPOSER_CHART:
                throw new NotImplementedError(
                    `Slug renaming is not supported for resource type "${resourceType}" yet`,
                );
            default:
                return assertUnreachable(
                    resourceType,
                    'Unknown content slug resource type',
                );
        }
    }

    async upsertSqlChart(
        user: SessionUser,
        projectUuid: string,
        slug: string,
        sqlChartAsCode: SqlChartAsCode,
        options: Pick<
            UpsertContentAsCodeOptions,
            | 'skipSpaceCreate'
            | 'publicSpaceCreate'
            | 'spaceNames'
            | 'mode'
            | 'account'
            | 'authorization'
        > = {},
    ): Promise<PromotionChanges> {
        await this.assertAgentUploadAllowed(
            options.account ?? null,
            user,
            projectUuid,
            sqlChartAsCode,
        );
        const {
            skipSpaceCreate,
            publicSpaceCreate,
            spaceNames,
            mode = 'upsert',
            authorization = 'content_as_code',
        } = options;
        const project = await this.projectModel.get(projectUuid);

        const agentIdentity = getContentWriteAgentIdentity({
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid,
        });
        const recordSqlWrite =
            (action: string): OnContentVersionCreated =>
            (trx, versionUuid, objectUuid) =>
                logAgentContentWrite({
                    trx,
                    model: this.agentActionLogModel,
                    projectUuid,
                    agentIdentity,
                    objectType: 'sql_chart',
                    objectUuid,
                    versionUuid,
                    action,
                });
        const auditedAbility = this.createAuditedAbility(user);
        const { allowSpaceCreate: userCanCreateSpace } =
            CoderService.checkContentAsCodeWriteAccess({
                auditedAbility,
                project,
                slug,
                authorization,
            });

        const allowSpaceCreate =
            userCanCreateSpace &&
            !(
                options.account?.authentication.type === 'oauth' &&
                options.account.authentication.agentConnectionGrant
            );
        // Default updatedAt to now when missing (e.g. user-authored YAML)
        const sqlChartWithDefaults = {
            ...sqlChartAsCode,
            updatedAt: sqlChartAsCode.updatedAt ?? new Date(),
        };

        // Access block preflight runs before any write.
        const directAccessAssignments = await this.prepareDirectAccessReplace({
            user,
            organizationUuid: project.organizationUuid,
            access: sqlChartAsCode.access,
            contentLabel: `SQL chart ${slug}`,
        });

        // Create mode treats the requested slug as a base for a new unique
        // slug instead of updating the SQL chart that already owns it.
        const sqlChartRows =
            mode === 'upsert'
                ? await this.savedSqlModel.find({
                      slugs: [slug],
                      projectUuid,
                  })
                : [];
        const existingSqlChart = sqlChartRows[0];
        const grant =
            options.account?.authentication.type === 'oauth'
                ? options.account.authentication.agentConnectionGrant
                : null;
        if (
            grant &&
            !grantAllowsCapabilities(
                grant,
                [projectUuid],
                [AgentCapability.RawSql],
            ) &&
            (existingSqlChart === undefined ||
                existingSqlChart.sql !== sqlChartAsCode.sql)
        ) {
            throw new ForbiddenError(
                'This agent connection is not approved for Raw SQL.',
            );
        }

        // SQL chart uploads mirror SavedSqlService. Check CustomSql before
        // resolving the space so a rejection cannot orphan a new space.
        const isUpdate = existingSqlChart !== undefined;
        if (
            auditedAbility.cannot(
                'manage',
                subject('CustomSql', {
                    organizationUuid: project.organizationUuid,
                    projectUuid: project.projectUuid,
                    metadata:
                        existingSqlChart !== undefined
                            ? { savedSqlUuid: existingSqlChart.saved_sql_uuid }
                            : {},
                }),
            )
        ) {
            throw new ForbiddenError(
                `You don't have permission to ${
                    isUpdate ? 'update' : 'create'
                } SQL charts in this project (content slug "${slug}")`,
            );
        }

        if (existingSqlChart !== undefined) {
            await this.assertSpaceContentAccess({
                userUuid: user.userUuid,
                auditedAbility,
                action: 'update',
                subjectType: 'SavedChart',
                spaceUuids: [existingSqlChart.space_uuid],
                metadata: { savedSqlUuid: existingSqlChart.saved_sql_uuid },
                errorMessage: `You don't have access to update Saved SQL chart "${slug}"`,
            });
        }
        if (!skipSpaceCreate) {
            await this.assertContentAccessForMissingSpace({
                user,
                auditedAbility,
                projectUuid,
                spaceSlug: sqlChartWithDefaults.spaceSlug,
                subjectType: 'SavedChart',
                action: isUpdate ? 'update' : 'create',
                metadata: {
                    savedSqlUuid: existingSqlChart?.saved_sql_uuid ?? null,
                },
                errorMessage: `You don't have access to ${isUpdate ? 'update' : 'create'} Saved SQL chart "${slug}"`,
            });
        }

        const connections = await listContentConnections(this, projectUuid);
        const warehouseConnectionUuid = resolveContentConnection(
            connections,
            sqlChartAsCode.connection,
        );
        if (
            existingSqlChart?.warehouse_connection_uuid &&
            existingSqlChart.warehouse_connection_uuid !==
                warehouseConnectionUuid
        ) {
            const currentConnection = getContentConnectionName(
                connections,
                existingSqlChart.warehouse_connection_uuid,
            );
            throw new ParameterError(
                `The connection of SQL chart "${slug}" is "${currentConnection}" and cannot change on upload. Move it in the SQL runner, then download it again.`,
            );
        }
        const binding: SqlChartConnectionBinding | undefined =
            connections.length > 0
                ? { kind: 'connection', warehouseConnectionUuid }
                : undefined;

        const { space, created: spaceCreated } = await this.getOrCreateSpace(
            projectUuid,
            sqlChartAsCode.spaceSlug,
            user,
            skipSpaceCreate,
            publicSpaceCreate,
            spaceNames,
            allowSpaceCreate,
        );

        const savedChartAction = isUpdate ? 'update' : 'create';
        await this.assertSpaceContentAccess({
            userUuid: user.userUuid,
            auditedAbility,
            action: savedChartAction,
            subjectType: 'SavedChart',
            spaceUuids: [
                space.uuid,
                ...(existingSqlChart ? [existingSqlChart.space_uuid] : []),
            ],
            metadata: {
                savedSqlUuid: existingSqlChart?.saved_sql_uuid ?? null,
            },
            errorMessage: `You don't have access to ${savedChartAction} Saved SQL chart "${slug}"`,
        });

        if (existingSqlChart === undefined) {
            // Create new SQL chart
            this.logger.info(
                `Creating SQL chart "${sqlChartAsCode.name}" on project ${projectUuid}`,
            );

            const sqlChartToCreate = {
                name: sqlChartAsCode.name,
                description: sqlChartAsCode.description,
                sql: sqlChartAsCode.sql,
                limit: sqlChartAsCode.limit,
                config: sqlChartAsCode.config,
                spaceUuid: space.uuid,
                slug: sqlChartAsCode.slug, // Force the slug from the YAML file
            };
            const created = await this.savedSqlModel.create(
                user.userUuid,
                projectUuid,
                sqlChartToCreate,
                binding,
                { slugMode: mode === 'create' ? 'unique' : 'exact' },
                agentIdentity,
                recordSqlWrite('create'),
            );
            const { savedSqlUuid, slug: createdSlug } = created;

            this.logger.info(
                `Finished creating SQL chart "${sqlChartAsCode.name}" on project ${projectUuid}`,
            );

            // SQL charts do not record Git-backed snapshots yet because their
            // positional upsert arguments do not carry sync settings.
            await this.stampAppliedSqlChartSnapshot(
                user,
                projectUuid,
                createdSlug,
                false,
            );

            // Note: We use a minimal object for the promotion changes since SQL charts
            // don't have the same structure as regular charts. The CLI only uses the action.
            const promotionChanges: PromotionChanges = {
                charts: [
                    {
                        action: PromotionAction.CREATE,
                        data: {
                            uuid: savedSqlUuid,
                            name: sqlChartAsCode.name,
                            slug: createdSlug,
                            spaceSlug: sqlChartAsCode.spaceSlug,
                        } as PromotionChanges['charts'][0]['data'],
                    },
                ],
                spaces: spaceCreated
                    ? [{ action: PromotionAction.CREATE, data: space }]
                    : [],
                dashboards: [],
            };
            await this.applyDirectAccessPolicy(
                user,
                projectUuid,
                DirectAccessResourceType.SQL_CHART,
                savedSqlUuid,
                directAccessAssignments,
            );
            return promotionChanges;
        }

        // Update existing SQL chart
        this.logger.info(
            `Updating SQL chart "${sqlChartAsCode.name}" on project ${projectUuid}`,
        );

        const versionedData = {
            sql: sqlChartAsCode.sql,
            limit: sqlChartAsCode.limit,
            config: sqlChartAsCode.config,
        };
        const hasVersionedChanges =
            existingSqlChart.sql !== versionedData.sql ||
            existingSqlChart.limit !== versionedData.limit ||
            !isEqual(existingSqlChart.config, versionedData.config) ||
            existingSqlChart.warehouse_connection_uuid !==
                warehouseConnectionUuid;

        const sqlChartUpdate = {
            userUuid: user.userUuid,
            savedSqlUuid: existingSqlChart.saved_sql_uuid,
            sqlChart: {
                unversionedData: {
                    name: sqlChartAsCode.name,
                    description: sqlChartAsCode.description,
                    spaceUuid: space.uuid,
                },
                ...(hasVersionedChanges ? { versionedData } : {}),
            },
        };
        await this.savedSqlModel.update(
            sqlChartUpdate,
            binding,
            agentIdentity,
            recordSqlWrite('update'),
        );

        this.logger.info(
            `Finished updating SQL chart "${sqlChartAsCode.name}" on project ${projectUuid}`,
        );

        // See the create-path comment above: no sync support for SQL charts yet.
        await this.stampAppliedSqlChartSnapshot(user, projectUuid, slug, false);

        const promotionChanges: PromotionChanges = {
            charts: [
                {
                    action: PromotionAction.UPDATE,
                    data: {
                        uuid: existingSqlChart.saved_sql_uuid,
                        name: sqlChartAsCode.name,
                        slug: sqlChartAsCode.slug,
                        spaceSlug: sqlChartAsCode.spaceSlug,
                    } as PromotionChanges['charts'][0]['data'],
                },
            ],
            spaces: spaceCreated
                ? [{ action: PromotionAction.CREATE, data: space }]
                : [],
            dashboards: [],
        };
        await this.applyDirectAccessPolicy(
            user,
            projectUuid,
            DirectAccessResourceType.SQL_CHART,
            existingSqlChart.saved_sql_uuid,
            directAccessAssignments,
        );
        return promotionChanges;
    }

    private async findAccessibleSpace(
        projectUuid: string,
        spaceSlug: string,
        user: SessionUser,
    ): Promise<SpaceSummaryBase | undefined> {
        const [space] = await this.spaceModel.find({
            path: getLtreePathFromContentAsCodePath(spaceSlug),
            projectUuid,
        });

        if (
            space !== undefined &&
            !(await this.spacePermissionService.can('view', user, space.uuid))
        ) {
            throw new ForbiddenError(
                `You don't have access to the private space "${spaceSlug}"`,
            );
        }

        return space;
    }

    private async getClosestAncestorSpaceAccessContext(
        userUuid: string,
        projectUuid: string,
        spaceSlug: string,
    ) {
        const spaceUuid = await this.spaceModel.findClosestAncestorByPath({
            path: getLtreePathFromContentAsCodePath(spaceSlug),
            projectUuid,
        });
        if (spaceUuid === null) return undefined;

        const accessContexts =
            await this.spacePermissionService.resolveAccessBatch(userUuid, [
                { type: 'space', spaceUuid },
            ]);
        // One result per target, input-ordered — the contract guarantees it.
        return accessContexts[0]?.context;
    }

    // Broad content-as-code grants bypass SQL checks, not content/space access.
    private static checkContentAsCodeWriteAccess({
        auditedAbility,
        project,
        slug,
        authorization = 'content_as_code',
    }: {
        auditedAbility: ReturnType<CoderService['createAuditedAbility']>;
        project: Pick<
            Project,
            | 'projectUuid'
            | 'organizationUuid'
            | 'upstreamProjectUuid'
            | 'type'
            | 'createdByUserUuid'
        >;
        slug: string;
        authorization?: ContentWriteAuthorization;
    }): { canUploadAnyContent: boolean; allowSpaceCreate: boolean } {
        const contentAsCodeSubject = subject('ContentAsCode', {
            projectUuid: project.projectUuid,
            organizationUuid: project.organizationUuid,
            upstreamProjectUuid: project.upstreamProjectUuid,
            type: project.type,
            createdByUserUuid: project.createdByUserUuid,
            metadata: { slug },
        });
        const canUploadAnyContent = auditedAbility.can(
            'manage',
            contentAsCodeSubject,
        );
        if (
            authorization === 'content_as_code' &&
            auditedAbility.cannot('create', contentAsCodeSubject)
        ) {
            throw new ForbiddenError(
                `You don't have permission to upload content as code to this project (content slug "${slug}")`,
            );
        }
        const allowSpaceCreate = auditedAbility.can(
            'create',
            subject('Space', {
                organizationUuid: project.organizationUuid,
                projectUuid: project.projectUuid,
            }),
        );
        return { canUploadAnyContent, allowSpaceCreate };
    }

    private async assertSpaceContentAccess({
        userUuid,
        auditedAbility,
        action,
        subjectType,
        spaceUuids,
        metadata,
        errorMessage,
        accessContexts,
    }: {
        userUuid: string;
        auditedAbility: ReturnType<CoderService['createAuditedAbility']>;
        action: 'create' | 'update';
        subjectType: 'SavedChart' | 'Dashboard';
        spaceUuids: string[];
        metadata?: ContentAsCodeSpaceContentMetadata;
        errorMessage: string;
        // Pre-fetched contexts to avoid refetching for the same spaces
        accessContexts?: Awaited<
            ReturnType<SpacePermissionService['resolveAccessBatch']>
        >;
    }): Promise<void> {
        const uniqueSpaceUuids = [...new Set(spaceUuids)];
        if (uniqueSpaceUuids.length === 0) return;
        const spaceAccessContexts =
            accessContexts ??
            (await this.spacePermissionService.resolveAccessBatch(
                userUuid,
                uniqueSpaceUuids.map((spaceUuid) => ({
                    type: 'space' as const,
                    spaceUuid,
                })),
            ));
        // Coverage is checked by key, not by count: every REQUESTED space must
        // have resolved a context, so a pre-fetched batch for a different (but
        // equally sized) set of spaces can never satisfy the check.
        const contextBySpaceUuid = new Map(
            spaceAccessContexts.map(({ target, context }) => [
                target.spaceUuid,
                context,
            ]),
        );
        const resolvedContexts = uniqueSpaceUuids.flatMap((spaceUuid) => {
            const context = contextBySpaceUuid.get(spaceUuid);
            return context ? [{ context, spaceUuid }] : [];
        });
        const lacksAccess =
            resolvedContexts.length !== uniqueSpaceUuids.length ||
            auditedAbility
                .canBulk(
                    action,
                    resolvedContexts.map(({ context, spaceUuid }) =>
                        subject(subjectType, {
                            ...context,
                            metadata: {
                                spaceUuid,
                                ...(metadata ?? {}),
                            },
                        }),
                    ),
                )
                .some((allowed) => !allowed);
        if (lacksAccess) {
            throw new ForbiddenError(errorMessage);
        }
    }

    // Authorize the closest existing ancestor before creating missing spaces.
    private async assertContentAccessForMissingSpace({
        user,
        auditedAbility,
        projectUuid,
        spaceSlug,
        subjectType,
        action = 'create',
        metadata,
        errorMessage,
    }: {
        user: SessionUser;
        auditedAbility: ReturnType<CoderService['createAuditedAbility']>;
        projectUuid: string;
        spaceSlug: string;
        subjectType: 'SavedChart' | 'Dashboard';
        action?: 'create' | 'update';
        metadata?: ContentAsCodeSpaceContentMetadata;
        errorMessage: string;
    }): Promise<void> {
        const targetSpace = await this.findAccessibleSpace(
            projectUuid,
            spaceSlug,
            user,
        );
        if (targetSpace !== undefined) return;
        const ancestorSpaceAccessContext =
            await this.getClosestAncestorSpaceAccessContext(
                user.userUuid,
                projectUuid,
                spaceSlug,
            );
        if (
            ancestorSpaceAccessContext !== undefined &&
            auditedAbility.cannot(
                action,
                subject(subjectType, {
                    ...ancestorSpaceAccessContext,
                    ...(metadata !== undefined ? { metadata } : {}),
                }),
            )
        ) {
            throw new ForbiddenError(errorMessage);
        }
    }

    // Tiles reference charts by slug with no permission filter; ensure the
    // caller can view every referenced chart in its own space.
    private async assertTileChartsViewAccess({
        userUuid,
        auditedAbility,
        projectUuid,
        tiles,
    }: {
        userUuid: string;
        auditedAbility: ReturnType<CoderService['createAuditedAbility']>;
        projectUuid: string;
        tiles: DashboardAsCode['tiles'];
    }): Promise<void> {
        const chartSlugs = tiles.reduce<string[]>((acc, tile) => {
            if (!isAnyChartTile(tile) || tile.properties.chartSlug == null) {
                return acc;
            }
            return [...acc, tile.properties.chartSlug];
        }, []);
        const composerChartSlugs = tiles.flatMap((tile) =>
            tile.type === DashboardTileTypes.COMPOSER_CHART &&
            tile.properties.chartSlug !== null
                ? [tile.properties.chartSlug]
                : [],
        );
        if (chartSlugs.length === 0 && composerChartSlugs.length === 0) return;

        const [charts, sqlChartRows, composerCharts] = await Promise.all([
            chartSlugs.length === 0
                ? []
                : this.savedChartModel.find({
                      slugs: chartSlugs,
                      projectUuid,
                      excludeChartsSavedInDashboard: false,
                      includeOrphanChartsWithinDashboard: true,
                  }),
            chartSlugs.length === 0
                ? []
                : this.savedSqlModel.find({
                      slugs: chartSlugs,
                      projectUuid,
                  }),
            composerChartSlugs.length === 0
                ? []
                : this.composerChartModel.findBySlugs(
                      projectUuid,
                      composerChartSlugs,
                  ),
        ]);
        const referencedCharts = [
            // A dashboard's own chart is checked with the dashboard
            ...composerCharts.flatMap(({ slug, uuid, owner }) =>
                owner.type === 'space'
                    ? [
                          {
                              slug,
                              spaceUuid: owner.spaceUuid,
                              metadata: { composerChartUuid: uuid, owner },
                          },
                      ]
                    : [],
            ),
            ...charts.map((chart) => ({
                slug: chart.slug,
                spaceUuid: chart.spaceUuid,
                metadata: { savedChartUuid: chart.uuid },
            })),
            ...sqlChartRows.map((row) => ({
                slug: row.slug,
                spaceUuid: row.space_uuid,
                metadata: { savedSqlUuid: row.saved_sql_uuid },
            })),
        ];
        if (referencedCharts.length === 0) return;

        const uniqueSpaceUuids = [
            ...new Set(referencedCharts.map((chart) => chart.spaceUuid)),
        ];
        const resolvedSpaceContexts =
            await this.spacePermissionService.resolveAccessBatch(
                userUuid,
                uniqueSpaceUuids.map((spaceUuid) => ({
                    type: 'space' as const,
                    spaceUuid,
                })),
            );
        const spaceAccessContexts = spaceContextsByUuid(resolvedSpaceContexts);
        const chartsWithContext = referencedCharts.flatMap((chart) => {
            const context = spaceAccessContexts[chart.spaceUuid];
            return context ? [{ chart, context }] : [];
        });
        const accessResults = auditedAbility.canBulk(
            'view',
            chartsWithContext.map(({ chart, context }) =>
                subject('SavedChart', {
                    ...context,
                    metadata: chart.metadata,
                }),
            ),
        );
        const inaccessibleChartSlugs = [
            ...referencedCharts
                .filter(
                    (chart) =>
                        spaceAccessContexts[chart.spaceUuid] === undefined,
                )
                .map((chart) => chart.slug),
            ...chartsWithContext
                .filter((_, index) => !accessResults[index])
                .map(({ chart }) => chart.slug),
        ];
        if (inaccessibleChartSlugs.length > 0) {
            throw new ForbiddenError(
                `You don't have access to chart(s) referenced by this dashboard: ${inaccessibleChartSlugs.join(
                    ', ',
                )}`,
            );
        }
    }

    private async assertDashboardUpdateAccess({
        userUuid,
        auditedAbility,
        dashboard,
        additionalSpaceUuids = [],
    }: {
        userUuid: string;
        auditedAbility: ReturnType<CoderService['createAuditedAbility']>;
        dashboard: { uuid: string; slug: string; spaceUuid: string | null };
        additionalSpaceUuids?: string[];
    }): Promise<void> {
        if (!dashboard.spaceUuid) {
            throw new ForbiddenError(
                `You don't have access to update dashboard "${dashboard.slug}"`,
            );
        }
        await this.assertSpaceContentAccess({
            userUuid,
            auditedAbility,
            action: 'update',
            subjectType: 'Dashboard',
            spaceUuids: [dashboard.spaceUuid, ...additionalSpaceUuids],
            metadata: { dashboardUuid: dashboard.uuid },
            errorMessage: `You don't have access to update dashboard "${dashboard.slug}"`,
        });
    }

    async getOrCreateSpace(
        projectUuid: string,
        spaceSlug: string,
        user: SessionUser,
        skipSpaceCreate?: boolean,
        publicSpaceCreate?: boolean,
        spaceNames?: Record<string, string>,
        allowSpaceCreate = false,
    ): Promise<{ space: SpaceSummaryBase; created: boolean }> {
        const existingSpace = await this.findAccessibleSpace(
            projectUuid,
            spaceSlug,
            user,
        );

        if (existingSpace !== undefined) {
            return { space: existingSpace, created: false };
        }
        if (skipSpaceCreate) {
            throw new NotFoundError(
                `Space ${spaceSlug} does not exist, skipping creation`,
            );
        }
        if (!allowSpaceCreate) {
            throw new ForbiddenError(
                `You don't have access to create space "${spaceSlug}"`,
            );
        }
        const path = getLtreePathFromContentAsCodePath(spaceSlug);

        const closestAncestorSpaceUuid =
            await this.spaceModel.findClosestAncestorByPath({
                path,
                projectUuid,
            });

        const closestAncestorSpace = closestAncestorSpaceUuid
            ? await this.spaceModel.getSpaceSummary(closestAncestorSpaceUuid)
            : null;

        const remainingPath = path
            .replace(closestAncestorSpace?.path ?? '', '') // remove the closest ancestor path
            .replace(/^\./, '') // remove the leading dot
            .split('.');

        let parentSpaceUuid = closestAncestorSpaceUuid;
        let parentPath = closestAncestorSpace?.path ?? '';
        const inheritParentPermissions =
            closestAncestorSpace?.inheritParentPermissions ??
            publicSpaceCreate === true;
        const newSpaces: Omit<
            Space,
            | 'queries'
            | 'dashboards'
            | 'access'
            | 'groupsAccess'
            | 'childSpaces'
            | 'inheritsFromOrgOrProject'
        >[] = [];

        for await (const currentPath of remainingPath) {
            if (!parentPath) {
                parentPath = currentPath;
            } else {
                parentPath = `${parentPath}.${currentPath}`;
            }

            // Use the original space name from space definition files if available,
            // otherwise fall back to deriving a name from the slug path segment
            const spaceName =
                spaceNames?.[getContentAsCodePathFromLtreePath(parentPath)] ??
                friendlyName(currentPath);

            const newSpace = await this.spaceModel.createSpace(
                {
                    inheritParentPermissions,
                    name: spaceName,
                    parentSpaceUuid,
                },
                {
                    projectUuid,
                    userId: user.userId,
                    path: parentPath,
                },
            );

            await logAgentContentWrite({
                model: this.agentActionLogModel,
                agentIdentity: getContentWriteAgentIdentity({
                    userUuid: user.userUuid,
                    organizationUuid: user.organizationUuid,
                }),
                projectUuid,
                objectType: 'space',
                objectUuid: newSpace.uuid,
                versionUuid: null,
                action: 'create',
            });
            if (!newSpace.inheritParentPermissions) {
                if (parentSpaceUuid) {
                    const [ctx, groupsAccess] = await Promise.all([
                        this.spacePermissionService.getAllSpaceAccessContext(
                            parentSpaceUuid,
                        ),
                        this.spacePermissionService.getGroupAccess(
                            parentSpaceUuid,
                        ),
                    ]);

                    const userAccessPromises = ctx.access
                        .filter((a) => a.hasDirectAccess)
                        .map((a) =>
                            this.spaceModel.addSpaceAccess(
                                newSpace.uuid,
                                a.userUuid,
                                a.role,
                            ),
                        );

                    const groupAccessPromises = groupsAccess.map(
                        (groupAccess) =>
                            this.spaceModel.addSpaceGroupAccess(
                                newSpace.uuid,
                                groupAccess.groupUuid,
                                groupAccess.spaceRole,
                            ),
                    );

                    await Promise.all([
                        ...userAccessPromises,
                        ...groupAccessPromises,
                    ]);
                } else {
                    await this.spaceModel.addSpaceAccess(
                        newSpace.uuid,
                        user.userUuid,
                        SpaceMemberRole.ADMIN,
                    );
                }
            }

            parentSpaceUuid = newSpace.uuid;

            newSpaces.push(newSpace);
        }

        return {
            space: {
                ...newSpaces[newSpaces.length - 1],
                chartCount: 0,
                dashboardCount: 0,
                childSpaceCount: 0,
                appCount: 0,
                documentCount: 0,
            },
            created: true,
        };
    }

    // Definitions of the parameters the tiles can use: project ones, plus each saved chart's explore
    private async getTileParameterDefinitions(
        projectUuid: string,
        keys: string[],
    ): Promise<ParameterDefinitions> {
        const projectParameters = this.projectService
            ? await this.projectService.projectParametersModel.find(projectUuid)
            : [];
        const tableNames = [
            ...new Set(
                keys.flatMap((key) => {
                    const separator = key.indexOf('.');
                    return separator < 0 ? [] : [key.slice(0, separator)];
                }),
            ),
        ];
        const explores = await this.projectModel.findExploresFromCache(
            projectUuid,
            'name',
            [...new Set(tableNames)],
        );
        return Object.values(explores)
            .filter((explore): explore is Explore => !isExploreError(explore))
            .reduce<ParameterDefinitions>(
                (acc, explore) => ({
                    ...acc,
                    ...getAvailableParameterDefinitions(
                        projectParameters,
                        explore,
                    ),
                }),
                Object.fromEntries(
                    projectParameters.map(({ name, config }) => [name, config]),
                ),
            );
    }

    /** Composer tiles name charts by slug among composer charts only; see resolveComposerChartTiles. */
    private async resolveUploadedComposerChartTiles(
        user: SessionUser,
        project: Pick<Project, 'projectUuid' | 'organizationUuid'>,
        tiles: DashboardTileWithSlug[],
        existingDashboard: DashboardDAO | undefined,
    ): Promise<DashboardTileWithSlug[]> {
        const slugs = tiles.flatMap((tile) =>
            tile.type === DashboardTileTypes.COMPOSER_CHART &&
            typeof tile.properties.chartSlug === 'string'
                ? [tile.properties.chartSlug]
                : [],
        );
        if (
            !tiles.some(
                (tile) => tile.type === DashboardTileTypes.COMPOSER_CHART,
            )
        )
            return tiles;
        const charts = await this.composerChartModel.findBySlugs(
            project.projectUuid,
            slugs,
        );
        return resolveComposerChartTiles(tiles, {
            charts: new Map(charts.map((chart) => [chart.slug, chart])),
            dashboardUuid: existingDashboard?.uuid ?? null,
            flagEnabled: await this.composerChartService.isEnabled({
                userUuid: user.userUuid,
                organizationUuid: project.organizationUuid,
            }),
            shownTilesByChartUuid: (existingDashboard?.tiles ?? []).reduce(
                (counts, tile) => {
                    if (!isDashboardComposerChartTile(tile)) return counts;
                    const { composerChartUuid } = tile.properties;
                    return counts.set(
                        composerChartUuid,
                        (counts.get(composerChartUuid) ?? 0) + 1,
                    );
                },
                new Map<string | null, number>(),
            ),
        });
    }

    async upsertDashboard(
        user: SessionUser,
        projectUuid: string,
        slug: string,
        dashboardAsCode: DashboardAsCode,
        options: UpsertContentAsCodeOptions = {},
    ): Promise<DashboardAsCodeUpsertResult> {
        await this.assertAgentUploadAllowed(
            options.account ?? null,
            user,
            projectUuid,
            dashboardAsCode,
        );
        const {
            skipSpaceCreate,
            publicSpaceCreate,
            spaceNames,
            mode = 'upsert',
            authorization = 'content_as_code',
        } = options;
        const shouldUpdateExistingContent = mode === 'upsert';
        const shouldUseExactSlug = mode === 'upsert';
        const syncEnabled = await this.resolveSyncEnabled(projectUuid, options);
        const project = await this.projectModel.get(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        const { allowSpaceCreate: userCanCreateSpace } =
            CoderService.checkContentAsCodeWriteAccess({
                auditedAbility,
                project,
                slug,
                authorization,
            });

        const allowSpaceCreate =
            userCanCreateSpace &&
            !(
                options.account?.authentication.type === 'oauth' &&
                options.account.authentication.agentConnectionGrant
            );
        // Default optional fields when missing (e.g. user-authored YAML)
        let dashboardWithDefaults = {
            ...dashboardAsCode,
            updatedAt: dashboardAsCode.updatedAt ?? new Date(),
            filters: {
                dimensions: dashboardAsCode.filters?.dimensions ?? [],
                metrics: dashboardAsCode.filters?.metrics ?? [],
                tableCalculations:
                    dashboardAsCode.filters?.tableCalculations ?? [],
            },
        };

        // Access block preflight runs before any write.
        const directAccessAssignments = await this.prepareDirectAccessReplace({
            user,
            organizationUuid: project.organizationUuid,
            access: dashboardAsCode.access,
            contentLabel: `Dashboard ${slug}`,
        });

        // Create mode treats the requested slug as a base for a new unique
        // slug instead of updating content that already owns it.
        const [dashboardSummary] = shouldUpdateExistingContent
            ? await this.dashboardModel.find({
                  slug,
                  projectUuid,
              })
            : [undefined];
        const existingDashboard = dashboardSummary
            ? await this.dashboardModel.getByIdOrSlug(dashboardSummary.uuid)
            : undefined;
        let controlsEnabled = true;
        const hasParameterControls =
            dashboardWithDefaults.config?.parameterControls !== undefined ||
            existingDashboard?.config?.parameterControls !== undefined;
        if (
            hasParameterControls ||
            dashboardWithDefaults.config?.controlOrder !== undefined ||
            existingDashboard?.config?.controlOrder !== undefined ||
            dashboardWithDefaults.config?.controlSections !== undefined ||
            existingDashboard?.config?.controlSections !== undefined ||
            [
                ...dashboardWithDefaults.filters.dimensions,
                ...dashboardWithDefaults.filters.metrics,
                ...dashboardWithDefaults.filters.tableCalculations,
            ].some((filter) => filter.slug !== undefined) ||
            dashboardWithDefaults.config?.dateZoomConfig?.controls?.some(
                (control) => control.slug !== undefined,
            )
        ) {
            const enabled =
                await this.dashboardService.areDashboardControlsEnabled(
                    user,
                    project.organizationUuid,
                );
            controlsEnabled = enabled;
            if (!enabled && hasParameterControls) {
                const { parameterControls: _ignored, ...config } =
                    dashboardWithDefaults.config ?? {
                        isDateZoomDisabled: false,
                    };
                dashboardWithDefaults = {
                    ...dashboardWithDefaults,
                    config: {
                        ...config,
                        ...(existingDashboard?.config?.parameterControls !==
                            undefined && {
                            parameterControls:
                                existingDashboard.config.parameterControls,
                        }),
                    },
                };
            }
        }
        const dashboardWithResolvedSections = getDashboardWithSectionIds(
            dashboardWithDefaults,
            existingDashboard?.config,
            controlsEnabled,
        );
        const { tabs: tabsWithUuids, tabUuidsBySlug } =
            CoderService.convertTabsWithSlugsToUuids(
                dashboardWithResolvedSections.tabs,
                existingDashboard?.tabs,
            );
        let dashboardWithResolvedTabs = {
            ...dashboardWithResolvedSections,
            tabs: tabsWithUuids,
        };
        const { tiles: resolvedTiles, warnings: tileWarnings } =
            await this.convertTileWithSlugsToUuids(
                projectUuid,
                dashboardWithResolvedTabs.tiles,
                tabUuidsBySlug,
            );
        const tilesWithUuids = preserveDashboardTileUuids(
            await this.resolveUploadedComposerChartTiles(
                user,
                project,
                resolvedTiles,
                existingDashboard,
            ),
            existingDashboard?.tiles ?? [],
        );
        if (!existingDashboard) {
            assertDashboardWithinLimits(
                { tiles: tilesWithUuids, tabs: tabsWithUuids },
                this.lightdashConfig.dashboard,
                null,
            );
        }
        await this.assertTileChartsViewAccess({
            userUuid: user.userUuid,
            auditedAbility,
            projectUuid,
            tiles: dashboardWithDefaults.tiles,
        });

        if (controlsEnabled)
            assertValidFilterSlugs([
                ...dashboardWithDefaults.filters.dimensions,
                ...dashboardWithDefaults.filters.metrics,
            ]);
        const dashboardFilters = CoderService.getFiltersWithTileUuids(
            dashboardWithResolvedTabs,
            tilesWithUuids,
            existingDashboard?.filters,
        );
        let dashboardConfig: DashboardConfig | undefined;
        if (dashboardWithResolvedTabs.config) {
            const { dateZoomConfig: portableDateZoom, ...portableConfig } =
                dashboardWithResolvedTabs.config;
            const {
                parameterControls: portableControls,
                controlOrder: _portableOrder,
                ...config
            } = CoderService.getConfigWithDateZoomTileUuids(
                {
                    ...portableConfig,
                    ...(portableDateZoom && {
                        dateZoomConfig: getDateZoomConfigWithoutSlugs(
                            portableDateZoom,
                            controlsEnabled,
                        ),
                    }),
                },
                tilesWithUuids,
            );
            const existingControls =
                existingDashboard?.config?.parameterControls;
            dashboardConfig = controlsEnabled
                ? getConfigWithParameterControlTileUuids(
                      {
                          ...config,
                          ...(portableControls !== undefined && {
                              parameterControls: getParameterControlsWithIds(
                                  portableControls,
                                  existingControls ?? [],
                              ),
                          }),
                      },
                      tilesWithUuids,
                  )
                : { ...config, parameterControls: existingControls };
        }
        // Flag on, the file's order is declarative: absent resets to the default order
        const fileOrder = dashboardWithResolvedTabs.config?.controlOrder;
        let controlOrder = existingDashboard?.config?.controlOrder;
        if (controlsEnabled) {
            const sources = {
                filters: dashboardFilters,
                parameterControls: dashboardConfig?.parameterControls ?? [],
                sections: dashboardConfig?.controlSections ?? [],
                dateZoomControls:
                    dashboardConfig?.dateZoomConfig?.controls ?? [],
            };
            // An empty list renders like no list, so it isn't stored
            controlOrder =
                fileOrder === undefined || fileOrder.length === 0
                    ? undefined
                    : getControlOrderWithIds(
                          fileOrder,
                          getUploadedControlSlugs(
                              {
                                  filters: [
                                      ...(dashboardWithResolvedTabs.filters
                                          ?.dimensions ?? []),
                                      ...(dashboardWithResolvedTabs.filters
                                          ?.metrics ?? []),
                                  ],
                                  parameterControls:
                                      dashboardWithResolvedTabs.config
                                          ?.parameterControls ?? [],
                                  sections:
                                      dashboardWithDefaults.config
                                          ?.controlSections ?? [],
                                  dateZoomControls:
                                      dashboardWithResolvedTabs.config
                                          ?.dateZoomConfig?.controls ?? [],
                              },
                              sources,
                          ),
                      );
        }
        if (dashboardConfig || controlOrder !== undefined) {
            dashboardConfig = {
                ...(dashboardConfig ?? { isDateZoomDisabled: false }),
                ...(controlOrder !== undefined && { controlOrder }),
            };
        }
        if (controlsEnabled && dashboardConfig?.parameterControls) {
            const tileSlugs = getTileSlugsByUuid(tilesWithUuids);
            const definitions = await this.getTileParameterDefinitions(
                projectUuid,
                [...getControlledKeys(dashboardConfig.parameterControls)],
            );
            assertValidParameterControls(
                dashboardConfig.parameterControls,
                definitions,
                (tileUuid) => tileSlugs.get(tileUuid) ?? tileUuid,
            );
            for (const control of dashboardConfig.parameterControls) {
                const known = Object.keys(control.parameters).flatMap((key) =>
                    definitions[key] ? [definitions[key]] : [],
                );
                if (
                    known.some(
                        (definition) =>
                            !isParameterCompatible(known[0], definition) ||
                            !isParameterCompatible(definition, known[0]),
                    )
                ) {
                    throw new ParameterError(
                        `Parameter control ${control.label ?? control.id} has incompatible options`,
                    );
                }
                if (
                    control.value !== null &&
                    known.some(
                        (definition) =>
                            !isEqual(
                                getAllowedParameterValue(
                                    definition,
                                    control.value!,
                                ),
                                control.value,
                            ),
                    )
                ) {
                    throw new ParameterError(
                        `Parameter control ${control.label ?? control.id} has a value outside its allowed options`,
                    );
                }
            }
            dashboardWithResolvedTabs = {
                ...dashboardWithResolvedTabs,
                parameters: getParameterMirror(
                    dashboardConfig.parameterControls,
                ),
            };
        }
        // If chart does not exist, we can't use promoteService,
        // since it relies on information that's not available in ChartAsCode, and other uuids
        if (dashboardSummary === undefined) {
            await this.assertContentAccessForMissingSpace({
                user,
                auditedAbility,
                projectUuid,
                spaceSlug: dashboardWithDefaults.spaceSlug,
                subjectType: 'Dashboard',
                errorMessage: `You don't have access to create dashboards in space "${dashboardWithDefaults.spaceSlug}"`,
            });

            const { space, created: spaceCreated } =
                await this.getOrCreateSpace(
                    projectUuid,
                    dashboardWithDefaults.spaceSlug,
                    user,
                    skipSpaceCreate,
                    publicSpaceCreate,
                    spaceNames,
                    allowSpaceCreate,
                );
            await this.assertSpaceContentAccess({
                userUuid: user.userUuid,
                auditedAbility,
                action: 'create',
                subjectType: 'Dashboard',
                spaceUuids: [space.uuid],
                errorMessage: `You don't have access to create dashboards in space "${dashboardWithDefaults.spaceSlug}"`,
            });

            const agentIdentity = getContentWriteAgentIdentity({
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid ?? null,
            });
            let newDashboard = await this.dashboardModel.create(
                space.uuid,
                {
                    ...dashboardWithResolvedTabs,
                    tiles: tilesWithUuids,
                    forceSlug: shouldUseExactSlug,
                    filters: dashboardFilters,
                    config: dashboardConfig,
                    // ownerEmail, synced below, can still reassign or clear it
                    ownerUserUuid:
                        DashboardService.getDefaultOwnerUserUuid(user),
                },
                user,
                projectUuid,
                agentIdentity,
                (trx, versionUuid, objectUuid) =>
                    logAgentContentWrite({
                        trx,
                        model: this.agentActionLogModel,
                        projectUuid,
                        agentIdentity,
                        objectType: 'dashboard',
                        objectUuid,
                        versionUuid,
                        action: 'create',
                    }),
            );

            if (hasChartsInDashboard(newDashboard)) {
                const copiedTiles = await Promise.all(
                    newDashboard.tiles.map(async (tile) => {
                        if (
                            !isDashboardChartTileType(tile) ||
                            !tile.properties.belongsToDashboard ||
                            !tile.properties.savedChartUuid
                        ) {
                            return tile;
                        }
                        const savedChartUuid =
                            await this.dashboardService.duplicateChartForDashboard(
                                {
                                    user,
                                    projectUuid,
                                    dashboardUuid: newDashboard.uuid,
                                    chartUuid: tile.properties.savedChartUuid,
                                },
                            );
                        return {
                            ...tile,
                            properties: { ...tile.properties, savedChartUuid },
                        };
                    }),
                );
                newDashboard = await this.dashboardModel.addVersion(
                    newDashboard.uuid,
                    { ...newDashboard, tiles: copiedTiles },
                    user,
                    projectUuid,
                    undefined,
                    agentIdentity,
                    (trx, versionUuid, objectUuid) =>
                        logAgentContentWrite({
                            trx,
                            model: this.agentActionLogModel,
                            projectUuid,
                            agentIdentity,
                            objectType: 'dashboard',
                            objectUuid,
                            versionUuid,
                            action: 'update',
                        }),
                );
            }

            await this.syncVerification({
                user,
                projectUuid,
                organizationUuid: project.organizationUuid,
                contentType: ContentType.DASHBOARD,
                contentUuid: newDashboard.uuid,
                verified: dashboardAsCode.verified,
            });

            const createOwnerWarnings = await this.syncDashboardOwner({
                user,
                projectUuid,
                organizationUuid: project.organizationUuid,
                dashboardUuid: newDashboard.uuid,
                currentOwnerUserUuid: newDashboard.owner?.userUuid ?? null,
                ownerEmail: dashboardAsCode.ownerEmail,
            });

            if (mode === 'upsert') {
                await this.stampAppliedDashboardSnapshot(
                    user,
                    projectUuid,
                    newDashboard.uuid,
                    syncEnabled,
                    options.filePath,
                );
            }

            await this.applyDirectAccessPolicy(
                user,
                projectUuid,
                DirectAccessResourceType.DASHBOARD,
                newDashboard.uuid,
                directAccessAssignments,
            );

            return withTileWarnings(
                {
                    dashboards: [
                        {
                            action: PromotionAction.CREATE,
                            data: {
                                ...newDashboard,
                                spaceSlug: dashboardWithDefaults.spaceSlug,
                                spacePath: getContentAsCodePathFromLtreePath(
                                    dashboardWithDefaults.spaceSlug,
                                ),
                            },
                        },
                    ],
                    charts: [],
                    spaces: spaceCreated
                        ? [{ action: PromotionAction.CREATE, data: space }]
                        : [],
                },
                [...tileWarnings, ...createOwnerWarnings],
            );
        }
        // Use promote service to update existing dashboard

        const dashboard = existingDashboard!;

        console.info(
            `Updating dashboard "${dashboard.name}" on project ${projectUuid}`,
        );

        const targetSpace = await this.findAccessibleSpace(
            projectUuid,
            dashboardWithDefaults.spaceSlug,
            user,
        );
        if (
            targetSpace === undefined &&
            !skipSpaceCreate &&
            !allowSpaceCreate
        ) {
            throw new ForbiddenError(
                `You don't have access to create space "${dashboardWithDefaults.spaceSlug}"`,
            );
        }
        await this.assertDashboardUpdateAccess({
            userUuid: user.userUuid,
            auditedAbility,
            dashboard,
            additionalSpaceUuids: targetSpace ? [targetSpace.uuid] : [],
        });
        if (targetSpace === undefined && !skipSpaceCreate) {
            await this.assertContentAccessForMissingSpace({
                user,
                auditedAbility,
                projectUuid,
                spaceSlug: dashboardWithDefaults.spaceSlug,
                subjectType: 'Dashboard',
                action: 'update',
                metadata: { dashboardUuid: dashboard.uuid },
                errorMessage: `You don't have access to update dashboard "${slug}"`,
            });
        }

        const dashboardWithUuids = {
            ...dashboardWithResolvedTabs,
            slug: dashboard.slug,
            tiles: tilesWithUuids,
            config: dashboardConfig,
        };
        const { promotedDashboard, upstreamDashboard } =
            await this.promoteService.getPromotedDashboard(
                user,
                {
                    ...dashboard,
                    ...dashboardWithUuids,
                    filters: dashboardFilters,
                    projectUuid,
                    organizationUuid: project.organizationUuid,
                },
                projectUuid, // We use the same projectUuid for both promoted and upstream
            );

        PromoteService.checkPromoteDashboardPermissions(
            auditedAbility,
            user.organizationUuid!,
            promotedDashboard,
            upstreamDashboard,
        );
        // After the access checks, so saved tile counts are not revealed
        assertDashboardWithinLimits(
            { tiles: tilesWithUuids, tabs: tabsWithUuids },
            this.lightdashConfig.dashboard,
            dashboard,
        );

        const { space } = await this.getOrCreateSpace(
            projectUuid,
            dashboardWithDefaults.spaceSlug,
            user,
            skipSpaceCreate,
            undefined,
            spaceNames,
            allowSpaceCreate,
        );
        if (space.uuid !== targetSpace?.uuid) {
            await this.assertSpaceContentAccess({
                userUuid: user.userUuid,
                auditedAbility,
                action: 'update',
                subjectType: 'Dashboard',
                spaceUuids: [space.uuid],
                metadata: { dashboardUuid: dashboard.uuid },
                errorMessage: `You don't have access to update dashboard "${slug}"`,
            });
        }

        //  we force the new space on the upstreamDashboard
        if (upstreamDashboard.dashboard)
            upstreamDashboard.dashboard.spaceUuid = space.uuid;

        // TODO: Check permissions for all chart tiles
        // eslint-disable-next-line prefer-const
        let [promotionChanges, promotedCharts] =
            await this.promoteService.getPromotionDashboardChanges(
                user,
                promotedDashboard,
                upstreamDashboard,
                true, // includeOrphanChartsWithinDashboard
            );

        // TODO: Right now dashboards on promote service always update dashboards
        // See isDashboardUpdated for more details

        // Unlike upsertChart, force must not flip NO_CHANGES tile charts to
        // UPDATE here: promoted and upstream both resolve to this project's
        // DB rows, so a forced update writes an identical duplicate chart
        // version. Chart file changes are applied by the chart upload path.

        promotionChanges = await this.promoteService.getOrCreateDashboard(
            user,
            promotionChanges,
        );

        promotionChanges = await this.promoteService.upsertCharts(
            user,
            promotionChanges,
            promotionChanges.dashboards[0].data.uuid,
        );

        promotionChanges = await this.promoteService.updateDashboard(
            user,
            promotionChanges,
        );

        await this.syncVerification({
            user,
            projectUuid,
            organizationUuid: project.organizationUuid,
            contentType: ContentType.DASHBOARD,
            contentUuid: dashboard.uuid,
            verified: dashboardAsCode.verified,
        });

        const ownerWarnings = await this.syncDashboardOwner({
            user,
            projectUuid,
            organizationUuid: project.organizationUuid,
            dashboardUuid: dashboard.uuid,
            currentOwnerUserUuid: dashboard.owner?.userUuid ?? null,
            ownerEmail: dashboardAsCode.ownerEmail,
        });

        if (mode === 'upsert') {
            await this.stampAppliedDashboardSnapshot(
                user,
                projectUuid,
                dashboard.uuid,
                syncEnabled,
                options.filePath,
            );
        }

        await this.applyDirectAccessPolicy(
            user,
            projectUuid,
            DirectAccessResourceType.DASHBOARD,
            dashboard.uuid,
            directAccessAssignments,
        );

        console.info(
            `Finished updating dashboard "${dashboard.name}" on project ${projectUuid}: ${promotionChanges.dashboards[0].action}`,
        );
        return withTileWarnings(promotionChanges, [
            ...tileWarnings,
            ...ownerWarnings,
        ]);
    }
}
