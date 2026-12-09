import {
    type AppVersionStatus,
    type AiDeepResearchTerminalStatus,
    type ContentReviewContentType,
    type CustomFormatType,
    type DataAppTemplate,
    type HomepageRecommendedActionKey,
    type JobStepType,
    type MapTileBackground,
    type RegistryChartTypeState,
    type SearchItemType,
    type TableCalculationType,
    type TimeFrames,
    type WarehouseTypes,
    type UserOnboardingTour,
} from '@lightdash/common';
import type * as rudderSDK from 'rudder-sdk-js';
import { type PlaygroundSetupFailure } from '../../components/ProjectConnection/ProjectConnectFlow/playgroundSetupFailure';
import { type AgentSuggestionsDisplayedProperties } from '../../ee/features/aiCopilot/hooks/agentSuggestionsTelemetry';
import { type SetupGuideRowId } from '../../ee/features/homepageBuilder/blocks/setupGuide/setupGuideModel';
import { type DemoGatedAction } from '../../features/demoMode/constants';
import { type MobileUpsellChoice } from '../../features/mobile/upsell/getMobileUpsell';
import { type MobilePitchDismissReason } from '../../features/mobile/upsell/pitchDismiss';
import {
    type CategoryName,
    type EventName,
    type PageName,
    type PageType,
    type SectionName,
} from '../../types/Events';
import { type OnboardingFlow } from './onboardingFlow';

type GenericEvent = {
    name:
        | EventName.REVOKE_INVITES_BUTTON_CLICKED
        | EventName.INVITE_BUTTON_CLICKED
        | EventName.RUN_QUERY_BUTTON_CLICKED
        | EventName.UPDATE_DASHBOARD_NAME_CLICKED
        | EventName.ADD_COLUMN_BUTTON_CLICKED
        | EventName.CONFIRM_DELETE_TABLE_CALCULATION_BUTTON_CLICKED
        | EventName.DELETE_TABLE_CALCULATION_BUTTON_CLICKED
        | EventName.EDIT_TABLE_CALCULATION_BUTTON_CLICKED
        | EventName.REFRESH_DBT_CONNECTION_BUTTON_CLICKED
        | EventName.UPDATE_PROJECT_TABLES_CONFIGURATION_BUTTON_CLICKED
        | EventName.UPDATE_PROJECT_BUTTON_CLICKED
        | EventName.FORMAT_METRIC_BUTTON_CLICKED
        | EventName.CREATE_QUICK_TABLE_CALCULATION_BUTTON_CLICKED
        | EventName.ADD_FILTER_CLICKED
        | EventName.NOTIFICATIONS_CLICKED
        | EventName.NOTIFICATIONS_ITEM_CLICKED
        | EventName.NOTIFICATIONS_READ_MORE_CLICKED
        | EventName.ADD_CUSTOM_METRIC_CLICKED
        | EventName.REMOVE_CUSTOM_METRIC_CLICKED
        | EventName.CUSTOM_AXIS_RANGE_TOGGLE_CLICKED
        | EventName.CREATE_PROJECT_ACCESS_BUTTON_CLICKED
        | EventName.CREATE_PROJECT_CLI_BUTTON_CLICKED
        | EventName.CREATE_PROJECT_MANUALLY_BUTTON_CLICKED
        | EventName.CREATE_PROJECT_WAREHOUSE_BUTTON_CLICKED
        | EventName.CREATE_PROJECT_CLI_SSO_OPTION_CLICKED
        | EventName.COPY_CREATE_PROJECT_CODE_BUTTON_CLICKED
        | EventName.TRY_DEMO_CLICKED
        | EventName.GO_TO_LINK_CLICKED
        | EventName.USAGE_ANALYTICS_CLICKED
        | EventName.VIEW_UNDERLYING_DATA_CLICKED
        | EventName.DRILL_BY_CLICKED
        | EventName.SCHEDULER_SEND_NOW_BUTTON
        | EventName.ADD_CUSTOM_DIMENSION_CLICKED
        | EventName.DATE_ZOOM_CLICKED
        | EventName.COMMENTS_CLICKED
        | EventName.DASHBOARD_COMMENTS_PANEL_OPENED
        | EventName.EMBED_DOWNLOAD_CSV_CLICKED
        | EventName.EMBED_DOWNLOAD_IMAGE_CLICKED
        | EventName.DOWNLOAD_IMAGE_CLICKED
        | EventName.NOTIFICATIONS_COMMENTS_ITEM_CLICKED
        | EventName.DASHBOARD_AUTO_REFRESH_UPDATED
        | EventName.METRICS_CATALOG_CLICKED
        | EventName.METRICS_CATALOG_CHART_USAGE_CLICKED
        | EventName.METRICS_CATALOG_EXPLORE_CLICKED
        | EventName.METRICS_CATALOG_CHART_USAGE_CHART_CLICKED
        | EventName.METRICS_CATALOG_CATEGORY_CLICKED
        | EventName.METRICS_CATALOG_CATEGORY_FILTER_APPLIED
        | EventName.METRICS_CATALOG_ICON_APPLIED
        | EventName.METRICS_CATALOG_EXPLORE_COMPARE_LAST_PERIOD
        | EventName.METRICS_CATALOG_EXPLORE_COMPARE_ANOTHER_METRIC
        | EventName.METRICS_CATALOG_EXPLORE_DATE_FILTER_APPLIED
        | EventName.METRICS_CATALOG_EXPLORE_GRANULARITY_APPLIED
        | EventName.METRICS_CATALOG_EXPLORE_SEGMENT_BY_APPLIED
        | EventName.METRICS_CATALOG_EXPLORE_TIME_DIMENSION_OVERRIDE_APPLIED
        | EventName.METRICS_CATALOG_SEARCH_APPLIED
        | EventName.METRICS_CATALOG_TREES_EDGE_CREATED
        | EventName.METRICS_CATALOG_TREES_EDGE_REMOVED
        | EventName.METRICS_CATALOG_TREES_CANVAS_MODE_CLICKED
        | EventName.BIGQUERY_SSO_SIGNIN_CLICKED
        | EventName.AGENT_SETUP_PROMPT_COPIED
        | EventName.BILLING_PORTAL_BUTTON_CLICKED;
    properties?: {};
};

type MobilePitchDismissedEvent = {
    name: EventName.MOBILE_PITCH_DISMISSED;
    properties: {
        reason: MobilePitchDismissReason;
        variation: MobileUpsellChoice;
    };
};

