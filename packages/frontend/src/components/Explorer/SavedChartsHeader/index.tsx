import {
    ContentReviewContentType,
    ContentType,
    resolveParametersInLabel,
} from '@lightdash/common';
import { ActionIcon, Badge, Button, Menu, Tooltip } from '@mantine/core';
import {
    IconArrowBack,
    IconCircleCheckFilled,
    IconMaximize,
    IconMinimize,
    IconPencil,
    IconInfoCircle,
    IconStar,
    IconStarFilled,
} from '@tabler/icons-react';
import { useCallback, useEffect, useState, type FC } from 'react';
import { Link, useBlocker, useLocation, useNavigate } from 'react-router';
import { AskAiAgentHeaderButton } from '../../../ee/features/aiCopilot/components/AskAiAgentMenuItem/AskAiAgentHeaderButton';
import {
    PendingReviewBadge,
    useContentReviewEligibility,
} from '../../../ee/features/contentReview';
import DismissedDraftAlert from '../../../features/contentAsCode/components/DismissedDraftAlert';
import DraftOverlayFailureAlert from '../../../features/contentAsCode/components/DraftOverlayFailureAlert';
import DraftStaleAlert from '../../../features/contentAsCode/components/DraftStaleAlert';
import { useCanUploadContentAsCode } from '../../../features/contentAsCode/hooks/useCanUploadContentAsCode';
import {
    useDraftStaleness,
    useRebaseDraftMutation,
    useDiscardDraftMutation,
    useReopenDraftMutation,
} from '../../../features/contentAsCode/hooks/useContentDrafts';
import {
    explorerActions,
    selectHasUnsavedChanges,
    selectIsChartTypeAuthoring,
    selectIsEditMode,
    selectIsValidQuery,
    selectSavedChart,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../../features/explorer/store';
import { useMergeSafe } from '../../../features/mergeQuery/context/useMerge';
import { useSchedulerDeepLink } from '../../../features/scheduler/hooks/useSchedulerDeepLink';
import { isLeavingTrainingCopy } from '../../../features/scopeTours/trainingCopy';
import { useChartViewStats } from '../../../hooks/chart/useChartViewStats';
import { isSavedChartPath } from '../../../hooks/dashboard/dashboardChartPlace';
import useDashboardStorage from '../../../hooks/dashboard/useDashboardStorage';
import { useIsDroppingDashboardChanges } from '../../../hooks/dashboard/useIsDroppingDashboardChanges';
import { useFavoriteToggle } from '../../../hooks/favorites/useFavoriteToggle';
import { useChartPermissions } from '../../../hooks/useChartPermissions';
import { useExploreConnectionName } from '../../../hooks/useConnectionBadges';
import { useContentAuthoringEnabled } from '../../../hooks/useContentAuthoringEnabled';
import { useExplorerQuery } from '../../../hooks/useExplorerQuery';
import { useProjectUrlIdentifier } from '../../../hooks/useProjectRoute';
import { useProjectUuid } from '../../../hooks/useProjectUuid';
import { useUpdateMutation } from '../../../hooks/useSavedQuery';
import useSearchParams from '../../../hooks/useSearchParams';
import { getVerificationSavePrompt } from '../../../hooks/useVerificationSavePrompt';
import useApp from '../../../providers/App/useApp';
import {
    defaultQueryExecution,
    defaultState,
} from '../../../providers/Explorer/defaultState';
import { ExplorerSection } from '../../../providers/Explorer/types';
import useNativeFullscreenToggle from '../../../providers/Fullscreen/useNativeFullscreenToggle';
import { TrackSection } from '../../../providers/Tracking/TrackingProvider';
import { SectionName } from '../../../types/Events';
import { useIsLeftNavigationShown } from '../../AppSidebar/useIsLeftNavigationShown';
import ConnectionBadge from '../../common/ConnectionBadge';
import { FavoriteActionIcon } from '../../common/FavoriteActionIcon';
import MantineIcon from '../../common/MantineIcon';
import MantineModal from '../../common/MantineModal';
import ChartUpdateModal from '../../common/modal/ChartUpdateModal';
import { Z_INDEX_FLOATING } from '../../common/Page/constants';
import { editorName } from '../../common/Page/editorName';
import { HeaderInfoPopover } from '../../common/Page/HeaderInfoPopover';
import {
    HeaderActions,
    HeaderBreadcrumbs,
    HeaderHeading,
    HeaderMain,
    HeaderMetadata,
    HeaderTitle,
} from '../../common/Page/HeaderSlots';
import PageHeader from '../../common/Page/PageHeader';
import { useCompactContentHeader } from '../../common/Page/useCompactContentHeader';
import { UpdatedInfo } from '../../common/PageHeader/UpdatedInfo';
import { ResourceInfoPopupContent } from '../../common/ResourceInfoPopup/ResourceInfoPopup';
import ShareShortLinkButton from '../../common/ShareShortLinkButton';
import ExploreFromHereButton from '../../ExploreFromHereButton';
import { UnsavedChangesLeaveModal } from '../UnsavedChangesLeaveModal';
import ChartActionsMenu from './ChartActionsMenu';
import ChartEditActions from './ChartEditActions';
import classes from './SavedChartsHeader.module.css';
import { TitleBreadCrumbs } from './TitleBreadcrumbs';
import { useVerifiedChartSavePending } from './useVerifiedChartSavePending';

type SavedChartNavigationBlockerArgs = {
    currentPathname: string;
    nextPathname: string;
    hasUnsavedChanges: boolean;
    isEditMode: boolean;
    isSaveModalOpen: boolean;
    isLeavingTrainingCopyRoute: boolean;
    projectUrlIdentifier: string | undefined;
    savedChartSlug: string | undefined;
    savedChartUuid: string | undefined;
    dashboardUuid: string | null;
    dashboardIdentifier: string | null | undefined;
};

// eslint-disable-next-line react/only-export-components -- exported for focused blocker regression tests
export const shouldBlockSavedChartNavigation = ({
    currentPathname,
    nextPathname,
    hasUnsavedChanges,
    isEditMode,
    isSaveModalOpen,
    isLeavingTrainingCopyRoute,
    projectUrlIdentifier,
    savedChartSlug,
    savedChartUuid,
    dashboardUuid,
    dashboardIdentifier,
}: SavedChartNavigationBlockerArgs): boolean => {
    if (currentPathname === nextPathname) return false;

    return (
        hasUnsavedChanges &&
        isEditMode &&
        !isSaveModalOpen &&
        !isLeavingTrainingCopyRoute &&
        !isSavedChartPath(nextPathname, projectUrlIdentifier, savedChartSlug) &&
        !isSavedChartPath(nextPathname, projectUrlIdentifier, savedChartUuid) &&
        !nextPathname.includes(
            `/projects/${projectUrlIdentifier}/dashboards/${dashboardUuid}`,
        ) &&
        !nextPathname.includes(
            `/projects/${projectUrlIdentifier}/dashboards/${dashboardIdentifier}`,
        )
    );
};

const verifiedTourProps = {
    'data-tour-scope': 'manage:ContentVerification',
    'data-tour-step': '1',
    'data-tour-route': '/projects/:projectUuid/saved/:savedQueryUuid',
    'data-tour-label': 'The green check marks trusted content',
    'data-tour-docs': 'explore/verified-content.mdx#who-can-verify-content:1',
    'data-tour-return': 'none',
    'data-tour-resultdocs': 'explore/verified-content.mdx#intro:p2:1-2',
};

const deletedContentTourProps = {
    'data-tour-scope': 'manage:DeletedContent',
    'data-tour-step': '1',
    'data-tour-route': '/projects/:projectUuid/saved/:savedQueryUuid',
    'data-tour-label': 'Inspect the restored chart',
    'data-tour-docs':
        'explore/version-history.mdx#recently-deleted-charts-and-dashboards:p2:1-3',
    'data-tour-return':
        '[data-tour-nav="browse"] >> [data-tour-nav="all-charts"] >> [data-tour-anchor="chart-row"][data-tour-value="Orders over time"]',
    'data-tour-resultdocs':
        'explore/version-history.mdx#recently-deleted-charts-and-dashboards:li1',
};

const ParameterizedTitle: FC<{ template: string }> = ({ template }) => {
    const { query } = useExplorerQuery();
    const merge = useMergeSafe();
    const values =
        merge?.mergeResults?.usedParametersValues ??
        query.data?.usedParametersValues;
    return resolveParametersInLabel(template, values);
};

const SavedChartsHeader: FC = () => {
    const authoringEnabled = useContentAuthoringEnabled();
    const [isDetailsOpen, setIsDetailsOpen] = useState(false);
    const compact = useCompactContentHeader();
    const isLeftNavigationShown = useIsLeftNavigationShown();
    const { search } = useLocation();
    const projectUuid = useProjectUuid();
    const canUploadContentAsCode = useCanUploadContentAsCode(projectUuid);
    const projectUrlIdentifier = useProjectUrlIdentifier();
    const dashboardUuid = useSearchParams('fromDashboard');
    const isFromDashboard = !!dashboardUuid;

    const navigate = useNavigate();
    const dispatch = useExplorerDispatch();

    const isEditMode = useExplorerSelector(selectIsEditMode);
    // A chart type being authored is not the chart; it finishes or cancels first.
    const isChartTypeAuthoring = useExplorerSelector(
        selectIsChartTypeAuthoring,
    );

    const savedChart = useExplorerSelector(selectSavedChart);
    const connectionName = useExploreConnectionName(
        projectUuid,
        savedChart?.tableName,
    );
    const editChart = () =>
        void navigate({
            pathname: `/projects/${projectUrlIdentifier}/saved/${savedChart?.slug}/edit`,
        });
    const { mutate: reopenDraft, isLoading: isReopeningDraft } =
        useReopenDraftMutation(projectUuid);
    const { mutate: discardDraft, isLoading: isDiscardingDraft } =
        useDiscardDraftMutation(projectUuid);
    const { mutate: rebaseDraft, isLoading: isRebasingDraft } =
        useRebaseDraftMutation(projectUuid);
    const { data: draftStalenessDetails } = useDraftStaleness(
        projectUuid,
        savedChart?.draftStaleness?.draftUuid,
    );
    const dashboardIdentifier = savedChart?.dashboardSlug ?? dashboardUuid;

    const hasUnsavedChanges = useExplorerSelector(selectHasUnsavedChanges);
    const isVerifiedChartSavePending = useVerifiedChartSavePending(
        savedChart?.uuid,
        hasUnsavedChanges,
    );

    const isValidQuery = useExplorerSelector(selectIsValidQuery);

    const { isFavorite, toggle: toggleFavorite } =
        useFavoriteToggle(projectUuid);
    const isChartFavorited = !!savedChart && isFavorite(savedChart.uuid);

    const {
        enabled: isFullscreenEnabled,
        isFullscreen,
        handleToggleFullscreen,
    } = useNativeFullscreenToggle();

    const { clearDashboardStorage } = useDashboardStorage();
    const isDroppingDashboardChanges = useIsDroppingDashboardChanges();
    const [isRenamingChart, setIsRenamingChart] = useState(false);
    const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
    const contentReview = useContentReviewEligibility({
        projectUuid,
        contentType: ContentReviewContentType.CHART,
        contentUuid: savedChart?.uuid,
        spaceUuid: savedChart?.spaceUuid,
    });
    const { user } = useApp();
    const updateSavedChart = useUpdateMutation(
        dashboardUuid ? dashboardUuid : undefined,
        savedChart?.uuid,
    );
    const chartViewStats = useChartViewStats(savedChart?.uuid);
    const updatedByName = editorName(savedChart?.updatedByUser);
    const managedFromRepository = savedChart?.managedFromRepository && {
        contentType: 'chart' as const,
        source: savedChart.managedFromRepository,
    };

    const schedulerDeepLink = useSchedulerDeepLink();

    useEffect(() => {
        const checkReload = (event: BeforeUnloadEvent) => {
            if (hasUnsavedChanges && isEditMode) {
                const message =
                    'You have unsaved changes to your dashboard! Are you sure you want to leave without saving?';
                event.returnValue = message;
                return message;
            }
        };
        window.addEventListener('beforeunload', checkReload);
        return () => window.removeEventListener('beforeunload', checkReload);
    }, [hasUnsavedChanges, isEditMode]);

    // Block navigating away if there are unsaved changes
    const blocker = useBlocker(
        ({ currentLocation, nextLocation }) =>
            shouldBlockSavedChartNavigation({
                currentPathname: currentLocation.pathname,
                nextPathname: nextLocation.pathname,
                hasUnsavedChanges,
                isEditMode,
                isSaveModalOpen,
                isLeavingTrainingCopyRoute: isLeavingTrainingCopy(nextLocation),
                projectUrlIdentifier,
                savedChartSlug: savedChart?.slug,
                savedChartUuid: savedChart?.uuid,
                dashboardUuid,
                dashboardIdentifier,
            }) ||
            // The sidebar stays up here, so the chart is no longer the only way out
            (!isSaveModalOpen &&
                isDroppingDashboardChanges({
                    currentPathname: currentLocation.pathname,
                    nextPathname: nextLocation.pathname,
                    isNextTheSameSavedChart:
                        isSavedChartPath(
                            nextLocation.pathname,
                            projectUrlIdentifier,
                            savedChart?.slug,
                        ) ||
                        isSavedChartPath(
                            nextLocation.pathname,
                            projectUrlIdentifier,
                            savedChart?.uuid,
                        ),
                })),
    );

    const {
        canManageChart: userCanManageChart,
        canViewContentAsCode: userCanViewContentAsCode,
        canManageExplore: userCanManageExplore,
        canCreateDeliveriesAndAlerts: userCanCreateDeliveriesAndAlerts,
        canManageContentVerification,
    } = useChartPermissions(savedChart);

    // Chart actions are hidden in fullscreen so the chart owns the viewport
    const showChartActions =
        !isFullscreen &&
        (userCanManageChart ||
            userCanCreateDeliveriesAndAlerts ||
            userCanManageExplore ||
            userCanViewContentAsCode ||
            canUploadContentAsCode);

    const hasAskAiHeaderButton =
        isLeftNavigationShown && showChartActions && !isEditMode && !compact;

    const canEditChart =
        showChartActions &&
        !isEditMode &&
        authoringEnabled &&
        userCanManageChart;
    const canExploreFromHere =
        showChartActions &&
        !isEditMode &&
        authoringEnabled &&
        userCanManageExplore;

    const showFullscreenToggle =
        !isEditMode && isFullscreenEnabled && document.fullscreenEnabled;

    const isChartVerified =
        savedChart?.verification !== null &&
        savedChart?.verification !== undefined;

    const verificationSavePrompt = getVerificationSavePrompt({
        verification: savedChart?.verification,
        canManageContentVerification,
        userUuid: user.data?.userUuid,
    });

    const handleGoBackClick = () => {
        void navigate({
            pathname: `/projects/${projectUrlIdentifier}/dashboards/${dashboardIdentifier}`,
        });
    };

    const handleCancelClick = useCallback(() => {
        // Reset to saved chart state
        if (savedChart) {
            const resetState = {
                savedChart,
                isEditMode,
                parameterReferences: Object.keys(savedChart.parameters ?? {}),
                parameterDefinitions: {},
                cachedChartConfigs: {},
                expandedSections: [ExplorerSection.VISUALIZATION],
                unsavedChartVersion: {
                    tableName: savedChart.tableName,
                    chartConfig: savedChart.chartConfig,
                    metricQuery: savedChart.metricQuery,
                    tableConfig: savedChart.tableConfig,
                    pivotConfig: savedChart.pivotConfig,
                    parameters: savedChart.parameters,
                },
                unsavedColorPaletteUuid: savedChart.colorPaletteUuid,
                modals: defaultState.modals,
                queryExecution: defaultQueryExecution,
                preAggregate: defaultState.preAggregate,
                chartSidebarStep: defaultState.chartSidebarStep,
                chartTypeAuthoring: null,
            };
            dispatch(explorerActions.reset(resetState));
        }

        if (!isFromDashboard)
            void navigate({
                pathname: `/projects/${projectUrlIdentifier}/saved/${savedChart?.slug}/view`,
            });
    }, [
        dispatch,
        isEditMode,
        savedChart,
        isFromDashboard,
        navigate,
        projectUrlIdentifier,
    ]);

    return (
        <TrackSection name={SectionName.EXPLORER_TOP_BUTTONS}>
            {blocker.state === 'blocked' && (
                <UnsavedChangesLeaveModal
                    unsaved={
                        hasUnsavedChanges && isEditMode ? 'chart' : 'dashboard'
                    }
                    onStay={() => blocker.reset()}
                    onLeave={() => blocker.proceed()}
                />
            )}

            <PageHeader
                mobileLayout={!isEditMode ? 'content' : undefined}
                variant="dashboard"
            >
                <HeaderMain miw={0} mr="sm">
                    {savedChart && projectUuid && (
                        <>
                            {compact && !isFullscreen && (
                                <HeaderBreadcrumbs>
                                    <TitleBreadCrumbs
                                        projectUuid={projectUuid}
                                        spaceUuid={savedChart.spaceUuid}
                                        spaceName={savedChart.spaceName}
                                        dashboardUuid={savedChart.dashboardUuid}
                                        dashboardSlug={savedChart.dashboardSlug}
                                        dashboardName={savedChart.dashboardName}
                                    />
                                </HeaderBreadcrumbs>
                            )}
                            <HeaderTitle
                                gap="xs"
                                wrap={compact ? 'wrap' : 'nowrap'}
                                data-tour-scope="manage:VerifiedContent"
                                data-tour-step="1"
                                data-tour-route="/projects/:projectUuid/saved/:savedQueryUuid"
                                data-tour-label="Inspect the saved verified chart"
                                data-tour-busy='[data-tour-anchor="verified-edit-pending"]'
                                data-tour-docs="explore/verified-content.mdx#who-can-edit-or-delete-verified-content:1-2"
                                data-tour-return="none"
                                data-tour-resultdocs="explore/verified-content.mdx#what-happens-to-verification-when-content-is-edited:li1"
                                data-tour-anchor={
                                    isVerifiedChartSavePending
                                        ? 'verified-edit-pending'
                                        : undefined
                                }
                            >
                                {!compact && !isFullscreen && (
                                    <TitleBreadCrumbs
                                        size="sm"
                                        projectUuid={projectUuid}
                                        spaceUuid={savedChart.spaceUuid}
                                        spaceName={savedChart.spaceName}
                                        dashboardUuid={savedChart.dashboardUuid}
                                        dashboardSlug={savedChart.dashboardSlug}
                                        dashboardName={savedChart.dashboardName}
                                    />
                                )}
                                <HeaderHeading
                                    order={6}
                                    lineClamp={compact ? 2 : 1}
                                    // Scope-tour result marker: a saved chart
                                    // (manage:SavedChart). Saving lands here,
                                    // so no return path. See
                                    // scripts/scope-tours/generate.ts.
                                    data-tour-scope="manage:SavedChart"
                                    data-tour-step="1"
                                    data-tour-route="/projects/:projectUuid/saved/:savedQueryUuid"
                                    data-tour-label="A saved chart keeps your query"
                                    data-tour-docs="explore/explore-view.mdx#save-your-chart:1-2"
                                    data-tour-return="none"
                                    data-tour-resultdocs="explore/explore-view.mdx#saving-to-a-space:1"
                                >
                                    {savedChart.name.includes('${') ? (
                                        <ParameterizedTitle
                                            template={savedChart.name}
                                        />
                                    ) : (
                                        savedChart.name
                                    )}
                                </HeaderHeading>
                                <ConnectionBadge name={connectionName} />
                                {savedChart.hasUnpublishedChanges && (
                                    <Tooltip
                                        label="Only you can see these changes. A reviewer can write them back to the repo from Content review."
                                        maw={280}
                                    >
                                        <Badge
                                            color="yellow"
                                            variant="dot"
                                            size="sm"
                                        >
                                            Unpublished changes
                                        </Badge>
                                    </Tooltip>
                                )}
                                {!!savedChart.draftsAwaitingReview && (
                                    <Badge
                                        component={Link}
                                        to={`/generalSettings/projectManagement/${savedChart.projectUuid}/contentReview`}
                                        color="blue"
                                        variant="dot"
                                        size="sm"
                                    >
                                        {savedChart.draftsAwaitingReview} draft
                                        {savedChart.draftsAwaitingReview === 1
                                            ? ''
                                            : 's'}{' '}
                                        to review
                                    </Badge>
                                )}
                                {!compact && !isFullscreen && (
                                    <HeaderInfoPopover
                                        label="Chart information"
                                        tourProps={deletedContentTourProps}
                                        info={{
                                            resourceUuid: savedChart.uuid,
                                            projectUuid,
                                            title: savedChart.name,
                                            description: savedChart.description,
                                            slug: savedChart.slug,
                                            managedFromRepository,
                                            updatedAt: savedChart.updatedAt,
                                            updatedBy: updatedByName,
                                            spaceName: savedChart.spaceName,
                                            spaceUuid: savedChart.spaceUuid,
                                            viewStats:
                                                chartViewStats.data?.views,
                                            viewStatsResourceType: 'chart',
                                            firstViewedAt:
                                                chartViewStats.data
                                                    ?.firstViewedAt,
                                            withChartData: true,
                                        }}
                                    />
                                )}
                                {contentReview.pendingRequest && (
                                    <PendingReviewBadge
                                        request={contentReview.pendingRequest}
                                    />
                                )}
                                {isChartVerified && (
                                    <Tooltip
                                        label={
                                            savedChart?.verification?.verifiedBy
                                                ? `Verified by ${savedChart.verification.verifiedBy.firstName} ${savedChart.verification.verifiedBy.lastName}`
                                                : 'Verified'
                                        }
                                        zIndex={Z_INDEX_FLOATING}
                                    >
                                        <IconCircleCheckFilled
                                            size={16}
                                            className={classes.verifiedIcon}
                                            {...verifiedTourProps}
                                        />
                                    </Tooltip>
                                )}
                                {!compact && (
                                    <FavoriteActionIcon
                                        size="md"
                                        isFavorite={isChartFavorited}
                                        onToggle={() => {
                                            toggleFavorite(
                                                ContentType.CHART,
                                                savedChart.uuid,
                                            );
                                        }}
                                    />
                                )}
                                {isEditMode && userCanManageChart && (
                                    <ActionIcon
                                        size="md"
                                        aria-label="Edit details"
                                        disabled={updateSavedChart.isLoading}
                                        onClick={() => setIsRenamingChart(true)}
                                    >
                                        <MantineIcon
                                            icon={IconPencil}
                                            size={14}
                                            strokeWidth={2.25}
                                        />
                                    </ActionIcon>
                                )}
                            </HeaderTitle>
                            <ChartUpdateModal
                                opened={isRenamingChart}
                                uuid={savedChart.uuid}
                                onClose={() => setIsRenamingChart(false)}
                                onConfirm={() => setIsRenamingChart(false)}
                            />
                            {compact && !isFullscreen && (
                                <HeaderMetadata gap="xs">
                                    <UpdatedInfo
                                        updatedAt={savedChart.updatedAt}
                                        user={undefined}
                                        partiallyBold={false}
                                    />
                                </HeaderMetadata>
                            )}
                        </>
                    )}
                </HeaderMain>
                <HeaderActions gap={isEditMode ? 'xs' : 'sm'}>
                    {hasAskAiHeaderButton && savedChart && (
                        <AskAiAgentHeaderButton
                            projectUuid={projectUuid}
                            chartUuid={savedChart.uuid}
                            clickedFrom="saved_chart_header"
                        />
                    )}
                    {showChartActions && (
                        <>
                            {userCanManageChart &&
                                !isEditMode &&
                                canEditChart &&
                                !compact && (
                                    <Tooltip
                                        label="Edit chart"
                                        position="bottom"
                                        openDelay={200}
                                    >
                                        <ActionIcon
                                            aria-label="Edit chart"
                                            onClick={editChart}
                                            bg="foreground"
                                            c="background"
                                            size="md"
                                            // Anchor for scope walkthroughs (data-tour-via)
                                            data-tour-anchor="edit-chart"
                                            data-tour-hint="Edit the chart"
                                        >
                                            <MantineIcon
                                                icon={IconPencil}
                                                color="background"
                                                size="md"
                                            />
                                        </ActionIcon>
                                    </Tooltip>
                                )}
                            {canExploreFromHere && !compact && (
                                <ExploreFromHereButton variant="icon" />
                            )}
                            {userCanManageChart && (
                                <>
                                    {!isEditMode ? (
                                        <>
                                            <ShareShortLinkButton
                                                withLabel={compact}
                                                disabled={!isValidQuery}
                                            />
                                        </>
                                    ) : (
                                        <ChartEditActions
                                            disabled={isChartTypeAuthoring}
                                            onSaveModalOpenChange={
                                                setIsSaveModalOpen
                                            }
                                            verificationSavePrompt={
                                                verificationSavePrompt
                                            }
                                            cancelLabel={
                                                isFromDashboard
                                                    ? 'Cancel changes'
                                                    : 'Cancel'
                                            }
                                            cancelDisabled={
                                                isChartTypeAuthoring ||
                                                (isFromDashboard &&
                                                    !hasUnsavedChanges)
                                            }
                                            onCancel={handleCancelClick}
                                            trailing={
                                                isFromDashboard ? (
                                                    <Tooltip
                                                        offset={-1}
                                                        label="Return to dashboard"
                                                        position="bottom"
                                                    >
                                                        <ActionIcon
                                                            variant="default"
                                                            aria-label="Return to dashboard"
                                                            onClick={
                                                                handleGoBackClick
                                                            }
                                                        >
                                                            <MantineIcon
                                                                icon={
                                                                    IconArrowBack
                                                                }
                                                            />
                                                        </ActionIcon>
                                                    </Tooltip>
                                                ) : undefined
                                            }
                                        />
                                    )}
                                </>
                            )}
                        </>
                    )}
                    {compact && savedChart && (
                        <Button
                            variant="subtle"
                            aria-pressed={isChartFavorited}
                            leftSection={
                                <MantineIcon
                                    icon={
                                        isChartFavorited
                                            ? IconStarFilled
                                            : IconStar
                                    }
                                />
                            }
                            onClick={() =>
                                toggleFavorite(
                                    ContentType.CHART,
                                    savedChart.uuid,
                                )
                            }
                        >
                            {isChartFavorited ? 'Favorited' : 'Favorite'}
                        </Button>
                    )}
                    {showFullscreenToggle && (!compact || isFullscreen) && (
                        <Tooltip
                            label={
                                isFullscreen
                                    ? 'Exit Fullscreen Mode'
                                    : 'Enter Fullscreen Mode'
                            }
                            position="bottom"
                            openDelay={200}
                            transitionProps={{
                                transition: 'fade',
                                duration: 150,
                            }}
                        >
                            <ActionIcon
                                aria-label={
                                    isFullscreen
                                        ? 'Exit Fullscreen Mode'
                                        : 'Enter Fullscreen Mode'
                                }
                                variant="default"
                                onClick={handleToggleFullscreen}
                            >
                                <MantineIcon
                                    icon={
                                        isFullscreen
                                            ? IconMinimize
                                            : IconMaximize
                                    }
                                />
                            </ActionIcon>
                        </Tooltip>
                    )}
                    {(showChartActions || (compact && !isFullscreen)) && (
                        <ChartActionsMenu
                            host="page"
                            withLabel={compact}
                            withAskAi={!hasAskAiHeaderButton}
                            schedulerDeepLink={schedulerDeepLink}
                            onOpenVersionHistory={() =>
                                navigate({
                                    pathname: `/projects/${projectUrlIdentifier}/saved/${savedChart?.slug}/history`,
                                })
                            }
                            onDeleted={() => {
                                if (dashboardUuid) {
                                    void navigate(
                                        `/projects/${projectUrlIdentifier}/dashboards/${dashboardIdentifier}`,
                                    );
                                } else {
                                    void navigate(`/`);
                                }
                                clearDashboardStorage();
                            }}
                            onMovedToSpace={() => {
                                clearDashboardStorage();
                                void navigate(
                                    `/projects/${projectUrlIdentifier}/saved/${savedChart?.slug}/edit`,
                                );
                            }}
                            onSlugRenamed={(slug) => {
                                const routeMode = isEditMode ? 'edit' : 'view';
                                void navigate(
                                    {
                                        pathname: `/projects/${projectUrlIdentifier}/saved/${slug}/${routeMode}`,
                                        search,
                                    },
                                    { replace: true },
                                );
                            }}
                        >
                            {compact && (
                                <>
                                    {canEditChart && (
                                        <Menu.Item
                                            leftSection={
                                                <MantineIcon
                                                    icon={IconPencil}
                                                />
                                            }
                                            onClick={editChart}
                                        >
                                            Edit chart
                                        </Menu.Item>
                                    )}
                                    {canExploreFromHere && (
                                        <ExploreFromHereButton variant="menuItem" />
                                    )}
                                </>
                            )}
                            {compact && (
                                <Menu.Item
                                    leftSection={
                                        <MantineIcon icon={IconInfoCircle} />
                                    }
                                    onClick={() => setIsDetailsOpen(true)}
                                >
                                    Details
                                </Menu.Item>
                            )}
                            {compact && showFullscreenToggle && (
                                <Menu.Item
                                    leftSection={
                                        <MantineIcon icon={IconMaximize} />
                                    }
                                    onClick={handleToggleFullscreen}
                                >
                                    Enter fullscreen
                                </Menu.Item>
                            )}
                        </ChartActionsMenu>
                    )}
                </HeaderActions>
            </PageHeader>

            {isDetailsOpen && savedChart && projectUuid && (
                <MantineModal
                    opened
                    title="Chart details"
                    onClose={() => setIsDetailsOpen(false)}
                >
                    <ResourceInfoPopupContent
                        resourceUuid={savedChart.uuid}
                        projectUuid={projectUuid}
                        title={savedChart.name}
                        description={savedChart.description}
                        slug={savedChart.slug}
                        managedFromRepository={managedFromRepository}
                        updatedAt={savedChart.updatedAt}
                        spaceName={savedChart.spaceName}
                        spaceUuid={savedChart.spaceUuid}
                        viewStats={chartViewStats.data?.views}
                        viewStatsResourceType="chart"
                        firstViewedAt={chartViewStats.data?.firstViewedAt}
                        withChartData={true}
                    />
                </MantineModal>
            )}
            {savedChart?.draftOverlayError ? (
                <DraftOverlayFailureAlert
                    error={savedChart.draftOverlayError}
                    contentType="chart"
                />
            ) : null}

            {savedChart?.dismissedDraftUuid ? (
                <DismissedDraftAlert
                    isReopening={isReopeningDraft}
                    isDiscarding={isDiscardingDraft}
                    onReopen={() => reopenDraft(savedChart.dismissedDraftUuid!)}
                    onDiscard={() =>
                        discardDraft(savedChart.dismissedDraftUuid!)
                    }
                />
            ) : null}

            {savedChart?.draftStaleness ? (
                <DraftStaleAlert
                    contentLabel="chart"
                    staleness={savedChart.draftStaleness}
                    details={draftStalenessDetails}
                    isUpdating={isRebasingDraft}
                    onUpdate={(resolutions) =>
                        rebaseDraft({
                            draftUuid: savedChart.draftStaleness!.draftUuid,
                            resolutions,
                        })
                    }
                />
            ) : null}
        </TrackSection>
    );
};

export default SavedChartsHeader;
