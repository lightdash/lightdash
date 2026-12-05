import {
    ChartType,
    CUSTOM_CHART_READY_FALLBACK_ATTRIBUTE,
    deriveDataAppVizFieldMetadata,
    getEffectiveOptionValues,
    hasCustomBinDimension,
    LOADING_CHART_CLASS,
    MERGE_TABLE_NAME,
    type ApiError,
    type DataAppVizContext,
    type ExternalFetchRequest,
    type ItemsMap,
    type ResultRow,
} from '@lightdash/common';
import { Anchor, Box, Stack, Text } from '@mantine/core';
import {
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FC,
} from 'react';
import { Link, useLocation } from 'react-router';
import { v4 as uuidv4 } from 'uuid';
import useEmbed from '../../ee/providers/Embed/useEmbed';
import AppIframePreview from '../../features/apps/AppIframePreview';
import { useChartVersionPreview } from '../../features/apps/ChartVersionPreview/useChartVersionPreview';
import { getVisiblePreviewTokenError } from '../../features/apps/hooks/previewTokenQueryOptions';
import { type SdkManifest } from '../../features/apps/hooks/useAppSdkBridge';
import { usePreviewOrigin } from '../../features/apps/previewOrigin';
import { ComposerChartRenderTargetContext } from '../../features/chartTypes/composerChartRenderTarget';
import { useDocumentRenderTarget } from '../../features/chartTypes/documentRenderTarget/useDocumentRenderTarget';
import {
    useDataAppVizPreviewToken,
    useDataAppVizRenderMetadata,
} from '../../features/chartTypes/hooks/useDataAppVizRender';
import { useDataAppVizResolvedColors } from '../../features/chartTypes/hooks/useDataAppVizResolvedColors';
import { useVizSubtotalSource } from '../../features/chartTypes/hooks/useVizSubtotalSource';
import { reconcileDataAppVizFieldMapping } from '../../features/chartTypes/utils/autoMapDataAppVizFields';
import { captureChartTypeError } from '../../features/chartTypes/utils/captureChartTypeError';
import {
    getVizHierarchyDimensions,
    hasVizSubtotalValues,
} from '../../features/chartTypes/utils/vizSubtotals';
import { useIsOwnedByMergeSource } from '../../features/mergeQuery/hooks/useIsOwnedByMergeSource';
import useToaster from '../../hooks/toaster/useToaster';
import { useContextMenuPermissions } from '../../hooks/useContextMenuPermissions';
import { useExplore } from '../../hooks/useExplore';
import { useProjectUuid } from '../../hooks/useProjectUuid';
import useApp from '../../providers/App/useApp';
import useTracking from '../../providers/Tracking/useTracking';
import { EventName } from '../../types/Events';
import { derived } from '../../utils/changeOrigin';
import { CustomChartTypeIcon } from '../common/ContentIcons';
import LoadingChart from '../common/LoadingChart';
import MantineIcon from '../common/MantineIcon';
import { DefaultSkeleton } from '../DashboardTiles/TileBase/LoadingSkeletonOverlay';
import { isDataAppVizVisualizationConfig } from '../LightdashVisualization/types';
import {
    useVisualizationConfig,
    useVisualizationInputs,
} from '../LightdashVisualization/useVisualizationContext';
import { useMetricQueryDataContext } from '../MetricQueryData/useMetricQueryDataContext';
import {
    FIRST_PAINT_REVEAL_FALLBACK_MS,
    RENDER_ACK_FALLBACK_MS,
    SCREENSHOT_READY_FALLBACK_MS,
} from './constants';
import DataAppVizPointMenu from './DataAppVizPointMenu';
import classes from './DataAppVizRenderer.module.css';
import { resolveVizDrillDownConfig } from './vizDrillDownConfig';
import {
    resolveVizPointMenuState,
    type VizPointMenuState,
} from './vizPointMenuConfig';
import { resolveVizUnderlyingDataConfig } from './vizUnderlyingDataConfig';
import { buildVizUnderlyingDataRequest } from './vizUnderlyingDataRequest';

type Props = {
    isInDashboard?: boolean;
    /** Off where the host mounts no data dialogs, e.g. composer chart tiles. */
    enableContextMenu?: boolean;
    onScreenshotReady?: () => void;
    onScreenshotError?: () => void;
};

type VizRenderReadinessState = {
    navigationKey: string | null;
    supportsRenderSignal: boolean;
    sdkReady: boolean;
    renderedId: string | null;
};