type SetupInviteSentEvent = {
    name: EventName.SETUP_INVITE_SENT;
    properties: {
        organizationId: string | null;
        surface: 'data_source_chooser' | 'invite_expert';
    };
};

type PlaygroundProjectEnteredEvent = {
    name: EventName.PLAYGROUND_PROJECT_ENTERED;
    properties: {
        organizationId: string | null;
    };
};

type PlaygroundProjectSetupFailedEvent = {
    name: EventName.PLAYGROUND_PROJECT_SETUP_FAILED;
    properties: {
        organizationId: string | null;
        failureType: PlaygroundSetupFailure;
    };
};

type DocumentationClickedEvent = {
    name: EventName.DOCUMENTATION_BUTTON_CLICKED;
    properties: {
        action:
            | 'invite_user'
            | 'save_chart'
            | 'run_query'
            | 'define_metrics'
            | 'connect_project'
            | 'getting_started';
    };
};

export type OnboardingStepClickedEvent = {
    name: EventName.ONBOARDING_STEP_CLICKED;
    properties: {
        action:
            | 'invite_user'
            | 'save_chart'
            | 'run_query'
            | 'define_metrics'
            | 'connect_project';
    };
};

export type LandingRunQueryClickedEvent = {
    name: EventName.LANDING_RUN_QUERY_CLICKED;
    properties: {
        organizationId: string;
        projectId: string;
    };
};

export type HomepageQuickActionClickedEvent = {
    name: EventName.HOMEPAGE_QUICK_ACTION_CLICKED;
    properties: {
        actionType: string;
    };
};

type DocumentChartEventProperties = {
    projectUuid: string;
    documentUuid: string;
    chartType: string;
    isCustomChart: boolean;
};

export type DocumentChartExploreClickedEvent = {
    name: EventName.DOCUMENT_CHART_EXPLORE_CLICKED;
    properties: DocumentChartEventProperties;
};

export type DocumentChartAppliedEvent = {
    name: EventName.DOCUMENT_CHART_APPLIED;
    properties: DocumentChartEventProperties & {
        mode: 'add' | 'edit';
    };
};

export type SemanticStudioPaneViewedEvent = {
    name: EventName.SEMANTIC_STUDIO_PANE_VIEWED;
    properties: {
        projectId: string;
        pane: string;
    };
};

export type SemanticStudioTryItOpenedEvent = {
    name: EventName.SEMANTIC_STUDIO_TRY_IT_OPENED;
    properties: {
        projectId: string;
        from: 'draft' | 'pull_request';
        modelCount: number;
    };
};

export type SemanticStudioTryItQueryRunEvent = {
    name: EventName.SEMANTIC_STUDIO_TRY_IT_QUERY_RUN;
    properties: {
        projectId: string;
    };
};

/** What was opened or edited: a model, a file in the code view, or a field on a model's page. Never its name. */
type SemanticStudioItemKind = 'model' | 'file' | 'field';

export type SemanticStudioItemOpenedEvent = {
    name: EventName.SEMANTIC_STUDIO_ITEM_OPENED;
    properties: {
        projectId: string;
        kind: SemanticStudioItemKind;
    };
};

export type SemanticStudioEditStartedEvent = {
    name: EventName.SEMANTIC_STUDIO_EDIT_STARTED;
    properties: {
        projectId: string;
        kind: SemanticStudioItemKind;
    };
};

export type HomepageV2PromoViewedEvent = {
    name: EventName.HOMEPAGE_V2_PROMO_VIEWED;
    properties: {
        organizationUuid: string;
    };
};

export type HomepageV2PromoDismissedEvent = {
    name: EventName.HOMEPAGE_V2_PROMO_DISMISSED;
    properties: {
        organizationUuid: string;
    };
};

export type ChartStudioVegaNudgeViewedEvent = {
    name: EventName.CHART_STUDIO_VEGA_NUDGE_VIEWED;
    properties: {
        projectUuid: string;
    };
};

export type ChartStudioVegaNudgeDismissedEvent = {
    name: EventName.CHART_STUDIO_VEGA_NUDGE_DISMISSED;
    properties: {
        projectUuid: string;
    };
};

export type ChartStudioVegaNudgeOpenedEvent = {
    name: EventName.CHART_STUDIO_VEGA_NUDGE_OPENED;
    properties: {
        projectUuid: string;
    };
};

export type HomepageV2OptedInEvent = {
    name: EventName.HOMEPAGE_V2_OPTED_IN;
    properties: {
        organizationUuid: string;
        opening: 'ask-first' | 'content-first';
        canAskAi: boolean;
    };
};

export type HomepageBlockAddedEvent = {
    name: EventName.HOMEPAGE_BLOCK_ADDED;
    properties: {
        blockType: string;
    };
};

export type HomepageBlockRemovedEvent = {
    name: EventName.HOMEPAGE_BLOCK_REMOVED;
    properties: {
        blockType: string;
    };
};

export type HomepageOpeningSwappedEvent = {
    name: EventName.HOMEPAGE_OPENING_SWAPPED;
    properties: {
        from: 'ask-first' | 'content-first';
        to: 'ask-first' | 'content-first';
    };
};

export type HomepageRecommendedActionSurface =
    | 'setup_guide'
    | 'first_chart_banner'
    | 'checklist';

export type HomepageRecommendedActionProperties = {
    surface: HomepageRecommendedActionSurface;
    projectId: string | null;
    rowId: SetupGuideRowId | null;
    actionKey: HomepageRecommendedActionKey | null;
    choice: 'ask' | 'explore' | null;
};

export type HomepageRecommendedActionClickedEvent = {
    name: EventName.HOMEPAGE_RECOMMENDED_ACTION_CLICKED;
    // null when the click fills the composer instead of navigating
    properties: HomepageRecommendedActionProperties & {
        destination: string | null;
    };
};

export type HomepageRecommendedActionSkippedEvent = {
    name: EventName.HOMEPAGE_RECOMMENDED_ACTION_SKIPPED;
    properties: HomepageRecommendedActionProperties;
};

export type SetupStepClickedEvent = {
    name: EventName.SETUP_STEP_CLICKED;
    properties: {
        action: 'create_user' | 'create_project';
    };
};

