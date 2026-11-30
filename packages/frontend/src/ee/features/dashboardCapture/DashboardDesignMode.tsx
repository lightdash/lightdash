import {
    FeatureFlags,
    type AiPromptContextInput,
    type Dashboard,
    type DashboardTile,
} from '@lightdash/common';
import { Badge, Button, Group, Tooltip, UnstyledButton } from '@mantine/core';
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type FC,
    type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useIsLeftNavigationShown } from '../../../components/AppSidebar/useIsLeftNavigationShown';
import { captureTranscriber } from '../../../features/apps/utils/transcribeCapture';
import {
    selectActiveTabUuid,
    selectDashboardTabs,
    selectDashboardTiles,
    useDashboardSelector,
} from '../../../features/dashboard/store';
import {
    getDashboardTabPath,
    getDashboardUrlIdentifier,
} from '../../../features/dashboardTabs/tabUrl';
import { useGuidedTour } from '../../../hooks/useGuidedTour';
import { useProjectUrlIdentifier } from '../../../hooks/useProjectRoute';
import { useServerFeatureFlag } from '../../../hooks/useServerOrClientFeatureFlag';
import useApp from '../../../providers/App/useApp';
import useDashboardContext from '../../../providers/Dashboard/useDashboardContext';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import useIsEmbedded from '../../providers/Embed/useIsEmbedded';
import launcherClasses from '../aiCopilot/components/Launcher/AiAgentsLauncher.module.css';
import {
    submitThroughLauncher,
    useRegisterLauncherDesignBridge,
    type LauncherDesignBridge,
    type LauncherDesignMark,
} from '../aiCopilot/components/Launcher/launcherDesignBridge';
import { useLauncherDockExtras } from '../aiCopilot/components/Launcher/launcherDockExtras';
import { useDefaultAiAgent } from '../aiCopilot/components/Launcher/useDefaultAiAgent';
import { useProjectAiAgentButtonVisibility } from '../aiCopilot/hooks/useAiAgentsButtonVisibility';
import { store as aiAgentStore } from '../aiCopilot/store';
import { revealPanel } from '../aiCopilot/store/aiAgentLauncherSlice';
import { bubbleColor } from '../capture/bubblePalette';
import { buildDesignPrompt } from '../capture/buildDesignPrompt';
import ModeIcon from '../capture/components/ModeIcon';
import { activeCollection, type Bubble } from '../capture/designSession';
import {
    DESIGN_MODE_BUTTON_TOUR_ID,
    DESIGN_MODE_TOUR_STORAGE_KEY,
    DesignModeBeacons,
    DesignModePanelTour,
    DesignModeTour,
} from '../capture/onboarding';
import {
    type CaptureMark,
    type DesignPayload,
    type DesignSendResult,
    type DesignSurface,
} from '../capture/types';
import { useBubbleConversations } from '../capture/useBubbleConversations';
import { useDesignMode } from '../capture/useDesignMode';
import { withThreadImages } from '../capture/withThreadImages';
import classes from './DashboardDesignMode.module.css';
import { pickPartAt } from './partPicker';
import {
    chartUuidsForMarks,
    dashboardScroll,
    dashboardScrollContainer,
    targetAtPoint,
    tileAnchors,
} from './tilePicker';

type Tab = Dashboard['tabs'][number];

type Props = {
    projectUuid: string;
    dashboardUuid: string;
    dashboardName: string;
};

