import { subject } from '@casl/ability';
import {
    AbilityAction,
    Account,
    applyNewChartDefaults,
    assertUnreachable,
    BulkActionable,
    ChartHistory,
    ChartSummary,
    ChartType,
    ChartVersion,
    computeContentDraftStaleness,
    ConflictError,
    ContentAsCodeType,
    ContentType,
    countCustomDimensionsInMetricQuery,
    countTotalFilterRules,
    CreateSavedChart,
    CreateSavedChartVersion,
    CreateSchedulerAndTargets,
    CreateSchedulerAndTargetsWithoutIds,
    DeletedContentFilters,
    DeletedDbtChartContentSummary,
    DetailedViewStatistics,
    DimensionType,
    ExploreSplitError,
    ExploreType,
    FeatureFlags,
    ForbiddenError,
    generateSlug,
    getAllReferences,
    getDimensionMapFromTables,
    getItemId,
    getMissingAdditionalMetricReferences,
    getSchedulerResourceTypeAndId,
    getTimezoneLabel,
    GoogleSheetsTransientError,
    isChartCreateScheduler,
    isConditionalFormattingConfigWithColorRange,
    isConditionalFormattingConfigWithSingleColor,
    isCustomSqlDimension,
    isExploreError,
    isFormulaTableCalculation,
    isJwtUser,
    isPeriodOverPeriodAdditionalMetric,
    isSchedulerGsheetsOptions,
    isSqlTableCalculation,
    isTemplateTableCalculation,
    isUserWithOrg,
    isValidFrequency,
    isValidTimezone,
    KnexPaginateArgs,
    KnexPaginatedData,
    MetricType,
    MissingConfigError,
    normalizeSavedMergeDefinition,
    NotFoundError,
    ParameterError,
    ProjectType,
    RegisteredAccount,
    SavedChart,
    SavedChartDAO,
    SchedulerAndTargets,
    SchedulerFormat,
    SchedulerRun,
    SchedulerRunStatus,
    SessionUser,
    TogglePinnedItemInfo,
    UnexpectedGoogleSheetsError,
    UpdatedByUser,
    UpdateMultipleSavedChart,
    UpdateSavedChart,
    UUID,
    type AdditionalMetric,
    type ChartFieldUpdates,
    type ContentDraftStaleness,
    type ContentVerificationInfo,
    type DashboardDAO,
    type Explore,
    type ExploreError,
    type MetricQuery,
    type SavedMergeDefinition,
    type SpaceAccess,
    type SpaceSummaryBase,
    type UuidOrSlug,
} from '@lightdash/common';
import cronstrue from 'cronstrue';
import { isEqual } from 'es-toolkit/compat';
import { Knex } from 'knex';
import { validate as isValidUuid } from 'uuid';
import {
    ConditionalFormattingRuleSavedEvent,
    CreateSavedChartVersionEvent,
    LightdashAnalytics,
    SchedulerUpsertEvent,
} from '../../analytics/LightdashAnalytics';
import {
    getAccountWriteContext,
    getEmbedActorChartSpaceUuids,
    toSessionUser,
} from '../../auth/account';
import { GoogleDriveClient } from '../../clients/Google/GoogleDriveClient';
import { SlackClient } from '../../clients/Slack/SlackClient';
import { LightdashConfig } from '../../config/parseConfig';
import { getSchedulerTargetType } from '../../database/entities/scheduler';
import Logger from '../../logging/logger';
import { AnalyticsModel } from '../../models/AnalyticsModel';
import type { CatalogModel } from '../../models/CatalogModel/CatalogModel';
import { getChartFieldUsageChanges } from '../../models/CatalogModel/utils';
import { ContentAsCodeProjectSettingsModel } from '../../models/ContentAsCodeProjectSettingsModel';
import { ContentAsCodeSnapshotModel } from '../../models/ContentAsCodeSnapshotModel';
import {
    ContentDraftModel,
    pruneUnchangedDraftFields,
    type ContentDraft,
    type ContentDraftBase,
} from '../../models/ContentDraftModel';
import { ContentVerificationModel } from '../../models/ContentVerificationModel';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { OrganizationModel } from '../../models/OrganizationModel';
import { PinnedListModel } from '../../models/PinnedListModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import {
    SavedChartModel,
    type SavedChartDeleteOptions,
} from '../../models/SavedChartModel';
import { SchedulerModel } from '../../models/SchedulerModel';
import { SpaceModel } from '../../models/SpaceModel';
import { logDeliveryChange } from '../../scheduler/deliveryAudit';
import { SchedulerClient } from '../../scheduler/SchedulerClient';
import { getContentWriteAgentIdentity } from '../AiAccessService/agentExecutionContext';
import { BaseService } from '../BaseService';
import { PermissionsService } from '../PermissionsService/PermissionsService';
import { getCustomMetricSqlPermissionMessage } from '../ProjectService/customMetricSqlPermission';
import { assertCanSaveInDevelopmentView } from '../ProjectService/developmentView';
import type { ProjectService } from '../ProjectService/ProjectService';
import { assertCanReplaceChartFilters } from '../SchedulerService/chartFilterOverridesAccess';
import type { SchedulerService } from '../SchedulerService/SchedulerService';
import type {
    SoftDeletableService,
    SoftDeleteOptions,
} from '../SoftDeletableService';
import { SpacePermissionService } from '../SpaceService/SpacePermissionService';
import { UserService } from '../UserService';
import {
    assertCanMutateVerifiedContent,
    getVerificationAfterUpdate,
} from '../verifiedContentGuards';
import { withVersionAgentIdentity } from '../VersionAgentIdentity';
import {
    assertChartDraftOverlay,
    mergeDraftIntoChart,
    type ChartDraftOverlay,
} from './chartDraftOverlay';
import {
    getChangedCustomSqlDimensionIds,
    getChangedSqlTableCalculationNames,
    getMergeSourcePairs,
    getMergeSqlTableCalculations,
} from './chartSqlChanges';

type SavedChartServiceArguments = {
    featureFlagModel: Pick<FeatureFlagModel, 'get'>;
    analytics: LightdashAnalytics;
    lightdashConfig: LightdashConfig;
    projectModel: ProjectModel;
    getProjectService: () => Pick<
        ProjectService,
        'getCustomMetricsNeedingPermission'
    >;
    savedChartModel: SavedChartModel;
    spaceModel: SpaceModel;
    analyticsModel: AnalyticsModel;
    pinnedListModel: PinnedListModel;
    schedulerModel: SchedulerModel;
    schedulerService: SchedulerService;
    schedulerClient: SchedulerClient;
    slackClient: SlackClient;
    dashboardModel: DashboardModel;
    catalogModel: CatalogModel;
    permissionsService: PermissionsService;
    googleDriveClient: GoogleDriveClient;
    userService: UserService;
    spacePermissionService: SpacePermissionService;
    contentVerificationModel: ContentVerificationModel;
    organizationModel: OrganizationModel;
    contentAsCodeProjectSettingsModel: ContentAsCodeProjectSettingsModel;
    contentAsCodeSnapshotModel: ContentAsCodeSnapshotModel;
    contentDraftModel: ContentDraftModel;
};

/** A restore that passed the save check, against the version current at that check. */
export type ChartRestore = {
    chartUuid: UUID;
    currentVersionUuid: UUID;
    current: SavedChartDAO;
    restored: SavedChartDAO;
};

type ContentAsCodeDeleteOptions = SoftDeleteOptions & {
    contentAsCodePolicyChecked?: boolean;
};

type GoogleSheetValidationOptions = {
    validateGoogleSheet: boolean;
};

const TABLE_CALCULATION_FUNCTIONS = [
    { name: 'total', pattern: /\btotal\b/i },
    { name: 'row_total', pattern: /\brow_total\b/i },
    { name: 'row', pattern: /\brow\b/i },
    { name: 'offset', pattern: /\boffset\b/i },
    { name: 'index', pattern: /\bindex\b/i },
    { name: 'lookup', pattern: /\blookup\b/i },
    { name: 'offset_list', pattern: /\boffset_list\b/i },
    { name: 'list', pattern: /\blist\b/i },
] as const;