/** Create empty readiness state for one normalized iframe navigation. */
const createVizRenderReadinessState = (
    navigationKey: string | null,
): VizRenderReadinessState => ({
    navigationKey,
    supportsRenderSignal: false,
    sdkReady: false,
    renderedId: null,
});

// Match the built-in charts: dashboard tiles load behind the tile skeleton,
// other surfaces behind the standard loading chart.
const DataAppVizLoading: FC<{ isInDashboard: boolean }> = ({ isInDashboard }) =>
    isInDashboard ? (
        <Box h="100%" w="100%" className={LOADING_CHART_CLASS}>
            <DefaultSkeleton />
        </Box>
    ) : (
        <LoadingChart />
    );

const DataAppVizPlaceholder: FC<{
    message: string;
    hint?: string;
    hintLink?: { label: string; to: string };
}> = ({ message, hint, hintLink }) => (
    <Stack align="center" justify="center" gap="xs" h="100%" w="100%">
        <MantineIcon icon={CustomChartTypeIcon} size="xl" color="ldGray.5" />
        <Text c="dimmed" size="sm" ta="center">
            {message}
        </Text>
        {hint && (
            <Text c="dimmed" size="xs" ta="center" maw={360}>
                {hint}
                {hintLink && (
                    <>
                        {' '}
                        <Anchor component={Link} to={hintLink.to} size="xs">
                            {hintLink.label}
                        </Anchor>
                    </>
                )}
            </Text>
        )}
    </Stack>
);

const EMPTY_ITEMS_MAP: ItemsMap = {};
const EMPTY_ROWS: ResultRow[] = [];
const EMPTY_FIELD_MAPPING = {};

const getTerminalRequestErrorMessage = (
    errors: Array<ApiError | null | undefined>,
): string | undefined => {
    if (errors.some((error) => error?.error.statusCode === 403)) {
        return "You don't have access to this custom chart type.";
    }

    if (errors.some((error) => error?.error.statusCode === 404)) {
        return 'The chart type this chart was based on has been removed.';
    }

    return undefined;
};