/** Where Design Mode draws on a dashboard, and what is under each mark. */
const useDashboardSurface = (projectUuid: string, withVoice: boolean) => {
    const lightdashApi = useLightdashApi();
    const { health } = useApp();
    const dashboardTiles = useDashboardSelector(selectDashboardTiles);
    const dashboardTabs = useDashboardSelector(selectDashboardTabs);
    const activeTabUuid = useDashboardSelector(selectActiveTabUuid);

    const tabs: Tab[] = useMemo(() => dashboardTabs ?? [], [dashboardTabs]);
    const activeTab = tabs.find((tab) => tab.uuid === activeTabUuid) ?? null;
    // Read through refs so the surface keeps a stable identity.
    const tilesRef = useRef<DashboardTile[]>([]);
    tilesRef.current = dashboardTiles ?? [];
    const activeTabRef = useRef<Tab | null>(null);
    activeTabRef.current = activeTab;

    const voiceTranscriptionAvailable =
        health.data?.ai.voiceTranscriptionAvailable;
    const surface = useMemo<DesignSurface>(() => {
        const tilesOnTab = () => {
            const tabUuid = activeTabRef.current?.uuid ?? null;
            return tilesRef.current.filter(
                (tile) => !tabUuid || tile.tabUuid === tabUuid,
            );
        };
        return {
            // The whole page is drawable; marks find their own tile.
            getRegion: () =>
                new DOMRect(0, 0, window.innerWidth, window.innerHeight),
            getScroll: dashboardScroll,
            getScrollContainer: dashboardScrollContainer,
            // The dashboard scrolls with the window.
            watchScroll: null,
            // Drawn from the page itself, so there is no share prompt.
            frameSource: 'dom',
            grabAppImage: null,
            getTab: () => {
                const tab = activeTabRef.current;
                return tab ? { uuid: tab.uuid, name: tab.name } : null;
            },
            // Ink names the bar or cell it lands on, like a pick does.
            resolveTarget: (point) =>
                pickPartAt(point, tilesOnTab())?.target ??
                targetAtPoint(point, tilesOnTab()),
            pickAt: async (point) => pickPartAt(point, tilesOnTab()),
            getAnchors: tileAnchors,
            transcribe: withVoice
                ? captureTranscriber(
                      lightdashApi,
                      projectUuid,
                      voiceTranscriptionAvailable,
                  )
                : null,
        };
    }, [lightdashApi, projectUuid, voiceTranscriptionAvailable, withVoice]);

    // Tiles added, moved or removed, as by an agent's edit: a new screen.
    const tileLayout = useMemo(
        () => JSON.stringify(dashboardTiles ?? []),
        [dashboardTiles],
    );

    return { surface, tabs, tilesRef, tileLayout };
};

/** Design Mode on a dashboard: mark tiles, say what to change, read the reply there. */
const DashboardDesignSurface: FC<Props> = ({
    projectUuid,
    dashboardUuid,
    dashboardName,
}) => {
    const dockExtras = useLauncherDockExtras();
    const navigate = useNavigate();
    const { search } = useLocation();
    const { dashboardUuid: routeDashboardUuidOrSlug } = useParams<{
        dashboardUuid: string;
    }>();
    const dashboardSlug = useDashboardContext((c) => c.dashboard?.slug);
    const projectUrlIdentifier = useProjectUrlIdentifier();
    const { surface, tabs, tilesRef, tileLayout } = useDashboardSurface(
        projectUuid,
        true,
    );
    const conversations = useBubbleConversations(projectUuid);
    const { send: sendMessage } = conversations;

    const onSend = useCallback(
        (payload: DesignPayload): Promise<DesignSendResult> =>
            sendMessage(payload, {
                heading: `These requests are about the dashboard "${dashboardName}".`,
                about: [{ type: 'dashboard', dashboardUuid }],
                marked: chartUuidsForMarks(payload.marks, tilesRef.current).map(
                    (chartUuid) => ({ type: 'chart' as const, chartUuid }),
                ),
            }),
        [dashboardName, dashboardUuid, sendMessage, tilesRef],
    );

    // The tab is read from the address, so go there the way the tab bar does.
    const goToTab = (tab: Tab) =>
        navigate(
            {
                pathname: getDashboardTabPath({
                    projectUrlIdentifier,
                    dashboardUrlIdentifier: getDashboardUrlIdentifier({
                        routeDashboardUuidOrSlug,
                        dashboardSlug,
                    }),
                    isEditMode: false,
                    tabUuid: tab.uuid,
                }),
                search,
            },
            { replace: true },
        );

    // Marks made on another tab are not on screen beside their bubble.
    const marksElsewhere = (bubble: Bubble): ReactNode => {
        const homeTab = tabs.find((tab) => tab.uuid === bubble.homeTabUuid);
        const elsewhere = bubble.sentMarks.flatMap((mark) => {
            const tab = tabs.find(
                (candidate) => candidate.name === mark.tabName,
            );
            return tab && tab.uuid !== homeTab?.uuid ? [{ mark, tab }] : [];
        });
        if (elsewhere.length === 0) return null;
        return (
            <Group gap={4} mb={6}>
                {elsewhere.map(({ mark, tab }) => (
                    <Button
                        key={mark.number}
                        size="compact-xs"
                        variant="default"
                        aria-label={`Mark ${mark.number} on ${tab.name}`}
                        leftSection={
                            <Badge
                                circle
                                size="sm"
                                color={bubbleColor(bubble.color)}
                                variant="filled"
                            >
                                {mark.number}
                            </Badge>
                        }
                        onClick={() => void goToTab(tab)}
                    >
                        {`on ${tab.name}`}
                    </Button>
                ))}
            </Group>
        );
    };

    const design = useDesignMode(surface, {
        onSend,
        renderBubbleBody: (bubble, session) =>
            conversations.renderBody(bubble, session, marksElsewhere(bubble)),
        picker: conversations.picker,
        cancelSend: conversations.cancelSend,
        onBubbleRemoved: null,
        showBubbles: true,
        hotMark: null,
        onSendSettled: null,
    });
    conversations.attach(design);

    const { screenChanged } = design;
    useEffect(() => screenChanged(), [screenChanged, tileLayout]);

    const toggle = (
        <Tooltip label="Design Mode" position="top">
            <UnstyledButton
                aria-label="Design Mode"
                aria-pressed={design.on}
                data-tour={DESIGN_MODE_BUTTON_TOUR_ID}
                className={`${launcherClasses.dockTab} ${launcherClasses.dockIconTab} ${classes.toggle}`}
                onClick={() => design.setOn(!design.on)}
            >
                <ModeIcon size={16} />
            </UnstyledButton>
        </Tooltip>
    );

    return (
        <>
            {design.element}
            <DesignModeTour
                surface="dashboard"
                onTurnOn={() => design.setOn(true)}
            />
            {conversations.renderPosters(design.session)}
            {dockExtras ? (
                createPortal(toggle, dockExtras)
            ) : (
                <div className={classes.corner}>{toggle}</div>
            )}
        </>
    );
};

