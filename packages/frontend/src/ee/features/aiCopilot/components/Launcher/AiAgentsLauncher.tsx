import { Box, Transition } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { createPortal } from 'react-dom';
import {
    APP_ASIDE_CLOSE_DURATION_MS,
    APP_ASIDE_HOST_ID,
    usePublishAppAsideOpen,
} from '../../../../../components/AppSidebar/appAside';
import { useActiveProjectUuid } from '../../../../../hooks/useActiveProject';
import { usePortalTargetById } from '../../../../../hooks/usePortalTargetById';
import { useProjectAiAgentButtonVisibility } from '../../hooks/useAiAgentsButtonVisibility';
import { PAGE_TOOLS_IGNORE_ATTRIBUTE } from '../../pageTools/pageSnapshot';
import { PageToolsProvider } from '../../pageTools/PageToolsProvider';
import {
    resetActivePanel,
    setActiveAgent,
} from '../../store/aiAgentLauncherSlice';
import {
    selectComposerChartPreview,
    selectDataAppPreview,
    selectDocumentPreview,
    selectSavedChartPreview,
} from '../../store/aiArtifactSlice';
import {
    useAiAgentStoreDispatch,
    useAiAgentStoreSelector,
} from '../../store/hooks';
import { AiComposerChartPreviewPanel } from '../ChatElements/AiComposerChartPreviewPanel';
import { AiDataAppPreviewPanel } from '../ChatElements/AiDataAppPreviewPanel';
import { AiDocumentPreviewPanel } from '../ChatElements/AiDocumentPreviewPanel';
import { AiSavedChartPreviewPanel } from '../ChatElements/AiSavedChartPreviewPanel';
import styles from './AiAgentsLauncher.module.css';
import { AiAgentsLauncherPortal } from './AiAgentsLauncherPortal';
import {
    getLauncherAgentUuid,
    getLauncherPanelAgent,
    isLauncherAgentAvailable,
} from './launcherAgentSelection';
import { useLauncherAnalysisAdapter } from './launcherAnalysisAdapter';
import { LauncherAnalysisPanel } from './LauncherAnalysisPanel';
import { LauncherDock } from './LauncherDock';
import { LauncherDockedContext } from './LauncherDockedContext';
import { LauncherPanel } from './LauncherPanel';
import { LauncherPanelSizeContext } from './LauncherPanelSizeContext';
import {
    shouldRenderAiAgentsLauncher,
    shouldRenderAiAgentsLauncherContent,
} from './launcherVisibility';
import { useDefaultAiAgent } from './useDefaultAiAgent';
import { useIsLauncherHidden } from './useIsLauncherHidden';
import { useLauncherDock } from './useLauncherDock';
import { useLauncherPanelSize } from './useLauncherPanelSize';

// Docked, the aside carries the motion: the panel only has to stay mounted
// until the aside has slid away.
const DOCKED_PANEL_TRANSITION = {
    in: {},
    out: {},
    transitionProperty: 'none',
};
const DOCKED_PANEL_EXIT_MS = APP_ASIDE_CLOSE_DURATION_MS + 100;

/** Stays true for `ms` after `value` turns false. */
const useLingering = (value: boolean, ms: number): boolean => {
    const [isLingering, setIsLingering] = useState(value);
    useEffect(() => {
        if (value) {
            setIsLingering(true);
            return undefined;
        }
        const timer = window.setTimeout(() => setIsLingering(false), ms);
        return () => window.clearTimeout(timer);
    }, [value, ms]);
    return value || isLingering;
};

export const AiAgentsLauncher: FC<{
    isAnalyticsHomepage: boolean;
    projectUuid?: string;
    forceVisible?: boolean;
}> = ({ isAnalyticsHomepage, projectUuid, forceVisible = false }) => {
    const isMobile = useMediaQuery('(max-width: 768px)');
    const isHidden = useIsLauncherHidden();

    return (
        <AiAgentsLauncherPortal>
            {(isModalHosted) =>
                forceVisible ||
                shouldRenderAiAgentsLauncher({
                    isHidden,
                    isMobile,
                    isModalHosted,
                }) ? (
                    <AiAgentsLauncherInner
                        isModalHosted={isModalHosted}
                        isAnalyticsHomepage={isAnalyticsHomepage}
                        projectUuid={projectUuid}
                    />
                ) : null
            }
        </AiAgentsLauncherPortal>
    );
};