export type SearchResultClickedEvent = {
    name: EventName.SEARCH_RESULT_CLICKED;
    properties: {
        type: SearchItemType;
        id: string;
        verifiedOnly: boolean;
    };
};

export type GlobalSearchOpenEvent = {
    name: EventName.GLOBAL_SEARCH_OPEN;
    properties: {
        action: 'input_click' | 'hotkeys';
    };
};

export type GlobalSearchClosedEvent = {
    name: EventName.GLOBAL_SEARCH_CLOSED;
    properties: {
        action: 'result_click' | 'default';
        verifiedOnly: boolean;
    };
};

export type CrossFilterDashboardAppliedEvent = {
    name: EventName.CROSS_FILTER_DASHBOARD_APPLIED;
    properties: {
        fieldType: string | undefined;
        dashboardId: string;
        projectId: string;
    };
};

export type ViewUnderlyingDataClickedEvent = {
    name: EventName.VIEW_UNDERLYING_DATA_CLICKED;
    properties: {
        organizationId: string;
        userId: string;
        projectId: string;
    };
};

export type DrillByClickedEvent = {
    name: EventName.DRILL_BY_CLICKED;
    properties: {
        organizationId: string;
        userId: string;
        projectId: string;
    };
};

export type DashboardAutoRefreshUpdateEvent = {
    name: EventName.DASHBOARD_AUTO_REFRESH_UPDATED;
    properties: {
        organizationId: string;
        userId: string;
        projectId: string;
        dashboardId: string;
        frequency: string;
    };
};

type MetricsCatalogClickedEvent = {
    name: EventName.METRICS_CATALOG_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
    };
};

type MetricsCatalogChartUsageClickedEvent = {
    name: EventName.METRICS_CATALOG_CHART_USAGE_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        metricName: string;
        chartCount: number;
        tableName: string;
    };
};

type MetricsCatalogExploreClickedEvent = {
    name: EventName.METRICS_CATALOG_EXPLORE_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        metricName: string;
        tableName: string;
    };
};

type MetricsCatalogChartUsageChartClickedEvent = {
    name: EventName.METRICS_CATALOG_CHART_USAGE_CHART_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        metricName: string;
        tableName: string;
        chartId: string;
    };
};

type MetricsCatalogCategoryClickedEvent = {
    name: EventName.METRICS_CATALOG_CATEGORY_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        tagName: string;
        isNewTag: boolean;
    };
};

type MetricsCatalogCategoryFilterAppliedEvent = {
    name: EventName.METRICS_CATALOG_CATEGORY_FILTER_APPLIED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
    };
};

type MetricsCatalogIconAppliedEvent = {
    name: EventName.METRICS_CATALOG_ICON_APPLIED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
    };
};

type MetricsCatalogExploreCompareLastPeriodEvent = {
    name: EventName.METRICS_CATALOG_EXPLORE_COMPARE_LAST_PERIOD;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        metricName: string;
        tableName: string;
    };
};

type MetricsCatalogExploreCompareAnotherMetricEvent = {
    name: EventName.METRICS_CATALOG_EXPLORE_COMPARE_ANOTHER_METRIC;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        metricName: string;
        tableName: string;
        compareMetricName: string;
        compareTableName: string;
    };
};

type MetricsCatalogExploreDateFilterAppliedEvent = {
    name: EventName.METRICS_CATALOG_EXPLORE_DATE_FILTER_APPLIED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
    };
};

type MetricsCatalogExploreGranularityAppliedEvent = {
    name: EventName.METRICS_CATALOG_EXPLORE_GRANULARITY_APPLIED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        metricName: string;
        tableName: string;
        granularity: TimeFrames;
    };
};

type MetricsCatalogExploreSegmentByAppliedEvent = {
    name: EventName.METRICS_CATALOG_EXPLORE_SEGMENT_BY_APPLIED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        metricName: string;
        tableName: string;
        segmentDimension: string;
    };
};

type MetricsCatalogExploreTimeDimensionOverrideAppliedEvent = {
    name: EventName.METRICS_CATALOG_EXPLORE_TIME_DIMENSION_OVERRIDE_APPLIED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        metricName: string;
        tableName: string;
    };
};

type MetricsCatalogSearchAppliedEvent = {
    name: EventName.METRICS_CATALOG_SEARCH_APPLIED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
    };
};

type MetricsCatalogTreesEdgeCreatedEvent = {
    name: EventName.METRICS_CATALOG_TREES_EDGE_CREATED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
    };
};

type MetricsCatalogTreesEdgeRemovedEvent = {
    name: EventName.METRICS_CATALOG_TREES_EDGE_REMOVED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
    };
};

type MetricsCatalogTreesCanvasModeClickedEvent = {
    name: EventName.METRICS_CATALOG_TREES_CANVAS_MODE_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
    };
};

type WriteBackEvent = {
    name:
        | EventName.WRITE_BACK_FROM_CUSTOM_METRIC_HEADER_CLICKED
        | EventName.WRITE_BACK_FROM_CUSTOM_METRIC_CLICKED
        | EventName.WRITE_BACK_FROM_CUSTOM_DIMENSION_HEADER_CLICKED
        | EventName.WRITE_BACK_FROM_CUSTOM_DIMENSION_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        customMetricsCount?: number;
        customDimensionsCount?: number;
    };
};

type CustomMetricReplacementEvent = {
    name: EventName.CUSTOM_FIELDS_REPLACEMENT_APPLIED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        chartId?: string;
        customMetricIds: string[];
    };
};

type DashboardChartLoadedEvent = {
    name: EventName.DASHBOARD_CHART_LOADED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        dashboardId: string;
        chartId: string;
        queryId: string;
        warehouseExecutionTimeMs: number | undefined;
        totalTimeMs: number | undefined;
        totalResults: number;
        loadedRows: number;
        // cacheMetadata: CacheMetadata;
    };
};

type SpaceBreadcrumbClickedEvent = {
    name: EventName.SPACE_BREADCRUMB_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
    };
};

type AiAgentChartHowItsCalculatedClickedEvent = {
    name: EventName.AI_AGENT_CHART_HOW_ITS_CALCULATED_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        threadId: string;
        messageId: string;
        chartType: string;
    };
};

type AiAgentChartCreatedEvent = {
    name: EventName.AI_AGENT_CHART_CREATED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        threadId: string;
        messageId: string;
        tableName: string;
    };
};