const DataAppVizRenderer: FC<Props> = ({
    isInDashboard = false,
    enableContextMenu = true,
    onScreenshotReady,
}) => {
    const projectUuid = useProjectUuid();
    const visualizationConfig = useVisualizationConfig();
    const {
        resultsData,
        colorPalette,
        itemsMap,
        savedChartUuid,
        savedChartReference,
        hasUnpublishedChanges,
        minimal,
        queryParameters: parameters,
        dateZoom,
        resolvedTimezone,
        isEditMode,
        isLoading,
        embeddedDashboardInteractivity,
    } = useVisualizationInputs();
    const { embedToken } = useEmbed();
    // Like built-in embed charts, don't depend on the project fetch in embeds
    const { canViewUnderlyingData, canDrillInto } = useContextMenuPermissions(
        embedToken ? { projectUuid } : undefined,
    );
    // Embedded dashboards render tiles minimal; their token's interactivity decides instead
    const isInteractiveSurface = embedToken
        ? !!embeddedDashboardInteractivity
        : !minimal;
    const canDrill = embedToken
        ? !!embeddedDashboardInteractivity?.canDrillDown
        : canDrillInto;
    const previewOrigin = usePreviewOrigin();
    const { user, health } = useApp();
    const [loadedIframeNavigationKey, setLoadedIframeNavigationKey] = useState<
        string | null
    >(null);
    // Fail-silent: /minimal routes at desktop viewports mount no
    // TrackingProvider (App.tsx `enabled={isMobile || !isMinimalPage}`), so
    // screenshot/export/unfurl renders simply skip the drill-by event.
    const trackingContext = useTracking({ failSilently: true });
    const hasSignaledScreenshotReady = useRef(false);
    // Latest callback in a ref so the signal helper stays identity-stable —
    // the fallback timer must arm once, not reset on parent re-renders.
    const onScreenshotReadyRef = useRef(onScreenshotReady);
    onScreenshotReadyRef.current = onScreenshotReady;
    const signalScreenshotReady = useCallback(() => {
        if (hasSignaledScreenshotReady.current) return;
        hasSignaledScreenshotReady.current = true;
        onScreenshotReadyRef.current?.();
    }, []);

    // Fetch every page so the renderer gets all rows — surfaces that don't
    // auto-fetch (dashboard tiles) would otherwise push a partial result.
    useEffect(() => {
        resultsData?.setFetchAll(true);
    }, [resultsData]);

    const dataAppVizChartConfig = isDataAppVizVisualizationConfig(
        visualizationConfig,
    )
        ? visualizationConfig.chartConfig
        : null;
    const config = dataAppVizChartConfig?.validConfig ?? null;
    const dataAppVizUuid = config?.dataAppVizUuid ?? null;
    const fieldMapping = config?.fieldMapping;
    const optionValues = config?.optionValues;
    const rows = resultsData?.rows;
    const pivotDetails = resultsData?.pivotDetails ?? null;

    const chartVersionUuid = useChartVersionPreview();
    const documentTarget = useDocumentRenderTarget();
    const composerChartUuid = useContext(ComposerChartRenderTargetContext);
    const savedDataAppVizConfig =
        savedChartReference?.chartConfig.type === ChartType.DATA_APP_VIZ
            ? savedChartReference.chartConfig.config
            : undefined;
    const matchesSavedBinding =
        config?.dataAppVizUuid === savedDataAppVizConfig?.dataAppVizUuid &&
        config?.dataAppVizVersion === savedDataAppVizConfig?.dataAppVizVersion;
    const renderSavedChartUuid = chartVersionUuid
        ? (savedChartReference?.uuid ?? savedChartUuid)
        : (savedChartUuid ??
          (isEditMode && matchesSavedBinding
              ? savedChartReference?.uuid
              : undefined));
    const renderTarget = useMemo(
        () => ({
            isEmbedded: !!embedToken,
            savedChartUuid: renderSavedChartUuid,
            chartVersionUuid,
            hasUnpublishedChanges,
            document: documentTarget,
            composerChartUuid,
        }),
        [
            embedToken,
            renderSavedChartUuid,
            chartVersionUuid,
            hasUnpublishedChanges,
            documentTarget,
            composerChartUuid,
        ],
    );
    // External connections authorize through whatever renders the chart, in
    // the same order as the render target: a Document chart, then a saved chart.
    const chartContext = useMemo<
        ExternalFetchRequest['chartContext'] | undefined
    >(() => {
        if (!embedToken && composerChartUuid) {
            return { composerChartUuid };
        }
        if (!embedToken && documentTarget) {
            return {
                documentUuid: documentTarget.documentUuid,
                documentVersionUuid: documentTarget.versionUuid,
                chartId: documentTarget.chartId,
            };
        }
        return renderSavedChartUuid
            ? {
                  savedChartUuid: renderSavedChartUuid,
                  chartVersionUuid,
                  ...(!embedToken &&
                      !chartVersionUuid &&
                      hasUnpublishedChanges && {
                          includeUnpublishedDraft: true,
                      }),
              }
            : undefined;
    }, [
        embedToken,
        composerChartUuid,
        documentTarget,
        renderSavedChartUuid,
        chartVersionUuid,
        hasUnpublishedChanges,
    ]);
    // Embedded previews retain their recorded version; Chart Studio's
    // chart-less edit canvas previews the latest generated version.
    const renderPinnedVersion =
        embedToken ||
        renderSavedChartUuid ||
        documentTarget ||
        composerChartUuid ||
        !isEditMode
            ? config?.dataAppVizVersion
            : undefined;
    const { data: renderMetadata, error: renderMetadataError } =
        useDataAppVizRenderMetadata(
            projectUuid,
            dataAppVizUuid,
            renderTarget,
            renderPinnedVersion,
        );
    const readyMetadata =
        renderMetadata?.state === 'ready' ? renderMetadata : undefined;
    useEffect(() => {
        if (
            !isEditMode ||
            !readyMetadata ||
            !dataAppVizChartConfig ||
            !config ||
            (config.dataAppVizVersion !== undefined &&
                (!!embedToken || renderSavedChartUuid !== undefined)) ||
            config.dataAppVizVersion === readyMetadata.version
        ) {
            return;
        }
        // Following the latest build is not an edit
        derived(() =>
            dataAppVizChartConfig.setDataAppVizVersion(readyMetadata.version),
        );
    }, [
        config,
        embedToken,
        isEditMode,
        readyMetadata,
        renderSavedChartUuid,
        dataAppVizChartConfig,
    ]);
    const { data: token, error: previewTokenError } = useDataAppVizPreviewToken(
        projectUuid,
        dataAppVizUuid,
        readyMetadata?.version,
        renderTarget,
        renderPinnedVersion,
    );
    const configOptions = readyMetadata?.schema.configOptions;
    const fields = readyMetadata?.schema.fields;

    const metricQuery = resultsData?.metricQuery;
    const sourceQueryUuid = resultsData?.queryUuid;

    // Explore-independent gating, mirroring regular chart context menus; no
    // query means a builder canvas or sample preview.
    const underlyingDataPreconditions =
        enableContextMenu &&
        !!sourceQueryUuid &&
        !!metricQuery &&
        canViewUnderlyingData &&
        !hasCustomBinDimension(metricQuery) &&
        isInteractiveSurface &&
        !pivotDetails;

    const { data: explore } = useExplore(metricQuery?.exploreName, {
        refetchOnMount: false,
        // Passing `enabled` overrides useExplore's own guards — keep them.
        enabled:
            underlyingDataPreconditions &&
            !!metricQuery?.exploreName &&
            !!projectUuid,
    });

    // Reconciled against the contract and columns in force now, so a rebuilt
    // viz never renders through a binding the panel no longer shows. Shared by
    // the context push and the rewrite callback, so clicks resolve through
    // exactly what the iframe was told.
    const reconciledFieldMapping = useMemo(
        () =>
            fields
                ? reconcileDataAppVizFieldMapping(
                      fields,
                      itemsMap ?? {},
                      fieldMapping ?? {},
                  )
                : undefined,
        [fields, itemsMap, fieldMapping],
    );
    // The backend refuses column subtotals over merged results.
    const isMergedResult =
        resultsData?.metricQuery?.exploreName === MERGE_TABLE_NAME;
    const hierarchyDimensions = useMemo(
        () =>
            reconciledFieldMapping &&
            !isMergedResult &&
            hasVizSubtotalValues(itemsMap ?? EMPTY_ITEMS_MAP)
                ? getVizHierarchyDimensions(
                      readyMetadata?.schema,
                      reconciledFieldMapping,
                  )
                : null,
        [
            readyMetadata?.schema,
            reconciledFieldMapping,
            isMergedResult,
            itemsMap,
        ],
    );
    const subtotalSource = useVizSubtotalSource({
        projectUuid,
        sourceQueryUuid,
        dimensions: hierarchyDimensions,
    });
    const subtotalDimensions = subtotalSource?.dimensions ?? null;
    const resolvedColors = useDataAppVizResolvedColors({
        itemsMap: itemsMap ?? EMPTY_ITEMS_MAP,
        rows: rows ?? EMPTY_ROWS,
        fieldMapping: reconciledFieldMapping ?? EMPTY_FIELD_MAPPING,
        pivotDetails,
        colorPalette,
    });

    // Fail-silent: surfaces without MetricQueryDataProvider (no drill modal
    // mounted) simply report drill-down as unavailable.
    const metricQueryData = useMetricQueryDataContext(true);
    const openDrillDownModal = metricQueryData?.openDrillDownModal;
    const openUnderlyingDataModal = metricQueryData?.openUnderlyingDataModal;
    const { showToastError } = useToaster();
    const isOwnedByMergeSource = useIsOwnedByMergeSource();

    // Same shape as underlyingDataPreconditions plus the drill permission and
    // dialog; no explore fetch needed — DrillDownModal reads it from its provider.
    const drillDownEnabled =
        enableContextMenu &&
        !!sourceQueryUuid &&
        !!metricQuery &&
        canDrill &&
        !hasCustomBinDimension(metricQuery) &&
        isInteractiveSurface &&
        !pivotDetails &&
        !!openDrillDownModal &&
        !!reconciledFieldMapping;

    // undefined ⇒ the bridge answers the virtual route with an error —
    // enforcement is structural, matching the underlying-data rewrite.
    const onVizDrillDownIntent = useMemo(() => {
        if (!drillDownEnabled || !openDrillDownModal || !reconciledFieldMapping)
            return undefined;
        return (intentBody: unknown) => {
            try {
                const config = resolveVizDrillDownConfig(intentBody, {
                    fieldMapping: reconciledFieldMapping,
                    itemsMap: itemsMap ?? {},
                });
                if (!isOwnedByMergeSource(config.item)) {
                    throw new Error('No merged query owns this column.');
                }
                openDrillDownModal(config);
                trackingContext?.track({
                    name: EventName.DRILL_BY_CLICKED,
                    properties: {
                        organizationId: user?.data?.organizationUuid,
                        userId: user?.data?.userUuid,
                        projectId: projectUuid,
                    },
                });
            } catch (err) {
                showToastError({
                    title: 'Could not drill into this data point',
                    subtitle: err instanceof Error ? err.message : undefined,
                });
                throw err; // bridge relays the message as the route's error response
            }
        };
    }, [
        drillDownEnabled,
        openDrillDownModal,
        reconciledFieldMapping,
        itemsMap,
        isOwnedByMergeSource,
        showToastError,
        trackingContext,
        user,
        projectUuid,
    ]);

    const underlyingDataEnabled =
        underlyingDataPreconditions && !!explore && !!reconciledFieldMapping;
    const underlyingDataOpenEnabled =
        underlyingDataEnabled && !!openUnderlyingDataModal;

    // Resolves the click intent and opens the native dialog; toasts and
    // rethrows so the bridge route relays the message.
    const openVizUnderlyingData = useCallback(
        (intentBody: unknown) => {
            if (!openUnderlyingDataModal || !reconciledFieldMapping) return;
            try {
                openUnderlyingDataModal(
                    resolveVizUnderlyingDataConfig(intentBody, {
                        fieldMapping: reconciledFieldMapping,
                        itemsMap: itemsMap ?? {},
                        dateZoom,
                    }),
                );
            } catch (err) {
                showToastError({
                    title: 'Could not open underlying data',
                    subtitle: err instanceof Error ? err.message : undefined,
                });
                throw err;
            }
        },
        [
            openUnderlyingDataModal,
            reconciledFieldMapping,
            itemsMap,
            dateZoom,
            showToastError,
        ],
    );

    const onVizUnderlyingDataIntent = useMemo(() => {
        if (!underlyingDataOpenEnabled) return undefined;
        return (intentBody: unknown) => {
            openVizUnderlyingData(intentBody);
            trackingContext?.track({
                name: EventName.VIEW_UNDERLYING_DATA_CLICKED,
                properties: {
                    organizationId: user?.data?.organizationUuid,
                    userId: user?.data?.userUuid,
                    projectId: projectUuid,
                },
            });
        };
    }, [
        underlyingDataOpenEnabled,
        openVizUnderlyingData,
        trackingContext,
        user,
        projectUuid,
    ]);

    // enabled:false ⇒ callback undefined ⇒ the bridge answers the virtual
    // route with an error — enforcement is structural, not menu-side.
    const rewriteVizUnderlyingDataRequest = useMemo(() => {
        if (
            !underlyingDataEnabled ||
            !projectUuid ||
            !sourceQueryUuid ||
            !metricQuery ||
            !explore ||
            !reconciledFieldMapping
        ) {
            return undefined;
        }
        return (intentBody: unknown) =>
            buildVizUnderlyingDataRequest(intentBody, {
                projectUuid,
                queryUuid: sourceQueryUuid,
                fieldMapping: reconciledFieldMapping,
                itemsMap: itemsMap ?? {},
                metricQuery,
                explore,
                resolvedTimezone,
                parameters,
                dateZoom,
            });
    }, [
        underlyingDataEnabled,
        projectUuid,
        sourceQueryUuid,
        metricQuery,
        explore,
        reconciledFieldMapping,
        itemsMap,
        resolvedTimezone,
        parameters,
        dateZoom,
    ]);

    const [pointMenuState, setPointMenuState] =
        useState<VizPointMenuState | null>(null);
    const isDashboardSurface = useLocation().pathname.includes('/dashboards');
    const showDashboardFilters = embedToken
        ? !!embeddedDashboardInteractivity?.canCrossFilter
        : isDashboardSurface;

    // Any single action available ⇒ the menu is worth offering. Embeds, like
    // their built-in charts, need a granted action beyond copying the value.
    const pointMenuEnabled =
        enableContextMenu &&
        !!reconciledFieldMapping &&
        isInteractiveSurface &&
        (underlyingDataOpenEnabled ||
            drillDownEnabled ||
            (embedToken ? showDashboardFilters : !!sourceQueryUuid));

    const onVizPointMenuIntent = useMemo(() => {
        if (!pointMenuEnabled || !reconciledFieldMapping) return undefined;
        return (
            intentBody: unknown,
            iframeRect: DOMRect | null,
        ): { shown: boolean } => {
            const state = resolveVizPointMenuState(intentBody, {
                fieldMapping: reconciledFieldMapping,
                itemsMap: itemsMap ?? {},
                iframeRect,
                drillDownEnabled,
                underlyingDataEnabled: underlyingDataOpenEnabled,
                dateZoom,
            });
            // Built-in embed menus offer no Copy value
            if (embedToken) state.copyValue = undefined;
            const hasAction =
                state.copyValue !== undefined ||
                state.underlyingDataConfig !== undefined ||
                state.drillConfig !== undefined ||
                (showDashboardFilters && state.filters.length > 0);
            if (!hasAction) return { shown: false };
            setPointMenuState(state);
            return { shown: true };
        };
    }, [
        pointMenuEnabled,
        reconciledFieldMapping,
        itemsMap,
        drillDownEnabled,
        underlyingDataOpenEnabled,
        dateZoom,
        showDashboardFilters,
        embedToken,
    ]);

    const dataAppVizContext = useMemo<DataAppVizContext | undefined>(() => {
        if (!rows || !configOptions || !reconciledFieldMapping)
            return undefined;
        return {
            fieldMapping: reconciledFieldMapping,
            fields: deriveDataAppVizFieldMetadata(
                reconciledFieldMapping,
                itemsMap ?? {},
            ),
            rows,
            options: getEffectiveOptionValues(
                configOptions,
                optionValues ?? {},
            ),
            // Already resolved through the full palette cascade and dark-mode
            // corrected by the visualization context.
            colorPalette,
            ...resolvedColors,
            pivotDetails,
            underlyingData: {
                enabled: underlyingDataEnabled,
                openEnabled: underlyingDataOpenEnabled,
            },
            drillDown: { enabled: drillDownEnabled },
            pointMenu: { enabled: pointMenuEnabled },
            subtotals: subtotalDimensions
                ? { enabled: true, dimensions: subtotalDimensions }
                : { enabled: false, dimensions: [] },
        };
    }, [
        reconciledFieldMapping,
        itemsMap,
        rows,
        configOptions,
        optionValues,
        colorPalette,
        resolvedColors,
        pivotDetails,
        subtotalDimensions,
        underlyingDataEnabled,
        underlyingDataOpenEnabled,
        drillDownEnabled,
        pointMenuEnabled,
    ]);

    // Terminal placeholders never mount the iframe — their frame is final,
    // so report ready now instead of stalling until the fallback timeout.
    const terminalRequestErrors = [
        renderMetadataError,
        getVisiblePreviewTokenError(previewTokenError, !!token),
    ];
    // 404 is the designed "chart type removed" state with its own recovery UX.
    const reportableRenderError =
        terminalRequestErrors.find(
            (error) => error && error.error.statusCode !== 404,
        ) ?? null;
    useEffect(() => {
        if (!reportableRenderError) return;
        captureChartTypeError('chartTypeRender', reportableRenderError, {
            dataAppVizUuid,
            savedChartUuid,
            pinnedVersion: config?.dataAppVizVersion,
        });
    }, [
        reportableRenderError,
        dataAppVizUuid,
        savedChartUuid,
        config?.dataAppVizVersion,
    ]);
    const terminalRequestErrorMessage = getTerminalRequestErrorMessage(
        terminalRequestErrors,
    );
    const chartTypeRemoved = terminalRequestErrors.some(
        (error) => error?.error.statusCode === 404,
    );
    const isTerminalPlaceholder =
        !projectUuid ||
        dataAppVizUuid === null ||
        !!terminalRequestErrorMessage ||
        renderMetadata?.state === 'building' ||
        renderMetadata?.state === 'unavailable' ||
        renderMetadata?.state === 'failed';
    useEffect(() => {
        if (isTerminalPlaceholder) signalScreenshotReady();
    }, [isTerminalPlaceholder, signalScreenshotReady]);

    const previewUrl =
        !isTerminalPlaceholder && readyMetadata && token
            ? `${previewOrigin}/api/apps/${dataAppVizUuid}/versions/${readyMetadata.version}/t/${token}/?r=0#transport=postMessage&projectUuid=${projectUuid}`
            : null;
    // Token renewal updates the bridge without navigating the same bundle.
    const iframeNavigationKey =
        previewUrl && token
            ? previewUrl.replace(token, '{preview-token}')
            : null;
    const isPreviewLoading =
        isLoading || loadedIframeNavigationKey !== iframeNavigationKey;
    useEffect(() => {
        if (previewUrl === null) setLoadedIframeNavigationKey(null);
    }, [previewUrl]);

    const renderRequest = useMemo(
        () => ({
            id: uuidv4(),
            context: dataAppVizContext,
            navigationKey: iframeNavigationKey,
        }),
        [dataAppVizContext, iframeNavigationKey],
    );
    const [renderReadiness, setRenderReadiness] =
        useState<VizRenderReadinessState>(() =>
            createVizRenderReadinessState(iframeNavigationKey),
        );
    const activeRenderReadiness =
        renderReadiness.navigationKey === iframeNavigationKey
            ? renderReadiness
            : createVizRenderReadinessState(iframeNavigationKey);
    const { supportsRenderSignal, sdkReady, renderedId } =
        activeRenderReadiness;

    // Tag every update with the normalized navigation identity. When the
    // iframe changes, stale readiness is ignored during render rather than
    // cleared after commit by an effect. Token-only renewals keep the same key.
    const updateRenderReadiness = useCallback(
        (update: Partial<Omit<VizRenderReadinessState, 'navigationKey'>>) => {
            setRenderReadiness((current) => ({
                ...(current.navigationKey === iframeNavigationKey
                    ? current
                    : createVizRenderReadinessState(iframeNavigationKey)),
                ...update,
            }));
        },
        [iframeNavigationKey],
    );
    const handleVizContextRequest = useCallback(
        () => updateRenderReadiness({ sdkReady: true }),
        [updateRenderReadiness],
    );
    const handleScreenshotAvailabilityChange = useCallback(
        (available: boolean) => {
            if (available) updateRenderReadiness({ sdkReady: true });
        },
        [updateRenderReadiness],
    );
    const handleSdkManifest = useCallback(
        (manifest: SdkManifest) => {
            updateRenderReadiness({
                sdkReady: true,
                supportsRenderSignal:
                    manifest.features.includes('viz-rendered'),
            });
        },
        [updateRenderReadiness],
    );
    const handleVizRendered = useCallback(
        (renderId: string) => updateRenderReadiness({ renderedId: renderId }),
        [updateRenderReadiness],
    );

    // Keep the loading state up until a freshly loaded bundle paints, so the
    // blank iframe never shows. Bundles that never report are revealed later.
    const [paintFallbackKey, setPaintFallbackKey] = useState<string | null>(
        null,
    );
    const isAwaitingFirstPaint =
        iframeNavigationKey !== null &&
        paintFallbackKey !== iframeNavigationKey &&
        renderedId === null &&
        (!sdkReady || supportsRenderSignal);
    const isAwaitingIframeLoad =
        loadedIframeNavigationKey !== iframeNavigationKey;
    useEffect(() => {
        if (!isAwaitingFirstPaint || isAwaitingIframeLoad) return;
        const timer = setTimeout(
            () => setPaintFallbackKey(iframeNavigationKey),
            FIRST_PAINT_REVEAL_FALLBACK_MS,
        );
        return () => clearTimeout(timer);
    }, [isAwaitingFirstPaint, isAwaitingIframeLoad, iframeNavigationKey]);
    const isShowingLoading = isPreviewLoading || isAwaitingFirstPaint;

    useEffect(() => {
        if (
            previewUrl &&
            !isPreviewLoading &&
            dataAppVizContext &&
            renderedId === renderRequest.id
        ) {
            signalScreenshotReady();
        }
    }, [
        previewUrl,
        isPreviewLoading,
        dataAppVizContext,
        renderedId,
        renderRequest.id,
        signalScreenshotReady,
    ]);

    const hasVizContext = dataAppVizContext !== undefined;
    // Set when a render-acknowledging bundle had to be released by the
    // fallback timer, so the screenshot service can report it.
    const [renderAckFallbackUsed, setRenderAckFallbackUsed] = useState(false);
    // Legacy bundles have no paint acknowledgement. Give them time after
    // the SDK, iframe and query load. Modern bundles acknowledge rendering,
    // but still get a longer fallback: the acknowledgement relies on
    // animation frames, which a browser may never run for an iframe it
    // considers hidden.
    useEffect(() => {
        if (
            !onScreenshotReadyRef.current ||
            !sdkReady ||
            !iframeNavigationKey ||
            isPreviewLoading ||
            !hasVizContext
        )
            return;
        const timer = setTimeout(
            () => {
                if (hasSignaledScreenshotReady.current) return;
                if (supportsRenderSignal) setRenderAckFallbackUsed(true);
                signalScreenshotReady();
            },
            supportsRenderSignal
                ? RENDER_ACK_FALLBACK_MS
                : SCREENSHOT_READY_FALLBACK_MS,
        );
        return () => clearTimeout(timer);
    }, [
        supportsRenderSignal,
        sdkReady,
        iframeNavigationKey,
        isPreviewLoading,
        hasVizContext,
        signalScreenshotReady,
    ]);

    if (!projectUuid || dataAppVizUuid === null) {
        return (
            <DataAppVizPlaceholder message="Pick a custom chart type to render." />
        );
    }

    if (terminalRequestErrorMessage) {
        // Embed viewers and headless captures can't act on the removal, so
        // the recovery hint only shows in-app.
        const canRecover = chartTypeRemoved && !embedToken && !minimal;
        const recoveryAction = isEditMode
            ? 'Open Configure and choose another chart type'
            : 'Edit the chart to choose another chart type';
        const recoveryHint = health.data?.softDelete.enabled
            ? `${recoveryAction}, or restore the chart type from Recently deleted.`
            : `${recoveryAction}.`;
        // Lands in edit mode with the config sidebar already open.
        const editLink =
            canRecover && !isEditMode && savedChartUuid
                ? {
                      label: 'Edit chart',
                      to: `/projects/${projectUuid}/saved/${savedChartUuid}/edit?openVizConfig=true`,
                  }
                : undefined;
        return (
            <DataAppVizPlaceholder
                message={terminalRequestErrorMessage}
                hint={canRecover ? recoveryHint : undefined}
                hintLink={editLink}
            />
        );
    }

    if (!renderMetadata) {
        return renderMetadataError ? (
            <DataAppVizPlaceholder message="Custom chart type could not be loaded." />
        ) : (
            <DataAppVizLoading isInDashboard={isInDashboard} />
        );
    }

    if (renderMetadata.state === 'building') {
        return (
            <DataAppVizPlaceholder message="Custom chart type is still generating…" />
        );
    }

    if (renderMetadata.state === 'unavailable') {
        const pinnedChartlessArtifact =
            !renderSavedChartUuid &&
            !isEditMode &&
            renderPinnedVersion !== undefined;
        return (
            <DataAppVizPlaceholder
                message={
                    pinnedChartlessArtifact
                        ? `Custom chart type version ${renderPinnedVersion} is unavailable.`
                        : renderSavedChartUuid &&
                            config?.dataAppVizVersion !== undefined
                          ? 'The saved custom chart type version is unavailable.'
                          : 'Custom chart type preview is unavailable.'
                }
                hint={
                    pinnedChartlessArtifact
                        ? 'Regenerate the chart to use a renderable version.'
                        : undefined
                }
            />
        );
    }

    if (renderMetadata.state === 'failed') {
        return (
            <DataAppVizPlaceholder message="Custom chart type failed to generate." />
        );
    }

    if (!token || !previewUrl) {
        return previewTokenError ? (
            <DataAppVizPlaceholder message="Custom chart type could not be loaded." />
        ) : (
            <DataAppVizLoading isInDashboard={isInDashboard} />
        );
    }

    return (
        <Box
            className={classes.previewContainer}
            {...(renderAckFallbackUsed && {
                [CUSTOM_CHART_READY_FALLBACK_ATTRIBUTE]: `${dataAppVizUuid}@${readyMetadata?.version}`,
            })}
        >
            <Box
                className={classes.previewFrame}
                inert={isShowingLoading}
                aria-hidden={isShowingLoading}
            >
                <AppIframePreview
                    key={renderRequest.navigationKey}
                    src={previewUrl}
                    previewToken={token}
                    expectedPreviewOrigin={previewOrigin}
                    projectUuid={projectUuid}
                    appUuid={dataAppVizUuid}
                    identityKey={dataAppVizUuid}
                    dataAppVizContext={renderRequest.context}
                    dataAppVizMode
                    chartContext={chartContext}
                    vizRenderId={renderRequest.id}
                    onVizContextRequest={handleVizContextRequest}
                    onScreenshotAvailabilityChange={
                        handleScreenshotAvailabilityChange
                    }
                    onVizRendered={handleVizRendered}
                    onSdkManifest={handleSdkManifest}
                    onIframeLoad={() =>
                        setLoadedIframeNavigationKey(iframeNavigationKey)
                    }
                    rewriteVizUnderlyingDataRequest={
                        rewriteVizUnderlyingDataRequest
                    }
                    onVizUnderlyingDataIntent={onVizUnderlyingDataIntent}
                    onVizDrillDownIntent={onVizDrillDownIntent}
                    onVizPointMenuIntent={onVizPointMenuIntent}
                    onVizSubtotalsIntent={subtotalSource?.get}
                />
            </Box>
            {pointMenuState && (
                <DataAppVizPointMenu
                    state={pointMenuState}
                    onClose={() => setPointMenuState(null)}
                    metricQuery={metricQuery}
                    showUnderlyingData={
                        pointMenuState.underlyingDataConfig !== undefined
                    }
                    onViewUnderlyingData={() => {
                        if (
                            openUnderlyingDataModal &&
                            pointMenuState.underlyingDataConfig
                        ) {
                            openUnderlyingDataModal(
                                pointMenuState.underlyingDataConfig,
                            );
                        }
                    }}
                    showFilters={showDashboardFilters}
                    trackingData={{
                        organizationId: user?.data?.organizationUuid,
                        userId: user?.data?.userUuid,
                        projectId: projectUuid,
                    }}
                />
            )}
            {isShowingLoading && (
                <Box
                    className={classes.loadingOverlay}
                    data-in-dashboard={isInDashboard}
                >
                    <DataAppVizLoading isInDashboard={isInDashboard} />
                </Box>
            )}
        </Box>
    );
};

export default DataAppVizRenderer;