const AiAgentsLauncherInner: FC<{
    isModalHosted: boolean;
    isAnalyticsHomepage: boolean;
    projectUuid?: string;
}> = ({ isModalHosted, isAnalyticsHomepage, projectUuid }) => {
    const { activeProjectUuid: currentProjectUuid } = useActiveProjectUuid();
    const activeProjectUuid = projectUuid ?? currentProjectUuid;

    const isAiAgentEnabled =
        useProjectAiAgentButtonVisibility(activeProjectUuid);

    const {
        agents: cachedAgents,
        agentsUpdatedAt: cachedAgentsUpdatedAt,
        selectedAgent: cachedSelectedAgent,
        isResolving,
    } = useDefaultAiAgent(activeProjectUuid);
    // The analysis controller fills the shared agents cache even when the org
    // hides the chat surface, so chat gates on the setting, never the cache.
    const agents = useMemo(
        () => (isAiAgentEnabled ? cachedAgents : []),
        [cachedAgents, isAiAgentEnabled],
    );
    const agentsUpdatedAt = isAiAgentEnabled ? cachedAgentsUpdatedAt : 0;
    const selectedAgent = isAiAgentEnabled ? cachedSelectedAgent : null;

    const dispatch = useAiAgentStoreDispatch();
    const mode = useAiAgentStoreSelector((state) => state.aiAgentLauncher.mode);
    const view = useAiAgentStoreSelector((state) => state.aiAgentLauncher.view);
    const analysisAdapter = useLauncherAnalysisAdapter(activeProjectUuid);
    const activeThreadId = useAiAgentStoreSelector(
        (state) => state.aiAgentLauncher.activeThreadId,
    );
    const activeAgentUuid = useAiAgentStoreSelector(
        (state) => state.aiAgentLauncher.activeAgentUuid,
    );
    const savedChartPreview = useAiAgentStoreSelector(selectSavedChartPreview);
    const composerChartPreview = useAiAgentStoreSelector(
        selectComposerChartPreview,
    );
    const dataAppPreview = useAiAgentStoreSelector(selectDataAppPreview);
    const documentPreview = useAiAgentStoreSelector(selectDocumentPreview);
    const currentDashboard = useAiAgentStoreSelector(
        (state) => state.aiAgentLauncher.currentDashboard,
    );
    const currentDataApp = useAiAgentStoreSelector(
        (state) => state.aiAgentLauncher.currentDataApp,
    );
    const currentDocument = useAiAgentStoreSelector(
        (state) => state.aiAgentLauncher.currentDocument,
    );
    const { dock } = useLauncherDock(activeProjectUuid);
    const panelSize = useLauncherPanelSize();

    const prevProjectUuidRef = useRef(activeProjectUuid);
    useEffect(() => {
        if (
            prevProjectUuidRef.current &&
            prevProjectUuidRef.current !== activeProjectUuid
        ) {
            dispatch(resetActivePanel());
        }
        prevProjectUuidRef.current = activeProjectUuid;
    }, [activeProjectUuid, dispatch]);

    // Clear stale panel state when the active agent is not available in the
    // current project, e.g. after a project change while the launcher was hidden.
    useEffect(() => {
        if (!activeAgentUuid || agents.length === 0) return;
        if (
            !isLauncherAgentAvailable({
                activeAgentUuid,
                agents,
                selectedAgent,
            })
        ) {
            dispatch(resetActivePanel());
        }
    }, [activeAgentUuid, agents, dispatch, selectedAgent]);

    useEffect(() => {
        if (
            mode !== 'panel-open' ||
            activeAgentUuid !== null ||
            activeThreadId !== null ||
            isResolving ||
            !selectedAgent
        ) {
            return;
        }
        const resolvedAgentUuid = getLauncherAgentUuid(selectedAgent);
        if (resolvedAgentUuid) {
            dispatch(setActiveAgent(resolvedAgentUuid));
        }
    }, [
        mode,
        activeAgentUuid,
        activeThreadId,
        isResolving,
        selectedAgent,
        dispatch,
    ]);

    // A registered analysis adapter grants access on its own: detection is
    // agentless, so viewers without any accessible agent still get analysis.
    const isAllowed =
        Boolean(activeProjectUuid) &&
        ((isAiAgentEnabled && agents.length > 0) || analysisAdapter !== null);

    // Only mount the panel when the active agent/thread belongs to this project;
    // mounting an existing-thread panel starts the thread query.
    const activeAgentBelongsToProject = isLauncherAgentAvailable({
        activeAgentUuid,
        agents,
        selectedAgent,
    });
    const activeThreadBelongsToProject =
        activeThreadId !== null &&
        dock.some((item) => item.threadId === activeThreadId);
    const safeActiveAgentUuid = activeAgentBelongsToProject
        ? activeAgentUuid
        : null;
    const safeActiveThreadId =
        activeThreadId === null
            ? null
            : activeThreadBelongsToProject && activeAgentBelongsToProject
              ? activeThreadId
              : null;
    const isChatPanelOpen =
        mode === 'panel-open' &&
        view === 'chat' &&
        (safeActiveThreadId !== null || safeActiveAgentUuid !== null);
    const isAnalysisPanelOpen =
        mode === 'panel-open' &&
        view === 'analysis' &&
        analysisAdapter !== null;
    const isPanelOpenSafe = isChatPanelOpen || isAnalysisPanelOpen;
    // A preview renders only where its thread is on screen.
    const activeSavedChartPreview =
        savedChartPreview !== null &&
        savedChartPreview.projectUuid === activeProjectUuid &&
        savedChartPreview.threadUuid === safeActiveThreadId
            ? savedChartPreview
            : null;
    const lastSavedChartPreviewRef = useRef(activeSavedChartPreview);
    if (activeSavedChartPreview) {
        lastSavedChartPreviewRef.current = activeSavedChartPreview;
    }
    const transitionSavedChartPreview =
        activeSavedChartPreview ?? lastSavedChartPreviewRef.current;
    const activeComposerChartPreview =
        composerChartPreview !== null &&
        composerChartPreview.projectUuid === activeProjectUuid &&
        composerChartPreview.threadUuid === safeActiveThreadId
            ? composerChartPreview
            : null;
    const lastComposerChartPreviewRef = useRef(activeComposerChartPreview);
    if (activeComposerChartPreview) {
        lastComposerChartPreviewRef.current = activeComposerChartPreview;
    }
    const transitionComposerChartPreview =
        activeComposerChartPreview ?? lastComposerChartPreviewRef.current;
    const activeDataAppPreview =
        dataAppPreview !== null &&
        dataAppPreview.projectUuid === activeProjectUuid &&
        dataAppPreview.threadUuid === safeActiveThreadId
            ? dataAppPreview
            : null;
    const lastDataAppPreviewRef = useRef(activeDataAppPreview);
    if (activeDataAppPreview) {
        lastDataAppPreviewRef.current = activeDataAppPreview;
    }
    const transitionDataAppPreview =
        activeDataAppPreview ?? lastDataAppPreviewRef.current;
    const activeDocumentPreview =
        documentPreview !== null &&
        documentPreview.projectUuid === activeProjectUuid &&
        documentPreview.threadUuid === safeActiveThreadId
            ? documentPreview
            : null;
    const lastDocumentPreviewRef = useRef(activeDocumentPreview);
    if (activeDocumentPreview) {
        lastDocumentPreviewRef.current = activeDocumentPreview;
    }
    const transitionDocumentPreview =
        activeDocumentPreview ?? lastDocumentPreviewRef.current;
    // Keep the exiting analysis panel rendered while it slides away.
    const lastAnalysisAdapterRef = useRef(analysisAdapter);
    if (analysisAdapter) {
        lastAnalysisAdapterRef.current = analysisAdapter;
    }
    const transitionAnalysisAdapter =
        analysisAdapter ?? lastAnalysisAdapterRef.current;
    const isContentPage =
        isAnalyticsHomepage ||
        currentDashboard?.projectUuid === activeProjectUuid ||
        currentDataApp?.projectUuid === activeProjectUuid ||
        currentDocument?.projectUuid === activeProjectUuid;

    const rendersContent =
        !!activeProjectUuid &&
        shouldRenderAiAgentsLauncherContent({
            dockItemCount: dock.length,
            hasAnalysisTab: analysisAdapter !== null,
            hasSelectedAgent: !!selectedAgent,
            isAllowed,
            isContentPage,
            isModalHosted,
            isPanelOpen: isPanelOpenSafe,
        });
    // With the left navigation the open panel sits beside the page; a modal
    // keeps hosting it inside its own bounds.
    const asideHost = usePortalTargetById(APP_ASIDE_HOST_ID, !isModalHosted);
    const isAsideOpen = rendersContent && isPanelOpenSafe && asideHost !== null;
    usePublishAppAsideOpen(isAsideOpen);
    const isDocked =
        useLingering(isAsideOpen, APP_ASIDE_CLOSE_DURATION_MS) &&
        rendersContent &&
        asideHost !== null;
    const panelTransition = isDocked ? DOCKED_PANEL_TRANSITION : 'slide-up';
    const panelTransitionDuration = isDocked ? DOCKED_PANEL_EXIT_MS : 180;

    if (!activeProjectUuid || !rendersContent) {
        return null;
    }

    const panelAgent = getLauncherPanelAgent(safeActiveAgentUuid, agents);

    const launcher = (
        <Box
            ref={panelSize.rootRef}
            className={styles.root}
            data-docked={isDocked}
            {...{ [PAGE_TOOLS_IGNORE_ATTRIBUTE]: '' }}
            __vars={panelSize.rootVars}
        >
            <LauncherDock
                projectUuid={activeProjectUuid}
                agents={agents}
                agentsUpdatedAt={agentsUpdatedAt}
                selectedAgent={selectedAgent}
                showAskAiLabel={isAnalyticsHomepage}
                isCompact={asideHost !== null}
            />
            {transitionSavedChartPreview && (
                <Transition
                    mounted={
                        isChatPanelOpen && activeSavedChartPreview !== null
                    }
                    transition="slide-up"
                    duration={180}
                    timingFunction="ease"
                >
                    {(transitionStyle) => (
                        <Box
                            className={styles.previewPanel}
                            // oxlint-disable-next-line lightdash-ui/no-inline-style-prop
                            style={transitionStyle}
                        >
                            <AiSavedChartPreviewPanel
                                savedChartPreview={transitionSavedChartPreview}
                            />
                        </Box>
                    )}
                </Transition>
            )}
            {transitionComposerChartPreview && (
                <Transition
                    mounted={
                        isChatPanelOpen && activeComposerChartPreview !== null
                    }
                    transition="slide-up"
                    duration={180}
                    timingFunction="ease"
                >
                    {(transitionStyle) => (
                        <Box
                            className={styles.previewPanel}
                            // oxlint-disable-next-line lightdash-ui/no-inline-style-prop
                            style={transitionStyle}
                        >
                            <AiComposerChartPreviewPanel
                                composerChartPreview={
                                    transitionComposerChartPreview
                                }
                            />
                        </Box>
                    )}
                </Transition>
            )}
            {transitionDataAppPreview && (
                <Transition
                    mounted={isChatPanelOpen && activeDataAppPreview !== null}
                    transition="slide-up"
                    duration={180}
                    timingFunction="ease"
                >
                    {(transitionStyle) => (
                        <Box
                            className={styles.previewPanel}
                            // oxlint-disable-next-line lightdash-ui/no-inline-style-prop
                            style={transitionStyle}
                        >
                            <AiDataAppPreviewPanel
                                dataAppPreview={transitionDataAppPreview}
                                showInspector={false}
                            />
                        </Box>
                    )}
                </Transition>
            )}
            {transitionDocumentPreview && (
                <Transition
                    mounted={isChatPanelOpen && activeDocumentPreview !== null}
                    transition="slide-up"
                    duration={180}
                    timingFunction="ease"
                >
                    {(transitionStyle) => (
                        <Box
                            className={styles.previewPanel}
                            // oxlint-disable-next-line lightdash-ui/no-inline-style-prop
                            style={transitionStyle}
                        >
                            <AiDocumentPreviewPanel
                                documentPreview={transitionDocumentPreview}
                            />
                        </Box>
                    )}
                </Transition>
            )}
            <Transition
                mounted={isChatPanelOpen}
                transition={panelTransition}
                duration={panelTransitionDuration}
                timingFunction="ease"
            >
                {(transitionStyle) => (
                    <LauncherPanelSizeContext.Provider
                        value={panelSize.context}
                    >
                        <PageToolsProvider>
                            <LauncherPanel
                                projectUuid={activeProjectUuid}
                                agent={panelAgent}
                                agents={agents}
                                activeThreadId={safeActiveThreadId}
                                transitionStyle={transitionStyle}
                            />
                        </PageToolsProvider>
                    </LauncherPanelSizeContext.Provider>
                )}
            </Transition>
            {transitionAnalysisAdapter && (
                <Transition
                    mounted={isAnalysisPanelOpen}
                    transition={panelTransition}
                    duration={panelTransitionDuration}
                    timingFunction="ease"
                >
                    {(transitionStyle) => (
                        <LauncherPanelSizeContext.Provider
                            value={panelSize.context}
                        >
                            <LauncherAnalysisPanel
                                adapter={transitionAnalysisAdapter}
                                transitionStyle={transitionStyle}
                            />
                        </LauncherPanelSizeContext.Provider>
                    )}
                </Transition>
            )}
        </Box>
    );

    return (
        <LauncherDockedContext.Provider value={isDocked}>
            {isDocked ? createPortal(launcher, asideHost) : launcher}
        </LauncherDockedContext.Provider>
    );
};
