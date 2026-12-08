import {
    DATA_APP_VIZ_TEMPLATE,
    FeatureFlags,
    isAppVersionInProgress,
    type AppSdkCaptureHold,
} from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Button,
    Loader,
    Stack,
    Text,
    Tooltip,
} from '@mantine/core';
import { IconAppsOff, IconMaximize, IconMinimize } from '@tabler/icons-react';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { useIsLeftNavigationShown } from '../components/AppSidebar/useIsLeftNavigationShown';
import { DocumentTitle } from '../components/common/DocumentTitle';
import MantineIcon from '../components/common/MantineIcon';
import SuboptimalState from '../components/common/SuboptimalState/SuboptimalState';
import ForbiddenPanel from '../components/ForbiddenPanel';
import { AskAiAgentHeaderButton } from '../ee/features/aiCopilot/components/AskAiAgentMenuItem/AskAiAgentHeaderButton';
import { AskAiAgentMenuItem } from '../ee/features/aiCopilot/components/AskAiAgentMenuItem/AskAiAgentMenuItem';
import {
    useRegisterLauncherAnalysisAdapter,
    type LauncherAnalysisAdapter,
} from '../ee/features/aiCopilot/components/Launcher/launcherAnalysisAdapter';
import { useDefaultAiAgent } from '../ee/features/aiCopilot/components/Launcher/useDefaultAiAgent';
import { useProjectAiAgentButtonVisibility } from '../ee/features/aiCopilot/hooks/useAiAgentsButtonVisibility';
import { store as aiAgentStore } from '../ee/features/aiCopilot/store';
import { openAnalysisPanel } from '../ee/features/aiCopilot/store/aiAgentLauncherSlice';
import AppViewDesignMode, {
    type AppViewDesignModeHandle,
} from '../ee/features/appCapture/AppViewDesignMode';
import useIsEmbedded from '../ee/providers/Embed/useIsEmbedded';
import {
    useDataAppAnalysisAvailability,
    useIsAnalysisEntryVisible,
} from '../features/apps/analysis/useDataAppAnalysisAvailability';
import { useDataAppAnalysisController } from '../features/apps/analysis/useDataAppAnalysisController';
import AppIframePreview, {
    type AppIframePreviewHandle,
} from '../features/apps/AppIframePreview';
import AppInspectorPanel from '../features/apps/AppInspectorPanel';
import AppHeader from '../features/apps/components/AppHeader';
import AppHeaderActions from '../features/apps/components/AppHeaderActions';
import DataAppAiAgentContextBridge from '../features/apps/components/DataAppAiAgentContextBridge';
import DesignModeButton from '../features/apps/components/DesignModeButton';
import { getVisiblePreviewTokenError } from '../features/apps/hooks/previewTokenQueryOptions';
import { useAppBuildPoller } from '../features/apps/hooks/useAppBuildPoller';
import { useAppDataTime } from '../features/apps/hooks/useAppDataTime';
import { useAppInspector } from '../features/apps/hooks/useAppInspector';
import { useAppPreviewToken } from '../features/apps/hooks/useAppPreviewToken';
import { type QueryEvent } from '../features/apps/hooks/useAppSdkBridge';
import { useCanEditVerifiedDataApp } from '../features/apps/hooks/useCanEditDataApp';
import { useDesignModeSupport } from '../features/apps/hooks/useDesignModeSupport';
import { useGetApp } from '../features/apps/hooks/useGetApp';
import { useNewerAppVersion } from '../features/apps/hooks/useNewerAppVersion';
import { usePreviewOrigin } from '../features/apps/previewOrigin';
import { useProjectUuid } from '../hooks/useProjectUuid';
import { useRecordContentView } from '../hooks/useRecordContentView';
import { useServerFeatureFlag } from '../hooks/useServerOrClientFeatureFlag';
import useNativeFullscreenToggle from '../providers/Fullscreen/useNativeFullscreenToggle';
import classes from './AppPreviewTest.module.css';