const MARK_SHAPE_LABELS: Record<CaptureMark['shape'], string> = {
    circle: 'Circled area',
    underline: 'Underline',
    arrow: 'Arrow',
    scribble: 'Drawing',
    pick: 'Selection',
};

// A part is labelled `bar "credit_card" in series … on …`; a chip has room
// for its name and what it is.
const PART_LABEL = /^([a-z][a-z ]*?) "([^"]+)"/;
const chipLabel = (mark: CaptureMark): string => {
    if (!mark.target) return MARK_SHAPE_LABELS[mark.shape];
    const part = PART_LABEL.exec(mark.target.label);
    return part ? `${part[2]} ${part[1]}` : mark.target.label;
};

type Taking = {
    bubbleId: string;
    resolve: (
        message: { prompt: string; context: AiPromptContextInput } | null,
    ) => void;
    reject: (error: Error) => void;
};

const noCancel = () => {};

/**
 * Design Mode beside the AI panel: marks show as chips in the panel's input
 * and go out with the words typed there, into the thread that is open.
 */
const DashboardDesignPanelSurface: FC<Pick<Props, 'projectUuid'>> = ({
    projectUuid,
}) => {
    const lightdashApi = useLightdashApi();
    const imagesFlag = useServerFeatureFlag(FeatureFlags.AiThreadImages);
    const canSendImages = imagesFlag.data?.enabled === true;
    const { surface, tilesRef, tileLayout } = useDashboardSurface(
        projectUuid,
        true,
    );
    const takingRef = useRef<Taking | null>(null);
    const [hotNumber, setHotNumber] = useState<number | null>(null);

    const onSend = useCallback(
        async (payload: DesignPayload): Promise<DesignSendResult> => {
            const message = await withThreadImages(
                lightdashApi,
                canSendImages,
                {
                    buildPrompt: (hasImages) =>
                        buildDesignPrompt({
                            // The panel says which dashboard is open.
                            surfaceHeading: '',
                            summary: payload.summary,
                            typed: payload.typed,
                            hasImages,
                        }),
                    images: payload.images,
                    context: chartUuidsForMarks(
                        payload.marks,
                        tilesRef.current,
                    ).map((chartUuid) => ({
                        type: 'chart' as const,
                        chartUuid,
                    })),
                },
            );
            const taking = takingRef.current;
            if (taking?.bubbleId === payload.bubbleId) {
                takingRef.current = null;
                taking.resolve({
                    prompt: message.prompt,
                    context: message.context,
                });
            } else {
                // Spoken, so nobody pressed send: it goes to the panel's
                // thread by itself.
                aiAgentStore.dispatch(revealPanel());
                await submitThroughLauncher({
                    message: message.prompt,
                    context: message.context,
                    toolHints: [],
                });
            }
            // The panel sends it; the marks stay on the page.
            return 'queued';
        },
        [canSendImages, lightdashApi, tilesRef],
    );

    // The bubble whose marks wait in the panel's input, as last rendered.
    const [hotBubbleId, setHotBubbleId] = useState<string | null>(null);
    const design = useDesignMode(surface, {
        onSend,
        renderBubbleBody: null,
        picker: null,
        cancelSend: noCancel,
        onBubbleRemoved: null,
        showBubbles: false,
        hotMark:
            hotBubbleId !== null && hotNumber !== null
                ? { bubbleId: hotBubbleId, number: hotNumber }
                : null,
        onSendSettled: (bubbleId) => {
            const taking = takingRef.current;
            if (taking?.bubbleId !== bubbleId) return;
            takingRef.current = null;
            taking.reject(new Error('The marks could not be sent'));
        },
    });

    const { screenChanged } = design;
    useEffect(() => screenChanged(), [screenChanged, tileLayout]);

    const active = activeCollection(design.session);
    const collecting =
        active &&
        active.bubble.status === 'collecting' &&
        active.collection.capture.status === 'recording'
            ? {
                  bubbleId: active.bubble.id,
                  marks: active.collection.capture.marks,
              }
            : null;
    const collectingId = collecting?.bubbleId ?? null;
    const marksKey = JSON.stringify(
        (collecting?.marks ?? []).map((mark) => ({
            number: mark.number,
            label: chipLabel(mark),
        })),
    );
    const hasMarks = (collecting?.marks.length ?? 0) > 0;
    useEffect(() => {
        setHotBubbleId(collectingId);
        setHotNumber(null);
    }, [collectingId]);

    // The marks need somewhere to show: the panel opens for the first one.
    useEffect(() => {
        if (hasMarks) aiAgentStore.dispatch(revealPanel());
    }, [hasMarks]);

    const { on, setOn, send, removeMark } = design;
    // Hints lead to the switch; turning it on for the first time starts the tour.
    const { isOpen: isTourOpen, closeTour } = useGuidedTour({
        storageKey: DESIGN_MODE_TOUR_STORAGE_KEY,
    });
    const isNew = isTourOpen && !on;
    const bridge = useMemo<LauncherDesignBridge>(
        () => ({
            on,
            setOn,
            isNew,
            marks: JSON.parse(marksKey) as LauncherDesignMark[],
            take: (typed) =>
                collectingId === null
                    ? Promise.resolve(null)
                    : new Promise((resolve, reject) => {
                          takingRef.current = {
                              bubbleId: collectingId,
                              resolve,
                              reject,
                          };
                          send(collectingId, typed);
                      }),
            removeMark: (number) => {
                if (collectingId !== null) removeMark(collectingId, number);
            },
            highlight: setHotNumber,
        }),
        [collectingId, isNew, marksKey, on, removeMark, send, setOn],
    );
    useRegisterLauncherDesignBridge(bridge);

    const isPanelOpen = useSyncExternalStore(
        aiAgentStore.subscribe,
        () => aiAgentStore.getState().aiAgentLauncher.mode === 'panel-open',
    );

    return (
        <>
            {design.element}
            {isNew && (
                <DesignModeBeacons
                    isPanelOpen={isPanelOpen}
                    onDismiss={closeTour}
                />
            )}
            <DesignModePanelTour
                opened={isTourOpen && on}
                onClose={closeTour}
            />
        </>
    );
};