type AiAgentChartExploredEvent = {
    name: EventName.AI_AGENT_CHART_EXPLORED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        aiAgentId: string;
        threadId: string;
        messageId: string;
        tableName: string;
    };
};

export type AiAgentAskClickedSource =
    | 'dashboard_header'
    | 'dashboard_chart_tile'
    | 'dashboard_sql_chart_tile'
    | 'dashboard_composer_chart_tile'
    | 'composer_chart_header'
    | 'saved_chart_header'
    | 'sql_chart_header'
    | 'document_header'
    | 'resource_action_menu'
    | 'data_app_header'
    | 'data_app_version_header'
    | 'data_app_resource_action_menu'
    | 'data_app_my_apps_menu'
    | 'dashboard_data_app_tile'
    | 'keyboard_shortcut'
    | 'sidebar';

type AiAgentAskClickedEvent = {
    name: EventName.AI_AGENT_ASK_CLICKED;
    properties: {
        userId: string | undefined;
        organizationId: string | undefined;
        projectId: string | undefined;
        clickedFrom: AiAgentAskClickedSource;
    };
};

type AiAgentChatMinimizedEvent = {
    name: EventName.AI_AGENT_CHAT_MINIMIZED;
    properties: {
        userId: string | undefined;
        organizationId: string | undefined;
        projectId: string;
        agentUuid: string;
        threadUuid: string | undefined;
    };
};

type AiAgentResponseEventProperties = {
    organizationId: string | undefined;
    projectId: string;
    agentUuid: string;
    threadUuid: string;
    messageUuid: string;
};

type AiAgentResponseFeedbackClickedEvent = {
    name: EventName.AI_AGENT_RESPONSE_FEEDBACK_CLICKED;
    properties: AiAgentResponseEventProperties & { rating: 'up' | 'down' };
};

type AiAgentResponseActionEvent = {
    name:
        | EventName.AI_AGENT_RESPONSE_FEEDBACK_COMMENT_SUBMITTED
        | EventName.AI_AGENT_RESPONSE_COPIED
        | EventName.AI_AGENT_RESPONSE_ADD_TO_EVALS_CLICKED
        | EventName.AI_AGENT_RESPONSE_DEBUG_OPENED;
    properties: AiAgentResponseEventProperties;
};

type AiAgentBattleStartedEvent = {
    name: EventName.AI_AGENT_BATTLE_STARTED;
    properties: {
        projectId: string;
        aiAgentId: string;
        modelA: string | null;
        modelB: string | null;
        battleType: 'models' | 'speed' | 'queryPath';
    };
};

type ContentReviewSimilarContentClickedEvent = {
    name: EventName.CONTENT_REVIEW_SIMILAR_CONTENT_CLICKED;
    properties: {
        projectId: string;
        contentType: ContentReviewContentType;
        contentId: string;
        similarContentId: string;
        similarContentIsVerified: boolean;
    };
};

type AiDeepResearchReportEngagedEvent = {
    name: EventName.AI_DEEP_RESEARCH_REPORT_ENGAGED;
    properties: {
        action: 'opened' | 'copied' | 'shared' | 'follow_up';
        organizationId: string;
        projectId: string;
        userId: string;
        runUuid: string;
        threadId: string;
        aiAgentId: string;
        runStatus: AiDeepResearchTerminalStatus;
        timeSinceCompletedMs: number;
    };
};

type AiAgentSuggestionsDisplayedEvent = {
    name: EventName.AI_AGENT_SUGGESTIONS_DISPLAYED;
    properties: AgentSuggestionsDisplayedProperties;
};

type AiAgentSuggestionImpressionEvent = {
    name: EventName.AI_AGENT_SUGGESTION_IMPRESSION;
    properties: {
        projectId: string;
        agentId: string;
        chipCount: number;
        placement: 'agent_chat' | 'homepage_hero';
    };
};

type AiAgentSuggestionClickEvent = {
    name: EventName.AI_AGENT_SUGGESTION_CLICK;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        threadId?: string;
        afterMessageId?: string;
        chipLabel: string;
        chipKind: 'prompt' | 'navigate';
        chipTool?: string;
        chipIndex: number;
        mode: 'empty-state' | 'post-response';
        placement: 'agent_chat' | 'homepage_hero';
    };
};

/** Counts only: answer text stays out of analytics. */
type AiAgentQuestionAnsweredEvent = {
    name: EventName.AI_AGENT_QUESTION_ANSWERED;
    properties: {
        organizationId: string;
        projectId: string;
        agentId: string;
        threadId: string;
        messageId: string;
        // Where the thread started, so Semantic Studio answers can be told apart.
        threadCreatedFrom: string;
        questionCount: number;
        typedAnswerCount: number;
    };
};

type DataAppRecentSuggestionClickEvent = {
    name: EventName.DATA_APP_RECENT_SUGGESTION_CLICK;
    properties: {
        projectId: string;
        appId: string;
        position: number;
        status: AppVersionStatus | null;
        version: number | null;
    };
};

/** `no_questions` doubles as the degraded-clarifier signal: the endpoint
 *  reports an LLM failure as an empty question list. */
type DataAppClarifyRoundResolvedEvent = {
    name: EventName.DATA_APP_CLARIFY_ROUND_RESOLVED;
    properties: {
        projectId: string | undefined;
        /** Which builder the round came from: `data_app_viz` is the chart type
         *  builder, anything else the app builder. */
        template: DataAppTemplate | null;
        outcome:
            | 'no_questions'
            | 'unreachable'
            | 'answered'
            | 'skipped'
            | 'abandoned';
        questionCount: number;
        answeredCount: number;
    };
};

/** Public demo only. The browser's anonymous id is what tells visitors apart. */
type DemoBookCallEvent = {
    name: EventName.DEMO_ACTION_REFUSED | EventName.DEMO_BOOK_CALL_CLICKED;
    properties: {
        /** Null when the backend refused the request rather than a button */
        action: DemoGatedAction | null;
        path: string;
    };
};

/** Public demo only: the project picker a visitor sees on first landing. */
type DemoProjectPickerEvent =
    | {
          name: EventName.DEMO_PROJECT_PICKER_SHOWN;
          properties: {
              /** The cards shown, in display order */
              projectUuids: string[];
              path: string;
          };
      }
    | {
          name: EventName.DEMO_PROJECT_PICKER_CLICKED;
          properties: {
              projectUuid: string;
              /** 1 for the first card */
              position: number;
              path: string;
          };
      }
    | {
          /** Closed without choosing a project */
          name: EventName.DEMO_PROJECT_PICKER_CLOSED;
          properties: { path: string };
      };