export default function AppPreviewTest() {
    const navigate = useNavigate();
    const { appUuid, version: versionParam } = useParams();
    const projectUuid = useProjectUuid();

    const explicitVersion = versionParam ? Number(versionParam) : undefined;
    const askAiClickedFrom =
        explicitVersion === undefined
            ? 'data_app_header'
            : 'data_app_version_header';
    const isLeftNavigationShown = useIsLeftNavigationShown();

    const dataAppsFlag = useServerFeatureFlag(FeatureFlags.EnableDataApps);
    const captureFlag = useServerFeatureFlag(FeatureFlags.DataAppCapture);
    const isEmbedded = useIsEmbedded();
    // Same check the agent launcher uses before it shows itself.
    const canUseAgents = useProjectAiAgentButtonVisibility(projectUuid);
    const defaultAgent = useDefaultAiAgent(projectUuid);
    const hasCaptureAgent = defaultAgent.agents.length > 0;

    // Always fetch app to get creator info + latest ready version when needed.
    // The backend enforces space-aware view permissions and will 403 if the
    // user doesn't have access — we surface that as the error state below.
    const appQuery = useGetApp(projectUuid, appUuid);
    const firstPage = appQuery.data?.pages[0];

    // Authoritative across ALL versions — the ready version may be older than
    // the fetched page of versions, so never scan `versions` for it.
    const latestReadyVersion = firstPage?.latestReadyVersion ?? undefined;

    const appName = firstPage?.name ?? '';
    const appDescription = firstPage?.description ?? null;
    const appSpaceUuid = firstPage?.spaceUuid ?? null;
    const appSpaceName = firstPage?.spaceName ?? null;
    const appCreatedByUserUuid = firstPage?.createdByUserUuid ?? null;
    const appSlug = firstPage?.slug ?? null;
    const appViews = firstPage?.views ?? null;
    const appVerification = firstPage?.verification ?? null;
    // Latest build activity stands in for "last modified" — apps have no
    // updated-at of their own.
    const newestVersion = firstPage?.versions[0];
    const appLastModified = newestVersion
        ? (newestVersion.statusUpdatedAt ?? newestVersion.createdAt)
        : null;
    const canEditApp = useCanEditVerifiedDataApp(projectUuid, {
        spaceUuid: appSpaceUuid,
        createdByUserUuid: appCreatedByUserUuid,
        verification: appVerification,
    });

    const version = explicitVersion ?? latestReadyVersion;

    useRecordContentView(
        projectUuid,
        'data_app',
        appSpaceUuid && version && !appQuery.isError
            ? firstPage?.appUuid
            : undefined,
    );

    // No successful build yet — distinguish "still building" (poll so the
    // preview swaps in automatically when the build finishes) from "failed" /
    // "never built".
    const latestVersion = firstPage?.versions[0];
    const hasNoReadyVersion =
        !!firstPage && firstPage.latestReadyVersion === null;
    const isBuildInProgress =
        hasNoReadyVersion &&
        !!latestVersion &&
        isAppVersionInProgress(latestVersion.status);
    const handleBuildDone = useCallback(() => {}, []);
    useAppBuildPoller(
        projectUuid,
        appUuid,
        !explicitVersion && isBuildInProgress,
        handleBuildDone,
    );

    const {
        data: token,
        isLoading: isTokenLoading,
        error: tokenError,
    } = useAppPreviewToken(projectUuid, appUuid, version, 'standalone');

    const { onNewerVersion, isOutdated } = useNewerAppVersion({
        appUuid,
        version,
        tokenError,
        refetchApp: appQuery.refetch,
    });

    // Panel is opt-in here (most viewers aren't technical), but bridge events
    // are captured regardless so earlier queries show once it's opened.
    const identityKey = `${appUuid}:${version}`;
    const inspector = useAppInspector({ identityKey, defaultHidden: true });
    const { rolloverLogs } = inspector;

    // "Analyse this view": host-side AI analysis over the queries the app
    // ran.
    const analysisAvailability = useDataAppAnalysisAvailability();
    const showAnalysis = useIsAnalysisEntryVisible(analysisAvailability);
    // Manual refresh: bumping the counter changes the iframe URL, forcing a
    // reload so the app's metric queries re-fire. `invalidateCache` latches on
    // with the first refresh so those re-fired queries bypass the warehouse
    // results cache — the initial load still serves cached results fast.
    const [refreshKey, setRefreshKey] = useState(0);
    const [invalidateCache, setInvalidateCache] = useState(false);
    const handleRefresh = useCallback(() => {
        setRefreshKey((k) => k + 1);
        setInvalidateCache(true);
        rolloverLogs();
    }, [rolloverLogs]);

    // "Data from …" beside the refresh button; starts over on each refresh
    // and each new version.
    const { dataFrom, onQueryEvent: trackDataTime } = useAppDataTime(
        `${identityKey}:${refreshKey}`,
    );
    const inspectorOnQueryEvent = inspector.iframeProps.onQueryEvent;
    const handleQueryEvent = useCallback(
        (event: QueryEvent) => {
            inspectorOnQueryEvent(event);
            trackDataTime(event);
        },
        [inspectorOnQueryEvent, trackDataTime],
    );

    // The analysis panel lives in the AI launcher; the store is reached
    // directly because this page can render without the launcher providers.
    const openAnalysis = useCallback(() => {
        aiAgentStore.dispatch(openAnalysisPanel());
    }, []);
    // Author guidance declared in app code, reported by the running bundle.
    const [insightInstructions, setInsightInstructions] = useState<
        string | null
    >(null);
    const [insightAnalyseOnLoad, setInsightAnalyseOnLoad] = useState<
        boolean | null
    >(null);
    const analysisController = useDataAppAnalysisController({
        projectUuid,
        appUuid,
        queries: inspector.panelProps.queries,
        availability: analysisAvailability,
        analyseOnLoad: insightAnalyseOnLoad ?? false,
        instructions: insightInstructions,
        onNeedsAgent: openAnalysis,
        // Expired sources: reload the app once so its queries re-run.
        onSourcesExpired: handleRefresh,
    });

    const { lineageAvailable, onHoverQuery } = inspector.panelProps;
    const analysisAdapter = useMemo<LauncherAnalysisAdapter | null>(
        () =>
            projectUuid && showAnalysis
                ? {
                      projectUuid,
                      targetKind: 'app' as const,
                      targetName: appName || null,
                      availability: analysisAvailability,
                      controller: analysisController,
                      highlightAvailable: lineageAvailable,
                      onHoverQuery,
                  }
                : null,
        [
            projectUuid,
            showAnalysis,
            appName,
            analysisAvailability,
            analysisController,
            lineageAvailable,
            onHoverQuery,
        ],
    );
    useRegisterLauncherAnalysisAdapter(analysisAdapter);

    const previewOrigin = usePreviewOrigin();

    // Presentation mode: native fullscreen with all Lightdash chrome hidden
    // (navbar hides itself via the shared context). Esc exits via the
    // browser's own fullscreen handling.
    const {
        enabled: isFullscreenFeatureEnabled,
        isFullscreen,
        handleToggleFullscreen,
    } = useNativeFullscreenToggle();

    // Live-preview capture for the move modal's thumbnail checkbox — same
    // handshake pattern as the builder. Older templates never announce, so
    // the modal falls back to a default-state render for them.
    const previewRef = useRef<AppIframePreviewHandle>(null);
    const [screenshotAvailable, setScreenshotAvailable] = useState(false);
    const [inspectAtAvailable, setInspectAtAvailable] = useState(false);
    const capturePreviewScreenshot = useCallback(async () => {
        const capture = previewRef.current?.captureScreenshot;
        if (!capture) {
            throw new Error('Screenshot capture is not available');
        }
        return capture();
    }, []);
    const inspectPreviewAt = useCallback(
        (point: { x: number; y: number }) =>
            previewRef.current?.inspectAt(point) ?? Promise.resolve(null),
        [],
    );

    // Design Mode: mark the running app and say what to change; each bubble
    // of marks becomes an agent conversation shown beside them.
    const previewBodyRef = useRef<HTMLDivElement>(null);
    const designRef = useRef<AppViewDesignModeHandle>(null);
    const [designOn, setDesignOn] = useState(false);
    const designModeOffered =
        captureFlag.data?.enabled === true &&
        !isEmbedded &&
        canUseAgents &&
        hasCaptureAgent &&
        Boolean(token && version !== undefined && !isFullscreen);
    // An app that cannot be pictured or picked from is not offered as working.
    const designSupport = useDesignModeSupport({
        screenshotAvailable,
        inspectAtAvailable,
        bundleKey: identityKey ?? null,
    });
    // Stable: the preview re-attaches its message listener when these change.
    const toggleDesignMode = useCallback(() => designRef.current?.toggle(), []);
    const handleCaptureHold = useCallback(
        (hold: AppSdkCaptureHold) => designRef.current?.hold(hold),
        [],
    );
    const getAppFrame = useCallback(
        () => previewBodyRef.current?.querySelector('iframe') ?? null,
        [],
    );

    if (dataAppsFlag.isLoading) {
        return null;
    }
    if (!dataAppsFlag.data?.enabled) {
        return <Navigate to={`/projects/${projectUuid}/home`} replace />;
    }

    if (!projectUuid || !appUuid) {
        return <div>Missing route params</div>;
    }

    if (isOutdated && !appQuery.error) {
        // Following the latest version: the refetch moves the page on to it.
        if (!explicitVersion && appQuery.isFetching) {
            return (
                <Box mt="30vh">
                    <SuboptimalState loading title="Loading latest version" />
                </Box>
            );
        }
        return (
            <Box mt="30vh">
                <SuboptimalState
                    icon={IconAppsOff}
                    title="This app has a newer version"
                    description="Open the latest version to keep using this app."
                    action={
                        <Button
                            onClick={() =>
                                explicitVersion
                                    ? navigate(
                                          `/projects/${projectUuid}/apps/${appUuid}/view`,
                                      )
                                    : window.location.reload()
                            }
                        >
                            Open latest version
                        </Button>
                    }
                />
            </Box>
        );
    }

    const visibleTokenError = getVisiblePreviewTokenError(tokenError, !!token);
    const error = appQuery.error ?? visibleTokenError;

    const isForbidden =
        appQuery.error?.error?.statusCode === 403 ||
        visibleTokenError?.error?.statusCode === 403;
    if (isForbidden) {
        return <ForbiddenPanel />;
    }
    const isNotFound =
        appQuery.error?.error?.statusCode === 404 ||
        visibleTokenError?.error?.statusCode === 404;
    if (isNotFound) {
        return (
            <Box mt="30vh">
                <SuboptimalState
                    icon={IconAppsOff}
                    title="Data app not found"
                    description="This data app doesn't exist or has been deleted."
                />
            </Box>
        );
    }

    if (appQuery.isLoading) {
        return (
            <Stack align="center" justify="center" h="calc(100dvh - 50px)">
                <Loader size="md" />
                <Text size="sm" c="dimmed">
                    Loading app...
                </Text>
            </Stack>
        );
    }

    if (error) {
        return (
            <Stack align="center" justify="center" h="calc(100dvh - 50px)">
                <Text c="red" size="sm">
                    Failed to load app:{' '}
                    {error instanceof Error ? error.message : 'Unknown error'}
                </Text>
            </Stack>
        );
    }

    const previewUrl = token
        ? `${previewOrigin}/api/apps/${appUuid}/versions/${version}/t/${token}/?r=${refreshKey}#transport=postMessage&projectUuid=${projectUuid}`
        : undefined;

    // App data is loaded — always render the header chrome so users can still
    // navigate (rename, delete, "Continue building", …) when there's nothing
    // to preview yet.
    let body: ReactNode;
    if (!explicitVersion && hasNoReadyVersion) {
        // Deliberately neutral: don't surface build failures or their status
        // messages here — that's builder territory and too technical (and
        // potentially too revealing) for viewers of the preview.
        body = isBuildInProgress ? (
            <SuboptimalState
                loading
                title="This app is still building"
                description="The preview will load automatically once the build is ready."
            />
        ) : (
            <SuboptimalState
                icon={IconAppsOff}
                title="This app hasn't been built yet"
                description="There's no ready version of this app to preview yet."
            />
        );
    } else if (isTokenLoading || !previewUrl || !token) {
        body = <SuboptimalState loading title="Loading app..." />;
    } else {
        body = (
            <>
                <AppIframePreview
                    ref={previewRef}
                    src={previewUrl}
                    previewToken={token}
                    expectedPreviewOrigin={previewOrigin}
                    projectUuid={projectUuid}
                    appUuid={appUuid}
                    identityKey={identityKey}
                    onScreenshotAvailabilityChange={setScreenshotAvailable}
                    onInspectAtAvailabilityChange={setInspectAtAvailable}
                    invalidateCache={invalidateCache}
                    onNewerVersion={onNewerVersion}
                    urlStateSync
                    capabilities={{ gsheetExport: true }}
                    insights={
                        showAnalysis ? analysisController.insightsPayload : null
                    }
                    onInsightAction={analysisController.handleAction}
                    onInsightInstructionsChange={setInsightInstructions}
                    analysisTextMaxChars={
                        analysisAvailability.status === 'available'
                            ? analysisAvailability.textMaxChars
                            : undefined
                    }
                    onInsightAnalyseOnLoadChange={setInsightAnalyseOnLoad}
                    onMountedQueriesChange={
                        analysisController.setMountedQueryUuids
                    }
                    {...inspector.iframeProps}
                    onQueryEvent={handleQueryEvent}
                    onCaptureHotkey={toggleDesignMode}
                    onCaptureHold={handleCaptureHold}
                />
                {!inspector.hidden && !isFullscreen && (
                    <AppInspectorPanel
                        projectUuid={projectUuid}
                        defaultCollapsed={false}
                        hideWhenEmpty={false}
                        {...inspector.panelProps}
                    />
                )}
            </>
        );
    }

    return (
        <Box
            className={
                isFullscreen
                    ? `${classes.previewContainer} ${classes.previewContainerFullscreen}`
                    : classes.previewContainer
            }
        >
            <DocumentTitle title={appName} />
            {isFullscreen && (
                <ActionIcon
                    className={classes.exitFullscreen}
                    mod="touch-target"
                    variant="default"
                    onClick={handleToggleFullscreen}
                    aria-label="Exit fullscreen"
                >
                    <MantineIcon icon={IconMinimize} />
                </ActionIcon>
            )}
            {firstPage && (
                <DataAppAiAgentContextBridge
                    projectUuid={projectUuid}
                    appUuid={firstPage.appUuid}
                />
            )}
            {!isFullscreen && (
                <AppHeader
                    versionBadge={null}
                    projectUuid={projectUuid}
                    app={{
                        uuid: appUuid,
                        name: appName,
                        description: appDescription,
                        spaceUuid: appSpaceUuid,
                        spaceName: appSpaceName,
                        createdByUserUuid: appCreatedByUserUuid,
                        latestVersionNumber: latestReadyVersion ?? null,
                        latestVersionStatus: latestReadyVersion
                            ? 'ready'
                            : null,
                        lastModified: appLastModified,
                        views: appViews,
                        slug: appSlug,
                        verification: appVerification,
                    }}
                    rightSection={
                        <AppHeaderActions
                            askAiButton={
                                <AskAiAgentHeaderButton
                                    projectUuid={projectUuid}
                                    dataAppUuid={appUuid}
                                    clickedFrom={askAiClickedFrom}
                                />
                            }
                            previewTools={
                                designModeOffered && (
                                    <DesignModeButton
                                        active={designOn}
                                        support={designSupport}
                                        onClick={toggleDesignMode}
                                        surface="app"
                                    />
                                )
                            }
                            openUrl={null}
                            capturedQueryCount={inspector.readyQueryCount}
                            fullscreenToggle={
                                isFullscreenFeatureEnabled &&
                                document.fullscreenEnabled ? (
                                    <Tooltip
                                        label="Enter Fullscreen Mode"
                                        position="bottom"
                                        openDelay={200}
                                        transitionProps={{
                                            transition: 'fade',
                                            duration: 150,
                                        }}
                                    >
                                        <ActionIcon
                                            variant="default"
                                            size="md"
                                            onClick={handleToggleFullscreen}
                                            aria-label="Enter Fullscreen Mode"
                                        >
                                            <MantineIcon
                                                icon={IconMaximize}
                                                size="md"
                                            />
                                        </ActionIcon>
                                    </Tooltip>
                                ) : null
                            }
                            projectUuid={projectUuid}
                            appUuid={appUuid}
                            upgrade={null}
                            appName={appName}
                            appDescription={appDescription}
                            appSpaceUuid={appSpaceUuid}
                            appCreatedByUserUuid={appCreatedByUserUuid}
                            verification={appVerification}
                            latestVersionNumber={latestReadyVersion ?? null}
                            latestVersionStatus={
                                latestReadyVersion ? 'ready' : null
                            }
                            onRefresh={handleRefresh}
                            refreshAvailable={version !== undefined}
                            dataFrom={dataFrom}
                            captureThumbnail={null}
                            capturePreviewScreenshot={
                                screenshotAvailable
                                    ? capturePreviewScreenshot
                                    : null
                            }
                            previewVersion={version ?? null}
                            network={{
                                open: !inspector.hidden,
                                onToggle: inspector.hidden
                                    ? inspector.show
                                    : inspector.hide,
                            }}
                            onDeleted={() => {
                                void navigate(`/projects/${projectUuid}/home`);
                            }}
                            onEdit={
                                canEditApp
                                    ? () =>
                                          void navigate(
                                              `/projects/${projectUuid}/apps/${appUuid}`,
                                          )
                                    : null
                            }
                            shareUrl={window.location.href}
                            navItem={null}
                            askAiItem={
                                isLeftNavigationShown ? null : (
                                    <AskAiAgentMenuItem
                                        projectUuid={projectUuid}
                                        dataAppUuid={appUuid}
                                        clickedFrom={askAiClickedFrom}
                                    />
                                )
                            }
                        />
                    }
                />
            )}
            <Box
                data-tour-scope="view:DataApp"
                data-tour-step="1"
                data-tour-route="/projects/:projectUuid/apps/:appUuid/view"
                data-tour-label="Data apps"
                data-tour-docs="data-apps.mdx#sharing-an-app:p4:1"
                data-tour-resultdocs="data-apps.mdx#space-access:li1"
                data-tour-return="none"
                ref={previewBodyRef}
                className={classes.previewBody}
            >
                {designModeOffered && (
                    <AppViewDesignMode
                        ref={designRef}
                        projectUuid={projectUuid}
                        // The server refuses chart types as attachments.
                        attachedAppUuid={
                            !firstPage ||
                            firstPage.template === DATA_APP_VIZ_TEMPLATE
                                ? null
                                : firstPage.appUuid
                        }
                        appName={appName}
                        getFrame={getAppFrame}
                        captureScreenshot={
                            designSupport === 'ready'
                                ? capturePreviewScreenshot
                                : null
                        }
                        inspectAt={inspectPreviewAt}
                        onStateChange={setDesignOn}
                    />
                )}
                {body}
            </Box>
        </Box>
    );
}