/** Offers Design Mode on a dashboard that is being viewed by someone with an agent to send to, never in an embed. */
const DashboardDesignMode: FC = () => {
    const { mode } = useParams<{ mode?: string }>();
    const isEmbedded = useIsEmbedded();
    const flag = useServerFeatureFlag(FeatureFlags.DashboardCapture);
    const projectUuid = useDashboardContext((c) => c.projectUuid);
    const dashboard = useDashboardContext((c) => c.dashboard);
    // Every bubble goes to an agent: no agent, nothing to offer.
    const canUseAgents = useProjectAiAgentButtonVisibility(projectUuid);
    const hasAgent = useDefaultAiAgent(projectUuid).agents.length > 0;
    const isLeftNavigationShown = useIsLeftNavigationShown();

    if (!flag.data?.enabled || mode === 'edit' || isEmbedded) return null;
    if (!projectUuid || !dashboard) return null;
    if (!canUseAgents || !hasAgent) return null;

    // With the sidebar layout, Design Mode is part of the AI panel.
    if (isLeftNavigationShown) {
        return <DashboardDesignPanelSurface projectUuid={projectUuid} />;
    }

    return (
        <DashboardDesignSurface
            projectUuid={projectUuid}
            dashboardUuid={dashboard.uuid}
            dashboardName={dashboard.name}
        />
    );
};

export default DashboardDesignMode;