type ThemeToggledEvent = {
    name: EventName.THEME_TOGGLED;
    properties: {
        to: string;
        organizationId: string;
        projectId: string;
        userId: string;
    };
};

export type TableCalculationSaveMode = 'sql' | 'template' | 'formula';

type TableCalculationSaveEvent = {
    name:
        | EventName.CREATE_TABLE_CALCULATION_BUTTON_CLICKED
        | EventName.UPDATE_TABLE_CALCULATION_BUTTON_CLICKED;
    properties: {
        mode: TableCalculationSaveMode;
        generatedByAi: boolean;
        resultType: TableCalculationType;
        formatType: CustomFormatType;
    };
};

type FormulaTableCalculationAiGenerateClickedEvent = {
    name: EventName.FORMULA_TABLE_CALCULATION_AI_GENERATE_CLICKED;
    properties: {
        userId: string;
        organizationId: string;
        projectId: string;
        isEdit: boolean;
    };
};

type DashboardUiVersionToggledEvent = {
    name: EventName.DASHBOARD_UI_VERSION_TOGGLED;
    properties: {
        to: string;
        organizationId: string | undefined;
        projectId: string | undefined;
        userId: string | undefined;
    };
};

type DashboardFilterLockToggledEvent = {
    name: EventName.DASHBOARD_FILTER_LOCK_TOGGLED;
    properties: {
        action: 'lock' | 'unlock';
        dashboardUuid: string | undefined;
        tabUuid: string | undefined;
        fieldId: string;
        tableName: string;
    };
};

// Dashboard controls: counts, booleans and fixed values only, never names
type DashboardControlsEventBase = {
    dashboardUuid: string | undefined;
    filtersCount: number;
};

export type DashboardSectionCreatedSource =
    | 'add_section_icon'
    | 'new_section_capsule'
    | 'new_section_drop'
    | 'selection_bar'
    | 'move_to_menu';

export type DashboardFiltersMovedMethod =
    | 'drag'
    | 'selection_bar'
    | 'editor_section_select';

export type DashboardFilterEditorCloseOutcome =
    | 'apply'
    | 'cancel'
    | 'switch'
    | 'remove'
    | 'mode_change';

type DashboardSectionCreatedEvent = {
    name: EventName.DASHBOARD_SECTION_CREATED;
    properties: DashboardControlsEventBase & {
        source: DashboardSectionCreatedSource;
        filtersMoved: number;
    };
};

type DashboardFiltersMovedEvent = {
    name: EventName.DASHBOARD_FILTERS_MOVED;
    properties: DashboardControlsEventBase & {
        method: DashboardFiltersMovedMethod;
        count: number;
        whileEditing: boolean;
    };
};

type DashboardFilterEditorOpenedEvent = {
    name: EventName.DASHBOARD_FILTER_EDITOR_OPENED;
    properties: DashboardControlsEventBase & {
        source: 'pill' | 'add_filter' | 'section_add';
        isNew: boolean;
    };
};

type DashboardFilterEditorClosedEvent = {
    name: EventName.DASHBOARD_FILTER_EDITOR_CLOSED;
    properties: DashboardControlsEventBase & {
        outcome: DashboardFilterEditorCloseOutcome;
        hadChanges: boolean;
    };
};

type DashboardFilterEditorSwitchAnsweredEvent = {
    name: EventName.DASHBOARD_FILTER_EDITOR_SWITCH_ANSWERED;
    properties: DashboardControlsEventBase & {
        choice: 'apply' | 'discard' | 'withdrawn';
    };
};

type DashboardSectionToggledEvent = {
    name: EventName.DASHBOARD_SECTION_TOGGLED;
    // filtersCount: the section's members
    properties: DashboardControlsEventBase & {
        expanded: boolean;
        collapsedByDefault: boolean;
    };
};

type DashboardFilterRequirementsSavedEvent = {
    name: EventName.DASHBOARD_FILTER_REQUIREMENTS_SAVED;
    properties: {
        dashboardUuid: string | undefined;
        ruleCount: number;
        memberCount: number;
        hasNote: boolean;
    };
};

type CreateProjectButtonClickedEvent = {
    name: EventName.CREATE_PROJECT_BUTTON_CLICKED;
    properties: {
        warehouse: WarehouseTypes;
        authenticationType?: string;
        warehouseOnly?: boolean;
        onboardingFlow: OnboardingFlow;
    };
};

export type CreateProjectErrorCategory =
    | 'authentication'
    | 'network'
    | 'permission'
    | 'not_found'
    | 'timeout'
    | 'dbt'
    | 'unknown';

type CreateProjectFailedEvent = {
    name: EventName.CREATE_PROJECT_FAILED;
    properties: {
        warehouse: WarehouseTypes;
        errorType: string;
        // The create job's failed step, null for sync API errors
        failedStep: JobStepType | null;
        errorCategory: CreateProjectErrorCategory;
        warehouseOnly: boolean;
        onboardingFlow: OnboardingFlow;
    };
};

type SignupFormSubmittedEvent = {
    name: EventName.SIGNUP_FORM_SUBMITTED;
    properties: {
        variant: 'email_only' | 'password';
        onboardingFlow: OnboardingFlow;
    };
};

type OtpResendClickedEvent = {
    name: EventName.OTP_RESEND_CLICKED;
    properties: {
        purpose: 'signup_verification' | 'login';
    };
};

type LoginFlowMethodSelectedEvent = {
    name: EventName.LOGIN_FLOW_METHOD_SELECTED;
    properties: {
        method: 'password' | 'email_otp' | 'sso_redirect';
    };
};

type OrganizationSetupStepCompletedEvent = {
    name: EventName.ORGANIZATION_SETUP_STEP_COMPLETED;
    properties: {
        step: 'workspace' | 'about_you';
    };
};

type OrganizationBrandDetectedEvent = {
    name: EventName.ORGANIZATION_BRAND_DETECTED;
    properties: {
        found: boolean;
        autoApplied: boolean;
    };
};

export type OnboardingScreen =
    | 'verify_email'
    | 'organization'
    | 'about_you'
    | 'choose_source'
    | 'warehouse_form'
    | 'dbt_repo'
    | 'dbt'
    | 'tools'
    | 'team'
    | 'done';