export class SavedChartService
    extends BaseService
    implements BulkActionable<Knex>, SoftDeletableService
{
    private readonly analytics: LightdashAnalytics;

    private readonly lightdashConfig: LightdashConfig;

    private readonly projectModel: ProjectModel;

    private readonly getProjectService: SavedChartServiceArguments['getProjectService'];

    private readonly savedChartModel: SavedChartModel;

    private readonly spaceModel: SpaceModel;

    private readonly analyticsModel: AnalyticsModel;

    private readonly pinnedListModel: PinnedListModel;

    private readonly schedulerModel: SchedulerModel;

    private readonly schedulerService: SchedulerService;

    private readonly schedulerClient: SchedulerClient;

    private readonly slackClient: SlackClient;

    private readonly dashboardModel: DashboardModel;

    private readonly catalogModel: CatalogModel;

    private readonly permissionsService: PermissionsService;

    private readonly googleDriveClient: GoogleDriveClient;

    private readonly userService: UserService;

    private readonly spacePermissionService: SpacePermissionService;

    private readonly contentVerificationModel: ContentVerificationModel;

    private readonly organizationModel: OrganizationModel;

    private readonly contentAsCodeProjectSettingsModel: ContentAsCodeProjectSettingsModel;

    private readonly contentAsCodeSnapshotModel: ContentAsCodeSnapshotModel;

    private readonly contentDraftModel: ContentDraftModel;

    private readonly featureFlagModel: Pick<FeatureFlagModel, 'get'>;

    constructor(args: SavedChartServiceArguments) {
        super();
        this.featureFlagModel = args.featureFlagModel;
        this.analytics = args.analytics;
        this.lightdashConfig = args.lightdashConfig;
        this.projectModel = args.projectModel;
        this.getProjectService = args.getProjectService;
        this.savedChartModel = args.savedChartModel;
        this.spaceModel = args.spaceModel;
        this.analyticsModel = args.analyticsModel;
        this.pinnedListModel = args.pinnedListModel;
        this.schedulerModel = args.schedulerModel;
        this.schedulerService = args.schedulerService;
        this.schedulerClient = args.schedulerClient;
        this.slackClient = args.slackClient;
        this.dashboardModel = args.dashboardModel;
        this.catalogModel = args.catalogModel;
        this.permissionsService = args.permissionsService;
        this.googleDriveClient = args.googleDriveClient;
        this.userService = args.userService;
        this.spacePermissionService = args.spacePermissionService;
        this.contentVerificationModel = args.contentVerificationModel;
        this.organizationModel = args.organizationModel;
        this.contentAsCodeProjectSettingsModel =
            args.contentAsCodeProjectSettingsModel;
        this.contentAsCodeSnapshotModel = args.contentAsCodeSnapshotModel;
        this.contentDraftModel = args.contentDraftModel;
    }

    private async checkUpdateAccess(
        user: SessionUser,
        chartUuid: string,
    ): Promise<{
        savedChart: ChartSummary;
        grantAudit: { viaDashboardGrant: boolean; grantOnly: boolean };
    }> {
        const savedChart = await this.savedChartModel.getSummary(chartUuid);
        const { organizationUuid, projectUuid } = savedChart;
        const { access, inheritsFromOrgOrProject, directOnly } =
            await this.spacePermissionService.resolveAccess(user.userUuid, {
                type: 'chart',
                chartUuid: savedChart.uuid,
                dashboardUuid: savedChart.dashboardUuid,
                spaceUuid: savedChart.spaceUuid,
            });
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('SavedChart', {
                    organizationUuid,
                    projectUuid,
                    inheritsFromOrgOrProject,
                    access,
                    metadata: {
                        savedChartUuid: savedChart.uuid,
                        savedChartName: savedChart.name,
                    },
                }),
            )
        ) {
            throw new ForbiddenError(
                "You don't have access to the space this chart belongs to",
            );
        }
        return {
            savedChart,
            grantAudit: {
                viaDashboardGrant:
                    SavedChartService.hasDashboardGrantRow(access),
                grantOnly: directOnly,
            },
        };
    }

    private async checkCreateScheduledDeliveryAccess(
        user: SessionUser,
        chartUuid: string,
    ): Promise<ChartSummary> {
        const savedChart = await this.savedChartModel.getSummary(chartUuid);
        const { organizationUuid, projectUuid } = savedChart;
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'create',
                subject('ScheduledDeliveries', {
                    organizationUuid,
                    projectUuid,
                    metadata: {
                        savedChartUuid: savedChart.uuid,
                        savedChartName: savedChart.name,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (!(await this.hasChartSpaceAccess(user, savedChart.spaceUuid))) {
            throw new ForbiddenError(
                "You don't have access to the space this chart belongs to",
            );
        }
        return savedChart;
    }

    // Deliberately space-only: used by pinning and standalone-chart
    // scheduled-delivery creation, neither of which applies to
    // dashboard-owned charts, so direct grants must never count here.
    async hasChartSpaceAccess(
        user: SessionUser,
        spaceUuid: string,
    ): Promise<boolean> {
        try {
            return await this.spacePermissionService.can(
                'view',
                user,
                spaceUuid,
            );
        } catch (e) {
            return false;
        }
    }

    private static hasDashboardGrantRow(access: SpaceAccess[]): boolean {
        return access.some((row) => row.grantedVia === 'dashboard');
    }

    static hasDateXAxis(
        savedChart: SavedChartDAO,
        explore: Explore | ExploreError | undefined,
    ): boolean {
        try {
            if (savedChart.chartConfig.type !== ChartType.CARTESIAN)
                return false;
            const xField = savedChart.chartConfig.config?.layout?.xField;
            if (!xField) return false;

            const customDimension =
                savedChart.metricQuery.customDimensions?.find(
                    (dimension) => dimension.id === xField,
                );
            // Without a compiled explore the field type is unknown
            const exploreDimension =
                explore && !isExploreError(explore)
                    ? getDimensionMapFromTables(explore.tables)[xField]
                    : undefined;
            const xDimensionType = isCustomSqlDimension(customDimension)
                ? customDimension.dimensionType
                : exploreDimension?.type;

            return (
                xDimensionType === DimensionType.DATE ||
                xDimensionType === DimensionType.TIMESTAMP
            );
        } catch (error) {
            Logger.warn('Unable to determine chart date x-axis for analytics', {
                chartUuid: savedChart.uuid,
                error,
            });
            return false;
        }
    }

    static getCreateEventProperties(
        savedChart: SavedChartDAO,
        grantAudit: { viaDashboardGrant: boolean; grantOnly: boolean },
        explore: Explore | ExploreError | undefined,
    ): CreateSavedChartVersionEvent['properties'] {
        const selectedAdditionalMetrics = (
            savedChart.metricQuery.additionalMetrics || []
        ).filter((metric) =>
            savedChart.metricQuery.metrics.includes(getItemId(metric)),
        );
        const echartsConfig =
            savedChart.chartConfig.type === ChartType.CARTESIAN
                ? savedChart.chartConfig.config?.eChartsConfig
                : undefined;
        const tableConfig =
            savedChart.chartConfig.type === ChartType.TABLE
                ? savedChart.chartConfig.config
                : undefined;

        return {
            ...grantAudit,
            title: savedChart.name,
            description: savedChart.description,
            projectId: savedChart.projectUuid,
            savedQueryId: savedChart.uuid,
            dimensionsCount: savedChart.metricQuery.dimensions.length,
            metricsCount: savedChart.metricQuery.metrics.length,
            filtersCount: countTotalFilterRules(savedChart.metricQuery.filters),
            sortsCount: savedChart.metricQuery.sorts.length,
            tableCalculationsCount:
                savedChart.metricQuery.tableCalculations.length,
            additionalMetricsCount: selectedAdditionalMetrics.length,
            periodOverPeriodMetricsCount: selectedAdditionalMetrics.filter(
                isPeriodOverPeriodAdditionalMetric,
            ).length,
            pivotCount: (savedChart.pivotConfig?.columns || []).length,
            chartType: savedChart.chartConfig.type,
            pie:
                savedChart.chartConfig.type === ChartType.PIE
                    ? {
                          isDonut:
                              savedChart.chartConfig?.config?.isDonut ?? false,
                      }
                    : undefined,
            funnel:
                savedChart.chartConfig.type === ChartType.FUNNEL
                    ? {
                          dataInput: savedChart.chartConfig?.config?.dataInput,
                      }
                    : undefined,
            map:
                savedChart.chartConfig.type === ChartType.MAP
                    ? {
                          mapType: savedChart.chartConfig.config?.mapType,
                          locationType:
                              savedChart.chartConfig.config?.locationType,
                          hasCustomGeoJson:
                              !!savedChart.chartConfig.config?.customGeoJsonUrl,
                          tileBackground:
                              savedChart.chartConfig.config?.tileBackground ??
                              null,
                          darkModeTileBackground:
                              savedChart.chartConfig.config
                                  ?.darkModeTileBackground ?? null,
                          savesMapExtent:
                              savedChart.chartConfig.config?.saveMapExtent ??
                              false,
                      }
                    : undefined,
            table:
                savedChart.chartConfig.type === ChartType.TABLE
                    ? {
                          conditionalFormattingRulesCount:
                              tableConfig?.conditionalFormattings?.length || 0,
                          hasMetricsAsRows: !!tableConfig?.metricsAsRows,
                          hasRowCalculation: !!tableConfig?.showRowCalculation,
                          hasColumnCalculations:
                              !!tableConfig?.showColumnCalculation,
                      }
                    : undefined,

            bigValue:
                savedChart.chartConfig.type === ChartType.BIG_NUMBER
                    ? {
                          hasBigValueComparison:
                              savedChart.chartConfig.config?.showComparison,
                      }
                    : undefined,
            cartesian:
                savedChart.chartConfig.type === ChartType.CARTESIAN
                    ? {
                          xAxisCount: (
                              savedChart.chartConfig.config?.eChartsConfig
                                  .xAxis || []
                          ).length,
                          yAxisCount: (
                              savedChart.chartConfig.config?.eChartsConfig
                                  .yAxis || []
                          ).length,
                          seriesTypes: (
                              savedChart.chartConfig.config?.eChartsConfig
                                  .series || []
                          ).map(({ type }) => type),
                          seriesCount: (
                              savedChart.chartConfig.config?.eChartsConfig
                                  .series || []
                          ).length,
                          referenceLinesCount:
                              echartsConfig?.series?.filter(
                                  (serie) => serie.markLine?.data !== undefined,
                              ).length || 0,
                          margins:
                              echartsConfig?.grid?.top === undefined
                                  ? 'default'
                                  : 'custom',
                          showLegend: echartsConfig?.legend?.show !== false,
                          hasCustomTooltip:
                              (echartsConfig?.tooltip || '').length > 0,
                          hasDateXAxis: SavedChartService.hasDateXAxis(
                              savedChart,
                              explore,
                          ),
                      }
                    : undefined,
            treemap:
                savedChart.chartConfig.type === ChartType.TREEMAP
                    ? {
                          visibleMin: savedChart.chartConfig.config?.visibleMin,
                          leafDepth: savedChart.chartConfig.config?.leafDepth,
                          dimensionCount:
                              savedChart.chartConfig.config?.groupFieldIds
                                  ?.length || 0,
                          startColor: savedChart.chartConfig.config?.startColor,
                          endColor: savedChart.chartConfig.config?.endColor,
                          useDynamicColors:
                              savedChart.chartConfig.config?.useDynamicColors,
                          startColorThreshold:
                              savedChart.chartConfig.config
                                  ?.startColorThreshold,
                          endColorThreshold:
                              savedChart.chartConfig.config?.endColorThreshold,
                      }
                    : undefined,
            custom:
                savedChart.chartConfig.type === ChartType.CUSTOM
                    ? {
                          size: JSON.stringify(
                              savedChart.chartConfig.config?.spec || {},
                          ).length,
                          type:
                              typeof savedChart.chartConfig.config?.spec
                                  ?.mark === 'object'
                                  ? JSON.stringify(
                                        savedChart.chartConfig.config?.spec
                                            ?.mark,
                                    )
                                  : `${savedChart.chartConfig.config?.spec?.mark}`,
                      }
                    : undefined,
            dataAppViz:
                savedChart.chartConfig.type === ChartType.DATA_APP_VIZ &&
                savedChart.chartConfig.config
                    ? {
                          dataAppVizUuid:
                              savedChart.chartConfig.config.dataAppVizUuid,
                          mappedFieldCount: Object.values(
                              savedChart.chartConfig.config.fieldMapping || {},
                          ).filter((binding) => binding.length > 0).length,
                          changedOptionCount: Object.keys(
                              savedChart.chartConfig.config.optionValues || {},
                          ).length,
                      }
                    : undefined,
            parametersCount: Object.keys(savedChart.parameters || {}).length,
            ...countCustomDimensionsInMetricQuery(savedChart.metricQuery),
            ...SavedChartService.getChartConfigEventProperties(savedChart),
        };
    }

    static getChartConfigEventProperties(savedChart: SavedChartDAO) {
        const tableConfig =
            savedChart.chartConfig.type === ChartType.TABLE
                ? savedChart.chartConfig.config
                : undefined;
        const cartesianConfig =
            savedChart.chartConfig.type === ChartType.CARTESIAN
                ? savedChart.chartConfig.config
                : undefined;
        const rowLimit = tableConfig?.rowLimit ?? cartesianConfig?.rowLimit;
        const columnLimit = cartesianConfig?.columnLimit;

        return {
            hasRowLimit: rowLimit !== undefined,
            rowLimitCount: rowLimit?.count ?? null,
            hasColumnLimit: columnLimit !== undefined,
            columnLimit: columnLimit ?? null,
            customColumnWidthsCount: Object.values(
                tableConfig?.columns ?? {},
            ).filter((column) => column.width !== undefined).length,
            tableCalculationFunctions: TABLE_CALCULATION_FUNCTIONS.filter(
                ({ pattern }) =>
                    savedChart.metricQuery.tableCalculations.some(
                        (tableCalculation) =>
                            (isSqlTableCalculation(tableCalculation) &&
                                pattern.test(tableCalculation.sql)) ||
                            (isFormulaTableCalculation(tableCalculation) &&
                                pattern.test(tableCalculation.formula)),
                    ),
            ).map(({ name }) => name),
            hasAverageDistinctAdditionalMetric:
                savedChart.metricQuery.additionalMetrics?.some(
                    (metric) => metric.type === MetricType.AVERAGE_DISTINCT,
                ) ?? false,
            numCustomGroupBinCustomDimensions:
                countCustomDimensionsInMetricQuery(savedChart.metricQuery)
                    .numCustomGroupBinCustomDimensions,
        };
    }

    static getConditionalFormattingEventProperties(
        savedChart: SavedChartDAO,
    ): ConditionalFormattingRuleSavedEvent['properties'][] | undefined {
        if (
            savedChart.chartConfig.type !== ChartType.TABLE ||
            !savedChart.chartConfig.config?.conditionalFormattings ||
            savedChart.chartConfig.config.conditionalFormattings.length === 0
        ) {
            return undefined;
        }

        const eventProperties =
            savedChart.chartConfig.config.conditionalFormattings.map((rule) => {
                let type: 'color range' | 'single color';
                let numConditions: number;

                if (isConditionalFormattingConfigWithColorRange(rule)) {
                    type = 'color range';
                    numConditions = 1;
                } else if (isConditionalFormattingConfigWithSingleColor(rule)) {
                    type = 'single color';
                    numConditions = rule.rules.length;
                } else {
                    type = assertUnreachable(
                        rule,
                        'Unknown conditional formatting',
                    );
                    numConditions = 0;
                }

                return {
                    projectId: savedChart.projectUuid,
                    organizationId: savedChart.organizationUuid,
                    savedQueryId: savedChart.uuid,
                    type,
                    numConditions,
                };
            });

        return eventProperties;
    }

    static getFormulaTableCalculationEventProperties(
        savedChart: SavedChartDAO,
        action: 'created' | 'updated',
    ):
        | {
              organizationId: string;
              projectId: string;
              savedChartUuid: string;
              action: 'created' | 'updated';
              formulaCount: number;
              totalTableCalculationCount: number;
          }
        | undefined {
        const { tableCalculations } = savedChart.metricQuery;
        const formulaCount = tableCalculations.filter(
            isFormulaTableCalculation,
        ).length;
        if (formulaCount === 0) {
            return undefined;
        }
        return {
            organizationId: savedChart.organizationUuid,
            projectId: savedChart.projectUuid,
            savedChartUuid: savedChart.uuid,
            action,
            formulaCount,
            totalTableCalculationCount: tableCalculations.length,
        };
    }

    static getSqlTableCalculationEventProperties(
        savedChart: SavedChartDAO,
        action: 'created' | 'updated',
    ):
        | {
              organizationId: string;
              projectId: string;
              savedChartUuid: string;
              action: 'created' | 'updated';
              sqlCount: number;
              totalTableCalculationCount: number;
          }
        | undefined {
        const { tableCalculations } = savedChart.metricQuery;
        const sqlCount = tableCalculations.filter(isSqlTableCalculation).length;
        if (sqlCount === 0) {
            return undefined;
        }
        return {
            organizationId: savedChart.organizationUuid,
            projectId: savedChart.projectUuid,
            savedChartUuid: savedChart.uuid,
            action,
            sqlCount,
            totalTableCalculationCount: tableCalculations.length,
        };
    }

    static getTemplateTableCalculationEventProperties(
        savedChart: SavedChartDAO,
        action: 'created' | 'updated',
    ):
        | {
              organizationId: string;
              projectId: string;
              savedChartUuid: string;
              action: 'created' | 'updated';
              templateCount: number;
              totalTableCalculationCount: number;
          }
        | undefined {
        const { tableCalculations } = savedChart.metricQuery;
        const templateCount = tableCalculations.filter(
            isTemplateTableCalculation,
        ).length;
        if (templateCount === 0) {
            return undefined;
        }
        return {
            organizationId: savedChart.organizationUuid,
            projectId: savedChart.projectUuid,
            savedChartUuid: savedChart.uuid,
            action,
            templateCount,
            totalTableCalculationCount: tableCalculations.length,
        };
    }

    private async updateChartFieldUsage(
        projectUuid: string,
        chartExplore: Explore | ExploreError,
        chartFields: ChartFieldUpdates,
    ) {
        const fieldUsageChanges = await getChartFieldUsageChanges(
            projectUuid,
            chartExplore,
            chartFields,
            this.catalogModel.findTablesCachedExploreUuid.bind(
                this.catalogModel,
            ),
        );

        await this.catalogModel.updateFieldsChartUsage(
            projectUuid,
            fieldUsageChanges,
        );
    }

    private async canManageContentAsCode(
        user: SessionUser,
        projectUuid: string,
    ): Promise<boolean> {
        const project = await this.projectModel.get(projectUuid);
        return this.createAuditedAbility(user).can(
            'manage',
            subject('ContentAsCode', {
                projectUuid: project.projectUuid,
                organizationUuid: project.organizationUuid,
                upstreamProjectUuid: project.upstreamProjectUuid,
                type: project.type,
                createdByUserUuid: project.createdByUserUuid,
                metadata: { slug: '' },
            }),
        );
    }

    private async assertCanDeleteGitBackedChart(
        user: SessionUser,
        chart: Pick<SavedChartDAO, 'projectUuid' | 'slug'>,
    ): Promise<void> {
        const settings = await this.contentAsCodeProjectSettingsModel.get(
            chart.projectUuid,
        );
        if (!settings?.syncEnabled) return;

        const snapshot = await this.contentAsCodeSnapshotModel.get(
            chart.projectUuid,
            ContentAsCodeType.CHART,
            chart.slug,
        );
        if (snapshot === undefined) return;
        if (await this.canManageContentAsCode(user, chart.projectUuid)) return;

        throw new ForbiddenError(
            'This chart is managed by Content as Code and can only be deleted by a Content as Code manager.',
            { contentAsCodeManaged: true },
        );
    }

    private async maybeStoreDraft(
        user: SessionUser,
        existingChart: SavedChartDAO | ChartSummary,
        draftFields: ChartDraftOverlay,
        verificationAfterUpdate: ContentVerificationInfo | null,
        spaceContext: {
            inheritsFromOrgOrProject: boolean;
            access: SpaceAccess[];
        },
    ): Promise<SavedChart | undefined> {
        if (Object.keys(draftFields).length === 0) return undefined;
        const base = await this.resolveDraftBase(existingChart);
        if (base === null) return undefined;
        return this.storeDraft(
            user,
            existingChart,
            draftFields,
            verificationAfterUpdate,
            spaceContext,
            base,
        );
    }

    // Every role drafts git-backed content; the repo is the only publisher.
    // Null means the save publishes normally
    private async resolveDraftBase(
        existingChart: Pick<SavedChartDAO, 'projectUuid' | 'slug'>,
    ): Promise<ContentDraftBase | null> {
        const settings = await this.contentAsCodeProjectSettingsModel.get(
            existingChart.projectUuid,
        );
        if (!settings?.syncEnabled) return null;
        const snapshot = await this.contentAsCodeSnapshotModel.get(
            existingChart.projectUuid,
            ContentAsCodeType.CHART,
            existingChart.slug,
        );
        if (snapshot === undefined) return null;
        return { snapshot: snapshot.snapshot, hash: snapshot.snapshotHash };
    }

    private async storeDraft(
        user: SessionUser,
        existingChart: SavedChartDAO | ChartSummary,
        draftFields: ChartDraftOverlay,
        verificationAfterUpdate: ContentVerificationInfo | null,
        spaceContext: {
            inheritsFromOrgOrProject: boolean;
            access: SpaceAccess[];
        },
        base: ContentDraftBase,
    ): Promise<SavedChart> {
        assertChartDraftOverlay(draftFields);
        const stored = await this.contentDraftModel.upsertOpenDraft({
            projectUuid: existingChart.projectUuid,
            contentType: 'chart',
            contentUuid: existingChart.uuid,
            slug: existingChart.slug,
            authorUserUuid: user.userUuid,
            draft: pruneUnchangedDraftFields(existingChart, draftFields),
            base,
        });
        this.analytics.track({
            event: 'content_draft.saved',
            userId: user.userUuid,
            properties: {
                projectId: existingChart.projectUuid,
                draftId: stored.uuid,
                contentType: 'chart',
                contentId: existingChart.uuid,
                draftedFieldCount: Object.keys(stored.draft).length,
            },
        });
        const chartForOverlay =
            'metricQuery' in existingChart
                ? existingChart
                : await this.savedChartModel.get(existingChart.uuid);
        return {
            ...mergeDraftIntoChart(chartForOverlay, stored.draft),
            verification: verificationAfterUpdate,
            ...spaceContext,
            hasUnpublishedChanges: true,
        };
    }

    private async applyOpenDraftOverlay(
        user: SessionUser,
        publishedChart: SavedChart,
    ): Promise<SavedChart> {
        try {
            const settings = await this.contentAsCodeProjectSettingsModel.get(
                publishedChart.projectUuid,
            );
            if (!settings?.syncEnabled) return publishedChart;
            const repositorySnapshot =
                await this.contentAsCodeSnapshotModel.get(
                    publishedChart.projectUuid,
                    ContentAsCodeType.CHART,
                    publishedChart.slug,
                );
            const chart: SavedChart = repositorySnapshot
                ? {
                      ...publishedChart,
                      managedFromRepository: {
                          filePath: repositorySnapshot.filePath,
                      },
                  }
                : publishedChart;
            const draft = await this.contentDraftModel.findOpenDraft(
                chart.projectUuid,
                'chart',
                chart.uuid,
                user.userUuid,
            );
            if (draft) {
                try {
                    assertChartDraftOverlay(draft.draft);
                    const draftStaleness = await this.getDraftStaleness(
                        chart,
                        draft,
                    );
                    return {
                        ...mergeDraftIntoChart(chart, draft.draft),
                        verification:
                            draft.draft.verified === false
                                ? null
                                : chart.verification,
                        hasUnpublishedChanges: true,
                        ...(draftStaleness && { draftStaleness }),
                    };
                } catch (error) {
                    this.logger.warn(
                        'Chart draft overlay failed; serving published chart',
                        {
                            projectUuid: chart.projectUuid,
                            chartUuid: chart.uuid,
                            draftUuid: draft.uuid,
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                        },
                    );
                    return {
                        ...chart,
                        draftOverlayError: {
                            code: 'invalid_chart_draft',
                            draftUuid: draft.uuid,
                        },
                    };
                }
            }
            const dismissedDraft =
                await this.contentDraftModel.findLatestDismissedDraft(
                    chart.projectUuid,
                    'chart',
                    chart.uuid,
                    user.userUuid,
                );
            const chartForViewer = dismissedDraft
                ? { ...chart, dismissedDraftUuid: dismissedDraft.uuid }
                : chart;
            if (await this.canManageContentAsCode(user, chart.projectUuid)) {
                const awaiting =
                    await this.contentDraftModel.countOpenForContent(
                        chart.projectUuid,
                        'chart',
                        chart.uuid,
                        user.userUuid,
                    );
                if (awaiting > 0) {
                    return {
                        ...chartForViewer,
                        draftsAwaitingReview: awaiting,
                    };
                }
            }
            return chartForViewer;
        } catch (error) {
            this.logger.warn('Chart draft overlay failed', error);
            return publishedChart;
        }
    }

    private async getDraftStaleness(
        chart: Pick<SavedChartDAO, 'projectUuid' | 'slug'>,
        draft: ContentDraft,
    ): Promise<ContentDraftStaleness | null> {
        if (!draft.baseSnapshotHash) return null;
        const current = await this.contentAsCodeSnapshotModel.get(
            chart.projectUuid,
            ContentAsCodeType.CHART,
            chart.slug,
        );
        if (!current || current.snapshotHash === draft.baseSnapshotHash) {
            return null;
        }
        return computeContentDraftStaleness({
            draftUuid: draft.uuid,
            contentType: 'chart',
            base: draft.baseSnapshot,
            current: current.snapshot,
            overlay: draft.draft,
        });
    }

    private async validateMetricReferences(
        projectUuid: string,
        metricQuery: MetricQuery,
    ): Promise<void> {
        const metrics = (metricQuery.additionalMetrics ?? []).filter((metric) =>
            getAllReferences(metric.sql).some((ref) => ref !== 'TABLE'),
        );
        if (metrics.length === 0) return;

        const explore = await this.projectModel.getExploreFromCache(
            projectUuid,
            metricQuery.exploreName,
        );
        if (!explore || isExploreError(explore)) {
            throw new ParameterError(
                'Cannot validate custom metric references because the explore is unavailable',
            );
        }
        for (const metric of metrics) {
            const missing = getMissingAdditionalMetricReferences(
                metric,
                explore,
                metricQuery.customDimensions,
            );
            if (missing.length > 0) {
                throw new ParameterError(
                    `Custom metric "${metric.label ?? metric.name}" references missing fields: ${missing.join(', ')}`,
                );
            }
        }
    }

    private async assertCanSaveCustomMetricSql(
        account: Account,
        auditedAbility: ReturnType<SavedChartService['createAuditedAbility']>,
        projectContext: {
            organizationUuid: string;
            projectUuid: string;
            metadata?: { savedChartUuid: string };
        },
        metricQuery: Pick<MetricQuery, 'exploreName' | 'additionalMetrics'>,
        savedAdditionalMetrics: AdditionalMetric[],
    ): Promise<void> {
        if (
            auditedAbility.can(
                'manage',
                subject('CustomFields', { ...projectContext }),
            )
        ) {
            return;
        }
        const newHandWritten =
            await this.getProjectService().getCustomMetricsNeedingPermission({
                account,
                projectUuid: projectContext.projectUuid,
                exploreName: metricQuery.exploreName,
                additionalMetrics: metricQuery.additionalMetrics ?? [],
                savedAdditionalMetrics,
            });
        if (newHandWritten.length > 0) {
            throw new ForbiddenError(
                getCustomMetricSqlPermissionMessage(newHandWritten),
            );
        }
    }

    /** Custom SQL and merges that `next` adds or changes over `saved` need the scopes that author them. */
    private async assertCanWriteChartSql(
        account: Account,
        auditedAbility: ReturnType<SavedChartService['createAuditedAbility']>,
        projectContext: {
            organizationUuid: string;
            projectUuid: string;
            metadata: { savedChartUuid: string };
        },
        saved: Pick<SavedChartDAO, 'metricQuery' | 'merge'>,
        next: Pick<SavedChartDAO, 'metricQuery' | 'merge'>,
    ): Promise<void> {
        // CASL's subject() tags the object it is given, so each check gets a copy of projectContext
        if (
            getChangedCustomSqlDimensionIds(
                next.metricQuery.customDimensions,
                saved.metricQuery.customDimensions,
            ).length > 0 &&
            auditedAbility.cannot(
                'manage',
                subject('CustomFields', { ...projectContext }),
            )
        ) {
            throw new ForbiddenError(
                'User cannot save queries with modified custom SQL dimensions',
            );
        }

        if (
            getChangedSqlTableCalculationNames(
                next.metricQuery.tableCalculations,
                saved.metricQuery.tableCalculations,
            ).length > 0 &&
            auditedAbility.cannot(
                'manage',
                subject('CustomSqlTableCalculations', { ...projectContext }),
            )
        ) {
            throw new ForbiddenError(
                'User cannot save queries with new or modified SQL table calculations',
            );
        }

        if (
            next.merge &&
            !isEqual(next.merge, saved.merge) &&
            (!this.lightdashConfig.mergeQueryAuthoring.enabled ||
                auditedAbility.cannot(
                    'manage',
                    subject('MergeQuery', { ...projectContext }),
                ))
        ) {
            throw new ForbiddenError(
                'User cannot save charts with a new or modified merge',
            );
        }

        await this.assertCanSaveCustomMetricSql(
            account,
            auditedAbility,
            projectContext,
            next.metricQuery,
            saved.metricQuery.additionalMetrics ?? [],
        );

        await this.assertCanWriteMergeSql(
            account,
            auditedAbility,
            projectContext,
            saved.merge ?? null,
            next.merge ?? null,
        );
    }

    /** Each source of a saved merge definition is held to the chart's own-query rules, against that source's explore. */
    private async assertCanWriteMergeSql(
        account: Account,
        auditedAbility: ReturnType<SavedChartService['createAuditedAbility']>,
        projectContext: {
            organizationUuid: string;
            projectUuid: string;
            metadata?: { savedChartUuid: string };
        },
        saved: SavedMergeDefinition | null,
        next: SavedMergeDefinition | null,
    ): Promise<void> {
        if (!next || isEqual(next, saved)) return;
        const sources = getMergeSourcePairs(next, saved);

        if (
            sources.some(
                (source) =>
                    getChangedCustomSqlDimensionIds(
                        source.next.customDimensions,
                        source.saved?.customDimensions,
                    ).length > 0,
            ) &&
            auditedAbility.cannot(
                'manage',
                subject('CustomFields', { ...projectContext }),
            )
        ) {
            throw new ForbiddenError(
                'User cannot save merge sources with new or modified custom SQL dimensions',
            );
        }

        if (
            (getChangedSqlTableCalculationNames(
                getMergeSqlTableCalculations(next),
                getMergeSqlTableCalculations(saved),
            ).length > 0 ||
                sources.some(
                    (source) =>
                        getChangedSqlTableCalculationNames(
                            source.next.tableCalculations,
                            source.saved?.tableCalculations,
                        ).length > 0,
                )) &&
            auditedAbility.cannot(
                'manage',
                subject('CustomSqlTableCalculations', { ...projectContext }),
            )
        ) {
            throw new ForbiddenError(
                'User cannot save merged charts with new or modified SQL table calculations',
            );
        }

        for (const source of sources) {
            // eslint-disable-next-line no-await-in-loop -- each may load an explore; the first refusal stops
            await this.assertCanSaveCustomMetricSql(
                account,
                auditedAbility,
                projectContext,
                {
                    exploreName: source.next.explore,
                    additionalMetrics: source.next.additionalMetrics,
                },
                source.saved?.additionalMetrics ?? [],
            );
        }
    }

    /** Checks restoring each chart to a version as a write over its current one, outside any transaction. */
    private async assertCanRestore(
        account: Account,
        targets: { chartUuid: UUID; versionUuid: UUID }[],
    ): Promise<ChartRestore[]> {
        if (targets.length === 0) return [];
        const currentVersionUuids =
            await this.savedChartModel.getCurrentVersionUuids(
                targets.map((target) => target.chartUuid),
            );
        const auditedAbility = this.createAuditedAbility(account);
        return Promise.all(
            targets.map(async ({ chartUuid, versionUuid }) => {
                const currentVersionUuid = currentVersionUuids.get(chartUuid);
                if (currentVersionUuid === undefined) {
                    throw new NotFoundError('Chart not found');
                }
                const [current, restored] = await Promise.all([
                    this.savedChartModel.get(chartUuid, currentVersionUuid),
                    this.savedChartModel.get(chartUuid, versionUuid),
                ]);
                await this.assertCanWriteChartSql(
                    account,
                    auditedAbility,
                    {
                        organizationUuid: current.organizationUuid,
                        projectUuid: current.projectUuid,
                        metadata: { savedChartUuid: current.uuid },
                    },
                    current,
                    restored,
                );
                return { chartUuid, currentVersionUuid, current, restored };
            }),
        );
    }

    /** Checks restoring each chart to its version at `versionTimestamp`; charts with none are left out. */
    async assertCanRestoreAt(
        account: Account,
        chartUuids: UUID[],
        versionTimestamp: Date,
    ): Promise<ChartRestore[]> {
        const targets = await Promise.all(
            chartUuids.map(async (chartUuid) => {
                const version =
                    await this.savedChartModel.getVersionSummaryAtTimestamp(
                        chartUuid,
                        versionTimestamp,
                    );
                return version
                    ? { chartUuid, versionUuid: version.versionUuid }
                    : null;
            }),
        );
        return this.assertCanRestore(
            account,
            targets.filter((target) => target !== null),
        );
    }

    /** Holds the charts against new versions, refusing any that changed since its restore was checked. */
    async lockCheckedRestores(
        restores: ChartRestore[],
        tx: Knex.Transaction,
    ): Promise<void> {
        if (restores.length === 0) return;
        const currentVersionUuids =
            await this.savedChartModel.lockCurrentVersionUuids(
                restores.map((restore) => restore.chartUuid),
                tx,
            );
        if (
            restores.some(
                (restore) =>
                    currentVersionUuids.get(restore.chartUuid) !==
                    restore.currentVersionUuid,
            )
        ) {
            throw new ConflictError(
                'The chart changed while it was being restored. Try again.',
            );
        }
    }

    async createVersion(
        account: Account,
        savedChartUuid: string,
        data: CreateSavedChartVersion,
    ): Promise<SavedChart> {
        // Embed writes run as the write actor and only inside the write spaces
        const { user, embedWriteActions } = getAccountWriteContext(account);
        const { preserveVerification, ...chartVersion } = data;
        const existingChart = await this.savedChartModel.get(savedChartUuid);
        await assertCanSaveInDevelopmentView(existingChart.projectUuid);
        const {
            organizationUuid,
            projectUuid,
            spaceUuid,
            dashboardUuid,
            metricQuery: {
                metrics: oldChartMetrics,
                dimensions: oldChartDimensions,
            },
        } = existingChart;

        if (
            embedWriteActions &&
            !embedWriteActions.writeSpaceUuids.includes(spaceUuid)
        ) {
            throw new ForbiddenError(
                'Embed token does not allow updating charts outside the write spaces',
            );
        }

        // Embed write actors stay space-only: grant parity for embed
        // identities is a separate decision.
        const { inheritsFromOrgOrProject, access, directOnly } =
            embedWriteActions
                ? await this.spacePermissionService.resolveAccess(
                      user.userUuid,
                      { type: 'space', spaceUuid },
                  )
                : await this.spacePermissionService.resolveAccess(
                      user.userUuid,
                      {
                          type: 'chart',
                          chartUuid: savedChartUuid,
                          dashboardUuid,
                          spaceUuid,
                      },
                  );

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('SavedChart', {
                    organizationUuid,
                    projectUuid,
                    inheritsFromOrgOrProject,
                    access,
                    metadata: { savedChartUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.assertCanMutateVerifiedChart({
            user,
            chartUuid: savedChartUuid,
            projectUuid,
            organizationUuid,
        });

        const merge = chartVersion.merge
            ? normalizeSavedMergeDefinition(
                  chartVersion.merge,
                  chartVersion.metricQuery,
              )
            : chartVersion.merge;
        if (chartVersion.merge && !merge) {
            throw new ParameterError('Invalid saved merge definition.');
        }

        await this.assertCanWriteChartSql(
            account,
            auditedAbility,
            { organizationUuid, projectUuid, metadata: { savedChartUuid } },
            existingChart,
            { metricQuery: chartVersion.metricQuery, merge },
        );

        await this.validateMetricReferences(
            projectUuid,
            chartVersion.metricQuery,
        );

        const verificationAfterUpdate =
            await this.getVerificationAfterChartUpdate({
                user,
                chartUuid: savedChartUuid,
                projectUuid,
                organizationUuid,
                preserveVerification,
            });

        if (!embedWriteActions) {
            const draftResult = await this.maybeStoreDraft(
                user,
                existingChart,
                {
                    tableName: chartVersion.tableName,
                    metricQuery: chartVersion.metricQuery,
                    chartConfig: chartVersion.chartConfig,
                    tableConfig: chartVersion.tableConfig,
                    pivotConfig: chartVersion.pivotConfig,
                    parameters: chartVersion.parameters,
                    merge,
                    verified: verificationAfterUpdate !== null,
                },
                verificationAfterUpdate,
                { inheritsFromOrgOrProject, access },
            );
            if (draftResult) return draftResult;
        }

        const savedChart = await this.savedChartModel.createVersion(
            savedChartUuid,
            chartVersion,
            user,
            undefined,
            { projectUuid, dashboardUuid: dashboardUuid ?? null, spaceUuid },
        );

        if (!verificationAfterUpdate) {
            await this.contentVerificationModel.unverify(
                ContentType.CHART,
                savedChartUuid,
            );
        }

        const formulaProperties =
            SavedChartService.getFormulaTableCalculationEventProperties(
                savedChart,
                'updated',
            );
        if (formulaProperties) {
            this.analytics.track({
                event: 'formula_table_calculation.saved',
                userId: user.userUuid,
                properties: formulaProperties,
            });
        }

        const sqlProperties =
            SavedChartService.getSqlTableCalculationEventProperties(
                savedChart,
                'updated',
            );
        if (sqlProperties) {
            this.analytics.track({
                event: 'sql_table_calculation.saved',
                userId: user.userUuid,
                properties: sqlProperties,
            });
        }

        const templateProperties =
            SavedChartService.getTemplateTableCalculationEventProperties(
                savedChart,
                'updated',
            );
        if (templateProperties) {
            this.analytics.track({
                event: 'template_table_calculation.saved',
                userId: user.userUuid,
                properties: templateProperties,
            });
        }

        SavedChartService.getConditionalFormattingEventProperties(
            savedChart,
        )?.forEach((properties) => {
            this.analytics.track({
                event: 'conditional_formatting_rule.saved',
                userId: user.userUuid,
                properties,
            });
        });

        let cachedExplore: Explore | ExploreError | undefined;
        try {
            cachedExplore = await this.projectModel.getExploreFromCache(
                projectUuid,
                savedChart.tableName,
            );

            await this.updateChartFieldUsage(projectUuid, cachedExplore, {
                oldChartFields: {
                    metrics: oldChartMetrics,
                    dimensions: oldChartDimensions,
                },
                newChartFields: {
                    metrics: chartVersion.metricQuery.metrics,
                    dimensions: chartVersion.metricQuery.dimensions,
                },
            });
        } catch (error) {
            this.logger.error(
                `Error updating chart field usage for chart ${savedChartUuid}`,
                error,
            );
        }

        this.analytics.track({
            event: 'saved_chart_version.created',
            userId: user.userUuid,
            properties: SavedChartService.getCreateEventProperties(
                savedChart,
                {
                    viaDashboardGrant:
                        SavedChartService.hasDashboardGrantRow(access),
                    grantOnly: directOnly,
                },
                cachedExplore,
            ),
        });

        return {
            ...savedChart,
            verification: verificationAfterUpdate,
            inheritsFromOrgOrProject,
            access,
        };
    }

    async update(
        user: SessionUser,
        savedChartUuid: string,
        data: UpdateSavedChart,
    ): Promise<SavedChart> {
        const { preserveVerification, ...chartUpdate } = data;
        const existingChart =
            await this.savedChartModel.getSummary(savedChartUuid);
        const {
            organizationUuid,
            projectUuid,
            spaceUuid,
            dashboardUuid,
            name,
        } = existingChart;

        const { inheritsFromOrgOrProject, access, directOnly } =
            await this.spacePermissionService.resolveAccess(user.userUuid, {
                type: 'chart',
                chartUuid: savedChartUuid,
                dashboardUuid,
                spaceUuid,
            });

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('SavedChart', {
                    organizationUuid,
                    projectUuid,
                    inheritsFromOrgOrProject,
                    access,
                    metadata: { savedChartUuid, savedChartName: name },
                }),
            )
        ) {
            throw new ForbiddenError(
                "You don't have access to the space this chart belongs to",
            );
        }

        // A truthy spaceUuid detaches the chart from its dashboard and moves
        // it, so it needs the same space-only gate as moveToSpace on both ends.
        if (chartUpdate.spaceUuid) {
            await this.hasAccess(
                'update',
                { user, projectUuid },
                { savedChartUuid, spaceUuid: chartUpdate.spaceUuid },
            );
        }

        await this.assertCanMutateVerifiedChart({
            user,
            chartUuid: savedChartUuid,
            projectUuid,
            organizationUuid,
        });

        if (chartUpdate.colorPaletteUuid) {
            const palette = await this.organizationModel.findColorPalette(
                organizationUuid,
                chartUpdate.colorPaletteUuid,
            );
            if (!palette) {
                throw new ParameterError(
                    'Color palette does not belong to this organization',
                );
            }
        }

        const verificationAfterUpdate =
            await this.getVerificationAfterChartUpdate({
                user,
                chartUuid: savedChartUuid,
                projectUuid,
                organizationUuid,
                preserveVerification,
            });

        const chartDraftFields: ChartDraftOverlay = {
            ...(chartUpdate.name !== undefined && { name: chartUpdate.name }),
            ...(chartUpdate.description !== undefined && {
                description: chartUpdate.description,
            }),
            ...(chartUpdate.spaceUuid !== undefined && {
                spaceUuid: chartUpdate.spaceUuid,
            }),
            ...(chartUpdate.name !== undefined ||
            chartUpdate.description !== undefined
                ? { verified: verificationAfterUpdate !== null }
                : {}),
        };
        const draftResult = await this.maybeStoreDraft(
            user,
            existingChart,
            chartDraftFields,
            verificationAfterUpdate,
            { inheritsFromOrgOrProject, access },
        );
        if (draftResult) return draftResult;

        const savedChart = await this.savedChartModel.update(
            savedChartUuid,
            chartUpdate,
            { projectUuid, dashboardUuid: dashboardUuid ?? null, spaceUuid },
        );

        if (!verificationAfterUpdate) {
            await this.contentVerificationModel.unverify(
                ContentType.CHART,
                savedChartUuid,
            );
        }

        const cachedExplore = await this.projectModel.getExploreFromCache(
            projectUuid,
            savedChart.tableName,
        );
        this.analytics.track({
            event: 'saved_chart.updated',
            userId: user.userUuid,
            properties: {
                projectId: savedChart.projectUuid,
                savedQueryId: savedChartUuid,
                dashboardId: savedChart.dashboardUuid ?? undefined,
                virtualViewId:
                    cachedExplore?.type === ExploreType.VIRTUAL
                        ? cachedExplore.name
                        : undefined,
                ...SavedChartService.getChartConfigEventProperties(savedChart),
                viaDashboardGrant:
                    SavedChartService.hasDashboardGrantRow(access),
                grantOnly: directOnly,
            },
        });
        if (dashboardUuid && !savedChart.dashboardUuid) {
            this.analytics.track({
                event: 'dashboard_chart.moved',
                userId: user.userUuid,
                properties: {
                    projectId: savedChart.projectUuid,
                    savedQueryId: savedChartUuid,
                    dashboardId: dashboardUuid,
                    spaceId: savedChart.spaceUuid,
                },
            });
        }
        return {
            ...savedChart,
            verification: verificationAfterUpdate,
            inheritsFromOrgOrProject,
            access,
        };
    }

    private async getVerificationAfterChartUpdate({
        user,
        chartUuid,
        projectUuid,
        organizationUuid,
        preserveVerification,
    }: {
        user: SessionUser;
        chartUuid: string;
        projectUuid: string;
        organizationUuid: string;
        preserveVerification?: boolean;
    }): Promise<ContentVerificationInfo | null> {
        return getVerificationAfterUpdate(
            {
                contentVerificationModel: this.contentVerificationModel,
                ability: this.createAuditedAbility(user),
                user,
            },
            {
                contentType: ContentType.CHART,
                contentUuid: chartUuid,
                projectUuid,
                organizationUuid,
                preserveVerification,
            },
        );
    }

    private async assertCanMutateVerifiedChart({
        user,
        chartUuid,
        projectUuid,
        organizationUuid,
    }: {
        user: SessionUser;
        chartUuid: string;
        projectUuid: string;
        organizationUuid: string;
    }): Promise<void> {
        await assertCanMutateVerifiedContent(
            {
                contentVerificationModel: this.contentVerificationModel,
                ability: this.createAuditedAbility(user),
                user,
            },
            {
                contentType: ContentType.CHART,
                contentUuid: chartUuid,
                projectUuid,
                organizationUuid,
            },
        );
    }

    async togglePinning(
        user: SessionUser,
        savedChartUuid: string,
    ): Promise<TogglePinnedItemInfo> {
        const { organizationUuid, projectUuid, pinnedListUuid, spaceUuid } =
            await this.savedChartModel.getSummary(savedChartUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('PinnedItems', {
                    organizationUuid,
                    projectUuid,
                    metadata: { savedChartUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (!(await this.hasChartSpaceAccess(user, spaceUuid))) {
            throw new ForbiddenError();
        }

        if (pinnedListUuid) {
            await this.pinnedListModel.deleteItem({
                pinnedListUuid,
                savedChartUuid,
            });
        } else {
            await this.pinnedListModel.addItem({
                projectUuid,
                savedChartUuid,
            });
        }
        const pinnedList =
            await this.pinnedListModel.getPinnedListAndItems(projectUuid);

        this.analytics.track({
            event: 'pinned_list.updated',
            userId: user.userUuid,
            properties: {
                projectId: projectUuid,
                organizationId: organizationUuid,
                location: 'homepage',
                pinnedListId: pinnedList.pinnedListUuid,
                pinnedItems: pinnedList.items,
            },
        });

        return {
            projectUuid,
            spaceUuid,
            pinnedListUuid: pinnedList.pinnedListUuid,
            isPinned: !!pinnedList.items.find(
                (item) => item.savedChartUuid === savedChartUuid,
            ),
        };
    }

    async updateMultiple(
        user: SessionUser,
        projectUuid: string,
        data: UpdateMultipleSavedChart[],
    ): Promise<SavedChart[]> {
        // Space-only by design: SavedChartModel.updateMultiple filters
        // `space_id IS NOT NULL`, so it never touches dashboard-owned charts —
        // there is nothing for a dashboard grant to authorize here. Both the
        // current and target space are checked with space access.
        const chartSpaceContexts = await Promise.all(
            data.map(async (chart) => {
                const existingChart = await this.savedChartModel.getSummary(
                    chart.uuid,
                );
                const { spaceUuid: currentSpaceUuid } = existingChart;
                const [spaceContexts, verification] = await Promise.all([
                    Promise.all(
                        [currentSpaceUuid, chart.spaceUuid].map((spaceUuid) =>
                            this.spacePermissionService.resolveAccess(
                                user.userUuid,
                                { type: 'space', spaceUuid },
                            ),
                        ),
                    ),
                    this.contentVerificationModel.getByContent(
                        ContentType.CHART,
                        chart.uuid,
                    ),
                ]);
                return {
                    chart,
                    existingChart,
                    spaceContexts,
                    verification,
                };
            }),
        );
        const auditedAbility = this.createAuditedAbility(user);
        const hasAllAccess = auditedAbility.canBulk(
            'update',
            chartSpaceContexts.flatMap(({ chart, spaceContexts }) =>
                spaceContexts.map(
                    ({ inheritsFromOrgOrProject, access, organizationUuid }) =>
                        subject('SavedChart', {
                            organizationUuid,
                            projectUuid,
                            inheritsFromOrgOrProject,
                            access,
                            metadata: { savedChartUuid: chart.uuid },
                        }),
                ),
            ),
        );

        if (hasAllAccess.includes(false)) {
            throw new ForbiddenError();
        }

        await Promise.all(
            chartSpaceContexts.map(async ({ existingChart }) => {
                await this.assertCanMutateVerifiedChart({
                    user,
                    chartUuid: existingChart.uuid,
                    projectUuid: existingChart.projectUuid,
                    organizationUuid: existingChart.organizationUuid,
                });
            }),
        );

        const draftBases = await Promise.all(
            chartSpaceContexts.map(({ existingChart }) =>
                this.resolveDraftBase(existingChart),
            ),
        );
        // Draft upserts are idempotent and happen before the transactional
        // published update, so a retry cannot duplicate or partially publish.
        const draftResults = await Promise.all(
            chartSpaceContexts.map(
                async (
                    { chart, existingChart, spaceContexts, verification },
                    index,
                ) => {
                    const base = draftBases[index];
                    return base === null
                        ? undefined
                        : this.storeDraft(
                              user,
                              existingChart,
                              {
                                  name: chart.name,
                                  description: chart.description,
                                  spaceUuid: chart.spaceUuid,
                              },
                              verification,
                              spaceContexts[1],
                              base,
                          );
                },
            ),
        );

        const directUpdates = data.filter(
            (_chart, index) => draftBases[index] === null,
        );
        const savedChartsDaos =
            directUpdates.length > 0
                ? await this.savedChartModel.updateMultiple(
                      projectUuid,
                      directUpdates,
                  )
                : [];
        const savedCharts = await Promise.all(
            savedChartsDaos.map(async (savedChart) => {
                const { inheritsFromOrgOrProject, access } =
                    await this.spacePermissionService.resolveAccess(
                        user.userUuid,
                        { type: 'space', spaceUuid: savedChart.spaceUuid },
                    );
                return {
                    ...savedChart,
                    inheritsFromOrgOrProject,
                    access,
                };
            }),
        );
        const savedChartsByUuid = new Map(
            savedCharts.map((savedChart) => [savedChart.uuid, savedChart]),
        );
        this.analytics.track({
            event: 'saved_chart.updated_multiple',
            userId: user.userUuid,
            properties: {
                savedChartIds: data.map((chart) => chart.uuid),
                projectId: projectUuid,
            },
        });
        return data.map((chart, index) => {
            const result =
                draftResults[index] ?? savedChartsByUuid.get(chart.uuid);
            if (!result) throw new NotFoundError('Saved query not found');
            return result;
        });
    }

    async delete(
        user: SessionUser,
        savedChartUuidOrSlug: UuidOrSlug,
        options?: ContentAsCodeDeleteOptions,
    ): Promise<UUID> {
        const {
            uuid: resolvedUuid,
            organizationUuid,
            projectUuid,
            spaceUuid,
            dashboardUuid,
            slug,
            metricQuery: { metrics, dimensions },
            tableName,
        } = await this.savedChartModel.get(savedChartUuidOrSlug, undefined, {
            projectUuid: options?.projectUuid,
        });

        let deleteAuditContext = { viaDashboardGrant: false, grantOnly: false };
        if (options?.bypassPermissions) {
            this.logBypassEvent(user, 'delete', {
                type: 'SavedChart',
                metadata: { savedChartUuid: resolvedUuid },
                organizationUuid,
                projectUuid,
            });
        } else {
            const { inheritsFromOrgOrProject, access, directOnly } =
                await this.spacePermissionService.resolveAccess(user.userUuid, {
                    type: 'chart',
                    chartUuid: resolvedUuid,
                    dashboardUuid,
                    spaceUuid,
                });
            deleteAuditContext = {
                viaDashboardGrant:
                    SavedChartService.hasDashboardGrantRow(access),
                grantOnly: directOnly,
            };
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'delete',
                    subject('SavedChart', {
                        organizationUuid,
                        projectUuid,
                        inheritsFromOrgOrProject,
                        access,
                        metadata: { savedChartUuid: resolvedUuid },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }

            await this.assertCanMutateVerifiedChart({
                user,
                chartUuid: resolvedUuid,
                projectUuid,
                organizationUuid,
            });
        }

        await this.assertCanDeleteGitBackedChart(user, {
            projectUuid,
            slug,
        });

        if (this.lightdashConfig.softDelete.enabled) {
            await this.softDelete(user, resolvedUuid, {
                bypassPermissions: true, // perms checked above
                contentAsCodePolicyChecked: true,
                projectUuid,
            });
        } else {
            await this.permanentDelete(user, resolvedUuid, {
                bypassPermissions: true, // perms checked above
                contentAsCodePolicyChecked: true,
                projectUuid,
            });
        }

        try {
            const cachedExplore = await this.projectModel.getExploreFromCache(
                projectUuid,
                tableName,
            );

            await this.updateChartFieldUsage(projectUuid, cachedExplore, {
                oldChartFields: {
                    metrics,
                    dimensions,
                },
                newChartFields: {
                    metrics: [],
                    dimensions: [],
                },
            });
        } catch (error) {
            this.logger.error(
                `Error updating chart field usage for chart ${resolvedUuid}`,
                error,
            );
        }

        this.analytics.track({
            event: 'saved_chart.deleted',
            userId: user.userUuid,
            properties: {
                savedQueryId: resolvedUuid,
                projectId: projectUuid,
                softDelete: this.lightdashConfig.softDelete.enabled,
                ...deleteAuditContext,
            },
        });
        return resolvedUuid;
    }

    async softDelete(
        user: SessionUser,
        savedChartUuidOrSlug: UuidOrSlug,
        options?: ContentAsCodeDeleteOptions,
    ): Promise<void> {
        const chart =
            !options?.contentAsCodePolicyChecked || !options?.bypassPermissions
                ? await this.savedChartModel.get(
                      savedChartUuidOrSlug,
                      undefined,
                      {
                          projectUuid: options?.projectUuid,
                      },
                  )
                : undefined;
        const resolvedChartUuid = chart?.uuid ?? savedChartUuidOrSlug;
        const resolvedProjectUuid = chart?.projectUuid ?? options?.projectUuid;
        if (options?.bypassPermissions) {
            this.logBypassEvent(user, 'delete', {
                type: 'SavedChart',
                metadata: { savedChartUuid: resolvedChartUuid },
                organizationUuid: user.organizationUuid ?? 'unknown',
            });
        } else {
            if (!chart) throw new NotFoundError('Chart not found');
            const { inheritsFromOrgOrProject, access } =
                await this.spacePermissionService.resolveAccess(user.userUuid, {
                    type: 'chart',
                    chartUuid: resolvedChartUuid,
                    dashboardUuid: chart.dashboardUuid,
                    spaceUuid: chart.spaceUuid,
                });
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'delete',
                    subject('SavedChart', {
                        organizationUuid: chart.organizationUuid,
                        projectUuid: chart.projectUuid,
                        inheritsFromOrgOrProject,
                        access,
                        metadata: {
                            savedChartUuid: resolvedChartUuid,
                            savedChartName: chart.name,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }

            await this.assertCanMutateVerifiedChart({
                user,
                chartUuid: resolvedChartUuid,
                projectUuid: chart.projectUuid,
                organizationUuid: chart.organizationUuid,
            });
        }

        if (!options?.contentAsCodePolicyChecked && chart) {
            await this.assertCanDeleteGitBackedChart(user, chart);
        }

        const deletedChart = await this.savedChartModel.softDelete(
            resolvedChartUuid,
            user.userUuid,
            resolvedProjectUuid
                ? { projectUuid: resolvedProjectUuid }
                : undefined,
        );

        await this.schedulerService.softDeleteByChartUuid(
            user,
            deletedChart.uuid,
            {
                projectUuid: deletedChart.projectUuid,
                organizationUuid: deletedChart.organizationUuid,
            },
            { bypassPermissions: true }, // chart delete authorized above
        );
    }

    async getViewStats(
        user: SessionUser,
        savedChartUuid: string,
    ): Promise<DetailedViewStatistics> {
        const savedChart =
            await this.savedChartModel.getSummary(savedChartUuid);
        const { inheritsFromOrgOrProject, access } =
            await this.spacePermissionService.resolveAccess(user.userUuid, {
                type: 'chart',
                chartUuid: savedChart.uuid,
                dashboardUuid: savedChart.dashboardUuid,
                spaceUuid: savedChart.spaceUuid,
            });
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('SavedChart', {
                    ...savedChart,
                    inheritsFromOrgOrProject,
                    access,
                    metadata: {
                        savedChartUuid: savedChart.uuid,
                        savedChartName: savedChart.name,
                    },
                }),
            )
        ) {
            throw new ForbiddenError(
                "You don't have access to the space this chart belongs to",
            );
        }
        return this.analyticsModel.getChartViewStats(savedChartUuid);
    }

    private async checkPermissions(
        account: Account,
        space: SpaceSummaryBase,
        savedChart: SavedChartDAO,
    ): Promise<{
        access: SpaceAccess[];
        inheritsFromOrgOrProject: boolean;
    }> {
        let access;
        let inheritsFromOrgOrProject: boolean;
        let permissionActor: Account | SessionUser = account;
        if (isJwtUser(account)) {
            const { embedWriteUser } = account;
            if (
                embedWriteUser &&
                getEmbedActorChartSpaceUuids(account).includes(space.uuid)
            ) {
                permissionActor = embedWriteUser;
                const spaceCtx =
                    await this.spacePermissionService.resolveAccess(
                        embedWriteUser.userUuid,
                        { type: 'space', spaceUuid: space.uuid },
                    );

                access = spaceCtx.access;
                inheritsFromOrgOrProject = spaceCtx.inheritsFromOrgOrProject;
            } else {
                await this.permissionsService.checkEmbedPermissions(
                    account,
                    savedChart.uuid,
                );
                // We pass this access everytime, but we only define the ability
                // rule for this chart only if the JWT is type: 'chart'.
                // Dashboards won't have `access` defined in their abilityRules,
                // so this CASL check will pass for them.
                // TODO: Get all chartUuids for a given dashboard in the middleware.
                //       https://linear.app/lightdash/issue/CENG-110/front-load-available-charts-for-dashboard-requests
                access = [{ chartUuid: savedChart.uuid }];
                const spaceCtx =
                    await this.spacePermissionService.getAllSpaceAccessContext(
                        space.uuid,
                    );
                inheritsFromOrgOrProject = spaceCtx.inheritsFromOrgOrProject;
            }
        } else {
            const ctx = await this.spacePermissionService.resolveAccess(
                account.user.userUuid,
                {
                    type: 'chart',
                    chartUuid: savedChart.uuid,
                    dashboardUuid: savedChart.dashboardUuid,
                    spaceUuid: savedChart.spaceUuid,
                },
            );
            access = ctx.access;
            inheritsFromOrgOrProject = ctx.inheritsFromOrgOrProject;
        }

        const auditedAbility = this.createAuditedAbility(permissionActor);
        if (
            auditedAbility.cannot(
                'view',
                subject('SavedChart', {
                    ...savedChart,
                    inheritsFromOrgOrProject,
                    access,
                    metadata: {
                        savedChartUuid: savedChart.uuid,
                        savedChartName: savedChart.name,
                    },
                }),
            )
        ) {
            throw new ForbiddenError(
                "You don't have access to the space this chart belongs to",
            );
        }

        return {
            access: isJwtUser(account) ? [] : (access as SpaceAccess[]),
            inheritsFromOrgOrProject,
        };
    }

    async get(
        savedChartUuidOrSlug: string,
        account: Account,
        options?: { projectUuid?: string },
    ): Promise<SavedChart> {
        const projectUuid =
            options?.projectUuid && !isValidUuid(options.projectUuid)
                ? await this.projectModel.getUuidBySlug(
                      account.organization.organizationUuid ?? '',
                      options.projectUuid,
                  )
                : options?.projectUuid;
        const savedChart = await this.savedChartModel.get(
            savedChartUuidOrSlug,
            undefined,
            { projectUuid },
        );
        const space = await this.spaceModel.getSpaceSummary(
            savedChart.spaceUuid,
        );

        const { access, inheritsFromOrgOrProject } =
            await this.checkPermissions(account, space, savedChart);

        try {
            await this.projectModel.getExploreFromCache(
                savedChart.projectUuid,
                savedChart.tableName,
            );
        } catch (error) {
            if (error instanceof ExploreSplitError) throw error;
            if (!(error instanceof NotFoundError)) throw error;
        }

        void this.analyticsModel
            .addChartViewEvent(
                savedChart.uuid,
                account.isRegisteredUser() ? account.user.id : null,
            )
            .catch((e) =>
                this.logger.warn('Failed to track chart view event', {
                    error: e,
                }),
            );

        const projectViewContext =
            savedChart.projectType === ProjectType.PREVIEW
                ? 'preview'
                : 'backend';
        this.analytics.trackAccount(
            account,
            {
                event: 'saved_chart.view',
                properties: {
                    savedChartId: savedChart.uuid,
                    organizationId: savedChart.organizationUuid,
                    projectId: savedChart.projectUuid,
                    parametersCount: Object.keys(savedChart.parameters || {})
                        .length,
                    chartType: savedChart.chartConfig.type,
                },
            },
            {
                contentId: savedChart.uuid,
                contentType: 'chart',
                contentName: savedChart.name,
                projectName: savedChart.projectName ?? null,
                spaceId: savedChart.spaceUuid,
                spaceName: savedChart.spaceName,
                createdAt: savedChart.createdAt?.toISOString() ?? null,
                isVerified: !!savedChart.verification,
                context: account.isRegisteredUser()
                    ? projectViewContext
                    : 'embed',
                actorType: account.isRegisteredUser() ? 'user' : 'embed',
            },
        );

        return {
            ...savedChart,
            inheritsFromOrgOrProject,
            access,
        };
    }

    // Interactive chart pages opt into the caller's unpublished overlay.
    // Other consumers keep using `get`, which is always published-only.
    async getForViewer(
        user: SessionUser,
        savedChartUuidOrSlug: string,
        account: Account,
        options?: { projectUuid?: string },
    ): Promise<SavedChart> {
        const chart = await this.get(savedChartUuidOrSlug, account, options);
        return this.applyOpenDraftOverlay(user, chart);
    }

    async verifyChart(
        user: SessionUser,
        chartUuid: string,
    ): Promise<ContentVerificationInfo> {
        const savedChart = await this.savedChartModel.getSummary(chartUuid);
        const { organizationUuid, projectUuid } = savedChart;

        const auditedAbility = this.createAuditedAbility(user);

        if (
            auditedAbility.cannot(
                'manage',
                subject('ContentVerification', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid },
                }),
            )
        ) {
            throw new ForbiddenError('Only admins can verify charts');
        }

        await this.contentVerificationModel.verify(
            ContentType.CHART,
            chartUuid,
            projectUuid,
            user.userUuid,
        );

        const verification = await this.contentVerificationModel.getByContent(
            ContentType.CHART,
            chartUuid,
        );

        if (!verification) {
            throw new Error('Failed to verify chart');
        }

        this.analytics.track({
            event: 'content_verification.created',
            userId: user.userUuid,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                contentType: ContentType.CHART,
                contentId: chartUuid,
            },
        });

        return verification;
    }

    async unverifyChart(user: SessionUser, chartUuid: string): Promise<void> {
        const savedChart = await this.savedChartModel.getSummary(chartUuid);
        const { organizationUuid, projectUuid } = savedChart;

        const auditedAbility = this.createAuditedAbility(user);

        if (
            auditedAbility.cannot(
                'manage',
                subject('ContentVerification', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid },
                }),
            )
        ) {
            throw new ForbiddenError(
                'Only admins can remove chart verification',
            );
        }

        await this.contentVerificationModel.unverify(
            ContentType.CHART,
            chartUuid,
        );

        this.analytics.track({
            event: 'content_verification.deleted',
            userId: user.userUuid,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                contentType: ContentType.CHART,
                contentId: chartUuid,
            },
        });
    }

    private static getCreateSavedChartContext(
        account: Account,
        savedChart: CreateSavedChart,
        requestedDashboard: DashboardDAO | null,
    ): {
        user: SessionUser;
        savedChart: CreateSavedChart;
        dashboard: DashboardDAO | null;
    } {
        const { user, embedWriteActions } = getAccountWriteContext(account);

        if (!embedWriteActions) {
            return { user, savedChart, dashboard: requestedDashboard };
        }

        const { writeSpaceUuids } = embedWriteActions;
        if (
            requestedDashboard &&
            writeSpaceUuids.includes(requestedDashboard.spaceUuid)
        ) {
            return { user, savedChart, dashboard: requestedDashboard };
        }

        const requestedSpaceUuid = savedChart.spaceUuid ?? undefined;
        return {
            user,
            dashboard: null,
            savedChart: {
                ...savedChart,
                dashboardUuid: undefined,
                spaceUuid:
                    requestedSpaceUuid !== undefined &&
                    writeSpaceUuids.includes(requestedSpaceUuid)
                        ? requestedSpaceUuid
                        : writeSpaceUuids[0],
            },
        };
    }

    async create(
        account: Account,
        projectUuid: string,
        savedChart: CreateSavedChart,
    ): Promise<SavedChart> {
        await assertCanSaveInDevelopmentView(projectUuid);
        const requestedDashboard = savedChart.dashboardUuid
            ? await this.dashboardModel.getByIdOrSlug(
                  savedChart.dashboardUuid,
                  {
                      projectUuid,
                  },
              )
            : null;
        const {
            user,
            savedChart: chartToSave,
            dashboard,
        } = SavedChartService.getCreateSavedChartContext(
            account,
            savedChart,
            requestedDashboard,
        );
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        // When saving to a dashboard, always check permissions against the
        // dashboard's space — the chart's spaceUuid may refer to a different
        // space where the user has no access.
        const resolvedSpaceUuid = dashboard
            ? undefined
            : (chartToSave.spaceUuid ??
              (await this.spacePermissionService.getFirstViewableSpaceUuid(
                  user,
                  projectUuid,
              )));

        let inheritsFromOrgOrProject = true;
        let access: SpaceAccess[] = [];
        let createGrantOnly = false;
        if (resolvedSpaceUuid) {
            const spaceAccessContext =
                await this.spacePermissionService.resolveAccess(user.userUuid, {
                    type: 'space',
                    spaceUuid: resolvedSpaceUuid,
                });
            inheritsFromOrgOrProject =
                spaceAccessContext.inheritsFromOrgOrProject;
            access = spaceAccessContext.access;
        } else if (dashboard) {
            // Creating inside the dashboard stays in bounds, so grants count;
            // embed write actors stay space-only (see createVersion).
            const { embedWriteActions } = getAccountWriteContext(account);
            const dashboardAccessContext =
                await this.spacePermissionService.resolveAccess(
                    user.userUuid,
                    embedWriteActions
                        ? {
                              type: 'space',
                              spaceUuid: dashboard.spaceUuid,
                          }
                        : {
                              type: 'dashboard',
                              dashboardUuid: dashboard.uuid,
                              spaceUuid: dashboard.spaceUuid,
                          },
                );
            inheritsFromOrgOrProject =
                dashboardAccessContext.inheritsFromOrgOrProject;
            access = dashboardAccessContext.access;
            createGrantOnly = dashboardAccessContext.directOnly;
        }

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'create',
                subject('SavedChart', {
                    organizationUuid,
                    projectUuid,
                    inheritsFromOrgOrProject,
                    access,
                    metadata: {
                        resolvedSpaceUuid,
                        dashboardUuid: dashboard?.uuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (
            chartToSave.metricQuery.customDimensions?.some(
                isCustomSqlDimension,
            ) &&
            auditedAbility.cannot(
                'manage',
                subject('CustomFields', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'User cannot save queries with custom SQL dimensions',
            );
        }

        if (
            chartToSave.metricQuery.tableCalculations?.some(
                isSqlTableCalculation,
            ) &&
            auditedAbility.cannot(
                'manage',
                subject('CustomSqlTableCalculations', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'User cannot save queries with SQL table calculations',
            );
        }

        if (
            chartToSave.merge &&
            (!this.lightdashConfig.mergeQueryAuthoring.enabled ||
                auditedAbility.cannot(
                    'manage',
                    subject('MergeQuery', {
                        organizationUuid,
                        projectUuid,
                    }),
                ))
        ) {
            throw new ForbiddenError('User cannot save merged charts');
        }

        const chartBase = {
            ...chartToSave,
            chartConfig: applyNewChartDefaults(chartToSave.chartConfig),
            slug: generateSlug(chartToSave.name),
            updatedByUser: user,
        };
        let chartToCreate: CreateSavedChart & {
            updatedByUser: UpdatedByUser;
            slug: string;
        };
        if (resolvedSpaceUuid) {
            chartToCreate = {
                ...chartBase,
                spaceUuid: resolvedSpaceUuid,
                dashboardUuid: null,
            };
        } else if (dashboard) {
            chartToCreate = {
                ...chartBase,
                dashboardUuid: dashboard.uuid,
                spaceUuid: null,
            };
        } else {
            throw new Error(
                'Unable to save chart; no space or dashboard provided.',
            );
        }

        await this.validateMetricReferences(
            projectUuid,
            chartToSave.metricQuery,
        );

        await this.assertCanSaveCustomMetricSql(
            account,
            auditedAbility,
            { organizationUuid, projectUuid },
            chartToSave.metricQuery,
            [],
        );

        if (chartToSave.merge) {
            const merge = normalizeSavedMergeDefinition(
                chartToSave.merge,
                chartToSave.metricQuery,
            );
            if (!merge) {
                throw new ParameterError('Invalid saved merge definition.');
            }
            await this.assertCanWriteMergeSql(
                account,
                auditedAbility,
                { organizationUuid, projectUuid },
                null,
                merge,
            );
        }

        const newSavedChart = await this.savedChartModel.create(
            projectUuid,
            user.userUuid,
            chartToCreate,
        );

        const cachedExplore = await this.projectModel.getExploreFromCache(
            projectUuid,
            chartToSave.tableName,
        );

        this.analytics.track({
            event: 'saved_chart.created',
            userId: user.userUuid,
            properties: {
                ...SavedChartService.getCreateEventProperties(
                    newSavedChart,
                    {
                        viaDashboardGrant:
                            SavedChartService.hasDashboardGrantRow(access),
                        grantOnly: createGrantOnly,
                    },
                    cachedExplore,
                ),
                dashboardId: newSavedChart.dashboardUuid ?? undefined,
                virtualViewId:
                    cachedExplore?.type === ExploreType.VIRTUAL
                        ? cachedExplore.name
                        : undefined,
            },
        });

        const createFormulaProperties =
            SavedChartService.getFormulaTableCalculationEventProperties(
                newSavedChart,
                'created',
            );
        if (createFormulaProperties) {
            this.analytics.track({
                event: 'formula_table_calculation.saved',
                userId: user.userUuid,
                properties: createFormulaProperties,
            });
        }

        const createSqlProperties =
            SavedChartService.getSqlTableCalculationEventProperties(
                newSavedChart,
                'created',
            );
        if (createSqlProperties) {
            this.analytics.track({
                event: 'sql_table_calculation.saved',
                userId: user.userUuid,
                properties: createSqlProperties,
            });
        }

        const createTemplateProperties =
            SavedChartService.getTemplateTableCalculationEventProperties(
                newSavedChart,
                'created',
            );
        if (createTemplateProperties) {
            this.analytics.track({
                event: 'template_table_calculation.saved',
                userId: user.userUuid,
                properties: createTemplateProperties,
            });
        }

        SavedChartService.getConditionalFormattingEventProperties(
            newSavedChart,
        )?.forEach((properties) => {
            this.analytics.track({
                event: 'conditional_formatting_rule.saved',
                userId: user.userUuid,
                properties,
            });
        });

        try {
            await this.updateChartFieldUsage(projectUuid, cachedExplore, {
                oldChartFields: {
                    metrics: [],
                    dimensions: [],
                },
                newChartFields: {
                    metrics: newSavedChart.metricQuery.metrics,
                    dimensions: newSavedChart.metricQuery.dimensions,
                },
            });
        } catch (error) {
            this.logger.error(
                `Error updating chart field usage for chart ${newSavedChart.uuid}`,
                error,
            );
        }

        return {
            ...newSavedChart,
            inheritsFromOrgOrProject,
            access,
        };
    }

    async duplicate(
        user: SessionUser,
        projectUuid: string,
        chartUuid: string,
        data: { chartName: string; chartDesc: string },
    ): Promise<SavedChart> {
        await assertCanSaveInDevelopmentView(projectUuid);
        const chart = await this.savedChartModel.get(chartUuid);
        // Duplicating a dashboard-owned chart re-creates it inside the same
        // owning dashboard, so its grants count; space charts resolve through
        // their space target.
        const { inheritsFromOrgOrProject, access, directOnly } =
            await this.spacePermissionService.resolveAccess(
                user.userUuid,
                chart.dashboardUuid
                    ? {
                          type: 'dashboard',
                          dashboardUuid: chart.dashboardUuid,
                          spaceUuid: chart.spaceUuid,
                      }
                    : { type: 'space', spaceUuid: chart.spaceUuid },
            );
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'create',
                subject('SavedChart', {
                    ...chart,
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
                "You don't have access to the space this chart belongs to",
            );
        }
        let duplicatedChart: CreateSavedChart & {
            updatedByUser: UpdatedByUser;
            slug: string;
        };

        const base = {
            ...chart,
            name: data.chartName,
            description: data.chartDesc,
            updatedByUser: user,
            slug: chart.slug,
        };
        if (chart.dashboardUuid) {
            duplicatedChart = {
                ...base,
                dashboardUuid: chart.dashboardUuid,
                spaceUuid: null,
            };
        } else {
            duplicatedChart = {
                ...base,
                dashboardUuid: null,
            };
        }

        const newSavedChart = await this.savedChartModel.create(
            projectUuid,
            user.userUuid,
            duplicatedChart,
        );
        const cachedExplore = await this.projectModel.getExploreFromCache(
            projectUuid,
            newSavedChart.tableName,
        );

        const newSavedChartProperties =
            SavedChartService.getCreateEventProperties(
                newSavedChart,
                {
                    viaDashboardGrant:
                        SavedChartService.hasDashboardGrantRow(access),
                    grantOnly: directOnly,
                },
                cachedExplore,
            );

        this.analytics.track({
            event: 'saved_chart.created',
            userId: user.userUuid,
            properties: {
                ...newSavedChartProperties,
                duplicated: true,
                dashboardId: newSavedChart.dashboardUuid ?? undefined,
                virtualViewId:
                    cachedExplore?.type === ExploreType.VIRTUAL
                        ? cachedExplore.name
                        : undefined,
            },
        });

        this.analytics.track({
            event: 'duplicated_chart_created',
            userId: user.userUuid,
            properties: {
                ...newSavedChartProperties,
                newSavedQueryId: newSavedChartProperties.savedQueryId,
                duplicateOfSavedQueryId: chartUuid,
            },
        });

        const duplicateFormulaProperties =
            SavedChartService.getFormulaTableCalculationEventProperties(
                newSavedChart,
                'created',
            );
        if (duplicateFormulaProperties) {
            this.analytics.track({
                event: 'formula_table_calculation.saved',
                userId: user.userUuid,
                properties: duplicateFormulaProperties,
            });
        }

        const duplicateSqlProperties =
            SavedChartService.getSqlTableCalculationEventProperties(
                newSavedChart,
                'created',
            );
        if (duplicateSqlProperties) {
            this.analytics.track({
                event: 'sql_table_calculation.saved',
                userId: user.userUuid,
                properties: duplicateSqlProperties,
            });
        }

        const duplicateTemplateProperties =
            SavedChartService.getTemplateTableCalculationEventProperties(
                newSavedChart,
                'created',
            );
        if (duplicateTemplateProperties) {
            this.analytics.track({
                event: 'template_table_calculation.saved',
                userId: user.userUuid,
                properties: duplicateTemplateProperties,
            });
        }

        try {
            await this.updateChartFieldUsage(projectUuid, cachedExplore, {
                oldChartFields: {
                    metrics: [],
                    dimensions: [],
                },
                newChartFields: {
                    metrics: newSavedChart.metricQuery.metrics,
                    dimensions: newSavedChart.metricQuery.dimensions,
                },
            });
        } catch (error) {
            this.logger.error(
                `Error updating chart field usage for chart ${newSavedChart.uuid}`,
                error,
            );
        }

        return {
            ...newSavedChart,
            inheritsFromOrgOrProject,
            access,
        };
    }

    async getSchedulers(
        user: SessionUser,
        chartUuid: string,
        searchQuery?: string,
        paginateArgs?: KnexPaginateArgs,
        filters?: {
            formats?: string[];
        },
        includeLatestRun?: boolean,
    ): Promise<KnexPaginatedData<SchedulerAndTargets[]>> {
        const chart = await this.checkCreateScheduledDeliveryAccess(
            user,
            chartUuid,
        );
        const auditedAbility = this.createAuditedAbility(user);
        const canManageAll = auditedAbility.can(
            'manage',
            subject('ScheduledDeliveries', {
                organizationUuid: chart.organizationUuid,
                projectUuid: chart.projectUuid,
            }),
        );
        const schedulers = await this.schedulerModel.getSchedulers({
            projectUuid: chart.projectUuid,
            organizationUuid: chart.organizationUuid,
            paginateArgs,
            searchQuery,
            filters: {
                resourceType: 'chart',
                resourceUuids: [chartUuid],
                formats: filters?.formats,
                ...(canManageAll
                    ? {}
                    : { createdByUserUuids: [user.userUuid] }),
            },
        });

        if (!includeLatestRun) {
            return schedulers;
        }

        return this.schedulerModel.attachLatestRunToSchedulers(schedulers);
    }

    async getSchedulerRuns(
        user: SessionUser,
        chartUuid: string,
        schedulerUuid: string,
        paginateArgs?: KnexPaginateArgs,
        searchQuery?: string,
        sort?: { column: string; direction: 'asc' | 'desc' },
        filters?: {
            statuses?: SchedulerRunStatus[];
            destinations?: string[];
        },
    ): Promise<KnexPaginatedData<SchedulerRun[]>> {
        const scheduler = await this.schedulerModel.getScheduler(schedulerUuid);
        const chart = await this.savedChartModel.getSummary(chartUuid);
        const auditedAbility = this.createAuditedAbility(user);
        // Authorize before revealing whether the scheduler belongs to this
        // chart, so unauthorized callers can't distinguish 404 (wrong chart)
        // from 403 (right chart, no access).
        if (
            auditedAbility.cannot(
                'manage',
                subject('ScheduledDeliveries', {
                    organizationUuid: chart.organizationUuid,
                    projectUuid: chart.projectUuid,
                    userUuid: scheduler.createdBy,
                    metadata: { chartUuid, schedulerUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (scheduler.savedChartUuid !== chartUuid) {
            throw new NotFoundError('Scheduler not found');
        }
        return this.schedulerModel.getProjectSchedulerRuns({
            projectUuid: chart.projectUuid,
            paginateArgs,
            searchQuery,
            sort,
            filters: {
                schedulerUuids: [schedulerUuid],
                statuses: filters?.statuses,
                destinations: filters?.destinations,
            },
        });
    }

    async createScheduler(
        user: SessionUser,
        chartUuid: string,
        newScheduler: CreateSchedulerAndTargetsWithoutIds,
        { validateGoogleSheet }: GoogleSheetValidationOptions = {
            validateGoogleSheet: true,
        },
    ): Promise<SchedulerAndTargets> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        if (!isValidFrequency(newScheduler.cron)) {
            throw new ParameterError(
                'Frequency not allowed, custom input is limited to hourly',
            );
        }

        if (!isValidTimezone(newScheduler.timezone)) {
            throw new ParameterError('Timezone string is not valid');
        }

        if (!newScheduler.targets || !Array.isArray(newScheduler.targets)) {
            throw new ParameterError(
                'Targets is required and must be an array',
            );
        }

        // Validate Google Sheets file if format is GSHEETS
        if (newScheduler.format === SchedulerFormat.GSHEETS) {
            if (!isSchedulerGsheetsOptions(newScheduler.options)) {
                throw new ParameterError(
                    'Google Sheets format requires valid gsheets options',
                );
            }

            if (validateGoogleSheet) {
                try {
                    const refreshToken = await this.userService.getRefreshToken(
                        user.userUuid,
                    );
                    await this.googleDriveClient.assertFileIsGoogleSheet(
                        refreshToken,
                        newScheduler.options.gdriveId,
                    );
                } catch (error) {
                    if (error instanceof UnexpectedGoogleSheetsError) {
                        throw error; // Already has clear user-facing message
                    }
                    if (error instanceof GoogleSheetsTransientError) {
                        throw error; // Allow transient errors to propagate for retry
                    }
                    throw new MissingConfigError(
                        'Unable to validate Google Sheets file. Please ensure you have connected your Google account.',
                    );
                }
            }
        }

        const { projectUuid, organizationUuid } =
            await this.checkCreateScheduledDeliveryAccess(user, chartUuid);

        if (newScheduler.format === SchedulerFormat.GSHEETS) {
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('GoogleSheets', {
                        organizationUuid,
                        projectUuid,
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
        }

        const chartScheduler: CreateSchedulerAndTargets = {
            ...newScheduler,
            createdBy: user.userUuid,
            dashboardUuid: null,
            savedChartUuid: chartUuid,
            savedSqlUuid: null,
        };
        if (isChartCreateScheduler(chartScheduler) && chartScheduler.filters) {
            assertCanReplaceChartFilters({
                ability: this.createAuditedAbility(user),
                chart: await this.savedChartModel.get(chartUuid),
                schedulerFilters: chartScheduler.filters,
            });
        }

        const scheduler =
            await this.schedulerModel.createScheduler(chartScheduler);
        logDeliveryChange({
            action: 'created',
            actorUserUuid: user.userUuid,
            organizationUuid,
            projectUuid,
            before: null,
            after: scheduler,
        });

        const createSchedulerEventData: SchedulerUpsertEvent = {
            userId: user.userUuid,
            event: 'scheduler.created',
            properties: {
                projectId: projectUuid,
                organizationId: organizationUuid,
                schedulerId: scheduler.schedulerUuid,
                ...getSchedulerResourceTypeAndId(scheduler),
                cronExpression: scheduler.cron,
                format: scheduler.format,
                cronString: cronstrue.toString(scheduler.cron, {
                    verbose: true,
                    throwExceptionOnParseError: false,
                }),
                targets:
                    scheduler.format === SchedulerFormat.GSHEETS
                        ? []
                        : scheduler.targets.map(getSchedulerTargetType),
                timeZone: getTimezoneLabel(scheduler.timezone),
                includeLinks: scheduler.includeLinks,
                plainTextEmail: scheduler.plainTextEmail,
                isThresholdAlert: (scheduler.thresholds?.length ?? 0) > 0,
                useCachedResults: scheduler.useCachedResults === true,
            },
        };
        this.analytics.track(createSchedulerEventData);

        await this.slackClient.joinChannels(
            user.organizationUuid,
            SchedulerModel.getSlackChannels(scheduler.targets),
        );

        const { schedulerTimezone: defaultTimezone } =
            await this.projectModel.get(projectUuid);

        await this.schedulerClient.generateDailyJobsForScheduler(
            scheduler,
            {
                organizationUuid,
                projectUuid,
                userUuid: user.userUuid,
            },
            defaultTimezone,
        );

        return scheduler;
    }

    async getHistory(
        user: SessionUser,
        chartUuid: string,
    ): Promise<ChartHistory> {
        const chart = await this.savedChartModel.getSummary(chartUuid);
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
                    ...chart,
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
                "You don't have access to the space this chart belongs to",
            );
        }
        const versions =
            await this.savedChartModel.getLatestVersionSummaries(chartUuid);
        this.analytics.track({
            event: 'saved_chart_history.view',
            userId: user.userUuid,
            properties: {
                projectId: chart.projectUuid,
                savedQueryId: chart.uuid,
                versionCount: versions.length,
            },
        });
        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.AgentIdentity,
            user: {
                organizationUuid: chart.organizationUuid,
                userUuid: user.userUuid,
            },
        });
        return {
            history: versions.map((version) =>
                withVersionAgentIdentity(version, enabled),
            ),
        };
    }

    async getVersion(
        user: SessionUser,
        chartUuid: string,
        versionUuid: string,
    ): Promise<ChartVersion> {
        const chart = await this.savedChartModel.getSummary(chartUuid);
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
                    ...chart,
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
                "You don't have access to the space this chart belongs to",
            );
        }

        const [chartVersionSummary, savedChart] = await Promise.all([
            this.savedChartModel.getVersionSummary(chartUuid, versionUuid),
            this.savedChartModel.get(chartUuid, versionUuid),
        ]);

        this.analytics.track({
            event: 'saved_chart_version.view',
            userId: user.userUuid,
            properties: {
                projectId: chart.projectUuid,
                savedQueryId: chart.uuid,
                versionId: versionUuid,
            },
        });

        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.AgentIdentity,
            user: {
                organizationUuid: chart.organizationUuid,
                userUuid: user.userUuid,
            },
        });
        return {
            ...withVersionAgentIdentity(chartVersionSummary, enabled),
            chart: {
                ...savedChart,
                inheritsFromOrgOrProject,
                access,
            },
        };
    }

    async rollback(
        account: RegisteredAccount,
        chartUuid: UUID,
        versionUuid: UUID,
    ): Promise<void> {
        const user = toSessionUser(account);
        const { grantAudit, savedChart } = await this.checkUpdateAccess(
            user,
            chartUuid,
        );
        // The stored uuid: version lookups are keyed by it, whatever case the request used
        const [restore] = await this.assertCanRestore(account, [
            { chartUuid: savedChart.uuid, versionUuid },
        ]);
        const currentChartVersion = restore.current;
        const newChartVersion = await this.savedChartModel.transaction(
            async (tx) => {
                await this.lockCheckedRestores([restore], tx);
                return this.savedChartModel.createVersion(
                    restore.chartUuid,
                    restore.restored,
                    user,
                    tx,
                    {
                        projectUuid: savedChart.projectUuid,
                        dashboardUuid: savedChart.dashboardUuid ?? null,
                        spaceUuid: savedChart.spaceUuid,
                    },
                    getContentWriteAgentIdentity({
                        userUuid: user.userUuid,
                        organizationUuid: savedChart.organizationUuid,
                    }),
                );
            },
        );
        this.analytics.track({
            event: 'saved_chart_version.rollback',
            userId: user.userUuid,
            properties: {
                projectId: newChartVersion.projectUuid,
                savedQueryId: newChartVersion.uuid,
                versionId: versionUuid,
            },
        });

        let cachedExplore: Explore | ExploreError | undefined;
        try {
            cachedExplore = await this.projectModel.getExploreFromCache(
                newChartVersion.projectUuid,
                newChartVersion.tableName,
            );

            await this.updateChartFieldUsage(
                newChartVersion.projectUuid,
                cachedExplore,
                {
                    oldChartFields: {
                        metrics: currentChartVersion.metricQuery.metrics,
                        dimensions: currentChartVersion.metricQuery.dimensions,
                    },
                    newChartFields: {
                        metrics: newChartVersion.metricQuery.metrics,
                        dimensions: newChartVersion.metricQuery.dimensions,
                    },
                },
            );
        } catch (error) {
            this.logger.error(
                `Error updating chart field usage for chart ${newChartVersion.uuid}`,
                error,
            );
        }

        this.analytics.track({
            event: 'saved_chart_version.created',
            userId: user.userUuid,
            properties: SavedChartService.getCreateEventProperties(
                newChartVersion,
                grantAudit,
                cachedExplore,
            ),
        });
    }

    // Read-only view gate that honors direct access on the chart or on the
    // dashboard it is saved to. Not for boundary-crossing flows: use hasAccess.
    async assertCanView(
        user: SessionUser,
        {
            projectUuid,
            savedChartUuid,
        }: { projectUuid: string; savedChartUuid: string },
    ): Promise<void> {
        const chart = await this.savedChartModel.getSummary(savedChartUuid);
        if (!chart || chart.projectUuid !== projectUuid) {
            throw new NotFoundError('Chart not found');
        }
        const { inheritsFromOrgOrProject, access } =
            await this.spacePermissionService.resolveAccess(user.userUuid, {
                type: 'chart',
                chartUuid: chart.uuid,
                dashboardUuid: chart.dashboardUuid,
                spaceUuid: chart.spaceUuid,
            });
        if (
            this.createAuditedAbility(user).cannot(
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
            throw new ForbiddenError(
                "You don't have access to view this Chart",
            );
        }
    }

    // Deliberately space-only: shared gate for mixed callers including
    // moveToSpace (boundary-crossing — grants must never count) and
    // cross-service flows whose boundary semantics need per-caller review
    // before honoring dashboard grants here.
    async hasAccess(
        action: AbilityAction,
        actor: {
            user: SessionUser;
            projectUuid: string;
        },
        resource:
            | {
                  savedChartUuid: null;
                  spaceUuid: string;
              }
            | {
                  savedChartUuid: string;
                  spaceUuid?: string;
              },
    ): Promise<SpaceAccess[]> {
        let { spaceUuid } = resource;

        if (resource.savedChartUuid !== null) {
            const savedChart = await this.savedChartModel.getSummary(
                resource.savedChartUuid,
            );

            if (!savedChart) {
                throw new NotFoundError('Chart not found');
            }
            if (savedChart.projectUuid !== actor.projectUuid) {
                throw new NotFoundError('Chart not found');
            }

            if (savedChart.dashboardUuid) {
                const dashboard = await this.dashboardModel.getByIdOrSlug(
                    savedChart.dashboardUuid,
                );
                spaceUuid = dashboard.spaceUuid;
            } else {
                spaceUuid = savedChart.spaceUuid;
            }
        }

        if (!spaceUuid) {
            throw new NotFoundError('Space is required');
        }

        const {
            access: spaceAccess,
            inheritsFromOrgOrProject,
            organizationUuid,
        } = await this.spacePermissionService.resolveAccess(
            actor.user.userUuid,
            { type: 'space', spaceUuid },
        );

        const auditedAbility = this.createAuditedAbility(actor.user);
        const hasPermission = auditedAbility.can(
            action,
            subject('SavedChart', {
                organizationUuid,
                projectUuid: actor.projectUuid,
                inheritsFromOrgOrProject,
                access: spaceAccess,
                metadata: {
                    savedChartUuid: resource.savedChartUuid,
                    spaceUuid,
                },
            }),
        );

        if (!hasPermission) {
            throw new ForbiddenError(
                `You don't have access to ${action} this Chart`,
            );
        }

        if (resource.spaceUuid && spaceUuid !== resource.spaceUuid) {
            const {
                inheritsFromOrgOrProject: newSpaceInheritsFromOrgOrProject,
                access: newSpaceAccess,
                organizationUuid: newSpaceOrganizationUuid,
            } = await this.spacePermissionService.resolveAccess(
                actor.user.userUuid,
                { type: 'space', spaceUuid: resource.spaceUuid },
            );

            const hasPermissionInNewSpace = auditedAbility.can(
                action,
                subject('SavedChart', {
                    organizationUuid: newSpaceOrganizationUuid,
                    projectUuid: actor.projectUuid,
                    inheritsFromOrgOrProject: newSpaceInheritsFromOrgOrProject,
                    access: newSpaceAccess,
                    metadata: {
                        savedChartUuid: resource.savedChartUuid,
                        spaceUuid: resource.spaceUuid,
                    },
                }),
            );

            if (!hasPermissionInNewSpace) {
                throw new ForbiddenError(
                    `You don't have access to ${action} this Chart in the new space`,
                );
            }
        }

        return spaceAccess;
    }

    async moveToSpace(
        user: SessionUser,
        {
            projectUuid,
            itemUuid: savedChartUuid,
            targetSpaceUuid,
        }: {
            projectUuid: string;
            itemUuid: string;
            targetSpaceUuid: string | null;
        },
        {
            tx,
            checkForAccess = true,
            trackEvent = true,
        }: {
            tx?: Knex;
            checkForAccess?: boolean;
            trackEvent?: boolean;
        } = {},
    ): Promise<void> {
        if (!targetSpaceUuid) {
            throw new ParameterError(
                'You cannot move a chart outside of a space',
            );
        }

        if (checkForAccess) {
            await this.hasAccess(
                'update',
                { user, projectUuid },
                { savedChartUuid, spaceUuid: targetSpaceUuid },
            );

            const { organizationUuid } =
                await this.savedChartModel.getSummary(savedChartUuid);
            await this.assertCanMutateVerifiedChart({
                user,
                chartUuid: savedChartUuid,
                projectUuid,
                organizationUuid,
            });
        }

        await this.savedChartModel.moveToSpace(
            { projectUuid, itemUuid: savedChartUuid, targetSpaceUuid },
            { tx },
        );

        if (trackEvent) {
            this.analytics.track({
                event: 'saved_chart.moved',
                userId: user.userUuid,
                properties: {
                    projectId: projectUuid,
                    savedChartId: savedChartUuid,
                    newSpaceId: targetSpaceUuid,
                },
            });
        }
    }

    /**
     * Get deleted charts for a project
     * Admins see all deleted charts, non-admins see only their own
     */
    async getDeletedCharts(
        user: SessionUser,
        projectUuid: string,
        filters: DeletedContentFilters,
        paginateArgs?: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<DeletedDbtChartContentSummary[]>> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);

        // Check if user can view the project
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        // Check if user is admin (can manage all deleted content)
        const isAdmin = auditedAbility.can(
            'manage',
            subject('DeletedContent', {
                organizationUuid,
                projectUuid,
                metadata: { projectUuid },
            }),
        );

        // Non-admins can only see their own deleted items
        const userUuidFilter = isAdmin ? undefined : user.userUuid;

        return this.savedChartModel.getDeletedCharts(
            projectUuid,
            filters,
            paginateArgs,
            userUuidFilter,
        );
    }

    /**
     * Restore a soft-deleted chart
     * Admins can restore any, non-admins can only restore their own
     */
    async restore(
        user: SessionUser,
        chartUuidOrSlug: UuidOrSlug,
        options?: SoftDeleteOptions,
    ): Promise<void> {
        const deletedChart = await this.savedChartModel.get(
            chartUuidOrSlug,
            undefined,
            { deleted: true, projectUuid: options?.projectUuid },
        );
        const {
            uuid: resolvedChartUuid,
            organizationUuid,
            projectUuid,
        } = deletedChart;

        if (options?.bypassPermissions) {
            this.logBypassEvent(user, 'manage', {
                type: 'DeletedContent',
                metadata: { savedChartUuid: resolvedChartUuid },
                organizationUuid,
                projectUuid,
            });
        } else {
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'view',
                    subject('Project', {
                        organizationUuid,
                        projectUuid,
                        metadata: { projectUuid },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }

            const isAdmin = auditedAbility.can(
                'manage',
                subject('DeletedContent', {
                    organizationUuid,
                    projectUuid,
                    metadata: { savedChartUuid: resolvedChartUuid },
                }),
            );

            if (
                !isAdmin &&
                deletedChart.deletedBy?.userUuid !== user.userUuid
            ) {
                throw new ForbiddenError(
                    'You can only restore content you deleted',
                );
            }
        }

        await this.savedChartModel.restore(resolvedChartUuid, { projectUuid });

        await this.schedulerService.restoreByChartUuid(
            user,
            resolvedChartUuid,
            {
                projectUuid,
                organizationUuid,
            },
            { bypassPermissions: true }, // chart restore authorized above
        );

        this.analytics.track({
            event: 'saved_chart.restored',
            userId: user.userUuid,
            properties: {
                savedQueryId: resolvedChartUuid,
                projectId: projectUuid,
            },
        });
    }

    /**
     * Permanently delete a soft-deleted chart
     * Admins can delete any, non-admins can only delete their own
     */
    async permanentDelete(
        user: SessionUser,
        chartUuidOrSlug: UuidOrSlug,
        options?: ContentAsCodeDeleteOptions,
    ): Promise<void> {
        const deletedChart =
            !options?.contentAsCodePolicyChecked || !options?.bypassPermissions
                ? await this.savedChartModel.get(chartUuidOrSlug, undefined, {
                      deleted: true,
                      projectUuid: options?.projectUuid,
                  })
                : undefined;
        const resolvedChartUuid = deletedChart?.uuid ?? chartUuidOrSlug;
        const resolvedProjectUuid =
            deletedChart?.projectUuid ?? options?.projectUuid;
        if (options?.bypassPermissions) {
            this.logBypassEvent(user, 'manage', {
                type: 'DeletedContent',
                metadata: { savedChartUuid: resolvedChartUuid },
                organizationUuid: user.organizationUuid ?? 'unknown',
            });
        } else {
            if (!deletedChart) throw new NotFoundError('Chart not found');
            const { organizationUuid, projectUuid } = deletedChart;

            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'view',
                    subject('Project', {
                        organizationUuid,
                        projectUuid,
                        metadata: { projectUuid },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }

            const isAdmin = auditedAbility.can(
                'manage',
                subject('DeletedContent', {
                    organizationUuid,
                    projectUuid,
                    metadata: { savedChartUuid: resolvedChartUuid },
                }),
            );

            if (
                !isAdmin &&
                deletedChart.deletedBy?.userUuid !== user.userUuid
            ) {
                throw new ForbiddenError(
                    'You can only permanently delete content you deleted',
                );
            }
        }

        if (!options?.contentAsCodePolicyChecked && deletedChart) {
            await this.assertCanDeleteGitBackedChart(user, deletedChart);
        }

        const deleteOptions: SavedChartDeleteOptions = deletedChart
            ? { projectUuid: deletedChart.projectUuid, deleted: true }
            : { projectUuid: resolvedProjectUuid, deleted: false };
        await this.savedChartModel.permanentDelete(
            resolvedChartUuid,
            deleteOptions,
        );
    }
}