type OnboardingScreenViewedEvent = {
    name: EventName.ONBOARDING_SCREEN_VIEWED;
    properties: {
        screen: OnboardingScreen;
        organizationId: string | null;
        projectId: string | null;
        secondsOnPreviousScreen: number | null;
    };
};

type OnboardingStepSkippedEvent = {
    name: EventName.ONBOARDING_STEP_SKIPPED;
    properties: {
        screen: OnboardingScreen;
    };
};

type OnboardingWarehouseSelectedEvent = {
    name: EventName.ONBOARDING_WAREHOUSE_SELECTED;
    properties: {
        organizationId: string | null;
        warehouse: string;
        tier: 'popular' | 'all' | 'other';
        onboardingFlow: OnboardingFlow;
    };
};

type LiveSourceRequestedEvent = {
    name: EventName.LIVE_SOURCE_REQUESTED;
    properties: {
        organizationId: string | null;
        projectId: string;
        integration: string;
        customIntegrationName?: string;
    };
};

type BigquerySsoSigninCompletedEvent = {
    name: EventName.BIGQUERY_SSO_SIGNIN_COMPLETED;
    properties: {
        success: boolean;
    };
};

type SnowflakeCliSsoCommandCopiedEvent = {
    name: EventName.SNOWFLAKE_CLI_SSO_COMMAND_COPIED;
    properties: {
        onboardingFlow: OnboardingFlow;
    };
};

type SnowflakeCliSsoConnectCompletedEvent = {
    name: EventName.SNOWFLAKE_CLI_SSO_CONNECT_COMPLETED;
    properties: {
        success: boolean;
        onboardingFlow: OnboardingFlow;
    };
};

type OnboardingProjectReadyStartExploringClickedEvent = {
    name: EventName.ONBOARDING_PROJECT_READY_START_EXPLORING_CLICKED;
    properties: {
        organizationId: string | null;
        projectId: string;
        onboardingFlow: OnboardingFlow;
    };
};

type HomepageAskSubmittedEvent = {
    name: EventName.HOMEPAGE_ASK_SUBMITTED;
    properties: {
        organizationId: string | null;
        projectId: string | null;
        mode: 'auto' | 'agent';
        hasProject: boolean;
        source: 'typed' | 'guide_prefill' | 'starter_chip';
        prefillEdited: boolean;
    };
};

type HomepageRecommendedActionImpressionEvent = {
    name: EventName.HOMEPAGE_RECOMMENDED_ACTION_IMPRESSION;
    properties: HomepageRecommendedActionProperties &
        (
            | {
                  surface: 'checklist';
                  position: number;
                  trigger: 'initial' | 'auto_rotate' | 'manual';
              }
            | {
                  surface: 'setup_guide';
                  completedCount: number;
                  totalCount: number;
                  isMinimized: boolean;
              }
            | { surface: 'first_chart_banner' }
        );
};

type HomepageRecommendedActionRestoredEvent = {
    name: EventName.HOMEPAGE_RECOMMENDED_ACTION_RESTORED;
    properties: HomepageRecommendedActionProperties;
};

type HomepageStarsMediaCardClickedEvent = {
    name: EventName.HOMEPAGE_STARS_MEDIA_CARD_CLICKED;
    properties: {
        cardKey: string;
        href: string;
    };
};

type CreateProjectColumnsDefinedButtonClickedEvent = {
    name: EventName.CREATE_PROJECT_COLUMNS_DEFINED_BUTTON_CLICKED;
    properties: {
        warehouse: WarehouseTypes;
    };
};

type OnboardingDoneActionClickedEvent = {
    name: EventName.ONBOARDING_DONE_ACTION_CLICKED;
    properties: {
        organizationId: string | null;
        projectId: string;
        action: 'ask_first_question' | 'look_around';
    };
};

/** Where a map chart was rendered when tile telemetry was captured. */
export type MapUsageContext = 'explore' | 'dashboard' | 'embed' | 'minimal';

type MapTelemetryBaseProperties = {
    userId: string | null;
    organizationId: string | null;
    projectId: string | null;
    chartId: string | null;
    context: MapUsageContext;
};

type MapTileUsageEvent = {
    name: EventName.MAP_TILE_USAGE;
    properties: MapTelemetryBaseProperties & {
        tileBackground: MapTileBackground;
        activeTileBackground: MapTileBackground;
        didFallback: boolean;
        tilesLoaded: number;
        tileErrors: number;
        zoomCount: number;
        panCount: number;
        minZoom: number | null;
        maxZoom: number | null;
        durationMs: number;
    };
};

type MapTileFallbackEvent = {
    name: EventName.MAP_TILE_FALLBACK;
    properties: MapTelemetryBaseProperties & {
        fromTileBackground: MapTileBackground;
        toTileBackground: MapTileBackground;
        errorCount: number;
        successCount: number;
    };
};

// Workbook POC telemetry. Payload deliberately excludes metric SQL,
// labels, descriptions and filter values.
type DashboardWorkbookEvent = {
    name:
        | EventName.DASHBOARD_CUSTOM_METRIC_CREATED
        | EventName.DASHBOARD_CUSTOM_METRIC_REUSED
        | EventName.DASHBOARD_CHART_CREATED_IN_PLACE
        | EventName.DASHBOARD_CHART_EDITED_IN_PLACE;
    properties: {
        organizationUuid: string | undefined;
        projectUuid: string | undefined;
        dashboardUuid: string;
        exploreName: string;
        registrySize: number;
        distinctExploreCount: number;
    };
};

// Chart type library (registry) funnel. Payloads carry slugs and enums
// only — never free-text names.
type ChartTypeLibraryViewedEvent = {
    name: EventName.CHART_TYPE_LIBRARY_VIEWED;
    properties: {
        projectUuid: string;
        chartCount: number;
    };
};

type ChartTypeLibraryChartClickedEvent = {
    name: EventName.CHART_TYPE_LIBRARY_CHART_CLICKED;
    properties: {
        projectUuid: string;
        chartSlug: string;
        channel: 'stable' | 'beta';
        state: RegistryChartTypeState;
    };
};

type ChartTypeLibraryInstallClickedEvent = {
    name: EventName.CHART_TYPE_LIBRARY_INSTALL_CLICKED;
    properties: {
        projectUuid: string;
        chartSlug: string;
        action: 'install' | 'upgrade';
    };
};

type ChartTypeDetailViewedEvent = {
    name: EventName.CHART_TYPE_DETAIL_VIEWED;
    properties: {
        projectUuid: string;
        isOfficial: boolean;
        registrySlug: string | null;
        hasUpdate: boolean;
    };
};

type ChartTypePreviewInExplorerEvent = {
    name: EventName.CHART_TYPE_PREVIEW_IN_EXPLORER;
    properties: {
        projectUuid: string;
        registrySlug: string | null;
        tableName: string;
    };
};

type ChartTypeForkModalOpenedEvent = {
    name: EventName.CHART_TYPE_FORK_MODAL_OPENED;
    properties: {
        projectUuid: string;
        registrySlug: string | null;
    };
};

/**
 * Where a walkthrough was started from: a library card, the library's
 * Resume or Recommended card, Next on the completion dialog, or a tour
 * link opened directly (docs, the smoke) without going through the library.
 */
export type LearnStartSource =
    | 'card'
    | 'resume'
    | 'recommended'
    | 'next_from_completion'
    | 'deep_link'
    | 'homepage';

type LearnLibraryViewedEvent = {
    name: EventName.LEARN_LIBRARY_VIEWED;
    properties: {
        organizationUuid: string | null;
        /** Null until an admin has enabled Learn for the organization. */
        trainingProjectUuid: string | null;
        hasTrainingProject: boolean;
        /** Modules this instance can run, so the counts match the page. */
        moduleCount: number;
        startedCount: number;
        completedCount: number;
    };
};

type LearnWalkthroughStartedEvent = {
    name: EventName.LEARN_WALKTHROUGH_STARTED;
    properties: {
        organizationUuid: string | null;
        trainingProjectUuid: string;
        scope: string;
        source: LearnStartSource;
        /** The learner had already finished this walkthrough. */
        isRestart: boolean;
    };
};

type LearnWalkthroughCompletedEvent = {
    name: EventName.LEARN_WALKTHROUGH_COMPLETED;
    properties: {
        organizationUuid: string | null;
        trainingProjectUuid: string | null;
        scope: string;
        stepCount: number;
        durationSeconds: number;
    };
};

type LearnWalkthroughDismissedEvent = {
    name: EventName.LEARN_WALKTHROUGH_DISMISSED;
    properties: {
        organizationUuid: string | null;
        trainingProjectUuid: string | null;
        scope: string;
        /** Furthest step reached, zero-based. */
        stepIndex: number;
        stepCount: number;
        durationSeconds: number;
    };
};

type GuidedTourProperties = {
    tour: UserOnboardingTour;
};

type GuidedTourStartedEvent = {
    name: EventName.GUIDED_TOUR_STARTED;
    properties: GuidedTourProperties;
};

type GuidedTourStepViewedEvent = {
    name: EventName.GUIDED_TOUR_STEP_VIEWED;
    properties: GuidedTourProperties & {
        /** Zero-based. */
        stepIndex: number;
        stepCount: number;
    };
};

type GuidedTourEndedProperties = GuidedTourProperties & {
    /** Zero-based; null when the tour closed before any step was shown. */
    furthestStepIndex: number | null;
    stepCount: number;
    durationSeconds: number;
};

type GuidedTourCompletedEvent = {
    name: EventName.GUIDED_TOUR_COMPLETED;
    properties: GuidedTourEndedProperties;
};

type GuidedTourDismissedEvent = {
    name: EventName.GUIDED_TOUR_DISMISSED;
    properties: GuidedTourEndedProperties;
};

export type SqlRunnerConnectionKind = 'primary' | 'extra';

type SqlRunnerConnectionProperties = {
    warehouseConnectionId: string | null;
    connectionKind: SqlRunnerConnectionKind | null;
    warehouseType: WarehouseTypes | null;
};

export type SqlRunnerConnectionSwitchSource =
    | 'picker'
    | 'table_click'
    | 'switch_prompt';

type SqlRunnerConnectionSwitchedEvent = {
    name: EventName.SQL_RUNNER_CONNECTION_SWITCHED;
    properties: SqlRunnerConnectionProperties & {
        organizationId: string | null;
        projectId: string;
        connectionCount: number;
        source: SqlRunnerConnectionSwitchSource;
        previousWarehouseConnectionId: string | null;
        previousConnectionKind: SqlRunnerConnectionKind | null;
        previousWarehouseType: WarehouseTypes | null;
    };
};

type SqlRunnerConnectionHintResolvedEvent = {
    name: EventName.SQL_RUNNER_CONNECTION_HINT_RESOLVED;
    properties: SqlRunnerConnectionProperties & {
        organizationId: string | null;
        projectId: string;
        connectionCount: number;
        entryPoint: 'open_in_sql_runner';
        requestedConnectionKind: SqlRunnerConnectionKind;
        outcome: 'applied' | 'connection_not_found';
    };
};

export type SqlRunnerShareLinkFailureReason =
    | 'share_fetch_failed'
    | 'share_parse_failed'
    | 'connections_fetch_failed'
    | 'connection_not_carried'
    | 'connection_not_found';

type SqlRunnerShareLinkOpenedEvent = {
    name: EventName.SQL_RUNNER_SHARE_LINK_OPENED;
    properties: SqlRunnerConnectionProperties & {
        organizationId: string | null;
        projectId: string | null;
        connectionCount: number | null;
        connectionRoute: 'single' | 'multi' | null;
        carriesConnection: boolean;
        outcome: 'applied' | 'connection_unresolved' | 'load_failed';
        failureReason: SqlRunnerShareLinkFailureReason | null;
    };
};

type OpenInSqlRunnerClickedEvent = {
    name: EventName.OPEN_IN_SQL_RUNNER_CLICKED;
    properties: SqlRunnerConnectionProperties & {
        organizationId: string | null;
        projectId: string;
        connectionCount: number | null;
        entryPoint: 'explorer_sql_card';
        connectionRoute: 'single' | 'multi';
        carriesConnection: boolean;
    };
};

export type EventData =
    | GenericEvent
    | SemanticStudioPaneViewedEvent
    | SemanticStudioTryItOpenedEvent
    | SemanticStudioTryItQueryRunEvent
    | SemanticStudioItemOpenedEvent
    | SemanticStudioEditStartedEvent
    | DashboardWorkbookEvent
    | MapTileUsageEvent
    | MapTileFallbackEvent
    | OnboardingDoneActionClickedEvent
    | SetupInviteSentEvent
    | PlaygroundProjectEnteredEvent
    | PlaygroundProjectSetupFailedEvent
    | CreateProjectButtonClickedEvent
    | CreateProjectFailedEvent
    | SignupFormSubmittedEvent
    | OtpResendClickedEvent
    | LoginFlowMethodSelectedEvent
    | OrganizationSetupStepCompletedEvent
    | OrganizationBrandDetectedEvent
    | OnboardingWarehouseSelectedEvent
    | OnboardingScreenViewedEvent
    | OnboardingStepSkippedEvent
    | BigquerySsoSigninCompletedEvent
    | SnowflakeCliSsoCommandCopiedEvent
    | SnowflakeCliSsoConnectCompletedEvent
    | OnboardingProjectReadyStartExploringClickedEvent
    | HomepageAskSubmittedEvent
    | HomepageRecommendedActionImpressionEvent
    | HomepageRecommendedActionRestoredEvent
    | HomepageStarsMediaCardClickedEvent
    | CreateProjectColumnsDefinedButtonClickedEvent
    | HomepageQuickActionClickedEvent
    | DocumentChartExploreClickedEvent
    | DocumentChartAppliedEvent
    | HomepageV2PromoViewedEvent
    | HomepageV2PromoDismissedEvent
    | ChartStudioVegaNudgeViewedEvent
    | ChartStudioVegaNudgeDismissedEvent
    | ChartStudioVegaNudgeOpenedEvent
    | HomepageV2OptedInEvent
    | HomepageBlockAddedEvent
    | HomepageBlockRemovedEvent
    | HomepageOpeningSwappedEvent
    | HomepageRecommendedActionClickedEvent
    | HomepageRecommendedActionSkippedEvent
    | SetupStepClickedEvent
    | DocumentationClickedEvent
    | SearchResultClickedEvent
    | GlobalSearchOpenEvent
    | GlobalSearchClosedEvent
    | OnboardingStepClickedEvent
    | CrossFilterDashboardAppliedEvent
    | DashboardFilterRequirementsSavedEvent
    | ViewUnderlyingDataClickedEvent
    | DrillByClickedEvent
    | DashboardAutoRefreshUpdateEvent
    | MetricsCatalogClickedEvent
    | MetricsCatalogChartUsageClickedEvent
    | MetricsCatalogExploreClickedEvent
    | MetricsCatalogChartUsageChartClickedEvent
    | MetricsCatalogCategoryClickedEvent
    | MetricsCatalogCategoryFilterAppliedEvent
    | MetricsCatalogIconAppliedEvent
    | MetricsCatalogExploreCompareLastPeriodEvent
    | MetricsCatalogExploreCompareAnotherMetricEvent
    | MetricsCatalogExploreDateFilterAppliedEvent
    | MetricsCatalogExploreGranularityAppliedEvent
    | MetricsCatalogExploreSegmentByAppliedEvent
    | MetricsCatalogExploreTimeDimensionOverrideAppliedEvent
    | MetricsCatalogSearchAppliedEvent
    | LandingRunQueryClickedEvent
    | MetricsCatalogTreesEdgeCreatedEvent
    | MetricsCatalogTreesEdgeRemovedEvent
    | MetricsCatalogTreesCanvasModeClickedEvent
    | WriteBackEvent
    | DashboardChartLoadedEvent
    | CustomMetricReplacementEvent
    | SpaceBreadcrumbClickedEvent
    | AiAgentChartHowItsCalculatedClickedEvent
    | AiAgentChartCreatedEvent
    | AiAgentChartExploredEvent
    | AiAgentAskClickedEvent
    | AiAgentChatMinimizedEvent
    | AiDeepResearchReportEngagedEvent
    | AiAgentBattleStartedEvent
    | AiAgentResponseFeedbackClickedEvent
    | AiAgentResponseActionEvent
    | ContentReviewSimilarContentClickedEvent
    | AiAgentSuggestionsDisplayedEvent
    | AiAgentSuggestionImpressionEvent
    | AiAgentSuggestionClickEvent
    | AiAgentQuestionAnsweredEvent
    | DataAppRecentSuggestionClickEvent
    | DataAppClarifyRoundResolvedEvent
    | ChartTypeLibraryViewedEvent
    | ChartTypeLibraryChartClickedEvent
    | ChartTypeLibraryInstallClickedEvent
    | ChartTypeDetailViewedEvent
    | ChartTypePreviewInExplorerEvent
    | ChartTypeForkModalOpenedEvent
    | ThemeToggledEvent
    | DemoBookCallEvent
    | DemoProjectPickerEvent
    | DashboardUiVersionToggledEvent
    | TableCalculationSaveEvent
    | FormulaTableCalculationAiGenerateClickedEvent
    | DashboardFilterLockToggledEvent
    | DashboardSectionCreatedEvent
    | DashboardFiltersMovedEvent
    | DashboardFilterEditorOpenedEvent
    | DashboardFilterEditorClosedEvent
    | DashboardFilterEditorSwitchAnsweredEvent
    | DashboardSectionToggledEvent
    | LearnLibraryViewedEvent
    | LearnWalkthroughStartedEvent
    | LearnWalkthroughCompletedEvent
    | LearnWalkthroughDismissedEvent
    | GuidedTourStartedEvent
    | GuidedTourStepViewedEvent
    | GuidedTourCompletedEvent
    | GuidedTourDismissedEvent
    | SqlRunnerConnectionSwitchedEvent
    | SqlRunnerConnectionHintResolvedEvent
    | SqlRunnerShareLinkOpenedEvent
    | OpenInSqlRunnerClickedEvent
    | LiveSourceRequestedEvent
    | MobilePitchDismissedEvent;

export type IdentifyData = {
    id: string;
    traits?: Record<string, any>;
};

export interface PageData {
    name: PageName;
    category?: CategoryName;
    type?: PageType;
}

export interface SectionData {
    name: SectionName;
}

export interface TrackingData {
    rudder?: typeof rudderSDK;
    page?: PageData;
    section?: SectionData;
}

export interface TrackingActions {
    track: (event: EventData) => void;
    page: (event: PageData) => void;
    identify: (event: IdentifyData) => void;
}

export type TrackingContextType = { data: TrackingData } & TrackingActions;
